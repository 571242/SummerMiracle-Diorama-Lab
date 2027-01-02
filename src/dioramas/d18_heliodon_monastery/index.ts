import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import { CollisionWorld } from '../../engine/collision';
import { ATMOSPHERE_PRESETS } from '../../engine/palette';
import type {
  AtmosphereHandle,
  AtmosphereMood,
  DioramaContext,
  DioramaInstance,
  DioramaModule
} from '../../engine/types';
import blueprintData from './blueprint.json';

type SolarPresetKey = 'sunset' | 'daytime' | 'twilight';

interface SolarPresetInfo {
  mood: SolarPresetKey;
  label: string;
  shortLabel: string;
  beamColor: number;
  beamIntensity: number;
  isSolarThermal: boolean;
}

const SOLAR_PRESETS: SolarPresetInfo[] = [
  {
    mood: 'sunset',
    label: '黎明金光 (Dawn)',
    shortLabel: '黎明',
    beamColor: 0xffcf7a,
    beamIntensity: 1.55,
    isSolarThermal: false
  },
  {
    mood: 'daytime',
    label: '正午烈日 (Noon)',
    shortLabel: '正午',
    beamColor: 0xfff0b8,
    beamIntensity: 1.75,
    isSolarThermal: true
  },
  {
    mood: 'twilight',
    label: '暮光微澜 (Twilight)',
    shortLabel: '暮光',
    beamColor: 0xa8c4ff,
    beamIntensity: 0.95,
    isSolarThermal: false
  }
];

interface MirrorSpec {
  id: string;
  name: string;
  basePos: [number, number, number];
  headYOffset: number;
  initialStep: number;
  targetStep: number;
  chimeStep: number;
}

interface MirrorRuntime {
  spec: MirrorSpec;
  group: THREE.Group;
  turretPivot: THREE.Group;
  wheelMesh: THREE.Group;
  mirrorFaceMat: THREE.MeshStandardMaterial;
  statusRingMat: THREE.MeshStandardMaterial;
  beamOuter: THREE.Mesh;
  beamCore: THREE.Mesh;
  beamOuterMat: THREE.MeshBasicMaterial;
  beamCoreMat: THREE.MeshBasicMaterial;
  impactSpot: THREE.Mesh;
  impactSpotMat: THREE.MeshBasicMaterial;
  targetCollider: THREE.Mesh;
  headWorldPos: THREE.Vector3;
  step: number;
  currentYaw: number;
  targetYaw: number;
  directLit: boolean;
  chainedLit: boolean;
  active: boolean;
  beamLength: number;
  hitKind: 'none' | 'wall' | 'mirror' | 'receptor';
  hitTargetId: string | null;
}

interface ReceptorRuntime {
  id: string;
  group: THREE.Group;
  worldPos: THREE.Vector3;
  targetCollider: THREE.Mesh;
  coreMat: THREE.MeshStandardMaterial;
  ringMat: THREE.MeshStandardMaterial;
  waterMesh: THREE.Mesh;
  illuminated: boolean;
}

interface GateRuntime {
  id: string;
  blockerId: string;
  group: THREE.Group;
  portcullis: THREE.Group;
  closedY: number;
  openY: number;
  currentY: number;
  statusMat: THREE.MeshStandardMaterial;
}

const MIRROR_SPECS: MirrorSpec[] = [
  {
    id: 'heliostat_mirror_1',
    name: '1 号屋檐定日镜（下庭院西侧）',
    basePos: [-6, 0, 4],
    headYOffset: 3.4,
    initialStep: 0,
    targetStep: 2, // +X -> Eastern Alcove Receptor Basin at (10, 3.4, 4)
    chimeStep: 0
  },
  {
    id: 'heliostat_mirror_2',
    name: '2 号屋檐定日镜（二层西拱廊）',
    basePos: [-6, 3.0, -6],
    headYOffset: 3.4,
    initialStep: 0,
    targetStep: 2, // +X -> Chained into Mirror 3 at (6, 6.4, -6)
    chimeStep: 2
  },
  {
    id: 'heliostat_mirror_3',
    name: '3 号屋檐定日镜（二层东拱廊）',
    basePos: [6, 3.0, -6],
    headYOffset: 3.4,
    initialStep: 3,
    targetStep: 5, // NW -> Sanctuary Thermal Receptor Basin at (0, 6.4, -12)
    chimeStep: 4
  }
];

function stepToYawRad(step: number): number {
  return (((step % 8) + 8) % 8) * (Math.PI / 4);
}

function stepToDirection(step: number): THREE.Vector3 {
  const rad = stepToYawRad(step);
  return new THREE.Vector3(Math.sin(rad), 0, Math.cos(rad)).normalize();
}

/**
 * Deterministic 3-tier monastery terrain height sampler:
 * - Terrace 1 (Lower Courtyard, Z >= -2): Y = 0.0m
 * - Terrace 2 (Upper Arcade Terrace, Z in [-12.5, -2), X in [-10.5, 10.5]): Y = 3.0m
 * - Twin Sanctuary Stairs (X in [-5.2, -2.8] or [2.8, 5.2], Z in [-16, -10]): Y = 3.0 -> 6.0m
 * - Terrace 3 (Sanctuary & Coastal Cliff Lookout, Z in [-24.5, -16), X in [-8.5, 8.5]): Y = 6.0m
 * Note: Hidden masonry steps (X in [4.8, 7.2], Z in [-2, 4]) intentionally remain Y = 0.0m here
 * so CollisionWorld's dynamic WalkableVolume ('hidden_masonry_steps_stairs') governs climbing.
 */
function monasteryTerrainHeight(x: number, z: number): number {
  if (x >= -8.5 && x <= 8.5 && z >= -24.5 && z <= -16.0) {
    return 6.0;
  }
  const onWestStair = x >= -5.2 && x <= -2.8 && z > -16.0 && z <= -10.0;
  const onEastStair = x >= 2.8 && x <= 5.2 && z > -16.0 && z <= -10.0;
  if (onWestStair || onEastStair) {
    return 3.0 + THREE.MathUtils.clamp((-10.0 - z) / 2.0, 0, 3.0);
  }
  if (x >= -10.5 && x <= 10.5 && z >= -12.5 && z < -2.0) {
    return 3.0;
  }
  return 0.0;
}

