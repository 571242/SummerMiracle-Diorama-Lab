import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import { hasOpenModalDialog, shouldIgnoreShortcutEvent } from '../../engine/controls';
import {
  createBuoyantBodyState,
  createHydrologyChamber,
  stepBuoyantBody,
  type BuoyantBodyState,
  type HydrologyChamberState
} from '../../engine/hydrology';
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

const LOWER_WATER_Y = 0.2;
const UPPER_WATER_Y = 3.0;
const LOWER_QUAY_Y = 1.0;
const UPPER_QUAY_Y = 3.8;
const LOCK_SOUTH_Z = 8.0;
const LOCK_NORTH_Z = -6.0;
const LOCK_HALF_WIDTH = 3.2;

const RAIN_CANAL_COLORS = {
  graniteLight: 0x9aa6b2,
  graniteMid: 0x7b8894,
  graniteWet: 0x4b5763,
  limestoneCoping: 0xc8c4b8,
  brickWarm: 0xa65c4c,
  slateRoof: 0x4a5868,
  oakDark: 0x6e4f37,
  oakHull: 0x9c6e46,
  ironDark: 0x3b424c,
  brassWarm: 0xd4a854,
  canalWaterLower: 0x4a7b91,
  canalWaterChamber: 0x52889f,
  canalWaterUpper: 0x5b95ac,
  foamWhite: 0xe6f3f8,
  rainStreak: 0xcbe0ee,
  windowWarm: 0xffc978,
  beaconGold: 0xffe08a,
  lockRed: 0xd96b5c,
  unlockMint: 0x74c99b
} as const;

interface MiterGateVisual {
  group: THREE.Group;
  leftPivot: THREE.Group;
  rightPivot: THREE.Group;
  statusMat: THREE.MeshStandardMaterial;
  currentAngle: number;
}

function createMiterGatePair(ctx: DioramaContext, zPos: number, initialOpen = false): MiterGateVisual {
  const group = new THREE.Group();
  group.position.set(0, 0, zPos);

  const leafLength = 3.36;
  const leafHeight = 3.9;
  const leafThickness = 0.26;
  const oakMat = ctx.materials.toon(RAIN_CANAL_COLORS.oakDark);
  const ironMat = ctx.materials.matte(RAIN_CANAL_COLORS.ironDark);
  const beamMat = ctx.materials.toon(RAIN_CANAL_COLORS.oakHull);

  const buildLeaf = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * LOCK_HALF_WIDTH, 0, 0);

    // Leaf extends inward toward x=0 from the hinge pillar
    const inwardDir = -side;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(leafLength, leafHeight, leafThickness),
      oakMat
    );
    body.position.set(inwardDir * (leafLength * 0.5), leafHeight * 0.5, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    pivot.add(body);

    // Horizontal iron structural straps
    for (const strapY of [0.85, 2.0, 3.15]) {
      const strap = new THREE.Mesh(
        new THREE.BoxGeometry(leafLength + 0.04, 0.14, leafThickness + 0.06),
        ironMat
      );
      strap.position.set(inwardDir * (leafLength * 0.5), strapY, 0);
      pivot.add(strap);
    }

    // Top balance beam extending slightly back over the stone coping
    const balanceBeam = new THREE.Mesh(
      new THREE.BoxGeometry(leafLength + 1.35, 0.22, 0.22),
      beamMat
    );
    balanceBeam.position.set(inwardDir * (leafLength * 0.35), leafHeight + 0.14, 0);
    balanceBeam.castShadow = true;
    pivot.add(balanceBeam);

    // Vertical heel post at hinge
    const heelPost = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.24, leafHeight + 0.45, 10),
      ironMat
    );
    heelPost.position.set(0, (leafHeight + 0.45) * 0.5, 0);
    pivot.add(heelPost);

    return pivot;
  };

  const leftPivot = buildLeaf(-1);
  const rightPivot = buildLeaf(1);
  group.add(leftPivot, rightPivot);

  // Hydrostatic lock status lantern mounted on the west gate pier
  const statusPost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.1, 0.9, 8),
    ironMat
  );
  statusPost.position.set(-LOCK_HALF_WIDTH - 0.55, UPPER_QUAY_Y + 0.45, 0);
  const statusMat = ctx.materials.glow(RAIN_CANAL_COLORS.unlockMint, 1.0);
  const statusOrb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), statusMat);
  statusOrb.position.set(-LOCK_HALF_WIDTH - 0.55, UPPER_QUAY_Y + 1.0, 0);
  group.add(statusPost, statusOrb);

  const initialAngle = initialOpen ? 1.38 : 0.3;
  leftPivot.rotation.y = initialAngle;
  rightPivot.rotation.y = -initialAngle;

  return {
    group,
    leftPivot,
    rightPivot,
    statusMat,
    currentAngle: initialAngle
  };
}

function createSluicePaddleWheel(ctx: DioramaContext): {
  group: THREE.Group;
  wheel: THREE.Group;
  indicatorMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();

  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(1.15, 0.85, 1.15),
    ctx.materials.toon(RAIN_CANAL_COLORS.graniteLight)
  );
  plinth.position.y = 0.425;
  plinth.castShadow = true;
  plinth.receiveShadow = true;

  const gearBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.62, 0.55),
    ctx.materials.matte(RAIN_CANAL_COLORS.ironDark)
  );
  gearBox.position.y = 1.12;
  gearBox.castShadow = true;

  const rackStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.06, 1.55, 8),
    ctx.materials.matte(RAIN_CANAL_COLORS.ironDark)
  );
  rackStem.position.y = 0.95;

  const wheel = new THREE.Group();
  wheel.position.set(0.36, 1.18, 0);
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.38, 0.05, 8, 18),
    ctx.materials.toon(RAIN_CANAL_COLORS.brassWarm)
  );
  rim.rotation.y = Math.PI / 2;
  wheel.add(rim);

  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.72, 6),
      ctx.materials.toon(RAIN_CANAL_COLORS.brassWarm)
    );
    spoke.rotation.x = (i * Math.PI) / 4;
    wheel.add(spoke);
  }

  const indicatorMat = ctx.materials.glow(RAIN_CANAL_COLORS.lockRed, 0.6);
  const indicatorRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.68, 0.05, 8, 22),
    indicatorMat
  );
  indicatorRing.rotation.x = Math.PI / 2;
  indicatorRing.position.y = 0.06;

  group.add(plinth, gearBox, rackStem, wheel, indicatorRing);
  return { group, wheel, indicatorMat };
}

function createWoodenCanalSkiff(ctx: DioramaContext): {
  group: THREE.Group;
  leftOar: THREE.Group;
  rightOar: THREE.Group;
  bowLanternMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  const hullMat = ctx.materials.toon(RAIN_CANAL_COLORS.oakHull);
  const trimMat = ctx.materials.toon(RAIN_CANAL_COLORS.oakDark);
  const ironMat = ctx.materials.matte(RAIN_CANAL_COLORS.ironDark);

  // Flat-bottom canal skiff floor
  const keelDeck = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.16, 3.2), hullMat);
  keelDeck.position.y = 0.12;
  keelDeck.castShadow = true;
  keelDeck.receiveShadow = true;
  group.add(keelDeck);

  // Tapered bow (-Z) and stern (+Z) prows
  const bow = new THREE.Mesh(new THREE.ConeGeometry(0.86, 1.05, 4), hullMat);
  bow.rotation.x = -Math.PI / 2;
  bow.rotation.y = Math.PI / 4;
  bow.scale.set(1.05, 1, 0.45);
  bow.position.set(0, 0.28, -2.05);
  bow.castShadow = true;

  const stern = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.48, 0.22), trimMat);
  stern.position.set(0, 0.34, 1.66);
  stern.castShadow = true;

  // Port & starboard gunwales
  for (const sx of [-0.74, 0.74]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.46, 3.35), hullMat);
    side.position.set(sx, 0.34, 0);
    side.castShadow = true;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 3.4), trimMat);
    cap.position.set(sx, 0.59, 0);
    group.add(side, cap);
  }

  // Wooden thwart benches
  for (const tz of [-0.75, 0.45]) {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.08, 0.42), trimMat);
    seat.position.set(0, 0.38, tz);
    group.add(seat);
  }

  // Brass bow lantern
  const lanternPost = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.55, 8), ironMat);
  lanternPost.position.set(0, 0.65, -1.78);
  const bowLanternMat = ctx.materials.glow(RAIN_CANAL_COLORS.windowWarm, 1.25);
  const lanternGlass = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), bowLanternMat);
  lanternGlass.position.set(0, 0.94, -1.78);

  // Paired oars
  const buildOar = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.78, 0.56, -0.15);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.85, 6), trimMat);
    shaft.rotation.z = side * (Math.PI / 2 - 0.25);
    shaft.position.set(side * 0.62, -0.16, 0);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.16), hullMat);
    blade.position.set(side * 1.48, -0.38, 0);
    blade.rotation.z = side * -0.25;
    pivot.add(shaft, blade);
    return pivot;
  };

  const leftOar = buildOar(-1);
  const rightOar = buildOar(1);

  group.add(bow, stern, lanternPost, lanternGlass, leftOar, rightOar);
  return { group, leftOar, rightOar, bowLanternMat };
}

