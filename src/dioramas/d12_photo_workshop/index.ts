import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import { CompanionWaypointRouter } from '../../engine/coop-mechanics';
import { disposeObjectTree } from '../../engine/palette';
import {
  computePlacementRay,
  createViewfinderHudOverlay,
  validateSubjectCapture,
  type PlacementRayResult,
  type PlacementZoneBounds,
  type SubjectCaptureResult
} from '../../engine/photo-optics';
import type {
  ActiveToolUseInfo,
  CustomActionButton,
  DioramaContext,
  DioramaInstance,
  DioramaModule,
  SelfTestResult
} from '../../engine/types';
import blueprintData from './blueprint.json';

const STUDIO_COLORS = {
  warmFloor: 0xdccab0,
  darkroomFloor: 0x3a2a2d,
  plasterWall: 0xf4ece0,
  darkroomWall: 0x3d2429,
  beamTimber: 0x8f623d,
  chasmShadow: 0x2c394d,
  polaroidFrame: 0xffffff,
  photoBridgeTint: 0x8be4ff,
  photoStairTint: 0xffd180,
  photoSkywalkTint: 0xd7a8ff,
  brassAccent: 0xd9a84e,
  safelightRed: 0xe8443a,
  skylightGlass: 0xd9f0ff,
  ghostInvalid: 0xe86b5e
} as const;

const terrainHeight = (x: number, z: number): number => {
  // Light-well chasm between South Main Atelier (z >= 6) and North Loft (z <= -2)
  if (z > -2 && z < 6) return -1.2;
  // West Mezzanine Gallery (Y=3, x <= -4, z <= -2)
  if (x <= -4 && z <= -2 && z >= -14) return 3.0;
  // East Exhibition Mezzanine (Y=3, x >= 4, z <= -2)
  if (x >= 4 && z <= -2 && z >= -14) return 3.0;
  return 0.0;
};

const blueprint = blueprintData as unknown as DioramaBlueprint;
type PhotoCardKind = null | 'bridge' | 'stairs' | 'skywalk';

export interface D12DebugHandle {
  commandCompanion: () => void;
  useInstantCamera: (cameraPos?: THREE.Vector3, cameraDir?: THREE.Vector3) => void;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
  triggerGuidance?: (station: 1 | 2 | 3) => void;
}

const PLACEMENT_ZONES: Record<Exclude<PhotoCardKind, null>, PlacementZoneBounds> = {
  bridge: {
    minX: -3.2,
    maxX: 3.2,
    minZ: -0.5,
    maxZ: 4.5,
    planeY: 0.0,
    minDist: 2.2,
    maxDist: 16.0,
    preferredYaw: Math.PI,
    maxYawDeltaRad: 0.42
  },
  stairs: {
    minX: -4.2,
    maxX: 0.2,
    minZ: -10.5,
    maxZ: -3.5,
    planeY: 0.0,
    minDist: 1.8,
    maxDist: 14.0,
    preferredYaw: -Math.PI / 2,
    maxYawDeltaRad: 0.35
  },
  skywalk: {
    minX: -3.5,
    maxX: 3.5,
    minZ: -11.5,
    maxZ: -4.5,
    planeY: 3.0,
    minDist: 2.2,
    maxDist: 16.0,
    preferredYaw: Math.PI / 2,
    maxYawDeltaRad: 0.4
  }
};

