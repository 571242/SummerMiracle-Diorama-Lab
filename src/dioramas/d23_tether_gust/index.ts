import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import {
  CompanionWaypointRouter,
  TetherGrappleSolver,
  UpdraftGlideController,
  createMeshOcclusionChecker
} from '../../engine/coop-mechanics';
import { hasOpenModalDialog } from '../../engine/controls';
import { LOFI_SUMMER_PALETTE, disposeObjectTree } from '../../engine/palette';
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

const D23_COLORS = {
  ocean: 0x4ca9cc,
  sand: 0xf1dfb6,
  cliffStone: 0xd9cdb8,
  cliffSide: 0xb7a994,
  grassTop: 0x8cc279,
  oak: 0x9b6b43,
  brass: 0xd4a448,
  tetherCyan: 0x62e5f5,
  updraftGlow: 0x9ef5ff,
  goldAligned: 0xffd166,
  coral: 0xf07b6d,
  linen: 0xfbf6ec,
  cableSteel: 0x485666,
  gondolaRed: 0xd95f52
} as const;

export interface D23DebugHandle {
  setAimOverride: (origin: THREE.Vector3, direction: THREE.Vector3) => void;
  clearAimOverride: () => void;
  pullAnchor: (anchorId: string) => boolean;
  releaseTether: () => void;
  stepDeflector: (anchorId: string) => number | null;
  triggerCompanionCommand: () => void;
  boardGondola: (enableRideCam?: boolean) => boolean;
  triggerSummitBeacon: () => boolean;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
}

export const d23TerrainHeight = (x: number, z: number): number => {
  // Tier 3 Stargazing Summit (Y = 6.0m)
  if (z <= -18 && Math.abs(x) <= 14) return 6.0;
  // Tier 2 West Headland (Y = 3.0m)
  if (z >= -10 && z <= 2 && x >= -14 && x <= -2) return 3.0;
  // Tier 2 East Cliff Terrace (Y = 3.0m)
  if (z >= -11 && z <= 1 && x >= 4 && x <= 14) return 3.0;
  // Tier 1 South Beach Station & Kite Promenade (Y = 0.0m)
  if (z >= 8 && z <= 24 && Math.abs(x) <= 15) return 0.0;
  // Coastal sea & gorge floor
  return -0.6;
};

const blueprint = blueprintData as unknown as DioramaBlueprint;

const SKIP_BLUEPRINT_IDS = [
  'd23_beat1_tether_anchor',
  'd23_beat1_updraft',
  'd23_beat2_counterweight_anchor',
  'd23_beat2_updraft',
  'd23_beat3_vane_west',
  'd23_beat3_vane_east',
  'd23_beat3_updraft_a',
  'd23_beat3_updraft_b',
  'd23_gondola_cabin',
  'd23_summit_tether_beacon'
];

function createUpdraftRibbonRig(
  height: number,
  radius: number,
  materials: DioramaContext['materials']
): {
  group: THREE.Group;
  rings: THREE.Mesh[];
  motes: THREE.Mesh[];
  setActive: (active: boolean, elapsed: number) => void;
} {
  const group = new THREE.Group();
  const ribbonMat = materials.toon(D23_COLORS.updraftGlow, {
    transparent: true,
    opacity: 0.42,
    emissive: D23_COLORS.tetherCyan,
    emissiveIntensity: 0.65
  });
  ribbonMat.side = THREE.DoubleSide;

  const coreMat = materials.glow(D23_COLORS.updraftGlow, 0.85);
  coreMat.transparent = true;
  coreMat.opacity = 0.16;

  const core = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.45, radius * 0.62, height, 12, 1, true), coreMat);
  core.position.y = height * 0.5;
  group.add(core);

  const rings: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const torus = new THREE.Mesh(new THREE.TorusGeometry(radius * (0.48 + (i % 2) * 0.16), 0.06, 6, 20), ribbonMat);
    torus.rotation.x = Math.PI / 2 + (i % 2 === 0 ? 0.14 : -0.14);
    torus.position.y = (i / 4) * height;
    group.add(torus);
    rings.push(torus);
  }

  const moteMat = materials.glow(D23_COLORS.linen, 1.1);
  const motes: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const mote = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), moteMat);
    group.add(mote);
    motes.push(mote);
  }

  group.visible = false;

  const setActive = (active: boolean, elapsed: number) => {
    group.visible = active;
    if (!active) return;
    for (let i = 0; i < rings.length; i++) {
      const phase = ((elapsed * 0.72 + i / rings.length) % 1 + 1) % 1;
      rings[i].position.y = phase * height;
      rings[i].rotation.z = elapsed * (1.8 + i * 0.35);
      const scale = 0.82 + Math.sin(phase * Math.PI) * 0.28;
      rings[i].scale.set(scale, scale, 1);
    }
    for (let i = 0; i < motes.length; i++) {
      const phase = ((elapsed * 0.95 + i / motes.length) % 1 + 1) % 1;
      const angle = elapsed * 2.2 + i * 1.1;
      motes[i].position.set(
        Math.cos(angle) * radius * 0.42,
        phase * height,
        Math.sin(angle) * radius * 0.42
      );
      motes[i].rotation.y = elapsed * 3.0;
    }
  };

  return { group, rings, motes, setActive };
}

function createTetherAnchorRig(
  materials: DioramaContext['materials'],
  accentColor: number
): {
  group: THREE.Group;
  wheel: THREE.Mesh;
  halo: THREE.Mesh;
  haloMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  const stoneMat = materials.toon(LOFI_SUMMER_PALETTE.wallCream, { surface: 'stone' });
  const brassMat = materials.toon(D23_COLORS.brass);
  const woodMat = materials.toon(D23_COLORS.oak, { surface: 'timber' });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.72, 0.78, 8), stoneMat);
  base.position.y = 0.39;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.95, 0.24), woodMat);
  post.position.y = 1.18;
  post.castShadow = true;
  group.add(post);

  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.08, 8, 16), brassMat);
  wheel.position.set(0, 1.48, 0);
  wheel.castShadow = true;
  group.add(wheel);

  const haloMat = materials.glow(accentColor, 0.85);
  haloMat.side = THREE.DoubleSide;
  const halo = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.86, 20), haloMat);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.06;
  group.add(halo);

  return { group, wheel, halo, haloMat };
}

function createWindVaneRig(materials: DioramaContext['materials']): {
  group: THREE.Group;
  pivot: THREE.Group;
  ringMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  const stoneMat = materials.toon(LOFI_SUMMER_PALETTE.wallCream, { surface: 'stone' });
  const woodMat = materials.toon(D23_COLORS.oak, { surface: 'timber' });
  const sailMat = materials.toon(D23_COLORS.linen);
  const trimMat = materials.toon(D23_COLORS.coral);

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.92, 0.55, 8), stoneMat);
  plinth.position.y = 0.275;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  const ringMat = materials.glow(D23_COLORS.tetherCyan, 0.75);
  ringMat.side = THREE.DoubleSide;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.14, 24), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  group.add(ring);

  const pivot = new THREE.Group();
  pivot.position.y = 0.55;

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 2.75, 8), woodMat);
  mast.position.y = 1.375;
  mast.castShadow = true;
  pivot.add(mast);

  const sail = new THREE.Mesh(new THREE.BoxGeometry(1.95, 2.1, 0.14), sailMat);
  sail.position.set(0, 1.72, 0);
  sail.castShadow = true;
  pivot.add(sail);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.28, 0.16), trimMat);
  stripe.position.set(0, 1.72, 0);
  pivot.add(stripe);

  // Direction pointer fin
  const pointer = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.65, 6), materials.toon(D23_COLORS.brass));
  pointer.rotation.x = -Math.PI / 2;
  pointer.position.set(0, 2.85, -0.35);
  pivot.add(pointer);

  group.add(pivot);
  return { group, pivot, ringMat };
}

