import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import { CompanionWaypointRouter } from '../../engine/coop-mechanics';
import { disposeObjectTree } from '../../engine/palette';
import {
  createViewfinderHudOverlay,
  validateForcedPerspectiveShot,
  type ForcedPerspectiveValidationResult
} from '../../engine/photo-optics';
import type {
  ActiveToolUseInfo,
  CompanionCommandInfo,
  CustomActionButton,
  DioramaContext,
  DioramaInstance,
  DioramaModule,
  SelfTestResult
} from '../../engine/types';
import blueprintData from './blueprint.json';

const TOWN_COLORS = {
  limestone: 0xebe2d0,
  seawallStone: 0xc8c0b0,
  terracotta: 0xd97d5b,
  seaBlue: 0x3b8fb8,
  bridgeWood: 0xc28a59,
  pierTimber: 0x9b6b43,
  viewfinderGold: 0xffe07d,
  beaconCyan: 0x7be9ff,
  sailCream: 0xfff8ea,
  hullNavy: 0x2f5578,
  hullDeck: 0xd6a674,
  wallCream: 0xf4ead8,
  wallBlush: 0xf2dcd0,
  wallMint: 0xdbece4,
  awningBlue: 0x4c8ab5,
  awningCoral: 0xd66b52,
  awningSage: 0x5c9678
} as const;

const terrainHeight = (x: number, z: number): number => {
  // Distant ocean & inlet
  if (Math.abs(x) > 15 || z < -28 || z > 24) return -0.55;
  // Tidal inlet channel between Tier 1 promenade and Harbor Plaza
  if (z > 0 && z < 8) return -0.55;
  // Tier 2 Lighthouse Overlook Terrace (z <= -20)
  if (z <= -20) return 3.0;
  // Gentle ramp from Harbor Plaza (-14) to Lighthouse Overlook (-20)
  if (z < -14 && z > -20) {
    const t = THREE.MathUtils.clamp((-14 - z) / 6, 0, 1);
    return t * 3.0;
  }
  return 0.0;
};

const blueprint = blueprintData as unknown as DioramaBlueprint;
const SKIP_BLUEPRINT_IDS = ['d07_vista_sailing_yacht'];

export interface D07DebugHandle {
  commandNextTarget: () => void;
  snapViewfinder: (cameraPos?: THREE.Vector3, cameraDir?: THREE.Vector3) => ForcedPerspectiveValidationResult | null;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
  boardBoat?: () => boolean;
  dismountBoat?: () => void;
  triggerGuidance?: (station: 1 | 2 | 3) => void;
}