export const d12PhotoWorkshop: DioramaModule = {
  meta: {
    id: 'd12_photo_workshop',
    title: 'D12 · 实体化相机工坊（Viewfinder Photo Workshop）',
    subtitle: '《Viewfinder》式「定向拍摄→沿视线投影实体化」：在双层天窗摄影工坊与红光暗房中，按 [F] 指挥 AI 同伴布光，对准发光题材按 [Q] 捕获拍立得，再瞄准天井或阁楼缺口将照片沿视线投影为带朝向碰撞体的 3D 木桥、楼梯与空中廊桥！',
    theme: '阳光摄影工坊 · 照片实体化空间解谜',
    mechanics: ['定向取景拍摄', '射线投影虚影预览', '照片 3D 实体化造桥', '照片实体化搭梯', '阁楼投影天桥', '暗房与同伴布光'],
    tags: ['co-op', 'viewfinder', 'photo-to-3d', 'studio', 'interior', 'expansion-assets'],
    inspirations: ['Viewfinder', 'Superliminal', 'It Takes Two'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 16],
    spawnLookAt: [0, 1.8, 6],
    boundsRadius: 42
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);
    ctx.audio.startAmbience('bells');

    const atmosphere = ctx.applyAtmosphere?.('daytime', {
      shadowFrustumExtent: 42,
      practicalLights: [
        { position: [-4, 3.6, 10], color: STUDIO_COLORS.photoStairTint, intensity: 2.0, distance: 18 },
        { position: [2, 3.2, -8], color: STUDIO_COLORS.photoBridgeTint, intensity: 1.9, distance: 18 },
        { position: [-6, 6.2, -8], color: STUDIO_COLORS.photoSkywalkTint, intensity: 2.2, distance: 20 },
        { position: [-11.0, 2.8, 22.6], color: STUDIO_COLORS.safelightRed, intensity: 2.2, distance: 10 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    ctx.applyBlueprint(blueprint, [], {
      autoCollide: true,
      excludeCollisionIds: ['d12_spiral_loft_stairs']
    });

    const occluderObjects: THREE.Object3D[] = [];
    const viewfinderHud = createViewfinderHudOverlay('d12_photo_workshop');

    // === Double-Height Sunlit Studio & Darkroom Architecture ===
    const floorMat = ctx.materials.matte(STUDIO_COLORS.warmFloor, { surface: 'timber' });
    const darkroomFloorMat = ctx.materials.matte(STUDIO_COLORS.darkroomFloor, { surface: 'stone' });
    const wallMat = ctx.materials.matte(STUDIO_COLORS.plasterWall, { surface: 'plaster' });
    const darkroomWallMat = ctx.materials.matte(STUDIO_COLORS.darkroomWall, { surface: 'plaster' });
    const beamMat = ctx.materials.toon(STUDIO_COLORS.beamTimber, { surface: 'timber' });
    const chasmMat = ctx.materials.matte(STUDIO_COLORS.chasmShadow, { surface: 'stone' });
    const skylightGlassMat = ctx.materials.glass(STUDIO_COLORS.skylightGlass, 0.28);

    const pitFloor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), chasmMat);
    pitFloor.rotation.x = -Math.PI / 2;
    pitFloor.position.set(0, -1.25, 0);
    pitFloor.receiveShadow = true;
    root.add(pitFloor);

    const addDeck = (
      id: string,
      cx: number,
      cz: number,
      w: number,
      topY: number,
      d: number,
      mat: THREE.Material = floorMat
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

    // Preserved 4 floor tiers
    // South Main Atelier (Y=0, x in [-12, 12], z in [6, 20])
    addDeck('d12_walk_south_atelier', 0, 13, 24, 0.0, 14);
    // North Central Loft Floor (Y=0, x in [-4, 4], z in [-14, -2])
    addDeck('d12_walk_north_center', 0, -8, 8, 0.0, 12);
    // West Mezzanine Gallery (Y=3, x in [-14, -4], z in [-14, -2])
    addDeck('d12_walk_west_mezz', -9, -8, 10, 3.0, 12);
    // East Exhibition Mezzanine (Y=3, x in [4, 14], z in [-14, -2])
    addDeck('d12_walk_east_mezz', 9, -8, 10, 3.0, 12);
    // South-West Red-Lit Darkroom Alcove Floor (Y=0, x in [-14.2, -7.8], z in [20, 24.8])
    addDeck('d12_walk_darkroom', -11.0, 22.4, 6.4, 0.0, 4.8, darkroomFloorMat);

    // Helper to add opaque architectural walls (registered as both blockers & LOS occluders)
    const studioShellGroup = new THREE.Group();
    const addStudioWall = (
      id: string,
      cx: number,
      cy: number,
      cz: number,
      w: number,
      h: number,
      d: number,
      mat: THREE.Material = wallMat,
      registerBlocker = true
    ) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      wall.position.set(cx, cy, cz);
      wall.receiveShadow = true;
      studioShellGroup.add(wall);
      occluderObjects.push(wall);
      if (registerBlocker) {
        ctx.collision?.addBlocker({
          id,
          center: [cx, cy - h / 2, cz],
          size: [w, h, d]
        });
      }
      return wall;
    };

    // North Back Wall (z = -15)
    addStudioWall('d12_wall_north', 0, 4.2, -15.0, 29.4, 8.4, 0.45);

    // West & East Perimeter Walls (x = ±14.5) split horizontally to create luminous Clerestory Windows (y = 5.4..7.2)
    for (const side of [-1, 1] as const) {
      const xPos = side * 14.5;
      const prefix = side < 0 ? 'west' : 'east';
      // Lower solid plaster wall (y in [0, 5.4])
      addStudioWall(`d12_wall_${prefix}_lower`, xPos, 2.7, 2.7, 0.45, 5.4, 35.8);
      // Upper header wall above clerestory (y in [7.2, 8.4])
      addStudioWall(`d12_wall_${prefix}_upper`, xPos, 7.8, 2.7, 0.45, 1.2, 35.8, wallMat, false);

      // Clerestory glass band & structural pilasters (y in [5.4, 7.2])
      const clerestoryGlass = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.8, 34.4), skylightGlassMat);
      clerestoryGlass.position.set(xPos, 6.3, 2.7);
      studioShellGroup.add(clerestoryGlass);

      for (const pz of [-12, -5, 2, 9, 16]) {
        const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.55, 8.4, 0.55), beamMat);
        pilaster.position.set(xPos - side * 0.15, 4.2, pz);
        pilaster.receiveShadow = true;
        studioShellGroup.add(pilaster);
      }
    }

    // South Wall (z = 20.4) with wide 2.8m darkroom doorway (x in [-11.4, -8.6]) & glazed center entry portal (x in [-3.4, 3.4])
    addStudioWall('d12_wall_south_far_west', -13.0, 4.2, 20.4, 3.2, 8.4, 0.45);
    addStudioWall('d12_wall_south_mid_west', -6.0, 4.2, 20.4, 5.2, 8.4, 0.45);
    addStudioWall('d12_wall_south_darkroom_lintel', -10.0, 5.6, 20.4, 2.8, 5.6, 0.45, wallMat, false);
    addStudioWall('d12_wall_south_east', 9.0, 4.2, 20.4, 11.2, 8.4, 0.45);
    addStudioWall('d12_wall_south_portal_lintel', 0, 6.4, 20.4, 6.8, 4.0, 0.45, wallMat, false);
    const entryPortalGlass = new THREE.Mesh(new THREE.BoxGeometry(6.6, 4.2, 0.12), skylightGlassMat);
    entryPortalGlass.position.set(0, 2.1, 20.4);
    studioShellGroup.add(entryPortalGlass);

    // === Skylight Roof Framing (Timber Trusses + Frosted Skylight Panels) ===
    for (const tz of [-12, -5, 2, 9, 16]) {
      const tieBeam = new THREE.Mesh(new THREE.BoxGeometry(29.0, 0.34, 0.34), beamMat);
      tieBeam.position.set(0, 8.2, tz);
      studioShellGroup.add(tieBeam);
    }
    for (const rx of [-7.2, 0, 7.2]) {
      const purlin = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 35.6), beamMat);
      purlin.position.set(rx, 8.45, 2.7);
      studioShellGroup.add(purlin);
    }
    // Frosted skylight panels (castShadow = false so daylight fills the studio)
    const skylightLeft = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.08, 34.4), skylightGlassMat);
    skylightLeft.position.set(-6.5, 8.62, 2.7);
    studioShellGroup.add(skylightLeft);
    const skylightRight = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.08, 34.4), skylightGlassMat);
    skylightRight.position.set(6.5, 8.62, 2.7);
    studioShellGroup.add(skylightRight);

    // === Red-Lit Darkroom Alcove (SW Wing: x in [-14.2, -7.8], z in [20.4, 24.8]) ===
    const darkroomGroup = new THREE.Group();
    addStudioWall('d12_darkroom_west', -14.3, 1.8, 22.6, 0.35, 3.6, 4.6, darkroomWallMat);
    addStudioWall('d12_darkroom_east', -7.7, 1.8, 22.6, 0.35, 3.6, 4.6, darkroomWallMat);
    addStudioWall('d12_darkroom_south', -11.0, 1.8, 24.8, 6.8, 3.6, 0.35, darkroomWallMat);
    const darkroomCeiling = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.24, 4.8), darkroomWallMat);
    darkroomCeiling.position.set(-11.0, 3.6, 22.6);
    darkroomGroup.add(darkroomCeiling);

    // Red safelight fixture & glow strip
    const safelightMat = ctx.materials.glow(STUDIO_COLORS.safelightRed, 1.65);
    const safelightLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 0.24, 12), safelightMat);
    safelightLamp.position.set(-11.0, 3.25, 22.6);
    darkroomGroup.add(safelightLamp);

    // Developing bench & 3 chemical trays
    const devBench = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.9, 1.0), beamMat);
    devBench.position.set(-11.0, 0.45, 24.0);
    devBench.receiveShadow = true;
    darkroomGroup.add(devBench);
    for (let i = 0; i < 3; i++) {
      const tray = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.12, 0.65), ctx.materials.toon(0xdbe0e6));
      tray.position.set(-12.3 + i * 1.3, 0.96, 24.0);
      darkroomGroup.add(tray);
    }
    // Hanging film negative strips
    const filmStripMat = ctx.materials.toon(0x28191e);
    for (let i = 0; i < 4; i++) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.1, 0.02), filmStripMat);
      strip.position.set(-12.5 + i * 1.0, 2.35, 23.6);
      darkroomGroup.add(strip);
    }
    studioShellGroup.add(darkroomGroup);
    root.add(studioShellGroup);

    // === Illuminated Photographic Subject Frames (Visual Cue for Active Capture Targets) ===
    const subjectFrameMat1 = ctx.materials.glow(STUDIO_COLORS.photoBridgeTint, 0.35);
    const subjectFrame1 = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.05, 8, 24), subjectFrameMat1);
    subjectFrame1.position.set(-4, 1.35, 10);
    root.add(subjectFrame1);

    const subjectFrameMat2 = ctx.materials.glow(STUDIO_COLORS.photoStairTint, 0.35);
    const subjectFrame2 = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.05, 8, 24), subjectFrameMat2);
    subjectFrame2.position.set(0.5, 1.35, -8.5);
    root.add(subjectFrame2);

    const subjectFrameMat3 = ctx.materials.glow(STUDIO_COLORS.photoSkywalkTint, 0.35);
    const subjectFrame3 = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.05, 8, 24), subjectFrameMat3);
    subjectFrame3.position.set(-6, 4.1, -8);
    root.add(subjectFrame3);

    // === Materializable 3D Photo Structures (Positioned & Oriented Along Camera Ray on Confirmation) ===
    const makePolaroidFrameMesh = (w: number, h: number, d: number, tint: number) => {
      const grp = new THREE.Group();
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), ctx.materials.toon(tint, { surface: 'timber' }));
      slab.castShadow = true;
      slab.receiveShadow = true;
      grp.add(slab);
      const border = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.16, 0.08, d + 0.16),
        ctx.materials.glow(STUDIO_COLORS.polaroidFrame, 0.65)
      );
      border.position.y = h / 2 + 0.02;
      grp.add(border);
      return grp;
    };

    // Beat 1: Photo-Bridge across light-well chasm (4.4m wide x 8.4m long, pivot at center Y = -0.18)
    const photoBridge = makePolaroidFrameMesh(4.4, 0.36, 8.4, STUDIO_COLORS.photoBridgeTint);
    photoBridge.position.set(0, -0.18, 2);
    photoBridge.visible = false;
    root.add(photoBridge);
    ctx.collision?.addWalkable({
      id: 'd12_photo_bridge_walk',
      kind: 'box',
      center: [0, -0.36, 2],
      size: [4.4, 0.36, 8.4],
      rotationY: 0,
      enabled: false
    });
    ctx.collision?.addBlocker({
      id: 'd12_chasm_gate_blocker',
      center: [0, 0, 6],
      size: [5.0, 2.5, 0.5]
    });

    // Beat 2: Photo-Staircase Ramp (local center at [0, 0, 0], rises along local +Z so rotationY aligns climb direction)
    const photoStairsGroup = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const stepH = (3.0 / 6) * (i + 1);
      const stepZ = -2.0 + (4.0 / 6) * (i + 0.5);
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(4.0, stepH + 0.4, 4.0 / 6 + 0.06),
        ctx.materials.toon(STUDIO_COLORS.photoStairTint, { surface: 'timber' })
      );
      step.position.set(0, (stepH - 0.4) / 2, stepZ);
      step.castShadow = true;
      step.receiveShadow = true;
      photoStairsGroup.add(step);
    }
    photoStairsGroup.position.set(-2.15, 0, -6);
    photoStairsGroup.rotation.y = -Math.PI / 2;
    photoStairsGroup.visible = false;
    root.add(photoStairsGroup);
    ctx.collision?.addWalkable({
      id: 'd12_photo_stairs_walk',
      kind: 'stairs',
      center: [-2.15, 0, -6],
      size: [4.0, 3.0, 4.0],
      rotationY: -Math.PI / 2,
      rampAxis: '+z',
      enabled: false
    });

    // Beat 3: Photo-Skywalk bridging West Mezzanine to East Mezzanine (3.6m wide x 8.4m long along local Z)
    const photoSkywalk = makePolaroidFrameMesh(3.6, 0.36, 8.4, STUDIO_COLORS.photoSkywalkTint);
    photoSkywalk.position.set(0, 2.82, -8);
    photoSkywalk.rotation.y = Math.PI / 2;
    photoSkywalk.visible = false;
    root.add(photoSkywalk);
    ctx.collision?.addWalkable({
      id: 'd12_photo_skywalk_walk',
      kind: 'box',
      center: [0, 2.64, -8],
      size: [3.6, 0.36, 8.4],
      rotationY: Math.PI / 2,
      enabled: false
    });

    // === Translucent Oriented Placement Preview Ghosts ===
    const ghostValidMat = ctx.materials.toon(STUDIO_COLORS.photoBridgeTint, {
      emissive: STUDIO_COLORS.photoBridgeTint,
      emissiveIntensity: 0.7,
      transparent: true,
      opacity: 0.45
    });
    const ghostInvalidMat = ctx.materials.toon(STUDIO_COLORS.ghostInvalid, {
      emissive: STUDIO_COLORS.ghostInvalid,
      emissiveIntensity: 0.5,
      transparent: true,
      opacity: 0.32
    });

    const ghostBridge = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.36, 8.4), ghostValidMat);
    ghostBridge.visible = false;
    root.add(ghostBridge);

    const ghostStairs = new THREE.Mesh(new THREE.BoxGeometry(4.0, 2.2, 4.0), ghostValidMat);
    ghostStairs.visible = false;
    root.add(ghostStairs);

    const ghostSkywalk = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.36, 8.4), ghostValidMat);
    ghostSkywalk.visible = false;
    root.add(ghostSkywalk);

    // Floating Polaroid Exhibition Prints (celebration finale)
    const galleryPrints = new THREE.Group();
    galleryPrints.visible = false;
    const printMat = ctx.materials.glow(STUDIO_COLORS.polaroidFrame, 1.1);
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const card = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.1, 0.06), printMat);
      card.position.set(Math.cos(ang) * 4.5, 5.2 + (i % 2) * 0.5, -8 + Math.sin(ang) * 3.5);
      card.lookAt(0, 5.2, -8);
      galleryPrints.add(card);
    }
    root.add(galleryPrints);

    // === Companion & Command Targets ===
    const companion = ctx.createCompanion([2.4, 0, 14]);
    const router = new CompanionWaypointRouter(companion);

    let simTime = 0;
    let heldPhoto: PhotoCardKind = null;
    let companionStageReady = 0;
    let beat1BridgePlaced = false;
    let beat2StairsPlaced = false;
    let beat3SkywalkPlaced = false;
    let cameraUseCount = 0;
    let lastCaptureResult: SubjectCaptureResult | null = null;
    let lastPlacementResult: PlacementRayResult | null = null;

    const padEasel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(STUDIO_COLORS.photoBridgeTint, 0.9)
    );
    padEasel.position.set(-4, 0.04, 10);
    root.add(padEasel);

    const padPrism = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(STUDIO_COLORS.photoStairTint, 0.9)
    );
    padPrism.position.set(2, 0.04, -8);
    root.add(padPrism);

    const padProjector = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(STUDIO_COLORS.photoSkywalkTint, 0.9)
    );
    padProjector.position.set(-6, 3.04, -8);
    root.add(padProjector);

    const getActiveSubject = (): {
      kind: Exclude<PhotoCardKind, null> | null;
      pos: THREE.Vector3;
      ready: boolean;
      label: string;
      accent: string;
    } => {
      if (!beat1BridgePlaced) {
        return {
          kind: 'bridge',
          pos: new THREE.Vector3(-4, 1.35, 10),
          ready: companionStageReady >= 1,
          label: '补光木桥画架',
          accent: '#8be4ff'
        };
      }
      if (!beat2StairsPlaced) {
        return {
          kind: 'stairs',
          pos: new THREE.Vector3(0.5, 1.35, -8.5),
          ready: companionStageReady >= 2,
          label: '棱镜旋转阶梯模型',
          accent: '#ffd180'
        };
      }
      if (!beat3SkywalkPlaced) {
        return {
          kind: 'skywalk',
          pos: new THREE.Vector3(-6, 4.1, -8),
          ready: companionStageReady >= 3,
          label: '西阁楼星穹投影仪',
          accent: '#d7a8ff'
        };
      }
      return {
        kind: null,
        pos: new THREE.Vector3(0, 4.5, -8),
        ready: true,
        label: '空中摄影展',
        accent: '#ffffff'
      };
    };

    const refreshHud = () => {
      ctx.hud.setObjectives([
        { id: 'd12_b1', label: '1. [F] 让同伴转正画架补光，瞄准画架按 [Q] 拍照，再瞄准天井按 [Q] 投影造桥', done: beat1BridgePlaced },
        { id: 'd12_b2', label: '2. [F] 指挥同伴校准彩虹棱镜，瞄准阶梯模型拍下并投影搭梯（0m→3m）', done: beat2StairsPlaced },
        { id: 'd12_b3', label: '3. [F] 启动西阁楼星穹投影仪，拍下并投影贯通双阁楼空中廊桥', done: beat3SkywalkPlaced }
      ]);
      const heldTxt =
        heldPhoto === 'bridge'
          ? '手持拍立得：[跨井木桥] → 瞄准天井缺口按 [Q] 投影'
          : heldPhoto === 'stairs'
            ? '手持拍立得：[阁楼阶梯] → 瞄准西阁楼边缘按 [Q] 投影'
            : heldPhoto === 'skywalk'
              ? '手持拍立得：[空中廊桥] → 瞄准双阁楼间隙按 [Q] 投影'
              : beat3SkywalkPlaced
                ? '工坊摄影展全面点亮'
                : '相机待机 · 先 [F] 布光再瞄准题材按 [Q]';
      ctx.hud.setStatusBadge(`${heldTxt} | 快门 ${cameraUseCount}`);

      const actions: CustomActionButton[] = [
        {
          id: 'd12_act_cmd',
          label: '指挥同伴布光',
          hotkey: 'F',
          onClick: () => issueCompanionCommand()
        },
        {
          id: 'd12_act_cam',
          label: heldPhoto ? '沿视线投影实体化' : '对准题材拍摄照片',
          hotkey: 'Q',
          active: heldPhoto !== null,
          onClick: () => useInstantCamera()
        }
      ];
      ctx.hud.setCustomActions(actions);
    };

    const hideAllGhosts = () => {
      ghostBridge.visible = false;
      ghostStairs.visible = false;
      ghostSkywalk.visible = false;
    };

    const placeBridge = (placement: PlacementRayResult) => {
      if (beat1BridgePlaced) return;
      beat1BridgePlaced = true;
      heldPhoto = null;
      hideAllGhosts();

      const px = THREE.MathUtils.clamp(placement.point.x, -2.0, 2.0);
      const pz = THREE.MathUtils.clamp(placement.point.z, 1.0, 3.0);
      const rotY = placement.rotationY;

      photoBridge.position.set(px, -0.18, pz);
      photoBridge.rotation.y = rotY;
      photoBridge.visible = true;

      // Register oriented CollisionWorld walkable volume matching projected mesh orientation
      ctx.collision?.addWalkable({
        id: 'd12_photo_bridge_walk',
        kind: 'box',
        center: [px, -0.36, pz],
        size: [4.4, 0.36, 8.4],
        rotationY: rotY,
        enabled: true
      });
      ctx.collision?.setBlockerEnabled('d12_chasm_gate_blocker', false);
      ctx.audio.playAwakenChord();
      viewfinderHud.flashThumbnail('实体化 · 跨井木桥', '#8be4ff');
      companion.say('哇！照片顺着你的取景方向直接化成了实体木桥！我们过去北侧阁楼区吧！');
      ctx.hud.showToast('照片已沿视线实体化：跨井木桥（定向 WalkableVolume 已激活）！');
      refreshHud();
    };

    const placeStairs = (placement: PlacementRayResult) => {
      if (beat2StairsPlaced || !beat1BridgePlaced) return;
      beat2StairsPlaced = true;
      heldPhoto = null;
      hideAllGhosts();

      const px = THREE.MathUtils.clamp(placement.point.x, -2.5, -1.7);
      const pz = THREE.MathUtils.clamp(placement.point.z, -9.2, -4.8);
      const rotY = placement.rotationY;

      photoStairsGroup.position.set(px, 0, pz);
      photoStairsGroup.rotation.y = rotY;
      photoStairsGroup.visible = true;

      ctx.collision?.addWalkable({
        id: 'd12_photo_stairs_walk',
        kind: 'stairs',
        center: [px, 0, pz],
        size: [4.0, 3.0, 4.0],
        rotationY: rotY,
        rampAxis: '+z',
        enabled: true
      });
      ctx.audio.playAwakenChord();
      viewfinderHud.flashThumbnail('实体化 · 阁楼阶梯', '#ffd180');
      companion.say('阶梯照片顺着视线贴上去就成了通往 3m 西阁楼的真楼梯！');
      ctx.hud.showToast('照片已沿视线实体化：西阁楼实体阶梯已搭好！');
      refreshHud();
    };

    const placeSkywalk = (placement: PlacementRayResult) => {
      if (beat3SkywalkPlaced || !beat2StairsPlaced) return;
      beat3SkywalkPlaced = true;
      heldPhoto = null;
      hideAllGhosts();

      const px = THREE.MathUtils.clamp(placement.point.x, -1.2, 1.2);
      const pz = THREE.MathUtils.clamp(placement.point.z, -10.5, -5.5);
      const rotY = placement.rotationY;

      photoSkywalk.position.set(px, 2.82, pz);
      photoSkywalk.rotation.y = rotY;
      photoSkywalk.visible = true;
      galleryPrints.visible = true;

      ctx.collision?.addWalkable({
        id: 'd12_photo_skywalk_walk',
        kind: 'box',
        center: [px, 2.64, pz],
        size: [3.6, 0.36, 8.4],
        rotationY: rotY,
        enabled: true
      });
      companion.setState('celebrate');
      ctx.audio.playAwakenChord();
      viewfinderHud.flashThumbnail('实体化 · 空中廊桥', '#d7a8ff');
      companion.say('双阁楼空中廊桥连上啦！满屋子都是我们拍下的漂浮相片！');
      ctx.hud.showToast('终章实体化完成：相机工坊空中摄影展全面开启！');
      refreshHud();
    };

    const commandEasel = () => {
      router.setRoute(
        [{ id: 'easel', position: new THREE.Vector3(-4, 0, 10), companionState: 'hold', speech: '我去把工坊画架的补光角度调正！' }],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionStageReady = Math.max(companionStageReady, 1);
            companion.say('画架上的木桥蓝图照亮啦！把镜头对准画架按 [Q] 拍下，再对准天井按 [Q] 投影！');
          }
        }
      );
    };

    const commandPrism = () => {
      router.setRoute(
        [
          { id: 'prism_mid', position: new THREE.Vector3(0, 0, 2), speech: '我过桥去北侧阁楼校准彩虹棱镜！' },
          { id: 'prism_end', position: new THREE.Vector3(2, 0, -8), companionState: 'hold_mirror' }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionStageReady = Math.max(companionStageReady, 2);
            companion.say('棱镜把旋转楼梯的光影定格啦！瞄准阶梯模型按 [Q] 拍下，再瞄准西阁楼边缘投影搭梯！');
          }
        }
      );
    };

    const commandProjector = () => {
      router.setRoute(
        [
          { id: 'proj_mid', position: new THREE.Vector3(-2, 1.5, -6), speech: '我登上西阁楼去打开星穹投影仪！' },
          { id: 'proj_end', position: new THREE.Vector3(-6, 3, -8), companionState: 'hold' }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionStageReady = Math.max(companionStageReady, 3);
            companion.say('星穹投影仪亮起来了！瞄准投影仪按 [Q] 拍下，再向东阁楼方向投影廊桥！');
          }
        }
      );
    };

    const issueCompanionCommand = (targetId?: string | null) => {
      if (targetId === 'd12_cmd_easel') {
        commandEasel();
        return;
      }
      if (targetId === 'd12_cmd_prism' && beat1BridgePlaced) {
        commandPrism();
        return;
      }
      if (targetId === 'd12_cmd_projector' && beat2StairsPlaced) {
        commandProjector();
        return;
      }
      if (!beat1BridgePlaced) commandEasel();
      else if (!beat2StairsPlaced) commandPrism();
      else if (!beat3SkywalkPlaced) commandProjector();
      else companion.say('三张空间照片都实体化在工坊里啦！');
      refreshHud();
    };

    const useInstantCamera = (overridePos?: THREE.Vector3, overrideDir?: THREE.Vector3) => {
      cameraUseCount++;
      ctx.audio.playShutter();

      const useLiveCamera = !overridePos && !overrideDir;
      const camPos = overridePos ? overridePos.clone() : ctx.camera.position.clone();
      const camDir = overrideDir
        ? overrideDir.clone().normalize()
        : new THREE.Vector3(0, 0, -1).applyQuaternion(ctx.camera.quaternion).normalize();

      // Placement phase (holding a captured Polaroid card)
      if (heldPhoto !== null) {
        const placement = computePlacementRay(camPos, camDir, PLACEMENT_ZONES[heldPhoto]);
        lastPlacementResult = placement;
        if (!placement.valid) {
          ctx.hud.showToast(
            heldPhoto === 'bridge'
              ? '投影方向偏离天井！请瞄准南北之间的光井缺口再按 [Q] 实体化。'
              : heldPhoto === 'stairs'
                ? '投影位置偏离西阁楼边沿！请面向西阁楼立面缺口再按 [Q] 搭梯。'
                : '投影方向偏离双阁楼间隙！请从西阁楼面向东阁楼再按 [Q] 投出廊桥。'
          );
          refreshHud();
          return;
        }
        if (heldPhoto === 'bridge') placeBridge(placement);
        else if (heldPhoto === 'stairs') placeStairs(placement);
        else if (heldPhoto === 'skywalk') placeSkywalk(placement);
        return;
      }

      // Capture phase (verify subject is in viewfinder reticle and unoccluded)
      const subject = getActiveSubject();
      if (!subject.kind) {
        viewfinderHud.flashThumbnail('工坊留念照', '#ffffff');
        ctx.hud.showToast('咔嚓！为阳光摄影工坊拍下了一张纪念拍立得！');
        refreshHud();
        return;
      }

      const cap = validateSubjectCapture({
        camPos,
        camDir,
        subjectPos: subject.pos,
        companionReady: subject.ready,
        occluders: occluderObjects,
        ctx,
        useLiveCameraRaycast: useLiveCamera,
        ignoreRoots: [companion.root],
        reticleHalfX: 0.48,
        reticleHalfY: 0.48,
        maxDistance: 22
      });
      lastCaptureResult = cap;

      if (!cap.ok) {
        if (cap.reason === 'companion_not_ready') {
          ctx.hud.showToast(
            subject.kind === 'bridge'
              ? '先按 [F] 指挥同伴到画架前补光，再对准画架按 [Q] 拍照！'
              : subject.kind === 'stairs'
                ? '先按 [F] 指挥同伴校准彩虹棱镜，再对准阶梯模型按 [Q] 拍照！'
                : '先按 [F] 指挥同伴开启西阁楼星穹投影仪！'
          );
        } else if (cap.reason === 'occluded') {
          ctx.hud.showToast(`视线被工坊隔墙遮挡！请走出暗房或绕开隔墙再拍摄${subject.label}。`);
        } else if (cap.reason === 'out_of_range') {
          ctx.hud.showToast(`距离${subject.label}太远，请走近一些再按下快门！`);
        } else {
          ctx.hud.showToast(`镜头未对准${subject.label}！请将发光取景环收入画面中央再按 [Q]。`);
        }
        refreshHud();
        return;
      }

      heldPhoto = subject.kind;
      viewfinderHud.flashThumbnail(`已捕获 · ${subject.label}`, subject.accent);
      if (heldPhoto === 'bridge') {
        ctx.hud.showToast('咔嚓！已拍下【跨井木桥】拍立得！瞄准天井缺口预览虚影，再按 [Q] 实体化！');
        companion.say('拍到了！把镜头转向光井缺口，看到蓝色虚影后按 [Q] 贴进去吧！');
      } else if (heldPhoto === 'stairs') {
        ctx.hud.showToast('咔嚓！已拍下【阁楼阶梯】拍立得！瞄准西阁楼边缘预览虚影，再按 [Q] 搭梯！');
        companion.say('楼梯轮廓抓拍成功！把镜头对准西阁楼边缘按 [Q] 实体化！');
      } else {
        ctx.hud.showToast('咔嚓！已拍下【星穹廊桥】拍立得！瞄准东阁楼方向再按 [Q] 贯通双阁楼！');
        companion.say('最后一张廊桥照片到手！瞄准双阁楼空中缺口按 [Q] 贴进去吧！');
      }
      refreshHud();
    };

    ctx.registerCommandTarget?.({
      id: 'd12_cmd_easel',
      label: '工坊摄影画架',
      actionVerb: '调整画架补光',
      object: padEasel,
      position: new THREE.Vector3(-4, 0, 10),
      arrivalPoint: new THREE.Vector3(-4, 0, 10),
      companionState: 'hold',
      onCommand: () => commandEasel()
    });
    ctx.registerCommandTarget?.({
      id: 'd12_cmd_prism',
      label: '彩虹晶体棱镜',
      actionVerb: '校准棱镜光影',
      object: padPrism,
      position: new THREE.Vector3(2, 0, -8),
      arrivalPoint: new THREE.Vector3(2, 0, -8),
      companionState: 'hold_mirror',
      onCommand: () => commandPrism()
    });
    ctx.registerCommandTarget?.({
      id: 'd12_cmd_projector',
      label: '西阁楼星穹投影仪',
      actionVerb: '开启星穹投影',
      object: padProjector,
      position: new THREE.Vector3(-6, 3, -8),
      arrivalPoint: new THREE.Vector3(-6, 3, -8),
      companionState: 'hold',
      onCommand: () => commandProjector()
    });

    const unsubTool = ctx.onActiveToolUse?.((info: ActiveToolUseInfo) => {
      useInstantCamera(info.origin, info.direction);
    });
    const unsubPhoto = ctx.onPhotoTaken(({ cameraPos, cameraDir }) => {
      useInstantCamera(cameraPos, cameraDir);
    });
    const unsubCompanion = ctx.onCompanionCommand?.((info) => issueCompanionCommand(info.targetId));

    // Camera-guidance stations (never bypass photography beats)
    const triggerGuidanceStation = (station: 1 | 2 | 3) => {
      ctx.audio.playInteract();
      if (station === 1) {
        ctx.hud.showToast('工坊指引 1/3：按 [F] 让同伴为画架补光，瞄准蓝色光环按 [Q] 拍照，再瞄准天井按 [Q] 投影造桥！');
        companion.say('先让我把画架照亮，然后你用相机对准画架拍下木桥，再贴到光井上！');
      } else if (station === 2) {
        ctx.hud.showToast('工坊指引 2/3：过桥后按 [F] 让同伴校准棱镜，对准金色阶梯光环拍下并瞄准西阁楼边缘投影搭梯！');
        companion.say('对准北侧旋转阶梯模型按 [Q] 拍下来，就能直接贴出通往西阁楼的楼梯！');
      } else {
        ctx.hud.showToast('工坊指引 3/3：登上西阁楼按 [F] 开启星穹投影仪，拍下紫色光环后朝东阁楼投影空中廊桥！');
        companion.say('拍下星穹投影仪的光影，面向东阁楼按 [Q] 把空中廊桥连起来吧！');
      }
    };

    ctx.registerInteractable({
      id: 'd12_interact_bridge',
      label: '画架摄影指引台（查看拍摄步骤）',
      object: padEasel,
      radius: 4.5,
      onInteract: () => triggerGuidanceStation(1)
    });
    ctx.registerInteractable({
      id: 'd12_interact_stairs',
      label: '棱镜摄影指引台（查看拍摄步骤）',
      object: padPrism,
      radius: 4.5,
      onInteract: () => triggerGuidanceStation(2)
    });
    ctx.registerInteractable({
      id: 'd12_interact_skywalk',
      label: '星穹投影指引台（查看拍摄步骤）',
      object: padProjector,
      radius: 4.5,
      onInteract: () => triggerGuidanceStation(3)
    });

    ctx.hud.setHint('[F] 指挥同伴布光 · 对准发光题材按 [Q]/左键拍照，再瞄准缺口按 [Q] 投影实体化 · [E] 指引台');
    refreshHud();

    const stepCore = (dt: number, cameraMode: 'first-person' | 'orbit' | 'photo' = 'first-person') => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      simTime += safeDt;

      // Animate active subject rings
      subjectFrame1.visible = !beat1BridgePlaced;
      subjectFrameMat1.emissiveIntensity = companionStageReady >= 1 ? 1.35 : 0.35;
      subjectFrame1.rotation.y += safeDt * 0.8;

      subjectFrame2.visible = beat1BridgePlaced && !beat2StairsPlaced;
      subjectFrameMat2.emissiveIntensity = companionStageReady >= 2 ? 1.35 : 0.35;
      subjectFrame2.rotation.y += safeDt * 0.8;

      subjectFrame3.visible = beat2StairsPlaced && !beat3SkywalkPlaced;
      subjectFrameMat3.emissiveIntensity = companionStageReady >= 3 ? 1.35 : 0.35;
      subjectFrame3.rotation.y += safeDt * 0.8;

      if (galleryPrints.visible) {
        galleryPrints.rotation.y += safeDt * 0.45;
      }

      // Live placement ghost & viewfinder HUD update
      const showViewfinder = cameraMode !== 'orbit';
      const liveDir = new THREE.Vector3(0, 0, -1).applyQuaternion(ctx.camera.quaternion).normalize();
      if (heldPhoto !== null) {
        const placement = computePlacementRay(ctx.camera.position, liveDir, PLACEMENT_ZONES[heldPhoto]);
        hideAllGhosts();
        const activeGhost =
          heldPhoto === 'bridge' ? ghostBridge : heldPhoto === 'stairs' ? ghostStairs : ghostSkywalk;
        activeGhost.visible = true;
        activeGhost.material = placement.valid ? ghostValidMat : ghostInvalidMat;
        const yOffset = heldPhoto === 'stairs' ? 1.1 : -0.18;
        activeGhost.position.set(placement.point.x, placement.point.y + yOffset, placement.point.z);
        activeGhost.rotation.y = placement.rotationY;

        const cardInfo =
          heldPhoto === 'bridge'
            ? { label: '跨井木桥', accent: '#8be4ff' }
            : heldPhoto === 'stairs'
              ? { label: '阁楼阶梯', accent: '#ffd180' }
              : { label: '空中廊桥', accent: '#d7a8ff' };
        viewfinderHud.update({
          visible: showViewfinder,
          locked: placement.valid,
          statusText: placement.valid ? '投影锚点锁定 · 按 [Q] 实体化' : '请瞄准目标缺口投放虚影',
          focalCue: `朝向 ${Math.round(THREE.MathUtils.radToDeg(placement.rotationY))}°`,
          lockScore: placement.valid ? 1 : 0.35,
          heldCardLabel: cardInfo.label,
          heldCardAccent: cardInfo.accent
        });
      } else {
        hideAllGhosts();
        const subject = getActiveSubject();
        if (!subject.kind) {
          viewfinderHud.update({
            visible: showViewfinder,
            locked: true,
            statusText: '工坊摄影展全面点亮',
            focalCue: '自由留念',
            lockScore: 1,
            heldCardLabel: null
          });
        } else {
          const cap = validateSubjectCapture({
            camPos: ctx.camera.position,
            camDir: liveDir,
            subjectPos: subject.pos,
            companionReady: subject.ready,
            occluders: occluderObjects,
            ctx,
            useLiveCameraRaycast: true,
            ignoreRoots: [companion.root],
            reticleHalfX: 0.48,
            reticleHalfY: 0.48,
            maxDistance: 22
          });
          const statusMap: Record<SubjectCaptureResult['reason'], string> = {
            ok: `锁定${subject.label} · 按 [Q] 拍摄`,
            companion_not_ready: '先按 [F] 指挥同伴布光',
            occluded: '视线被工坊隔墙遮挡',
            out_of_range: `请走近${subject.label}`,
            off_angle: `请瞄准${subject.label}`
          };
          viewfinderHud.update({
            visible: showViewfinder,
            locked: cap.ok,
            statusText: statusMap[cap.reason],
            focalCue: cap.ok ? `${cap.distance.toFixed(1)}m` : '取景待机',
            lockScore: cap.lockScore,
            heldCardLabel: null
          });
        }
      }

      router.update();
    };

    const debugHandle: D12DebugHandle = {
      commandCompanion() {
        issueCompanionCommand();
      },
      useInstantCamera(pos, dir) {
        useInstantCamera(pos, dir);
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
          heldPhoto,
          companionStageReady,
          beat1BridgePlaced,
          beat2StairsPlaced,
          beat3SkywalkPlaced,
          cameraUseCount,
          lastCaptureReason: lastCaptureResult?.reason ?? null,
          lastPlacementValid: lastPlacementResult?.valid ?? null,
          bridgeRotationY: Number(photoBridge.rotation.y.toFixed(3)),
          companionState: companion.getState(),
          _debug: debugHandle
        };
      },
      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];
        const advance = (frames: number, pos: THREE.Vector3) => {
          for (let i = 0; i < frames; i++) {
            debugHandle.stepSimulation(1 / 30, pos);
          }
        };

        // Beat 1 setup: Companion illuminates easel
        debugHandle.commandCompanion();
        advance(140, new THREE.Vector3(0, 1.65, 12));

        // Negative 1: [E] guidance station must NOT bypass Beat 1
        debugHandle.triggerGuidance?.(1);
        const guidanceNoBypass = !beat1BridgePlaced && heldPhoto === null;
        steps.push(`neg_guidance_no_bypass=${guidanceNoBypass}`);

        // Negative 2: Pressing [Q] facing away from easel must NOT capture
        debugHandle.useInstantCamera(new THREE.Vector3(0, 1.65, 12), new THREE.Vector3(0, 0, 1));
        const rejectedAwayCapture = heldPhoto === null;
        steps.push(`neg_away_capture=${rejectedAwayCapture}(${lastCaptureResult?.reason})`);

        // Negative 3: Pressing [Q] from inside darkroom behind solid south wall (x=-13.5, z=22.5 -> easel at -4, 1.35, 10) must be occluded
        const occCamPos = new THREE.Vector3(-13.5, 1.65, 22.5);
        const occCamDir = new THREE.Vector3(-4, 1.35, 10).sub(occCamPos).normalize();
        debugHandle.useInstantCamera(occCamPos, occCamDir);
        const rejectedOccludedCapture = heldPhoto === null && lastCaptureResult?.reason === 'occluded';
        steps.push(`neg_occluded_capture=${rejectedOccludedCapture}(${lastCaptureResult?.reason})`);

        // Positive Beat 1 Capture: Aim directly at illuminated easel (-4, 1.35, 10)
        const b1CapPos = new THREE.Vector3(0, 1.65, 12);
        const b1CapDir = new THREE.Vector3(-4, 1.35, 10).sub(b1CapPos).normalize();
        debugHandle.useInstantCamera(b1CapPos, b1CapDir);
        const capturedBridge = heldPhoto === 'bridge';

        // Negative 4: Confirming placement while facing away from chasm must be rejected
        debugHandle.useInstantCamera(b1CapPos, new THREE.Vector3(0, 0, 1));
        const rejectedOffGapPlacement = !beat1BridgePlaced && heldPhoto === 'bridge';
        steps.push(`neg_offgap_place=${rejectedOffGapPlacement}`);

        // Positive Beat 1 Placement: Aim across light-well chasm at (0, 0, 2)
        const b1PlacePos = new THREE.Vector3(0.5, 1.65, 7.5);
        const b1PlaceDir = new THREE.Vector3(0, 0, 2).sub(b1PlacePos).normalize();
        debugHandle.useInstantCamera(b1PlacePos, b1PlaceDir);
        advance(5, b1PlacePos);

        // Verify CollisionWorld has active walkable support at projected bridge center
        const bridgeSupport = ctx.collision?.sampleSupportHeight(
          photoBridge.position.x,
          photoBridge.position.z,
          1.2,
          0.8,
          terrainHeight
        );
        const bridgeWalkableActive = (bridgeSupport?.supportId ?? null) === 'd12_photo_bridge_walk';
        steps.push(`beat1_bridge=${capturedBridge && beat1BridgePlaced && bridgeWalkableActive}`);

        // Beat 2: Companion aligns prism -> Aim at stair model -> Project oriented stairs onto West Mezzanine edge
        debugHandle.commandCompanion();
        advance(260, new THREE.Vector3(1.5, 1.65, -4));
        const b2CapPos = new THREE.Vector3(1.5, 1.65, -4);
        const b2CapDir = new THREE.Vector3(0.5, 1.35, -8.5).sub(b2CapPos).normalize();
        debugHandle.useInstantCamera(b2CapPos, b2CapDir);
        const capturedStairs = heldPhoto === 'stairs';
        const b2PlacePos = new THREE.Vector3(2.0, 1.65, -6.5);
        const b2PlaceDir = new THREE.Vector3(-2.1, 0, -6.5).sub(b2PlacePos).normalize();
        debugHandle.useInstantCamera(b2PlacePos, b2PlaceDir);
        advance(5, b2PlacePos);
        steps.push(`beat2_stairs=${capturedStairs && beat2StairsPlaced}`);

        // Beat 3: Companion climbs to West Mezzanine projector -> Aim at projector -> Project skywalk across mezzanines
        debugHandle.commandCompanion();
        advance(220, new THREE.Vector3(-8, 4.65, -6));
        const b3CapPos = new THREE.Vector3(-8, 4.65, -6);
        const b3CapDir = new THREE.Vector3(-6, 4.1, -8).sub(b3CapPos).normalize();
        debugHandle.useInstantCamera(b3CapPos, b3CapDir);
        const capturedSkywalk = heldPhoto === 'skywalk';
        const b3PlacePos = new THREE.Vector3(-5.0, 4.65, -8.0);
        const b3PlaceDir = new THREE.Vector3(0.5, 3.0, -8.0).sub(b3PlacePos).normalize();
        debugHandle.useInstantCamera(b3PlacePos, b3PlaceDir);
        advance(10, b3PlacePos);
        steps.push(`beat3_skywalk=${capturedSkywalk && beat3SkywalkPlaced}`);

        const passed =
          guidanceNoBypass &&
          rejectedAwayCapture &&
          rejectedOccludedCapture &&
          rejectedOffGapPlacement &&
          capturedBridge &&
          beat1BridgePlaced &&
          bridgeWalkableActive &&
          capturedStairs &&
          beat2StairsPlaced &&
          capturedSkywalk &&
          beat3SkywalkPlaced &&
          cameraUseCount > 0;

        return {
          passed,
          steps,
          details: {
            guidanceNoBypass,
            rejectedAwayCapture,
            rejectedOccludedCapture,
            rejectedOffGapPlacement,
            bridgeWalkableActive,
            beat1BridgePlaced,
            beat2StairsPlaced,
            beat3SkywalkPlaced,
            cameraUseCount
          }
        };
      },
      dispose() {
        unsubTool?.();
        unsubPhoto?.();
        unsubCompanion?.();
        ctx.audio.stopAmbience();
        viewfinderHud.dispose();
        ctx.unregisterCommandTarget?.('d12_cmd_easel');
        ctx.unregisterCommandTarget?.('d12_cmd_prism');
        ctx.unregisterCommandTarget?.('d12_cmd_projector');
        ctx.unregisterInteractable('d12_interact_bridge');
        ctx.unregisterInteractable('d12_interact_stairs');
        ctx.unregisterInteractable('d12_interact_skywalk');
        router.cancel();
        ctx.hud.setCustomActions([]);
        atmosphere?.dispose();
        disposeObjectTree(root);
        ctx.scene.remove(root);
      }
    };
  }
};

export default d12PhotoWorkshop;