function createRopeLadderMesh(height: number, materials: DioramaContext['materials']): THREE.Group {
  const group = new THREE.Group();
  const ropeMat = materials.toon(D23_COLORS.oak);
  const rungMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite);

  for (const sx of [-0.42, 0.42]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, height, 6), ropeMat);
    rail.position.set(sx, height * 0.5, 0);
    group.add(rail);
  }
  const rungCount = Math.max(4, Math.floor(height / 0.42));
  for (let i = 0; i < rungCount; i++) {
    const rung = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.07, 0.12), rungMat);
    rung.position.set(0, 0.28 + (i / rungCount) * (height - 0.35), 0);
    group.add(rung);
  }
  group.visible = false;
  return group;
}

function createCompanionParasol(materials: DioramaContext['materials']): THREE.Group {
  const group = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.15, 6), materials.toon(D23_COLORS.oak));
  pole.position.y = 0.55;
  group.add(pole);

  const canopy = new THREE.Mesh(
    new THREE.ConeGeometry(0.92, 0.38, 8),
    materials.toon(D23_COLORS.coral)
  );
  canopy.position.y = 1.15;
  group.add(canopy);

  const trim = new THREE.Mesh(
    new THREE.TorusGeometry(0.9, 0.04, 6, 16),
    materials.glow(D23_COLORS.goldAligned, 0.85)
  );
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.98;
  group.add(trim);

  group.position.set(0.28, 1.15, 0);
  group.visible = false;
  return group;
}