export const d07SeasidePhotoTown: DioramaModule = {
  meta: {
    id: 'd07_seaside_photo_town',
    title: 'D07 · 取景框海边小镇（Seaside Photo Town）',
    subtitle: '《TOEM》式错位拍照解谜：按 [F] 指挥 AI 同伴前往海边取景位摆拍，再用 [Q] / 左键 / 拍照模式将同伴与地标在取景框内精准对齐，把照片实体化为跨海木桥并召唤可登船的夏日帆船。',
    theme: '海边小镇 · 错位取景拍照协同',
    mechanics: ['错位透视拍照', '照片实体化造桥', '反光伞灯塔校准', '同伴摆拍指令', '小船召唤与登船'],
    tags: ['co-op', 'photo-puzzle', 'toem', 'seaside-town', 'forced-perspective', 'expansion-assets'],
    inspirations: ['TOEM', 'Viewfinder', 'It Takes Two'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 20],
    spawnLookAt: [0, 1.8, 8],
    boundsRadius: 48
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);
    ctx.audio.startAmbience('waves');

    const atmosphere = ctx.applyAtmosphere?.('coastal', {
      shadowFrustumExtent: 48,
      practicalLights: [
        { position: [0, 3.2, 12], color: TOWN_COLORS.viewfinderGold, intensity: 1.8, distance: 18 },
        { position: [-6, 3.4, -6], color: TOWN_COLORS.beaconCyan, intensity: 2.0, distance: 20 },
        { position: [12, 3.2, -4], color: TOWN_COLORS.viewfinderGold, intensity: 1.9, distance: 18 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    ctx.applyBlueprint(blueprint, SKIP_BLUEPRINT_IDS, {
      autoCollide: true,
      excludeCollisionIds: ['d07_vista_sailing_yacht', 'd07_vista_lighthouse', 'd07_wooden_row_dock']
    });

    const occluderObjects: THREE.Object3D[] = [];
    const viewfinderHud = createViewfinderHudOverlay('d07_seaside_photo_town');

    // === Ocean & Multi-Tier Coastal Terraces ===
    const stoneMat = ctx.materials.matte(TOWN_COLORS.limestone, { surface: 'stone' });
    const seawallMat = ctx.materials.matte(TOWN_COLORS.seawallStone, { surface: 'stone' });
    const woodMat = ctx.materials.toon(TOWN_COLORS.bridgeWood, { surface: 'timber' });
    const pierTimberMat = ctx.materials.toon(TOWN_COLORS.pierTimber, { surface: 'timber' });
    const seaMat = ctx.materials.water(TOWN_COLORS.seaBlue, 0.88, { surface: 'water' });

    const seaPlane = new THREE.Mesh(new THREE.PlaneGeometry(150, 150), seaMat);
    seaPlane.rotation.x = -Math.PI / 2;
    seaPlane.position.set(0, -0.5, -10);
    seaPlane.receiveShadow = true;
    root.add(seaPlane);

    const addDeck = (id: string, cx: number, cz: number, w: number, topY: number, d: number, mat: THREE.Material) => {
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

    // Tier 1 Seaside Town Promenade (Y=0, z in [8, 24])
    addDeck('d07_walk_promenade', 0, 16, 28, 0, 16, stoneMat);
    // Harbor Plaza across tidal inlet (Y=0, z in [-14, 0])
    addDeck('d07_walk_harbor_plaza', 0, -7, 28, 0, 14, stoneMat);
    // East Row Dock extension (Y=0, x in [10, 16.5], z in [-6.5, -1.5])
    addDeck('d07_walk_east_dock', 13.25, -4, 6.5, 0, 5.0, woodMat);
    // Tier 2 Lighthouse Overlook (Y=3, z in [-28, -20])
    addDeck('d07_walk_overlook', 0, -24, 24, 3.0, 8, stoneMat);

    // === Coastal Shophouse Architecture (createBuildingFacade) ===
    // Positioned along the outer rims (x = ±14.2, inner face ±12.5) so all 25 blueprint props
    // retain >= 2.0m walkable clearance while creating an authentic coastal streetscape & real LOS occluders.
    const shophouseSpecs: Array<{
      id: string;
      x: number;
      z: number;
      rotY: number;
      width: number;
      height: number;
      depth: number;
      floors: number;
      wallColor: number;
      roofColor: number;
      awningColor: number;
      roofStyle: 'gable' | 'hip' | 'flat';
    }> = [
      // Tier 1 Promenade West Row (facing +X)
      { id: 'd07_shop_w1', x: -14.2, z: 11.2, rotY: Math.PI / 2, width: 4.8, height: 6.4, depth: 3.2, floors: 2, wallColor: TOWN_COLORS.wallCream, roofColor: TOWN_COLORS.terracotta, awningColor: TOWN_COLORS.awningBlue, roofStyle: 'hip' },
      { id: 'd07_shop_w2', x: -14.2, z: 16.6, rotY: Math.PI / 2, width: 5.0, height: 7.4, depth: 3.2, floors: 2, wallColor: TOWN_COLORS.wallBlush, roofColor: TOWN_COLORS.terracotta, awningColor: TOWN_COLORS.awningCoral, roofStyle: 'gable' },
      { id: 'd07_shop_w3', x: -14.2, z: 21.8, rotY: Math.PI / 2, width: 4.6, height: 5.8, depth: 3.2, floors: 2, wallColor: TOWN_COLORS.wallMint, roofColor: TOWN_COLORS.terracotta, awningColor: TOWN_COLORS.awningSage, roofStyle: 'hip' },
      // Tier 1 Promenade East Row (facing -X)
      { id: 'd07_shop_e1', x: 14.2, z: 11.2, rotY: -Math.PI / 2, width: 4.8, height: 6.2, depth: 3.2, floors: 2, wallColor: TOWN_COLORS.wallMint, roofColor: TOWN_COLORS.terracotta, awningColor: TOWN_COLORS.awningSage, roofStyle: 'gable' },
      { id: 'd07_shop_e2', x: 14.2, z: 16.6, rotY: -Math.PI / 2, width: 5.0, height: 7.2, depth: 3.2, floors: 2, wallColor: TOWN_COLORS.wallCream, roofColor: TOWN_COLORS.terracotta, awningColor: TOWN_COLORS.awningBlue, roofStyle: 'hip' },
      { id: 'd07_shop_e3', x: 14.2, z: 21.8, rotY: -Math.PI / 2, width: 4.6, height: 6.0, depth: 3.2, floors: 2, wallColor: TOWN_COLORS.wallBlush, roofColor: TOWN_COLORS.terracotta, awningColor: TOWN_COLORS.awningCoral, roofStyle: 'hip' },
      // Harbor Plaza West Seafront Row (facing +X)
      { id: 'd07_harbor_w1', x: -14.2, z: -3.8, rotY: Math.PI / 2, width: 5.2, height: 6.8, depth: 3.2, floors: 2, wallColor: TOWN_COLORS.wallCream, roofColor: TOWN_COLORS.terracotta, awningColor: TOWN_COLORS.awningBlue, roofStyle: 'hip' },
      { id: 'd07_harbor_w2', x: -14.2, z: -10.2, rotY: Math.PI / 2, width: 5.4, height: 7.8, depth: 3.2, floors: 2, wallColor: TOWN_COLORS.wallBlush, roofColor: TOWN_COLORS.terracotta, awningColor: TOWN_COLORS.awningCoral, roofStyle: 'gable' }
    ];

    const facadesGroup = new THREE.Group();
    for (const spec of shophouseSpecs) {
      const facade = ctx.assets.createBuildingFacade
        ? ctx.assets.createBuildingFacade({
            width: spec.width,
            height: spec.height,
            depth: spec.depth,
            floors: spec.floors,
            wallColor: spec.wallColor,
            roofColor: spec.roofColor,
            awningColor: spec.awningColor,
            hasAwning: true,
            hasSignboard: true,
            roofStyle: spec.roofStyle,
            recessedOpenings: true,
            steppedPlinth: true
          })
        : (() => {
            const g = new THREE.Group();
            const m = new THREE.Mesh(
              new THREE.BoxGeometry(spec.width, spec.height, spec.depth),
              ctx.materials.toon(spec.wallColor)
            );
            m.position.y = spec.height * 0.5;
            g.add(m);
            return g;
          })();
      facade.position.set(spec.x, 0, spec.z);
      facade.rotation.y = spec.rotY;
      facadesGroup.add(facade);
      occluderObjects.push(facade);

      // Register stone foundation skirt under the outer half of each shophouse
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(spec.depth + 0.6, 1.2, spec.width + 0.4), seawallMat);
      plinth.position.set(spec.x, -0.6, spec.z);
      plinth.receiveShadow = true;
      facadesGroup.add(plinth);

      ctx.collision?.addBlocker({
        id: `${spec.id}_blocker`,
        center: [spec.x, 0, spec.z],
        size: [spec.depth, spec.height, spec.width]
      });
    }
    root.add(facadesGroup);

    // === Stepped Stone Seawall along Tidal Inlet (z = 8 south edge & z = 0 north edge) ===
    const seawallGroup = new THREE.Group();
    const addSeawallSegment = (id: string, cx: number, cz: number, w: number, d: number, addParapet = true) => {
      const lower = new THREE.Mesh(new THREE.BoxGeometry(w, 0.85, d + 0.35), seawallMat);
      lower.position.set(cx, -0.45, cz);
      lower.receiveShadow = true;
      seawallGroup.add(lower);

      if (addParapet) {
        const parapet = new THREE.Mesh(new THREE.BoxGeometry(w, 0.65, d), stoneMat);
        parapet.position.set(cx, 0.32, cz);
        parapet.castShadow = true;
        parapet.receiveShadow = true;
        seawallGroup.add(parapet);

        const coping = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 0.12, d + 0.16), seawallMat);
        coping.position.set(cx, 0.68, cz);
        coping.receiveShadow = true;
        seawallGroup.add(coping);

        ctx.collision?.addBlocker({
          id,
          center: [cx, 0, cz],
          size: [w, 0.9, d]
        });
      }
    };
    // Leave 5.0m open center span (x in [-2.5, 2.5]) for the photo-bridge
    addSeawallSegment('d07_seawall_s_west', -8.0, 8.05, 10.6, 0.55);
    addSeawallSegment('d07_seawall_s_east', 8.0, 8.05, 10.6, 0.55);
    addSeawallSegment('d07_seawall_n_west', -8.0, -0.05, 10.6, 0.55);
    addSeawallSegment('d07_seawall_n_east', 8.0, -0.05, 10.6, 0.55);
    root.add(seawallGroup);

    // === Timber Harbor Pier Details (Pilings, Deck Planks, Mooring Bollard) ===
    const pierGroup = new THREE.Group();
    const pilingCoords: Array<[number, number]> = [
      [10.8, -6.1], [13.5, -6.1], [16.1, -6.1],
      [10.8, -1.9], [13.5, -1.9], [16.1, -1.9]
    ];
    for (const [px, pz] of pilingCoords) {
      const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 2.1, 8), pierTimberMat);
      piling.position.set(px, -0.15, pz);
      piling.castShadow = true;
      pierGroup.add(piling);
    }
    for (let i = 0; i < 8; i++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.08, 4.7), woodMat);
      plank.position.set(10.6 + i * 0.8, 0.05, -4);
      plank.receiveShadow = true;
      pierGroup.add(plank);
    }
    // Mooring bollard at pier tip (boarding anchor)
    const bollardGroup = new THREE.Group();
    bollardGroup.position.set(15.7, 0, -4);
    const bollardPost = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.65, 10), seawallMat);
    bollardPost.position.y = 0.32;
    bollardPost.castShadow = true;
    bollardGroup.add(bollardPost);
    const bollardCap = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 10), ctx.materials.toon(TOWN_COLORS.hullNavy));
    bollardCap.position.y = 0.66;
    bollardGroup.add(bollardCap);
    pierGroup.add(bollardGroup);
    root.add(pierGroup);

    // Coastal Steps from Harbor Plaza (z=-14, Y=0) to Lighthouse Overlook (z=-20, Y=3)
    for (let i = 0; i < 6; i++) {
      const stepH = (3.0 / 6) * (i + 1);
      const stepZ = -14 - (6 / 6) * (i + 0.5);
      const step = new THREE.Mesh(new THREE.BoxGeometry(6.0, stepH + 0.6, 1.08), stoneMat);
      step.position.set(0, (stepH - 0.6) / 2, stepZ);
      step.receiveShadow = true;
      step.castShadow = true;
      root.add(step);
    }
    ctx.collision?.addWalkable({
      id: 'd07_walk_overlook_stairs',
      kind: 'stairs',
      center: [0, 0, -17],
      size: [6.0, 3.0, 6.0],
      rampAxis: '-z'
    });

    // === Beat 1: Materializable Photo-Bridge over Tidal Inlet (z in [0, 8]) ===
    const photoBridgeGroup = new THREE.Group();
    const bridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.36, 8.4), woodMat);
    bridgeDeck.position.set(0, -0.18, 4);
    bridgeDeck.receiveShadow = true;
    bridgeDeck.castShadow = true;
    photoBridgeGroup.add(bridgeDeck);
    for (const sx of [-2.05, 2.05]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 8.2), woodMat);
      rail.position.set(sx, 0.45, 4);
      photoBridgeGroup.add(rail);
    }
    photoBridgeGroup.visible = false;
    root.add(photoBridgeGroup);

    // Ghost viewfinder outline over the inlet showing where the photo bridge will materialize
    const ghostBridgeMat = ctx.materials.glow(TOWN_COLORS.viewfinderGold, 0.85);
    const ghostBridgeFrame = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.06, 8, 24), ghostBridgeMat);
    ghostBridgeFrame.position.set(0, 1.6, 8.0);
    root.add(ghostBridgeFrame);

    ctx.collision?.addWalkable({
      id: 'd07_photo_bridge_walk',
      kind: 'box',
      center: [0, -0.36, 4],
      size: [4.4, 0.36, 8.4],
      enabled: false
    });
    ctx.collision?.addBlocker({
      id: 'd07_inlet_gate_blocker',
      center: [0, 0, 8.0],
      size: [4.8, 2.6, 0.5]
    });

    // === Beat 2: Harbor Beacon Crystal & Reflector Beam ===
    const beaconOrbMat = ctx.materials.glow(TOWN_COLORS.beaconCyan, 0.55);
    const beaconOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.65, 0), beaconOrbMat);
    beaconOrb.position.set(0, 4.6, -24);
    root.add(beaconOrb);

    const reflectorBeamMat = ctx.materials.glow(TOWN_COLORS.viewfinderGold, 1.25);
    const reflectorBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 19.5, 10), reflectorBeamMat);
    reflectorBeam.position.set(-3, 2.8, -15);
    reflectorBeam.rotation.x = Math.PI / 2 - 0.16;
    reflectorBeam.rotation.z = -0.3;
    reflectorBeam.visible = false;
    root.add(reflectorBeam);

    // === Beat 3: Multi-Part Boardable Coastal Sailboat (moves from [24, -0.3, -6] -> [17.8, -0.3, -4]) ===
    const boatGroup = new THREE.Group();
    boatGroup.position.set(24, -0.3, -6);

    const hullNavyMat = ctx.materials.toon(TOWN_COLORS.hullNavy, { surface: 'timber' });
    const hullDeckMat = ctx.materials.toon(TOWN_COLORS.hullDeck, { surface: 'timber' });
    const sailCreamMat = ctx.materials.toon(TOWN_COLORS.sailCream);
    const trimWhiteMat = ctx.materials.toon(0xfaf5eb);

    // Lower keel & main hull
    const lowerHull = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.55, 4.8), hullNavyMat);
    lowerHull.position.set(0, 0.25, 0);
    lowerHull.castShadow = true;
    lowerHull.receiveShadow = true;
    boatGroup.add(lowerHull);

    // Tapered bow prow
    const bowProw = new THREE.Mesh(new THREE.ConeGeometry(1.45, 1.8, 4), hullNavyMat);
    bowProw.rotation.x = Math.PI / 2;
    bowProw.rotation.y = Math.PI / 4;
    bowProw.scale.set(1.0, 1.0, 0.48);
    bowProw.position.set(0, 0.35, 3.1);
    bowProw.castShadow = true;
    boatGroup.add(bowProw);

    // Timber cockpit deck & gunwale rails
    const boatDeck = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.16, 4.9), hullDeckMat);
    boatDeck.position.set(0, 0.58, 0);
    boatDeck.receiveShadow = true;
    boatGroup.add(boatDeck);

    for (const sx of [-1.18, 1.18]) {
      const gunwale = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 5.0), trimWhiteMat);
      gunwale.position.set(sx, 0.74, 0);
      boatGroup.add(gunwale);
    }
    const transom = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.34, 0.16), hullNavyMat);
    transom.position.set(0, 0.72, -2.42);
    boatGroup.add(transom);

    // Wooden thwart benches
    for (const bz of [-1.35, 0.95]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 0.52), woodMat);
      bench.position.set(0, 0.72, bz);
      boatGroup.add(bench);
    }

    // Stepped mast, spreader, boom, and rigging
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.095, 5.0, 8), pierTimberMat);
    mast.position.set(0, 3.05, 0.35);
    mast.castShadow = true;
    boatGroup.add(mast);

    const spreader = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 0.06), pierTimberMat);
    spreader.position.set(0, 3.9, 0.35);
    boatGroup.add(spreader);

    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 2.8, 8), pierTimberMat);
    boom.rotation.x = Math.PI / 2;
    boom.position.set(0, 1.55, -1.0);
    boatGroup.add(boom);

    // Main triangular sail (extruded/flat prism via thin scaled cone) & jib sail
    const mainSail = new THREE.Mesh(new THREE.ConeGeometry(1.45, 3.75, 3), sailCreamMat);
    mainSail.scale.set(0.18, 1.0, 1.05);
    mainSail.position.set(0.08, 3.45, -0.65);
    mainSail.rotation.y = Math.PI / 2;
    mainSail.castShadow = true;
    boatGroup.add(mainSail);

    const jibSail = new THREE.Mesh(new THREE.ConeGeometry(0.95, 2.9, 3), sailCreamMat);
    jibSail.scale.set(0.14, 1.0, 0.9);
    jibSail.position.set(-0.05, 3.0, 1.55);
    jibSail.rotation.y = -Math.PI / 2;
    boatGroup.add(jibSail);

    // Warm masthead lantern
    const mastLantern = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 10, 10),
      ctx.materials.glow(TOWN_COLORS.viewfinderGold, 1.3)
    );
    mastLantern.position.set(0, 5.55, 0.35);
    boatGroup.add(mastLantern);
    root.add(boatGroup);

    // === Shutter Flash Ring VFX ===
    const shutterFlashMat = ctx.materials.glow(TOWN_COLORS.viewfinderGold, 1.5);
    const shutterFlashRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.72, 24), shutterFlashMat);
    shutterFlashRing.visible = false;
    root.add(shutterFlashRing);

    // === Companion & Command Targets ===
    const companion = ctx.createCompanion([2.2, 0, 17.5]);
    const router = new CompanionWaypointRouter(companion);

    let simTime = 0;
    let shutterTimer = 0;
    let photoSnapCount = 0;
    let companionPoseStage = 0; // 1 = pose1, 2 = pose2, 3 = pose3
    let beat1BridgeBuilt = false;
    let beat2BeaconLit = false;
    let beat3BoatSummoned = false;
    let boatProgress = 0;
    let isRidingBoat = false;
    let lastValidation: ForcedPerspectiveValidationResult | null = null;

    const padPose1 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(TOWN_COLORS.viewfinderGold, 0.9)
    );
    padPose1.position.set(-2, 0.04, 10);
    root.add(padPose1);

    const padPose2 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(TOWN_COLORS.beaconCyan, 0.9)
    );
    padPose2.position.set(-6, 0.04, -6);
    root.add(padPose2);

    const padPose3 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(TOWN_COLORS.terracotta, 0.9)
    );
    padPose3.position.set(12, 0.04, -4);
    root.add(padPose3);

    const getActiveOpticalTargets = (): {
      beat: 1 | 2 | 3 | 0;
      companionReady: boolean;
      landmarkPos: THREE.Vector3;
      landmarkName: string;
    } => {
      if (!beat1BridgeBuilt) {
        return {
          beat: 1,
          companionReady: companionPoseStage >= 1,
          landmarkPos: new THREE.Vector3(0, 1.6, 8.0),
          landmarkName: '海口拱框'
        };
      }
      if (!beat2BeaconLit) {
        return {
          beat: 2,
          companionReady: companionPoseStage >= 2,
          landmarkPos: new THREE.Vector3(0, 4.6, -24),
          landmarkName: '山顶灯塔'
        };
      }
      if (!beat3BoatSummoned) {
        return {
          beat: 3,
          companionReady: companionPoseStage >= 3,
          landmarkPos: boatGroup.position.clone().add(new THREE.Vector3(0, 2.1, 0)),
          landmarkName: '远处帆船'
        };
      }
      return {
        beat: 0,
        companionReady: true,
        landmarkPos: boatGroup.position.clone().add(new THREE.Vector3(0, 2.1, 0)),
        landmarkName: '夏日帆船'
      };
    };

    const evaluateCurrentFraming = (
      camPos: THREE.Vector3,
      camDir: THREE.Vector3
    ): ForcedPerspectiveValidationResult | null => {
      const active = getActiveOpticalTargets();
      if (active.beat === 0) return null;
      const compPos = new THREE.Vector3();
      companion.root.getWorldPosition(compPos);
      compPos.y += 1.0;

      return validateForcedPerspectiveShot({
        camPos,
        camDir,
        companionPos: compPos,
        landmarkPos: active.landmarkPos,
        companionReady: active.companionReady,
        occluders: occluderObjects,
        ctx,
        ignoreRoots: [companion.root, boatGroup],
        reticleHalfX: 0.62,
        reticleHalfY: 0.62,
        maxAlignmentNdc: 0.62
      });
    };

    const boardSailboat = (): boolean => {
      if (!beat3BoatSummoned || boatProgress < 0.85) {
        ctx.hud.showToast('帆船尚未靠岸，请先完成码头错位拍照召唤帆船！');
        return false;
      }
      if (isRidingBoat) {
        dismountSailboat();
        return true;
      }
      isRidingBoat = true;
      ctx.audio.playInteract();
      ctx.attachToVehicle?.({
        id: 'd07_sailboat',
        object: boatGroup,
        localOffset: [0, 0.72, 0.25],
        eyeHeight: 1.55,
        allowLook: true,
        onDismount: () => {
          isRidingBoat = false;
          ctx.hud.showToast('已稳妥登岸回到东侧木码头。');
          refreshHud();
        }
      });
      companion.say('海风真舒服！按 [Space] 或点击“离船上岸”就能回到木码头哦！');
      ctx.hud.showToast('已登上夏日帆船！可自由环顾海湾，按 [Space] 离船上岸。');
      refreshHud();
      return true;
    };

    const dismountSailboat = () => {
      if (!isRidingBoat) return;
      isRidingBoat = false;
      ctx.detachFromVehicle?.();
      refreshHud();
    };

    const refreshHud = () => {
      ctx.hud.setObjectives([
        { id: 'd07_b1', label: '1. [F] 让同伴到海口取景位摆拍，对齐取景框按 [Q] 实体化跨海木桥', done: beat1BridgeBuilt },
        { id: 'd07_b2', label: '2. [F] 指挥同伴扶正反光伞，框住同伴与灯塔按 [Q] 点亮光束', done: beat2BeaconLit },
        { id: 'd07_b3', label: '3. [F] 指挥同伴到木码头举灯，框住同伴与帆船召唤靠岸并登船', done: beat3BoatSummoned }
      ]);
      const stageLabel = isRidingBoat
        ? '帆船巡航中 · 按 [Space] 离船'
        : beat3BoatSummoned
          ? '帆船已靠岸 · 可在系缆柱 [E] 登船'
          : beat2BeaconLit
            ? '阶段 3/3 · 码头对齐帆船'
            : beat1BridgeBuilt
              ? '阶段 2/3 · 反光伞对齐灯塔'
              : '阶段 1/3 · 海口错位造桥';
      ctx.hud.setStatusBadge(`${stageLabel} | 快门 ${photoSnapCount}`);

      const actions: CustomActionButton[] = [
        {
          id: 'd07_act_cmd',
          label: '指挥同伴摆拍',
          hotkey: 'F',
          onClick: () => issueNextCommand()
        },
        {
          id: 'd07_act_snap',
          label: '取景器实体化拍照',
          hotkey: 'Q',
          active: shutterTimer > 0,
          onClick: () => snapViewfinder()
        }
      ];
      if (beat3BoatSummoned && boatProgress >= 0.85) {
        actions.push({
          id: 'd07_act_boat',
          label: isRidingBoat ? '离船上岸' : '登上夏日帆船',
          active: isRidingBoat,
          onClick: () => (isRidingBoat ? dismountSailboat() : boardSailboat())
        });
      }
      ctx.hud.setCustomActions(actions);
    };

    const completeBeat1 = () => {
      if (beat1BridgeBuilt) return;
      beat1BridgeBuilt = true;
      photoBridgeGroup.visible = true;
      ghostBridgeFrame.visible = false;
      ctx.collision?.setWalkableEnabled('d07_photo_bridge_walk', true);
      ctx.collision?.setBlockerEnabled('d07_inlet_gate_blocker', false);
      ctx.audio.playAwakenChord();
      viewfinderHud.flashThumbnail('跨海木桥 · 实体化', '#ffe07d');
      companion.say('哇！照片里的木桥真的落到海面上了，我们过海去广场吧！');
      ctx.hud.showToast('错位取景成功！跨海木桥已实体化铺设。');
      refreshHud();
    };

    const completeBeat2 = () => {
      if (beat2BeaconLit || !beat1BridgeBuilt) return;
      beat2BeaconLit = true;
      reflectorBeam.visible = true;
      beaconOrbMat.emissiveIntensity = 1.9;
      ctx.audio.playAwakenChord();
      viewfinderHud.flashThumbnail('灯塔折射 · 光束锁定', '#7be9ff');
      companion.say('反光伞把海风和阳光都折进灯塔了！接下来去东侧木码头吧！');
      ctx.hud.showToast('灯塔光束已对齐，东侧木码头已亮起靠岸信号！');
      refreshHud();
    };

    const completeBeat3 = () => {
      if (beat3BoatSummoned || !beat2BeaconLit) return;
      beat3BoatSummoned = true;
      companion.setState('celebrate');
      ctx.audio.playAwakenChord();
      viewfinderHud.flashThumbnail('白帆入港 · 靠岸成功', '#d97d5b');
      companion.say('太棒了！那艘白帆船顺着我们的照片驶进海湾了，靠岸后去系缆柱登船吧！');
      ctx.hud.showToast('错位拍照成功！夏日帆船正驶向木码头，靠岸后可按 [E] 登船！');
      refreshHud();
    };

    const commandPose1 = () => {
      router.setRoute(
        [{ id: 'pose1', position: new THREE.Vector3(-2, 0, 10), companionState: 'hold', speech: '好，我站到海口取景框旁边摆好姿势！' }],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionPoseStage = Math.max(companionPoseStage, 1);
            companion.say('我站稳了！把我、海口拱框一起收入取景框对齐再按快门吧！');
          }
        }
      );
    };

    const commandPose2 = () => {
      router.setRoute(
        [
          { id: 'pose2_mid', position: new THREE.Vector3(0, 0, 4), speech: '我去海港广场调整反光伞的角度！' },
          { id: 'pose2_end', position: new THREE.Vector3(-6, 0, -6), companionState: 'hold_mirror' }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionPoseStage = Math.max(companionPoseStage, 2);
            companion.say('反光伞对准灯塔啦，把我和山顶灯塔对齐收入取景框按下快门！');
          }
        }
      );
    };

    const commandPose3 = () => {
      router.setRoute(
        [
          { id: 'pose3_mid', position: new THREE.Vector3(4, 0, -4), speech: '我跑到东侧木码头挥手给帆船当参照点！' },
          { id: 'pose3_end', position: new THREE.Vector3(12, 0, -4), companionState: 'hold' }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionPoseStage = Math.max(companionPoseStage, 3);
            companion.say('我到木码头啦！把我和远处帆船对齐拍下来吧！');
          }
        }
      );
    };

    const issueNextCommand = (info?: CompanionCommandInfo) => {
      if (info?.targetId === 'd07_cmd_pose1') {
        commandPose1();
        return;
      }
      if (info?.targetId === 'd07_cmd_pose2' && beat1BridgeBuilt) {
        commandPose2();
        return;
      }
      if (info?.targetId === 'd07_cmd_pose3' && beat2BeaconLit) {
        commandPose3();
        return;
      }
      if (!beat1BridgeBuilt) {
        commandPose1();
      } else if (!beat2BeaconLit) {
        commandPose2();
      } else if (!beat3BoatSummoned) {
        commandPose3();
      } else {
        companion.say('三张实体化照片都收录进夏日相册啦！快去码头登船看看海吧！');
      }
      refreshHud();
    };

    const snapViewfinder = (
      overridePos?: THREE.Vector3,
      overrideDir?: THREE.Vector3
    ): ForcedPerspectiveValidationResult | null => {
      photoSnapCount++;
      shutterTimer = 0.4;
      ctx.audio.playShutter();

      const camPos = overridePos ? overridePos.clone() : ctx.camera.position.clone();
      const camDir = overrideDir
        ? overrideDir.clone().normalize()
        : new THREE.Vector3(0, 0, -1).applyQuaternion(ctx.camera.quaternion).normalize();

      shutterFlashRing.position.copy(camPos).addScaledVector(camDir, 2.2);
      shutterFlashRing.lookAt(camPos);
      shutterFlashRing.visible = true;

      const active = getActiveOpticalTargets();
      if (active.beat === 0) {
        viewfinderHud.flashThumbnail('海湾纪念照', '#3b8fb8');
        ctx.hud.showToast('咔嚓！拍下了一张夏日海湾纪念照！');
        refreshHud();
        return null;
      }

      const result = evaluateCurrentFraming(camPos, camDir);
      lastValidation = result;

      if (result?.ok) {
        if (active.beat === 1) completeBeat1();
        else if (active.beat === 2) completeBeat2();
        else if (active.beat === 3) completeBeat3();
      } else if (result) {
        switch (result.reason) {
          case 'companion_not_ready':
            ctx.hud.showToast(
              active.beat === 1
                ? '先按 [F] 指挥同伴站到海口取景位摆拍！'
                : active.beat === 2
                  ? '先按 [F] 指挥同伴前往海港广场扶稳反光伞！'
                  : '先按 [F] 指挥同伴前往东侧木码头挥手参照！'
            );
            break;
          case 'occluded':
            ctx.hud.showToast('视线被海边建筑遮挡！请移步到开阔海滨大道再取景。');
            break;
          case 'companion_out_of_frame':
            ctx.hud.showToast(`同伴不在取景框内！请移动镜头将同伴与${active.landmarkName}同时框入。`);
            break;
          case 'landmark_out_of_frame':
            ctx.hud.showToast(`${active.landmarkName}不在取景框内！请调整角度将其与同伴同框。`);
            break;
          case 'misaligned':
            ctx.hud.showToast(`同伴与${active.landmarkName}错位距离过大，请微调站位让两者在取景框内重叠对齐！`);
            break;
          default:
            ctx.hud.showToast(`镜头偏离方向，请面向同伴与${active.landmarkName}取景！`);
            break;
        }
      }
      refreshHud();
      return result;
    };

    ctx.registerCommandTarget?.({
      id: 'd07_cmd_pose1',
      label: '海口取景位',
      actionVerb: '前往摆拍',
      object: padPose1,
      position: new THREE.Vector3(-2, 0, 10),
      arrivalPoint: new THREE.Vector3(-2, 0, 10),
      companionState: 'hold',
      onCommand: () => commandPose1()
    });
    ctx.registerCommandTarget?.({
      id: 'd07_cmd_pose2',
      label: '海港反光伞',
      actionVerb: '调整反光伞',
      object: padPose2,
      position: new THREE.Vector3(-6, 0, -6),
      arrivalPoint: new THREE.Vector3(-6, 0, -6),
      companionState: 'hold_mirror',
      onCommand: () => commandPose2()
    });
    ctx.registerCommandTarget?.({
      id: 'd07_cmd_pose3',
      label: '东侧木码头',
      actionVerb: '码头举灯参照',
      object: padPose3,
      position: new THREE.Vector3(12, 0, -4),
      arrivalPoint: new THREE.Vector3(12, 0, -4),
      companionState: 'hold',
      onCommand: () => commandPose3()
    });

    const unsubTool = ctx.onActiveToolUse?.((info: ActiveToolUseInfo) => {
      snapViewfinder(info.origin, info.direction);
    });
    const unsubPhoto = ctx.onPhotoTaken(({ cameraPos, cameraDir }) => {
      snapViewfinder(cameraPos, cameraDir);
    });
    const unsubCompanion = ctx.onCompanionCommand?.((info) => {
      issueNextCommand(info);
    });

    // Camera-guidance stations (never bypass photography beats)
    const triggerGuidanceStation = (station: 1 | 2 | 3) => {
      ctx.audio.playInteract();
      if (station === 1) {
        ctx.hud.showToast('取景指引 1/3：按 [F] 让同伴站到海口圆台，退到海滨大道将同伴与金色拱框对齐后按 [Q] 拍照造桥！');
        companion.say('站在我后方的大道上，把我跟金色海口拱框框在一起拍下吧！');
      } else if (station === 2) {
        ctx.hud.showToast('取景指引 2/3：过桥后按 [F] 让同伴扶正反光伞，站在广场南侧将反光伞与山顶灯塔对齐按 [Q]！');
        companion.say('从广场靠南的位置往北拍，就能把反光伞和山顶灯塔重叠进取景框！');
      } else {
        ctx.hud.showToast('取景指引 3/3：按 [F] 让同伴到木码头举灯，向东望去将同伴与远方帆船对齐按 [Q] 召唤靠岸！');
        companion.say('站在广场东口向海面拍，把我和帆船收进同一个取景框里！');
      }
    };

    ctx.registerInteractable({
      id: 'd07_interact_vantage1',
      label: '海口取景指引牌（查看构图提示）',
      object: padPose1,
      radius: 4.5,
      onInteract: () => triggerGuidanceStation(1)
    });
    ctx.registerInteractable({
      id: 'd07_interact_vantage2',
      label: '反光伞取景指引牌（查看构图提示）',
      object: padPose2,
      radius: 4.5,
      onInteract: () => triggerGuidanceStation(2)
    });
    ctx.registerInteractable({
      id: 'd07_interact_vantage3',
      label: '木码头取景指引牌（查看构图提示）',
      object: padPose3,
      radius: 4.5,
      onInteract: () => triggerGuidanceStation(3)
    });
    ctx.registerInteractable({
      id: 'd07_interact_board_boat',
      label: '系缆柱：登上靠岸的夏日帆船',
      object: bollardGroup,
      radius: 4.5,
      enabled: false,
      onInteract: () => boardSailboat()
    });

    ctx.hud.setHint('[F] 指挥同伴摆拍 · 左键 / [Q] / 拍照模式对齐取景框实体化 · [E] 取景指引 / 靠岸登船');
    refreshHud();

    const stepCore = (dt: number, cameraMode: 'first-person' | 'orbit' | 'photo' = 'first-person') => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      simTime += safeDt;

      if (shutterTimer > 0) {
        shutterTimer = Math.max(0, shutterTimer - safeDt);
        shutterFlashRing.visible = shutterTimer > 0;
        const s = 1 + (0.4 - shutterTimer) * 1.8;
        shutterFlashRing.scale.set(s, s, 1);
      }

      ghostBridgeFrame.rotation.z = Math.sin(simTime * 1.4) * 0.12;
      beaconOrb.rotation.y += safeDt * (beat2BeaconLit ? 2.2 : 0.6);

      const wasDockReady = beat3BoatSummoned && boatProgress >= 0.85;
      if (beat3BoatSummoned && boatProgress < 1) {
        boatProgress = Math.min(1, boatProgress + safeDt * 0.45);
      }
      boatGroup.position.x = THREE.MathUtils.lerp(24, 17.8, boatProgress);
      boatGroup.position.z = THREE.MathUtils.lerp(-6, -4, boatProgress);
      boatGroup.position.y = -0.3 + Math.sin(simTime * 2.2) * 0.08;
      boatGroup.rotation.z = Math.sin(simTime * 1.6) * 0.035;
      boatGroup.rotation.x = Math.cos(simTime * 1.3) * 0.02;

      const isDockReady = beat3BoatSummoned && boatProgress >= 0.85;
      if (!wasDockReady && isDockReady) {
        ctx.setInteractableEnabled('d07_interact_board_boat', true);
        refreshHud();
      }

      // Live viewfinder HUD framing feedback
      const showViewfinder = cameraMode !== 'orbit';
      const liveDir = new THREE.Vector3(0, 0, -1).applyQuaternion(ctx.camera.quaternion).normalize();
      const liveEval = evaluateCurrentFraming(ctx.camera.position, liveDir);
      const active = getActiveOpticalTargets();
      if (active.beat === 0) {
        viewfinderHud.update({
          visible: showViewfinder,
          locked: true,
          statusText: isRidingBoat ? '帆船海湾巡航中' : '相册圆满 · 自由留念',
          focalCue: isRidingBoat ? '[Space] 离船' : '[E] 系缆柱登船',
          lockScore: 1
        });
      } else if (liveEval) {
        const statusMap: Record<ForcedPerspectiveValidationResult['reason'], string> = {
          ok: `对焦锁定 · 按 [Q] 实体化`,
          companion_not_ready: '等待同伴就位 [F]',
          occluded: '视线受建筑遮挡',
          companion_out_of_frame: '同伴偏出取景框',
          landmark_out_of_frame: `${active.landmarkName}偏出取景框`,
          misaligned: '调整站位对齐错位轮廓',
          off_angle: `请面向同伴与${active.landmarkName}`
        };
        viewfinderHud.update({
          visible: showViewfinder,
          locked: liveEval.ok,
          statusText: statusMap[liveEval.reason],
          focalCue: liveEval.ok ? `对齐 ${(liveEval.lockScore * 100).toFixed(0)}%` : `阶段 ${active.beat}/3`,
          lockScore: liveEval.lockScore
        });
      }

      router.update();
    };

    const debugHandle: D07DebugHandle = {
      commandNextTarget() {
        issueNextCommand();
      },
      snapViewfinder(pos, dir) {
        return snapViewfinder(pos, dir);
      },
      stepSimulation(dt, playerPos = new THREE.Vector3(0, 1.65, 14), playerForward = new THREE.Vector3(0, 0, -1)) {
        stepCore(dt);
        companion.update(dt, {
          elapsed: simTime,
          cameraMode: 'first-person',
          playerPosition: playerPos,
          playerForward,
          playerSpeed: 0,
          idleSeconds: 0
        });
      },
      boardBoat() {
        return boardSailboat();
      },
      dismountBoat() {
        dismountSailboat();
      },
      triggerGuidance(station) {
        triggerGuidanceStation(station);
      }
    };

    return {
      update(dt: number, state) {
        stepCore(dt, state?.cameraMode ?? 'first-person');
      },
      getStateSnapshot() {
        return {
          companionPoseStage,
          beat1BridgeBuilt,
          beat2BeaconLit,
          beat3BoatSummoned,
          isRidingBoat,
          photoSnapCount,
          boatProgress: Number(boatProgress.toFixed(2)),
          lastShotReason: lastValidation?.reason ?? null,
          companionState: companion.getState(),
          _debug: debugHandle
        };
      },
      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];
        const advance = (frames: number, playerPos: THREE.Vector3) => {
          for (let i = 0; i < frames; i++) {
            debugHandle.stepSimulation(1 / 30, playerPos);
          }
        };

        // Beat 1 setup: Command companion to pose1
        debugHandle.commandNextTarget();
        advance(120, new THREE.Vector3(-1.2, 1.65, 14));

        // Negative 1: [E] guidance station must NOT bypass Beat 1
        debugHandle.triggerGuidance?.(1);
        const guidanceNoBypass = !beat1BridgeBuilt;
        steps.push(`neg_guidance_no_bypass=${guidanceNoBypass}`);

        // Negative 2: Facing away must be rejected
        const awayRes = debugHandle.snapViewfinder(new THREE.Vector3(-1.2, 1.65, 14), new THREE.Vector3(0, 0, 1));
        const rejectedAway = awayRes !== null && !awayRes.ok && !beat1BridgeBuilt;
        steps.push(`neg_away=${rejectedAway}(${awayRes?.reason})`);

        // Negative 3: Occluded behind west coastal shophouse facade (x = -14.2) must be rejected
        const occOrigin = new THREE.Vector3(-17.5, 1.65, 12.0);
        const occDir = new THREE.Vector3(-1.0, 1.3, 9.0).sub(occOrigin).normalize();
        const occRes = debugHandle.snapViewfinder(occOrigin, occDir);
        const rejectedOccluded = occRes !== null && occRes.reason === 'occluded' && !beat1BridgeBuilt;
        steps.push(`neg_occluded=${rejectedOccluded}(${occRes?.reason})`);

        // Negative 4: Misaligned / companion out of frame (looking far right) must be rejected
        const misRes = debugHandle.snapViewfinder(
          new THREE.Vector3(3.0, 1.65, 14),
          new THREE.Vector3(0.45, 0, -0.89).normalize()
        );
        const rejectedMisaligned = misRes !== null && !misRes.ok && !beat1BridgeBuilt;
        steps.push(`neg_misaligned=${rejectedMisaligned}(${misRes?.reason})`);

        // Positive Beat 1: Aligned forced-perspective shot from promenade
        const b1Origin = new THREE.Vector3(-1.4, 1.65, 14.5);
        const b1Dir = new THREE.Vector3(-0.8, 1.35, 8.5).sub(b1Origin).normalize();
        debugHandle.snapViewfinder(b1Origin, b1Dir);
        advance(5, b1Origin);
        steps.push(`beat1_bridge=${beat1BridgeBuilt}`);

        // Positive Beat 2: Command companion across bridge to reflector umbrella, frame companion + lighthouse beacon
        debugHandle.commandNextTarget();
        advance(260, new THREE.Vector3(-7.5, 1.65, -0.8));
        const b2Origin = new THREE.Vector3(-7.5, 1.65, -0.8);
        const b2Dir = new THREE.Vector3(-3.5, 2.5, -13.5).sub(b2Origin).normalize();
        debugHandle.snapViewfinder(b2Origin, b2Dir);
        advance(5, b2Origin);
        steps.push(`beat2_beacon=${beat2BeaconLit}`);

        // Positive Beat 3: Command companion to east timber pier, frame companion + distant sailboat
        debugHandle.commandNextTarget();
        advance(260, new THREE.Vector3(6.5, 1.65, -3.2));
        const b3Origin = new THREE.Vector3(6.5, 1.65, -3.2);
        const b3Dir = new THREE.Vector3(16.0, 1.5, -4.7).sub(b3Origin).normalize();
        debugHandle.snapViewfinder(b3Origin, b3Dir);
        advance(90, b3Origin);
        steps.push(`beat3_boat=${beat3BoatSummoned}(progress=${boatProgress.toFixed(2)})`);

        // Positive Boarding: Board docked sailboat and dismount cleanly
        const boarded = debugHandle.boardBoat?.() ?? false;
        const ridingActive = isRidingBoat;
        debugHandle.dismountBoat?.();
        const dismountedClean = !isRidingBoat;
        steps.push(`boat_board=${boarded && ridingActive && dismountedClean}`);

        const passed =
          guidanceNoBypass &&
          rejectedAway &&
          rejectedOccluded &&
          rejectedMisaligned &&
          beat1BridgeBuilt &&
          beat2BeaconLit &&
          beat3BoatSummoned &&
          boatProgress >= 0.9 &&
          photoSnapCount > 0 &&
          boarded &&
          ridingActive &&
          dismountedClean;

        return {
          passed,
          steps,
          details: {
            guidanceNoBypass,
            rejectedAway,
            rejectedOccluded,
            rejectedMisaligned,
            companionPoseStage,
            beat1BridgeBuilt,
            beat2BeaconLit,
            beat3BoatSummoned,
            boatProgress,
            photoSnapCount,
            boarded
          }
        };
      },
      dispose() {
        unsubTool?.();
        unsubPhoto?.();
        unsubCompanion?.();
        if (isRidingBoat) {
          ctx.detachFromVehicle?.();
          isRidingBoat = false;
        }
        ctx.audio.stopAmbience();
        viewfinderHud.dispose();
        ctx.unregisterCommandTarget?.('d07_cmd_pose1');
        ctx.unregisterCommandTarget?.('d07_cmd_pose2');
        ctx.unregisterCommandTarget?.('d07_cmd_pose3');
        ctx.unregisterInteractable('d07_interact_vantage1');
        ctx.unregisterInteractable('d07_interact_vantage2');
        ctx.unregisterInteractable('d07_interact_vantage3');
        ctx.unregisterInteractable('d07_interact_board_boat');
        router.cancel();
        ctx.hud.setCustomActions([]);
        atmosphere?.dispose();
        disposeObjectTree(root);
        ctx.scene.remove(root);
      }
    };
  }
};

export default d07SeasidePhotoTown;