const d18HeliodonMonastery: DioramaModule = {
  meta: {
    id: 'd18_heliodon_monastery',
    title: 'D18 日晷镜庭修道院',
    subtitle: '海岸三层石砌修道院 × 黎明/正午/暮光日晷预设 × 三面 45° 定日镜射线遮挡解谜',
    theme: '海岸石砌修道院 / 日光反射与水钟机关',
    mechanics: [
      '日晷三时段太阳角度切换',
      '三面屋檐定日镜 45° 串联反射',
      '实时石墙射线遮挡检测',
      '隐藏浮雕石阶 CollisionWorld 激活',
      '双联水钟闸门开启与星盘苏醒'
    ],
    tags: ['3D', 'optical', 'sunlight', 'heliostat', 'monastery', 'water-clock', 'companion', 'photography'],
    inspirations: [
      'The Witness (建筑光影与方向性日照谜题)',
      'Miniatur Wunderland (黎明至暮光微缩箱庭时段光影)',
      'Monument Valley (阶梯海岸石砌修道院构图)'
    ],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 14],
    spawnLookAt: [0, 3.2, -2],
    boundsRadius: 28
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(monasteryTerrainHeight);

    const collision = ctx.collision ?? new CollisionWorld();
    const root = new THREE.Group();
    root.name = 'd18_heliodon_monastery_root';
    ctx.scene.add(root);

    // Apply Godot-aligned blueprint placements; skip bespoke animated/interactive assemblies
    const skipIds = [
      'courtyard_sundial_plinth',
      'central_cistern_basin',
      'heliostat_mirror_1',
      'heliostat_mirror_2',
      'heliostat_mirror_3',
      'receptor_basin_east',
      'receptor_basin_sanctuary',
      'hidden_masonry_steps',
      'water_clock_gate_west',
      'water_clock_gate_east',
      't2_terrace_w',
      't2_terrace_c',
      't2_terrace_e',
      't3_lookout_deck_n_w2',
      't3_lookout_deck_n_w1',
      't3_lookout_deck_n_e1',
      't3_lookout_deck_n_e2',
      't3_lookout_deck_s_w2',
      't3_lookout_deck_s_w1',
      't3_lookout_deck_s_e1',
      't3_lookout_deck_s_e2',
      'sanctuary_astrolabe_altar',
      'sanctuary_astrolabe_orb'
    ];
    ctx.applyBlueprint(blueprintData as DioramaBlueprint, skipIds);

    // Register static & dynamic CollisionWorld volumes
    collision.addWalkable({
      id: 'terrace2_deck',
      kind: 'box',
      center: [0, 0, -7.25],
      size: [21.0, 3.0, 10.5],
      enabled: true,
      tag: 'terrace2'
    });
    collision.addWalkable({
      id: 'terrace3_deck',
      kind: 'box',
      center: [0, 0, -20.25],
      size: [17.0, 6.0, 8.5],
      enabled: true,
      tag: 'terrace3'
    });
    collision.addWalkable({
      id: 'hidden_masonry_steps_stairs',
      kind: 'stairs',
      center: [6, 0, 1],
      size: [2.4, 3.0, 6.0],
      rampAxis: '-z',
      enabled: false,
      tag: 'hidden_steps'
    });
    collision.addWalkable({
      id: 'sanctuary_stair_west',
      kind: 'stairs',
      center: [-4, 3.0, -13],
      size: [2.2, 3.0, 6.0],
      rampAxis: '-z',
      enabled: true,
      tag: 'sanctuary_stairs'
    });
    collision.addWalkable({
      id: 'sanctuary_stair_east',
      kind: 'stairs',
      center: [4, 3.0, -13],
      size: [2.2, 3.0, 6.0],
      rampAxis: '-z',
      enabled: true,
      tag: 'sanctuary_stairs'
    });

    // Twin Water-Clock Gate BlockingVolumes (enabled until both gates rise)
    collision.addBlocker({
      id: 'water_clock_gate_west_blocker',
      center: [-4, 3.0, -10],
      size: [2.6, 3.6, 1.0],
      enabled: true
    });
    collision.addBlocker({
      id: 'water_clock_gate_east_blocker',
      center: [4, 3.0, -10],
      size: [2.6, 3.6, 1.0],
      enabled: true
    });

    // =========================================================================
    // 1. ATMOSPHERE & DISCRETE SOLAR PRESETS (with headless fallback sun)
    // =========================================================================
    let presetIndex = 0; // Start at 'sunset' (Golden Dawn / Low Sun)
    let atmosphereHandle: AtmosphereHandle | null = null;
    let fallbackSun: THREE.DirectionalLight | null = null;
    let fallbackHemi: THREE.HemisphereLight | null = null;
    const currentSunDirection = new THREE.Vector3();

    const applySolarPreset = (index: number) => {
      presetIndex = ((index % SOLAR_PRESETS.length) + SOLAR_PRESETS.length) % SOLAR_PRESETS.length;
      const presetInfo = SOLAR_PRESETS[presetIndex];
      const enginePreset = ATMOSPHERE_PRESETS[presetInfo.mood];

      if (ctx.applyAtmosphere) {
        atmosphereHandle = ctx.applyAtmosphere(presetInfo.mood as AtmosphereMood);
      } else {
        // Fallback lighting for headless contract tests without WebGLRenderer
        ctx.scene.background = new THREE.Color(enginePreset.skyHorizon);
        ctx.scene.fog = new THREE.FogExp2(enginePreset.fogColor, enginePreset.fogDensity);
        if (!fallbackHemi) {
          fallbackHemi = new THREE.HemisphereLight(
            enginePreset.hemiSkyColor,
            enginePreset.hemiGroundColor,
            enginePreset.hemiIntensity
          );
          root.add(fallbackHemi);
        } else {
          fallbackHemi.color.setHex(enginePreset.hemiSkyColor);
          fallbackHemi.groundColor.setHex(enginePreset.hemiGroundColor);
          fallbackHemi.intensity = enginePreset.hemiIntensity;
        }
        if (!fallbackSun) {
          fallbackSun = new THREE.DirectionalLight(enginePreset.sunColor, enginePreset.sunIntensity);
          fallbackSun.castShadow = true;
          root.add(fallbackSun);
        } else {
          fallbackSun.color.setHex(enginePreset.sunColor);
          fallbackSun.intensity = enginePreset.sunIntensity;
        }
        fallbackSun.position.set(
          enginePreset.sunPosition[0],
          enginePreset.sunPosition[1],
          enginePreset.sunPosition[2]
        );
      }

      currentSunDirection
        .set(enginePreset.sunPosition[0], enginePreset.sunPosition[1], enginePreset.sunPosition[2])
        .normalize();
    };

    applySolarPreset(0);

    // =========================================================================
    // 2. SHARED MONASTERY MATERIALS
    // =========================================================================
    const limestoneMat = ctx.materials.toon(0xf4ead8);
    const limestoneWarmMat = ctx.materials.toon(0xe6d7be);
    const shadedStoneMat = ctx.materials.toon(0x6e6a88);
    const cliffRockMat = ctx.materials.toon(0x7c7b8e);
    const terraceFlagstoneMat = ctx.materials.toon(0xebe2d0);
    const brassMat = ctx.materials.toon(0xd8a84e);
    const bronzeDarkMat = ctx.materials.toon(0x8c6338);
    const copperMat = ctx.materials.toon(0xc57d4b);
    const seaWaterMat = ctx.materials.water(0x4b99cc, 0.86);
    const channelWaterMat = ctx.materials.water(0x68bde6, 0.82);

    // =========================================================================
    // 3. COASTAL CLIFF PROMONTORY, OCEAN & THREE 3.0m STEPPED TERRACES
    // =========================================================================
    const seaPlane = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), seaWaterMat);
    seaPlane.rotation.x = -Math.PI / 2;
    seaPlane.position.set(0, -4.6, -12);
    seaPlane.receiveShadow = true;
    root.add(seaPlane);

    // Cliff mass supporting the coastal monastery promontory
    const cliffBase = new THREE.Mesh(new THREE.BoxGeometry(32, 4.8, 44), cliffRockMat);
    cliffBase.position.set(0, -2.42, -4);
    cliffBase.receiveShadow = true;
    root.add(cliffBase);

    // Terrace 1 Lower Courtyard floor (Y = 0.0m)
    const terrace1Floor = new THREE.Mesh(new THREE.BoxGeometry(28, 0.4, 20), terraceFlagstoneMat);
    terrace1Floor.position.set(0, -0.2, 7);
    terrace1Floor.receiveShadow = true;
    root.add(terrace1Floor);

    // Terrace 2 Upper Arcade Deck (Y = 3.0m)
    const terrace2Block = new THREE.Mesh(new THREE.BoxGeometry(21.4, 3.0, 10.6), limestoneWarmMat);
    terrace2Block.position.set(0, 1.5, -7.25);
    terrace2Block.castShadow = true;
    terrace2Block.receiveShadow = true;
    root.add(terrace2Block);

    // Terrace 3 Coastal Cliff Lookout Deck (Y = 6.0m)
    const terrace3Block = new THREE.Mesh(new THREE.BoxGeometry(17.2, 6.0, 8.6), limestoneWarmMat);
    terrace3Block.position.set(0, 3.0, -20.25);
    terrace3Block.castShadow = true;
    terrace3Block.receiveShadow = true;
    root.add(terrace3Block);

    // Twin Stairway supporting stone cheeks between Terrace 2 and Terrace 3
    for (const sx of [-4, 4]) {
      const stairSupport = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.0, 6.0), shadedStoneMat);
      stairSupport.position.set(sx, 1.5, -13);
      stairSupport.receiveShadow = true;
      root.add(stairSupport);
    }

    // =========================================================================
    // 4. MONASTERY ARCHITECTURE & RAYCAST OCCLUDER WALLS
    // =========================================================================
    const occluderMeshes: THREE.Mesh[] = [];
    const addOccluderWall = (
      name: string,
      size: [number, number, number],
      pos: [number, number, number],
      mat: THREE.Material = limestoneMat
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), mat);
      mesh.name = name;
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      occluderMeshes.push(mesh);
      return mesh;
    };

    // Wall A: West Buttress Tower (shades Mirror 2 at 'sunset' and Mirror 1 at 'twilight')
    addOccluderWall('wall_west_buttress_tower', [2.0, 12.0, 6.0], [-13, 6.0, -2], shadedStoneMat);

    // Wall B: Central Cloister Arch Gable (shades Mirror 3 at 'sunset', cleared by Mirror 2 at 'daytime')
    addOccluderWall('wall_central_cloister_gable', [5.6, 4.2, 1.4], [0, 8.8, -2.5], limestoneMat);
    // Decorative stepped stone cornice, pitched roof cap & brass solar medallion on the Central Gable
    const gableCornice = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.35, 1.85), limestoneWarmMat);
    gableCornice.position.set(0, 10.95, -2.5);
    const gableCap = new THREE.Mesh(new THREE.ConeGeometry(4.2, 1.65, 4), copperMat);
    gableCap.rotation.y = Math.PI / 4;
    gableCap.scale.set(1.0, 1.0, 0.38);
    gableCap.position.set(0, 11.9, -2.5);
    const gableMedallion = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.1, 8, 24), brassMat);
    gableMedallion.position.set(0, 8.8, -1.75);
    const gableArchTrim = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.28, 1.75), limestoneWarmMat);
    gableArchTrim.position.set(0, 6.68, -2.5);
    root.add(gableCornice, gableCap, gableMedallion, gableArchTrim);

    // Supporting arcade piers for the Central Cloister Gable (leaving 4.6m wide walkable opening beneath)
    addOccluderWall('pillar_central_gable_w', [1.0, 6.8, 1.4], [-3.3, 3.4, -2.5], limestoneWarmMat);
    addOccluderWall('pillar_central_gable_e', [1.0, 6.8, 1.4], [3.3, 3.4, -2.5], limestoneWarmMat);

    // Wall C: East Cloister Buttress Pier (shades Mirror 3 at 'daytime' so M2->M3 chaining is required)
    addOccluderWall('wall_east_cloister_buttress', [2.4, 14.0, 3.2], [10, 7.0, -2.5], shadedStoneMat);

    // Wall D: North-West Sanctuary Tower (shades Mirror 2 at 'twilight')
    addOccluderWall('wall_nw_sanctuary_tower', [2.8, 14.0, 3.2], [-10, 7.0, -11.5], shadedStoneMat);

    // Decorative North-East Sanctuary Tower (symmetrical framing, leaves NW twilight corridor open for M3)
    addOccluderWall('wall_ne_sanctuary_tower', [2.8, 14.0, 3.2], [10, 7.0, -11.5], shadedStoneMat);

    // Architectural stone cornice caps on the 4 monastery buttress towers
    for (const [cx, cy, cz, cw, cd] of [
      [-13, 12.2, -2, 2.5, 6.5],
      [10, 14.2, -2.5, 2.9, 3.7],
      [-10, 14.2, -11.5, 3.3, 3.7],
      [10, 14.2, -11.5, 3.3, 3.7]
    ] as const) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(cw, 0.42, cd), limestoneWarmMat);
      cap.position.set(cx, cy, cz);
      cap.castShadow = true;
      root.add(cap);
    }

    // West & East Cloister Perimeter Parapets (stop horizontal mirror beams cleanly on stone masonry)
    addOccluderWall('wall_west_parapet', [1.2, 4.4, 14.0], [-13.2, 2.2, 8.0], limestoneWarmMat);
    addOccluderWall('wall_east_parapet', [1.2, 4.4, 16.0], [13.2, 2.2, 7.0], limestoneWarmMat);
    addOccluderWall('wall_west_upper_parapet', [1.2, 4.4, 8.0], [-11.2, 5.2, -7.0], limestoneWarmMat);
    addOccluderWall('wall_east_upper_parapet', [1.2, 4.4, 8.0], [11.2, 5.2, -7.0], limestoneWarmMat);

    // Eastern Shaded Vaulted Alcove framing the Eastern Receptor Basin & Hidden Masonry Steps
    const alcoveBackWall = addOccluderWall('wall_east_alcove_back', [1.0, 5.2, 8.0], [12.2, 2.6, 2.0], shadedStoneMat);
    void alcoveBackWall;
    const alcoveVaultRoof = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.55, 7.6), shadedStoneMat);
    alcoveVaultRoof.position.set(10.4, 5.1, 2.0);
    alcoveVaultRoof.castShadow = true;
    alcoveVaultRoof.receiveShadow = true;
    root.add(alcoveVaultRoof);

    // Decorative stone cloister pilasters along the courtyard edges
    for (const pz of [14, 10, 6, 2]) {
      for (const px of [-12.5, 12.5]) {
        const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.9, 4.8, 0.9), limestoneMat);
        pilaster.position.set(px, 2.4, pz);
        pilaster.castShadow = true;
        pilaster.receiveShadow = true;
        root.add(pilaster);
      }
    }

    // Coastal perimeter trees & clouds for depth
    for (const [tx, ty, tz, sc] of [
      [-15.5, -0.2, 12, 1.15],
      [15.5, -0.2, 11, 1.1],
      [-13.5, 2.8, -16, 1.2],
      [13.5, 2.8, -16, 1.15]
    ] as const) {
      const tree = ctx.assets.createTree({ scale: sc, foliageColor: 0x5c8c6c });
      tree.position.set(tx, ty, tz);
      root.add(tree);
    }
    for (let i = 0; i < 5; i++) {
      const cloud = ctx.assets.createCloudCluster(1.5 + (i % 2) * 0.45);
      cloud.position.set(-28 + i * 15, 19 + (i % 3) * 2.5, -42 - (i % 2) * 8);
      root.add(cloud);
    }

    // =========================================================================
    // 5. COURTYARD SUNDIAL PLINTH, CENTRAL CISTERN & FLOODABLE WATER CHANNELS
    // =========================================================================
    const sundialGroup = new THREE.Group();
    sundialGroup.name = 'courtyard_sundial_plinth';
    sundialGroup.position.set(0, 0, 8);
    const plinthBase = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 1.05, 8), limestoneMat);
    plinthBase.position.y = 0.525;
    plinthBase.castShadow = true;
    plinthBase.receiveShadow = true;
    const dialPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.12, 24), brassMat);
    dialPlate.position.y = 1.12;
    const gnomonPivot = new THREE.Group();
    gnomonPivot.position.y = 1.18;
    const gnomonBlade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 0.48), bronzeDarkMat);
    gnomonBlade.position.set(0, 0.24, -0.08);
    gnomonBlade.rotation.x = 0.35;
    const sundialRingMat = ctx.materials.glow(0xffcf7a, 1.1);
    const sundialRing = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.045, 8, 28), sundialRingMat);
    sundialRing.rotation.x = Math.PI / 2;
    sundialRing.position.y = 1.12;
    gnomonPivot.add(gnomonBlade);
    sundialGroup.add(plinthBase, dialPlate, gnomonPivot, sundialRing);
    root.add(sundialGroup);

    // Central Courtyard Cistern & Terraced Water-Clock Channels (dry initially, flood when gates open)
    const cisternGroup = new THREE.Group();
    cisternGroup.position.set(0, 0, 2);
    const cisternRim = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.32, 8, 24), limestoneWarmMat);
    cisternRim.rotation.x = Math.PI / 2;
    cisternRim.position.y = 0.36;
    cisternRim.castShadow = true;
    cisternRim.receiveShadow = true;
    const cisternBed = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.16, 20), shadedStoneMat);
    cisternBed.position.y = 0.08;
    const cisternWater = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.15, 0.08, 20), channelWaterMat);
    cisternWater.position.y = 0.12;
    cisternWater.visible = false;
    cisternGroup.add(cisternRim, cisternBed, cisternWater);
    root.add(cisternGroup);

    // Terraced water channel strips on Terrace 2 + waterfall spill into lower cistern
    const channelWaterStrips: THREE.Mesh[] = [];
    for (const cx of [-2, 2]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.08, 7.2), channelWaterMat);
      strip.position.set(cx, 3.06, -6.2);
      strip.visible = false;
      root.add(strip);
      channelWaterStrips.push(strip);
    }
    const spillWater = new THREE.Mesh(new THREE.BoxGeometry(1.4, 3.0, 0.14), channelWaterMat);
    spillWater.position.set(0, 1.5, -1.92);
    spillWater.visible = false;
    root.add(spillWater);
    channelWaterStrips.push(spillWater);

    // =========================================================================
    // 6. HIDDEN MASONRY STEPS (East Alcove, Y = 0.0m -> 3.0m)
    // =========================================================================
    const hiddenStepsGroup = new THREE.Group();
    hiddenStepsGroup.name = 'hidden_masonry_steps';
    hiddenStepsGroup.position.set(6, 0, 1);
    const stepBlocks: Array<{ mesh: THREE.Mesh; fullHeight: number }> = [];
    const numSteps = 10;
    const stepRun = 6.0 / numSteps;
    const stepRise = 3.0 / numSteps;
    const stepAccentMat = ctx.materials.glow(0xffd27d, 0.9);
    for (let i = 0; i < numSteps; i++) {
      const h = (i + 1) * stepRise;
      const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(2.35, h, stepRun - 0.03), limestoneMat);
      // Initially recessed flush into the courtyard flagstones as engraved stone relief blocks
      stepMesh.position.set(0, 0.03, 3.0 - (i + 0.5) * stepRun);
      stepMesh.scale.y = 0.06 / h;
      stepMesh.castShadow = true;
      stepMesh.receiveShadow = true;
      const inlay = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.04, 0.08), stepAccentMat);
      inlay.position.set(0, h * 0.5 + 0.02, 0);
      stepMesh.add(inlay);
      hiddenStepsGroup.add(stepMesh);
      stepBlocks.push({ mesh: stepMesh, fullHeight: h });
    }
    root.add(hiddenStepsGroup);

    // =========================================================================
    // 7. SUNBEAM RECEPTOR BASINS (East Alcove & Sanctuary Thermal Basin)
    // =========================================================================
    const createReceptorBasin = (id: string, pos: [number, number, number]): ReceptorRuntime => {
      const group = new THREE.Group();
      group.name = id;
      group.position.set(pos[0], pos[1], pos[2]);

      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 1.0, 1.2, 8), limestoneWarmMat);
      pedestal.position.y = 0.6;
      pedestal.castShadow = true;
      pedestal.receiveShadow = true;

      const basinBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.72, 0.45, 12), brassMat);
      basinBowl.position.y = 1.4;
      basinBowl.castShadow = true;

      const collectorStem = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.5, 10), bronzeDarkMat);
      collectorStem.position.y = 2.3;

      const coreMat = ctx.materials.glow(0x8fa4c8, 0.25);
      const coreSphere = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 1), coreMat);
      coreSphere.position.y = 3.4;

      const ringMat = ctx.materials.glow(0xffcf7a, 0.2);
      const collectorRing = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.06, 8, 24), ringMat);
      collectorRing.position.y = 3.4;

      const waterMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.84, 0.06, 16), channelWaterMat);
      waterMesh.position.y = 1.56;
      waterMesh.visible = false;

      // Invisible raycast collider centered on the collector lens (Y + 3.4)
      const targetCollider = new THREE.Mesh(
        new THREE.SphereGeometry(0.88, 10, 8),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      targetCollider.position.y = 3.4;
      targetCollider.userData.targetType = 'receptor';
      targetCollider.userData.targetId = id;

      group.add(pedestal, basinBowl, collectorStem, coreSphere, collectorRing, waterMesh, targetCollider);
      root.add(group);

      return {
        id,
        group,
        worldPos: new THREE.Vector3(pos[0], pos[1] + 3.4, pos[2]),
        targetCollider,
        coreMat,
        ringMat,
        waterMesh,
        illuminated: false
      };
    };

    const receptorEast = createReceptorBasin('receptor_basin_east', [10, 0, 4]);
    const receptorSanctuary = createReceptorBasin('receptor_basin_sanctuary', [0, 3.0, -12]);
    const receptors = [receptorEast, receptorSanctuary];

    // =========================================================================
    // 8. THREE AIMABLE ROOF HELIOSTAT MIRRORS (45-DEGREE DETENTS)
    // =========================================================================
    const mirrors: MirrorRuntime[] = MIRROR_SPECS.map((spec) => {
      const group = new THREE.Group();
      group.name = spec.id;
      group.position.set(spec.basePos[0], spec.basePos[1], spec.basePos[2]);

      // Architectural stone turret column
      const basePlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.92, 0.8, 8), limestoneMat);
      basePlinth.position.y = 0.4;
      basePlinth.castShadow = true;
      basePlinth.receiveShadow = true;

      const mastColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.48, 2.35, 10), limestoneWarmMat);
      mastColumn.position.y = 1.95;
      mastColumn.castShadow = true;
      mastColumn.receiveShadow = true;

      // Ground-level interactive bronze azimuth wheel
      const wheelMesh = new THREE.Group();
      wheelMesh.position.set(0, 1.15, 0);
      const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.055, 8, 20), brassMat);
      wheelRim.rotation.x = Math.PI / 2;
      wheelMesh.add(wheelRim);
      for (let i = 0; i < 4; i++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.05, 0.06), bronzeDarkMat);
        spoke.rotation.y = (i * Math.PI) / 4;
        wheelMesh.add(spoke);
      }

      const statusRingMat = ctx.materials.glow(0x8899bb, 0.2);
      const statusRing = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.04, 8, 24), statusRingMat);
      statusRing.rotation.x = Math.PI / 2;
      statusRing.position.y = 0.82;

      // Rotating roof-level heliostat mirror gimbal
      const turretPivot = new THREE.Group();
      turretPivot.position.y = spec.headYOffset;

      const yoke = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.07, 8, 18, Math.PI), brassMat);
      yoke.rotation.z = Math.PI;
      yoke.position.y = -0.15;

      const mirrorBack = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.14, 16), copperMat);
      mirrorBack.rotation.x = Math.PI / 2;
      mirrorBack.position.z = -0.06;
      mirrorBack.castShadow = true;

      const mirrorFaceMat = ctx.materials.glow(0xfff1c9, 0.45);
      const mirrorFace = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.06, 16), mirrorFaceMat);
      mirrorFace.rotation.x = Math.PI / 2;
      mirrorFace.position.z = 0.03;

      const pointerFin = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.42, 6), brassMat);
      pointerFin.rotation.x = Math.PI / 2;
      pointerFin.position.set(0, -0.58, 0.45);

      turretPivot.add(yoke, mirrorBack, mirrorFace, pointerFin);

      // Raycast target collider on mirror head for mirror-to-mirror chaining
      const targetCollider = new THREE.Mesh(
        new THREE.SphereGeometry(0.85, 10, 8),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      targetCollider.position.y = spec.headYOffset;
      targetCollider.userData.targetType = 'mirror';
      targetCollider.userData.targetId = spec.id;

      // Dynamic sunbeam cylinder + bright core + impact spot (positioned & scaled by raycast length)
      const beamOuterMat = new THREE.MeshBasicMaterial({
        color: 0xffd782,
        transparent: true,
        opacity: 0.32,
        depthWrite: false
      });
      const beamOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1, 10, 1, true), beamOuterMat);
      beamOuter.visible = false;

      const beamCoreMat = new THREE.MeshBasicMaterial({
        color: 0xfff8dc,
        transparent: true,
        opacity: 0.85,
        depthWrite: false
      });
      const beamCore = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1, 8, 1, true), beamCoreMat);
      beamCore.visible = false;

      const impactSpotMat = new THREE.MeshBasicMaterial({
        color: 0xfff0b8,
        transparent: true,
        opacity: 0.9,
        depthWrite: false
      });
      const impactSpot = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), impactSpotMat);
      impactSpot.visible = false;

      group.add(basePlinth, mastColumn, wheelMesh, statusRing, turretPivot, targetCollider);
      root.add(group, beamOuter, beamCore, impactSpot);

      const initialYaw = stepToYawRad(spec.initialStep);
      turretPivot.rotation.y = initialYaw;
      wheelMesh.rotation.y = initialYaw;

      return {
        spec,
        group,
        turretPivot,
        wheelMesh,
        mirrorFaceMat,
        statusRingMat,
        beamOuter,
        beamCore,
        beamOuterMat,
        beamCoreMat,
        impactSpot,
        impactSpotMat,
        targetCollider,
        headWorldPos: new THREE.Vector3(spec.basePos[0], spec.basePos[1] + spec.headYOffset, spec.basePos[2]),
        step: spec.initialStep,
        currentYaw: initialYaw,
        targetYaw: initialYaw,
        directLit: false,
        chainedLit: false,
        active: false,
        beamLength: 0,
        hitKind: 'none',
        hitTargetId: null
      };
    });

    // =========================================================================
    // 9. TWIN WATER-CLOCK GATES (Terrace 2 -> Terrace 3)
    // =========================================================================
    const createWaterClockGate = (id: string, blockerId: string, x: number): GateRuntime => {
      const group = new THREE.Group();
      group.name = id;
      group.position.set(x, 3.0, -10);

      // Stone gate arch frame
      const leftPost = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.8, 0.88), limestoneMat);
      leftPost.position.set(-1.15, 1.9, 0);
      leftPost.castShadow = true;
      const rightPost = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.8, 0.88), limestoneMat);
      rightPost.position.set(1.15, 1.9, 0);
      rightPost.castShadow = true;
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.55, 0.96), limestoneWarmMat);
      lintel.position.set(0, 3.85, 0);
      lintel.castShadow = true;

      const statusMat = ctx.materials.glow(0x7c8aa6, 0.25);
      const crestOrb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), statusMat);
      crestOrb.position.set(0, 4.25, 0.35);

      // Movable brass-and-stone water-clock portcullis gate
      const portcullis = new THREE.Group();
      const gateSlab = new THREE.Mesh(new THREE.BoxGeometry(1.88, 2.95, 0.26), bronzeDarkMat);
      gateSlab.position.y = 1.48;
      gateSlab.castShadow = true;
      portcullis.add(gateSlab);
      for (const barY of [0.6, 1.4, 2.2]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.14, 0.34), brassMat);
        bar.position.y = barY;
        portcullis.add(bar);
      }
      const clockDial = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.06, 8, 20), brassMat);
      clockDial.position.set(0, 1.55, 0.18);
      portcullis.add(clockDial);

      group.add(leftPost, rightPost, lintel, crestOrb, portcullis);
      root.add(group);

      return {
        id,
        blockerId,
        group,
        portcullis,
        closedY: 0,
        openY: 3.15,
        currentY: 0,
        statusMat
      };
    };

    const gates: GateRuntime[] = [
      createWaterClockGate('water_clock_gate_west', 'water_clock_gate_west_blocker', -4),
      createWaterClockGate('water_clock_gate_east', 'water_clock_gate_east_blocker', 4)
    ];

    // =========================================================================
    // 10. SANCTUARY ASTROLABE ON TERRACE 3 (Ketsu Climax)
    // =========================================================================
    const astrolabeGroup = new THREE.Group();
    astrolabeGroup.name = 'sanctuary_astrolabe';
    astrolabeGroup.position.set(0, 6.0, -20);

    const altarStep = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.8, 0.45, 16), limestoneMat);
    altarStep.position.y = 0.225;
    altarStep.receiveShadow = true;
    const altarDeck = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.8, 0.35, 16), limestoneWarmMat);
    altarDeck.position.y = 0.62;
    altarDeck.receiveShadow = true;

    const armillaryRoot = new THREE.Group();
    armillaryRoot.position.y = 2.65;
    const ringOuter = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.075, 8, 32), brassMat);
    const ringMid = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.065, 8, 28), copperMat);
    const ringInner = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.055, 8, 24), brassMat);
    const astrolabeCoreMat = ctx.materials.glow(0x8899bb, 0.3);
    const astrolabeCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 1), astrolabeCoreMat);
    armillaryRoot.add(ringOuter, ringMid, ringInner, astrolabeCore);

    const astrolabePillar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.45, 1.35, 10), bronzeDarkMat);
    astrolabePillar.position.y = 1.35;

    astrolabeGroup.add(altarStep, altarDeck, astrolabePillar, armillaryRoot);
    root.add(astrolabeGroup);

    // Golden climax shimmer motes around Sanctuary Astrolabe
    const astrolabeMotes: Array<{ mesh: THREE.Mesh; basePos: THREE.Vector3; phase: number }> = [];
    const moteMat = ctx.materials.glow(0xffe194, 1.3);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r = 2.2 + (i % 3) * 0.7;
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), moteMat);
      const basePos = new THREE.Vector3(Math.cos(a) * r, 7.6 + (i % 4) * 0.65, -20 + Math.sin(a) * r);
      m.position.copy(basePos);
      m.visible = false;
      root.add(m);
      astrolabeMotes.push({ mesh: m, basePos, phase: i * 0.65 });
    }

    // =========================================================================
    // 11. REAL-TIME RAYCAST OCCLUSION & OPTICAL PUZZLE EVALUATION
    // =========================================================================
    const raycaster = new THREE.Raycaster();
    const _upVec = new THREE.Vector3(0, 1, 0);
    const _tmpMid = new THREE.Vector3();
    const _tmpHit = new THREE.Vector3();
    const _tmpQuat = new THREE.Quaternion();
    const MAX_BEAM_RANGE = 28;

    let hiddenStepsRevealed = false;
    let waterGatesOpened = false;
    let astrolabeAwakened = false;
    let photoResonanceTriggered = false;
    let stepSlideProgress = 0;
    let waterFillProgress = 0;

    // Companion for Kishotenketsu guidance
    const companion = ctx.createCompanion([-2.2, 0, 11.5]);

    const syncHud = () => {
      const preset = SOLAR_PRESETS[presetIndex];
      const litIds = mirrors.filter((m) => m.directLit).map((m) => m.spec.id.slice(-1));
      ctx.hud.setStatusBadge(`日晷：${preset.shortLabel} · 受光定日镜 #${litIds.join(', #') || '无'}`);
      ctx.hud.setObjectives([
        {
          id: 'step_1_reveal_steps',
          label: '旋转 1 号定日镜将黎明阳光射入东侧拱龛，显露隐藏石阶',
          done: hiddenStepsRevealed
        },
        {
          id: 'step_2_noon_preset',
          label: '交互日晷石座切换至正午预设（或按 T），照亮二层 2 号定日镜',
          done: presetIndex === 1 || waterGatesOpened
        },
        {
          id: 'step_3_chain_gates',
          label: '串联 2 号与 3 号定日镜聚焦圣所铜盆，开启双水钟闸门',
          done: waterGatesOpened
        },
        {
          id: 'step_4_astrolabe',
          label: '登上三层海崖圣所，见证浑天星盘苏醒与水渠充盈',
          done: astrolabeAwakened
        }
      ]);
    };

    const positionBeamMesh = (
      mirror: MirrorRuntime,
      origin: THREE.Vector3,
      dir: THREE.Vector3,
      length: number,
      showImpact: boolean
    ) => {
      const preset = SOLAR_PRESETS[presetIndex];
      _tmpMid.copy(origin).addScaledVector(dir, length * 0.5);
      _tmpQuat.setFromUnitVectors(_upVec, dir);

      mirror.beamOuter.position.copy(_tmpMid);
      mirror.beamOuter.quaternion.copy(_tmpQuat);
      mirror.beamOuter.scale.set(1, Math.max(0.05, length), 1);
      mirror.beamOuterMat.color.setHex(preset.beamColor);
      mirror.beamOuter.visible = true;

      mirror.beamCore.position.copy(_tmpMid);
      mirror.beamCore.quaternion.copy(_tmpQuat);
      mirror.beamCore.scale.set(1, Math.max(0.05, length), 1);
      mirror.beamCore.visible = true;

      if (showImpact) {
        _tmpHit.copy(origin).addScaledVector(dir, length);
        mirror.impactSpot.position.copy(_tmpHit);
        mirror.impactSpotMat.color.setHex(preset.beamColor);
        mirror.impactSpot.visible = true;
      } else {
        mirror.impactSpot.visible = false;
      }
    };

    const evaluateOptics = (announce = false) => {
      // Ensure world matrices are fresh for accurate raycasting in both headless tests & runtime
      root.updateMatrixWorld(true);

      const preset = SOLAR_PRESETS[presetIndex];

      // 1. Reset mirror & receptor state
      for (const m of mirrors) {
        m.directLit = false;
        m.chainedLit = false;
        m.active = false;
        m.beamLength = 0;
        m.hitKind = 'none';
        m.hitTargetId = null;
        m.beamOuter.visible = false;
        m.beamCore.visible = false;
        m.impactSpot.visible = false;
      }
      for (const r of receptors) {
        r.illuminated = false;
      }

      // 2. Direct sunlight raycast check for each mirror against monastery occluder walls
      for (const m of mirrors) {
        raycaster.set(m.headWorldPos, currentSunDirection);
        raycaster.near = 0.2;
        raycaster.far = 120;
        const hits = raycaster.intersectObjects(occluderMeshes, false);
        m.directLit = hits.length === 0;
        m.active = m.directLit;
      }

      // 3. Propagate bounced beams (2 passes so Mirror 2 -> Mirror 3 chaining resolves cleanly)
      for (let pass = 0; pass < 2; pass++) {
        for (const m of mirrors) {
          if (!m.active) continue;
          const aimDir = stepToDirection(m.step);

          const candidateTargets: THREE.Object3D[] = [
            ...occluderMeshes,
            ...receptors.map((r) => r.targetCollider),
            ...mirrors.filter((other) => other !== m).map((other) => other.targetCollider)
          ];

          raycaster.set(m.headWorldPos, aimDir);
          raycaster.near = 0.25;
          raycaster.far = MAX_BEAM_RANGE;
          const hits = raycaster.intersectObjects(candidateTargets, false);

          if (hits.length > 0) {
            const firstHit = hits[0];
            m.beamLength = firstHit.distance;
            const tType = firstHit.object.userData?.targetType as string | undefined;
            const tId = firstHit.object.userData?.targetId as string | undefined;

            if (tType === 'mirror' && tId) {
              m.hitKind = 'mirror';
              m.hitTargetId = tId;
              const targetMirror = mirrors.find((other) => other.spec.id === tId);
              if (targetMirror && !targetMirror.directLit) {
                targetMirror.chainedLit = true;
                targetMirror.active = true;
              }
            } else if (tType === 'receptor' && tId) {
              m.hitKind = 'receptor';
              m.hitTargetId = tId;
              const targetReceptor = receptors.find((r) => r.id === tId);
              if (targetReceptor) {
                targetReceptor.illuminated = true;
              }
            } else {
              m.hitKind = 'wall';
              m.hitTargetId = firstHit.object.name || 'wall';
            }
            positionBeamMesh(m, m.headWorldPos, aimDir, m.beamLength, true);
          } else {
            m.beamLength = MAX_BEAM_RANGE;
            m.hitKind = 'none';
            m.hitTargetId = null;
            positionBeamMesh(m, m.headWorldPos, aimDir, MAX_BEAM_RANGE, false);
          }
        }
      }

      // 4. Update mirror & receptor visual feedback
      for (const m of mirrors) {
        if (m.active) {
          m.mirrorFaceMat.color.setHex(preset.beamColor);
          m.mirrorFaceMat.emissive.setHex(preset.beamColor);
          m.mirrorFaceMat.emissiveIntensity = m.directLit ? 1.1 : 0.9;
          m.statusRingMat.color.setHex(preset.beamColor);
          m.statusRingMat.emissive.setHex(preset.beamColor);
          m.statusRingMat.emissiveIntensity = 1.05;
        } else {
          m.mirrorFaceMat.color.setHex(0x9ca7bd);
          m.mirrorFaceMat.emissive.setHex(0x3a4258);
          m.mirrorFaceMat.emissiveIntensity = 0.15;
          m.statusRingMat.color.setHex(0x6c7592);
          m.statusRingMat.emissive.setHex(0x4a526e);
          m.statusRingMat.emissiveIntensity = 0.15;
        }
      }

      for (const r of receptors) {
        if (r.illuminated) {
          r.coreMat.color.setHex(preset.beamColor);
          r.coreMat.emissive.setHex(preset.beamColor);
          r.coreMat.emissiveIntensity = 1.45;
          r.ringMat.emissiveIntensity = 1.15;
        } else {
          r.coreMat.color.setHex(0x8fa4c8);
          r.coreMat.emissive.setHex(0x4d5b7a);
          r.coreMat.emissiveIntensity = 0.25;
          r.ringMat.emissiveIntensity = 0.2;
        }
      }

      // 5. Trigger Step 2 (Sho): Hidden Masonry Steps emerge when Eastern Alcove Receptor is lit
      if (receptorEast.illuminated && !hiddenStepsRevealed) {
        hiddenStepsRevealed = true;
        collision.setWalkableEnabled('hidden_masonry_steps_stairs', true);
        if (announce) {
          ctx.audio.playChime(2);
          ctx.hud.showToast('东侧拱龛日光汇聚！隐藏浮雕石阶滑出，可登上二层拱廊平台', 4200);
          companion.setTarget(new THREE.Vector3(-4, 3.0, -5));
          companion.setState('lead');
          companion.say('石壁里竟然滑出了隐藏台阶！我们去二层看看另外两面定日镜吧！', 5.0);
        }
      }

      // 6. Trigger Step 3 & 4 (Ten -> Ketsu): Twin Water-Clock Gates rise when Sanctuary Thermal Basin is lit by noon solar chain
      const sanctuaryChainLit = receptorSanctuary.illuminated && preset.isSolarThermal && mirrors[2].chainedLit;
      if (sanctuaryChainLit && !waterGatesOpened) {
        waterGatesOpened = true;
        astrolabeAwakened = true;
        for (const g of gates) {
          collision.setBlockerEnabled(g.blockerId, false);
          g.statusMat.color.setHex(0x84e0ff);
          g.statusMat.emissive.setHex(0x84e0ff);
          g.statusMat.emissiveIntensity = 1.3;
        }
        astrolabeCoreMat.color.setHex(0xffe184);
        astrolabeCoreMat.emissive.setHex(0xffc95c);
        astrolabeCoreMat.emissiveIntensity = 1.65;
        cisternWater.visible = true;
        receptorEast.waterMesh.visible = true;
        receptorSanctuary.waterMesh.visible = true;
        for (const strip of channelWaterStrips) {
          strip.visible = true;
        }
        ctx.setInteractableEnabled('sanctuary_astrolabe', true);

        if (announce) {
          ctx.audio.playAwakenChord();
          ctx.hud.showToast('双水钟闸门升起！山泉注满水渠，三层海崖圣所星盘已苏醒！', 4800);
          companion.setTarget(new THREE.Vector3(0, 6.0, -17.5));
          companion.setState('celebrate');
          companion.say('两道水钟闸门同时升起了！快登上三层海崖圣所看看苏醒的浑天星盘！', 5.5);
        }
      }

      // Update sundial ring color to match current preset
      sundialRingMat.color.setHex(preset.beamColor);
      sundialRingMat.emissive.setHex(preset.beamColor);
      gnomonPivot.rotation.y = presetIndex * (Math.PI / 3);

      syncHud();
    };

    const cycleSolarPreset = (announce = true) => {
      applySolarPreset(presetIndex + 1);
      evaluateOptics(announce);
      if (announce) {
        const preset = SOLAR_PRESETS[presetIndex];
        ctx.audio.playInteract();
        ctx.hud.showToast(`日晷时段已切换：${preset.label}`, 3000);
        if (preset.mood === 'daytime' && !waterGatesOpened) {
          companion.say('正午阳光照到二层 2 号定日镜了！把它转向东边串联给 3 号镜试试？', 4.8);
        } else if (preset.mood === 'twilight') {
          companion.say('暮光降临了，阴影拉长后只有东侧 3 号镜还映着微光。', 4.2);
        }
      }
    };

    const rotateMirror = (mirrorIndex: number, announce = true) => {
      const m = mirrors[mirrorIndex];
      if (!m) return;
      m.step = (m.step + 1) % 8;
      m.targetYaw += Math.PI / 4;
      evaluateOptics(announce);
      if (announce) {
        ctx.audio.playChime(m.spec.chimeStep);
        const deg = m.step * 45;
        const statusText = !m.active
          ? '（当前处于阴影中，需切换日晷时段或由前级定日镜串联）'
          : m.hitKind === 'receptor'
            ? '（已精准命中日光接收铜盆！）'
            : m.hitKind === 'mirror'
              ? '（已成功串联至下一面定日镜！）'
              : m.hitKind === 'wall'
                ? '（光束被修道院石墙遮挡截断）'
                : '（射向海岸天空）';
        ctx.hud.showToast(`${m.spec.name} 旋转至 ${deg}° ${statusText}`, 2800);
      }
    };

    // =========================================================================
    // 12. REGISTER INTERACTABLES, PHOTO RESONANCE & CUSTOM ACTIONS
    // =========================================================================
    ctx.registerInteractable({
      id: 'courtyard_sundial_plinth',
      label: '转动中庭日晷石座（切换黎明 / 正午 / 暮光）',
      object: sundialGroup,
      radius: 3.4,
      onInteract: () => cycleSolarPreset(true)
    });

    mirrors.forEach((m, idx) => {
      ctx.registerInteractable({
        id: m.spec.id,
        label: `旋转 ${m.spec.name}（+45°）`,
        object: m.group,
        radius: 3.4,
        onInteract: () => rotateMirror(idx, true)
      });
    });

    ctx.registerInteractable({
      id: 'sanctuary_astrolabe',
      label: '共鸣三层海崖圣所浑天星盘',
      object: astrolabeGroup,
      radius: 4.5,
      enabled: false,
      onInteract: () => {
        ctx.audio.playAwakenChord();
        ctx.hud.showToast('浑天星盘发出清澈海风共鸣，海岸峭壁与修道院水渠一片澄明！', 4000);
        companion.say('站在海崖圣所俯瞰整个光影修道院，这一刻真像永恒的夏日！', 5.0);
      }
    });

    const unsubPhoto = ctx.onPhotoTaken(({ cameraPos, cameraDir }) => {
      const toAstrolabe = new THREE.Vector3(0, 8.6, -20).sub(cameraPos).normalize();
      if (astrolabeAwakened && cameraDir.dot(toAstrolabe) > 0.32) {
        photoResonanceTriggered = true;
        ctx.audio.playChime(5);
        ctx.hud.showToast('光影圣所定格！拍下了苏醒的浑天星盘与海岸日晷修道院', 4200);
        companion.say('这张照片把日光束、水渠和海崖星盘全收进来了，太美了！', 4.8);
      }
    });

    ctx.hud.setCustomActions([
      {
        id: 'cycle_solar_preset',
        label: '切换日晷时段 (T)',
        hotkey: 'KeyT',
        onClick: () => cycleSolarPreset(true)
      }
    ]);

    ctx.hud.setHint('WASD 漫游修道院 · [E] 转动定日镜 / 日晷石座 · [T] 快捷切换时段 · [P] 拍照共鸣 · [V] 鸟瞰俯瞰');
    ctx.audio.startAmbience('waves');

    // Initial optical evaluation at dawn ('sunset' preset)
    evaluateOptics(false);
    companion.say('清晨的斜阳正好照亮西侧 1 号定日镜！先转动它把阳光引到东侧拱龛吧？', 5.2);

    // =========================================================================
    // 13. RUNTIME UPDATE, SNAPSHOT & HEADLESS SELF-TEST
    // =========================================================================
    const stepAnimations = (dt: number, elapsed: number) => {
      const ease = 1 - Math.exp(-8.0 * dt);

      // Smooth 45-degree detent yaw easing for all 3 heliostat mirrors
      for (const m of mirrors) {
        const diff = m.targetYaw - m.currentYaw;
        if (Math.abs(diff) < 0.001) {
          m.currentYaw = m.targetYaw;
        } else {
          m.currentYaw += diff * ease;
        }
        m.turretPivot.rotation.y = m.currentYaw;
        m.wheelMesh.rotation.y = m.currentYaw;
      }

      // Emerge hidden masonry relief blocks into full walkable stair treads
      const targetSlide = hiddenStepsRevealed ? 1 : 0;
      stepSlideProgress += (targetSlide - stepSlideProgress) * Math.min(1, dt * 4.2);
      for (let i = 0; i < stepBlocks.length; i++) {
        const b = stepBlocks[i];
        const staggered = THREE.MathUtils.clamp(stepSlideProgress * 1.35 - i * 0.035, 0, 1);
        const curH = THREE.MathUtils.lerp(0.06, b.fullHeight, staggered);
        b.mesh.scale.y = curH / b.fullHeight;
        b.mesh.position.y = curH * 0.5;
      }

      // Raise twin water-clock gates & flood courtyard cistern + channels
      const targetGateProgress = waterGatesOpened ? 1 : 0;
      waterFillProgress += (targetGateProgress - waterFillProgress) * Math.min(1, dt * 2.8);
      for (const g of gates) {
        g.currentY = THREE.MathUtils.lerp(g.closedY, g.openY, waterFillProgress);
        g.portcullis.position.y = g.currentY;
      }
      if (cisternWater.visible) {
        cisternWater.position.y = 0.14 + waterFillProgress * 0.34 + Math.sin(elapsed * 2.2) * 0.015;
      }

      // Animate Sanctuary Astrolabe rings & golden motes
      const spinScale = astrolabeAwakened ? 1.0 : 0.12;
      ringOuter.rotation.y = elapsed * 0.55 * spinScale;
      ringOuter.rotation.x = Math.sin(elapsed * 0.35) * 0.25;
      ringMid.rotation.z = -elapsed * 0.8 * spinScale;
      ringMid.rotation.y = elapsed * 0.4 * spinScale;
      ringInner.rotation.x = elapsed * 1.15 * spinScale;
      astrolabeCore.position.y = Math.sin(elapsed * 2.4) * (astrolabeAwakened ? 0.16 : 0.04);

      for (const mote of astrolabeMotes) {
        mote.mesh.visible = astrolabeAwakened;
        if (!astrolabeAwakened) continue;
        mote.mesh.position.y = mote.basePos.y + Math.sin(elapsed * 2.0 + mote.phase) * 0.45;
        mote.mesh.rotation.y += dt * 1.4;
      }
    };

    return {
      update(dt, state) {
        stepAnimations(dt, state.elapsed);
      },

      getStateSnapshot() {
        return {
          solarPreset: SOLAR_PRESETS[presetIndex].mood,
          directLitMirrors: mirrors.filter((m) => m.directLit).map((m) => m.spec.id),
          activeMirrors: mirrors.filter((m) => m.active).map((m) => m.spec.id),
          mirrorSteps: mirrors.map((m) => m.step),
          hiddenStepsRevealed,
          waterGatesOpened,
          astrolabeAwakened,
          photoResonanceTriggered,
          companionState: companion.getState()
        };
      },

      runHeadlessSelfTest() {
        const steps: string[] = [];

        // 1. Verify initial Dawn ('sunset') preset illuminates Mirror 1 only & blocks steps/gates
        applySolarPreset(0);
        mirrors[0].step = 6; // Aim West (-X) into West Parapet wall to verify real raycast occlusion
        evaluateOptics(false);
        const dawnLitM1Only = mirrors[0].directLit && !mirrors[1].directLit && !mirrors[2].directLit;
        const wallOcclusionWorked = mirrors[0].hitKind === 'wall' && mirrors[0].beamLength < 10.0;
        const preStepSupport = collision.sampleSupportHeight(6, 0, 0.2, 0.85, monasteryTerrainHeight);
        const preGateWestBlocked = collision.resolveHorizontalBlockers(-4, -8.5, -4, -10.0, 3.0).collided;
        const preGateEastBlocked = collision.resolveHorizontalBlockers(4, -8.5, 4, -10.0, 3.0).collided;
        steps.push(
          `Dawn preset: M1-only lit=${dawnLitM1Only}, wallOcclusion=${wallOcclusionWorked} (len=${mirrors[0].beamLength.toFixed(2)}m), stepsLocked=${preStepSupport.height === 0}, gatesBlocked=${preGateWestBlocked && preGateEastBlocked}`
        );

        // 2. Verify Twilight preset changes which mirrors receive direct sunlight (only M3 lit)
        applySolarPreset(2);
        evaluateOptics(false);
        const twilightLitM3Only = !mirrors[0].directLit && !mirrors[1].directLit && mirrors[2].directLit;
        steps.push(`Twilight preset direct sunlight switched to M3-only: ${twilightLitM3Only}`);

        // 3. Return to Dawn ('sunset') and rotate Mirror 1 to East (+X, step 2) to reveal hidden steps
        applySolarPreset(0);
        let guard1 = 0;
        while (mirrors[0].step !== mirrors[0].spec.targetStep && guard1 < 8) {
          rotateMirror(0, false);
          guard1++;
        }
        const postStepSupportMid = collision.sampleSupportHeight(6, 1, 1.5, 0.85, monasteryTerrainHeight);
        const postStepSupportTop = collision.sampleSupportHeight(6, -1.8, 2.5, 0.85, monasteryTerrainHeight);
        const stepsClimbable = hiddenStepsRevealed && postStepSupportMid.height > 1.2 && postStepSupportTop.height > 2.5;
        steps.push(
          `Mirror 1 aligned in ${guard1} turns: hiddenStepsRevealed=${hiddenStepsRevealed}, midY=${postStepSupportMid.height.toFixed(2)}, topY=${postStepSupportTop.height.toFixed(2)}`
        );

        // 4. Switch to Noon ('daytime') preset: M1 & M2 direct lit, M3 shaded until chained from M2
        applySolarPreset(1);
        evaluateOptics(false);
        const noonDirectM1M2 = mirrors[0].directLit && mirrors[1].directLit && !mirrors[2].directLit;
        steps.push(`Noon preset direct sunlight on M1 & M2 (M3 shaded): ${noonDirectM1M2}`);

        // 5. Chain Mirror 2 (+X -> Mirror 3) and Mirror 3 (NW -> Sanctuary Thermal Basin)
        let guard2 = 0;
        while (mirrors[1].step !== mirrors[1].spec.targetStep && guard2 < 8) {
          rotateMirror(1, false);
          guard2++;
        }
        const m3Chained = mirrors[2].chainedLit && mirrors[2].active;

        let guard3 = 0;
        while (mirrors[2].step !== mirrors[2].spec.targetStep && guard3 < 8) {
          rotateMirror(2, false);
          guard3++;
        }

        // Simulate 1.5s of easing animations
        for (let f = 0; f < 90; f++) {
          stepAnimations(1 / 60, f / 60);
        }

        const postGateWestBlocked = collision.resolveHorizontalBlockers(-4, -8.5, -4, -10.0, 3.0).collided;
        const postGateEastBlocked = collision.resolveHorizontalBlockers(4, -8.5, 4, -10.0, 3.0).collided;
        const gatesCleared = waterGatesOpened && !postGateWestBlocked && !postGateEastBlocked;
        steps.push(
          `Chained M2->M3 (chained=${m3Chained}) -> Sanctuary Basin: waterGatesOpened=${waterGatesOpened}, gatesCleared=${gatesCleared}, astrolabeAwakened=${astrolabeAwakened}`
        );

        // 6. Verify all scene coordinates remain finite
        let allFinite = true;
        root.traverse((o) => {
          if (
            !Number.isFinite(o.position.x) ||
            !Number.isFinite(o.position.y) ||
            !Number.isFinite(o.position.z)
          ) {
            allFinite = false;
          }
        });
        steps.push(`Verified finite scene transforms: ${allFinite}`);

        const passed =
          dawnLitM1Only &&
          wallOcclusionWorked &&
          preStepSupport.height === 0 &&
          preGateWestBlocked &&
          preGateEastBlocked &&
          twilightLitM3Only &&
          stepsClimbable &&
          noonDirectM1M2 &&
          m3Chained &&
          gatesCleared &&
          astrolabeAwakened &&
          allFinite;

        return {
          passed,
          steps,
          details: {
            dawnLitM1Only,
            wallOcclusionWorked,
            twilightLitM3Only,
            noonDirectM1M2,
            hiddenStepsRevealed,
            stepsClimbable,
            m3Chained,
            waterGatesOpened,
            gatesCleared,
            astrolabeAwakened,
            allFinite
          }
        };
      },

      dispose() {
        unsubPhoto();
        atmosphereHandle?.dispose();
      }
    };
  }
};

export default d18HeliodonMonastery;