export const d23TetherGust: DioramaModule = {
  meta: {
    id: 'd23_tether_gust',
    title: 'D23 · 牵引风筝与海崖气流（Tether & Gust Co-op）',
    subtitle: '主角用牵引钩索拉动风筝绞盘、配重滑轮与导流风帆制造上升气流，[F] 派 AI 同伴撑伞滑翔过断崖并放下绳梯与索道。',
    theme: '海崖风筝站 · 牵引气流协同',
    mechanics: ['牵引钩索', '上升气流', '撑伞滑翔', '配重维持', '风帆接力', '观光缆车', '双人协同'],
    tags: ['co-op', 'tether', 'gust', 'gliding', 'cableway', 'expansion-assets', 'it-takes-two'],
    inspirations: ['It Takes Two', 'The Legend of Zelda: The Wind Waker', 'A Short Hike'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 20],
    spawnLookAt: [0, 3.6, 4],
    boundsRadius: 44
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(d23TerrainHeight);

    ctx.setGlideConfig?.({
      enabled: true,
      maxFallSpeed: 2.5,
      horizontalSpeed: 7.0,
      updraftBoost: 1.25
    });

    const atmosphere = ctx.applyAtmosphere?.('coastal', {
      shadowFrustumExtent: 48,
      practicalLights: [
        { position: [-8.2, 2.5, 16.2], color: LOFI_SUMMER_PALETTE.lampWarm, intensity: 1.6, distance: 14 },
        { position: [8.2, 2.5, 16.2], color: LOFI_SUMMER_PALETTE.lampWarm, intensity: 1.6, distance: 14 },
        { position: [0, 8.6, -24.0], color: D23_COLORS.goldAligned, intensity: 2.2, distance: 20 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    // Apply verified expansion blueprint (skipping bespoke animated mechanisms & gondola)
    ctx.applyBlueprint(blueprint, SKIP_BLUEPRINT_IDS, {
      autoCollide: true,
      excludeCollisionIds: [
        ...SKIP_BLUEPRINT_IDS,
        'd23_station_canopy',
        'd23_west_gazebo',
        'd23_summit_overlook_deck'
      ]
    });

    // =========================================================================
    // 1. Coastal Sea, Multi-Tier Cliff Platforms & Cableway Span Visuals
    // =========================================================================
    const seaMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(140, 140),
      ctx.materials.water(D23_COLORS.ocean, 0.86)
    );
    seaMesh.rotation.x = -Math.PI / 2;
    seaMesh.position.y = -0.55;
    seaMesh.receiveShadow = true;
    root.add(seaMesh);

    const buildPlatformBlock = (
      x: number,
      topY: number,
      z: number,
      w: number,
      h: number,
      d: number,
      topColor: number,
      sideColor: number
    ) => {
      const side = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        ctx.materials.toon(sideColor, { surface: 'stone' })
      );
      side.position.set(x, topY - h * 0.5, z);
      side.receiveShadow = true;
      side.castShadow = true;
      root.add(side);

      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.16, 0.24, d + 0.16),
        ctx.materials.toon(topColor)
      );
      cap.position.set(x, topY - 0.12, z);
      cap.receiveShadow = true;
      root.add(cap);
    };

    // Tier 1 Beach Station Deck (Y = 0.0)
    buildPlatformBlock(0, 0.0, 16, 30, 1.4, 16, D23_COLORS.sand, D23_COLORS.cliffSide);
    // Tier 2 West Headland (Y = 3.0)
    buildPlatformBlock(-8, 3.0, -4, 12, 4.2, 12, D23_COLORS.grassTop, D23_COLORS.cliffStone);
    // Tier 2 East Cliff Terrace (Y = 3.0)
    buildPlatformBlock(9, 3.0, -5, 10, 4.2, 12, D23_COLORS.cliffStone, D23_COLORS.cliffSide);
    // Tier 3 Stargazing Summit (Y = 6.0)
    buildPlatformBlock(0, 6.0, -24, 28, 7.2, 12, D23_COLORS.grassTop, D23_COLORS.cliffStone);

    // Cableway steel span connecting lower pylon [11.8, 3.0, -9.2] to summit pylon [11.8, 6.0, -21.0]
    const cableStart = new THREE.Vector3(9.0, 6.8, -8.5);
    const cableEnd = new THREE.Vector3(9.0, 9.8, -20.5);
    const cableDist = cableStart.distanceTo(cableEnd);
    const cableMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, cableDist, 8),
      ctx.materials.toon(D23_COLORS.cableSteel)
    );
    cableMesh.position.copy(cableStart).lerp(cableEnd, 0.5);
    cableMesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      cableEnd.clone().sub(cableStart).normalize()
    );
    root.add(cableMesh);

    // =========================================================================
    // 2. Hero Interactive Rigs (Anchors, Baffle, Wind Vanes, Updrafts, Gondola)
    // =========================================================================
    const beat1AnchorPos = new THREE.Vector3(-6.0, 0.0, 10.2);
    const beat2AnchorPos = new THREE.Vector3(-4.2, 3.0, -3.5);
    const beat3VaneWestPos = new THREE.Vector3(-4.5, 3.0, -8.5);
    const beat3VaneEastPos = new THREE.Vector3(5.8, 3.0, -8.8);
    const summitBeaconPos = new THREE.Vector3(0.0, 6.0, -23.0);

    const beat1AnchorRig = createTetherAnchorRig(ctx.materials, D23_COLORS.tetherCyan);
    beat1AnchorRig.group.position.copy(beat1AnchorPos);
    root.add(beat1AnchorRig.group);

    // Overhead coastal kite above Beat 1 kite reel
    const beat1Kite = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.75, 0),
      ctx.materials.toon(D23_COLORS.coral)
    );
    beat1Kite.scale.set(1.2, 0.25, 1.5);
    beat1Kite.position.set(-6.0, 3.2, 9.4);
    root.add(beat1Kite);

    const beat2AnchorRig = createTetherAnchorRig(ctx.materials, D23_COLORS.goldAligned);
    beat2AnchorRig.group.position.copy(beat2AnchorPos);
    root.add(beat2AnchorRig.group);

    // Movable Wind Baffle blocking Beat 2 thermal chasm until counterweight is held
    const windBaffle = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 2.8, 3.2),
      ctx.materials.toon(D23_COLORS.oak, { surface: 'timber' })
    );
    windBaffle.position.set(1.0, 4.1, -4.0);
    windBaffle.castShadow = true;
    root.add(windBaffle);

    const vaneWestRig = createWindVaneRig(ctx.materials);
    vaneWestRig.group.position.copy(beat3VaneWestPos);
    root.add(vaneWestRig.group);

    const vaneEastRig = createWindVaneRig(ctx.materials);
    vaneEastRig.group.position.copy(beat3VaneEastPos);
    root.add(vaneEastRig.group);

    const summitBeaconRig = createTetherAnchorRig(ctx.materials, D23_COLORS.goldAligned);
    summitBeaconRig.group.position.copy(summitBeaconPos);
    root.add(summitBeaconRig.group);

    // Updraft column visual rigs
    const updraft1Rig = createUpdraftRibbonRig(5.6, 1.6, ctx.materials);
    updraft1Rig.group.position.set(-6.0, 0.0, 5.2);
    root.add(updraft1Rig.group);

    const updraft2Rig = createUpdraftRibbonRig(5.4, 1.7, ctx.materials);
    updraft2Rig.group.position.set(1.0, 2.2, -4.0);
    root.add(updraft2Rig.group);

    const updraft3ARig = createUpdraftRibbonRig(6.2, 1.7, ctx.materials);
    updraft3ARig.group.position.set(0.0, 2.4, -11.5);
    root.add(updraft3ARig.group);

    const updraft3BRig = createUpdraftRibbonRig(5.8, 1.7, ctx.materials);
    updraft3BRig.group.position.set(0.0, 4.2, -15.5);
    root.add(updraft3BRig.group);

    // Dynamic Tether Tension Line visual
    const tetherLineMat = ctx.materials.glow(D23_COLORS.tetherCyan, 1.35);
    const tetherLineMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 1.0, 6),
      tetherLineMat
    );
    tetherLineMesh.visible = false;
    root.add(tetherLineMesh);

    // Rope Ladder 1 (Tier 1 -> Tier 2 West) & Rope Ladder 2 (Tier 2 East -> Tier 3 Summit)
    const ropeLadder1 = createRopeLadderMesh(3.2, ctx.materials);
    ropeLadder1.position.set(-6.0, 0.0, 2.15);
    root.add(ropeLadder1);

    ctx.collision?.addClimbable({
      id: 'd23_rope_ladder_1',
      center: [-6.0, 0.0, 2.2],
      size: [2.2, 3.3, 1.4],
      climbSpeed: 3.6,
      enabled: false
    });

    const ropeLadder2 = createRopeLadderMesh(3.2, ctx.materials);
    ropeLadder2.position.set(5.5, 3.0, -17.85);
    root.add(ropeLadder2);

    ctx.collision?.addClimbable({
      id: 'd23_rope_ladder_2',
      center: [5.5, 3.0, -17.6],
      size: [2.2, 3.3, 1.4],
      climbSpeed: 3.6,
      enabled: false
    });

    // Beat 2 Chasm Timber Footbridge (lowered by companion from East cliff)
    const chasmBridgeMesh = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, 0.28, 2.6),
      ctx.materials.toon(D23_COLORS.oak, { surface: 'timber' })
    );
    chasmBridgeMesh.position.set(1.0, 2.86, -5.0);
    chasmBridgeMesh.castShadow = true;
    chasmBridgeMesh.receiveShadow = true;
    chasmBridgeMesh.visible = false;
    root.add(chasmBridgeMesh);

    ctx.collision?.addWalkable({
      id: 'd23_chasm_bridge_walkable',
      kind: 'box',
      center: [1.0, 2.72, -5.0],
      size: [6.4, 0.28, 2.6],
      enabled: false
    });

    // Cableway Gondola Cabin (Beat 4 vehicle)
    const gondolaStart = new THREE.Vector3(9.0, 3.0, -8.5);
    const gondolaEnd = new THREE.Vector3(9.0, 6.0, -20.5);
    const gondolaGroup = new THREE.Group();
    gondolaGroup.position.copy(gondolaStart);

    const cabinBody = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 2.1, 1.8),
      ctx.materials.toon(D23_COLORS.gondolaRed)
    );
    cabinBody.position.y = 1.25;
    cabinBody.castShadow = true;
    gondolaGroup.add(cabinBody);

    const cabinRoof = new THREE.Mesh(
      new THREE.BoxGeometry(2.36, 0.24, 1.96),
      ctx.materials.toon(D23_COLORS.linen)
    );
    cabinRoof.position.y = 2.4;
    gondolaGroup.add(cabinRoof);

    const cabinHanger = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 1.4, 6),
      ctx.materials.toon(D23_COLORS.cableSteel)
    );
    cabinHanger.position.y = 3.1;
    gondolaGroup.add(cabinHanger);

    const gondolaBrakeGlow = ctx.materials.glow(D23_COLORS.coral, 0.9);
    const gondolaLamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), gondolaBrakeGlow);
    gondolaLamp.position.set(0, 2.62, 0.92);
    gondolaGroup.add(gondolaLamp);
    root.add(gondolaGroup);

    // Summit Celebration Kites (appear on Beat 4 awakening)
    const festivalKitesGroup = new THREE.Group();
    festivalKitesGroup.visible = false;
    const kiteColors = [D23_COLORS.coral, D23_COLORS.goldAligned, D23_COLORS.tetherCyan, LOFI_SUMMER_PALETTE.hydrangeaBlue];
    const festivalKites: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const kite = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.65, 0),
        ctx.materials.glow(kiteColors[i % kiteColors.length], 1.15)
      );
      kite.scale.set(1.1, 0.22, 1.5);
      const angle = (i / 6) * Math.PI * 2;
      kite.position.set(Math.cos(angle) * 7.5, 10.5 + (i % 2) * 1.4, -23.0 + Math.sin(angle) * 5.5);
      festivalKitesGroup.add(kite);
      festivalKites.push(kite);
    }
    root.add(festivalKitesGroup);

    // =========================================================================
    // 3. Companion + Shared TetherGrappleSolver & UpdraftGlideController
    // =========================================================================
    const companion = ctx.createCompanion([-2.2, 0.0, 14.5]);
    const companionParasol = createCompanionParasol(ctx.materials);
    companion.root.add(companionParasol);
    const router = new CompanionWaypointRouter(companion);

    const solver = new TetherGrappleSolver();
    solver.addAnchor({
      id: 'beat1_kite_reel',
      kind: 'kite_reel',
      position: beat1AnchorPos.clone().add(new THREE.Vector3(0, 1.45, 0)),
      radius: 2.0,
      latchThreshold: 0.7,
      latchDurationSec: Infinity,
      tensionRate: 2.2
    });
    solver.addAnchor({
      id: 'beat2_counterweight',
      kind: 'counterweight',
      position: beat2AnchorPos.clone().add(new THREE.Vector3(0, 1.45, 0)),
      radius: 2.0,
      latchThreshold: 0.65,
      latchDurationSec: 0, // Must keep tension held while companion crosses!
      tensionRate: 2.4,
      decayRate: 2.2
    });
    solver.addAnchor({
      id: 'beat3_vane_west',
      kind: 'wind_deflector',
      position: beat3VaneWestPos.clone().add(new THREE.Vector3(0, 1.9, 0)),
      radius: 2.2,
      deflectorAnglesDeg: [0, 45, 90, -45],
      initialAngleIndex: 0
    });
    solver.addAnchor({
      id: 'beat3_vane_east',
      kind: 'wind_deflector',
      position: beat3VaneEastPos.clone().add(new THREE.Vector3(0, 1.9, 0)),
      radius: 2.2,
      deflectorAnglesDeg: [0, 45, 90, -45],
      initialAngleIndex: 0
    });
    solver.addAnchor({
      id: 'beat4_summit_beacon',
      kind: 'kite_reel',
      position: summitBeaconPos.clone().add(new THREE.Vector3(0, 1.45, 0)),
      radius: 2.2,
      latchThreshold: 0.7,
      latchDurationSec: Infinity,
      tensionRate: 2.4
    });

    const glideController = new UpdraftGlideController({ collision: ctx.collision });
    glideController.addColumn({
      id: 'd23_updraft_1',
      position: new THREE.Vector3(-6.0, 0.0, 5.2),
      size: [3.2, 5.6, 3.2],
      liftSpeed: 5.4,
      requiredAnchorIds: ['beat1_kite_reel'],
      minTension: 0.65
    });
    glideController.addColumn({
      id: 'd23_updraft_2',
      position: new THREE.Vector3(1.0, 2.2, -4.0),
      size: [3.4, 5.4, 3.4],
      liftSpeed: 5.4,
      requiredAnchorIds: ['beat2_counterweight'],
      minTension: 0.65
    });
    glideController.addColumn({
      id: 'd23_updraft_3a',
      position: new THREE.Vector3(0.0, 2.4, -11.5),
      size: [3.4, 6.2, 3.4],
      liftSpeed: 5.6,
      requiredDeflectorAngles: [{ anchorId: 'beat3_vane_west', targetAngleDeg: 45, toleranceDeg: 6 }]
    });
    glideController.addColumn({
      id: 'd23_updraft_3b',
      position: new THREE.Vector3(0.0, 4.2, -15.5),
      size: [3.4, 5.8, 3.4],
      liftSpeed: 5.8,
      requiredDeflectorAngles: [
        { anchorId: 'beat3_vane_west', targetAngleDeg: 45, toleranceDeg: 6 },
        { anchorId: 'beat3_vane_east', targetAngleDeg: -45, toleranceDeg: 6 }
      ]
    });

    // =========================================================================
    // 4. Progression State & HUD
    // =========================================================================
    let beat1Complete = false;
    let beat2Complete = false;
    let beat3Complete = false;
    let beat4Complete = false;
    let gondolaProgress = 0;
    let gondolaTarget = 0;
    let gondolaRiding = false;
    let companionCmdCount = 0;
    let toolUseCount = 0;
    let elapsedSim = 0;

    let aimOverride: { origin: THREE.Vector3; direction: THREE.Vector3 } | null = null;
    const occluderMeshes: THREE.Object3D[] = [windBaffle];
    const isOccluded = ctx.raycast
      ? createMeshOcclusionChecker(ctx.raycast, occluderMeshes)
      : undefined;

    const refreshHud = () => {
      const done = [beat1Complete, beat2Complete, beat3Complete, beat4Complete].filter(Boolean).length;
      const activeCols = glideController.getActiveColumnIds().length;
      const attached = solver.getAttachedAnchorId();
      ctx.hud.setStatusBadge(
        `牵引气流 ${done}/4 · 活跃气流 ${activeCols} · ${attached ? `牵引中:${attached}` : '待机'}`
      );
      ctx.hud.setObjectives([
        {
          id: 'b1',
          label: '【起】拉动海岸风筝绞盘制造上升气流，[F] 派同伴滑翔放下绳梯',
          done: beat1Complete
        },
        {
          id: 'b2',
          label: '【承】拉住二层滑轮配重维持跨谷气流，[F] 送同伴跨崖放栈桥',
          done: beat2Complete
        },
        {
          id: 'b3',
          label: '【转】偏转东西双风帆串联热流接力，[F] 送同伴登顶解锁缆车',
          done: beat3Complete
        },
        {
          id: 'b4',
          label: '【合】乘观光缆车或攀绳登顶，唤醒山顶观星风筝庆典',
          done: beat4Complete
        }
      ]);

      const actions: CustomActionButton[] = [];
      if (!beat1Complete) {
        actions.push({
          id: 'act_pull_b1',
          label: '拉动风筝绞盘 [Q]',
          onClick: () => {
            solver.attach('beat1_kite_reel');
            ctx.audio.playInteract();
            refreshHud();
          }
        });
      } else if (!beat2Complete) {
        actions.push({
          id: 'act_pull_b2',
          label: solver.getAttachedAnchorId() === 'beat2_counterweight' ? '松开配重' : '拉住滑轮配重 [Q]',
          onClick: () => {
            if (solver.getAttachedAnchorId() === 'beat2_counterweight') {
              solver.release();
            } else {
              solver.attach('beat2_counterweight');
            }
            ctx.audio.playInteract();
            refreshHud();
          }
        });
      } else if (!beat3Complete) {
        actions.push(
          {
            id: 'act_vane_w',
            label: `西风帆 (${solver.getDeflectorAngleDeg('beat3_vane_west')}°)`,
            onClick: () => {
              solver.stepDeflector('beat3_vane_west');
              ctx.audio.playChime(0);
              refreshHud();
            }
          },
          {
            id: 'act_vane_e',
            label: `东风帆 (${solver.getDeflectorAngleDeg('beat3_vane_east')}°)`,
            onClick: () => {
              solver.stepDeflector('beat3_vane_east');
              ctx.audio.playChime(2);
              refreshHud();
            }
          }
        );
      } else if (!beat4Complete) {
        actions.push({
          id: 'act_gondola',
          label: '乘缆车上观星顶',
          onClick: () => {
            boardGondola(true);
          }
        });
      }

      actions.push({
        id: 'act_coop_f',
        label: '指派同伴滑翔 [F]',
        onClick: () => issueCompanionCommand()
      });

      ctx.hud.setCustomActions(actions);
      syncCommandTargets();
    };

    const completeBeat1 = () => {
      if (beat1Complete) return;
      beat1Complete = true;
      ropeLadder1.visible = true;
      ctx.collision?.setClimbableEnabled('d23_rope_ladder_1', true);
      ctx.audio.playChime(1);
      companion.say('顺着上升气流飞上来啦！我把攀爬绳梯放下去啦，快爬上二层西岬吧！');
      ctx.hud.showToast('绳梯已放下！可沿西侧绳梯爬上二层西岬（Y=3m）', 3600);
      refreshHud();
    };

    const completeBeat2 = () => {
      if (beat2Complete) return;
      beat2Complete = true;
      chasmBridgeMesh.visible = true;
      ctx.collision?.setWalkableEnabled('d23_chasm_bridge_walkable', true);
      solver.release();
      ctx.audio.playChime(3);
      companion.say('稳稳着陆东崖！木栈桥放下来了，过桥来一起调两座导流风帆吧！');
      ctx.hud.showToast('跨谷木栈桥已放下！现在可以走过裂谷前往二层东崖', 3600);
      refreshHud();
    };

    const completeBeat3 = () => {
      if (beat3Complete) return;
      beat3Complete = true;
      ropeLadder2.visible = true;
      ctx.collision?.setClimbableEnabled('d23_rope_ladder_2', true);
      gondolaBrakeGlow.color.setHex(D23_COLORS.goldAligned);
      gondolaBrakeGlow.emissive.setHex(D23_COLORS.goldAligned);
      ctx.audio.playChime(4);
      companion.say('双段热流接力成功！我松开观光缆车刹车并放下了山顶绳梯，快上来会合！');
      ctx.hud.showToast('缆车刹车已解除！可登乘缆车或攀绳前往三层观星山顶', 3800);
      refreshHud();
    };

    const triggerSummitCelebration = (): boolean => {
      if (!beat3Complete) {
        ctx.hud.showToast('请先完成前三幕，送同伴登上观星山顶解锁信标！', 2800);
        return false;
      }
      if (beat4Complete) return true;
      beat4Complete = true;
      festivalKitesGroup.visible = true;
      ctx.audio.playAwakenChord();
      companion.say('漫天海岸风筝升起来了！海风、滑翔和观星山顶，真是完美的夏日协作！');
      ctx.hud.showToast('★ 山顶海岸风筝庆典已唤醒！D23 牵引气流四幕协同通关！', 4800);
      refreshHud();
      return true;
    };

    const boardGondola = (enableRideCam = true): boolean => {
      if (!beat3Complete) {
        ctx.hud.showToast('索道刹车仍锁定中！请先偏转双风帆送同伴上山顶解锁。', 3200);
        companion.say('缆车刹车在山顶呢！先把两座导流风帆对齐送我飞上去吧！');
        return false;
      }
      gondolaTarget = gondolaTarget < 0.5 ? 1 : 0;
      ctx.audio.playInteract();
      if (enableRideCam && !gondolaRiding) {
        gondolaRiding = true;
        ctx.attachToVehicle?.({
          id: 'd23_cableway_gondola',
          object: gondolaGroup,
          localOffset: [0, 0.45, 0],
          eyeHeight: 1.5,
          allowLook: true,
          onDismount: () => {
            gondolaRiding = false;
          }
        });
      }
      refreshHud();
      return true;
    };

    // =========================================================================
    // 5. Co-op Dispatch ([F]) & Active Tether Tool ([Q] / Left Click)
    // =========================================================================
    const dispatchGlideBeat1 = () => {
      if (glideController.isColumnActive('d23_updraft_1')) {
        companion.say('上升气流起来了！撑伞起飞，去二层西岬放绳梯！');
        glideController.startGlide(
          {
            id: 'glide_beat1',
            requiredColumnIds: ['d23_updraft_1'],
            waypoints: [
              new THREE.Vector3(-6.0, 0.0, 8.2),
              new THREE.Vector3(-6.0, 4.4, 5.2),
              new THREE.Vector3(-6.0, 3.0, -1.6)
            ],
            safeLedgePosition: new THREE.Vector3(-4.2, 0.0, 11.5),
            speedMps: 6.2,
            onComplete: completeBeat1,
            onRetreat: () => {
              ctx.audio.playRetreatCue?.();
              companion.say('气流停了！我先滑回海滩安全区，拉满绞盘再试一次！');
              ctx.hud.showToast('气流中断：同伴已安全滑回海滩，无软锁风险', 2800);
            }
          },
          companion.root.position
        );
      } else {
        companion.say('海崖太高上不去！先用牵引钩索 [Q] 拉动西侧风筝绞盘制造上升气流吧！');
        ctx.hud.showToast('提示：瞄准西侧风筝绞盘按 [Q] 激活气流，再按 [F] 派同伴滑翔', 3200);
      }
    };

    const dispatchGlideBeat2 = () => {
      if (glideController.isColumnActive('d23_updraft_2')) {
        companion.say('挡风板升起来了！拉紧配重别松手，我这就飞过裂谷！');
        glideController.startGlide(
          {
            id: 'glide_beat2',
            requiredColumnIds: ['d23_updraft_2'],
            waypoints: [
              new THREE.Vector3(-2.6, 3.0, -3.5),
              new THREE.Vector3(1.0, 5.6, -4.0),
              new THREE.Vector3(7.6, 3.0, -4.0)
            ],
            safeLedgePosition: new THREE.Vector3(-5.0, 3.0, -2.0),
            speedMps: 4.8,
            onComplete: completeBeat2,
            onRetreat: () => {
              ctx.audio.playRetreatCue?.();
              companion.say('配重松开了、挡风板落下来啦！我借余风安全撤回西岬！');
              ctx.hud.showToast('配重提前释放：同伴已乘余风安全撤回二层西岬', 3200);
            }
          },
          companion.root.position
        );
      } else {
        companion.say('挡风闸板还压着风道呢！用 [Q] 拉住西岬配重滑轮，再按 [F] 送我过崖！');
        ctx.hud.showToast('提示：按 [Q] 拉住配重升起挡风板，再按 [F] 派同伴滑翔', 3200);
      }
    };

    const dispatchGlideBeat3 = () => {
      if (
        glideController.isColumnActive('d23_updraft_3a') &&
        glideController.isColumnActive('d23_updraft_3b')
      ) {
        companion.say('两段导流热流接通了！一口气滑翔上观星山顶解锁缆车！');
        glideController.startGlide(
          {
            id: 'glide_beat3_relay',
            requiredColumnIds: ['d23_updraft_3a', 'd23_updraft_3b'],
            waypoints: [
              new THREE.Vector3(2.8, 3.0, -9.2),
              new THREE.Vector3(0.0, 6.2, -11.5),
              new THREE.Vector3(0.0, 8.2, -15.5),
              new THREE.Vector3(0.0, 6.0, -20.5)
            ],
            safeLedgePosition: new THREE.Vector3(6.2, 3.0, -6.0),
            speedMps: 5.4,
            onComplete: completeBeat3,
            onRetreat: () => {
              ctx.audio.playRetreatCue?.();
              companion.say('中继热流断了！我先滑回东崖安全平台！');
              ctx.hud.showToast('中继气流中断：同伴已安全返回二层东崖', 3000);
            }
          },
          companion.root.position
        );
      } else {
        companion.say('需要把西风帆调到 45°、东风帆调到 -45°，两段热流才会连成山顶接力！');
        ctx.hud.showToast('提示：用 [Q] 或 [E] 偏转东西双风帆至 45° / -45° 对齐热流', 3400);
      }
    };

    const dispatchSummitRally = () => {
      router.setRoute(
        [
          {
            id: 'b4_summit_beacon',
            position: new THREE.Vector3(-1.4, 6.0, -22.2),
            speech: '我在山顶风筝信标等你！一起拉响庆典风筝吧！'
          }
        ],
        { holdAtEnd: true }
      );
    };

    const issueCompanionCommand = (info?: CompanionCommandInfo) => {
      companionCmdCount++;
      if (ctx.audio.playCommandDispatch) {
        ctx.audio.playCommandDispatch();
      } else {
        ctx.audio.playInteract();
      }

      if (glideController.getGlideState() === 'gliding' || glideController.getGlideState() === 'retreating') {
        companion.say('我正在气流里滑翔呢，稳住牵引线别松手！');
        return;
      }

      const aimedId = info?.targetId ?? ctx.getHoveredCommandTarget?.()?.id ?? null;
      if (aimedId === 'd23_cmd_glide_b1' && !beat1Complete) {
        dispatchGlideBeat1();
        return;
      }
      if (aimedId === 'd23_cmd_glide_b2' && beat1Complete && !beat2Complete) {
        dispatchGlideBeat2();
        return;
      }
      if (aimedId === 'd23_cmd_glide_b3' && beat2Complete && !beat3Complete) {
        dispatchGlideBeat3();
        return;
      }
      if (aimedId === 'd23_cmd_summit_b4' && beat3Complete && !beat4Complete) {
        dispatchSummitRally();
        return;
      }

      // Beat 1: Glide from Beach Station to Tier 2 West Headland
      if (!beat1Complete) {
        dispatchGlideBeat1();
        return;
      }

      // Beat 2: Glide across Wind Chasm while player holds counterweight
      if (!beat2Complete) {
        dispatchGlideBeat2();
        return;
      }

      // Beat 3: Chained two-stage wind-vane thermal relay to Tier 3 Summit
      if (!beat3Complete) {
        dispatchGlideBeat3();
        return;
      }

      // Beat 4: Summit beacon celebration
      dispatchSummitRally();
    };

    const handleActiveToolUse = (info: ActiveToolUseInfo) => {
      if (hasOpenModalDialog()) return;
      toolUseCount++;

      const origin = aimOverride ? aimOverride.origin : info.origin;
      const direction = aimOverride ? aimOverride.direction : info.direction;

      const match = solver.findBestAnchor(origin, direction, {
        maxRange: 30,
        halfAngleRad: THREE.MathUtils.degToRad(26),
        isOccluded
      });
      if (match.anchorId) {
        if (solver.getAttachedAnchorId() === match.anchorId && match.anchorId === 'beat2_counterweight') {
          solver.release();
        } else {
          solver.attach(match.anchorId);
          if (match.anchorId === 'beat4_summit_beacon') {
            triggerSummitCelebration();
          }
        }
        ctx.audio.playInteract();
        refreshHud();
      } else if (solver.getAttachedAnchorId()) {
        solver.release();
        refreshHud();
      }
    };

    // Register static command targets once at setup (toggled via setCommandTargetEnabled on beat transitions)
    ctx.registerCommandTarget?.({
      id: 'd23_cmd_glide_b1',
      label: '海岸上升气流',
      actionVerb: '派同伴乘气流滑翔上西岬',
      object: beat1AnchorRig.group,
      position: new THREE.Vector3(-6.0, 1.5, 5.2),
      ringPosition: new THREE.Vector3(-6.0, 0.0, 5.2),
      arrivalPoint: new THREE.Vector3(-6.0, 3.0, -1.6),
      safeRetreatAnchor: new THREE.Vector3(-4.2, 0.0, 11.5),
      companionState: 'cross_hazard',
      radius: 2.8,
      ringRadius: 1.15,
      enabled: true
    });
    ctx.registerCommandTarget?.({
      id: 'd23_cmd_glide_b2',
      label: '跨谷风道气流',
      actionVerb: '派同伴乘跨谷气流飞往东崖',
      object: beat2AnchorRig.group,
      position: new THREE.Vector3(1.0, 3.6, -4.0),
      ringPosition: new THREE.Vector3(1.0, 3.0, -4.0),
      arrivalPoint: new THREE.Vector3(7.6, 3.0, -4.0),
      safeRetreatAnchor: new THREE.Vector3(-5.0, 3.0, -2.0),
      companionState: 'cross_hazard',
      radius: 3.0,
      ringRadius: 1.15,
      enabled: false
    });
    ctx.registerCommandTarget?.({
      id: 'd23_cmd_glide_b3',
      label: '山顶热流中继',
      actionVerb: '派同伴乘双段热流滑翔登顶',
      object: vaneWestRig.group,
      position: new THREE.Vector3(0.0, 4.2, -11.5),
      ringPosition: new THREE.Vector3(0.0, 3.0, -11.5),
      arrivalPoint: new THREE.Vector3(0.0, 6.0, -20.5),
      safeRetreatAnchor: new THREE.Vector3(6.2, 3.0, -6.0),
      companionState: 'cross_hazard',
      radius: 3.2,
      ringRadius: 1.2,
      enabled: false
    });
    ctx.registerCommandTarget?.({
      id: 'd23_cmd_summit_b4',
      label: '山顶风筝信标',
      actionVerb: '派同伴到山顶信标会合',
      object: summitBeaconRig.group,
      position: new THREE.Vector3(-1.4, 7.2, -22.2),
      ringPosition: new THREE.Vector3(-1.4, 6.0, -22.2),
      arrivalPoint: new THREE.Vector3(-1.4, 6.0, -22.2),
      companionState: 'hold',
      radius: 2.8,
      ringRadius: 1.05,
      enabled: false
    });

    function syncCommandTargets(): void {
      ctx.setCommandTargetEnabled?.('d23_cmd_glide_b1', !beat1Complete);
      ctx.setCommandTargetEnabled?.('d23_cmd_glide_b2', beat1Complete && !beat2Complete);
      ctx.setCommandTargetEnabled?.('d23_cmd_glide_b3', beat2Complete && !beat3Complete);
      ctx.setCommandTargetEnabled?.('d23_cmd_summit_b4', beat3Complete && !beat4Complete);
    }

    ctx.audio.startAmbience('wind');

    const unsubTool = ctx.onActiveToolUse?.(handleActiveToolUse);
    const unsubCompanion = ctx.onCompanionCommand?.(issueCompanionCommand);

    // Register [E] interactables for accessibility & browser smoke testing
    ctx.registerInteractable({
      id: 'd23_int_beat1_reel',
      label: '【起】拉动风筝绞盘制造上升气流',
      object: beat1AnchorRig.group,
      radius: 4.5,
      onInteract: () => {
        solver.attach('beat1_kite_reel');
        ctx.audio.playInteract();
        refreshHud();
      }
    });

    ctx.registerInteractable({
      id: 'd23_int_beat2_counterweight',
      label: '【承】拉住/松开滑轮配重升起挡风板',
      object: beat2AnchorRig.group,
      radius: 4.5,
      onInteract: () => {
        if (solver.getAttachedAnchorId() === 'beat2_counterweight') {
          solver.release();
        } else {
          solver.attach('beat2_counterweight');
        }
        ctx.audio.playInteract();
        refreshHud();
      }
    });

    ctx.registerInteractable({
      id: 'd23_int_vane_west',
      label: '【转】偏转西侧导流风帆 (目标 45°)',
      object: vaneWestRig.group,
      radius: 4.5,
      onInteract: () => {
        solver.stepDeflector('beat3_vane_west');
        ctx.audio.playChime(0);
        refreshHud();
      }
    });

    ctx.registerInteractable({
      id: 'd23_int_vane_east',
      label: '【转】偏转东侧导流风帆 (目标 -45°)',
      object: vaneEastRig.group,
      radius: 4.5,
      onInteract: () => {
        solver.stepDeflector('beat3_vane_east');
        ctx.audio.playChime(2);
        refreshHud();
      }
    });

    ctx.registerInteractable({
      id: 'd23_int_gondola',
      label: '【合】登乘海崖观光缆车前往观星山顶',
      object: gondolaGroup,
      radius: 4.8,
      onInteract: () => {
        boardGondola(true);
      }
    });

    ctx.registerInteractable({
      id: 'd23_int_summit_beacon',
      label: '【合】拉响山顶海岸风筝庆典信标',
      object: summitBeaconRig.group,
      radius: 4.8,
      onInteract: () => {
        triggerSummitCelebration();
      }
    });

    ctx.hud.setHint('WASD 移动 · [Q]/左键 发射牵引钩索 · [F] 派同伴撑伞滑翔 · [Space] 气流滑翔 · [V] 切换视角');
    refreshHud();
    companion.say('欢迎来到海崖风筝站！先用牵引钩索 [Q] 拉动西侧风筝绞盘制造上升气流，再按 [F] 派我撑伞飞上去！');

    // =========================================================================
    // 6. Simulation Tick
    // =========================================================================
    const updateSimulation = (dt: number, state: RuntimeState) => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      elapsedSim += safeDt;

      const rayOrigin = aimOverride ? aimOverride.origin : state.playerPosition;
      const solverSnap = solver.step(safeDt, rayOrigin, isOccluded);
      const glideStep = glideController.step(safeDt, solver);

      // Sync companion pose when gliding/retreating vs ground waypoint routing
      const isAirborne = glideStep.glideState === 'gliding' || glideStep.glideState === 'retreating';
      companionParasol.visible = isAirborne;
      if (isAirborne) {
        companion.root.position.copy(glideStep.companionPosition);
        companionParasol.rotation.z = Math.sin(elapsedSim * 5.0) * 0.12;
      } else {
        router.update();
      }

      // Animate anchors, wind baffle, wind vanes, and overhead kite
      const b1Tension = solverSnap.anchors.beat1_kite_reel?.tension ?? 0;
      beat1AnchorRig.wheel.rotation.z += safeDt * (0.4 + b1Tension * 5.0);
      beat1Kite.position.y = 3.2 + b1Tension * 3.4 + Math.sin(elapsedSim * 2.4) * 0.25;
      beat1Kite.rotation.y = Math.sin(elapsedSim * 1.6) * 0.35;

      const b2Tension = solverSnap.anchors.beat2_counterweight?.tension ?? 0;
      beat2AnchorRig.wheel.rotation.z += safeDt * (0.3 + b2Tension * 4.5);
      windBaffle.position.y = THREE.MathUtils.lerp(4.1, 7.2, b2Tension);

      const westDeg = solver.getDeflectorAngleDeg('beat3_vane_west');
      const eastDeg = solver.getDeflectorAngleDeg('beat3_vane_east');
      vaneWestRig.pivot.rotation.y = THREE.MathUtils.degToRad(westDeg);
      vaneEastRig.pivot.rotation.y = THREE.MathUtils.degToRad(eastDeg);

      const westAligned = Math.abs(westDeg - 45) <= 6;
      const eastAligned = Math.abs(eastDeg - -45) <= 6;
      vaneWestRig.ringMat.color.setHex(westAligned ? D23_COLORS.goldAligned : D23_COLORS.tetherCyan);
      vaneWestRig.ringMat.emissive.setHex(westAligned ? D23_COLORS.goldAligned : D23_COLORS.tetherCyan);
      vaneEastRig.ringMat.color.setHex(eastAligned ? D23_COLORS.goldAligned : D23_COLORS.tetherCyan);
      vaneEastRig.ringMat.emissive.setHex(eastAligned ? D23_COLORS.goldAligned : D23_COLORS.tetherCyan);

      // Animate active updraft ribbon columns
      updraft1Rig.setActive(glideController.isColumnActive('d23_updraft_1'), elapsedSim);
      updraft2Rig.setActive(glideController.isColumnActive('d23_updraft_2'), elapsedSim);
      updraft3ARig.setActive(glideController.isColumnActive('d23_updraft_3a'), elapsedSim);
      updraft3BRig.setActive(glideController.isColumnActive('d23_updraft_3b'), elapsedSim);

      // Render live glowing tether line from player to attached anchor
      if (solverSnap.attachedAnchorId) {
        const anchor = solverSnap.anchors[solverSnap.attachedAnchorId];
        if (anchor) {
          const start = rayOrigin.clone().add(new THREE.Vector3(0, -0.25, 0));
          const end = anchor.position;
          const dist = start.distanceTo(end);
          if (dist > 0.2) {
            tetherLineMesh.visible = true;
            tetherLineMesh.position.copy(start).lerp(end, 0.5);
            tetherLineMesh.scale.set(1, dist, 1);
            tetherLineMesh.quaternion.setFromUnitVectors(
              new THREE.Vector3(0, 1, 0),
              end.clone().sub(start).normalize()
            );
          } else {
            tetherLineMesh.visible = false;
          }
        }
      } else {
        tetherLineMesh.visible = false;
      }

      // Animate Cableway Gondola along steel span
      if (Math.abs(gondolaProgress - gondolaTarget) > 0.001) {
        const step = safeDt * 0.35;
        if (Math.abs(gondolaTarget - gondolaProgress) <= step) {
          gondolaProgress = gondolaTarget;
          if (gondolaRiding && gondolaProgress >= 0.99) {
            gondolaRiding = false;
            ctx.detachFromVehicle?.();
            ctx.hud.showToast('缆车已抵达三层观星山顶！去和同伴拉响风筝信标吧！', 3400);
          }
        } else {
          gondolaProgress += Math.sign(gondolaTarget - gondolaProgress) * step;
        }
        gondolaGroup.position.lerpVectors(gondolaStart, gondolaEnd, gondolaProgress);
      }

      // Animate Summit Festival Kites after Beat 4 celebration
      if (beat4Complete) {
        for (let i = 0; i < festivalKites.length; i++) {
          const angle = elapsedSim * 0.45 + (i / festivalKites.length) * Math.PI * 2;
          festivalKites[i].position.set(
            Math.cos(angle) * 7.5,
            10.5 + Math.sin(elapsedSim * 2.0 + i) * 0.9,
            -23.0 + Math.sin(angle) * 5.5
          );
          festivalKites[i].rotation.y = -angle;
        }
      }
    };

    const debugHandle: D23DebugHandle = {
      setAimOverride: (origin, direction) => {
        aimOverride = { origin: origin.clone(), direction: direction.clone().normalize() };
      },
      clearAimOverride: () => {
        aimOverride = null;
      },
      pullAnchor: (anchorId) => {
        const ok = solver.attach(anchorId);
        refreshHud();
        return ok;
      },
      releaseTether: () => {
        solver.release();
        refreshHud();
      },
      stepDeflector: (anchorId) => {
        const deg = solver.stepDeflector(anchorId);
        refreshHud();
        return deg;
      },
      triggerCompanionCommand: () => issueCompanionCommand(),
      boardGondola: (enableRideCam = false) => boardGondola(enableRideCam),
      triggerSummitBeacon: () => triggerSummitCelebration(),
      stepSimulation: (dt, playerPos, playerForward) => {
        const state: RuntimeState = {
          elapsed: elapsedSim,
          cameraMode: 'first-person',
          playerPosition: playerPos ?? new THREE.Vector3(0, 1.65, 16),
          playerForward: playerForward ?? new THREE.Vector3(0, 0, -1),
          playerSpeed: 0,
          idleSeconds: 0
        };
        companion.update(dt, state);
        updateSimulation(dt, state);
      }
    };

    return {
      update: updateSimulation,

      getStateSnapshot() {
        return {
          beat1Complete,
          beat2Complete,
          beat3Complete,
          beat4Complete,
          gondolaProgress: Number(gondolaProgress.toFixed(2)),
          attachedAnchorId: solver.getAttachedAnchorId(),
          activeUpdraftIds: glideController.getActiveColumnIds(),
          glideState: glideController.getGlideState(),
          retreatCount: glideController.getRetreatCount(),
          vaneWestDeg: solver.getDeflectorAngleDeg('beat3_vane_west'),
          vaneEastDeg: solver.getDeflectorAngleDeg('beat3_vane_east'),
          companionCmdCount,
          toolUseCount,
          _debug: debugHandle
        };
      },

      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];
        const stepFrames = (n: number, pos?: THREE.Vector3) => {
          for (let i = 0; i < n; i++) {
            debugHandle.stepSimulation(1 / 20, pos);
          }
        };

        // Beat 1: Pull kite reel -> activate Updraft 1 -> [F] companion glides & drops Rope Ladder 1
        debugHandle.pullAnchor('beat1_kite_reel');
        stepFrames(18, new THREE.Vector3(-4, 1.65, 14));
        const b1UpdraftActive = glideController.isColumnActive('d23_updraft_1');
        steps.push(`Beat 1 updraft active: ${b1UpdraftActive}`);

        debugHandle.triggerCompanionCommand();
        stepFrames(75, new THREE.Vector3(-4, 1.65, 14));
        steps.push(`Beat 1 complete (rope ladder 1 dropped): ${beat1Complete}`);

        // Beat 2a: Verify early counterweight release triggers safe-ledge retreat without soft-lock
        debugHandle.pullAnchor('beat2_counterweight');
        stepFrames(15, new THREE.Vector3(-5, 4.65, -3));
        debugHandle.triggerCompanionCommand();
        stepFrames(12, new THREE.Vector3(-5, 4.65, -3));
        debugHandle.releaseTether();
        stepFrames(45, new THREE.Vector3(-5, 4.65, -3));
        const retreatedSafely = glideController.getRetreatCount() >= 1 && glideController.getGlideState() === 'idle';
        steps.push(`Beat 2 early-release safe retreat: ${retreatedSafely}`);

        // Beat 2b: Hold counterweight through full crossing -> companion lowers Timber Footbridge
        debugHandle.pullAnchor('beat2_counterweight');
        stepFrames(18, new THREE.Vector3(-5, 4.65, -3));
        debugHandle.triggerCompanionCommand();
        stepFrames(85, new THREE.Vector3(-5, 4.65, -3));
        steps.push(`Beat 2 complete (chasm footbridge lowered): ${beat2Complete}`);

        // Beat 3: Align West vane (45°) and East vane (-45°) -> chained thermal relay -> Summit + Cableway unlocked
        solver.setDeflectorAngleIndex('beat3_vane_west', 1); // 45°
        solver.setDeflectorAngleIndex('beat3_vane_east', 3); // -45°
        stepFrames(5, new THREE.Vector3(4, 4.65, -6));
        const b3Chained =
          glideController.isColumnActive('d23_updraft_3a') && glideController.isColumnActive('d23_updraft_3b');
        steps.push(`Beat 3 paired wind-vane thermal relay active: ${b3Chained}`);

        debugHandle.triggerCompanionCommand();
        stepFrames(95, new THREE.Vector3(4, 4.65, -6));
        steps.push(`Beat 3 complete (cableway unlocked & summit ladder 2 dropped): ${beat3Complete}`);

        // Beat 4: Ride Cableway Gondola to summit & trigger Summit Kite Celebration
        const gondolaStarted = debugHandle.boardGondola(false);
        stepFrames(70, new THREE.Vector3(9, 4.65, -8.5));
        const summitAwakened = debugHandle.triggerSummitBeacon();
        stepFrames(10, new THREE.Vector3(0, 7.65, -22));
        steps.push(`Beat 4 gondola rode (${gondolaStarted}, progress=${gondolaProgress.toFixed(2)}) & summit awakened: ${summitAwakened}`);

        const passed =
          b1UpdraftActive &&
          beat1Complete &&
          retreatedSafely &&
          beat2Complete &&
          b3Chained &&
          beat3Complete &&
          gondolaStarted &&
          gondolaProgress >= 0.99 &&
          beat4Complete;

        return {
          passed,
          steps,
          details: {
            beat1Complete,
            beat2Complete,
            beat3Complete,
            beat4Complete,
            retreatCount: glideController.getRetreatCount(),
            gondolaProgress
          }
        };
      },

      dispose() {
        unsubTool?.();
        unsubCompanion?.();
        router.cancel();
        glideController.dispose();
        ctx.collision?.removeClimbable('d23_rope_ladder_1');
        ctx.collision?.removeClimbable('d23_rope_ladder_2');
        ctx.collision?.removeWalkable('d23_chasm_bridge_walkable');
        ctx.detachFromVehicle?.();
        ctx.hud.setCustomActions([]);
        atmosphere?.dispose();
        ctx.scene.remove(root);
        disposeObjectTree(root);
      }
    };
  }
};

export default d23TetherGust;
