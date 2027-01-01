import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import {
  CompanionWaypointRouter,
  CrosshairCommandController,
  createMeshOcclusionChecker,
  evaluateMultiCone,
  type ConeTargetSpec,
  type CrosshairCommandTarget,
  type DirectionalConeQuery
} from '../../engine/coop-mechanics';
import { hasOpenModalDialog } from '../../engine/controls';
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

const CHRONO_COLORS = {
  amberBeam: 0xffc857,
  amberGlow: 0xffe08a,
  cyanTime: 0x6fd8e8,
  brass: 0xcfa24a,
  bronze: 0x8d6938,
  iron: 0x3b424d,
  limestone: 0xe6dcc9,
  oak: 0x8f623d,
  waterFlow: 0x52a6c9,
  waterFrozen: 0xf7c96d,
  prismCrystal: 0xd8f5ff,
  auroraMint: 0x7ef2c8,
  auroraGold: 0xffe394
} as const;

const CONE_HALF_ANGLE_RAD = THREE.MathUtils.degToRad(26);
const CONE_MAX_RANGE = 26;

export interface D20DebugHandle {
  setAimOverride: (origin: THREE.Vector3, direction: THREE.Vector3) => void;
  clearAimOverride: () => void;
  setFlashlightLatched: (on: boolean) => void;
  triggerCompanionCommand: () => void;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
}

const terrainHeight = (x: number, z: number): number => {
  // Tier 3 Sanctuary & Lighthouse Gallery (z <= -20)
  if (z <= -20 && Math.abs(x) <= 15) return 6.0;
  // Transition ramp zone between Tier 2 and Tier 3 (-20 < z < -14)
  if (z < -14 && z > -20 && Math.abs(x) <= 15) {
    if ((x >= -9 && x <= -3) || (x >= 6 && x <= 10)) {
      const t = THREE.MathUtils.clamp((-14 - z) / 6, 0, 1);
      return 3.0 + t * 3.0;
    }
    return 3.0;
  }
  // Tier 2 North Cliff Terrace (-14 <= z <= -7)
  if (z <= -7 && z >= -14 && Math.abs(x) <= 15) return 3.0;
  // South Arrival Pier & Coastal Promenade (z >= 6)
  if (z >= 6 && Math.abs(x) <= 15) return 0.0;
  // Tidal sea channel floor
  return -0.6;
};

const blueprint = blueprintData as DioramaBlueprint;

const SKIP_BLUEPRINT_IDS = [
  'd20_beat1_tidal_gate',
  'd20_beat2_pendulum_bridge',
  'd20_beat2_gangway_bridge',
  'd20_beat3_waterfall_stair',
  'd20_beat4_prism_stand',
  'd20_beat4_gate_left',
  'd20_beat4_gate_right'
];

