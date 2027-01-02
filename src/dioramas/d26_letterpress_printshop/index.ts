import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import { CompanionWaypointRouter } from '../../engine/coop-mechanics';
import { disposeObjectTree } from '../../engine/palette';
import type {
  CustomActionButton,
  DioramaContext,
  DioramaInstance,
  DioramaModule,
  RuntimeState,
  SelfTestResult
} from '../../engine/types';
import blueprintData from './blueprint.json';

const WORKSHOP_COLORS = {
  timberFloor: 0xb98d62,
  mezzanineWood: 0x9f7349,
  plasterWall: 0xece1cf,
  brickTrim: 0x9a5d48,
  roofBeam: 0x5c3e2a,
  skylightGlass: 0xd8ecff,
  castIron: 0x2b3138,
  castIronHighlight: 0x454f5a,
  brass: 0xd8a84e,
  copper: 0xc97b4b,
  paperCream: 0xf7f1e3,
  inkCyan: 0x1697c8,
  inkMagenta: 0xd13874,
  inkYellow: 0xe8b923,
  spotVermilion: 0xd9442c,
  spotGold: 0xc99628,
  spotIndigo: 0x2f4389,
  warmLamp: 0xffd596,
  clothRed: 0xa73d38,
  clothTeal: 0x2d6e73,
  clothOchre: 0xc88d32
} as const;

export type WoodblockMotifId = 'sunburst_harbor' | 'botanical_fern' | 'lighthouse_type';
export type TypeChaseId = 'broadsheet_serif' | 'woodtype_poster' | 'pocket_folio';
export type SpotInkId = 'vermilion' | 'leaf_gold' | 'indigo';

interface MotifSpec {
  id: WoodblockMotifId;
  label: string;
  headline: string;
  subline: string;
}

interface ChaseSpec {
  id: TypeChaseId;
  label: string;
  columns: number;
  borderDouble: boolean;
}

interface SpotInkSpec {
  id: SpotInkId;
  label: string;
  hex: string;
  color: number;
}

const MOTIFS: readonly MotifSpec[] = [
  { id: 'sunburst_harbor', label: 'Sunburst Harbor', headline: 'SUMMER HARBOR GAZETTE', subline: 'NO. 26 · HAND-PULLED EDITION' },
  { id: 'botanical_fern', label: 'Botanical Fern', headline: 'COASTAL FLORA FOLIO', subline: 'PRESSED & OVERPRINTED IN 4 PASSES' },
  { id: 'lighthouse_type', label: 'Lighthouse Type', headline: 'BEACON PRESS ALMANAC', subline: 'WOODBLOCK & LEAD TYPE SPECIMEN' }
];

const CHASES: readonly ChaseSpec[] = [
  { id: 'broadsheet_serif', label: 'Broadsheet Serif', columns: 2, borderDouble: true },
  { id: 'woodtype_poster', label: 'Woodtype Poster', columns: 1, borderDouble: false },
  { id: 'pocket_folio', label: 'Pocket Folio', columns: 3, borderDouble: true }
];

const SPOT_INKS: readonly SpotInkSpec[] = [
  { id: 'vermilion', label: 'Vermilion', hex: '#d9442c', color: WORKSHOP_COLORS.spotVermilion },
  { id: 'leaf_gold', label: 'Leaf Gold', hex: '#c99628', color: WORKSHOP_COLORS.spotGold },
  { id: 'indigo', label: 'Indigo', hex: '#2f4389', color: WORKSHOP_COLORS.spotIndigo }
];

const PASS_NAMES = ['Cyan', 'Magenta', 'Yellow', 'Spot Ink'] as const;
const PASS_COLORS = [
  WORKSHOP_COLORS.inkCyan,
  WORKSHOP_COLORS.inkMagenta,
  WORKSHOP_COLORS.inkYellow,
  WORKSHOP_COLORS.spotVermilion
] as const;

const terrainHeight = (): number => 0.0;
const blueprint = blueprintData as unknown as DioramaBlueprint;

export interface D26DebugHandle {
  selectMotif: (id: WoodblockMotifId) => void;
  selectChase: (id: TypeChaseId) => void;
  selectSpotInk: (id: SpotInkId) => void;
  lockChase: () => void;
  commandTarget: (targetId: 'd26_cmd_ink_bench' | 'd26_cmd_pulley' | 'd26_cmd_bindery') => void;
  stepSimulation: (
    dt: number,
    opts?: {
      playerPos?: THREE.Vector3;
      playerForward?: THREE.Vector3;
      isInteractHeld?: boolean;
      interactHoldSeconds?: number;
    }
  ) => void;
  getPressMetrics: () => {
    rollerAngle: number;
    carriageZ: number;
    paperFeedOffset: number;
    crankProgress: number;
    completedPasses: number;
    proofRenderCount: number;
    hasCanvasTexture: boolean;
  };
}