function createBrickLockKeeperCottage(ctx: DioramaContext): THREE.Group {
  const group = new THREE.Group();

  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(5.0, 0.5, 6.6),
    ctx.materials.toon(RAIN_CANAL_COLORS.graniteMid)
  );
  plinth.position.y = 0.25;
  plinth.receiveShadow = true;

  const walls = new THREE.Mesh(
    new THREE.BoxGeometry(4.6, 3.3, 6.2),
    ctx.materials.toon(RAIN_CANAL_COLORS.brickWarm)
  );
  walls.position.y = 2.15;
  walls.castShadow = true;
  walls.receiveShadow = true;

  // Pitched slate gable roof
  const roofLeft = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 0.22, 6.8),
    ctx.materials.toon(RAIN_CANAL_COLORS.slateRoof)
  );
  roofLeft.position.set(-1.2, 4.45, 0);
  roofLeft.rotation.z = 0.52;
  roofLeft.castShadow = true;

  const roofRight = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 0.22, 6.8),
    ctx.materials.toon(RAIN_CANAL_COLORS.slateRoof)
  );
  roofRight.position.set(1.2, 4.45, 0);
  roofRight.rotation.z = -0.52;
  roofRight.castShadow = true;

  // Gable end triangles tucked cleanly under the pitched slate roof
  const gableFill = new THREE.Mesh(
    new THREE.CylinderGeometry(2.15, 2.15, 6.05, 3),
    ctx.materials.toon(RAIN_CANAL_COLORS.brickWarm)
  );
  gableFill.rotation.x = Math.PI / 2;
  gableFill.scale.set(1.0, 1, 0.4);
  gableFill.position.set(0, 3.88, 0);

  // Brick chimney
  const chimney = new THREE.Mesh(
    new THREE.BoxGeometry(0.75, 1.85, 0.75),
    ctx.materials.toon(RAIN_CANAL_COLORS.graniteWet)
  );
  chimney.position.set(1.1, 5.15, -1.6);
  chimney.castShadow = true;

  // Warm glowing cottage windows facing the lock chamber (-X) and south wharf (+Z)
  const winGlowMat = ctx.materials.glow(RAIN_CANAL_COLORS.windowWarm, 1.35);
  const frameMat = ctx.materials.toon(RAIN_CANAL_COLORS.limestoneCoping);
  for (const wz of [-1.7, 1.5]) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.25, 1.25), frameMat);
    frame.position.set(-2.3, 2.3, wz);
    const pane = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.0, 1.0), winGlowMat);
    pane.position.set(-2.32, 2.3, wz);
    group.add(frame, pane);
  }
  const southWin = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.0, 0.16), winGlowMat);
  southWin.position.set(0, 2.3, 3.12);

  // Cozy oak front door facing the lock towpath (-X)
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 2.15, 1.15),
    ctx.materials.toon(RAIN_CANAL_COLORS.oakDark)
  );
  door.position.set(-2.3, 1.55, -0.1);

  const porchAwning = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 0.12, 1.65),
    ctx.materials.toon(RAIN_CANAL_COLORS.slateRoof)
  );
  porchAwning.position.set(-2.72, 2.75, -0.1);
  porchAwning.rotation.z = 0.24;

  group.add(plinth, walls, roofLeft, roofRight, gableFill, chimney, southWin, door, porchAwning);
  return group;
}

function createHarborBeacon(ctx: DioramaContext): {
  group: THREE.Group;
  lampMat: THREE.MeshStandardMaterial;
  beam: THREE.Mesh;
} {
  const group = new THREE.Group();

  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.88, 1.12, 1.1, 8),
    ctx.materials.toon(RAIN_CANAL_COLORS.graniteLight)
  );
  base.position.y = 0.55;
  base.castShadow = true;

  const column = new THREE.Mesh(
    new THREE.CylinderGeometry(0.54, 0.72, 2.2, 8),
    ctx.materials.toon(RAIN_CANAL_COLORS.limestoneCoping)
  );
  column.position.y = 2.2;
  column.castShadow = true;

  const lampMat = ctx.materials.glow(RAIN_CANAL_COLORS.beaconGold, 0.25);
  const lampCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 1), lampMat);
  lampCore.position.y = 3.55;

  const cap = new THREE.Mesh(
    new THREE.ConeGeometry(0.75, 0.75, 8),
    ctx.materials.toon(RAIN_CANAL_COLORS.slateRoof)
  );
  cap.position.y = 4.25;
  cap.castShadow = true;

  const beam = new THREE.Mesh(
    new THREE.ConeGeometry(1.4, 9.0, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: RAIN_CANAL_COLORS.beaconGold,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  beam.rotation.x = Math.PI / 2;
  beam.position.set(0, 3.55, 4.5);
  beam.visible = false;

  group.add(base, column, lampCore, cap, beam);
  return { group, lampMat, beam };
}

function createTimberBollard(ctx: DioramaContext): THREE.Group {
  const group = new THREE.Group();
  const post = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.22, 0.78, 10),
    ctx.materials.toon(RAIN_CANAL_COLORS.oakDark)
  );
  post.position.y = 0.39;
  post.castShadow = true;

  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.21, 0.2, 0.1, 10),
    ctx.materials.matte(RAIN_CANAL_COLORS.ironDark)
  );
  cap.position.y = 0.8;

  const rope = new THREE.Mesh(
    new THREE.TorusGeometry(0.22, 0.045, 6, 12),
    ctx.materials.toon(RAIN_CANAL_COLORS.limestoneCoping)
  );
  rope.rotation.x = Math.PI / 2;
  rope.position.y = 0.28;

  group.add(post, cap, rope);
  return group;
}

function createArchedSluiceCulvert(ctx: DioramaContext): {
  group: THREE.Group;
  foamPlume: THREE.Mesh;
} {
  const group = new THREE.Group();

  const recess = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 1.35, 1.6),
    ctx.materials.matte(0x1f2830)
  );
  recess.position.y = 0.68;

  const archTop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.88, 0.88, 0.52, 12, 1, false, 0, Math.PI),
    ctx.materials.toon(RAIN_CANAL_COLORS.limestoneCoping)
  );
  archTop.rotation.z = Math.PI / 2;
  archTop.rotation.x = Math.PI / 2;
  archTop.position.set(0.06, 1.15, 0);

  // Iron grate bars
  const barMat = ctx.materials.matte(RAIN_CANAL_COLORS.ironDark);
  for (const bz of [-0.45, 0, 0.45]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.3, 0.08), barMat);
    bar.position.set(0.18, 0.68, bz);
    group.add(bar);
  }

  // Animated water inflow foam plume
  const foamPlume = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.55, 1.8, 10),
    ctx.materials.toon(RAIN_CANAL_COLORS.foamWhite, { transparent: true, opacity: 0.78 })
  );
  foamPlume.rotation.z = -Math.PI / 2;
  foamPlume.position.set(1.0, 0.55, 0);
  foamPlume.visible = false;

  group.add(recess, archTop, foamPlume);
  return { group, foamPlume };
}