export const d20ChronoFlashlight: DioramaModule = {
  meta: {
    id: 'd20_chrono_flashlight',
    title: 'D20 · 时停手电筒灯塔（Chrono-Flashlight Co-op）',
    subtitle: '主角用时停手电筒定格潮汐闸门、巨型钟摆与瀑布冰阶，[F] 指挥 AI 同伴接力穿越并举起棱镜分光双冻结。',
    theme: '海岸灯塔 · 时停协同',
    mechanics: ['时停光锥', '遮挡判定', '钟摆接力', '瀑布凝冰', '棱镜分光', '双人协同'],
    tags: ['co-op', 'chrono', 'lighthouse', 'expansion-assets', 'it-takes-two'],
    inspirations: ['It Takes Two', 'Braid', 'The Legend of Zelda: Breath of the Wild'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 22],
    spawnLookAt: [0, 3.0, 6],
    boundsRadius: 44
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);

    const atmosphere = ctx.applyAtmosphere?.('coastal', {
      shadowFrustumExtent: 46,
      practicalLights: [
        { position: [0, 10.2, -34], color: CHRONO_COLORS.amberGlow, intensity: 2.2, distance: 22 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    // Apply expansion-asset blueprint with auto-colliders (excluding hero dynamic gates/bridges)
    const built = ctx.applyBlueprint(blueprint, SKIP_BLUEPRINT_IDS, {
      autoCollide: true,
      excludeCollisionIds: [
        ...SKIP_BLUEPRINT_IDS,
        'd20_south_pier_deck',
        'd20_tier2_cliff_west',
        'd20_tier2_cliff_east',
        'd20_tier2_stairway_west',
        'd20_lighthouse_gallery'
      ]
    });

    // === Grounded Terraces & Coastal Sea ===
    const stoneMat = ctx.materials.matte(CHRONO_COLORS.limestone, { surface: 'stone' });
    const cliffMat = ctx.materials.toon(0x8a877d, { surface: 'stone' });
    const waterMat = ctx.materials.water(0x3a88a8, 0.86, { surface: 'water' });
    const brassMat = ctx.materials.matte(CHRONO_COLORS.brass);
    const ironMat = ctx.materials.matte(CHRONO_COLORS.iron);
    const oakMat = ctx.materials.toon(CHRONO_COLORS.oak, { surface: 'timber' });

    const seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), waterMat);
    seaMesh.rotation.x = -Math.PI / 2;
    seaMesh.position.set(0, -0.35, -4);
    seaMesh.receiveShadow = true;
    root.add(seaMesh);

    const addTerrace = (
      id: string,
      cx: number,
      cz: number,
      w: number,
      topY: number,
      d: number,
      mat: THREE.Material
    ) => {
      const h = topY + 1.2;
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

    // Tier 1 South Promenade (Y=0)
    addTerrace('d20_walk_tier1', 0, 16, 30, 0.0, 20, stoneMat);
    // Tier 2 North Cliff Terrace (Y=3)
    addTerrace('d20_walk_tier2', 0, -10.5, 30, 3.0, 7.0, cliffMat);
    // Tier 3 Sanctuary & Lighthouse Terrace (Y=6)
    addTerrace('d20_walk_tier3', 0, -28, 30, 6.0, 16.0, stoneMat);

    // West Stairway Tier 2 -> Tier 3 (locked until Beat 3 counterweight pulled)
    const westStairBlockerId = 'd20_west_stair_gate_blocker';
    ctx.collision?.addWalkable({
      id: 'd20_walk_west_stair',
      kind: 'stairs',
      center: [-6, 3.0, -17],
      size: [6, 3.0, 6],
      rampAxis: '-z'
    });
    ctx.collision?.addBlocker({
      id: westStairBlockerId,
      center: [-6, 3.0, -14.0],
      size: [6, 3.0, 0.8]
    });

    const westStairBarrier = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 2.2, 0.35),
      ctx.materials.toon(CHRONO_COLORS.bronze)
    );
    westStairBarrier.position.set(-6, 4.1, -14.0);
    root.add(westStairBarrier);

    // === Solid Occluder Wall / Columns for Cone Occlusion ===
    const occluderObjects: THREE.Object3D[] = [];
    const occluderCols = built.objectsById.get('d20_occluder_columns');
    if (occluderCols) {
      occluderObjects.push(occluderCols);
    }
    const stoneWallOccluder = new THREE.Mesh(new THREE.BoxGeometry(3.6, 3.6, 0.9), stoneMat);
    stoneWallOccluder.position.set(-2.4, 1.8, 15.5);
    stoneWallOccluder.castShadow = true;
    stoneWallOccluder.receiveShadow = true;
    root.add(stoneWallOccluder);
    occluderObjects.push(stoneWallOccluder);

    // === Helper: Frozen Amber Halo ===
    const createFreezeHalo = (radius: number, height: number): THREE.Mesh => {
      const halo = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, height, 14, 1, true),
        new THREE.MeshBasicMaterial({
          color: CHRONO_COLORS.amberGlow,
          wireframe: true,
          transparent: true,
          opacity: 0.72
        })
      );
      halo.visible = false;
      return halo;
    };

    // === BEAT 1: Tidal Crushing Sluice Gate (z = 12) ===
    const gate1Group = new THREE.Group();
    gate1Group.position.set(0, 0, 12);
    root.add(gate1Group);

    for (const side of [-2.4, 2.4]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(1.1, 4.6, 1.3), stoneMat);
      pier.position.set(side, 2.3, 0);
      pier.castShadow = true;
      gate1Group.add(pier);
      ctx.collision?.addBlocker({
        id: `d20_gate1_pier_${side < 0 ? 'w' : 'e'}`,
        center: [side, 0, 12],
        size: [1.1, 4.6, 1.3]
      });
    }
    const gate1Lintel = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.9, 1.4), stoneMat);
    gate1Lintel.position.set(0, 4.8, 0);
    gate1Group.add(gate1Lintel);

    const gate1Leaf = new THREE.Mesh(new THREE.BoxGeometry(3.6, 3.6, 0.45), ironMat);
    gate1Leaf.position.set(0, 1.8, 0);
    gate1Leaf.castShadow = true;
    gate1Group.add(gate1Leaf);

    const gate1Halo = createFreezeHalo(2.1, 3.8);
    gate1Halo.position.set(0, 2.0, 0);
    gate1Group.add(gate1Halo);

    const gate1LockOrbMat = ctx.materials.glow(0xd96b5c, 1.1);
    const gate1LockOrb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 12), gate1LockOrbMat);
    gate1LockOrb.position.set(0, 4.8, 0.8);
    gate1Group.add(gate1LockOrb);

    ctx.collision?.addBlocker({
      id: 'd20_gate1_leaf_blocker',
      center: [0, 0, 12],
      size: [3.6, 3.6, 0.6]
    });

    // === BEAT 2: Giant Brass Pendulum Carrier & Lowerable Timber Gangway ===
    const pendulumPivot = new THREE.Group();
    pendulumPivot.position.set(0, 9.2, -1.0);
    root.add(pendulumPivot);

    const pendulumArm = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 7.2, 10), brassMat);
    pendulumArm.position.set(0, -3.6, 0);
    pendulumPivot.add(pendulumArm);

    const pendulumDeck = new THREE.Group();
    pendulumDeck.position.set(0, -7.2, 0);
    pendulumPivot.add(pendulumDeck);

    const pendulumPlate = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.35, 2.6), oakMat);
    pendulumPlate.castShadow = true;
    pendulumPlate.receiveShadow = true;
    pendulumDeck.add(pendulumPlate);

    const pendulumRing = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.1, 8, 20), brassMat);
    pendulumRing.rotation.x = Math.PI / 2;
    pendulumRing.position.y = 0.25;
    pendulumDeck.add(pendulumRing);

    const pendulumHalo = createFreezeHalo(2.0, 2.0);
    pendulumHalo.position.y = 0.8;
    pendulumDeck.add(pendulumHalo);

    // Lowerable timber gangway bridge (at x=4, z=-7..6)
    const gangwayPivot = new THREE.Group();
    gangwayPivot.position.set(4, 3.0, -7.0);
    root.add(gangwayPivot);

    const gangwayPlank = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.26, 13.4), oakMat);
    gangwayPlank.position.set(0, -0.13, 6.7);
    gangwayPlank.castShadow = true;
    gangwayPlank.receiveShadow = true;
    gangwayPivot.add(gangwayPlank);
    // Raised vertically until companion lowers it
    gangwayPivot.rotation.x = -1.25;

    ctx.collision?.addWalkable({
      id: 'd20_walk_gangway_bridge',
      kind: 'ramp',
      center: [4, 0.0, -0.5],
      size: [3.0, 3.0, 13.4],
      rampAxis: '-z',
      enabled: false
    });

    // === BEAT 3: Dynamic Waterfall -> Frozen Amber Ice-Stair ===
    const waterfallGroup = new THREE.Group();
    waterfallGroup.position.set(8, 3.0, -17.0);
    root.add(waterfallGroup);

    const waterfallMat = ctx.materials.toon(CHRONO_COLORS.waterFlow, {
      transparent: true,
      opacity: 0.72,
      emissive: 0x2a6a8a,
      emissiveIntensity: 0.35
    });
    const waterfallSteps: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.48, 1.05), waterfallMat);
      step.position.set(0, 0.25 + i * 0.5, 2.5 - i * 1.0);
      step.castShadow = true;
      step.receiveShadow = true;
      waterfallGroup.add(step);
      waterfallSteps.push(step);
    }
    const waterfallHalo = createFreezeHalo(2.3, 3.6);
    waterfallHalo.position.set(0, 1.8, 0);
    waterfallGroup.add(waterfallHalo);

    ctx.collision?.addWalkable({
      id: 'd20_walk_waterfall_stair',
      kind: 'stairs',
      center: [8, 3.0, -17.0],
      size: [3.0, 3.0, 6.0],
      rampAxis: '-z',
      enabled: false
    });

    // === BEAT 4: Central Prism Stand & Twin Rebounding Sanctuary Gates ===
    const prismGroup = new THREE.Group();
    prismGroup.position.set(0, 6.0, -24.0);
    root.add(prismGroup);

    const prismPlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.85, 1.2, 8), stoneMat);
    prismPlinth.position.y = 0.6;
    prismPlinth.castShadow = true;
    prismGroup.add(prismPlinth);

    const prismCrystalMat = ctx.materials.glass(CHRONO_COLORS.prismCrystal, 0.82);
    const prismCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), prismCrystalMat);
    prismCrystal.position.y = 1.75;
    prismGroup.add(prismCrystal);

    const prismHalo = createFreezeHalo(1.15, 2.2);
    prismHalo.position.y = 1.3;
    prismGroup.add(prismHalo);

    const buildDualGate = (xPos: number, idPrefix: string) => {
      const g = new THREE.Group();
      g.position.set(xPos, 6.0, -28.0);
      root.add(g);

      for (const s of [-1.8, 1.8]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.7, 3.8, 0.9), stoneMat);
        p.position.set(s, 1.9, 0);
        g.add(p);
      }
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(2.9, 3.2, 0.36), ironMat);
      leaf.position.set(0, 1.6, 0);
      leaf.castShadow = true;
      g.add(leaf);

      const sealMat = ctx.materials.glow(0xd96b5c, 1.0);
      const seal = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 12), sealMat);
      seal.position.set(0, 3.9, 0.5);
      g.add(seal);

      const halo = createFreezeHalo(1.85, 3.6);
      halo.position.set(0, 1.9, 0);
      g.add(halo);

      ctx.collision?.addBlocker({
        id: `${idPrefix}_blocker`,
        center: [xPos, 6.0, -28.0],
        size: [3.0, 3.4, 0.6]
      });

      return { group: g, leaf, sealMat, halo };
    };

    const dualGateLeft = buildDualGate(-7, 'd20_gate4_left');
    const dualGateRight = buildDualGate(7, 'd20_gate4_right');

    // === Volumetric Chrono-Flashlight Beam & Split-Beam Visuals ===
    const beamMat = new THREE.MeshBasicMaterial({
      color: CHRONO_COLORS.amberBeam,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const createBeamConeMesh = (length: number, radius: number) => {
      const geo = new THREE.ConeGeometry(radius, length, 16, 1, true);
      // Align cone apex at origin, extending along +Z so lookAt aims it cleanly
      geo.translate(0, -length / 2, 0);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, beamMat);
      mesh.visible = false;
      root.add(mesh);
      return mesh;
    };

    const primaryBeamMesh = createBeamConeMesh(14, 3.6);
    const splitBeamLeftMesh = createBeamConeMesh(8.4, 1.6);
    const splitBeamRightMesh = createBeamConeMesh(8.4, 1.6);

    // Coastal Aurora Finale Ribbons above the Lighthouse
    const auroraGroup = new THREE.Group();
    auroraGroup.position.set(0, 14.5, -34);
    auroraGroup.visible = false;
    root.add(auroraGroup);
    for (let i = 0; i < 3; i++) {
      const ribbon = new THREE.Mesh(
        new THREE.TorusGeometry(6 + i * 2.2, 0.18, 8, 36, Math.PI * 1.15),
        ctx.materials.glow(i % 2 === 0 ? CHRONO_COLORS.auroraMint : CHRONO_COLORS.auroraGold, 1.3)
      );
      ribbon.rotation.x = Math.PI * 0.42;
      ribbon.position.y = i * 0.9;
      auroraGroup.add(ribbon);
    }

    // === Companion & Multi-Waypoint Router ===
    const companion = ctx.createCompanion([2.0, 0, 20.0]);
    const router = new CompanionWaypointRouter(companion);

    // === Gameplay State ===
    let flashlightLatched = false;
    let flashlightActive = false;
    let simTime = 0;

    // Beat 1 state
    let gate1Phase = 0;
    let gate1OpenRatio = 0.5;
    let gate1Frozen = false;
    let gate1Locked = false;

    // Beat 2 state
    let pendulumPhase = 0;
    let pendulumSwingZ = 3.2; // +3.4 (south/near) to -5.4 (north/far)
    let pendulumFrozen = false;
    let companionOnPendulum = false;
    let ropeBridgeLowered = false;

    // Beat 3 state
    let waterfallFrozen = false;
    let counterweightUnlocked = false;

    // Beat 4 state
    let companionAtPrism = false;
    let splitBeamActive = false;
    let dualGatePhase = 0;
    let dualLeftFrozen = false;
    let dualRightFrozen = false;
    let dualGatesLocked = false;
    let finaleAwakened = false;

    // Diagnostic counters
    let retreatCount = 0;
    let lastHitIds: string[] = [];
    let lastOccludedIds: string[] = [];
    let activeToolFireCount = 0;
    let companionCmdCount = 0;

    // Aim override for deterministic unit tests & headless self-test
    let aimOverride: { origin: THREE.Vector3; direction: THREE.Vector3 } | null = null;

    const occlusionChecker = createMeshOcclusionChecker(
      (origin, dir, targets, maxDist) => {
        if (ctx.raycast) {
          return ctx.raycast(origin, dir, targets, maxDist);
        }
        const rc = new THREE.Raycaster(origin, dir, 0, maxDist ?? Infinity);
        const list = Array.isArray(targets) ? targets : targets ? [targets] : [];
        for (const o of list) o.updateWorldMatrix(true, true);
        return rc.intersectObjects(list, true);
      },
      occluderObjects
    );

    const refreshHud = () => {
      ctx.hud.setObjectives([
        { id: 'b1', label: '起 · 照停潮汐石门并按 [F] 派同伴锁栓', done: gate1Locked },
        { id: 'b2', label: '承 · 钟摆节奏接力送同伴登岸放桥', done: ropeBridgeLowered },
        { id: 'b3', label: '转 · 凝固瀑布冰阶开启三层配重门', done: counterweightUnlocked },
        { id: 'b4', label: '合 · 棱镜分光双时停唤醒灯塔极光', done: finaleAwakened }
      ]);

      const actions: CustomActionButton[] = [
        {
          id: 'd20_toggle_flashlight',
          label: flashlightLatched ? '时停手电筒：开 [Q]' : '时停手电筒：关 [Q]',
          active: flashlightLatched,
          onClick: () => {
            if (hasOpenModalDialog()) return;
            toggleFlashlight();
          }
        },
        {
          id: 'd20_command_companion',
          label: '指派同伴协同 [F]',
          onClick: () => {
            if (hasOpenModalDialog()) return;
            issueCompanionCommand();
          }
        }
      ];
      ctx.hud.setCustomActions(actions);

      const phaseBadge = finaleAwakened
        ? '灯塔极光已唤醒 · 4/4 完成'
        : splitBeamActive
          ? '棱镜分光双时停生效中！'
          : flashlightActive
            ? '时停手电筒：照射中'
            : '海岸灯塔 · 时停协同';
      ctx.hud.setStatusBadge(phaseBadge);
      syncCommandTargets();
    };

    const toggleFlashlight = () => {
      flashlightLatched = !flashlightLatched;
      ctx.audio.playInteract();
      refreshHud();
    };

    const lockBeat1Gate = () => {
      if (gate1Locked) return;
      gate1Locked = true;
      gate1OpenRatio = 1.0;
      gate1LockOrbMat.color.setHex(0x74c99b);
      gate1LockOrbMat.emissive.setHex(0x74c99b);
      ctx.collision?.setBlockerEnabled('d20_gate1_leaf_blocker', false);
      ctx.audio.playChime(1);
      ctx.hud.showToast('潮汐石门锁定栓已拉开！通道永久畅通。');
      companion.say('门栓拉好了！快过来，前面是海崖钟摆断崖！');
      refreshHud();
    };

    const lowerBeat2Bridge = () => {
      if (ropeBridgeLowered) return;
      ropeBridgeLowered = true;
      companionOnPendulum = false;
      ctx.collision?.setWalkableEnabled('d20_walk_gangway_bridge', true);
      ctx.audio.playChime(2);
      ctx.hud.showToast('木栈桥已放下！你可以登上二层海崖平台了。');
      companion.say('绳桥放下来啦！顺着右边木栈道上来吧！');
      refreshHud();
    };

    const unlockBeat3Counterweight = () => {
      if (counterweightUnlocked) return;
      counterweightUnlocked = true;
      westStairBarrier.visible = false;
      ctx.collision?.setBlockerEnabled(westStairBlockerId, false);
      ctx.audio.playChime(3);
      ctx.hud.showToast('顶层配重机关已开启！西侧主石阶通路已解放。');
      companion.say('配重拉开了！西边石阶能直接上三层灯塔！');
      refreshHud();
    };

    const awakenBeat4Finale = () => {
      if (finaleAwakened) return;
      dualGatesLocked = true;
      finaleAwakened = true;
      ctx.collision?.setBlockerEnabled('d20_gate4_left_blocker', false);
      ctx.collision?.setBlockerEnabled('d20_gate4_right_blocker', false);
      dualGateLeft.sealMat.color.setHex(0x74c99b);
      dualGateLeft.sealMat.emissive.setHex(0x74c99b);
      dualGateRight.sealMat.color.setHex(0x74c99b);
      dualGateRight.sealMat.emissive.setHex(0x74c99b);
      auroraGroup.visible = true;
      companion.setState('celebrate');
      companion.say('分光双时停成功了！海面极光和灯塔信标一起亮起来了！');
      ctx.audio.playAwakenChord();
      ctx.hud.showToast('双人默契通关！菲涅耳灯塔信标与海面极光已唤醒！', 4800);
      refreshHud();
    };

    const D20_DEFAULT_HINT = 'WASD 移动 · [Q]/左键 开关时停手电筒 · [F] 指派同伴协同 · [V] 切换视角';
    const usesRuntimeCommandRegistry = typeof ctx.registerCommandTarget === 'function';
    const crosshairController = usesRuntimeCommandRegistry
      ? null
      : new CrosshairCommandController({
          parent: root,
          materials: ctx.materials,
          hud: ctx.hud,
          defaultHint: D20_DEFAULT_HINT,
          raycast: ctx.raycast,
          maxRange: 30,
          coneHalfAngleRad: THREE.MathUtils.degToRad(18),
          ringColor: CHRONO_COLORS.auroraMint,
          router,
          companion
        });

    const isDescendant = (obj: THREE.Object3D | null | undefined, ancestor: THREE.Object3D): boolean => {
      let cur: THREE.Object3D | null | undefined = obj;
      while (cur) {
        if (cur === ancestor) return true;
        cur = cur.parent;
      }
      return false;
    };

    const dispatchBeat1Gate = () => {
      if (gate1Frozen && gate1OpenRatio >= 0.55) {
        companion.setSafeAnchor?.(new THREE.Vector3(1.5, 0, 15.5));
        router.setRoute(
          [
            {
              id: 'b1_gate_mid',
              position: new THREE.Vector3(0, 0, 12),
              companionState: 'cross_hazard',
              speech: '稳住光锥！我趁现在冲过去！'
            },
            {
              id: 'b1_bolt',
              position: new THREE.Vector3(0, 0, 8),
              companionState: 'cross_hazard',
              onArrive: lockBeat1Gate
            }
          ],
          { holdAtEnd: true }
        );
      } else {
        companion.say('石门还在猛烈压合呢！等它升起时用手电筒 [Q] 照停再派我过去！');
        ctx.hud.showToast('提示：先在闸门开启时按 [Q] 照停它，再按 [F] 派同伴冲过去');
      }
    };

    const dispatchBeat2Pendulum = () => {
      if (!companionOnPendulum) {
        if (pendulumFrozen && pendulumSwingZ >= 1.5) {
          companion.setSafeAnchor?.(new THREE.Vector3(0, 0, 6.5));
          router.setRoute(
            [
              {
                id: 'b2_board',
                position: new THREE.Vector3(0, 0.0, pendulumSwingZ),
                toleranceM: 1.2,
                companionState: 'sprint',
                speech: '钟摆定住了！我跳上去啦，等会儿松手让我荡过去！',
                onArrive: () => {
                  companionOnPendulum = true;
                  ctx.hud.showToast('同伴已登上钟摆！关闭手电筒 [Q] 让钟摆荡向对岸，到高点再照停！');
                }
              }
            ],
            { holdAtEnd: true }
          );
        } else {
          companion.say('等黄铜钟摆荡到南侧近岸时照停它，我才能跳上去！');
          ctx.hud.showToast('提示：等钟摆荡到近岸时按 [Q] 定格，再按 [F] 让同伴登桥');
        }
      } else if (pendulumFrozen && pendulumSwingZ <= -2.5) {
        companionOnPendulum = false;
        router.setRoute(
          [
            {
              id: 'b2_north_terrace',
              position: new THREE.Vector3(2.0, 3.0, -8.0),
              toleranceM: 1.1,
              companionState: 'sprint',
              speech: '完美接力！我跳上二层去放木栈桥！',
              onArrive: lowerBeat2Bridge
            }
          ],
          { holdAtEnd: true }
        );
      } else {
        companion.say('快松开手电筒让我随钟摆荡到北岸高点，再照停接我上岸！');
      }
    };

    const dispatchBeat3Waterfall = () => {
      if (waterfallFrozen) {
        companion.setSafeAnchor?.(new THREE.Vector3(6.5, 3.0, -12.5));
        router.setRoute(
          [
            {
              id: 'b3_wf_base',
              position: new THREE.Vector3(8, 3.0, -14.0),
              companionState: 'cross_hazard',
              speech: '瀑布冻成琥珀冰阶了！别松手，我往上跑！'
            },
            {
              id: 'b3_wf_mid',
              position: new THREE.Vector3(8, 4.5, -17.0),
              companionState: 'cross_hazard'
            },
            {
              id: 'b3_counterweight',
              position: new THREE.Vector3(8, 6.0, -21.5),
              toleranceM: 1.1,
              companionState: 'cross_hazard',
              onArrive: unlockBeat3Counterweight
            }
          ],
          { holdAtEnd: true }
        );
      } else {
        companion.say('水流太急上不去！用手电筒 [Q] 把东侧瀑布照成凝固冰阶吧！');
        ctx.hud.showToast('提示：瞄准东侧瀑布按 [Q] 凝固成冰阶，再按 [F] 派同伴登顶');
      }
    };

    const dispatchBeat4Prism = () => {
      router.setRoute(
        [
          {
            id: 'b4_prism',
            position: new THREE.Vector3(0, 6.0, -23.0),
            toleranceM: 1.1,
            companionState: 'hold_mirror',
            speech: '我去中央折射台举起棱镜！把时停光束照向我手里！',
            onArrive: () => {
              companionAtPrism = true;
              companion.say('棱镜举好了！用手电筒照向我，就能一分为二同时冻住左右双闸！');
              ctx.hud.showToast('同伴已举起分光棱镜！用时停手电筒 [Q] 照射中央棱镜！');
              refreshHud();
            }
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchTargetById = (targetId: string): boolean => {
      if (targetId === 'd20_cmd_gate1' && !gate1Locked) {
        dispatchBeat1Gate();
        return true;
      }
      if (targetId === 'd20_cmd_pendulum' && gate1Locked && !ropeBridgeLowered) {
        dispatchBeat2Pendulum();
        return true;
      }
      if (targetId === 'd20_cmd_waterfall' && ropeBridgeLowered && !counterweightUnlocked) {
        dispatchBeat3Waterfall();
        return true;
      }
      if (targetId === 'd20_cmd_prism' && counterweightUnlocked && !companionAtPrism && !finaleAwakened) {
        dispatchBeat4Prism();
        return true;
      }
      return false;
    };

    const resolveAimedTargetId = (info?: CompanionCommandInfo): string | null => {
      if (info?.targetId) return info.targetId;
      if (info?.hitObject) {
        if (!gate1Locked && isDescendant(info.hitObject, gate1Group)) return 'd20_cmd_gate1';
        if (gate1Locked && !ropeBridgeLowered && isDescendant(info.hitObject, pendulumPivot)) return 'd20_cmd_pendulum';
        if (counterweightUnlocked && !companionAtPrism && !finaleAwakened && isDescendant(info.hitObject, prismCrystal)) {
          return 'd20_cmd_prism';
        }
      }
      if (info?.hitPoint) {
        const candidates: Array<{ id: string; pos: THREE.Vector3; radius: number; enabled: boolean }> = [
          { id: 'd20_cmd_gate1', pos: new THREE.Vector3(0, 1.8, 12.0), radius: 3.4, enabled: !gate1Locked },
          { id: 'd20_cmd_pendulum', pos: new THREE.Vector3(0, 1.4, pendulumSwingZ), radius: 3.6, enabled: gate1Locked && !ropeBridgeLowered },
          { id: 'd20_cmd_waterfall', pos: new THREE.Vector3(8, 4.5, -17.0), radius: 3.8, enabled: ropeBridgeLowered && !counterweightUnlocked },
          { id: 'd20_cmd_prism', pos: new THREE.Vector3(0, 7.6, -24.0), radius: 3.0, enabled: counterweightUnlocked && !companionAtPrism && !finaleAwakened }
        ];
        let bestId: string | null = null;
        let bestDist = Infinity;
        for (const c of candidates) {
          if (!c.enabled) continue;
          const dist = info.hitPoint.distanceTo(c.pos);
          if (dist <= c.radius && dist < bestDist) {
            bestDist = dist;
            bestId = c.id;
          }
        }
        if (bestId) return bestId;
      }
      return ctx.getHoveredCommandTarget?.()?.id ?? crosshairController?.getHoveredTarget()?.id ?? null;
    };

    const issueCompanionCommand = (info?: CompanionCommandInfo) => {
      companionCmdCount++;
      if (ctx.audio.playCommandDispatch) {
        ctx.audio.playCommandDispatch();
      } else {
        ctx.audio.playInteract();
      }

      // 1. Prefer aimed crosshair target (via CompanionCommandInfo.targetId, raycast hit, or hovered target)
      const aimedId = resolveAimedTargetId(info);
      if (aimedId && dispatchTargetById(aimedId)) {
        return;
      }

      // 2. Graceful linear beat fallback when no target is aimed
      if (!gate1Locked) {
        dispatchBeat1Gate();
        return;
      }
      if (!ropeBridgeLowered) {
        dispatchBeat2Pendulum();
        return;
      }
      if (!counterweightUnlocked) {
        dispatchBeat3Waterfall();
        return;
      }
      if (!finaleAwakened) {
        dispatchBeat4Prism();
      }
    };

    // Register static command targets once at setup (toggled via setCommandTargetEnabled on beat transitions)
    const staticCommandSpecs = [
      {
        id: 'd20_cmd_gate1',
        position: new THREE.Vector3(0, 1.8, 12.0),
        ringPosition: new THREE.Vector3(0, 0.0, 12.0),
        arrivalPoint: new THREE.Vector3(0, 0, 8),
        safeRetreatAnchor: new THREE.Vector3(1.5, 0, 15.5),
        companionState: 'cross_hazard' as const,
        actionVerb: '让千夏穿越冻结潮汐门拉栓',
        label: '潮汐石门',
        object: gate1Group,
        radius: 2.2,
        ringRadius: 1.15,
        enabled: true
      },
      {
        id: 'd20_cmd_pendulum',
        position: new THREE.Vector3(0, 1.4, -1.0),
        ringPosition: new THREE.Vector3(0, 0.0, -1.0),
        arrivalPoint: new THREE.Vector3(2.0, 3.0, -8.0),
        safeRetreatAnchor: new THREE.Vector3(0, 0, 6.5),
        companionState: 'sprint' as const,
        actionVerb: '让千夏登上或跃离定格钟摆',
        label: '海崖钟摆',
        object: pendulumPivot,
        radius: 3.2,
        ringRadius: 1.1,
        enabled: false
      },
      {
        id: 'd20_cmd_waterfall',
        position: new THREE.Vector3(8, 4.5, -17.0),
        ringPosition: new THREE.Vector3(8, 3.0, -14.0),
        arrivalPoint: new THREE.Vector3(8, 6.0, -21.5),
        safeRetreatAnchor: new THREE.Vector3(6.5, 3.0, -12.5),
        companionState: 'cross_hazard' as const,
        actionVerb: '让千夏攀登凝冰瀑布拉配重',
        label: '东侧瀑布冰阶',
        radius: 2.6,
        ringRadius: 1.1,
        enabled: false
      },
      {
        id: 'd20_cmd_prism',
        position: new THREE.Vector3(0, 7.6, -24.0),
        ringPosition: new THREE.Vector3(0, 6.0, -23.0),
        arrivalPoint: new THREE.Vector3(0, 6.0, -23.0),
        companionState: 'hold_mirror' as const,
        actionVerb: '让千夏举起折射棱镜分光',
        label: '中央棱镜台',
        object: prismCrystal,
        radius: 1.8,
        ringRadius: 0.95,
        enabled: false
      }
    ];

    const fallbackCommandTargets: CrosshairCommandTarget[] = staticCommandSpecs.map((spec) => ({
      id: spec.id,
      position: spec.position,
      ringPosition: spec.ringPosition,
      actionVerb: spec.actionVerb,
      label: spec.label,
      object: spec.object,
      radius: spec.radius,
      ringRadius: spec.ringRadius,
      enabled: spec.enabled,
      onDispatch: () => {
        dispatchTargetById(spec.id);
      }
    }));

    if (usesRuntimeCommandRegistry) {
      for (const spec of staticCommandSpecs) {
        ctx.registerCommandTarget!(spec);
      }
    }

    function syncCommandTargets(): void {
      const enabledById: Record<string, boolean> = {
        d20_cmd_gate1: !gate1Locked && !finaleAwakened,
        d20_cmd_pendulum: gate1Locked && !ropeBridgeLowered && !finaleAwakened,
        d20_cmd_waterfall: ropeBridgeLowered && !counterweightUnlocked && !finaleAwakened,
        d20_cmd_prism: counterweightUnlocked && !companionAtPrism && !finaleAwakened
      };
      for (const target of fallbackCommandTargets) {
        const nextEnabled = Boolean(enabledById[target.id]);
        target.enabled = nextEnabled;
        if (usesRuntimeCommandRegistry) {
          ctx.setCommandTargetEnabled?.(target.id, nextEnabled);
        }
      }
    }

    ctx.audio.startAmbience('waves');

    // Wire PR #48 first-class co-op hooks
    const unsubTool = ctx.onActiveToolUse?.((_info: ActiveToolUseInfo) => {
      activeToolFireCount++;
      toggleFlashlight();
    });
    const unsubCompanion = ctx.onCompanionCommand?.((info: CompanionCommandInfo) => {
      issueCompanionCommand(info);
    });

    // Register [E] interactables for manual/fallback discovery & browser smoke
    ctx.registerInteractable({
      id: 'd20_lantern_manual',
      label: '查看时停手电筒刻铭 / 切换光锥',
      object: gate1LockOrb,
      radius: 4.5,
      onInteract: () => toggleFlashlight()
    });
    ctx.registerInteractable({
      id: 'd20_prism_pedestal',
      label: '召唤同伴前往中央棱镜台',
      object: prismCrystal,
      radius: 4.5,
      onInteract: () => issueCompanionCommand()
    });

    ctx.hud.setHint(D20_DEFAULT_HINT);
    refreshHud();
    companion.say('这是时停手电筒灯塔！先在潮汐石门升起时按 [Q] 照停它，再按 [F] 派我过去开锁！');

    const getBeamRay = (state: RuntimeState): { origin: THREE.Vector3; direction: THREE.Vector3 } => {
      if (aimOverride) {
        return {
          origin: aimOverride.origin.clone(),
          direction: aimOverride.direction.clone().normalize()
        };
      }
      if (state.cameraMode === 'orbit') {
        const origin = state.playerPosition.clone();
        const dir = state.playerForward.clone().normalize();
        return { origin, direction: dir };
      }
      ctx.camera.updateMatrixWorld();
      const origin = new THREE.Vector3();
      const direction = new THREE.Vector3();
      ctx.camera.getWorldPosition(origin);
      ctx.camera.getWorldDirection(direction).normalize();
      return { origin, direction };
    };

    const stepCore = (dt: number, state: RuntimeState) => {
      simTime += dt;
      const safeDt = Math.min(dt, 0.05);

      // Flashlight is active if latched OR held via [Q]/pointer-lock
      const prevActive = flashlightActive;
      flashlightActive =
        state.cameraMode !== 'photo' && (flashlightLatched || Boolean(state.isActiveToolHeld));
      if (prevActive !== flashlightActive) {
        refreshHud();
      }

      // Compute cone queries (primary + optional prism split beams)
      const beamRay = getBeamRay(state);
      const pendulumWorldPos = new THREE.Vector3(0, 2.0, pendulumSwingZ);

      const targets: ConeTargetSpec[] = [
        { id: 'gate1', position: new THREE.Vector3(0, 2.0, 12.0), radius: 2.2, enabled: !gate1Locked },
        { id: 'pendulum', position: pendulumWorldPos, radius: 2.4, enabled: !ropeBridgeLowered },
        { id: 'waterfall', position: new THREE.Vector3(8, 4.5, -17.0), radius: 2.6, enabled: !counterweightUnlocked },
        { id: 'prism', position: new THREE.Vector3(0, 7.6, -24.0), radius: 1.6, enabled: !finaleAwakened },
        { id: 'dual_left', position: new THREE.Vector3(-7, 7.8, -28.0), radius: 2.2, enabled: !dualGatesLocked },
        { id: 'dual_right', position: new THREE.Vector3(7, 7.8, -28.0), radius: 2.2, enabled: !dualGatesLocked }
      ];

      let hitIds = new Set<string>();
      let occludedIds = new Set<string>();
      splitBeamActive = false;

      if (flashlightActive) {
        const primaryQuery: DirectionalConeQuery = {
          origin: beamRay.origin,
          direction: beamRay.direction,
          halfAngleRad: CONE_HALF_ANGLE_RAD,
          maxRange: CONE_MAX_RANGE,
          isOccluded: occlusionChecker
        };

        const primaryRes = evaluateMultiCone([primaryQuery], targets);
        hitIds = new Set(primaryRes.hitIds);
        occludedIds = new Set(primaryRes.occludedIds);

        // If companion is holding the central prism and the primary cone hits the prism,
        // split the chrono beam into two simultaneous beams hitting left & right twin gates!
        if (companionAtPrism && hitIds.has('prism') && !finaleAwakened) {
          splitBeamActive = true;
          const prismOrigin = new THREE.Vector3(0, 7.75, -24.0);
          const dirLeft = new THREE.Vector3(-7, 7.8, -28.0).sub(prismOrigin).normalize();
          const dirRight = new THREE.Vector3(7, 7.8, -28.0).sub(prismOrigin).normalize();
          const splitRes = evaluateMultiCone(
            [
              primaryQuery,
              { origin: prismOrigin, direction: dirLeft, halfAngleRad: 0.35, maxRange: 14 },
              { origin: prismOrigin, direction: dirRight, halfAngleRad: 0.35, maxRange: 14 }
            ],
            targets
          );
          hitIds = splitRes.hitIds;
          occludedIds = splitRes.occludedIds;
        }
      }

      lastHitIds = Array.from(hitIds).sort();
      lastOccludedIds = Array.from(occludedIds).sort();

      // Update beam cone visuals
      primaryBeamMesh.visible = flashlightActive;
      if (flashlightActive) {
        primaryBeamMesh.position.copy(beamRay.origin).addScaledVector(beamRay.direction, 0.45);
        primaryBeamMesh.lookAt(beamRay.origin.clone().addScaledVector(beamRay.direction, 12));
      }
      splitBeamLeftMesh.visible = splitBeamActive;
      splitBeamRightMesh.visible = splitBeamActive;
      if (splitBeamActive) {
        const prismOrigin = new THREE.Vector3(0, 7.75, -24.0);
        splitBeamLeftMesh.position.copy(prismOrigin);
        splitBeamLeftMesh.lookAt(-7, 7.8, -28.0);
        splitBeamRightMesh.position.copy(prismOrigin);
        splitBeamRightMesh.lookAt(7, 7.8, -28.0);
      }

      // === Beat 1 Simulation ===
      gate1Frozen = !gate1Locked && hitIds.has('gate1');
      if (!gate1Locked && !gate1Frozen) {
        gate1Phase += safeDt * 1.45;
        gate1OpenRatio = 0.5 + 0.5 * Math.sin(gate1Phase);
      }
      const gate1Y = gate1Locked ? 5.2 : 1.8 + gate1OpenRatio * 2.9;
      gate1Leaf.position.y = gate1Y;
      gate1Halo.visible = gate1Frozen;
      ctx.collision?.setBlockerEnabled('d20_gate1_leaf_blocker', !gate1Locked && gate1OpenRatio < 0.65);

      // Safe retreat if Beat 1 gate unfreezes & starts crushing while companion is crossing
      if (!gate1Locked && !gate1Frozen && gate1OpenRatio < 0.45 && router.isRouting() && !router.isRetreating()) {
        const cz = companion.root.position.z;
        if (cz > 10.2 && cz < 13.8) {
          retreatCount++;
          ctx.audio.playRetreatCue?.();
          router.retreatTo(
            new THREE.Vector3(1.5, 0, 15.5),
            '呀！石门落下来了！我先跳回安全区，等会儿再照停它！'
          );
        }
      }

      // === Beat 2 Simulation (Pendulum & Timber Gangway) ===
      pendulumFrozen = !ropeBridgeLowered && hitIds.has('pendulum');
      if (!ropeBridgeLowered && !pendulumFrozen) {
        pendulumPhase += safeDt * 1.15;
      }
      const swingAngle = Math.sin(pendulumPhase) * 0.68;
      pendulumPivot.rotation.x = swingAngle;
      pendulumSwingZ = -1.0 + Math.sin(swingAngle) * 7.2;
      pendulumHalo.visible = pendulumFrozen;

      if (companionOnPendulum && !ropeBridgeLowered) {
        // Carry companion smoothly on the swinging pendulum deck
        const deckY = 9.2 - Math.cos(swingAngle) * 7.2 + 0.18;
        companion.root.position.set(0, deckY, pendulumSwingZ);
        // Auto-leap onto north terrace when frozen near far high point
        if (pendulumFrozen && pendulumSwingZ <= -2.5) {
          companionOnPendulum = false;
          router.setRoute(
            [
              {
                id: 'b2_auto_leap',
                position: new THREE.Vector3(2.0, 3.0, -8.0),
                toleranceM: 1.1,
                speech: '精准定格！我跳上二层去放下木栈桥！',
                onArrive: lowerBeat2Bridge
              }
            ],
            { holdAtEnd: true }
          );
        }
      }

      const targetGangwayRot = ropeBridgeLowered ? 0.225 : -1.25;
      gangwayPivot.rotation.x = THREE.MathUtils.lerp(gangwayPivot.rotation.x, targetGangwayRot, Math.min(1, safeDt * 4));

      // === Beat 3 Simulation (Waterfall -> Frozen Amber Stair) ===
      waterfallFrozen = !counterweightUnlocked && hitIds.has('waterfall');
      waterfallHalo.visible = waterfallFrozen;
      ctx.collision?.setWalkableEnabled('d20_walk_waterfall_stair', waterfallFrozen || counterweightUnlocked);
      if (waterfallFrozen) {
        waterfallMat.color.setHex(CHRONO_COLORS.waterFrozen);
        waterfallMat.emissive.setHex(CHRONO_COLORS.amberBeam);
        waterfallMat.opacity = 0.94;
      } else {
        waterfallMat.color.setHex(CHRONO_COLORS.waterFlow);
        waterfallMat.emissive.setHex(0x2a6a8a);
        waterfallMat.opacity = 0.68;
        for (let i = 0; i < waterfallSteps.length; i++) {
          waterfallSteps[i].position.y = 0.25 + i * 0.5 + Math.sin(simTime * 5 + i) * 0.06;
        }
      }

      // Safe retreat if waterfall unfreezes while companion is climbing it
      if (!counterweightUnlocked && !waterfallFrozen && router.isRouting() && !router.isRetreating()) {
        const cx = companion.root.position.x;
        const cz = companion.root.position.z;
        if (cx > 6.0 && cx < 10.0 && cz < -14.2 && cz > -19.8) {
          retreatCount++;
          ctx.audio.playRetreatCue?.();
          router.retreatTo(
            new THREE.Vector3(6.5, 3.0, -12.5),
            '哇啊瀑布解冻滑下来啦！稳住手电筒我再冲一次！'
          );
        }
      }

      // === Beat 4 Simulation (Prism & Dual Rebounding Gates) ===
      prismHalo.visible = hitIds.has('prism') && !finaleAwakened;
      prismCrystal.rotation.y += safeDt * (splitBeamActive ? 3.2 : 0.9);
      prismCrystal.position.y = companionAtPrism ? 2.25 : 1.75;

      dualLeftFrozen = !dualGatesLocked && hitIds.has('dual_left');
      dualRightFrozen = !dualGatesLocked && hitIds.has('dual_right');
      if (!dualGatesLocked && !(dualLeftFrozen && dualRightFrozen)) {
        dualGatePhase += safeDt * 1.3;
      }
      const dualOpenRatio = dualGatesLocked ? 1.0 : 0.5 + 0.5 * Math.sin(dualGatePhase);
      dualGateLeft.leaf.position.y = dualGatesLocked ? 4.8 : 1.6 + dualOpenRatio * 2.4;
      dualGateRight.leaf.position.y = dualGatesLocked ? 4.8 : 1.6 + dualOpenRatio * 2.4;
      dualGateLeft.halo.visible = dualLeftFrozen;
      dualGateRight.halo.visible = dualRightFrozen;

      if (!finaleAwakened && splitBeamActive && dualLeftFrozen && dualRightFrozen) {
        awakenBeat4Finale();
      }

      if (finaleAwakened) {
        auroraGroup.rotation.y += safeDt * 0.28;
      }

      // Update fallback crosshair controller when runtime registry is absent (zero per-frame allocations)
      if (!usesRuntimeCommandRegistry && crosshairController) {
        if (state.cameraMode === 'photo' || finaleAwakened) {
          crosshairController.clearHover();
        } else {
          crosshairController.update(safeDt, beamRay.origin, beamRay.direction, fallbackCommandTargets);
        }
      }

      router.update();
    };

    const debugHandle: D20DebugHandle = {
      setAimOverride(origin, direction) {
        aimOverride = { origin: origin.clone(), direction: direction.clone().normalize() };
      },
      clearAimOverride() {
        aimOverride = null;
      },
      setFlashlightLatched(on) {
        flashlightLatched = on;
        refreshHud();
      },
      triggerCompanionCommand() {
        issueCompanionCommand();
      },
      stepSimulation(dt, playerPos = new THREE.Vector3(0, 1.65, 22), playerForward = new THREE.Vector3(0, 0, -1)) {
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
          flashlightLatched,
          flashlightActive,
          gate1Frozen,
          gate1Locked,
          pendulumFrozen,
          companionOnPendulum,
          ropeBridgeLowered,
          waterfallFrozen,
          counterweightUnlocked,
          companionAtPrism,
          splitBeamActive,
          dualLeftFrozen,
          dualRightFrozen,
          dualGatesLocked,
          finaleAwakened,
          retreatCount,
          activeToolFireCount,
          companionCmdCount,
          lastHitIds,
          lastOccludedIds,
          hoveredCommandTargetId: ctx.getHoveredCommandTarget?.()?.id ?? crosshairController?.getHoveredTarget()?.id ?? null,
          companionState: companion.getState(),
          _debug: debugHandle
        };
      },

      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];
        const stepFrames = (count: number, playerPos: THREE.Vector3) => {
          for (let i = 0; i < count; i++) {
            debugHandle.stepSimulation(1 / 30, playerPos, new THREE.Vector3(0, 0, -1));
          }
        };

        // 0. Verify cone occlusion by aiming through the west ruined stone wall toward gate1
        debugHandle.setAimOverride(
          new THREE.Vector3(-4.2, 1.8, 19.0),
          new THREE.Vector3(0, 2.0, 12.0).sub(new THREE.Vector3(-4.2, 1.8, 19.0)).normalize()
        );
        debugHandle.setFlashlightLatched(true);
        stepFrames(2, new THREE.Vector3(-4.2, 1.65, 19.0));
        const occludedGate1 = lastOccludedIds.includes('gate1');
        steps.push(`occlusion_check=${occludedGate1}`);

        // 1. Beat 1: Advance until gate1 opens, freeze it, command companion to lock bolt
        debugHandle.setFlashlightLatched(false);
        for (let i = 0; i < 60 && gate1OpenRatio < 0.7; i++) {
          stepFrames(1, new THREE.Vector3(0, 1.65, 18));
        }
        debugHandle.setAimOverride(new THREE.Vector3(0, 1.8, 18), new THREE.Vector3(0, 0, -1));
        debugHandle.setFlashlightLatched(true);
        stepFrames(2, new THREE.Vector3(0, 1.65, 18));
        debugHandle.triggerCompanionCommand();
        stepFrames(140, new THREE.Vector3(0, 1.65, 18));
        steps.push(`beat1_gate_locked=${gate1Locked}`);

        // 2. Beat 2: Wait for pendulum at south side, freeze, board, unfreeze to swing north, freeze & lower bridge
        debugHandle.setFlashlightLatched(false);
        for (let i = 0; i < 120 && pendulumSwingZ < 2.2; i++) {
          stepFrames(1, new THREE.Vector3(0, 1.65, 7));
        }
        debugHandle.setAimOverride(new THREE.Vector3(0, 1.8, 7), new THREE.Vector3(0, 0, -1));
        debugHandle.setFlashlightLatched(true);
        stepFrames(2, new THREE.Vector3(0, 1.65, 7));
        debugHandle.triggerCompanionCommand();
        stepFrames(90, new THREE.Vector3(0, 1.65, 7));
        const boarded = companionOnPendulum;
        // Unfreeze so pendulum swings north
        debugHandle.setFlashlightLatched(false);
        for (let i = 0; i < 160 && pendulumSwingZ > -3.0; i++) {
          stepFrames(1, new THREE.Vector3(0, 1.65, 7));
        }
        // Freeze at north high point -> companion leaps & lowers timber gangway bridge
        debugHandle.setAimOverride(new THREE.Vector3(0, 2.0, 5), new THREE.Vector3(0, 0, -1));
        debugHandle.setFlashlightLatched(true);
        stepFrames(90, new THREE.Vector3(0, 1.65, 7));
        steps.push(`beat2_boarded=${boarded},bridge_lowered=${ropeBridgeLowered}`);

        // 3. Beat 3: Freeze waterfall into amber steps & send companion to pull counterweight
        debugHandle.setAimOverride(new THREE.Vector3(8, 4.6, -11), new THREE.Vector3(0, 0, -1));
        debugHandle.setFlashlightLatched(true);
        stepFrames(2, new THREE.Vector3(8, 4.65, -11));
        debugHandle.triggerCompanionCommand();
        stepFrames(180, new THREE.Vector3(8, 4.65, -11));
        steps.push(`beat3_counterweight=${counterweightUnlocked}`);

        // 4. Beat 4: Command companion to prism stand, aim beam at prism -> split beam freezes both twin gates
        debugHandle.triggerCompanionCommand();
        stepFrames(160, new THREE.Vector3(0, 7.65, -20));
        debugHandle.setAimOverride(new THREE.Vector3(0, 7.65, -20), new THREE.Vector3(0, 0, -1));
        debugHandle.setFlashlightLatched(true);
        stepFrames(5, new THREE.Vector3(0, 7.65, -20));
        steps.push(`beat4_prism=${companionAtPrism},split=${splitBeamActive},finale=${finaleAwakened}`);

        debugHandle.clearAimOverride();

        const passed =
          occludedGate1 &&
          gate1Locked &&
          boarded &&
          ropeBridgeLowered &&
          counterweightUnlocked &&
          companionAtPrism &&
          finaleAwakened;

        return {
          passed,
          steps,
          details: {
            occludedGate1,
            gate1Locked,
            boarded,
            ropeBridgeLowered,
            counterweightUnlocked,
            companionAtPrism,
            finaleAwakened
          }
        };
      },

      dispose() {
        unsubTool?.();
        unsubCompanion?.();
        ctx.unregisterCommandTarget?.('d20_cmd_gate1');
        ctx.unregisterCommandTarget?.('d20_cmd_pendulum');
        ctx.unregisterCommandTarget?.('d20_cmd_waterfall');
        ctx.unregisterCommandTarget?.('d20_cmd_prism');
        crosshairController?.dispose();
        router.cancel();
        ctx.hud.setCustomActions([]);
        atmosphere?.dispose();
        disposeObjectTree(root);
        ctx.scene.remove(root);
      }
    };
  }
};

export default d20ChronoFlashlight;
