import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import {
  CompanionWaypointRouter,
  CrosshairCommandController,
  SonarWaveEmitter,
  createMeshOcclusionChecker,
  evaluateMultiCone,
  type ConeTargetSpec,
  type CrosshairCommandTarget,
  type DirectionalConeQuery,
  type SonarTargetSpec
} from '../../engine/coop-mechanics';
import {
  createBuoyantBodyState,
  stepBuoyantBody,
  type BuoyantBodyState
} from '../../engine/hydrology';
import { disposeObjectTree } from '../../engine/palette';
import type {
  ActiveToolUseInfo,
  CompanionCommandInfo,
  CustomActionButton,
  DioramaContext,
  DioramaInstance,
  DioramaModule,
  RuntimeState,
  SelfTestResult
} from '../../engine/types';
import blueprintData from './blueprint.json';

export type MagneticPolarity = 'N' | 'S';

export interface D32DebugHandle {
  setPlayerPolarity: (polarity: MagneticPolarity) => void;
  togglePolarityAndPulse: (origin?: THREE.Vector3, useCrane?: boolean) => void;
  emitPolarityPulse: (polarity: MagneticPolarity, origin?: THREE.Vector3, useCrane?: boolean) => void;
  setFresnelSweepYaw: (yawRad: number, active?: boolean) => void;
  triggerCompanionCommand: (targetId?: string) => void;
  resetMisalignedPontoons: () => void;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
}

const MARINA_COLORS = {
  northPole: 0xe85d56,
  southPole: 0x4b9ce2,
  fresnelBeam: 0xffd77a,
  fresnelGlow: 0xffeab0,
  fogBank: 0xd4e2e8,
  sonarGold: 0xf4c462,
  seaWater: 0x2f7496,
  pierStone: 0xdcd3c3,
  pierTimber: 0x8f6642,
  rockStack: 0x626c75,
  brass: 0xcfa149,
  iron: 0x3b444f,
  glassHull: 0x8be2f2,
  ferryHull: 0x355c7d,
  ferryTrim: 0xf4efe6,
  signalMint: 0x7ef2c8
} as const;

const WATER_LEVEL_Y = -0.35;
const MAX_LINEAR_SPEED = 2.6;
const MAX_YAW_RATE = 0.65;
const LINEAR_DAMPING = 2.8;
const ANGULAR_DAMPING = 3.2;
const FRESNEL_ORIGIN = new THREE.Vector3(0, 6.4, -21.0);
const FRESNEL_HALF_ANGLE_RAD = THREE.MathUtils.degToRad(24);
const FRESNEL_MAX_RANGE = 36;
const CRANE_CONSOLE_POS = new THREE.Vector3(-6, 0, 14);
const CRANE_CONSOLE_RADIUS = 4.2;

const terrainHeight = (x: number, z: number): number => {
  // Upper Lighthouse Lantern Gallery (Y = 4.0)
  if (z <= -16.5 && z >= -26 && Math.abs(x) <= 10) return 4.0;
  // North Lighthouse Stair Ramp (-16.5 < z < -13.5 on east side x in [4, 10])
  if (z < -13.5 && z > -16.5 && x >= 4 && x <= 10) {
    const t = THREE.MathUtils.clamp((-13.5 - z) / 3.0, 0, 1);
    return t * 4.0;
  }
  // Lower North Lighthouse Quay (Y = 0.0)
  if (z <= -10 && z >= -16.5 && Math.abs(x) <= 14) return 0.0;
  // South Marina Pier & Village Quay (Y = 0.0)
  if (z >= 12 && z <= 26 && Math.abs(x) <= 16) return 0.0;
  // Fog-bound marina channel & offshore sea floor
  return -0.6;
};

const blueprint = blueprintData as unknown as DioramaBlueprint;

const SKIP_BLUEPRINT_IDS = [
  'd32_davit_crane',
  'd32_pontoon_south',
  'd32_pontoon_tee_mid',
  'd32_glass_bottom_skiff',
  'd32_buoy_south',
  'd32_buoy_mid',
  'd32_buoy_occluded',
  'd32_lh_fresnel_turret',
  'd32_lh_brass_fog_bell',
  'd32_lh_signal_flag_rack',
  'd32_vista_ferry'
];

interface FloatingPontoon {
  id: 'barge_south' | 'barge_tee' | 'skiff_north';
  walkableId: string;
  label: string;
  semanticId: 'marina_pontoon_straight_6m' | 'marina_pontoon_tee_6m' | 'marina_glass_bottom_skiff';
  polarity: MagneticPolarity;
  group: THREE.Group;
  polarityRingMat: THREE.MeshStandardMaterial;
  socketRingMat: THREE.MeshStandardMaterial;
  size: [number, number, number];
  deckHeight: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  yawVel: number;
  initialX: number;
  initialZ: number;
  initialYaw: number;
  mooringX: number;
  mooringZ: number;
  mooringYaw: number;
  boundsMinX: number;
  boundsMaxX: number;
  boundsMinZ: number;
  boundsMaxZ: number;
  unlocked: boolean;
  docked: boolean;
  buoyancy: BuoyantBodyState;
  phaseOffset: number;
}

interface ChannelBuoy {
  id: 'buoy_south' | 'buoy_mid' | 'buoy_occluded';
  position: THREE.Vector3;
  group: THREE.Group;
  lanternMat: THREE.MeshStandardMaterial;
  revealed: boolean;
  occludedByRock: boolean;
  buoyancy: BuoyantBodyState;
  phaseOffset: number;
}

interface FogBankVisual {
  mesh: THREE.Mesh;
  material: THREE.MeshToonMaterial;
  basePos: THREE.Vector3;
  baseOpacity: number;
  clearedAmount: number;
}

interface ActiveMagneticPulse {
  origin: THREE.Vector3;
  polarity: MagneticPolarity;
  viaCrane: boolean;
  age: number;
  duration: number;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshStandardMaterial;
}

interface ActiveSonarVisual {
  origin: THREE.Vector3;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  radius: number;
  maxRadius: number;
  speed: number;
}

function polarityColor(polarity: MagneticPolarity): number {
  return polarity === 'N' ? MARINA_COLORS.northPole : MARINA_COLORS.southPole;
}

function polarityLabel(polarity: MagneticPolarity): string {
  return polarity === 'N' ? 'N · 北极 (红)' : 'S · 南极 (蓝)';
}