function createCanalRainSheet(): {
  group: THREE.Group;
  streaks: Array<{ mesh: THREE.Mesh; speed: number; minY: number; maxY: number }>;
} {
  const group = new THREE.Group();
  const streaks: Array<{ mesh: THREE.Mesh; speed: number; minY: number; maxY: number }> = [];
  const streakGeo = new THREE.BoxGeometry(0.025, 0.95, 0.025);
  const streakMat = new THREE.MeshBasicMaterial({
    color: RAIN_CANAL_COLORS.rainStreak,
    transparent: true,
    opacity: 0.32,
    depthWrite: false
  });

  // Deterministic pseudo-random distribution (no Math.random jitter across runs)
  const count = 90;
  for (let i = 0; i < count; i++) {
    const h1 = ((i * 73 + 19) % 100) / 100;
    const h2 = ((i * 41 + 37) % 100) / 100;
    const h3 = ((i * 29 + 11) % 100) / 100;
    const mesh = new THREE.Mesh(streakGeo, streakMat);
    mesh.position.set(-14 + h1 * 28, 2 + h3 * 12, -24 + h2 * 44);
    mesh.rotation.z = 0.09;
    group.add(mesh);
    streaks.push({
      mesh,
      speed: 9.5 + (i % 5) * 1.1,
      minY: 0.4,
      maxY: 14.5
    });
  }

  return { group, streaks };
}