export const d26LetterpressPrintshop: DioramaModule = {
  meta: {
    id: 'd26_letterpress_printshop',
    title: 'D26 · 双层活版印刷与装帧工坊（Letterpress Printshop & Bookbindery）',
    subtitle:
      '全封闭双层活版印刷工坊：在排字台选定木刻母题、活字版框与专色油墨，长按 [E] 摇动铸铁滚筒印刷机完成 CMY+专色四次套印并实时生成打样，按 [F] 指挥 AI 同伴换墨辊、登二层夹层拉紧晾晒滑轮并装帧上架！',
    theme: '室内活版工坊 · 机械套印 × 双人装帧协作',
    mechanics: [
      '木刻版画与活字锁版',
      '连续 [E] 摇柄滚筒套印',
      '实时 CMY+专色 CanvasTexture 打样',
      '滚墨台换辊协同',
      '二层晾晒滑轮张紧',
      '橱窗精装书装帧展示'
    ],
    tags: ['3D', 'interior', 'co-op', 'workshop', 'printshop', 'expansion-assets'],
    inspirations: ['It Takes Two', 'Unpacking', 'Maquette'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 6.5],
    spawnLookAt: [0, 1.6, -1.5],
    boundsRadius: 22
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);
    ctx.audio.startAmbience('bells');

    const atmosphere = ctx.applyAtmosphere?.('sunset', {
      shadowFrustumExtent: 26,
      practicalLights: [
        { position: [0, 4.2, 0], color: WORKSHOP_COLORS.warmLamp, intensity: 2.5, distance: 16 },
        { position: [-5.5, 3.2, 1.5], color: WORKSHOP_COLORS.warmLamp, intensity: 1.8, distance: 12 },
        { position: [5.5, 3.2, 1.5], color: WORKSHOP_COLORS.warmLamp, intensity: 1.8, distance: 12 },
        { position: [-4.5, 3.2, -6.0], color: WORKSHOP_COLORS.warmLamp, intensity: 1.9, distance: 12 },
        { position: [1.5, 6.0, -7.2], color: WORKSHOP_COLORS.warmLamp, intensity: 2.0, distance: 14 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    ctx.applyBlueprint(blueprint, [], {
      autoCollide: true,
      excludeCollisionIds: ['d26_storefront_south']
    });

    // === Shared Materials ===
    const floorMat = ctx.materials.matte(WORKSHOP_COLORS.timberFloor, { surface: 'timber' });
    const mezzWoodMat = ctx.materials.matte(WORKSHOP_COLORS.mezzanineWood, { surface: 'timber' });
    const wallMat = ctx.materials.matte(WORKSHOP_COLORS.plasterWall, { surface: 'plaster' });
    const brickMat = ctx.materials.matte(WORKSHOP_COLORS.brickTrim, { surface: 'stone' });
    const beamMat = ctx.materials.matte(WORKSHOP_COLORS.roofBeam, { surface: 'timber' });
    const ironMat = ctx.materials.matte(WORKSHOP_COLORS.castIron, { surface: 'stone' });
    const ironHiMat = ctx.materials.toon(WORKSHOP_COLORS.castIronHighlight);
    const brassMat = ctx.materials.toon(WORKSHOP_COLORS.brass);
    const copperMat = ctx.materials.toon(WORKSHOP_COLORS.copper);
    const skylightMat = ctx.materials.glass(WORKSHOP_COLORS.skylightGlass, 0.28);
    const paperMat = ctx.materials.matte(WORKSHOP_COLORS.paperCream);

    // === 1. Enclosed Two-Story Workshop Shell & CollisionWorld ===
    // Ground Floor Slab (20m x 20m, top at Y = 0)
    const groundFloor = new THREE.Mesh(new THREE.BoxGeometry(20.4, 0.4, 20.4), floorMat);
    groundFloor.position.set(0, -0.2, 0);
    groundFloor.receiveShadow = true;
    root.add(groundFloor);
    ctx.collision?.addWalkable({
      id: 'd26_walk_ground_floor',
      kind: 'box',
      center: [0, -0.4, 0],
      size: [20.4, 0.4, 20.4]
    });

    // Perimeter Walls (North, South, West, East) + BlockingVolumes
    const addWall = (
      id: string,
      cx: number,
      cz: number,
      w: number,
      h: number,
      d: number,
      withWainscot = true
    ) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
      wall.position.set(cx, h / 2, cz);
      wall.receiveShadow = true;
      wall.castShadow = true;
      root.add(wall);

      if (withWainscot) {
        const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 1.15, d + 0.04), brickMat);
        trim.position.set(cx, 0.575, cz);
        trim.receiveShadow = true;
        root.add(trim);
      }

      ctx.collision?.addBlocker({
        id,
        center: [cx, 0, cz],
        size: [w, h, d]
      });
    };

    // North wall (Z = -10.2)
    addWall('d26_wall_north', 0, -10.2, 20.8, 7.2, 0.4);
    // West wall (X = -10.2)
    addWall('d26_wall_west', -10.2, 0, 0.4, 7.2, 20.8);
    // East wall (X = +10.2)
    addWall('d26_wall_east', 10.2, 0, 0.4, 7.2, 20.8);
    // South wall (Z = +10.2) — split into left/right masonry + upper lintel + glazed storefront transom
    addWall('d26_wall_south_left', -6.8, 10.2, 7.2, 7.2, 0.4);
    addWall('d26_wall_south_right', 6.8, 10.2, 7.2, 7.2, 0.4);
    const southLintel = new THREE.Mesh(new THREE.BoxGeometry(6.8, 3.4, 0.4), wallMat);
    southLintel.position.set(0, 5.5, 10.2);
    root.add(southLintel);
    const southStorefrontGlass = new THREE.Mesh(new THREE.BoxGeometry(6.4, 3.6, 0.12), skylightMat);
    southStorefrontGlass.position.set(0, 2.0, 10.18);
    root.add(southStorefrontGlass);
    ctx.collision?.addBlocker({
      id: 'd26_wall_south_center',
      center: [0, 0, 10.2],
      size: [6.8, 7.2, 0.4]
    });

    // Timber Roof Trusses & Translucent Skylight (enclosed ceiling that preserves crisp orbit visibility)
    for (const tz of [-7.5, -2.5, 2.5, 7.5]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(20.2, 0.32, 0.34), beamMat);
      beam.position.set(0, 7.05, tz);
      beam.castShadow = true;
      root.add(beam);
    }
    const skylightStrip = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.08, 19.6), skylightMat);
    skylightStrip.position.set(0, 7.26, 0);
    root.add(skylightStrip);

    // Overhead Drying-Line Mezzanine Deck (Y = 3.0m, X in [-9.6, 9.6], Z in [-9.8, -5.4], depth 4.4m >= 2.0m)
    const mezzanineDeck = new THREE.Mesh(new THREE.BoxGeometry(19.2, 0.32, 4.4), mezzWoodMat);
    mezzanineDeck.position.set(0, 2.84, -7.6);
    mezzanineDeck.receiveShadow = true;
    mezzanineDeck.castShadow = true;
    root.add(mezzanineDeck);
    ctx.collision?.addWalkable({
      id: 'd26_walk_mezzanine_deck',
      kind: 'box',
      center: [0, 2.68, -7.6],
      size: [19.2, 0.32, 4.4]
    });

    // Mezzanine Structural Timber Support Posts (grounded at Y = 0)
    for (const px of [-9.2, -2.4, 3.2, 9.2]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.84, 0.28), beamMat);
      post.position.set(px, 1.42, -5.55);
      post.castShadow = true;
      post.receiveShadow = true;
      root.add(post);
    }

    // Mezzanine South Safety Balustrade (X in [-9.6, 6.4], leaving 2.8m stair entry opening at X in [6.4, 9.2])
    const railTop = new THREE.Mesh(new THREE.BoxGeometry(16.0, 0.12, 0.14), beamMat);
    railTop.position.set(-1.6, 4.0, -5.48);
    root.add(railTop);
    for (let rx = -9.2; rx <= 6.2; rx += 1.4) {
      const baluster = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.0, 0.08), ironMat);
      baluster.position.set(rx, 3.5, -5.48);
      root.add(baluster);
    }
    ctx.collision?.addBlocker({
      id: 'd26_mezz_balustrade_blocker',
      center: [-1.6, 3.0, -5.48],
      size: [16.0, 1.2, 0.22]
    });

    // East Walkable Staircase (X in [6.6, 9.2], width 2.6m >= 2.0m, Z: 0.0 -> -5.4, Y: 0 -> 3.0m)
    const stairGroup = new THREE.Group();
    const STEP_COUNT = 12;
    const stairWidth = 2.6;
    const stairDepth = 5.4;
    const stairHeight = 3.0;
    for (let i = 0; i < STEP_COUNT; i++) {
      const frac = (i + 1) / STEP_COUNT;
      const stepH = stairHeight / STEP_COUNT;
      const stepD = stairDepth / STEP_COUNT;
      const tread = new THREE.Mesh(new THREE.BoxGeometry(stairWidth, stepH, stepD + 0.04), mezzWoodMat);
      tread.position.set(7.9, frac * stairHeight - stepH * 0.5, -i * stepD - stepD * 0.5);
      tread.castShadow = true;
      tread.receiveShadow = true;
      stairGroup.add(tread);
    }
    // Staircase inner stringer & handrail
    const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 6.2), beamMat);
    stringer.position.set(6.62, 1.5, -2.7);
    stringer.rotation.x = Math.atan2(stairHeight, stairDepth);
    stairGroup.add(stringer);
    const stairHandrail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 6.2), brassMat);
    stairHandrail.position.set(6.62, 2.45, -2.7);
    stairHandrail.rotation.x = Math.atan2(stairHeight, stairDepth);
    stairGroup.add(stairHandrail);
    root.add(stairGroup);

    ctx.collision?.addWalkable({
      id: 'd26_walk_east_staircase',
      kind: 'stairs',
      center: [7.9, 0, -2.7],
      size: [stairWidth, stairHeight, stairDepth],
      rampAxis: '-z'
    });

    // Hanging Warm Pendant Lamps
    for (const [lx, ly, lz] of [
      [0, 5.2, 0],
      [-5.5, 4.6, 1.5],
      [5.5, 4.6, 1.5],
      [-4.5, 4.6, -6.0],
      [1.5, 6.3, -7.2]
    ]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 7.1 - ly, 6), ironMat);
      cord.position.set(lx, (7.1 + ly) * 0.5, lz);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.28, 12), copperMat);
      shade.position.set(lx, ly, lz);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 10), ctx.materials.glow(WORKSHOP_COLORS.warmLamp, 1.25));
      bulb.position.set(lx, ly - 0.12, lz);
      root.add(cord, shade, bulb);
    }

    // === 2. Live CMY + Spot-Ink CanvasTexture Proof Renderer (No-DOM Safe Fallback) ===
    const PROOF_W = 512;
    const PROOF_H = 384;
    let proofCtx: CanvasRenderingContext2D | null = null;
    let proofTexture: THREE.CanvasTexture | null = null;

    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const canvas = document.createElement('canvas');
      canvas.width = PROOF_W;
      canvas.height = PROOF_H;
      const ctx2d = canvas.getContext('2d');
      if (ctx2d) {
        proofCtx = ctx2d;
        proofTexture = new THREE.CanvasTexture(canvas);
        proofTexture.colorSpace = THREE.SRGBColorSpace;
        proofTexture.minFilter = THREE.LinearFilter;
        proofTexture.magFilter = THREE.LinearFilter;
      }
    }

    const proofSheetMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.02,
      ...(proofTexture ? { map: proofTexture } : {})
    });

    // === 3. Workshop Craft Stations ===
    // 3A. Composing Desk (West-Center: X = -5.5, Z = 1.5)
    const composingDesk = new THREE.Group();
    composingDesk.position.set(-5.5, 0, 1.5);
    const deskBase = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.92, 1.15), mezzWoodMat);
    deskBase.position.y = 0.46;
    deskBase.castShadow = true;
    deskBase.receiveShadow = true;
    const chaseBed = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.76), ironMat);
    chaseBed.position.set(0, 0.96, 0);
    const chaseTypeBlock = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.06, 0.56), brassMat);
    chaseTypeBlock.position.set(0, 1.02, 0);
    const chaseLockIndicator = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.14, 0.08, 12),
      ctx.materials.glow(WORKSHOP_COLORS.brass, 0.95)
    );
    chaseLockIndicator.position.set(0.75, 0.97, 0);
    composingDesk.add(deskBase, chaseBed, chaseTypeBlock, chaseLockIndicator);
    root.add(composingDesk);
    ctx.collision?.addBlocker({
      id: 'd26_blocker_composing_desk',
      center: [-5.5, 0, 1.5],
      size: [2.2, 1.1, 1.15]
    });

    // 3B. Central Cast-Iron Cylinder Letterpress (Hero Centerpiece: X = 0, Z = 0)
    const pressGroup = new THREE.Group();
    pressGroup.position.set(0, 0, 0);

    const pressPlinth = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.22, 3.2), ironMat);
    pressPlinth.position.y = 0.11;
    pressPlinth.receiveShadow = true;
    const frameLeft = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.55, 2.7), ironMat);
    frameLeft.position.set(-1.15, 0.95, 0);
    frameLeft.castShadow = true;
    const frameRight = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.55, 2.7), ironMat);
    frameRight.position.set(1.15, 0.95, 0);
    frameRight.castShadow = true;

    // Sliding Flatbed Carriage (holds the locked chase & moves along Z while cranking)
    const flatbedCarriage = new THREE.Group();
    flatbedCarriage.position.set(0, 0.88, 0.45);
    const bedPlate = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.12, 1.45), ironHiMat);
    const bedChase = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 1.05), brassMat);
    bedChase.position.y = 0.1;
    flatbedCarriage.add(bedPlate, bedChase);

    // Rotating Impression Cylinder + Spoked Brass Flywheel & Hand Crank
    const impressionCylinder = new THREE.Group();
    impressionCylinder.position.set(0, 1.38, -0.1);
    const drumMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 2.02, 20), ironHiMat);
    drumMesh.rotation.z = Math.PI / 2;
    drumMesh.castShadow = true;
    const drumStripe = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.08, 0.12), brassMat);
    drumStripe.position.set(0, 0.35, 0);
    impressionCylinder.add(drumMesh, drumStripe);

    const flywheel = new THREE.Group();
    flywheel.position.set(1.38, 1.28, -0.1);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.06, 10, 24), brassMat);
    rim.rotation.y = Math.PI / 2;
    flywheel.add(rim);
    for (let s = 0; s < 4; s++) {
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.08, 8), ironMat);
      spoke.rotation.x = (s * Math.PI) / 4;
      flywheel.add(spoke);
    }
    const crankHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.34, 8), copperMat);
    crankHandle.rotation.z = Math.PI / 2;
    crankHandle.position.set(0.18, 0.44, 0);
    flywheel.add(crankHandle);

    // Active Ink Distribution Roller (changes color to match active ink drum)
    const activeInkRollerMat = ctx.materials.toon(WORKSHOP_COLORS.inkCyan);
    const inkRollerBar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.96, 14), activeInkRollerMat);
    inkRollerBar.rotation.z = Math.PI / 2;
    inkRollerBar.position.set(0, 1.78, -0.45);

    // Paper Feed Sheet (slides across press bed during cranking)
    const paperFeedSheet = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.025, 0.86), paperMat);
    paperFeedSheet.position.set(0, 1.08, 0.72);

    // Live Proof Inspection Board right beside the delivery tray
    const proofBoardStand = new THREE.Group();
    proofBoardStand.position.set(-1.78, 0, 0.55);
    proofBoardStand.rotation.y = 0.42;
    const standPost = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.12, 0.16), beamMat);
    standPost.position.y = 0.56;
    const proofBacking = new THREE.Mesh(new THREE.BoxGeometry(1.36, 1.04, 0.08), mezzWoodMat);
    proofBacking.position.set(0, 1.38, 0);
    proofBacking.rotation.x = -0.28;
    const proofPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.22, 0.92), proofSheetMat);
    proofPlane.position.set(0, 1.39, 0.055);
    proofPlane.rotation.x = -0.28;
    proofBoardStand.add(standPost, proofBacking, proofPlane);

    pressGroup.add(
      pressPlinth,
      frameLeft,
      frameRight,
      flatbedCarriage,
      impressionCylinder,
      flywheel,
      inkRollerBar,
      paperFeedSheet,
      proofBoardStand
    );
    root.add(pressGroup);
    ctx.collision?.addBlocker({
      id: 'd26_blocker_cylinder_press',
      center: [0, 0, 0],
      size: [2.9, 1.9, 3.2]
    });

    // 3C. Ink-Roller Bench (East-Center: X = 5.5, Z = 1.5)
    const inkBench = new THREE.Group();
    inkBench.position.set(5.5, 0, 1.5);
    const inkTable = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.9, 1.2), mezzWoodMat);
    inkTable.position.y = 0.45;
    inkTable.castShadow = true;
    inkTable.receiveShadow = true;
    const inkSlab = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.06, 0.9), wallMat);
    inkSlab.position.y = 0.93;
    inkBench.add(inkTable, inkSlab);

    const inkDrumMeshes: THREE.Mesh[] = [];
    const drumPalette = [
      WORKSHOP_COLORS.inkCyan,
      WORKSHOP_COLORS.inkMagenta,
      WORKSHOP_COLORS.inkYellow,
      WORKSHOP_COLORS.spotVermilion
    ];
    drumPalette.forEach((col, i) => {
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.34, 14), ctx.materials.toon(col));
      drum.position.set(-0.55 + i * 0.36, 1.13, -0.1);
      drum.castShadow = true;
      inkDrumMeshes.push(drum);
      inkBench.add(drum);
    });
    const padInkBench = new THREE.Mesh(
      new THREE.CylinderGeometry(0.65, 0.72, 0.06, 18),
      ctx.materials.glow(WORKSHOP_COLORS.inkCyan, 0.85)
    );
    padInkBench.position.set(-1.3, 0.03, 0);
    inkBench.add(padInkBench);
    root.add(inkBench);
    ctx.collision?.addBlocker({
      id: 'd26_blocker_ink_bench',
      center: [5.5, 0, 1.5],
      size: [1.9, 1.1, 1.2]
    });

    // 3D. Mezzanine Overhead Drying-Line Pulley & Hanging Broadsheets (X = 1.5, Y = 3.0, Z = -6.5)
    const pulleyStation = new THREE.Group();
    pulleyStation.position.set(1.5, 3.0, -6.5);
    const pulleyPost = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.85, 0.24), beamMat);
    pulleyPost.position.y = 0.925;
    const pulleyWheel = new THREE.Group();
    pulleyWheel.position.set(0, 1.55, 0.22);
    const pRim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.05, 8, 18), brassMat);
    const pHub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.12, 10), ironMat);
    pHub.rotation.x = Math.PI / 2;
    pulleyWheel.add(pRim, pHub);
    const padPulley = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.68, 0.06, 18),
      ctx.materials.glow(WORKSHOP_COLORS.warmLamp, 0.85)
    );
    padPulley.position.set(0, 0.03, -0.4);
    pulleyStation.add(pulleyPost, pulleyWheel, padPulley);
    root.add(pulleyStation);

    // Overhead Drying Line & Hanging Broadsheets spanning across double-height workshop
    const dryingLineGroup = new THREE.Group();
    const ropeLine = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 11.4, 8), brassMat);
    ropeLine.rotation.x = Math.PI / 2;
    ropeLine.position.set(1.5, 4.55, -0.6);
    dryingLineGroup.add(ropeLine);

    const hangingSheets: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.72), proofSheetMat);
      sheet.material.side = THREE.DoubleSide;
      sheet.position.set(1.5, 4.12, -4.2 + i * 2.3);
      sheet.rotation.y = Math.PI / 2;
      sheet.visible = false;
      hangingSheets.push(sheet);
      dryingLineGroup.add(sheet);
    }
    root.add(dryingLineGroup);

    // 3E. Shopfront Display & Bookbindery Table (North-West: X = -4.5, Z = -6.0)
    const binderyGroup = new THREE.Group();
    binderyGroup.position.set(-4.5, 0, -6.0);
    const binderyTable = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.92, 1.25), mezzWoodMat);
    binderyTable.position.y = 0.46;
    binderyTable.castShadow = true;
    binderyTable.receiveShadow = true;
    const shopfrontEaselBacking = new THREE.Mesh(new THREE.BoxGeometry(1.52, 1.16, 0.1), beamMat);
    shopfrontEaselBacking.position.set(-0.45, 1.56, -0.25);
    shopfrontEaselBacking.rotation.x = -0.18;
    const shopfrontProofPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 1.02), proofSheetMat);
    shopfrontProofPlane.position.set(-0.45, 1.57, -0.19);
    shopfrontProofPlane.rotation.x = -0.18;
    const padBindery = new THREE.Mesh(
      new THREE.CylinderGeometry(0.65, 0.72, 0.06, 18),
      ctx.materials.glow(WORKSHOP_COLORS.clothOchre, 0.85)
    );
    padBindery.position.set(1.3, 0.03, 0.8);
    binderyGroup.add(binderyTable, shopfrontEaselBacking, shopfrontProofPlane, padBindery);

    // Bound Hardcover Editions Rack (populates as companion completes bookbinding)
    const boundBooksGroup = new THREE.Group();
    boundBooksGroup.position.set(0.62, 0.93, 0.05);
    const boundBookMeshes: THREE.Mesh[] = [];
    const bookSpineColors = [
      WORKSHOP_COLORS.clothRed,
      WORKSHOP_COLORS.clothTeal,
      WORKSHOP_COLORS.clothOchre,
      WORKSHOP_COLORS.spotIndigo
    ];
    for (let i = 0; i < 4; i++) {
      const book = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.34, 0.26),
        ctx.materials.toon(bookSpineColors[i % bookSpineColors.length])
      );
      book.position.set(-0.24 + i * 0.16, 0.17, 0);
      book.visible = false;
      boundBookMeshes.push(book);
      boundBooksGroup.add(book);
    }
    binderyGroup.add(boundBooksGroup);
    root.add(binderyGroup);
    ctx.collision?.addBlocker({
      id: 'd26_blocker_bindery_table',
      center: [-4.5, 0, -6.0],
      size: [2.4, 1.2, 1.25]
    });

    // === 4. Printshop Gameplay State ===
    let simTime = 0;
    let motifIndex = 0;
    let chaseIndex = 0;
    let spotInkIndex = 0;
    let chaseLocked = true;
    let completedPasses = 0; // 0..4 (Cyan, Magenta, Yellow, Spot Ink)
    let crankProgress = 0; // 0..1 for current pass
    let activeDrumIndex = 0; // 0..3
    let drumSwapsCompleted = 0;
    let pulleyTensioned = false;
    let pulleyTension = 0; // 0..1
    let boundBooksCount = 0;
    let proofRenderCount = 0;
    let lastProofSignature = '';
    let lastCrankTickBucket = -1;
    let wasInteractHeld = false;

    const getMotif = (): MotifSpec => MOTIFS[motifIndex];
    const getChase = (): ChaseSpec => CHASES[chaseIndex];
    const getSpotInk = (): SpotInkSpec => SPOT_INKS[spotInkIndex];

    const syncInkVisuals = () => {
      const nextColor =
        activeDrumIndex === 3 ? getSpotInk().color : PASS_COLORS[Math.min(activeDrumIndex, 2)];
      activeInkRollerMat.color.setHex(nextColor);
      if (inkDrumMeshes[3]) {
        const mat = inkDrumMeshes[3].material as THREE.MeshToonMaterial;
        mat.color.setHex(getSpotInk().color);
      }
    };

    const renderProofCanvas = () => {
      proofRenderCount++;
      const motif = getMotif();
      const chase = getChase();
      const spot = getSpotInk();
      lastProofSignature = `${motif.id}|${chase.id}|${spot.id}|passes=${completedPasses}|cured=${pulleyTensioned ? 1 : 0}`;

      if (!proofCtx || !proofTexture) return;
      const c = proofCtx;
      const w = PROOF_W;
      const h = PROOF_H;

      // Warm cotton rag paper base
      c.fillStyle = '#f6eedb';
      c.fillRect(0, 0, w, h);

      // Subtle paper border
      c.strokeStyle = '#d8cab0';
      c.lineWidth = 4;
      c.strokeRect(14, 14, w - 28, h - 28);
      if (chase.borderDouble) {
        c.lineWidth = 1.5;
        c.strokeRect(22, 22, w - 44, h - 44);
      }

      // Pass 1: Cyan underprint
      if (completedPasses >= 1) {
        c.save();
        c.globalAlpha = 0.72;
        c.fillStyle = '#1697c8';
        if (motif.id === 'sunburst_harbor') {
          c.fillRect(40, 210, w - 80, 72);
          c.fillStyle = '#0e6d96';
          for (let x = 48; x < w - 56; x += 42) {
            c.fillRect(x, 236, 26, 8);
          }
        } else if (motif.id === 'botanical_fern') {
          c.beginPath();
          c.ellipse(w * 0.5, 195, 128, 68, -0.15, 0, Math.PI * 2);
          c.fill();
        } else {
          c.fillRect(w * 0.5 - 32, 112, 64, 165);
        }
        c.restore();
      }

      // Pass 2: Magenta overprint
      if (completedPasses >= 2) {
        c.save();
        c.globalAlpha = 0.68;
        c.fillStyle = '#d13874';
        if (motif.id === 'sunburst_harbor') {
          c.beginPath();
          c.arc(w * 0.5, 190, 68, Math.PI, 0);
          c.fill();
        } else if (motif.id === 'botanical_fern') {
          for (let i = -3; i <= 3; i++) {
            c.beginPath();
            c.ellipse(w * 0.5 + i * 28, 190 - Math.abs(i) * 10, 14, 44, i * 0.18, 0, Math.PI * 2);
            c.fill();
          }
        } else {
          c.beginPath();
          c.moveTo(w * 0.5, 92);
          c.lineTo(w * 0.5 + 88, 162);
          c.lineTo(w * 0.5 - 88, 162);
          c.closePath();
          c.fill();
        }
        c.restore();
      }

      // Pass 3: Yellow warm sun / highlight overprint
      if (completedPasses >= 3) {
        c.save();
        c.globalAlpha = 0.78;
        c.fillStyle = '#e8b923';
        c.beginPath();
        c.arc(w * 0.5, 154, 42, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#e8b923';
        c.lineWidth = 6;
        for (let r = 0; r < 8; r++) {
          const ang = (r / 8) * Math.PI * 2;
          c.beginPath();
          c.moveTo(w * 0.5 + Math.cos(ang) * 52, 154 + Math.sin(ang) * 52);
          c.lineTo(w * 0.5 + Math.cos(ang) * 76, 154 + Math.sin(ang) * 76);
          c.stroke();
        }
        c.restore();
      }

      // Pass 4: Spot-Ink Typography & Keyline
      if (completedPasses >= 4) {
        c.save();
        c.fillStyle = spot.hex;
        c.strokeStyle = spot.hex;
        c.lineWidth = 3;
        c.strokeRect(32, 32, w - 64, h - 64);
        c.font = 'bold 24px Georgia, serif';
        c.textAlign = 'center';
        c.fillText(motif.headline, w * 0.5, 76);
        c.font = '600 13px monospace';
        c.fillText(motif.subline, w * 0.5, 314);
        c.fillText(`CHASE: ${chase.label.toUpperCase()} · SPOT: ${spot.label.toUpperCase()}`, w * 0.5, 338);
        c.restore();
      } else {
        c.fillStyle = '#6c5a46';
        c.font = '600 14px monospace';
        c.textAlign = 'center';
        c.fillText(`PROOF PASS ${completedPasses}/4 · ${motif.label.toUpperCase()}`, w * 0.5, 336);
      }

      proofTexture.needsUpdate = true;
    };

    // === 5. Companion & Asymmetric Co-op Command Targets ===
    const companion = ctx.createCompanion([2.4, 0, 5.2]);
    const router = new CompanionWaypointRouter(companion);

    const refreshHud = () => {
      const motif = getMotif();
      const chase = getChase();
      const spot = getSpotInk();

      ctx.hud.setObjectives([
        {
          id: 'd26_obj_compose',
          label: `1. 在排字台或 HUD 选定母题与版框并锁版（当前：${motif.label} · ${chase.label}）`,
          done: chaseLocked
        },
        {
          id: 'd26_obj_press',
          label: `2. 长按 [E] 摇动滚筒印刷机完成 4 次套色压印（进度：${completedPasses}/4）`,
          done: completedPasses >= 4
        },
        {
          id: 'd26_obj_drum',
          label: `3. 瞄准东侧滚墨台按 [F]，让同伴更换油墨辊（已换辊：${drumSwapsCompleted}）`,
          done: drumSwapsCompleted >= 1
        },
        {
          id: 'd26_obj_pulley',
          label: '4. 瞄准二层晾晒夹层滑轮按 [F]，让同伴登梯张紧晾晒绳风干印张',
          done: pulleyTensioned
        },
        {
          id: 'd26_obj_bindery',
          label: `5. 瞄准西北装帧台按 [F]，让同伴装帧精装画册上架橱窗（已上架：${boundBooksCount}）`,
          done: boundBooksCount >= 1
        }
      ]);

      const passLabel = completedPasses >= 4 ? '四色套印完成' : `套印 ${completedPasses}/4 (${PASS_NAMES[completedPasses]})`;
      ctx.hud.setStatusBadge(`${passLabel} | 专色:${spot.label} | 精装:${boundBooksCount}`);

      const actions: CustomActionButton[] = [
        {
          id: 'd26_action_motif',
          label: `母题：${motif.label}`,
          active: true,
          onClick: () => cycleMotif()
        },
        {
          id: 'd26_action_chase',
          label: `版框：${chase.label}`,
          active: chaseLocked,
          onClick: () => cycleChase()
        },
        {
          id: 'd26_action_spot_ink',
          label: `专色：${spot.label}`,
          onClick: () => cycleSpotInk()
        },
        {
          id: 'd26_action_lock_chase',
          label: '锁版并新开印张',
          onClick: () => lockChaseForNewSheet()
        }
      ];
      ctx.hud.setCustomActions(actions);
    };

    const lockChaseForNewSheet = () => {
      chaseLocked = true;
      completedPasses = 0;
      crankProgress = 0;
      activeDrumIndex = 0;
      pulleyTensioned = false;
      pulleyTension = 0;
      hangingSheets.forEach((s) => {
        s.visible = false;
      });
      syncInkVisuals();
      renderProofCanvas();
      ctx.audio.playInteract();
      ctx.hud.showToast(`已锁版：${getMotif().label}（${getChase().label} / 专色 ${getSpotInk().label}）`);
      refreshHud();
    };

    const cycleMotif = () => {
      motifIndex = (motifIndex + 1) % MOTIFS.length;
      chaseLocked = true;
      renderProofCanvas();
      ctx.audio.playInteract();
      ctx.hud.showToast(`切换木刻母题：${getMotif().label}`);
      refreshHud();
    };

    const cycleChase = () => {
      chaseIndex = (chaseIndex + 1) % CHASES.length;
      chaseLocked = true;
      renderProofCanvas();
      ctx.audio.playInteract();
      ctx.hud.showToast(`切换活字版框：${getChase().label}`);
      refreshHud();
    };

    const cycleSpotInk = () => {
      spotInkIndex = (spotInkIndex + 1) % SPOT_INKS.length;
      syncInkVisuals();
      renderProofCanvas();
      ctx.audio.playInteract();
      ctx.hud.showToast(`切换专色油墨：${getSpotInk().label}`);
      refreshHud();
    };

    const completePressPass = () => {
      if (completedPasses >= 4) return;
      completedPasses++;
      crankProgress = 0;
      activeDrumIndex = Math.min(completedPasses, 3);
      syncInkVisuals();
      renderProofCanvas();

      // Hang printed sheets on the overhead drying line as passes complete
      if (hangingSheets[completedPasses - 1]) {
        hangingSheets[completedPasses - 1].visible = true;
      }

      if (completedPasses < 4) {
        ctx.audio.playChime(completedPasses);
        ctx.hud.showToast(`完成第 ${completedPasses}/4 次套印（${PASS_NAMES[completedPasses - 1]}）！继续长按 [E] 或 [F] 让同伴换墨辊`);
      } else {
        ctx.audio.playAwakenChord();
        companion.say('四色套印全部压好了！按 [F] 叫我上二层夹层拉紧晾晒滑轮吧！');
        ctx.hud.showToast('四色套印打样完成！按 [F] 指挥同伴上二层夹层张紧晾晒滑轮！');
      }
      refreshHud();
    };

    const commandInkBench = () => {
      router.setRoute(
        [
          {
            id: 'd26_wp_ink',
            position: new THREE.Vector3(4.2, 0, 1.5),
            companionState: 'hold',
            speech: '收到！我去东侧滚墨台更换下一色油墨辊！'
          }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            drumSwapsCompleted++;
            activeDrumIndex = Math.min(completedPasses, 3);
            syncInkVisuals();
            ctx.audio.playChime(2);
            companion.say(`油墨辊已上墨就绪（${PASS_NAMES[activeDrumIndex]}）！摇柄手感会更顺滑！`);
            ctx.hud.showToast(`同伴完成换墨辊：${PASS_NAMES[activeDrumIndex]} 油墨已就位`);
            refreshHud();
          }
        }
      );
    };

    const commandMezzaninePulley = () => {
      router.setRoute(
        [
          {
            id: 'd26_wp_stair_foot',
            position: new THREE.Vector3(7.9, 0, 0.4),
            speech: '我走东侧楼梯上二层夹层去拉紧晾晒滑轮！'
          },
          {
            id: 'd26_wp_stair_mid',
            position: new THREE.Vector3(7.9, 1.5, -2.7)
          },
          {
            id: 'd26_wp_stair_top',
            position: new THREE.Vector3(7.9, 3.0, -6.2)
          },
          {
            id: 'd26_wp_pulley',
            position: new THREE.Vector3(1.5, 3.0, -6.5),
            companionState: 'hold'
          }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            pulleyTensioned = true;
            pulleyTension = 1.0;
            hangingSheets.forEach((s) => {
              s.visible = true;
            });
            renderProofCanvas();
            ctx.audio.playChime(4);
            companion.say('二层晾晒滑轮拉紧啦！印张已经风干定色，快按 [F] 让我去装帧上架！');
            ctx.hud.showToast('高空晾晒滑轮已张紧：印张风干定色完成！');
            refreshHud();
          }
        }
      );
    };

    const commandBindery = () => {
      const waypoints: Array<{ id: string; position: THREE.Vector3; companionState?: 'hold'; speech?: string }> = [];
      // If companion is currently up on the mezzanine, route safely back down the stairs
      if (companion.root.position.y > 1.2) {
        waypoints.push(
          { id: 'd26_wp_down_top', position: new THREE.Vector3(7.9, 3.0, -6.2), speech: '我先下楼梯去装帧台把风干大张装订成册！' },
          { id: 'd26_wp_down_mid', position: new THREE.Vector3(7.9, 1.5, -2.7) },
          { id: 'd26_wp_down_foot', position: new THREE.Vector3(7.9, 0, 0.4) }
        );
      }
      waypoints.push({
        id: 'd26_wp_bindery',
        position: new THREE.Vector3(-3.2, 0, -5.2),
        companionState: 'hold',
        speech: waypoints.length === 0 ? '我去西北装帧台把印张折页锁线、装订成精装画册！' : undefined
      });

      router.setRoute(waypoints, {
        holdAtEnd: true,
        onComplete: () => {
          if (completedPasses < 4) {
            completedPasses = 4;
            renderProofCanvas();
          }
          if (!pulleyTensioned) {
            pulleyTensioned = true;
            pulleyTension = 1.0;
          }
          boundBooksCount = Math.min(boundBooksCount + 1, boundBookMeshes.length);
          for (let i = 0; i < boundBookMeshes.length; i++) {
            boundBookMeshes[i].visible = i < boundBooksCount;
          }
          companion.setState('celebrate');
          ctx.audio.playAwakenChord();
          companion.say(`第 ${boundBooksCount} 本手工精装画册已经摆上橱窗展示架啦！`);
          ctx.hud.showToast(`装帧完成：第 ${boundBooksCount} 本精装画册已陈列至橱窗！`);
          refreshHud();
        }
      });
    };

    const dispatchCompanionCommand = (targetId?: string | null) => {
      if (targetId === 'd26_cmd_ink_bench') {
        commandInkBench();
        return;
      }
      if (targetId === 'd26_cmd_pulley') {
        commandMezzaninePulley();
        return;
      }
      if (targetId === 'd26_cmd_bindery') {
        commandBindery();
        return;
      }
      // Smart progression fallback when pressing [F] without direct reticle hit
      if (drumSwapsCompleted === 0) commandInkBench();
      else if (!pulleyTensioned) commandMezzaninePulley();
      else commandBindery();
    };

    // Register [F] Companion Command Targets
    ctx.registerCommandTarget?.({
      id: 'd26_cmd_ink_bench',
      label: '滚墨台油墨辊',
      actionVerb: '更换油墨辊',
      object: inkBench,
      position: new THREE.Vector3(4.2, 0.9, 1.5),
      ringPosition: new THREE.Vector3(4.2, 0.04, 1.5),
      arrivalPoint: new THREE.Vector3(4.2, 0, 1.5),
      companionState: 'hold',
      radius: 2.0,
      onCommand: () => commandInkBench()
    });

    ctx.registerCommandTarget?.({
      id: 'd26_cmd_pulley',
      label: '二层晾晒滑轮',
      actionVerb: '登梯张紧滑轮',
      object: pulleyStation,
      position: new THREE.Vector3(1.5, 4.2, -6.5),
      ringPosition: new THREE.Vector3(1.5, 3.04, -6.5),
      arrivalPoint: new THREE.Vector3(1.5, 3.0, -6.5),
      companionState: 'hold',
      radius: 2.2,
      onCommand: () => commandMezzaninePulley()
    });

    ctx.registerCommandTarget?.({
      id: 'd26_cmd_bindery',
      label: '橱窗装帧台',
      actionVerb: '装帧上架精装书',
      object: binderyGroup,
      position: new THREE.Vector3(-3.2, 0.9, -5.2),
      ringPosition: new THREE.Vector3(-3.2, 0.04, -5.2),
      arrivalPoint: new THREE.Vector3(-3.2, 0, -5.2),
      companionState: 'hold',
      radius: 2.0,
      onCommand: () => commandBindery()
    });

    const unsubCompanion = ctx.onCompanionCommand?.((info) => {
      dispatchCompanionCommand(info.targetId);
    });

    // Register [E] Interactables
    ctx.registerInteractable({
      id: 'd26_interact_compose',
      label: '排字台：切换木刻母题并锁版',
      object: composingDesk,
      radius: 3.4,
      onInteract: () => {
        cycleMotif();
      }
    });

    ctx.registerInteractable({
      id: 'd26_interact_press',
      label: '铸铁滚筒印刷机：长按 [E] 摇柄套印（点按推进一步）',
      object: pressGroup,
      radius: 4.2,
      onInteract: () => {
        if (completedPasses >= 4) {
          lockChaseForNewSheet();
          return;
        }
        // Discrete tap / smoke-test trigger gives a tactile nudge or finishes pass
        crankProgress = Math.min(1, crankProgress + 0.35);
        impressionCylinder.rotation.x += 0.9;
        flywheel.rotation.x += 1.2;
        ctx.audio.playInteract();
        if (crankProgress >= 1) {
          completePressPass();
        }
      }
    });

    // Initial render & HUD setup
    syncInkVisuals();
    renderProofCanvas();
    ctx.hud.setHint('排字台/HUD 选版 · 长按 [E] 摇动滚筒印刷机套印 · 瞄准站台按 [F] 指挥同伴换辊/登梯拉滑轮/装帧');
    refreshHud();

    const stepCore = (dt: number, state?: Partial<RuntimeState>) => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      simTime += safeDt;

      // Continuous [E] hold drives press roller rotation, carriage slide, paper feed, and ink transfer
      const playerPos = state?.playerPosition;
      const nearPress = !playerPos || Math.hypot(playerPos.x - 0, playerPos.z - 0) <= 5.5;
      const interactHeld = Boolean(state?.isInteractHeld);
      const holdSeconds = state?.interactHoldSeconds ?? 0;

      if (interactHeld && nearPress && completedPasses < 4) {
        // Companion drum swap boosts crank smoothness/speed
        const crankRate = drumSwapsCompleted > 0 ? 1.05 : 0.85;
        crankProgress += safeDt * crankRate;
        const spinDelta = safeDt * (4.2 + Math.min(holdSeconds, 1.5) * 1.4);
        impressionCylinder.rotation.x += spinDelta;
        flywheel.rotation.x += spinDelta * 1.35;
        inkRollerBar.rotation.x -= spinDelta * 1.8;

        // Tactile crank tick sound every ~0.25 progress
        const bucket = Math.floor(crankProgress * 4);
        if (bucket !== lastCrankTickBucket && bucket > 0 && bucket < 4) {
          lastCrankTickBucket = bucket;
          ctx.audio.playInteract();
        }

        if (crankProgress >= 1.0) {
          lastCrankTickBucket = -1;
          completePressPass();
        }
      } else if (!interactHeld && wasInteractHeld) {
        lastCrankTickBucket = -1;
      }
      wasInteractHeld = interactHeld;

      // Flatbed carriage & paper feed animation synchronized to crankProgress
      flatbedCarriage.position.z = 0.45 - Math.sin(crankProgress * Math.PI) * 0.85;
      paperFeedSheet.position.z = 0.72 - crankProgress * 1.15;
      paperFeedSheet.position.y = 1.08 + Math.sin(crankProgress * Math.PI) * 0.16;

      // Pulley wheel & overhead hanging sheets animation
      if (pulleyTensioned) {
        pulleyWheel.rotation.z = THREE.MathUtils.lerp(pulleyWheel.rotation.z, Math.PI * 2.5, safeDt * 3.2);
      }
      const swayAmp = pulleyTensioned ? 0.025 : 0.12;
      hangingSheets.forEach((sheet, idx) => {
        if (!sheet.visible) return;
        sheet.rotation.z = Math.sin(simTime * 2.1 + idx * 0.9) * swayAmp;
      });

      // Subtle chase lock indicator pulse
      chaseLockIndicator.scale.setScalar(1 + Math.sin(simTime * 3.2) * 0.06);

      router.update();
    };

    const debugHandle: D26DebugHandle = {
      selectMotif(id) {
        const idx = MOTIFS.findIndex((m) => m.id === id);
        if (idx >= 0) {
          motifIndex = idx;
          chaseLocked = true;
          renderProofCanvas();
          ctx.audio.playInteract();
          refreshHud();
        }
      },
      selectChase(id) {
        const idx = CHASES.findIndex((ch) => ch.id === id);
        if (idx >= 0) {
          chaseIndex = idx;
          chaseLocked = true;
          renderProofCanvas();
          ctx.audio.playInteract();
          refreshHud();
        }
      },
      selectSpotInk(id) {
        const idx = SPOT_INKS.findIndex((sp) => sp.id === id);
        if (idx >= 0) {
          spotInkIndex = idx;
          syncInkVisuals();
          renderProofCanvas();
          ctx.audio.playInteract();
          refreshHud();
        }
      },
      lockChase() {
        lockChaseForNewSheet();
      },
      commandTarget(targetId) {
        dispatchCompanionCommand(targetId);
      },
      stepSimulation(dt, opts = {}) {
        const state: RuntimeState = {
          elapsed: simTime + dt,
          cameraMode: 'first-person',
          playerPosition: opts.playerPos ?? new THREE.Vector3(0, 1.65, 2.2),
          playerForward: opts.playerForward ?? new THREE.Vector3(0, 0, -1),
          playerSpeed: 0,
          idleSeconds: 0,
          isInteractHeld: opts.isInteractHeld ?? false,
          interactHoldSeconds: opts.interactHoldSeconds ?? 0
        };
        stepCore(dt, state);
        companion.update(dt, state);
      },
      getPressMetrics() {
        return {
          rollerAngle: impressionCylinder.rotation.x,
          carriageZ: flatbedCarriage.position.z,
          paperFeedOffset: paperFeedSheet.position.z,
          crankProgress,
          completedPasses,
          proofRenderCount,
          hasCanvasTexture: proofTexture !== null
        };
      }
    };

    return {
      update(dt: number, state: RuntimeState) {
        stepCore(dt, state);
      },
      getStateSnapshot() {
        return {
          motif: getMotif().id,
          chase: getChase().id,
          spotInk: getSpotInk().id,
          chaseLocked,
          completedPasses,
          crankProgress: Number(crankProgress.toFixed(3)),
          drumSwapsCompleted,
          pulleyTensioned,
          pulleyTension,
          boundBooksCount,
          finaleAwakened: boundBooksCount > 0,
          proofRenderCount,
          lastProofSignature,
          companionState: companion.getState(),
          _debug: debugHandle
        };
      },
      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];

        // 1. Compose: select motif, chase, and spot ink
        debugHandle.selectMotif('botanical_fern');
        debugHandle.selectChase('woodtype_poster');
        debugHandle.selectSpotInk('leaf_gold');
        debugHandle.lockChase();
        steps.push(`compose_locked=${chaseLocked && getMotif().id === 'botanical_fern'}`);

        // 2. Companion swaps ink drum at ink-roller bench
        debugHandle.commandTarget('d26_cmd_ink_bench');
        for (let i = 0; i < 120; i++) {
          debugHandle.stepSimulation(1 / 30);
        }
        steps.push(`drum_swapped=${drumSwapsCompleted >= 1}`);

        // 3. Continuous [E] hold completes all 4 CMY + spot-ink passes
        let holdSec = 0;
        for (let i = 0; i < 200 && completedPasses < 4; i++) {
          holdSec += 1 / 30;
          debugHandle.stepSimulation(1 / 30, {
            playerPos: new THREE.Vector3(0, 1.65, 2.0),
            isInteractHeld: true,
            interactHoldSeconds: holdSec
          });
        }
        steps.push(`four_pass_overprint=${completedPasses === 4 && proofRenderCount >= 5}`);

        // 4. Companion climbs staircase to mezzanine and tensions drying-line pulley
        debugHandle.commandTarget('d26_cmd_pulley');
        for (let i = 0; i < 280; i++) {
          debugHandle.stepSimulation(1 / 30);
        }
        steps.push(`mezzanine_pulley=${pulleyTensioned}`);

        // 5. Companion binds cured broadsheets and places hardcover edition on shopfront display
        debugHandle.commandTarget('d26_cmd_bindery');
        for (let i = 0; i < 260; i++) {
          debugHandle.stepSimulation(1 / 30);
        }
        steps.push(`shopfront_bound=${boundBooksCount >= 1}`);

        const passed =
          chaseLocked &&
          drumSwapsCompleted >= 1 &&
          completedPasses === 4 &&
          pulleyTensioned &&
          boundBooksCount >= 1;

        return {
          passed,
          steps,
          details: {
            completedPasses,
            drumSwapsCompleted,
            pulleyTensioned,
            boundBooksCount,
            proofRenderCount,
            lastProofSignature
          }
        };
      },
      dispose() {
        ctx.audio.stopAmbience();
        unsubCompanion?.();
        ctx.unregisterInteractable('d26_interact_compose');
        ctx.unregisterInteractable('d26_interact_press');
        ctx.unregisterCommandTarget?.('d26_cmd_ink_bench');
        ctx.unregisterCommandTarget?.('d26_cmd_pulley');
        ctx.unregisterCommandTarget?.('d26_cmd_bindery');
        router.cancel();
        ctx.hud.setCustomActions([]);
        proofTexture?.dispose();
        proofSheetMat.dispose();
        atmosphere?.dispose();
        disposeObjectTree(root);
        ctx.scene.remove(root);
      }
    };
  }
};

export default d26LetterpressPrintshop;
