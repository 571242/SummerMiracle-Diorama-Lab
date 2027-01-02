import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import {
  CompanionWaypointRouter,
  CrosshairCommandController,
  FaunaAgentController,
  SonarWaveEmitter,
  type CrosshairCommandTarget,
  type PitchBand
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

const PITCH_ORDER: readonly PitchBand[] = ['low', 'mid', 'high'];

const PITCH_COLORS: Record<PitchBand, number> = {
  low: 0xf4a261, // Warm coral amber — lures tidepool cats
  mid: 0x58c4b0, // Seafoam mint — lures alley dogs, bunny & squirrel
  high: 0xc9a0ff // Sunlit lavender — flushes perched coastal birds
};

const PITCH_LABELS: Record<PitchBand, string> = {
  low: '低音 Low · 唤猫',
  mid: '中音 Mid · 唤犬兔',
  high: '高音 High · 惊栖鸟'
};

const PITCH_CHIME_STEPS: Record<PitchBand, number> = {
  low: 0,
  mid: 2,
  high: 5
};

const ISLAND_COLORS = {
  seaTurquoise: 0x3b8fb0,
  sandstone: 0xede2cf,
  pierWood: 0xb68454,
  trellisWood: 0x8b5e3c,
  trellisLeaf: 0x6ca96e,
  cushionCoral: 0xf29f7e,
  treatGlow: 0xffd275,
  keepsakeGold: 0xffe484,
  brass: 0xd4a84e
} as const;

export interface D33DebugHandle {
  setAimOverride: (origin: THREE.Vector3, direction: THREE.Vector3) => void;
  clearAimOverride: () => void;
  setPitchBand: (pitch: PitchBand) => void;
  cyclePitchBand: () => PitchBand;
  emitChimePulse: () => void;
  triggerCompanionCommand: (explicitTargetId?: string) => boolean;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
  getFaunaController: () => FaunaAgentController;
}

const terrainHeight = (x: number, z: number): number => {
  if (Math.abs(x) > 15) return -0.5;
  // Zone 3: North Lighthouse Picnic Overlook (Y = 2.0, z in [-28, -12])
  if (z <= -12 && z >= -28) return 2.0;
  // Gentle ramp between Zone 2 and Zone 3 (-12 < z < -8)
  if (z < -8 && z > -12) {
    const t = THREE.MathUtils.clamp((-8 - z) / 4, 0, 1);
    return t * 2.0;
  }
  // Zone 1 Tidepool Pier & Zone 2 Sunlit Alley Sanctuary (Y = 0.0, z in [-8, 28])
  if (z >= -8 && z <= 28) return 0.0;
  return -0.5;
};

const blueprint = blueprintData as unknown as DioramaBlueprint;

const EXCLUDE_COLLISION_IDS = [
  'd33_pier_entry',
  'd33_trellis_arch',
  'd33_cat_orange',
  'd33_cat_tuxedo',
  'd33_cat_white_loaf',
  'd33_dog_corgi',
  'd33_dog_shiba',
  'd33_bunny_lop',
  'd33_squirrel_acorn',
  'd33_bird_seagull',
  'd33_bird_sparrow',
  'd33_bird_kingfisher',
  'd33_treat_basket',
  'd33_treat_donut',
  'd33_keepsake_ribbon_bell',
  'd33_keepsake_pearl_anklet',
  'd33_keepsake_bottle_letter',
  'd33_cat_cushion_west',
  'd33_cat_cushion_east',
  'd33_acc_iced_latte',
  'd33_acc_polaroid_cam',
  'd33_acc_woven_bag',
  'd33_acc_golden_bell_anklet',
  'd33_acc_plush_cat_tote',
  'd33_acc_flower_crown',
  'd33_acc_summer_straw_hat',
  'd33_acc_cat_ear_headset',
  'd33_acc_wildflower_bouquet',
  'd33_cozy_kalimba',
  'd33_cozy_terrarium',
  'd33_cozy_tarot_spread'
];

const BEAT1_CAT_IDS = ['d33_cat_orange', 'd33_cat_tuxedo', 'd33_cat_white_loaf'] as const;
const BEAT2_ALLEY_IDS = ['d33_dog_corgi', 'd33_dog_shiba', 'd33_bunny_lop', 'd33_squirrel_acorn'] as const;
const BEAT3_BIRD_IDS = ['d33_bird_seagull', 'd33_bird_sparrow', 'd33_bird_kingfisher'] as const;

interface KeepsakeEntry {
  id: string;
  blueprintId: string;
  label: string;
  birdId: string;
  dropPos: THREE.Vector3;
  dropped: boolean;
  collected: boolean;
  object?: THREE.Object3D;
  beaconGroup: THREE.Group;
}

export const d33CoastalCatIslandCoop: DioramaModule = {
  meta: {
    id: 'd33_coastal_cat_island_coop',
    title: 'D33 · 海岸猫岛群栖协奏（Coastal Cat Island Herding Co-op）',
    subtitle:
      '主角用 [Q] 三频风铃引导海岛猫狗兔与栖鸟，[F] 指挥 AI 同伴扶开花架木栅门、展示点心安抚害羞小动物并收集灯塔纪念物。',
    theme: '海岛猫村 · 声铃牧群协同',
    mechanics: ['三频风铃唤宠', '同伴扶门协作', '点心安抚引导', '惊鸟掉落纪念物', '灯塔野餐纪事'],
    tags: ['co-op', 'fauna', 'herding', 'coastal', 'cozy', 'expansion-assets'],
    inspirations: ['It Takes Two', 'A Short Hike', 'Neko Atsume'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 22],
    spawnLookAt: [0, 1.6, 8],
    boundsRadius: 44
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);
    ctx.audio.startAmbience('waves');

    const atmosphere = ctx.applyAtmosphere?.('coastal', {
      shadowFrustumExtent: 46,
      practicalLights: [
        { position: [0, 3.6, 10], color: 0xffe6b8, intensity: 1.5, distance: 18 },
        { position: [0, 3.2, -1], color: 0xffd79e, intensity: 1.4, distance: 18 },
        { position: [0, 7.6, -23.5], color: 0xfff0b3, intensity: 2.2, distance: 24 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    const built = ctx.applyBlueprint(blueprint, [], {
      autoCollide: true,
      excludeCollisionIds: EXCLUDE_COLLISION_IDS
    });

    // === Coastal Sea, Island Terraces & Ramp ===
    const seaMat = ctx.materials.water(ISLAND_COLORS.seaTurquoise, 0.86, { surface: 'water' });
    const stoneMat = ctx.materials.matte(ISLAND_COLORS.sandstone, { surface: 'stone' });
    const woodMat = ctx.materials.toon(ISLAND_COLORS.pierWood, { surface: 'timber' });
    const trellisMat = ctx.materials.toon(ISLAND_COLORS.trellisWood, { surface: 'timber' });

    const seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(150, 150), seaMat);
    seaMesh.rotation.x = -Math.PI / 2;
    seaMesh.position.set(0, -0.42, 0);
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

    // Zone 1 + Zone 2 Island Ground (Y = 0, z in [-8, 28])
    addTerrace('d33_walk_main_island', 0, 10, 30, 0.0, 36, stoneMat);
    // Zone 3 Lighthouse Picnic Overlook (Y = 2.0, z in [-28, -12])
    addTerrace('d33_walk_overlook', 0, -20, 30, 2.0, 16, stoneMat);

    // Gentle wooden stairs/ramp from Zone 2 (z=-8, Y=0) to Zone 3 (z=-12, Y=2)
    const stepsCount = 5;
    for (let i = 0; i < stepsCount; i++) {
      const stepH = (2.0 / stepsCount) * (i + 1);
      const stepZ = -8 - (4.0 / stepsCount) * (i + 0.5);
      const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(6.8, stepH + 0.6, 4.0 / stepsCount + 0.08), woodMat);
      stepMesh.position.set(0, (stepH - 0.6) / 2, stepZ);
      stepMesh.receiveShadow = true;
      stepMesh.castShadow = true;
      root.add(stepMesh);
    }
    ctx.collision?.addWalkable({
      id: 'd33_walk_overlook_ramp',
      kind: 'stairs',
      center: [0, 0, -10],
      size: [6.8, 2.0, 4.0],
      rampAxis: '-z'
    });

    // === Dynamic Trellis Gate (z = 10, x in [-2.6, 2.6]) ===
    const trellisGateGroup = new THREE.Group();
    trellisGateGroup.position.set(0, 0, 10);
    root.add(trellisGateGroup);

    const leftLeafPivot = new THREE.Group();
    leftLeafPivot.position.set(-2.2, 0, 0);
    const leftLeafMesh = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.55, 0.16), trellisMat);
    leftLeafMesh.position.set(1.05, 0.82, 0);
    leftLeafMesh.castShadow = true;
    leftLeafPivot.add(leftLeafMesh);
    trellisGateGroup.add(leftLeafPivot);

    const rightLeafPivot = new THREE.Group();
    rightLeafPivot.position.set(2.2, 0, 0);
    const rightLeafMesh = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.55, 0.16), trellisMat);
    rightLeafMesh.position.set(-1.05, 0.82, 0);
    rightLeafMesh.castShadow = true;
    rightLeafPivot.add(rightLeafMesh);
    trellisGateGroup.add(rightLeafPivot);

    // Gate Lever Pad at [4.2, 0, 11.5]
    const gateLeverGroup = new THREE.Group();
    gateLeverGroup.position.set(4.2, 0, 11.5);
    const leverBase = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.72, 0.14, 16), stoneMat);
    leverBase.position.y = 0.07;
    gateLeverGroup.add(leverBase);
    const leverPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.1, 10), trellisMat);
    leverPost.position.y = 0.62;
    gateLeverGroup.add(leverPost);
    const leverRingMat = ctx.materials.glow(PITCH_COLORS.low, 0.9);
    const leverRing = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.05, 8, 20), leverRingMat);
    leverRing.rotation.x = Math.PI / 2;
    leverRing.position.y = 0.16;
    gateLeverGroup.add(leverRing);
    root.add(gateLeverGroup);

    // === Treat-Coaxing Pad at [0, 0, -1] ===
    const treatPadGroup = new THREE.Group();
    treatPadGroup.position.set(0, 0, -1);
    const treatMatBase = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.45, 0.12, 20), stoneMat);
    treatMatBase.position.y = 0.06;
    treatPadGroup.add(treatMatBase);
    const treatRingMat = ctx.materials.glow(ISLAND_COLORS.treatGlow, 0.85);
    const treatRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.06, 8, 24), treatRingMat);
    treatRing.rotation.x = Math.PI / 2;
    treatRing.position.y = 0.14;
    treatPadGroup.add(treatRing);
    root.add(treatPadGroup);

    const treatBasketObj = built.objectsById.get('d33_treat_basket');
    const treatDonutObj = built.objectsById.get('d33_treat_donut');

    // === Lighthouse Picnic Basket Beacon ===
    const basketGlowMat = ctx.materials.glow(ISLAND_COLORS.keepsakeGold, 0.7);
    const basketRing = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.05, 8, 24), basketGlowMat);
    basketRing.rotation.x = Math.PI / 2;
    basketRing.position.set(0, 2.08, -14.5);
    root.add(basketRing);

    // === Keepsake Entries (Hidden until perched birds are flushed) ===
    const createKeepsakeBeacon = (pos: THREE.Vector3): THREE.Group => {
      const g = new THREE.Group();
      g.position.copy(pos);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.045, 8, 20),
        ctx.materials.glow(ISLAND_COLORS.keepsakeGold, 1.25)
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.08;
      g.add(ring);
      g.visible = false;
      root.add(g);
      return g;
    };

    const keepsakes: KeepsakeEntry[] = [
      {
        id: 'keepsake_ribbon_bell',
        blueprintId: 'd33_keepsake_ribbon_bell',
        label: '丝带铃铛耳夹',
        birdId: 'd33_bird_seagull',
        dropPos: new THREE.Vector3(-4.5, 2.0, -15.5),
        dropped: false,
        collected: false,
        object: built.objectsById.get('d33_keepsake_ribbon_bell'),
        beaconGroup: createKeepsakeBeacon(new THREE.Vector3(-4.5, 2.0, -15.5))
      },
      {
        id: 'keepsake_pearl_anklet',
        blueprintId: 'd33_keepsake_pearl_anklet',
        label: '贝壳珍珠脚链',
        birdId: 'd33_bird_sparrow',
        dropPos: new THREE.Vector3(0.5, 2.0, -18.5),
        dropped: false,
        collected: false,
        object: built.objectsById.get('d33_keepsake_pearl_anklet'),
        beaconGroup: createKeepsakeBeacon(new THREE.Vector3(0.5, 2.0, -18.5))
      },
      {
        id: 'keepsake_bottle_letter',
        blueprintId: 'd33_keepsake_bottle_letter',
        label: '漂流瓶信笺',
        birdId: 'd33_bird_kingfisher',
        dropPos: new THREE.Vector3(4.5, 2.0, -15.5),
        dropped: false,
        collected: false,
        object: built.objectsById.get('d33_keepsake_bottle_letter'),
        beaconGroup: createKeepsakeBeacon(new THREE.Vector3(4.5, 2.0, -15.5))
      }
    ];

    for (const ks of keepsakes) {
      if (ks.object) ks.object.visible = false;
    }

    // === Shared Fauna Herding Controller & Sonar Emitter ===
    const sonar = new SonarWaveEmitter(6);
    const fauna = new FaunaAgentController({
      terrainHeight,
      walkBounds: { minX: -13.5, maxX: 13.5, minZ: -26, maxZ: 25.5 }
    });

    // Gate barrier across trellis arch & side fences
    fauna.addGate({
      id: 'trellis_gate',
      center: new THREE.Vector3(0, 0, 10),
      halfWidth: 10.5,
      halfDepth: 0.45,
      isOpen: false
    });

    // Companion treat-coaxing lure pad for Beat 2
    fauna.addTreatLure({
      id: 'sunlit_treat_pad',
      position: new THREE.Vector3(0, 0, -1),
      radius: 10.5,
      active: false,
      targetAgentIds: [...BEAT2_ALLEY_IDS],
      treatAssetId: 'acc_wicker_picnic_basket'
    });

    // Register Beat 1 Cats (preferredPitch: 'low')
    fauna.addAgent({
      id: 'd33_cat_orange',
      label: '橘猫',
      species: 'cat',
      behavior: 'herd',
      preferredPitch: 'low',
      homePosition: new THREE.Vector3(-4, 0, 16),
      sanctuaryPosition: new THREE.Vector3(-2.5, 0, 5.5),
      sanctuaryRadius: 1.6,
      speed: 3.1,
      object: built.objectsById.get('d33_cat_orange')
    });
    fauna.addAgent({
      id: 'd33_cat_tuxedo',
      label: '奶牛猫',
      species: 'cat',
      behavior: 'herd',
      preferredPitch: 'low',
      homePosition: new THREE.Vector3(4, 0, 15.5),
      sanctuaryPosition: new THREE.Vector3(2.5, 0, 5.5),
      sanctuaryRadius: 1.6,
      speed: 3.2,
      object: built.objectsById.get('d33_cat_tuxedo')
    });
    fauna.addAgent({
      id: 'd33_cat_white_loaf',
      label: '白猫',
      species: 'cat',
      behavior: 'herd',
      preferredPitch: 'low',
      homePosition: new THREE.Vector3(-1.5, 0, 13.5),
      sanctuaryPosition: new THREE.Vector3(0, 0, 6.2),
      sanctuaryRadius: 1.6,
      speed: 3.0,
      object: built.objectsById.get('d33_cat_white_loaf')
    });

    // Register Beat 2 Alley Fauna (preferredPitch: 'mid', requiresCoaxToSettle: true)
    fauna.addAgent({
      id: 'd33_dog_corgi',
      label: '柯基犬',
      species: 'dog',
      behavior: 'herd',
      preferredPitch: 'mid',
      homePosition: new THREE.Vector3(-6, 0, -2.5),
      sanctuaryPosition: new THREE.Vector3(-1.8, 0, -0.8),
      sanctuaryRadius: 1.5,
      requiresCoaxToSettle: true,
      speed: 2.8,
      object: built.objectsById.get('d33_dog_corgi')
    });
    fauna.addAgent({
      id: 'd33_dog_shiba',
      label: '柴犬',
      species: 'dog',
      behavior: 'herd',
      preferredPitch: 'mid',
      homePosition: new THREE.Vector3(6, 0, -2.5),
      sanctuaryPosition: new THREE.Vector3(1.8, 0, -0.8),
      sanctuaryRadius: 1.5,
      requiresCoaxToSettle: true,
      speed: 2.8,
      object: built.objectsById.get('d33_dog_shiba')
    });
    fauna.addAgent({
      id: 'd33_bunny_lop',
      label: '垂耳兔',
      species: 'bunny',
      behavior: 'herd',
      preferredPitch: 'mid',
      homePosition: new THREE.Vector3(-4.5, 0, -6),
      sanctuaryPosition: new THREE.Vector3(-1.1, 0, -2.4),
      sanctuaryRadius: 1.5,
      requiresCoaxToSettle: true,
      speed: 2.9,
      object: built.objectsById.get('d33_bunny_lop')
    });
    fauna.addAgent({
      id: 'd33_squirrel_acorn',
      label: '橡果松鼠',
      species: 'squirrel',
      behavior: 'herd',
      preferredPitch: 'mid',
      homePosition: new THREE.Vector3(4.5, 0, -6),
      sanctuaryPosition: new THREE.Vector3(1.1, 0, -2.4),
      sanctuaryRadius: 1.5,
      requiresCoaxToSettle: true,
      speed: 3.1,
      object: built.objectsById.get('d33_squirrel_acorn')
    });

    // Register Beat 3 Perched Coastal Birds (preferredPitch: 'high', behavior: 'perch_flush')
    fauna.addAgent({
      id: 'd33_bird_seagull',
      label: '海岸海鸥',
      species: 'bird',
      behavior: 'perch_flush',
      preferredPitch: 'high',
      homePosition: new THREE.Vector3(-5, 2.0, -16),
      sanctuaryPosition: new THREE.Vector3(-8, 3.6, -22),
      perchTargetPosition: new THREE.Vector3(-8, 3.6, -22),
      keepsakeDropId: 'keepsake_ribbon_bell',
      keepsakeDropPosition: new THREE.Vector3(-4.5, 2.0, -15.5),
      speed: 6.5,
      object: built.objectsById.get('d33_bird_seagull')
    });
    fauna.addAgent({
      id: 'd33_bird_sparrow',
      label: '海风麻雀群',
      species: 'bird',
      behavior: 'perch_flush',
      preferredPitch: 'high',
      homePosition: new THREE.Vector3(0, 2.0, -19.5),
      sanctuaryPosition: new THREE.Vector3(0, 4.1, -24.5),
      perchTargetPosition: new THREE.Vector3(0, 4.1, -24.5),
      keepsakeDropId: 'keepsake_pearl_anklet',
      keepsakeDropPosition: new THREE.Vector3(0.5, 2.0, -18.5),
      speed: 6.5,
      object: built.objectsById.get('d33_bird_sparrow')
    });
    fauna.addAgent({
      id: 'd33_bird_kingfisher',
      label: '蓝羽翠鸟',
      species: 'bird',
      behavior: 'perch_flush',
      preferredPitch: 'high',
      homePosition: new THREE.Vector3(5, 2.0, -16),
      sanctuaryPosition: new THREE.Vector3(8, 3.6, -22),
      perchTargetPosition: new THREE.Vector3(8, 3.6, -22),
      keepsakeDropId: 'keepsake_bottle_letter',
      keepsakeDropPosition: new THREE.Vector3(4.5, 2.0, -15.5),
      speed: 6.5,
      object: built.objectsById.get('d33_bird_kingfisher')
    });

    // === Visual Expanding Chime Pulse Rings ===
    interface VisualPulseRing {
      mesh: THREE.Mesh;
      mat: THREE.MeshStandardMaterial;
      pulseId: number;
    }
    const visualPulseRings: VisualPulseRing[] = [];
    const pulseRingGeo = new THREE.RingGeometry(0.84, 1.0, 36);

    const spawnVisualPulseRing = (pulseId: number, origin: THREE.Vector3, pitch: PitchBand) => {
      const mat = ctx.materials.glow(PITCH_COLORS[pitch], 1.15);
      mat.transparent = true;
      mat.opacity = 0.78;
      mat.side = THREE.DoubleSide;
      const mesh = new THREE.Mesh(pulseRingGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(origin.x, terrainHeight(origin.x, origin.z) + 0.14, origin.z);
      root.add(mesh);
      visualPulseRings.push({ mesh, mat, pulseId });
    };

    // === Companion, Router & Crosshair Command Controller ===
    const companion = ctx.createCompanion([2.2, 0, 20.5]);
    const router = new CompanionWaypointRouter(companion);

    const D33_DEFAULT_HINT =
      '[Q] 摇响风铃唤宠 | [R] 切换低/中/高音 | 瞄准机关或纪念物按 [F] 指挥同伴协助';

    const crosshair = new CrosshairCommandController({
      parent: root,
      materials: ctx.materials,
      hud: ctx.hud,
      defaultHint: D33_DEFAULT_HINT,
      raycast: ctx.raycast,
      maxRange: 30,
      coneHalfAngleRad: THREE.MathUtils.degToRad(18),
      ringColor: PITCH_COLORS.mid,
      router,
      companion
    });

    // === Simulation State ===
    let activePitch: PitchBand = 'low';
    let trellisGateHeldOpen = false;
    let gateOpenAnim = 0;
    let treatPadActive = false;
    let beat1Complete = false;
    let beat2Complete = false;
    let beat3BirdsFlushed = false;
    let chronicleComplete = false;
    let chimeCount = 0;
    let gateBlockCount = 0;
    let elapsed = 0;

    let aimOverride: { origin: THREE.Vector3; direction: THREE.Vector3 } | null = null;
    const lastPlayerPos = new THREE.Vector3(0, 0, 22);
    const lastPlayerForward = new THREE.Vector3(0, 0, -1);

    const setPitch = (pitch: PitchBand, announce = true) => {
      activePitch = pitch;
      if (announce) {
        ctx.audio.playChime(PITCH_CHIME_STEPS[pitch]);
        ctx.hud.showToast(`风铃音高切换：${PITCH_LABELS[pitch]}`);
      }
      refreshHud();
    };

    const cyclePitch = (): PitchBand => {
      const idx = PITCH_ORDER.indexOf(activePitch);
      const next = PITCH_ORDER[(idx + 1) % PITCH_ORDER.length];
      setPitch(next, true);
      return next;
    };

    const openTrellisGateByCompanion = () => {
      trellisGateHeldOpen = true;
      fauna.setGateOpen('trellis_gate', true);
      ctx.audio.playInteract();
      companion.say('花架木栅门我扶稳了！快切低音按 [Q] 把三只小猫唤进暖阳猫窝吧！');
      ctx.hud.showToast('同伴已扶开花架木栅门！按 [Q] 摇响低音风铃唤猫入窝');
      refreshHud();
    };

    const activateTreatPadByCompanion = () => {
      treatPadActive = true;
      fauna.setTreatLureActive('sunlit_treat_pad', true);
      ctx.audio.playInteract();
      companion.say('野餐篮和草莓甜甜圈摆好啦！切中音按 [Q] 唤柯基、柴犬、垂耳兔和小松鼠过来吧！');
      ctx.hud.showToast('同伴正在展示点心！按 [Q] 摇响中音风铃安抚阳光小巷的小动物');
      refreshHud();
    };

    const collectKeepsakeByCompanion = (ks: KeepsakeEntry) => {
      if (!ks.dropped || ks.collected) return;
      ks.collected = true;
      ks.beaconGroup.visible = false;
      if (ks.object) {
        const collectedIndex = keepsakes.filter((item) => item.collected).length - 1;
        ks.object.visible = true;
        ks.object.position.set(-0.35 + collectedIndex * 0.35, 2.22, -14.5);
      }
      ctx.audio.playChime(4 + keepsakes.filter((item) => item.collected).length);

      const collectedCount = keepsakes.filter((item) => item.collected).length;
      if (collectedCount >= keepsakes.length && !chronicleComplete) {
        chronicleComplete = true;
        ctx.audio.playAwakenChord();
        companion.say('三件海岛纪念物全部收进毛线篮啦！猫岛夏日纪事圆满完成！');
        ctx.hud.showToast('猫岛群栖协奏完成！所有动物已安定，三件海岛纪念物全部归篮！');
      } else {
        companion.say(`收好「${ks.label}」放进毛线篮啦（${collectedCount}/3）！`);
        ctx.hud.showToast(`已收集纪念物：${ks.label}（${collectedCount}/3）`);
      }
      refreshHud();
    };

    const dispatchGateLever = () => {
      router.setRoute(
        [
          {
            id: 'd33_wp_gate_lever',
            position: new THREE.Vector3(4.2, 0, 11.5),
            toleranceM: 1.0,
            companionState: 'sprint',
            speech: '我这就去扶开花架木栅门！',
            onArrive: openTrellisGateByCompanion
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchTreatPad = () => {
      router.setRoute(
        [
          {
            id: 'd33_wp_gate_pass',
            position: new THREE.Vector3(0, 0, 8.5),
            toleranceM: 1.2,
            companionState: 'sprint',
            speech: '我带着野餐篮和甜甜圈去阳光小巷安抚垫！'
          },
          {
            id: 'd33_wp_treat_pad',
            position: new THREE.Vector3(0, 0, -1),
            toleranceM: 1.0,
            companionState: 'hold',
            onArrive: activateTreatPadByCompanion
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchKeepsakePickup = (ks: KeepsakeEntry) => {
      if (!ks.dropped || ks.collected) return;
      router.setRoute(
        [
          {
            id: `d33_wp_pick_${ks.id}`,
            position: ks.dropPos.clone(),
            toleranceM: 1.1,
            companionState: 'sprint',
            speech: `我去拾起「${ks.label}」送进灯塔毛线篮！`
          },
          {
            id: `d33_wp_deliver_${ks.id}`,
            position: new THREE.Vector3(0, 2.0, -14.5),
            toleranceM: 1.2,
            companionState: 'hold',
            onArrive: () => collectKeepsakeByCompanion(ks)
          }
        ],
        { holdAtEnd: true }
      );
    };

    const buildCommandTargets = (): CrosshairCommandTarget[] => {
      const targets: CrosshairCommandTarget[] = [
        {
          id: 'd33_cmd_trellis_gate',
          actionVerb: '扶开花架木栅门',
          label: '潮池门栓',
          position: new THREE.Vector3(4.2, 0.5, 11.5),
          ringPosition: new THREE.Vector3(4.2, 0.0, 11.5),
          radius: 1.8,
          ringRadius: 0.72,
          object: gateLeverGroup,
          enabled: !trellisGateHeldOpen,
          onDispatch: dispatchGateLever
        },
        {
          id: 'd33_cmd_treat_pad',
          actionVerb: '展示点心安抚小动物',
          label: '阳光小巷安抚垫',
          position: new THREE.Vector3(0, 0.4, -1),
          ringPosition: new THREE.Vector3(0, 0.0, -1),
          radius: 2.0,
          ringRadius: 1.15,
          object: treatPadGroup,
          enabled: !treatPadActive,
          onDispatch: dispatchTreatPad
        }
      ];

      for (const ks of keepsakes) {
        targets.push({
          id: `d33_cmd_${ks.id}`,
          actionVerb: '拾取并送入毛线篮',
          label: ks.label,
          position: ks.dropPos.clone().add(new THREE.Vector3(0, 0.25, 0)),
          ringPosition: ks.dropPos.clone(),
          radius: 1.6,
          ringRadius: 0.65,
          object: ks.object ?? ks.beaconGroup,
          enabled: ks.dropped && !ks.collected,
          onDispatch: () => dispatchKeepsakePickup(ks)
        });
      }

      return targets;
    };

    const emitChime = (origin?: THREE.Vector3, direction?: THREE.Vector3) => {
      const pulseOrigin = (origin ?? aimOverride?.origin ?? lastPlayerPos).clone();
      const pulseDir = (direction ?? aimOverride?.direction ?? lastPlayerForward).clone();
      if (pulseDir.lengthSq() <= 1e-6) {
        pulseDir.set(0, 0, -1);
      } else {
        pulseDir.normalize();
      }

      const pulse = sonar.emit({
        origin: pulseOrigin,
        direction: pulseDir,
        halfAngleRad: Math.PI, // Omnidirectional coastal wind chime resonance
        speed: 18,
        maxRadius: 26,
        ringThickness: 2.2,
        pitchBand: activePitch
      });
      chimeCount++;
      spawnVisualPulseRing(pulse.id, pulseOrigin, activePitch);
      ctx.audio.playChime(PITCH_CHIME_STEPS[activePitch]);
      refreshHud();
    };

    const triggerCommand = (explicitTargetId?: string): boolean => {
      const targets = buildCommandTargets();
      if (explicitTargetId) {
        const match = targets.find((t) => t.id === explicitTargetId && t.enabled !== false);
        if (match) return crosshair.dispatch(match);
        return false;
      }
      if (crosshair.getHoveredTarget()) {
        return crosshair.dispatch();
      }
      // Fallback: dispatch next progression target so single-pointer HUD button always works smoothly
      const fallback = targets.find((t) => t.enabled !== false);
      if (fallback) {
        return crosshair.dispatch(fallback);
      }
      return false;
    };

    const refreshHud = () => {
      const catsSettled = BEAT1_CAT_IDS.filter((id) => fauna.getAgentState(id) === 'settled').length;
      const alleySettled = BEAT2_ALLEY_IDS.filter((id) => fauna.getAgentState(id) === 'settled').length;
      const birdsFlushed = BEAT3_BIRD_IDS.filter(
        (id) => fauna.getAgentState(id) === 'startled' || fauna.getAgentState(id) === 'settled'
      ).length;
      const keepsakesCollected = keepsakes.filter((k) => k.collected).length;

      ctx.hud.setObjectives([
        {
          id: 'beat1_cats',
          label: `Beat 1 · [F] 扶开花架门 + 低音 [Q] 唤三只潮池猫入窝 (${catsSettled}/3)`,
          done: beat1Complete
        },
        {
          id: 'beat2_alley',
          label: `Beat 2 · [F] 展示点心 + 中音 [Q] 安抚犬兔与松鼠 (${alleySettled}/4)`,
          done: beat2Complete
        },
        {
          id: 'beat3_birds',
          label: `Beat 3 · 高音 [Q] 惊飞栖鸟 (${birdsFlushed}/3) 并 [F] 收集纪念物入篮 (${keepsakesCollected}/3)`,
          done: chronicleComplete
        }
      ]);

      ctx.hud.setStatusBadge(
        chronicleComplete
          ? '猫岛纪事圆满完成 🐾'
          : `当前风铃：${PITCH_LABELS[activePitch]} | 已安定 ${fauna.getAllAgents().filter((a) => a.state === 'settled').length}/10`
      );

      const actions: CustomActionButton[] = [
        {
          id: 'd33_btn_chime',
          label: `摇响风铃 [Q] (${activePitch.toUpperCase()})`,
          active: true,
          onClick: () => emitChime()
        },
        {
          id: 'd33_btn_pitch_cycle',
          label: `切换音高 [R]`,
          onClick: () => {
            cyclePitch();
          }
        },
        {
          id: 'd33_btn_pitch_low',
          label: '低音 Low',
          active: activePitch === 'low',
          onClick: () => setPitch('low')
        },
        {
          id: 'd33_btn_pitch_mid',
          label: '中音 Mid',
          active: activePitch === 'mid',
          onClick: () => setPitch('mid')
        },
        {
          id: 'd33_btn_pitch_high',
          label: '高音 High',
          active: activePitch === 'high',
          onClick: () => setPitch('high')
        },
        {
          id: 'd33_btn_companion',
          label: '同伴指令 [F]',
          onClick: () => {
            triggerCommand();
          }
        }
      ];
      ctx.hud.setCustomActions(actions);
    };

    // === Register Interactables (supports [E] / browser smoke test) ===
    ctx.registerInteractable({
      id: 'd33_interact_trellis_gate',
      label: '与同伴一起扶开花架木栅门',
      object: gateLeverGroup,
      radius: 3.2,
      onInteract: () => {
        if (!trellisGateHeldOpen) {
          dispatchGateLever();
        } else {
          emitChime();
        }
      }
    });

    ctx.registerInteractable({
      id: 'd33_interact_treat_pad',
      label: '在阳光小巷点心垫展示点心',
      object: treatPadGroup,
      radius: 3.4,
      onInteract: () => {
        if (!treatPadActive) {
          dispatchTreatPad();
        } else {
          setPitch('mid', false);
          emitChime(new THREE.Vector3(0, 1.5, -1), new THREE.Vector3(0, 0, -1));
        }
      }
    });

    ctx.registerInteractable({
      id: 'd33_interact_picnic_basket',
      label: '查看灯塔野餐毛线篮纪事',
      object: built.objectsById.get('d33_keepsake_basket') ?? basketRing,
      radius: 3.2,
      onInteract: () => {
        const count = keepsakes.filter((k) => k.collected).length;
        ctx.hud.showToast(`灯塔毛线篮已收纳 ${count}/3 件海岛纪念物`);
        ctx.audio.playChime(3);
      }
    });

    // === Wire Engine Active Tool [Q], Companion Command [F], & Pitch Hotkeys ===
    const unsubTool = ctx.onActiveToolUse?.((info: ActiveToolUseInfo) => {
      emitChime(info.origin, info.direction);
    });

    const unsubCompanion = ctx.onCompanionCommand?.((info: CompanionCommandInfo) => {
      triggerCommand(info.targetId ?? undefined);
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (hasOpenModalDialog()) return;
      if (e.code === 'KeyR') {
        cyclePitch();
      } else if (e.code === 'Digit1') {
        setPitch('low');
      } else if (e.code === 'Digit2') {
        setPitch('mid');
      } else if (e.code === 'Digit3') {
        setPitch('high');
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', onKeyDown);
    }

    // === Deterministic Simulation Step ===
    const stepSimulation = (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => {
      const safeDt = Math.max(0, Math.min(dt, 0.1));
      elapsed += safeDt;

      if (playerPos) lastPlayerPos.copy(playerPos);
      if (playerForward && playerForward.lengthSq() > 1e-6) {
        lastPlayerForward.copy(playerForward).normalize();
      }

      // 1. Update companion & waypoint router
      const simRuntimeState: RuntimeState = {
        elapsed,
        cameraMode: 'first-person',
        playerPosition: lastPlayerPos,
        playerForward: lastPlayerForward,
        playerSpeed: 0,
        idleSeconds: 0
      };
      companion.update(safeDt, simRuntimeState);
      router.update();

      // 2. Step sonar emitter & autonomous fauna controller
      const { faunaResult } = fauna.stepWithSonar(safeDt, sonar);

      if (faunaResult.blockedByGateIds.includes('trellis_gate')) {
        gateBlockCount++;
      }

      // Reveal dropped keepsakes when birds flush
      if (faunaResult.keepsakeDrops.length > 0) {
        for (const drop of faunaResult.keepsakeDrops) {
          const entry = keepsakes.find((k) => k.id === drop.keepsakeId);
          if (entry && !entry.dropped) {
            entry.dropped = true;
            entry.beaconGroup.visible = true;
            if (entry.object) {
              entry.object.visible = true;
              entry.object.position.copy(entry.dropPos);
            }
            ctx.audio.playChime(6);
            ctx.hud.showToast(`栖鸟掠起，落下纪念物「${entry.label}」！瞄准按 [F] 派同伴拾取`);
          }
        }
        refreshHud();
      }

      // Check Beat 1, Beat 2, Beat 3 progression transitions
      let hudDirty = false;
      if (!beat1Complete && fauna.areAgentsSettled(BEAT1_CAT_IDS)) {
        beat1Complete = true;
        ctx.audio.playAwakenChord();
        companion.say('三只潮池小猫都安心蜷在猫窝里啦！接下来去阳光小巷用点心安抚小狗和小兔吧！');
        ctx.hud.showToast('Beat 1 完成！三只小猫已安睡在暖阳猫窝');
        hudDirty = true;
      }

      if (!beat2Complete && fauna.areAgentsSettled(BEAT2_ALLEY_IDS)) {
        beat2Complete = true;
        ctx.audio.playAwakenChord();
        companion.say('柯基、柴犬、垂耳兔和小松鼠都安顿好啦！去北侧灯塔露台切高音惊飞栖鸟吧！');
        ctx.hud.showToast('Beat 2 完成！阳光小巷小动物已全部安抚');
        hudDirty = true;
      }

      if (
        !beat3BirdsFlushed &&
        BEAT3_BIRD_IDS.every((id) => {
          const st = fauna.getAgentState(id);
          return st === 'startled' || st === 'settled';
        })
      ) {
        beat3BirdsFlushed = true;
        hudDirty = true;
      }

      if (hudDirty || faunaResult.stateChanges.length > 0) {
        refreshHud();
      }

      // 3. Animate trellis gate leaves
      const targetOpen = trellisGateHeldOpen ? 1 : 0;
      gateOpenAnim += (targetOpen - gateOpenAnim) * Math.min(1, safeDt * 6.0);
      leftLeafPivot.rotation.y = -gateOpenAnim * (Math.PI * 0.48);
      rightLeafPivot.rotation.y = gateOpenAnim * (Math.PI * 0.48);
      leverRingMat.emissiveIntensity = trellisGateHeldOpen ? 1.5 : 0.75 + Math.sin(elapsed * 3.5) * 0.25;

      // 4. Animate treat-coaxing props when companion is presenting treats
      if (treatPadActive) {
        const hover = 0.22 + Math.sin(elapsed * 4.0) * 0.06;
        if (treatBasketObj) treatBasketObj.position.y = hover;
        if (treatDonutObj) {
          treatDonutObj.position.y = hover + 0.1;
          treatDonutObj.rotation.y = elapsed * 1.4;
        }
        treatRingMat.emissiveIntensity = 1.45 + Math.sin(elapsed * 5.0) * 0.25;
      }

      // 5. Animate dropped keepsake beacons
      for (const ks of keepsakes) {
        if (ks.dropped && !ks.collected) {
          ks.beaconGroup.rotation.y = elapsed * 1.6;
          if (ks.object) {
            ks.object.position.y = ks.dropPos.y + 0.12 + Math.sin(elapsed * 4.2) * 0.05;
            ks.object.rotation.y = elapsed * 1.2;
          }
        }
      }

      // 6. Sync visual chime rings with active sonar pulses
      const activePulses = new Map(sonar.getActivePulses().map((p) => [p.id, p]));
      for (let i = visualPulseRings.length - 1; i >= 0; i--) {
        const item = visualPulseRings[i];
        const pulse = activePulses.get(item.pulseId);
        if (!pulse) {
          root.remove(item.mesh);
          item.mat.dispose();
          visualPulseRings.splice(i, 1);
          continue;
        }
        const r = Math.max(0.4, pulse.currentRadius);
        item.mesh.scale.set(r, r, 1);
        const fade = THREE.MathUtils.clamp(1 - pulse.currentRadius / pulse.maxRadius, 0, 1);
        item.mat.opacity = 0.72 * fade;
      }

      // 7. Update crosshair command highlight ring
      const aimOrigin = aimOverride?.origin ?? ctx.camera.position;
      const aimDir = aimOverride?.direction ?? ctx.camera.getWorldDirection(new THREE.Vector3());
      crosshair.update(safeDt, aimOrigin, aimDir, buildCommandTargets());
    };

    refreshHud();
    companion.say('欢迎来到海岸猫岛！先按 [F] 派我去扶开花架木栅门，再用低音风铃 [Q] 唤小猫进猫窝吧！');

    const debugHandle: D33DebugHandle = {
      setAimOverride: (origin, direction) => {
        aimOverride = { origin: origin.clone(), direction: direction.clone().normalize() };
      },
      clearAimOverride: () => {
        aimOverride = null;
      },
      setPitchBand: (pitch) => setPitch(pitch, false),
      cyclePitchBand: () => cyclePitch(),
      emitChimePulse: () => emitChime(),
      triggerCompanionCommand: (id) => triggerCommand(id),
      stepSimulation,
      getFaunaController: () => fauna
    };

    return {
      update(dt: number, state: RuntimeState) {
        stepSimulation(dt, state.playerPosition, state.playerForward);
      },

      getStateSnapshot() {
        return {
          activePitch,
          trellisGateHeldOpen,
          treatPadActive,
          beat1Complete,
          beat2Complete,
          beat3BirdsFlushed,
          chronicleComplete,
          chimeCount,
          gateBlockCount,
          settledFaunaCount: fauna.getAllAgents().filter((a) => a.state === 'settled').length,
          droppedKeepsakesCount: keepsakes.filter((k) => k.dropped).length,
          collectedKeepsakesCount: keepsakes.filter((k) => k.collected).length,
          _debug: debugHandle
        };
      },

      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];
        const dt = 1 / 30;

        // Step 1: Verify closed trellis gate blocks Beat 1 cats when lured
        setPitch('low', false);
        emitChime(new THREE.Vector3(0, 1.5, 6), new THREE.Vector3(0, 0, 1));
        for (let i = 0; i < 90; i++) {
          stepSimulation(dt, new THREE.Vector3(0, 0, 6), new THREE.Vector3(0, 0, 1));
        }
        const blockedBeforeOpen = gateBlockCount > 0 && !beat1Complete;
        steps.push(
          blockedBeforeOpen
            ? `PASS: Closed trellis gate blocked Beat 1 cats (${gateBlockCount} barrier checks)`
            : `FAIL: Expected closed trellis gate to block Beat 1 cats (gateBlockCount=${gateBlockCount})`
        );

        // Step 2: Dispatch companion via [F] to hold trellis gate open, then lure cats with low chime
        triggerCommand('d33_cmd_trellis_gate');
        for (let i = 0; i < 150; i++) {
          stepSimulation(dt, new THREE.Vector3(0, 0, 14), new THREE.Vector3(0, 0, -1));
        }
        setPitch('low', false);
        emitChime(new THREE.Vector3(0, 1.5, 6), new THREE.Vector3(0, 0, 1));
        for (let i = 0; i < 180; i++) {
          stepSimulation(dt, new THREE.Vector3(0, 0, 6), new THREE.Vector3(0, 0, 1));
        }
        steps.push(
          trellisGateHeldOpen && beat1Complete
            ? 'PASS: Companion held trellis gate open and all 3 tidepool cats settled in sanctuary'
            : `FAIL: Beat 1 incomplete (gateOpen=${trellisGateHeldOpen}, beat1Complete=${beat1Complete})`
        );

        // Step 3: Dispatch companion to Beat 2 treat-coaxing pad & ring mid-pitch chime
        triggerCommand('d33_cmd_treat_pad');
        for (let i = 0; i < 210; i++) {
          stepSimulation(dt, new THREE.Vector3(0, 0, 2), new THREE.Vector3(0, 0, -1));
        }
        setPitch('mid', false);
        emitChime(new THREE.Vector3(0, 1.5, -1), new THREE.Vector3(0, 0, -1));
        for (let i = 0; i < 180; i++) {
          stepSimulation(dt, new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, -1));
        }
        steps.push(
          treatPadActive && beat2Complete
            ? 'PASS: Companion presented treats and all 4 alley animals (corgi, shiba, bunny, squirrel) settled'
            : `FAIL: Beat 2 incomplete (treatPadActive=${treatPadActive}, beat2Complete=${beat2Complete})`
        );

        // Step 4: Ring high-pitch chime on Lighthouse Overlook to flush 3 perched birds & drop keepsakes
        setPitch('high', false);
        emitChime(new THREE.Vector3(0, 3.5, -15), new THREE.Vector3(0, 0, -1));
        for (let i = 0; i < 120; i++) {
          stepSimulation(dt, new THREE.Vector3(0, 2, -15), new THREE.Vector3(0, 0, -1));
        }
        const droppedCount = keepsakes.filter((k) => k.dropped).length;
        const birdsSettled = fauna.areAgentsSettled(BEAT3_BIRD_IDS);
        steps.push(
          droppedCount === 3 && birdsSettled
            ? 'PASS: High-pitch chime flushed all 3 coastal birds to new perches and dropped 3 keepsakes'
            : `FAIL: Beat 3 flush incomplete (dropped=${droppedCount}/3, birdsSettled=${birdsSettled})`
        );

        // Step 5: Dispatch companion via [F] to collect all 3 dropped keepsakes into picnic basket
        for (const ks of keepsakes) {
          triggerCommand(`d33_cmd_${ks.id}`);
          for (let i = 0; i < 210; i++) {
            stepSimulation(dt, new THREE.Vector3(0, 2, -15), new THREE.Vector3(0, 0, -1));
          }
        }
        const collectedCount = keepsakes.filter((k) => k.collected).length;
        steps.push(
          chronicleComplete && collectedCount === 3
            ? 'PASS: Companion delivered all 3 keepsakes into picnic basket and completed Island Chronicle'
            : `FAIL: Keepsake collection incomplete (${collectedCount}/3, chronicleComplete=${chronicleComplete})`
        );

        const passed =
          blockedBeforeOpen &&
          trellisGateHeldOpen &&
          beat1Complete &&
          treatPadActive &&
          beat2Complete &&
          droppedCount === 3 &&
          birdsSettled &&
          collectedCount === 3 &&
          chronicleComplete;

        return {
          passed,
          steps,
          details: {
            gateBlockCount,
            trellisGateHeldOpen,
            beat1Complete,
            treatPadActive,
            beat2Complete,
            droppedCount,
            collectedCount,
            chronicleComplete
          }
        };
      },

      dispose() {
        unsubTool?.();
        unsubCompanion?.();
        if (typeof window !== 'undefined') {
          window.removeEventListener('keydown', onKeyDown);
        }
        crosshair.dispose();
        sonar.clear();
        for (const item of visualPulseRings) {
          root.remove(item.mesh);
          item.mat.dispose();
        }
        visualPulseRings.length = 0;
        pulseRingGeo.dispose();
        ctx.audio.stopAmbience();
        atmosphere?.dispose();
        if (root.parent) root.parent.remove(root);
        disposeObjectTree(root);
      }
    };
  }
};

export default d33CoastalCatIslandCoop;