function clampAngleDiff(target: number, current: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function isDescendant(obj: THREE.Object3D | null, ancestor: THREE.Object3D): boolean {
  let curr: THREE.Object3D | null = obj;
  while (curr) {
    if (curr === ancestor) return true;
    curr = curr.parent;
  }
  return false;
}

export const d32MagneticMarinaBeacon: DioramaModule = {
  meta: {
    id: 'd32_magnetic_marina_beacon',
    title: 'D32 · 磁极浮桥港与雾灯塔协同（Magnetic Marina & Fog-Beam Co-op）',
    subtitle:
      '主角用 [Q] 切换 N/S 磁极脉冲与吊臂拼装浮桥，[F] 指挥同伴扫射菲涅尔雾灯驱雾、敲响黄铜雾钟探测隐蔽航标并升旗引导渡轮入港。',
    theme: '海港码头 · 磁极浮桥与雾灯协同',
    mechanics: ['磁极吸引与排斥', '移动浮桥承载', '浮力摇曳', '菲涅尔驱雾光束', '海蚀岩遮挡', '雾钟声呐', '双人协同'],
    tags: ['co-op', 'magnetic', 'marina', 'lighthouse', 'fog-beam', 'sonar', 'expansion-assets'],
    inspirations: ['It Takes Two', 'Dredge', 'A Short Hike'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 22],
    spawnLookAt: [0, 2.5, 4],
    boundsRadius: 54
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);

    const atmosphere = ctx.applyAtmosphere?.('coastal', {
      shadowFrustumExtent: 50,
      practicalLights: [
        { position: [0, 6.8, -21], color: MARINA_COLORS.fresnelGlow, intensity: 2.4, distance: 26 },
        { position: [-6, 3.2, 14], color: MARINA_COLORS.northPole, intensity: 1.4, distance: 14 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    // Apply Godot-aligned coastal blueprint (excluding hero dynamic pieces built below)
    ctx.applyBlueprint(blueprint, SKIP_BLUEPRINT_IDS, {
      autoCollide: true,
      excludeCollisionIds: [
        ...SKIP_BLUEPRINT_IDS,
        'd32_bell_arch_entrance',
        'd32_boat_slipway_ramp',
        'd32_timber_gangway',
        'd32_village_archway_gate',
        'd32_village_gazebo',
        'd32_lh_entry_arch',
        'd32_lh_lantern_gallery'
      ]
    });

    // Fallback raycaster when ctx.raycast is absent (e.g. headless Vitest contract suite)
    const fallbackRaycaster = new THREE.Raycaster();
    const raycastFn =
      ctx.raycast ??
      ((origin: THREE.Vector3, dir: THREE.Vector3, targets?: THREE.Object3D | THREE.Object3D[], maxDist = 60) => {
        const list = !targets ? [root] : Array.isArray(targets) ? targets : [targets];
        for (const obj of list) {
          obj.updateMatrixWorld(true);
        }
        fallbackRaycaster.set(origin, dir.clone().normalize());
        fallbackRaycaster.near = 0.01;
        fallbackRaycaster.far = maxDist;
        return fallbackRaycaster.intersectObjects(list, true);
      });

    // === Shared Materials ===
    const stoneMat = ctx.materials.matte(MARINA_COLORS.pierStone, { surface: 'stone' });
    const timberMat = ctx.materials.toon(MARINA_COLORS.pierTimber, { surface: 'timber' });
    const waterMat = ctx.materials.water(MARINA_COLORS.seaWater, 0.88, { surface: 'water' });
    const rockMat = ctx.materials.matte(MARINA_COLORS.rockStack, { surface: 'stone' });
    const brassMat = ctx.materials.matte(MARINA_COLORS.brass);
    const ironMat = ctx.materials.matte(MARINA_COLORS.iron);
    const glassHullMat = ctx.materials.glass(MARINA_COLORS.glassHull, 0.65);

    // === Sea Plane & Grounded Quays ===
    const seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), waterMat);
    seaMesh.rotation.x = -Math.PI / 2;
    seaMesh.position.set(0, WATER_LEVEL_Y, -6);
    seaMesh.receiveShadow = true;
    root.add(seaMesh);

    const addQuayTerrace = (
      id: string,
      cx: number,
      cz: number,
      w: number,
      topY: number,
      d: number,
      mat: THREE.Material
    ) => {
      const h = topY + 1.4;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(cx, topY - h / 2, cz);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      root.add(mesh);
      ctx.collision?.addWalkable({
        id,
        kind: 'box',
        center: [cx, topY - h, cz],
        size: [w, h, d]
      });
    };

    // South Marina Pier & Village Quay (Y = 0)
    addQuayTerrace('d32_walk_south_quay', 0, 19, 32, 0.0, 14, stoneMat);
    // North Lower Lighthouse Quay (Y = 0)
    addQuayTerrace('d32_walk_north_quay', 0, -13.25, 28, 0.0, 6.5, stoneMat);
    // North Upper Lighthouse Lantern Gallery Terrace (Y = 4.0)
    addQuayTerrace('d32_walk_lighthouse_gallery', 0, -21.25, 20, 4.0, 9.5, stoneMat);

    // East Stairway linking Lower North Quay (Y=0) to Upper Lantern Gallery (Y=4.0)
    const stairDepth = 3.0;
    const stairSteps = 8;
    for (let i = 0; i < stairSteps; i++) {
      const stepH = (4.0 / stairSteps) * (i + 1);
      const stepZ = -13.5 - (stairDepth / stairSteps) * (i + 0.5);
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(5.2, stepH + 0.6, stairDepth / stairSteps + 0.06),
        timberMat
      );
      step.position.set(7.0, (stepH - 0.6) / 2, stepZ);
      step.castShadow = true;
      step.receiveShadow = true;
      root.add(step);
    }
    ctx.collision?.addWalkable({
      id: 'd32_walk_lighthouse_stairs',
      kind: 'stairs',
      center: [7.0, 0.0, -15.0],
      size: [5.2, 4.0, 3.0],
      rampAxis: '-z'
    });

    // === Sea-Stack Rock Occluder (blocks Fresnel beam line-of-sight to west buoy_occluded) ===
    const rockStackGroup = new THREE.Group();
    rockStackGroup.position.set(-4.8, -0.6, -9.2);
    const rockMain = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.2, 7.6, 8), rockMat);
    rockMain.position.set(0, 3.8, 0);
    rockMain.castShadow = true;
    rockMain.receiveShadow = true;
    rockStackGroup.add(rockMain);
    const rockShoulder = new THREE.Mesh(new THREE.DodecahedronGeometry(1.75, 0), rockMat);
    rockShoulder.position.set(-0.6, 2.2, 0.4);
    rockShoulder.castShadow = true;
    rockStackGroup.add(rockShoulder);
    root.add(rockStackGroup);
    rockStackGroup.updateMatrixWorld(true);

    ctx.collision?.addBlocker({
      id: 'd32_sea_stack_blocker',
      center: [-4.8, -0.6, -9.2],
      size: [3.6, 7.6, 3.6]
    });

    const occluderObjects: THREE.Object3D[] = [rockStackGroup];
    const isBeamOccluded = createMeshOcclusionChecker(raycastFn, occluderObjects);

    // === Hero 1: Harbor Magnetic Davit Crane (marina_harbor_davit_crane at [-6, 0, 14]) ===
    const davitGroup = new THREE.Group();
    davitGroup.position.set(CRANE_CONSOLE_POS.x, 0, CRANE_CONSOLE_POS.z);
    root.add(davitGroup);

    const craneBase = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.78, 0.9, 12), ironMat);
    craneBase.position.y = 0.45;
    craneBase.castShadow = true;
    davitGroup.add(craneBase);

    const craneMast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 2.6, 10), brassMat);
    craneMast.position.y = 1.75;
    craneMast.castShadow = true;
    davitGroup.add(craneMast);

    const craneBoomPivot = new THREE.Group();
    craneBoomPivot.position.set(0, 2.75, 0);
    davitGroup.add(craneBoomPivot);

    const craneBoom = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 3.2), ironMat);
    craneBoom.position.set(0, 0.12, -1.4);
    craneBoom.castShadow = true;
    craneBoomPivot.add(craneBoom);

    const craneMagnetMat = ctx.materials.glow(MARINA_COLORS.northPole, 1.2);
    const craneMagnetCoil = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.1, 10, 20), craneMagnetMat);
    craneMagnetCoil.rotation.x = Math.PI / 2;
    craneMagnetCoil.position.set(0, -0.55, -2.85);
    craneBoomPivot.add(craneMagnetCoil);

    const craneCable = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 6), ironMat);
    craneCable.position.set(0, -0.2, -2.85);
    craneBoomPivot.add(craneCable);

    // === Hero 2: Three Floating Magnetic Pontoons (with Buoyancy + Moving Walkables) ===
    const createPontoon = (cfg: {
      id: FloatingPontoon['id'];
      walkableId: string;
      label: string;
      semanticId: FloatingPontoon['semanticId'];
      polarity: MagneticPolarity;
      size: [number, number, number];
      deckHeight: number;
      initialX: number;
      initialZ: number;
      initialYaw: number;
      mooringX: number;
      mooringZ: number;
      mooringYaw: number;
      boundsMinX: number;
      boundsMaxX: number;
      boundsMinZ: number;
      boundsMaxZ: number;
      phaseOffset: number;
    }): FloatingPontoon => {
      const group = new THREE.Group();
      group.name = cfg.id;
      const [w, h, d] = cfg.size;

      // Hull / Deck geometry matched to Godot footprint dimensions
      if (cfg.semanticId === 'marina_pontoon_straight_6m') {
        const hull = new THREE.Mesh(new THREE.BoxGeometry(w, cfg.deckHeight * 0.65, d), ironMat);
        hull.position.y = cfg.deckHeight * 0.325;
        hull.castShadow = true;
        hull.receiveShadow = true;
        group.add(hull);
        const deck = new THREE.Mesh(new THREE.BoxGeometry(w - 0.14, cfg.deckHeight * 0.35, d - 0.14), timberMat);
        deck.position.y = cfg.deckHeight * 0.825;
        deck.receiveShadow = true;
        group.add(deck);
      } else if (cfg.semanticId === 'marina_pontoon_tee_6m') {
        const mainDeck = new THREE.Mesh(new THREE.BoxGeometry(w, cfg.deckHeight, d * 0.56), timberMat);
        mainDeck.position.y = cfg.deckHeight * 0.5;
        mainDeck.castShadow = true;
        mainDeck.receiveShadow = true;
        group.add(mainDeck);
        const crossDeck = new THREE.Mesh(new THREE.BoxGeometry(w * 0.56, cfg.deckHeight, d), timberMat);
        crossDeck.position.y = cfg.deckHeight * 0.5;
        crossDeck.castShadow = true;
        crossDeck.receiveShadow = true;
        group.add(crossDeck);
        // Side bollard posts (giving total visual silhouette height ~2.09m without blocking center deck)
        for (const sx of [-w * 0.44, w * 0.44]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, h - cfg.deckHeight, 8), brassMat);
          post.position.set(sx, cfg.deckHeight + (h - cfg.deckHeight) * 0.5, 0);
          group.add(post);
        }
      } else {
        // marina_glass_bottom_skiff
        const hull = new THREE.Mesh(new THREE.BoxGeometry(w, cfg.deckHeight, d), timberMat);
        hull.position.y = cfg.deckHeight * 0.5;
        hull.castShadow = true;
        hull.receiveShadow = true;
        group.add(hull);
        const glassCenter = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, 0.12, d * 0.58), glassHullMat);
        glassCenter.position.y = cfg.deckHeight + 0.02;
        group.add(glassCenter);
      }

      // Glowing magnetic polarity collar ring on deck
      const polarityRingMat = ctx.materials.glow(polarityColor(cfg.polarity), 0.75);
      const ringRadius = Math.min(w, d) * 0.36;
      const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(ringRadius, 0.09, 10, 24), polarityRingMat);
      ringMesh.rotation.x = Math.PI / 2;
      ringMesh.position.y = cfg.deckHeight + 0.12;
      group.add(ringMesh);

      // Mooring socket visual ring in the water at target (mooringX, mooringZ)
      const socketRingMat = ctx.materials.glow(MARINA_COLORS.sonarGold, 0.45);
      socketRingMat.transparent = true;
      socketRingMat.opacity = 0.55;
      const socketMesh = new THREE.Mesh(new THREE.TorusGeometry(ringRadius * 1.15, 0.08, 8, 24), socketRingMat);
      socketMesh.rotation.x = Math.PI / 2;
      socketMesh.position.set(cfg.mooringX, WATER_LEVEL_Y + 0.08, cfg.mooringZ);
      root.add(socketMesh);

      const buoyancy = createBuoyantBodyState(WATER_LEVEL_Y);
      group.position.set(cfg.initialX, buoyancy.y, cfg.initialZ);
      group.rotation.y = cfg.initialYaw;
      root.add(group);
      group.updateMatrixWorld(true);

      // Bind dynamic moving walkable volume with attachable: true
      ctx.collision?.addWalkable({
        id: cfg.walkableId,
        kind: 'platform',
        center: [cfg.initialX, WATER_LEVEL_Y, cfg.initialZ],
        size: [w, cfg.deckHeight, d],
        object: group,
        attachable: true,
        tag: 'magnetic_pontoon'
      });

      return {
        id: cfg.id,
        walkableId: cfg.walkableId,
        label: cfg.label,
        semanticId: cfg.semanticId,
        polarity: cfg.polarity,
        group,
        polarityRingMat,
        socketRingMat,
        size: cfg.size,
        deckHeight: cfg.deckHeight,
        x: cfg.initialX,
        z: cfg.initialZ,
        vx: 0,
        vz: 0,
        yaw: cfg.initialYaw,
        yawVel: 0,
        initialX: cfg.initialX,
        initialZ: cfg.initialZ,
        initialYaw: cfg.initialYaw,
        mooringX: cfg.mooringX,
        mooringZ: cfg.mooringZ,
        mooringYaw: cfg.mooringYaw,
        boundsMinX: cfg.boundsMinX,
        boundsMaxX: cfg.boundsMaxX,
        boundsMinZ: cfg.boundsMinZ,
        boundsMaxZ: cfg.boundsMaxZ,
        unlocked: false,
        docked: false,
        buoyancy,
        phaseOffset: cfg.phaseOffset
      };
    };

    const pontoons: FloatingPontoon[] = [
      createPontoon({
        id: 'barge_south',
        walkableId: 'd32_walk_barge_south',
        label: '南段直浮桥 (N)',
        semanticId: 'marina_pontoon_straight_6m',
        polarity: 'N',
        size: [6.0, 0.89, 3.0],
        deckHeight: 0.89,
        initialX: -4.2,
        initialZ: 8.2,
        initialYaw: 0.18,
        mooringX: 0.0,
        mooringZ: 8.2,
        mooringYaw: 0.0,
        boundsMinX: -9.5,
        boundsMaxX: 9.5,
        boundsMinZ: 5.2,
        boundsMaxZ: 10.4,
        phaseOffset: 0.0
      }),
      createPontoon({
        id: 'barge_tee',
        walkableId: 'd32_walk_barge_tee',
        label: '中段 T 型浮桥 (S)',
        semanticId: 'marina_pontoon_tee_6m',
        polarity: 'S',
        size: [6.0, 2.09, 6.0],
        deckHeight: 0.89,
        initialX: 5.2,
        initialZ: 1.4,
        initialYaw: -0.22,
        mooringX: 0.0,
        mooringZ: 1.4,
        mooringYaw: 0.0,
        boundsMinX: -9.5,
        boundsMaxX: 9.5,
        boundsMinZ: -2.2,
        boundsMaxZ: 4.8,
        phaseOffset: 1.4
      }),
      createPontoon({
        id: 'skiff_north',
        walkableId: 'd32_walk_skiff_north',
        label: '北段玻璃底小艇 (N)',
        semanticId: 'marina_glass_bottom_skiff',
        polarity: 'N',
        size: [4.34, 0.76, 2.82],
        deckHeight: 0.76,
        initialX: -4.6,
        initialZ: -5.4,
        initialYaw: 0.2,
        mooringX: 0.0,
        mooringZ: -5.4,
        mooringYaw: 0.0,
        boundsMinX: -9.0,
        boundsMaxX: 9.0,
        boundsMinZ: -8.0,
        boundsMaxZ: -2.8,
        phaseOffset: 2.7
      })
    ];

    const getPontoon = (id: FloatingPontoon['id']) => pontoons.find((p) => p.id === id)!;

    // === Hero 3: Channel Beacon Buoys (marina_beacon_buoy_lantern) ===
    const createBuoy = (
      id: ChannelBuoy['id'],
      pos: [number, number, number],
      phaseOffset: number
    ): ChannelBuoy => {
      const group = new THREE.Group();
      group.position.set(pos[0], WATER_LEVEL_Y, pos[2]);

      const floatBase = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.75, 0.75, 10), ironMat);
      floatBase.position.y = 0.38;
      group.add(floatBase);

      const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.45, 1.55, 8), brassMat);
      cage.position.y = 1.52;
      group.add(cage);

      const lanternMat = ctx.materials.glow(MARINA_COLORS.fresnelBeam, 0.25);
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 12), lanternMat);
      lantern.position.y = 2.55;
      group.add(lantern);

      root.add(group);
      return {
        id,
        position: new THREE.Vector3(pos[0], 1.0, pos[2]),
        group,
        lanternMat,
        revealed: false,
        occludedByRock: false,
        buoyancy: createBuoyantBodyState(WATER_LEVEL_Y),
        phaseOffset
      };
    };

    const buoys: ChannelBuoy[] = [
      createBuoy('buoy_south', [-3.5, WATER_LEVEL_Y, 5.5], 0.3),
      createBuoy('buoy_mid', [4.5, WATER_LEVEL_Y, -1.5], 1.8),
      createBuoy('buoy_occluded', [-7.5, WATER_LEVEL_Y, -2.5], 3.1)
    ];

    // === Hero 4: Dissipating Sea Fog Banks over the Channel ===
    const fogBanks: FogBankVisual[] = [];
    const fogPositions: Array<[number, number, number, number]> = [
      [-3.5, 1.6, 6.0, 4.4],
      [2.8, 1.8, 3.0, 4.8],
      [-2.0, 1.7, -1.0, 4.6],
      [4.5, 1.9, -2.0, 4.2],
      [-6.8, 1.8, -3.0, 4.0],
      [0.0, 1.6, -5.8, 4.2]
    ];
    for (const [fx, fy, fz, radius] of fogPositions) {
      const material = ctx.materials.toon(MARINA_COLORS.fogBank, {
        transparent: true,
        opacity: 0.42
      });
      material.depthWrite = false;
      const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(radius, 1), material);
      mesh.scale.set(1.35, 0.48, 1.15);
      mesh.position.set(fx, fy, fz);
      root.add(mesh);
      fogBanks.push({
        mesh,
        material,
        basePos: new THREE.Vector3(fx, fy, fz),
        baseOpacity: 0.42,
        clearedAmount: 0
      });
    }

    // === Hero 5: Lighthouse Fresnel Beacon Turret (lh_fresnel_beacon_turret at [0, 4, -21]) ===
    const fresnelGroup = new THREE.Group();
    fresnelGroup.position.set(0, 4.0, -21.0);
    root.add(fresnelGroup);

    const turretPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.78, 1.7, 12), brassMat);
    turretPedestal.position.y = 0.85;
    turretPedestal.castShadow = true;
    fresnelGroup.add(turretPedestal);

    const turretHead = new THREE.Group();
    turretHead.position.set(0, 2.4, 0);
    fresnelGroup.add(turretHead);

    const lensCoreMat = ctx.materials.glow(MARINA_COLORS.fresnelGlow, 1.6);
    const lensCore = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.95, 14), lensCoreMat);
    turretHead.add(lensCore);

    // Volumetric Fresnel light beam cone (pointing along +Z in local head space, tilted slightly down toward channel)
    const beamLength = 30;
    const beamRadius = Math.tan(FRESNEL_HALF_ANGLE_RAD) * beamLength * 0.55;
    const fresnelBeamMat = new THREE.MeshBasicMaterial({
      color: MARINA_COLORS.fresnelBeam,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const fresnelBeamMesh = new THREE.Mesh(
      new THREE.ConeGeometry(beamRadius, beamLength, 20, 1, true),
      fresnelBeamMat
    );
    // Cone points +Y by default with apex at +Y/2; rotate so apex is at (0,0,0) and opens toward +Z
    fresnelBeamMesh.rotation.x = -Math.PI / 2;
    fresnelBeamMesh.position.set(0, -1.9, beamLength * 0.5);
    fresnelBeamMesh.rotation.x += 0.14;
    fresnelBeamMesh.visible = false;
    turretHead.add(fresnelBeamMesh);

    // === Hero 6: Brass Fog Bell Mount (lh_brass_fog_bell_mount at [-4.5, 4, -19]) ===
    const fogBellGroup = new THREE.Group();
    fogBellGroup.position.set(-4.5, 4.0, -19.0);
    root.add(fogBellGroup);

    for (const sx of [-0.75, 0.75]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.2, 0.18), ironMat);
      post.position.set(sx, 1.1, 0);
      fogBellGroup.add(post);
    }
    const bellBeam = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.2, 0.24), ironMat);
    bellBeam.position.set(0, 2.2, 0);
    fogBellGroup.add(bellBeam);

    const fogBellSwingPivot = new THREE.Group();
    fogBellSwingPivot.position.set(0, 2.1, 0);
    fogBellGroup.add(fogBellSwingPivot);

    const fogBellMesh = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.85, 14), brassMat);
    fogBellMesh.position.set(0, -0.5, 0);
    fogBellMesh.castShadow = true;
    fogBellSwingPivot.add(fogBellMesh);

    // === Hero 7: Maritime Signal Flag Rack (lh_maritime_signal_flag_rack at [4.5, 4, -19]) ===
    const signalRackGroup = new THREE.Group();
    signalRackGroup.position.set(4.5, 4.0, -19.0);
    root.add(signalRackGroup);

    const flagMast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 3.6, 8), timberMat);
    flagMast.position.y = 1.8;
    signalRackGroup.add(flagMast);

    const flagYard = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 8), timberMat);
    flagYard.rotation.z = Math.PI / 2;
    flagYard.position.y = 3.1;
    signalRackGroup.add(flagYard);

    const flagBannerGroup = new THREE.Group();
    flagBannerGroup.position.set(0, 0.8, 0.08);
    signalRackGroup.add(flagBannerGroup);

    const flagColors = [MARINA_COLORS.northPole, MARINA_COLORS.fresnelBeam, MARINA_COLORS.signalMint];
    flagColors.forEach((col, idx) => {
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.36, 0.04), ctx.materials.glow(col, 0.85));
      flag.position.set((idx - 1) * 0.52, 0, 0);
      flagBannerGroup.add(flag);
    });

    // === Hero 8: Coastal Ferry Vessel (vista_coastal_ferry_vessel approaching berth on Beat 3) ===
    const ferryGroup = new THREE.Group();
    const ferryStartPos = new THREE.Vector3(24, WATER_LEVEL_Y, -4.0);
    const ferryBerthPos = new THREE.Vector3(11.5, WATER_LEVEL_Y, -4.0);
    ferryGroup.position.copy(ferryStartPos);
    ferryGroup.rotation.y = -Math.PI / 2;
    root.add(ferryGroup);

    const ferryHull = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 2.2, 15.6),
      ctx.materials.toon(MARINA_COLORS.ferryHull)
    );
    ferryHull.position.y = 1.1;
    ferryHull.castShadow = true;
    ferryGroup.add(ferryHull);

    const ferryCabin = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 2.4, 9.5),
      ctx.materials.toon(MARINA_COLORS.ferryTrim)
    );
    ferryCabin.position.set(0, 3.2, -0.8);
    ferryGroup.add(ferryCabin);

    const ferryBeaconMat = ctx.materials.glow(MARINA_COLORS.fresnelGlow, 0.5);
    const ferryMastLight = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 10), ferryBeaconMat);
    ferryMastLight.position.set(0, 5.2, 2.2);
    ferryGroup.add(ferryMastLight);

    const ferryBuoyancy = createBuoyantBodyState(WATER_LEVEL_Y);

    // === Companion, Waypoint Router, Sonar Emitter, and Crosshair Command Controller ===
    // Station companion on the North Lighthouse Quay across the foggy channel for asymmetric co-op
    const companion = ctx.createCompanion([4.5, 0, -12.5]);
    const router = new CompanionWaypointRouter(companion);
    const sonarEmitter = new SonarWaveEmitter(6);

    const sonarTargets: SonarTargetSpec[] = [
      { id: 'buoy_occluded', position: new THREE.Vector3(-7.5, 1.0, -2.5), radius: 2.2 },
      { id: 'anchor_tee', position: new THREE.Vector3(0.0, 0.2, 1.4), radius: 2.6 },
      { id: 'anchor_skiff', position: new THREE.Vector3(0.0, 0.2, -5.4), radius: 2.6 },
      { id: 'ferry_silhouette', position: ferryStartPos.clone().add(new THREE.Vector3(0, 2.0, 0)), radius: 4.5 }
    ];

    // === Puzzle & Simulation State ===
    let simTime = 0;
    let playerPolarity: MagneticPolarity = 'N';
    let fresnelActive = false;
    let fresnelAutoSweep = false;
    let fresnelYawRad = 0.0; // 0 = straight south (+Z) from lighthouse at z=-21
    let fresnelSweepDone = false;
    let fogBellRungCount = 0;
    let fogBellSwingTimer = 0;
    let occludedAnchorRevealed = false;
    let signalFlagsRaised = false;
    let ferryProgress = 0;
    let beat1Done = false;
    let beat2Done = false;
    let beat3Done = false;

    let polarityPulseCount = 0;
    let cranePulseCount = 0;
    let craneResetCount = 0;
    let companionCmdCount = 0;
    let lastConeHitIds: string[] = [];
    let lastConeOccludedIds: string[] = [];
    let lastSonarHitIds: string[] = [];
    let lastPlayerPos = new THREE.Vector3(0, 1.65, 22);
    let lastPlayerForward = new THREE.Vector3(0, 0, -1);

    const activePulses: ActiveMagneticPulse[] = [];
    const activeSonarVisuals: ActiveSonarVisual[] = [];

    const spawnPulseRing = (origin: THREE.Vector3, polarity: MagneticPolarity, viaCrane: boolean) => {
      const ringMat = ctx.materials.glow(polarityColor(polarity), 1.45);
      ringMat.transparent = true;
      ringMat.opacity = 0.9;
      ringMat.side = THREE.DoubleSide;
      const ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.78, 28), ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.set(origin.x, WATER_LEVEL_Y + 0.35, origin.z);
      root.add(ringMesh);
      activePulses.push({
        origin: origin.clone(),
        polarity,
        viaCrane,
        age: 0,
        duration: 0.75,
        ringMesh,
        ringMat
      });
    };

    const spawnSonarRingVisual = (origin: THREE.Vector3, maxRadius: number, speed: number) => {
      const material = ctx.materials.glow(MARINA_COLORS.sonarGold, 1.35);
      material.transparent = true;
      material.opacity = 0.85;
      material.side = THREE.DoubleSide;
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.0, 36), material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(origin.x, WATER_LEVEL_Y + 0.45, origin.z);
      root.add(mesh);
      activeSonarVisuals.push({
        origin: origin.clone(),
        mesh,
        material,
        radius: 1.0,
        maxRadius,
        speed
      });
    };

    // === Local 2D Magnetic Dipole Pulse Impulse ===
    const applyMagneticPulse = (
      polarity: MagneticPolarity,
      emitterPos: THREE.Vector3,
      viaCrane: boolean
    ) => {
      polarityPulseCount++;
      if (viaCrane) cranePulseCount++;

      craneMagnetMat.color.setHex(polarityColor(polarity));
      craneMagnetMat.emissive.setHex(polarityColor(polarity));

      spawnPulseRing(emitterPos, polarity, viaCrane);
      ctx.audio.playChime(polarity === 'N' ? 2 : 0);

      for (const p of pontoons) {
        // Once a pontoon is magnetically locked into its mooring detent, keep it securely latched
        if (p.docked) continue;

        // Unlocked pontoons respond fully; fog-locked pontoons respond softly so player still feels polarity feedback
        const dx = emitterPos.x - p.x;
        const dz = emitterPos.z - p.z;
        const dist = Math.hypot(dx, dz);
        const maxRange = viaCrane ? 22.0 : 18.0;
        if (dist > maxRange || dist < 0.05) continue;

        const oppositePole = polarity !== p.polarity;
        const falloff = THREE.MathUtils.clamp(1.0 - dist / maxRange, 0.2, 1.0);
        const strength = (p.unlocked ? 2.4 : 0.9) * (viaCrane ? 1.25 : 1.0) * falloff;

        if (oppositePole) {
          // Opposite poles ATTRACT: pull smoothly toward mooring alignment & emitter
          const toMoorX = p.mooringX - p.x;
          const toMoorZ = p.mooringZ - p.z;
          const moorDist = Math.hypot(toMoorX, toMoorZ);
          if (p.unlocked && moorDist > 0.05) {
            p.vx += (toMoorX / moorDist) * strength;
            p.vz += (toMoorZ / moorDist) * strength;
          } else {
            p.vx += (dx / dist) * strength;
            p.vz += (dz / dist) * strength;
          }
          p.yawVel += clampAngleDiff(p.mooringYaw, p.yaw) * 0.45;
        } else {
          // Same poles REPEL: push away from emitter
          p.vx -= (dx / dist) * strength * 1.05;
          p.vz -= (dz / dist) * strength * 1.05;
          p.yawVel += (dx >= 0 ? -0.35 : 0.35) * falloff;
        }

        // Clamp immediate velocity so moving platform carry never teleports
        const speed = Math.hypot(p.vx, p.vz);
        if (speed > MAX_LINEAR_SPEED) {
          const s = MAX_LINEAR_SPEED / speed;
          p.vx *= s;
          p.vz *= s;
        }
        p.yawVel = THREE.MathUtils.clamp(p.yawVel, -MAX_YAW_RATE, MAX_YAW_RATE);
      }

      refreshHud();
    };

    const togglePolarityAndPulse = (origin?: THREE.Vector3, forceCrane?: boolean) => {
      playerPolarity = playerPolarity === 'N' ? 'S' : 'N';
      const playerRef = origin ?? lastPlayerPos;
      const nearCrane =
        forceCrane === true ||
        (forceCrane !== false &&
          Math.hypot(playerRef.x - CRANE_CONSOLE_POS.x, playerRef.z - CRANE_CONSOLE_POS.z) <=
            CRANE_CONSOLE_RADIUS);
      const emitterOrigin = nearCrane
        ? new THREE.Vector3(CRANE_CONSOLE_POS.x + 1.4, 1.5, CRANE_CONSOLE_POS.z - 2.6)
        : playerRef.clone();
      applyMagneticPulse(playerPolarity, emitterOrigin, nearCrane);
      ctx.hud.showToast(
        nearCrane
          ? `吊臂磁极切换 → ${polarityLabel(playerPolarity)}（异极相吸 / 同极相斥）`
          : `手持磁极脉冲 → ${polarityLabel(playerPolarity)}（异极相吸 / 同极相斥）`,
        1800
      );
    };

    const resetMisalignedPontoons = () => {
      craneResetCount++;
      ctx.audio.playInteract();
      for (const p of pontoons) {
        if (!p.docked) {
          p.x = p.initialX;
          p.z = p.initialZ;
          p.vx = 0;
          p.vz = 0;
          p.yaw = p.initialYaw;
          p.yawVel = 0;
        }
      }
      ctx.hud.showToast('吊臂复位卡扣已启动：漂偏浮桥已安全归回起始泊位。', 2200);
      refreshHud();
    };

    // === Companion Co-op Command Actions ([F]) ===
    const activateFresnelSweep = () => {
      fresnelActive = true;
      fresnelAutoSweep = true;
      fresnelSweepDone = true;
      fresnelBeamMesh.visible = true;
      ctx.audio.playAwakenChord();
      companion.say('菲涅尔雾灯启动！光束正在驱散航道浓雾，快用 [Q] 磁极脉冲把浮桥拼合起来！');
      ctx.hud.showToast('灯塔光束驱散海雾！浮桥磁极耦合已解锁，按 [Q] 切换 N/S 极吸引浮桥！', 2800);
      refreshHud();
    };

    const ringBrassFogBell = () => {
      fogBellRungCount++;
      fogBellSwingTimer = 1.6;
      const bellOrigin = new THREE.Vector3(-4.5, 4.8, -19.0);
      sonarEmitter.emit({
        origin: bellOrigin,
        direction: new THREE.Vector3(0, -0.1, 1).normalize(),
        halfAngleRad: Math.PI,
        speed: 18.0,
        maxRadius: 42.0,
        ringThickness: 2.4,
        pitchBand: 'low'
      });
      spawnSonarRingVisual(new THREE.Vector3(-4.5, WATER_LEVEL_Y + 0.4, -19.0), 38.0, 18.0);
      ctx.audio.playChime(4);
      companion.say('黄铜雾钟敲响！声呐环穿透海蚀岩后的浓雾，照亮了隐藏航标与磁锚！');
      ctx.hud.showToast('黄铜雾钟声呐发出！被岩柱遮挡的西侧航标与中北段磁锚已高亮！', 2600);
      refreshHud();
    };

    const raiseMaritimeSignalFlags = () => {
      if (!beat2Done) {
        companion.say('三段浮桥还没全部锁定成桥，先用 [Q] 把浮桥与玻璃底小艇拼好吧！');
        ctx.hud.showToast('提示：先将三段磁极浮桥全部对接锁定，再升起入港信号旗。', 2200);
        return;
      }
      signalFlagsRaised = true;
      beat3Done = true;
      companion.setState('celebrate');
      ctx.audio.playAwakenChord();
      companion.say('入港信号旗已升至最高点！沿海渡轮正在沿着灯塔光束驶入泊位！');
      ctx.hud.showToast('🎉 通关！磁极浮桥贯通、浓雾散尽，沿海渡轮顺利入港！', 4000);
      refreshHud();
    };

    const dispatchFresnelCommand = () => {
      router.setRoute(
        [
          {
            id: 'd32_wp_quay',
            position: new THREE.Vector3(7.0, 0.0, -13.0),
            toleranceM: 1.4,
            companionState: 'sprint',
            speech: '我去灯塔观景台启动菲涅尔雾灯！'
          },
          {
            id: 'd32_wp_fresnel',
            position: new THREE.Vector3(0.0, 4.0, -19.5),
            toleranceM: 1.4,
            companionState: 'hold',
            onArrive: activateFresnelSweep
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchFogBellCommand = () => {
      router.setRoute(
        [
          {
            id: 'd32_wp_fog_bell',
            position: new THREE.Vector3(-4.5, 4.0, -18.2),
            toleranceM: 1.4,
            companionState: 'hold',
            speech: '我去敲响黄铜雾钟，用声呐环探测海蚀岩后的隐藏航标！',
            onArrive: ringBrassFogBell
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchSignalFlagCommand = () => {
      router.setRoute(
        [
          {
            id: 'd32_wp_signal_flags',
            position: new THREE.Vector3(4.5, 4.0, -18.2),
            toleranceM: 1.4,
            companionState: 'sprint',
            speech: '我去升起航海信号旗，放行沿海渡轮靠泊！',
            onArrive: raiseMaritimeSignalFlags
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchTargetById = (targetId: string): boolean => {
      if (targetId === 'd32_cmd_fresnel') {
        dispatchFresnelCommand();
        return true;
      }
      if (targetId === 'd32_cmd_fog_bell') {
        dispatchFogBellCommand();
        return true;
      }
      if (targetId === 'd32_cmd_signal_flags') {
        dispatchSignalFlagCommand();
        return true;
      }
      return false;
    };

    const usesRuntimeCommandRegistry = typeof ctx.registerCommandTarget === 'function';
    const fallbackCommandTargets: CrosshairCommandTarget[] = [
      {
        id: 'd32_cmd_fresnel',
        label: '菲涅尔雾灯塔',
        actionVerb: '扫射驱雾光束',
        object: fresnelGroup,
        position: new THREE.Vector3(0, 6.2, -21),
        ringPosition: new THREE.Vector3(0, 4.05, -21),
        radius: 3.4,
        ringRadius: 1.1,
        enabled: true,
        onDispatch: dispatchFresnelCommand
      },
      {
        id: 'd32_cmd_fog_bell',
        label: '黄铜雾钟',
        actionVerb: '敲响声呐雾钟',
        object: fogBellGroup,
        position: new THREE.Vector3(-4.5, 5.2, -19),
        ringPosition: new THREE.Vector3(-4.5, 4.05, -19),
        radius: 2.8,
        ringRadius: 0.9,
        enabled: true,
        onDispatch: dispatchFogBellCommand
      },
      {
        id: 'd32_cmd_signal_flags',
        label: '航海信号旗架',
        actionVerb: '升旗放行渡轮',
        object: signalRackGroup,
        position: new THREE.Vector3(4.5, 5.8, -19),
        ringPosition: new THREE.Vector3(4.5, 4.05, -19),
        radius: 2.8,
        ringRadius: 0.9,
        enabled: true,
        onDispatch: dispatchSignalFlagCommand
      }
    ];

    const crosshairController = !usesRuntimeCommandRegistry
      ? new CrosshairCommandController({
          parent: root,
          materials: ctx.materials,
          hud: ctx.hud,
          defaultHint: '[Q] 切换 N/S 磁极脉冲 · [F] 指挥同伴操作雾灯/雾钟/信号旗 · [E] 吊臂复位',
          maxRange: 44,
          coneHalfAngleRad: THREE.MathUtils.degToRad(18),
          raycast: raycastFn,
          router,
          companion
        })
      : null;

    if (usesRuntimeCommandRegistry) {
      for (const spec of fallbackCommandTargets) {
        ctx.registerCommandTarget?.({
          id: spec.id,
          label: spec.label ?? spec.id,
          actionVerb: spec.actionVerb,
          object: spec.object,
          position: spec.position,
          ringPosition: spec.ringPosition,
          radius: spec.radius,
          ringRadius: spec.ringRadius,
          enabled: spec.enabled,
          onCommand: () => {
            dispatchTargetById(spec.id);
          }
        });
      }
    }

    const issueCompanionCommand = (info?: CompanionCommandInfo, explicitTargetId?: string) => {
      companionCmdCount++;
      if (ctx.audio.playCommandDispatch) {
        ctx.audio.playCommandDispatch();
      } else {
        ctx.audio.playInteract();
      }

      if (explicitTargetId && dispatchTargetById(explicitTargetId)) {
        return;
      }

      let aimedId = info?.targetId ?? null;
      if (!aimedId && info?.hitObject) {
        if (isDescendant(info.hitObject, fresnelGroup)) aimedId = 'd32_cmd_fresnel';
        else if (isDescendant(info.hitObject, fogBellGroup)) aimedId = 'd32_cmd_fog_bell';
        else if (isDescendant(info.hitObject, signalRackGroup)) aimedId = 'd32_cmd_signal_flags';
      }
      if (!aimedId) {
        aimedId = ctx.getHoveredCommandTarget?.()?.id ?? crosshairController?.getHoveredTarget()?.id ?? null;
      }
      if (aimedId && dispatchTargetById(aimedId)) {
        return;
      }

      // Graceful linear beat fallback when player presses [F] without aiming directly at a turret
      if (!fresnelSweepDone) {
        dispatchFresnelCommand();
      } else if (!occludedAnchorRevealed) {
        dispatchFogBellCommand();
      } else if (!beat3Done) {
        dispatchSignalFlagCommand();
      } else {
        ringBrassFogBell();
      }
    };

    const unsubTool = ctx.onActiveToolUse?.((_info: ActiveToolUseInfo) => {
      togglePolarityAndPulse();
    });
    const unsubCompanion = ctx.onCompanionCommand?.((info: CompanionCommandInfo) => {
      issueCompanionCommand(info);
    });

    // === Register Interactables ([E]) ===
    ctx.registerInteractable({
      id: 'd32_davit_crane_console',
      label: '操控磁力吊臂 / 复位漂偏浮桥',
      object: davitGroup,
      radius: 4.0,
      hint: '按 [E] 复位漂偏浮桥 · 按 [Q] 从吊臂发射强磁脉冲',
      onInteract: () => {
        const hasMisaligned = pontoons.some((p) => !p.docked);
        if (hasMisaligned) {
          resetMisalignedPontoons();
        } else {
          togglePolarityAndPulse(CRANE_CONSOLE_POS, true);
        }
      }
    });

    ctx.registerInteractable({
      id: 'd32_lighthouse_logbook',
      label: '查看灯塔气象与航道日志',
      object: fresnelGroup,
      radius: 4.5,
      hint: '按 [E] 切换雾灯自动扫射',
      onInteract: () => {
        if (!fresnelActive) {
          activateFresnelSweep();
        } else {
          fresnelAutoSweep = !fresnelAutoSweep;
          ctx.hud.showToast(fresnelAutoSweep ? '菲涅尔雾灯继续自动扫射。' : '菲涅尔雾灯已锁定当前方位。', 1800);
        }
      }
    });

    ctx.registerInteractable({
      id: 'd32_signal_flag_console',
      label: '升起入港信号旗（引导渡轮靠泊）',
      object: signalRackGroup,
      radius: 4.0,
      hint: '按 [E] 升旗放行沿海渡轮',
      onInteract: () => {
        raiseMaritimeSignalFlags();
      }
    });

    // === HUD Refresh ===
    const refreshHud = () => {
      const dockedCount = pontoons.filter((p) => p.docked).length;
      ctx.hud.setObjectives([
        {
          id: 'beat1',
          label: 'Beat 1 · [F] 启动菲涅尔雾灯驱雾，[Q] 异极吸引南段浮桥就位',
          done: beat1Done
        },
        {
          id: 'beat2',
          label: `Beat 2 · [F] 敲响黄铜雾钟声呐，拼合全港磁极浮桥 (${dockedCount}/3)`,
          done: beat2Done
        },
        {
          id: 'beat3',
          label: 'Beat 3 · [F] 升起航海信号旗，引导沿海渡轮入港靠泊',
          done: beat3Done
        }
      ]);

      const badge = beat3Done
        ? '渡轮已入港 · 航道畅通'
        : `磁极: ${polarityLabel(playerPolarity)} · 浮桥 ${dockedCount}/3`;
      ctx.hud.setStatusBadge(badge);

      const actions: CustomActionButton[] = [
        {
          id: 'd32_btn_polarity',
          label: `磁极脉冲 (${playerPolarity === 'N' ? '切S' : '切N'})`,
          hotkey: 'Q',
          active: playerPolarity === 'N',
          onClick: () => togglePolarityAndPulse()
        },
        {
          id: 'd32_btn_coop',
          label: !fresnelSweepDone ? '同伴: 扫射雾灯' : !occludedAnchorRevealed ? '同伴: 敲响雾钟' : '同伴: 升信号旗',
          hotkey: 'F',
          onClick: () => issueCompanionCommand()
        },
        {
          id: 'd32_btn_reset',
          label: '吊臂复位浮桥',
          hotkey: 'E',
          onClick: () => resetMisalignedPontoons()
        }
      ];
      ctx.hud.setCustomActions(actions);
    };

    ctx.hud.setHint('[Q] 切换 N/S 磁极脉冲 · [F] 指挥同伴操作雾灯/雾钟/信号旗 · [E] 吊臂复位');
    ctx.audio.startAmbience('waves');
    refreshHud();

    // === Core Simulation Step ===
    const stepCore = (dt: number, state: RuntimeState) => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      simTime += safeDt;
      lastPlayerPos.copy(state.playerPosition);
      lastPlayerForward.copy(state.playerForward);

      // 1. Update Fresnel Beacon Turret Sweep & Multi-Cone Occlusion Evaluation
      if (fresnelActive && fresnelAutoSweep) {
        fresnelYawRad = Math.sin(simTime * 0.55) * 0.52;
      }
      turretHead.rotation.y = fresnelYawRad;
      fresnelBeamMesh.visible = fresnelActive;

      const beamDir = new THREE.Vector3(Math.sin(fresnelYawRad), -0.18, Math.cos(fresnelYawRad)).normalize();
      const coneTargets: ConeTargetSpec[] = [
        ...buoys.map((b) => ({
          id: b.id,
          position: b.position,
          radius: b.id === 'buoy_occluded' ? 1.15 : 1.8
        })),
        ...pontoons.map((p) => ({
          id: p.id,
          position: new THREE.Vector3(p.x, 0.45, p.z),
          radius: 2.8
        }))
      ];

      if (fresnelActive) {
        const queries: DirectionalConeQuery[] = [
          {
            origin: FRESNEL_ORIGIN,
            direction: beamDir,
            halfAngleRad: FRESNEL_HALF_ANGLE_RAD,
            maxRange: FRESNEL_MAX_RANGE,
            isOccluded: isBeamOccluded,
            occlusionMarginM: 0.45
          }
        ];
        const coneRes = evaluateMultiCone(queries, coneTargets);
        lastConeHitIds = Array.from(coneRes.hitIds);
        lastConeOccludedIds = Array.from(coneRes.occludedIds);

        for (const b of buoys) {
          b.occludedByRock = coneRes.occludedIds.has(b.id);
          if (coneRes.hitIds.has(b.id)) {
            b.revealed = true;
          }
        }
        // Unlock south & mid pontoons when swept by the unoccluded Fresnel beam
        for (const p of pontoons) {
          if (coneRes.hitIds.has(p.id) || fresnelSweepDone) {
            if (p.id === 'barge_south' || occludedAnchorRevealed) {
              p.unlocked = true;
            }
          }
        }
      } else {
        lastConeHitIds = [];
        lastConeOccludedIds = [];
      }

      // 2. Step Fog-Bell Sonar Wave Emitter
      const sonarEvents = sonarEmitter.step(safeDt, sonarTargets);
      if (sonarEvents.length > 0) {
        for (const ev of sonarEvents) {
          if (!lastSonarHitIds.includes(ev.targetId)) {
            lastSonarHitIds.push(ev.targetId);
          }
          if (ev.targetId === 'buoy_occluded') {
            const occBuoy = buoys.find((b) => b.id === 'buoy_occluded');
            if (occBuoy) occBuoy.revealed = true;
            occludedAnchorRevealed = true;
          }
          if (ev.targetId === 'anchor_tee' || ev.targetId === 'anchor_skiff') {
            occludedAnchorRevealed = true;
            getPontoon('barge_tee').unlocked = true;
            getPontoon('skiff_north').unlocked = true;
          }
          if (ev.targetId === 'ferry_silhouette') {
            ferryBeaconMat.emissiveIntensity = 1.6;
          }
        }
        refreshHud();
      }

      // 3. Animate Sea Fog Dissipation inside/near active Fresnel Beam
      for (const bank of fogBanks) {
        let targetClear = beat3Done ? 0.92 : 0.0;
        if (fresnelActive) {
          const toBank = bank.basePos.clone().sub(FRESNEL_ORIGIN);
          const dist = toBank.length();
          if (dist < FRESNEL_MAX_RANGE) {
            const cosA = beamDir.dot(toBank.normalize());
            if (Math.acos(THREE.MathUtils.clamp(cosA, -1, 1)) <= FRESNEL_HALF_ANGLE_RAD * 1.25) {
              targetClear = Math.max(targetClear, 0.85);
            }
          }
        }
        if (occludedAnchorRevealed && bank.basePos.x < -3) {
          targetClear = Math.max(targetClear, 0.65);
        }
        bank.clearedAmount = THREE.MathUtils.lerp(bank.clearedAmount, targetClear, Math.min(1, safeDt * 2.2));
        bank.material.opacity = bank.baseOpacity * (1 - bank.clearedAmount);
        bank.mesh.visible = bank.material.opacity > 0.02;
        bank.mesh.position.x = bank.basePos.x + Math.sin(simTime * 0.35 + bank.basePos.z) * 0.55;
      }

      // 4. Step Local 2D Magnetic Dipole Solver + Buoyancy on all Floating Pontoons
      const decayLin = Math.exp(-LINEAR_DAMPING * safeDt);
      const decayAng = Math.exp(-ANGULAR_DAMPING * safeDt);

      for (const p of pontoons) {
        if (p.unlocked && !p.docked) {
          const dxM = p.mooringX - p.x;
          const dzM = p.mooringZ - p.z;
          const distM = Math.hypot(dxM, dzM);
          // Spring-damped magnetic mooring detent when drawn close to mooring socket
          if (distM < 3.0) {
            const pull = 3.6;
            p.vx += dxM * pull * safeDt;
            p.vz += dzM * pull * safeDt;
            p.yawVel += clampAngleDiff(p.mooringYaw, p.yaw) * 2.8 * safeDt;
          }
          if (distM < 0.55 && Math.hypot(p.vx, p.vz) < 1.45) {
            p.docked = true;
            p.x = p.mooringX;
            p.z = p.mooringZ;
            p.yaw = p.mooringYaw;
            p.vx = 0;
            p.vz = 0;
            p.yawVel = 0;
            ctx.audio.playChime(3);
            ctx.hud.showToast(`${p.label} 已磁力锁定至航道泊位！`, 2000);
          }
        }

        if (!p.docked) {
          p.vx *= decayLin;
          p.vz *= decayLin;
          p.yawVel *= decayAng;

          // Clamp linear speed & yaw rate so CollisionWorld moving carry stays smooth
          const speed = Math.hypot(p.vx, p.vz);
          if (speed > MAX_LINEAR_SPEED) {
            const scale = MAX_LINEAR_SPEED / speed;
            p.vx *= scale;
            p.vz *= scale;
          }
          p.yawVel = THREE.MathUtils.clamp(p.yawVel, -MAX_YAW_RATE, MAX_YAW_RATE);

          p.x = THREE.MathUtils.clamp(p.x + p.vx * safeDt, p.boundsMinX, p.boundsMaxX);
          p.z = THREE.MathUtils.clamp(p.z + p.vz * safeDt, p.boundsMinZ, p.boundsMaxZ);
          p.yaw += p.yawVel * safeDt;
        }

        // Layer calm vertical heave, pitch, and roll from src/engine/hydrology.ts
        const linearSpeed = Math.hypot(p.vx, p.vz);
        p.buoyancy = stepBuoyantBody(
          p.buoyancy,
          {
            waterHeightM: WATER_LEVEL_Y,
            waveSlopeX: Math.sin(simTime * 1.1 + p.phaseOffset) * 0.014,
            waveSlopeZ: Math.cos(simTime * 0.95 + p.phaseOffset) * 0.014,
            turbulence: p.docked ? 0.08 : 0.18,
            timeSec: simTime + p.phaseOffset,
            forwardSpeed: linearSpeed * 0.4,
            turnRate: p.yawVel
          },
          safeDt,
          {
            draftOffsetM: 0.06,
            maxHeaveOffsetM: 0.22,
            maxPitchRad: 0.08,
            maxRollRad: 0.09
          }
        );

        p.group.position.set(p.x, p.buoyancy.y, p.z);
        p.group.rotation.set(p.buoyancy.pitch, p.yaw, p.buoyancy.roll);
        p.group.updateMatrixWorld(true);

        // Visual feedback for polarity ring & mooring socket
        p.polarityRingMat.emissiveIntensity = p.docked ? 1.55 : p.unlocked ? 1.05 : 0.45;
        p.socketRingMat.color.setHex(p.docked ? MARINA_COLORS.signalMint : MARINA_COLORS.sonarGold);
        p.socketRingMat.emissive.setHex(p.docked ? MARINA_COLORS.signalMint : MARINA_COLORS.sonarGold);
        p.socketRingMat.opacity = p.docked ? 0.85 : p.unlocked ? 0.65 : 0.25;
      }

      // Sync CollisionWorld dynamic walkable deltas so actors standing on moving pontoons ride smoothly
      ctx.collision?.updateMovingPlatforms();

      // Update Beat 1 & Beat 2 progression
      const southDocked = getPontoon('barge_south').docked;
      const teeDocked = getPontoon('barge_tee').docked;
      const skiffDocked = getPontoon('skiff_north').docked;

      if (!beat1Done && fresnelSweepDone && southDocked) {
        beat1Done = true;
        refreshHud();
      }
      if (!beat2Done && southDocked && teeDocked && skiffDocked) {
        beat2Done = true;
        ctx.audio.playAwakenChord();
        ctx.hud.showToast('三段磁极浮桥已全部拼合！前往北岸并按 [F] 升起信号旗引导渡轮入港！', 3200);
        refreshHud();
      }

      // 5. Buoyancy & Lantern Glow on Channel Buoys
      for (const b of buoys) {
        b.buoyancy = stepBuoyantBody(
          b.buoyancy,
          {
            waterHeightM: WATER_LEVEL_Y,
            turbulence: 0.22,
            timeSec: simTime + b.phaseOffset
          },
          safeDt,
          { draftOffsetM: 0.05, maxHeaveOffsetM: 0.2, maxPitchRad: 0.12, maxRollRad: 0.12 }
        );
        b.group.position.y = b.buoyancy.y;
        b.group.rotation.set(b.buoyancy.pitch, 0, b.buoyancy.roll);
        const pulse = b.revealed ? 1.35 + 0.35 * Math.sin(simTime * 3.5 + b.phaseOffset) : 0.2;
        b.lanternMat.emissiveIntensity = pulse;
      }

      // 6. Animate Davit Crane Boom, Fog Bell Swing, Signal Flags, and Ferry Arrival
      craneBoomPivot.rotation.y = Math.sin(simTime * 0.45) * 0.16;

      if (fogBellSwingTimer > 0) {
        fogBellSwingTimer = Math.max(0, fogBellSwingTimer - safeDt);
        fogBellSwingPivot.rotation.z = Math.sin(simTime * 14.0) * 0.45 * (fogBellSwingTimer / 1.6);
      } else {
        fogBellSwingPivot.rotation.z = 0;
      }

      const targetFlagY = signalFlagsRaised ? 2.65 : 0.8;
      flagBannerGroup.position.y = THREE.MathUtils.lerp(
        flagBannerGroup.position.y,
        targetFlagY,
        Math.min(1, safeDt * 3.0)
      );

      if (beat3Done) {
        ferryProgress = Math.min(1, ferryProgress + safeDt * 0.18);
      }
      const ferryPos = ferryStartPos.clone().lerp(ferryBerthPos, ferryProgress);
      const nextFerryBuoy = stepBuoyantBody(
        ferryBuoyancy,
        {
          waterHeightM: WATER_LEVEL_Y,
          turbulence: 0.15,
          timeSec: simTime * 0.8,
          forwardSpeed: beat3Done && ferryProgress < 1 ? 1.2 : 0
        },
        safeDt,
        { draftOffsetM: 0.1, maxHeaveOffsetM: 0.18, maxPitchRad: 0.05, maxRollRad: 0.06 }
      );
      ferryBuoyancy.y = nextFerryBuoy.y;
      ferryBuoyancy.vy = nextFerryBuoy.vy;
      ferryBuoyancy.pitch = nextFerryBuoy.pitch;
      ferryBuoyancy.pitchVel = nextFerryBuoy.pitchVel;
      ferryBuoyancy.roll = nextFerryBuoy.roll;
      ferryBuoyancy.rollVel = nextFerryBuoy.rollVel;
      ferryGroup.position.set(ferryPos.x, ferryBuoyancy.y, ferryPos.z);
      ferryGroup.rotation.set(ferryBuoyancy.pitch, -Math.PI / 2, ferryBuoyancy.roll);

      // 7. Animate Expanding Magnetic Pulse Rings & Sonar Rings
      for (let i = activePulses.length - 1; i >= 0; i--) {
        const pulse = activePulses[i];
        pulse.age += safeDt;
        const t = pulse.age / pulse.duration;
        if (t >= 1) {
          root.remove(pulse.ringMesh);
          pulse.ringMesh.geometry.dispose();
          pulse.ringMat.dispose();
          activePulses.splice(i, 1);
          continue;
        }
        const scale = 1 + t * (pulse.viaCrane ? 16 : 12);
        pulse.ringMesh.scale.set(scale, scale, 1);
        pulse.ringMat.opacity = (1 - t) * 0.85;
      }

      for (let i = activeSonarVisuals.length - 1; i >= 0; i--) {
        const vis = activeSonarVisuals[i];
        vis.radius += vis.speed * safeDt;
        if (vis.radius >= vis.maxRadius) {
          root.remove(vis.mesh);
          vis.mesh.geometry.dispose();
          vis.material.dispose();
          activeSonarVisuals.splice(i, 1);
          continue;
        }
        vis.mesh.scale.set(vis.radius, vis.radius, 1);
        vis.material.opacity = (1 - vis.radius / vis.maxRadius) * 0.8;
      }

      // 8. Update Crosshair Command Controller & Companion Router
      if (!usesRuntimeCommandRegistry && crosshairController) {
        if (state.cameraMode === 'photo' || beat3Done) {
          crosshairController.clearHover();
        } else {
          crosshairController.update(safeDt, state.playerPosition, state.playerForward, fallbackCommandTargets);
        }
      }
      router.update();
    };

    const debugHandle: D32DebugHandle = {
      setPlayerPolarity(polarity) {
        playerPolarity = polarity;
        refreshHud();
      },
      togglePolarityAndPulse(origin, useCrane) {
        togglePolarityAndPulse(origin, useCrane);
      },
      emitPolarityPulse(polarity, origin, useCrane) {
        playerPolarity = polarity;
        applyMagneticPulse(polarity, origin ?? lastPlayerPos.clone(), Boolean(useCrane));
      },
      setFresnelSweepYaw(yawRad, active = true) {
        fresnelActive = active;
        fresnelAutoSweep = false;
        fresnelYawRad = yawRad;
        fresnelBeamMesh.visible = active;
      },
      triggerCompanionCommand(targetId) {
        issueCompanionCommand(undefined, targetId);
      },
      resetMisalignedPontoons() {
        resetMisalignedPontoons();
      },
      stepSimulation(
        dt,
        playerPos = new THREE.Vector3(0, 1.65, 22),
        playerForward = new THREE.Vector3(0, 0, -1)
      ) {
        const st: RuntimeState = {
          elapsed: simTime,
          cameraMode: 'first-person',
          playerPosition: playerPos,
          playerForward,
          playerSpeed: 0,
          idleSeconds: 0
        };
        stepCore(dt, st);
        companion.update(dt, st);
      }
    };

    return {
      update(dt: number, state: RuntimeState) {
        stepCore(dt, state);
      },

      getStateSnapshot() {
        return {
          playerPolarity,
          fresnelActive,
          fresnelSweepDone,
          fresnelYawRad: Number(fresnelYawRad.toFixed(3)),
          fogBellRungCount,
          occludedAnchorRevealed,
          signalFlagsRaised,
          ferryProgress: Number(ferryProgress.toFixed(2)),
          beat1Done,
          beat2Done,
          beat3Done,
          polarityPulseCount,
          cranePulseCount,
          craneResetCount,
          companionCmdCount,
          dockedPontoons: pontoons.filter((p) => p.docked).map((p) => p.id),
          pontoons: pontoons.map((p) => ({
            id: p.id,
            polarity: p.polarity,
            x: Number(p.x.toFixed(2)),
            z: Number(p.z.toFixed(2)),
            unlocked: p.unlocked,
            docked: p.docked
          })),
          revealedBuoys: buoys.filter((b) => b.revealed).map((b) => b.id),
          lastConeHitIds,
          lastConeOccludedIds,
          lastSonarHitIds,
          companionState: companion.getState(),
          _debug: debugHandle
        };
      },

      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];
        const stepFrames = (count: number, playerPos = new THREE.Vector3(0, 1.65, 14)) => {
          for (let i = 0; i < count; i++) {
            debugHandle.stepSimulation(1 / 30, playerPos, new THREE.Vector3(0, 0, -1));
          }
        };

        // 0. Verify Fresnel beam rock-stack occlusion on west buoy_occluded vs unoccluded hit on buoy_south
        const dirToOccluded = new THREE.Vector3(-7.5, 1.0, -2.5).sub(FRESNEL_ORIGIN);
        const yawToOccluded = Math.atan2(dirToOccluded.x, dirToOccluded.z);
        debugHandle.setFresnelSweepYaw(yawToOccluded, true);
        stepFrames(2);
        const occludedWestBuoy = lastConeOccludedIds.includes('buoy_occluded');
        steps.push(`fresnel_occlusion=${occludedWestBuoy}`);

        // 1. Beat 1: Companion sweeps Fresnel turret -> clears fog & unlocks barge_south; test repulsion vs attraction & moving carry
        debugHandle.triggerCompanionCommand('d32_cmd_fresnel');
        stepFrames(220, new THREE.Vector3(-6, 1.65, 14));
        const southBarge = getPontoon('barge_south');
        // Aim Fresnel beam at south channel to confirm unoccluded hit
        debugHandle.setFresnelSweepYaw(-0.12, true);
        stepFrames(4, new THREE.Vector3(-6, 1.65, 14));
        const unoccludedSouthHit = lastConeHitIds.includes('buoy_south') || lastConeHitIds.includes('barge_south');

        // Test same-pole repulsion (N pulse on N pontoon pushes it away from crane/pier)
        const xBeforeRepel = southBarge.x;
        debugHandle.emitPolarityPulse('N', new THREE.Vector3(0, 1.5, 12), false);
        stepFrames(10, new THREE.Vector3(0, 1.65, 12));
        const repelledAway = Math.abs(southBarge.x - southBarge.mooringX) > Math.abs(xBeforeRepel - southBarge.mooringX) - 0.05;

        // Test crane reset detent recovery
        debugHandle.resetMisalignedPontoons();
        stepFrames(2, new THREE.Vector3(-6, 1.65, 14));

        // Test opposite-pole attraction (S pulse on N pontoon) & verify CollisionWorld moving platform carry
        debugHandle.emitPolarityPulse('S', new THREE.Vector3(0, 1.5, 12), true);
        stepFrames(2, new THREE.Vector3(southBarge.x, southBarge.buoyancy.y + southBarge.deckHeight, southBarge.z));
        const movingSupport = ctx.collision?.sampleSupportHeight(
          southBarge.x,
          southBarge.z,
          southBarge.buoyancy.y + southBarge.deckHeight + 0.15,
          0.85,
          terrainHeight
        );
        const carryOk =
          movingSupport !== undefined &&
          movingSupport.supportId === southBarge.walkableId &&
          movingSupport.delta.length() > 0.0005 &&
          movingSupport.delta.length() < 0.25;

        // Pulse S to dock barge_south cleanly
        for (let pulse = 0; pulse < 5 && !southBarge.docked; pulse++) {
          debugHandle.emitPolarityPulse('S', new THREE.Vector3(0, 1.5, 12), true);
          stepFrames(25, new THREE.Vector3(0, 1.65, 12));
        }
        steps.push(
          `beat1_hit=${unoccludedSouthHit},repel=${repelledAway},carry=${carryOk},south_docked=${southBarge.docked}`
        );

        // 2. Beat 2: Companion rings brass fog bell -> SonarWaveEmitter exposes occluded buoy & mid/north anchors
        debugHandle.triggerCompanionCommand('d32_cmd_fog_bell');
        stepFrames(160, new THREE.Vector3(0, 1.65, 8));
        const sonarFoundOccluded = lastSonarHitIds.includes('buoy_occluded') && occludedAnchorRevealed;

        // Attract barge_tee (S polarity -> pulse N) and skiff_north (N polarity -> pulse S) into mooring detents
        const teeBarge = getPontoon('barge_tee');
        const northSkiff = getPontoon('skiff_north');
        for (let pulse = 0; pulse < 10 && !teeBarge.docked; pulse++) {
          debugHandle.emitPolarityPulse('N', new THREE.Vector3(0, 1.5, 5.5), false);
          stepFrames(28, new THREE.Vector3(0, 1.65, 5.5));
        }
        for (let pulse = 0; pulse < 10 && !northSkiff.docked; pulse++) {
          debugHandle.emitPolarityPulse('S', new THREE.Vector3(0, 1.5, -1.0), false);
          stepFrames(28, new THREE.Vector3(0, 1.65, -1.0));
        }
        steps.push(
          `beat2_sonar=${sonarFoundOccluded},tee_docked=${teeBarge.docked},skiff_docked=${northSkiff.docked},beat2=${beat2Done}`
        );

        // 3. Beat 3: Companion raises maritime signal flags -> coastal ferry approaches berth
        debugHandle.triggerCompanionCommand('d32_cmd_signal_flags');
        stepFrames(160, new THREE.Vector3(0, 1.65, -11));
        steps.push(`beat3_flags=${signalFlagsRaised},ferry_progress=${ferryProgress.toFixed(2)},done=${beat3Done}`);

        const passed =
          occludedWestBuoy &&
          unoccludedSouthHit &&
          repelledAway &&
          carryOk &&
          southBarge.docked &&
          sonarFoundOccluded &&
          teeBarge.docked &&
          northSkiff.docked &&
          beat1Done &&
          beat2Done &&
          beat3Done &&
          ferryProgress > 0.2;

        return {
          passed,
          steps,
          details: {
            occludedWestBuoy,
            unoccludedSouthHit,
            repelledAway,
            carryOk,
            sonarFoundOccluded,
            beat1Done,
            beat2Done,
            beat3Done,
            ferryProgress
          }
        };
      },

      dispose() {
        unsubTool?.();
        unsubCompanion?.();
        ctx.unregisterCommandTarget?.('d32_cmd_fresnel');
        ctx.unregisterCommandTarget?.('d32_cmd_fog_bell');
        ctx.unregisterCommandTarget?.('d32_cmd_signal_flags');
        crosshairController?.dispose();
        router.cancel();
        sonarEmitter.clear();
        ctx.hud.setCustomActions([]);
        atmosphere?.dispose();
        disposeObjectTree(root);
        ctx.scene.remove(root);
      }
    };
  }
};

export default d32MagneticMarinaBeacon;