const d14RainCanalLocks: DioramaModule = {
  meta: {
    id: 'd14_rain_canal_locks',
    title: 'D14 细雨运河与单级石砌船闸',
    subtitle: '共享水力学船闸引擎 × 人字受压闸门 × 浮力手划木舟 × AI 同伴守阀蓄水',
    theme: '阴雨海滨石砌运河 / 红砖闸守小屋暖窗光影',
    mechanics: [
      '静水压头与人字闸门受压自锁',
      '单级船闸充水抬升',
      '浮力手划木舟驾驶 (attachToVehicle)',
      'AI 同伴守持闸阀协作 (commandHold)',
      'CollisionWorld 动态闸门阻挡'
    ],
    tags: ['3D', 'hydrology', 'canal-lock', 'boat', 'buoyancy', 'companion-coop', 'rain'],
    inspirations: [
      'Britannica (Miter Gates Compression Mechanics)',
      'Sketchplanations (Canal Lock Equalization Cycle)',
      'Ghibli Coastal Canal Wharves (Overcast Stone + Warm Cottage Windows)'
    ],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [-6.0, LOWER_QUAY_Y, 15.0],
    spawnLookAt: [1.5, 2.4, 2.0],
    boundsRadius: 30
  },

  create(ctx: DioramaContext): DioramaInstance {
    const chamber = createHydrologyChamber({
      lowerHeadM: LOWER_WATER_Y,
      upperHeadM: UPPER_WATER_Y,
      initialHeadM: LOWER_WATER_Y,
      equalizationToleranceM: 0.08,
      fillRateMPerSec: 0.85,
      drainRateMPerSec: 0.85,
      initialDownstreamOpen: true,
      initialUpstreamOpen: false
    });

    // Deterministic terrain height sampler matching all stone quays, ramps, and canal basins
    const canalTerrainHeight = (x: number, z: number): number => {
      // North Harbor Beacon Pier (Y = 3.8m)
      if (z <= -21.0 && z >= -28.0 && Math.abs(x) <= 13.0) {
        return UPPER_QUAY_Y;
      }
      // Upper Market Quays (Y = 3.8m)
      if (z < LOCK_NORTH_Z && z > -21.0 && Math.abs(x) >= 3.8) {
        return UPPER_QUAY_Y;
      }
      // Lock Chamber Masonry Towpaths (Y = 3.8m)
      if (z >= LOCK_NORTH_Z && z <= LOCK_SOUTH_Z && Math.abs(x) >= LOCK_HALF_WIDTH) {
        return UPPER_QUAY_Y;
      }
      // West & East Stone Ramps connecting Lower Quay (1.0m) to Lock Towpath (3.8m)
      if (z > LOCK_SOUTH_Z && z <= 14.0 && ((x >= -8.0 && x <= -5.0) || (x >= 5.0 && x <= 8.0))) {
        const t = THREE.MathUtils.clamp((14.0 - z) / 6.0, 0, 1);
        return LOWER_QUAY_Y + t * (UPPER_QUAY_Y - LOWER_QUAY_Y);
      }
      // Lower Stone Wharves (Y = 1.0m)
      if (z > LOCK_SOUTH_Z && z <= 25.0 && Math.abs(x) >= 3.6) {
        return LOWER_QUAY_Y;
      }
      // Water channel fallback heights (so auditBlueprint & wading never fall into void)
      if (z < LOCK_NORTH_Z) {
        return UPPER_WATER_Y;
      }
      if (z <= LOCK_SOUTH_Z) {
        return chamber.getState().waterHeadM;
      }
      return LOWER_WATER_Y;
    };

    ctx.setTerrainHeightSampler(canalTerrainHeight);

    // Cool overcast coastal daylight atmosphere
    const atmosphereHandle = ctx.applyAtmosphere?.({
      mood: 'coastal',
      skyZenith: 0x5c738a,
      skyHorizon: 0xaabcc9,
      skyGround: 0x4c5d6b,
      fogColor: 0x9eb2c0,
      fogDensity: 0.0052,
      sunColor: 0xdde8f2,
      sunIntensity: 1.18,
      sunPosition: [36, 48, 28],
      hemiSkyColor: 0xa9c0d4,
      hemiGroundColor: 0x4f5c68,
      hemiIntensity: 0.88,
      exposure: 1.02
    });

    const rootGroup = new THREE.Group();
    rootGroup.name = 'd14_rain_canal_locks_root';
    ctx.scene.add(rootGroup);

    // Apply Godot-portable blueprint (skip hero custom items built procedurally below)
    const blueprint = blueprintData as unknown as DioramaBlueprint;
    ctx.applyBlueprint(blueprint, [
      'lock_keeper_cottage',
      'harbor_beacon_lantern',
      'downstream_miter_gate',
      'upstream_miter_gate',
      'upstream_sluice_wheel',
      'wooden_canal_skiff',
      'canal_rain_curtain',
      'west_towpath_ramp',
      'east_towpath_ramp'
    ]);

    // --- Grounded Stone Masonry Quays, Lock Chamber Walls & Canal Beds ---
    const masonryGroup = new THREE.Group();
    const graniteMat = ctx.materials.toon(RAIN_CANAL_COLORS.graniteMid);
    const wetBandMat = ctx.materials.toon(RAIN_CANAL_COLORS.graniteWet);
    const copingMat = ctx.materials.toon(RAIN_CANAL_COLORS.limestoneCoping);

    const addGroundedQuayBlock = (
      cx: number,
      cz: number,
      w: number,
      topY: number,
      d: number,
      baseY = -1.6
    ): void => {
      const totalH = topY - baseY;
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, totalH - 0.16, d), graniteMat);
      body.position.set(cx, baseY + (totalH - 0.16) * 0.5, cz);
      body.castShadow = true;
      body.receiveShadow = true;

      const coping = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.16, d + 0.08), copingMat);
      coping.position.set(cx, topY - 0.08, cz);
      coping.receiveShadow = true;

      const wetBand = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.48, d + 0.06), wetBandMat);
      wetBand.position.set(cx, Math.min(topY - 0.35, LOWER_WATER_Y + 0.2), cz);

      masonryGroup.add(body, coping, wetBand);
    };

    // Lower Wharves (West & East)
    addGroundedQuayBlock(-9.0, 16.0, 10.0, LOWER_QUAY_Y, 16.0);
    addGroundedQuayBlock(9.0, 16.0, 10.0, LOWER_QUAY_Y, 16.0);

    // Lock Chamber Masonry Walls (West & East)
    addGroundedQuayBlock(-7.6, 1.0, 8.8, UPPER_QUAY_Y, 14.0);
    addGroundedQuayBlock(7.6, 1.0, 8.8, UPPER_QUAY_Y, 14.0);

    // Upper Market Wharves (West, East & North Beacon Pier)
    addGroundedQuayBlock(-9.5, -14.0, 11.0, UPPER_QUAY_Y, 16.0);
    addGroundedQuayBlock(9.5, -14.0, 11.0, UPPER_QUAY_Y, 16.0);
    addGroundedQuayBlock(0.0, -24.5, 28.0, UPPER_QUAY_Y, 7.0);

    // Solid canal floor beds beneath lower basin, lock chamber, and upper basin
    const lowerBed = new THREE.Mesh(
      new THREE.BoxGeometry(36, 0.6, 36),
      ctx.materials.matte(0x36424c)
    );
    lowerBed.position.set(0, -1.5, 10);
    lowerBed.receiveShadow = true;

    const upperBed = new THREE.Mesh(
      new THREE.BoxGeometry(10, 2.8, 18),
      ctx.materials.matte(0x3e4d57)
    );
    upperBed.position.set(0, 0.2, -15);
    upperBed.receiveShadow = true;
    masonryGroup.add(lowerBed, upperBed);

    // Stepped stone ramps connecting lower quays (Y=1.0m) to lock towpaths (Y=3.8m)
    const buildStoneRamp = (cx: number): void => {
      const steps = 10;
      const stepD = 6.0 / steps;
      const rise = UPPER_QUAY_Y - LOWER_QUAY_Y;
      for (let i = 0; i < steps; i++) {
        const stepTop = LOWER_QUAY_Y + ((i + 1) / steps) * rise;
        const h = stepTop + 1.2;
        const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(3.0, h, stepD + 0.02), graniteMat);
        stepMesh.position.set(cx, -1.2 + h * 0.5, 14.0 - stepD * (i + 0.5));
        stepMesh.castShadow = true;
        stepMesh.receiveShadow = true;
        masonryGroup.add(stepMesh);
      }
    };
    buildStoneRamp(-6.5);
    buildStoneRamp(6.5);

    // Timber Mooring Bollards along both lower and upper stone edges
    const bollardPositions: Array<[number, number, number]> = [
      [-4.25, LOWER_QUAY_Y, 16.5],
      [-4.25, LOWER_QUAY_Y, 11.5],
      [4.25, LOWER_QUAY_Y, 16.5],
      [4.25, LOWER_QUAY_Y, 11.5],
      [-3.65, UPPER_QUAY_Y, 5.5],
      [-3.65, UPPER_QUAY_Y, -1.5],
      [3.65, UPPER_QUAY_Y, 5.5],
      [3.65, UPPER_QUAY_Y, -1.5],
      [-4.25, UPPER_QUAY_Y, -10.0],
      [-4.25, UPPER_QUAY_Y, -17.0],
      [4.25, UPPER_QUAY_Y, -10.0],
      [4.25, UPPER_QUAY_Y, -17.0]
    ];
    for (const [bx, by, bz] of bollardPositions) {
      const bollard = createTimberBollard(ctx);
      bollard.position.set(bx, by, bz);
      masonryGroup.add(bollard);
    }

    rootGroup.add(masonryGroup);

    // --- Arched Sluice Culverts inside Lock Chamber Walls ---
    const westCulvert = createArchedSluiceCulvert(ctx);
    westCulvert.group.position.set(-LOCK_HALF_WIDTH + 0.02, 0.35, -3.6);
    const eastCulvert = createArchedSluiceCulvert(ctx);
    eastCulvert.group.position.set(LOCK_HALF_WIDTH - 0.02, 0.35, -3.6);
    eastCulvert.group.rotation.y = Math.PI;
    rootGroup.add(westCulvert.group, eastCulvert.group);

    // --- Water Planes (Lower Coastal Basin, Dynamic Lock Chamber, Upper Market Basin) ---
    const lowerWaterMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(8.4, 22.0),
      ctx.materials.water(RAIN_CANAL_COLORS.canalWaterLower, 0.84)
    );
    lowerWaterMesh.rotation.x = -Math.PI / 2;
    lowerWaterMesh.position.set(0, LOWER_WATER_Y, 19.0);
    lowerWaterMesh.receiveShadow = true;

    const chamberWaterMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(LOCK_HALF_WIDTH * 2 + 0.1, LOCK_SOUTH_Z - LOCK_NORTH_Z + 0.2),
      ctx.materials.water(RAIN_CANAL_COLORS.canalWaterChamber, 0.86)
    );
    chamberWaterMesh.rotation.x = -Math.PI / 2;
    chamberWaterMesh.position.set(0, LOWER_WATER_Y, (LOCK_SOUTH_Z + LOCK_NORTH_Z) * 0.5);
    chamberWaterMesh.receiveShadow = true;

    const upperWaterMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(8.4, 16.2),
      ctx.materials.water(RAIN_CANAL_COLORS.canalWaterUpper, 0.84)
    );
    upperWaterMesh.rotation.x = -Math.PI / 2;
    upperWaterMesh.position.set(0, UPPER_WATER_Y, -14.0);
    upperWaterMesh.receiveShadow = true;

    // Subtle rain ripples on the water surface
    const rippleMat = new THREE.MeshBasicMaterial({
      color: RAIN_CANAL_COLORS.foamWhite,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ripples: Array<{ mesh: THREE.Mesh; phase: number; zone: 'lower' | 'chamber' | 'upper' }> = [];
    const rippleSpecs: Array<[number, number, 'lower' | 'chamber' | 'upper']> = [
      [-1.4, 15.0, 'lower'],
      [1.6, 11.2, 'lower'],
      [-0.8, 2.5, 'chamber'],
      [1.1, -2.0, 'chamber'],
      [-1.2, -11.5, 'upper'],
      [1.4, -16.5, 'upper']
    ];
    rippleSpecs.forEach(([rx, rz, zone], idx) => {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.26, 16), rippleMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(rx, zone === 'upper' ? UPPER_WATER_Y + 0.03 : LOWER_WATER_Y + 0.03, rz);
      rootGroup.add(ring);
      ripples.push({ mesh: ring, phase: idx * 0.63, zone });
    });

    rootGroup.add(lowerWaterMesh, chamberWaterMesh, upperWaterMesh);

    // --- Hero Procedural Structures ---
    const cottage = createBrickLockKeeperCottage(ctx);
    cottage.position.set(8.5, UPPER_QUAY_Y, 0.0);
    rootGroup.add(cottage);

    const harborBeacon = createHarborBeacon(ctx);
    harborBeacon.group.position.set(0.0, UPPER_QUAY_Y, -23.0);
    rootGroup.add(harborBeacon.group);

    const downstreamGateVisual = createMiterGatePair(ctx, LOCK_SOUTH_Z, true);
    const upstreamGateVisual = createMiterGatePair(ctx, LOCK_NORTH_Z, false);
    rootGroup.add(downstreamGateVisual.group, upstreamGateVisual.group);

    const sluiceWheelVisual = createSluicePaddleWheel(ctx);
    sluiceWheelVisual.group.position.set(-4.5, UPPER_QUAY_Y, -4.0);
    rootGroup.add(sluiceWheelVisual.group);

    const skiffVisual = createWoodenCanalSkiff(ctx);
    let skiffX = -1.0;
    let skiffZ = 13.0;
    let skiffYaw = 0; // 0 = facing North (-Z)
    let skiffSpeed = 0;
    let skiffTurnRate = 0;
    let buoyantState: BuoyantBodyState = createBuoyantBodyState(LOWER_WATER_Y - 0.08);
    skiffVisual.group.position.set(skiffX, buoyantState.y, skiffZ);
    rootGroup.add(skiffVisual.group);

    const rainSheet = createCanalRainSheet();
    rootGroup.add(rainSheet.group);

    // --- CollisionWorld Registration (Requirement 7) ---
    if (ctx.collision) {
      // Walkable decks & ramps
      ctx.collision.addWalkable({
        id: 'd14_lower_wharf_west',
        kind: 'box',
        center: [-9.0, 0, 16.0],
        size: [10.0, LOWER_QUAY_Y, 16.0]
      });
      ctx.collision.addWalkable({
        id: 'd14_lower_wharf_east',
        kind: 'box',
        center: [9.0, 0, 16.0],
        size: [10.0, LOWER_QUAY_Y, 16.0]
      });
      ctx.collision.addWalkable({
        id: 'd14_west_ramp',
        kind: 'ramp',
        rampAxis: '-z',
        center: [-6.5, LOWER_QUAY_Y, 11.0],
        size: [3.0, UPPER_QUAY_Y - LOWER_QUAY_Y, 6.0]
      });
      ctx.collision.addWalkable({
        id: 'd14_east_ramp',
        kind: 'ramp',
        rampAxis: '-z',
        center: [6.5, LOWER_QUAY_Y, 11.0],
        size: [3.0, UPPER_QUAY_Y - LOWER_QUAY_Y, 6.0]
      });
      ctx.collision.addWalkable({
        id: 'd14_lock_towpath_west',
        kind: 'box',
        center: [-7.6, 0, 1.0],
        size: [8.8, UPPER_QUAY_Y, 14.0]
      });
      ctx.collision.addWalkable({
        id: 'd14_lock_towpath_east',
        kind: 'box',
        center: [7.6, 0, 1.0],
        size: [8.8, UPPER_QUAY_Y, 14.0]
      });
      ctx.collision.addWalkable({
        id: 'd14_upper_wharf_west',
        kind: 'box',
        center: [-9.5, 0, -14.0],
        size: [11.0, UPPER_QUAY_Y, 16.0]
      });
      ctx.collision.addWalkable({
        id: 'd14_upper_wharf_east',
        kind: 'box',
        center: [9.5, 0, -14.0],
        size: [11.0, UPPER_QUAY_Y, 16.0]
      });
      ctx.collision.addWalkable({
        id: 'd14_north_beacon_pier',
        kind: 'box',
        center: [0.0, 0, -24.5],
        size: [28.0, UPPER_QUAY_Y, 7.0]
      });

      // Static architectural blockers (lock walls & brick cottage)
      ctx.collision.addBlocker({
        id: 'd14_cottage_blocker',
        center: [8.5, UPPER_QUAY_Y, 0.0],
        size: [4.8, 5.2, 6.4]
      });
      ctx.collision.addBlocker({
        id: 'd14_west_lock_wall_blocker',
        center: [-3.5, LOWER_WATER_Y, 1.0],
        size: [0.6, UPPER_QUAY_Y - LOWER_WATER_Y - 0.1, 14.0]
      });
      ctx.collision.addBlocker({
        id: 'd14_east_lock_wall_blocker',
        center: [3.5, LOWER_WATER_Y, 1.0],
        size: [0.6, UPPER_QUAY_Y - LOWER_WATER_Y - 0.1, 14.0]
      });

      // Dynamic Miter Gate Blockers (enabled when closed, disabled when open)
      ctx.collision.addBlocker({
        id: 'downstream_miter_gate_blocker',
        center: [0, LOWER_WATER_Y, LOCK_SOUTH_Z],
        size: [LOCK_HALF_WIDTH * 2, 4.0, 0.9],
        enabled: !chamber.getState().downstreamGateOpen
      });
      ctx.collision.addBlocker({
        id: 'upstream_miter_gate_blocker',
        center: [0, LOWER_WATER_Y, LOCK_NORTH_Z],
        size: [LOCK_HALF_WIDTH * 2, 4.0, 0.9],
        enabled: !chamber.getState().upstreamGateOpen
      });
    }

    // --- AI Companion (spawned beside player on West Lower Quay for direct ramp path to sluice wheel) ---
    const companion = ctx.createCompanion([-7.6, LOWER_QUAY_Y, 14.0]);
    const sluiceHoldTarget = new THREE.Vector3(-4.8, UPPER_QUAY_Y, -3.8);
    companion.say('细雨把石码头洗得好干净！我们先登上手划木舟，一起闯过这座单级船闸吧。', 5.0);

    // --- Gameplay State & Kishotenketsu Progression ---
    let isRidingSkiff = false;
    let autoCruiseTargetZ: number | null = null;
    let boardedSkiff = false;
    let sealedChamberWithSkiff = false;
    let companionOrderedHold = false;
    let chamberEqualized = false;
    let beaconLit = false;
    let announcedEqualized = false;
    let elapsedTotal = 0;

    // Keyboard state for manual boat piloting while riding (respects shortcuts & modal guards)
    const boatKeys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent): void => {
      if (!isRidingSkiff) return;
      if (hasOpenModalDialog() || shouldIgnoreShortcutEvent(e)) return;
      if (
        e.code === 'KeyW' ||
        e.code === 'KeyS' ||
        e.code === 'KeyA' ||
        e.code === 'KeyD' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight'
      ) {
        boatKeys.add(e.code);
        autoCruiseTargetZ = null;
      }
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      boatKeys.delete(e.code);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
    }

    const isSkiffInsideChamber = (): boolean =>
      skiffZ <= LOCK_SOUTH_Z - 1.1 && skiffZ >= LOCK_NORTH_Z + 1.1;

    const isSkiffInUpperBasin = (): boolean => skiffZ < LOCK_NORTH_Z - 0.8;

    const sampleWaterHeightAtZ = (z: number, state: HydrologyChamberState): number => {
      if (z > LOCK_SOUTH_Z) return LOWER_WATER_Y;
      if (z < LOCK_NORTH_Z) return UPPER_WATER_Y;
      return state.waterHeadM;
    };

    const syncObjectivesAndHud = (): void => {
      const s = chamber.getState();
      ctx.hud.setObjectives([
        {
          id: 'ki_board_skiff',
          label: '【起】漫步石砌码头并登上手划木舟 (attachToVehicle)',
          done: boardedSkiff
        },
        {
          id: 'sho_seal_chamber',
          label: '【承】驾舟驶入单级船闸室并关闭下游人字闸门',
          done: sealedChamberWithSkiff
        },
        {
          id: 'ten_equalize_lock',
          label: '【转】指派同伴守住上游闸阀 (commandHold) 蓄水齐平',
          done: chamberEqualized
        },
        {
          id: 'ketsu_upper_beacon',
          label: '【合】开启上游人字闸门驶入集市港池并点亮航标',
          done: beaconLit
        }
      ]);

      const badge = beaconLit
        ? '上游港湾航标已点亮 · 船闸通航完成'
        : `闸室水位 ${s.waterHeadM.toFixed(2)}m / ${UPPER_WATER_Y.toFixed(1)}m · ${
            s.upstreamGateLocked ? '上游人字闸受压锁定' : '上游人字闸已解锁'
          }`;
      ctx.hud.setStatusBadge(badge);

      const actions: CustomActionButton[] = [
        {
          id: 'act_board_skiff',
          label: isRidingSkiff ? '离船登岸 (Space)' : '登上手划木舟',
          hotkey: 'Digit1',
          active: isRidingSkiff,
          onClick: () => toggleBoardSkiff()
        },
        {
          id: 'act_cruise_skiff',
          label: isSkiffInsideChamber() ? '划向集市港池' : '划入船闸室',
          hotkey: 'Digit2',
          active: autoCruiseTargetZ !== null,
          onClick: () => startAutoCruise()
        },
        {
          id: 'act_downstream_gate',
          label: s.downstreamGateOpen ? '关闭下游人字闸' : '开启下游人字闸',
          hotkey: 'Digit3',
          active: !s.downstreamGateOpen,
          onClick: () => toggleDownstreamGate()
        },
        {
          id: 'act_companion_sluice',
          label: companion.getState() === 'hold' ? '释放同伴离开闸阀' : '同伴守阀蓄水',
          hotkey: 'Digit4',
          active: companion.getState() === 'hold',
          onClick: () => toggleCompanionSluiceHold()
        },
        {
          id: 'act_upstream_gate',
          label: s.upstreamGateOpen ? '关闭上游人字闸' : '开启上游人字闸',
          hotkey: 'Digit5',
          active: s.upstreamGateOpen,
          onClick: () => toggleUpstreamGate()
        }
      ];
      ctx.hud.setCustomActions(actions);
    };

    const toggleBoardSkiff = (): void => {
      if (isRidingSkiff) {
        isRidingSkiff = false;
        boatKeys.clear();
        autoCruiseTargetZ = null;
        ctx.detachFromVehicle?.();
        ctx.audio.playInteract();
        ctx.hud.showToast('已离船登岸。可随时按 1 或靠近木舟再次登船。', 2600);
        syncObjectivesAndHud();
        return;
      }

      isRidingSkiff = true;
      boardedSkiff = true;
      ctx.attachToVehicle?.({
        id: 'canal_skiff',
        object: skiffVisual.group,
        localOffset: [0, 0.36, 0.15],
        eyeHeight: 1.32,
        allowLook: true,
        onDismount: () => {
          isRidingSkiff = false;
          boatKeys.clear();
          autoCruiseTargetZ = null;
          syncObjectivesAndHud();
        }
      });
      ctx.audio.playChime(0);
      ctx.hud.showToast('已登上手划木舟！用 W/S/A/D 划行，或按 2 自动划入船闸室。', 3600);
      companion.say('稳稳坐好啦！把木舟划进前面的石砌船闸室，再关上下游人字闸门。', 4.5);
      syncObjectivesAndHud();
    };

    const startAutoCruise = (): void => {
      if (!isRidingSkiff) {
        toggleBoardSkiff();
      }
      const s = chamber.getState();
      if (skiffZ > LOCK_SOUTH_Z - 1.0) {
        if (!s.downstreamGateOpen) {
          ctx.hud.showToast('下游人字闸门已关闭，请先开启后再进闸。', 2600);
          return;
        }
        autoCruiseTargetZ = 1.0;
        ctx.hud.showToast('木舟正平稳划入单级船闸室……', 2400);
      } else if (isSkiffInsideChamber()) {
        if (!s.upstreamGateOpen) {
          ctx.hud.showToast('上游人字闸门尚未开启！请先闭下游闸并让同伴蓄水齐平。', 3200);
          return;
        }
        autoCruiseTargetZ = -15.5;
        ctx.hud.showToast('驶离船闸！正向着上游集市港池与航标灯塔前进！', 2800);
      } else {
        autoCruiseTargetZ = -18.5;
      }
      ctx.audio.playInteract();
      syncObjectivesAndHud();
    };

    const toggleDownstreamGate = (): void => {
      const current = chamber.getState();
      const targetOpen = !current.downstreamGateOpen;
      if (!targetOpen && Math.abs(skiffZ - LOCK_SOUTH_Z) < 2.2) {
        ctx.hud.showToast('木舟正停在下游闸门门叶之间，请向前划入闸室后再关闸！', 2800);
        return;
      }
      const res = chamber.trySetDownstreamGate(targetOpen);
      if (!res.ok) {
        ctx.audio.playInteract();
        ctx.hud.showToast(
          `下游人字闸门受静水压力自锁（水位差 ${res.headDifferenceM.toFixed(2)}m），无法强行开启！`,
          3400
        );
        return;
      }

      ctx.collision?.setBlockerEnabled('downstream_miter_gate_blocker', !res.open);
      ctx.audio.playChime(1);
      if (!res.open) {
        if (isSkiffInsideChamber()) {
          sealedChamberWithSkiff = true;
          companion.say('下游人字闸门密闭好了！现在交给我去守住西岸的上游闸阀手轮吧！', 4.8);
        }
        ctx.hud.showToast('下游人字闸门已合拢成上游 V 形，闸室形成密闭水池。', 3000);
      } else {
        ctx.hud.showToast('下游人字闸门已敞开，通向下游港池。', 2600);
      }
      syncObjectivesAndHud();
    };

    const toggleCompanionSluiceHold = (): void => {
      if (companion.getState() === 'hold') {
        chamber.setUpstreamSluice(false);
        companion.release?.('follow', '我先松开闸阀回到你身边啦。');
        ctx.audio.playInteract();
        syncObjectivesAndHud();
        return;
      }

      companionOrderedHold = true;
      companion.commandHold?.(
        sluiceHoldTarget,
        '明白！我去西岸守住上游输水闸阀手轮，你稳在闸室里等水位涌升！'
      );
      ctx.audio.playChime(2);
      ctx.hud.showToast('已指派同伴 (commandHold) 前往西岸守持上游闸阀手轮！', 3400);
      syncObjectivesAndHud();
    };

    const toggleUpstreamGate = (): void => {
      const current = chamber.getState();
      const targetOpen = !current.upstreamGateOpen;
      if (!targetOpen && Math.abs(skiffZ - LOCK_NORTH_Z) < 2.2) {
        ctx.hud.showToast('木舟正位于上游闸门之间，请驶离闸口后再关闸！', 2800);
        return;
      }
      const res = chamber.trySetUpstreamGate(targetOpen);
      if (!res.ok) {
        ctx.audio.playInteract();
        ctx.hud.showToast(
          `上游人字闸门受压自锁！当前水位差 ${res.headDifferenceM.toFixed(2)}m，需蓄水齐平至 3.0m 方可开启。`,
          3600
        );
        companion.say('水压把 V 形人字闸门顶得死死的，必须先关好下游闸再蓄水齐平！', 4.5);
        return;
      }

      ctx.collision?.setBlockerEnabled('upstream_miter_gate_blocker', !res.open);
      ctx.audio.playChime(3);
      if (res.open) {
        chamber.setUpstreamSluice(false);
        if (companion.getState() === 'hold') {
          companion.release?.('celebrate', '水位齐平、上游人字闸门打开啦！快划进集市港池点亮航标吧！');
        }
        ctx.hud.showToast('上游人字闸门顺利敞开！现在可以划船进入上游集市港池！', 3400);
      } else {
        ctx.hud.showToast('上游人字闸门已关闭。', 2400);
      }
      syncObjectivesAndHud();
    };

    const activateHarborBeacon = (): void => {
      if (beaconLit) {
        ctx.hud.showToast('上游港湾航标已点亮，细雨运河通航顺利！', 2600);
        return;
      }
      beaconLit = true;
      harborBeacon.lampMat.emissiveIntensity = 1.9;
      harborBeacon.beam.visible = true;
      ctx.audio.playAwakenChord();
      companion.setState('celebrate');
      companion.say('航标灯亮起来了！细雨里的整座石砌运河港湾都被暖光照亮啦！', 5.5);
      ctx.hud.showToast('✨ 上游港湾航标已点亮！单级船闸通航全流程完成！', 4500);
      syncObjectivesAndHud();
    };

    // --- Register Interactables ---
    ctx.registerInteractable({
      id: 'board_skiff',
      label: '登上手划浮力木舟',
      object: skiffVisual.group,
      radius: 5.5,
      hint: '按 E 登船驾驶木舟（或按快捷键 1）',
      onInteract: () => toggleBoardSkiff()
    });

    ctx.registerInteractable({
      id: 'downstream_miter_gate',
      label: '下游人字闸门绞盘',
      object: downstreamGateVisual.group,
      radius: 8.5,
      hint: '按 E 合拢/开启下游人字闸门（尖端指向上游）',
      onInteract: () => toggleDownstreamGate()
    });

    ctx.registerInteractable({
      id: 'upstream_sluice_wheel',
      label: '上游输水闸阀手轮（同伴协作）',
      object: sluiceWheelVisual.group,
      radius: 9.5,
      hint: '按 E 指派同伴 commandHold 守持手轮并开启拱形涵洞蓄水',
      onInteract: () => toggleCompanionSluiceHold()
    });

    ctx.registerInteractable({
      id: 'upstream_miter_gate',
      label: '上游人字闸门绞盘',
      object: upstreamGateVisual.group,
      radius: 8.5,
      hint: '按 E 开启/关闭上游人字闸门（需水位齐平解锁）',
      onInteract: () => toggleUpstreamGate()
    });

    ctx.registerInteractable({
      id: 'harbor_beacon',
      label: '点亮上游港湾航标灯塔',
      object: harborBeacon.group,
      radius: 9.0,
      hint: '驶入上游集市港池后按 E 点亮航标完成通航',
      onInteract: () => activateHarborBeacon()
    });

    ctx.hud.setHint(
      '细雨运河船闸：靠近木舟按 E 登船 → 驶入闸室关下游闸 → 指派同伴守持上游闸阀蓄水 → 齐平后开上游闸点亮航标。'
    );
    ctx.audio.startAmbience('waves');
    syncObjectivesAndHud();

    // --- Per-Frame Simulation ---
    const stepSimulation = (dt: number, state: RuntimeState): void => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      elapsedTotal += safeDt;

      // 1. Companion sluice holding -> drives upstream sluice valve
      const companionHolding =
        companion.getState() === 'hold' && (companion.isAtTarget?.(1.35) ?? companionOrderedHold);
      chamber.setUpstreamSluice(companionHolding);

      // 2. Integrate hydrology chamber water level
      const hydro = chamber.step(safeDt);

      // Check equalization milestone
      if (hydro.equalizedToUpper && !hydro.downstreamGateOpen && !chamberEqualized) {
        chamberEqualized = true;
        if (!announcedEqualized) {
          announcedEqualized = true;
          ctx.audio.playChime(2);
          ctx.hud.showToast('闸室水位已与上游 3.0m 齐平！上游人字闸门解除水压锁定！', 3800);
          companion.say('水位齐平啦！上游人字闸门已经解锁，快按 5 或按 E 开闸驶入集市港池！', 5.0);
        }
        syncObjectivesAndHud();
      }

      // 3. Update chamber water plane & sluice culvert foam VFX
      chamberWaterMesh.position.y = hydro.waterHeadM;
      const surgeActive = hydro.turbulence > 0.08;
      westCulvert.foamPlume.visible = surgeActive;
      eastCulvert.foamPlume.visible = surgeActive;
      if (surgeActive) {
        const pulse = 0.85 + Math.sin(elapsedTotal * 14.0) * 0.18;
        westCulvert.foamPlume.scale.set(pulse, hydro.turbulence * 1.15, pulse);
        eastCulvert.foamPlume.scale.set(pulse, hydro.turbulence * 1.15, pulse);
        sluiceWheelVisual.wheel.rotation.x += safeDt * 3.8;
      }

      // Update sluice indicator color
      sluiceWheelVisual.indicatorMat.color.setHex(
        companionHolding ? RAIN_CANAL_COLORS.unlockMint : RAIN_CANAL_COLORS.lockRed
      );
      sluiceWheelVisual.indicatorMat.emissive.setHex(
        companionHolding ? RAIN_CANAL_COLORS.unlockMint : RAIN_CANAL_COLORS.lockRed
      );

      // 4. Animate V-shaped miter gates (closed = V pointing upstream -Z at ±0.30 rad; open = tucked at ±1.38 rad)
      const updateGateVisual = (visual: MiterGateVisual, open: boolean, locked: boolean): void => {
        const targetAngle = open ? 1.38 : 0.3;
        visual.currentAngle = THREE.MathUtils.lerp(
          visual.currentAngle,
          targetAngle,
          Math.min(1, safeDt * 4.2)
        );
        // Left leaf hinge at -X rotates +angle to point upstream (-Z); right leaf rotates -angle
        visual.leftPivot.rotation.y = visual.currentAngle;
        visual.rightPivot.rotation.y = -visual.currentAngle;

        const statusColor = open || !locked ? RAIN_CANAL_COLORS.unlockMint : RAIN_CANAL_COLORS.lockRed;
        visual.statusMat.color.setHex(statusColor);
        visual.statusMat.emissive.setHex(statusColor);
      };
      updateGateVisual(downstreamGateVisual, hydro.downstreamGateOpen, hydro.downstreamGateLocked);
      updateGateVisual(upstreamGateVisual, hydro.upstreamGateOpen, hydro.upstreamGateLocked);

      // 5. Skiff piloting (manual WASD while riding OR smooth auto-cruise)
      let throttle = 0;
      let steer = 0;
      if (isRidingSkiff) {
        if (boatKeys.has('KeyW') || boatKeys.has('ArrowUp')) throttle += 1;
        if (boatKeys.has('KeyS') || boatKeys.has('ArrowDown')) throttle -= 1;
        if (boatKeys.has('KeyA') || boatKeys.has('ArrowLeft')) steer += 1;
        if (boatKeys.has('KeyD') || boatKeys.has('ArrowRight')) steer -= 1;
      }

      if (autoCruiseTargetZ !== null) {
        const dz = autoCruiseTargetZ - skiffZ;
        if (Math.abs(dz) < 0.35) {
          autoCruiseTargetZ = null;
          if (isSkiffInsideChamber() && !sealedChamberWithSkiff) {
            ctx.hud.showToast('木舟已稳停在船闸室内！请按 3 关闭下游人字闸门。', 3400);
          } else if (isSkiffInUpperBasin() && !beaconLit) {
            ctx.hud.showToast('已抵达上游集市港池！靠近北端航标按 E 点亮灯塔！', 3400);
          }
          syncObjectivesAndHud();
        } else {
          // Gently steer back to canal centerline X=0 and north heading yaw=0
          skiffX = THREE.MathUtils.lerp(skiffX, 0, Math.min(1, safeDt * 2.5));
          skiffYaw = THREE.MathUtils.lerp(skiffYaw, 0, Math.min(1, safeDt * 3.0));
          throttle = dz < 0 ? 1 : -1;
        }
      }

      skiffTurnRate = THREE.MathUtils.lerp(skiffTurnRate, steer * 1.15, Math.min(1, safeDt * 6));
      skiffYaw += skiffTurnRate * safeDt;
      const desiredSpeed = throttle * 3.6;
      skiffSpeed = THREE.MathUtils.lerp(skiffSpeed, desiredSpeed, Math.min(1, safeDt * 3.5));

      const nextX = skiffX - Math.sin(skiffYaw) * skiffSpeed * safeDt;
      const nextZ = skiffZ - Math.cos(skiffYaw) * skiffSpeed * safeDt;

      // Enforce canal masonry walls and closed miter gates on skiff movement
      const halfChannel =
        nextZ >= LOCK_NORTH_Z && nextZ <= LOCK_SOUTH_Z ? LOCK_HALF_WIDTH - 1.05 : 2.65;
      skiffX = THREE.MathUtils.clamp(nextX, -halfChannel, halfChannel);

      let minZ = -19.5;
      let maxZ = 21.0;
      if (!hydro.downstreamGateOpen) {
        if (skiffZ < LOCK_SOUTH_Z) {
          maxZ = Math.min(maxZ, LOCK_SOUTH_Z - 2.15);
        } else {
          minZ = Math.max(minZ, LOCK_SOUTH_Z + 2.15);
        }
      }
      if (!hydro.upstreamGateOpen) {
        if (skiffZ > LOCK_NORTH_Z) {
          minZ = Math.max(minZ, LOCK_NORTH_Z + 2.15);
        } else {
          maxZ = Math.min(maxZ, LOCK_NORTH_Z - 2.15);
        }
      }
      skiffZ = THREE.MathUtils.clamp(nextZ, minZ, maxZ);

      // 6. Step spring-damped buoyancy from src/engine/hydrology.ts
      const localWaterY = sampleWaterHeightAtZ(skiffZ, hydro);
      const localTurb = isSkiffInsideChamber() ? hydro.turbulence : 0.08;
      buoyantState = stepBuoyantBody(
        buoyantState,
        {
          waterHeightM: localWaterY,
          turbulence: localTurb,
          timeSec: state.elapsed,
          forwardSpeed: skiffSpeed,
          turnRate: skiffTurnRate
        },
        safeDt,
        { draftOffsetM: 0.08 }
      );

      skiffVisual.group.position.set(skiffX, buoyantState.y, skiffZ);
      skiffVisual.group.rotation.set(buoyantState.pitch, skiffYaw, buoyantState.roll);

      // Animate rowing oars when moving
      const rowEffort = Math.min(1, Math.abs(skiffSpeed) / 2.2);
      const rowSwing = Math.sin(elapsedTotal * 5.4) * 0.48 * rowEffort;
      const rowDip = Math.cos(elapsedTotal * 5.4) * 0.22 * rowEffort;
      skiffVisual.leftOar.rotation.y = rowSwing;
      skiffVisual.leftOar.rotation.z = rowDip;
      skiffVisual.rightOar.rotation.y = -rowSwing;
      skiffVisual.rightOar.rotation.z = -rowDip;

      // 7. Animate rain curtain, water ripples, and harbor beacon beam
      for (const s of rainSheet.streaks) {
        s.mesh.position.y -= s.speed * safeDt;
        if (s.mesh.position.y < s.minY) {
          s.mesh.position.y = s.maxY;
        }
      }

      for (const r of ripples) {
        const cycle = (elapsedTotal * 0.75 + r.phase) % 1;
        const scale = 0.4 + cycle * 2.2;
        r.mesh.scale.set(scale, scale, 1);
        r.mesh.position.y =
          r.zone === 'upper'
            ? UPPER_WATER_Y + 0.03
            : r.zone === 'chamber'
              ? hydro.waterHeadM + 0.03
              : LOWER_WATER_Y + 0.03;
      }

      if (beaconLit) {
        harborBeacon.beam.rotation.y = Math.sin(elapsedTotal * 0.65) * 0.55;
      }
    };

    const runHeadlessSelfTest = (): SelfTestResult => {
      const steps: string[] = [];

      // Reset to deterministic initial state
      chamber.reset();
      skiffX = -1.0;
      skiffZ = 13.0;
      skiffYaw = 0;
      skiffSpeed = 0;
      buoyantState = createBuoyantBodyState(LOWER_WATER_Y - 0.08);
      boardedSkiff = false;
      sealedChamberWithSkiff = false;
      companionOrderedHold = false;
      chamberEqualized = false;
      beaconLit = false;
      announcedEqualized = false;

      // Step 1 (Ki): Board the buoyant wooden skiff via attachToVehicle
      toggleBoardSkiff();
      steps.push(`Ki: Boarded wooden skiff (riding=${isRidingSkiff})`);

      // Verify upstream miter gate is pressure-locked before equalization
      const lockedAttempt = chamber.trySetUpstreamGate(true);
      if (lockedAttempt.ok || lockedAttempt.reason !== 'pressure_locked') {
        return {
          passed: false,
          steps: [...steps, 'FAIL: Upstream miter gate should be pressure-locked at unequal head']
        };
      }
      steps.push(
        `Verified upstream miter gate pressure-locked (headDiff=${lockedAttempt.headDifferenceM.toFixed(2)}m)`
      );

      // Step 2 (Sho): Pilot skiff into single lock chamber & seal downstream miter gate
      skiffZ = 1.0;
      toggleDownstreamGate();
      steps.push(
        `Sho: Skiff inside lock chamber (z=${skiffZ.toFixed(1)}) and downstream miter gate sealed`
      );

      // Step 3 (Ten): Command companion via commandHold to hold upstream sluice wheel & equalize
      toggleCompanionSluiceHold();
      // Place companion at sluice wheel for deterministic headless simulation
      companion.root.position.copy(sluiceHoldTarget);
      const mockState: RuntimeState = {
        elapsed: 0,
        cameraMode: 'first-person',
        playerPosition: new THREE.Vector3(skiffX, buoyantState.y + 1.4, skiffZ),
        playerForward: new THREE.Vector3(0, 0, -1),
        playerSpeed: 0,
        idleSeconds: 0
      };
      for (let i = 0; i < 360; i++) {
        mockState.elapsed = i / 60;
        companion.update(1 / 60, mockState);
        stepSimulation(1 / 60, mockState);
      }

      const afterFill = chamber.getState();
      if (!afterFill.equalizedToUpper || afterFill.upstreamGateLocked) {
        return {
          passed: false,
          steps: [
            ...steps,
            `FAIL: Chamber failed to equalize (head=${afterFill.waterHeadM.toFixed(2)}m)`
          ]
        };
      }
      if (buoyantState.y < UPPER_WATER_Y - 0.35) {
        return {
          passed: false,
          steps: [
            ...steps,
            `FAIL: Buoyant skiff did not lift with chamber water (skiffY=${buoyantState.y.toFixed(2)}m)`
          ]
        };
      }
      steps.push(
        `Ten: Companion held sluice wheel; water equalized to ${afterFill.waterHeadM.toFixed(2)}m and skiff lifted to Y=${buoyantState.y.toFixed(2)}m`
      );

      // Step 4 (Ketsu): Open equalized upstream miter gate, sail into upper market basin & light harbor beacon
      toggleUpstreamGate();
      if (!chamber.getState().upstreamGateOpen) {
        return {
          passed: false,
          steps: [...steps, 'FAIL: Equalized upstream miter gate failed to open']
        };
      }
      skiffZ = -16.0;
      stepSimulation(1 / 60, { ...mockState, elapsed: 7.0 });
      activateHarborBeacon();

      const passed =
        boardedSkiff &&
        sealedChamberWithSkiff &&
        chamberEqualized &&
        chamber.getState().upstreamGateOpen &&
        isSkiffInUpperBasin() &&
        beaconLit;

      steps.push(
        `Ketsu: Sailed into upper basin (z=${skiffZ.toFixed(1)}) and lit harbor beacon (passed=${passed})`
      );

      return {
        passed,
        steps,
        details: {
          waterHeadM: Number(chamber.getState().waterHeadM.toFixed(2)),
          skiffY: Number(buoyantState.y.toFixed(2)),
          upstreamGateOpen: chamber.getState().upstreamGateOpen,
          beaconLit
        }
      };
    };

    return {
      update(dt: number, state: RuntimeState) {
        stepSimulation(dt, state);
      },
      getStateSnapshot() {
        const s = chamber.getState();
        return {
          waterHeadM: Number(s.waterHeadM.toFixed(2)),
          downstreamGateOpen: s.downstreamGateOpen,
          upstreamGateOpen: s.upstreamGateOpen,
          upstreamGateLocked: s.upstreamGateLocked,
          companionState: companion.getState(),
          isRidingSkiff,
          skiffZ: Number(skiffZ.toFixed(2)),
          skiffY: Number(buoyantState.y.toFixed(2)),
          beaconLit
        };
      },
      runHeadlessSelfTest,
      dispose() {
        if (typeof window !== 'undefined') {
          window.removeEventListener('keydown', onKeyDown);
          window.removeEventListener('keyup', onKeyUp);
        }
        boatKeys.clear();
        if (isRidingSkiff) {
          isRidingSkiff = false;
          ctx.detachFromVehicle?.();
        }
        ctx.hud.setCustomActions([]);
        ctx.unregisterInteractable('board_skiff');
        ctx.unregisterInteractable('downstream_miter_gate');
        ctx.unregisterInteractable('upstream_sluice_wheel');
        ctx.unregisterInteractable('upstream_miter_gate');
        ctx.unregisterInteractable('harbor_beacon');
        atmosphereHandle?.dispose();
        if (rootGroup.parent) {
          rootGroup.parent.remove(rootGroup);
        }
        disposeObjectTree(rootGroup);
      }
    };
  }
};

export default d14RainCanalLocks;
