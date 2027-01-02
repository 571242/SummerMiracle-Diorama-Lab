import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import type { DioramaContext, DioramaInstance, DioramaModule } from '../../engine/types';
import blueprintData from './blueprint.json';

interface BridgeSlabEntry {
  mesh: THREE.Group;
  slabMat: THREE.MeshToonMaterial;
  z: number;
  targetY: number;
  dormantY: number;
  phase: number;
}

interface AqueductWing {
  side: 'west' | 'east';
  sign: -1 | 1;
  gateId: string;
  updraftId: string;
  label: string;
  pedestalPos: THREE.Vector3;
  updraftCenter: THREE.Vector3;
  crystal: THREE.Mesh;
  crystalMat: THREE.MeshStandardMaterial;
  waterMesh: THREE.Mesh;
  waterMat: THREE.MeshStandardMaterial;
  waterRipples: THREE.Mesh[];
  waterShimmerStrips: THREE.Mesh[];
  waterfallMesh: THREE.Mesh;
  waterfallMat: THREE.MeshStandardMaterial;
  waterfallFoamBands: THREE.Mesh[];
  waterfallSplashSheets: THREE.Mesh[];
  mistRing: THREE.Mesh;
  updraftMistRings: THREE.Mesh[];
  open: boolean;
  flowLevel: number;
}

const BRIDGE_SLAB_SPECS: Array<{ z: number; targetY: number }> = [
  { z: 8, targetY: 0.8 },
  { z: 6, targetY: 1.8 },
  { z: 4, targetY: 2.8 },
  { z: 2, targetY: 3.8 },
  { z: 0, targetY: 4.8 },
  { z: -2, targetY: 5.8 },
  { z: -4, targetY: 6.8 },
  { z: -6, targetY: 7.6 }
];

const d05SkyCourtyard: DioramaModule = {
  meta: {
    id: 'd05_sky_courtyard',
    title: 'D05 积雨云空中庭院',
    subtitle: '东西双闸引流 × 悬空丝带瀑布 × 升起浮石桥直抵天球祭坛',
    theme: '浮空水渠 / 双闸引流 × 垂直箱庭',
    mechanics: ['东西双水渠闸门联动', '高架水道与悬空瀑布激活', '中央浮石桥平滑升起', '天球仪唤醒昼空光影'],
    tags: ['3D', 'floating-aqueduct', 'verticality', 'waterfalls', 'bridge', 'companion'],
    inspirations: ['Monument Valley (浮空水渠)', 'The Last Guardian (云端石拱)', 'Journey (12m 垂直地标引导)'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 17],
    spawnLookAt: [0, 9.5, -10],
    boundsRadius: 28
  },

  create(ctx: DioramaContext): DioramaInstance {
    let westGateOpen = false;
    let eastGateOpen = false;
    let bridgeRaised = false;
    let bridgeProgress = 0;
    let altarAwakened = false;

    // Terrain height sampler covering spawn cloud, stair wings, flanking gate islands,
    // aqueduct walkways, raised central bridge deck, and elevated celestial altar.
    const skyCourtyardHeight = (x: number, z: number): number => {
      // Lower spawn cumulus terrace & south plaza fork (Y = 0.0)
      if (Math.abs(x) <= 5.2 && z >= 9.0 && z <= 20.5) {
        return 0;
      }

      // Central celestial altar island & rear column overlook (Y = 8.0)
      if (Math.abs(x) <= 8.5 && z <= -7.2 && z >= -19.5) {
        return 8.0;
      }

      // Central rising stone bridge deck (X in [-2.0, 2.0], Z in [-7.2, 9.0])
      if (Math.abs(x) <= 2.0 && z > -7.2 && z < 9.0) {
        if (bridgeRaised || bridgeProgress > 0.65) {
          const t = THREE.MathUtils.clamp((9.0 - z) / (9.0 - -7.2), 0, 1);
          return t * 8.0 * Math.max(bridgeProgress, bridgeRaised ? 1 : 0);
        }
        return -2.4;
      }

      // West & East flanking gate islands (centered at [±10, -2], 6m x 6m + lantern rim -> Y = 4.0)
      if (Math.abs(Math.abs(x) - 10) <= 3.6 && z >= -5.6 && z <= 1.6) {
        return 4.0;
      }

      // West & East aqueduct arch tops & channels (Y = 10.0)
      if (Math.abs(Math.abs(x) - 8.5) <= 4.5 && z >= -11.5 && z <= -5.6) {
        return 10.0;
      }

      // West & East ascending stair wings (connecting plaza fork [±2, 10] -> gate islands [±10, 2])
      const absX = Math.abs(x);
      if (absX >= 2.2 && absX <= 12.2 && z >= 1.0 && z <= 10.2) {
        // Diagonal corridor centered along x ≈ 2 + (10 - z)
        const expectedAbsX = 2.0 + (10.0 - z);
        if (Math.abs(absX - expectedAbsX) <= 2.8) {
          const t = THREE.MathUtils.clamp((10.0 - z) / 8.0, 0, 1);
          return t * 4.0;
        }
      }

      // Fallback lower cloud sea floor
      return 0;
    };

    ctx.setTerrainHeightSampler(skyCourtyardHeight);

    // Enable optional Space-key gliding across upper gaps and waterfall updrafts
    ctx.setGlideConfig?.({
      enabled: true,
      maxFallSpeed: 2.6,
      horizontalSpeed: 7.2,
      updraftBoost: 1.2
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    // Register full Godot-aligned blueprint (all 11 kit_d05_sky_courtyard footprints, zero custom assets)
    ctx.setBlueprint(blueprintData as unknown as DioramaBlueprint);
    ctx.registerBlueprintColliders?.(blueprintData as unknown as DioramaBlueprint);

    // Sky & atmospheric lighting (cool sunlit clouds initially, golden zenith on altar awakening)
    const atmosphere = ctx.applyAtmosphere?.(
      {
        mood: 'daytime',
        skyZenith: 0x5ea6e4,
        skyHorizon: 0x90c8f0,
        skyGround: 0xd8eaf8,
        fogColor: 0xdff1fc,
        fogDensity: 0.0068,
        sunColor: 0xfff4d8,
        sunIntensity: 1.45,
        sunPosition: [18, 32, 16],
        hemiSkyColor: 0xeef8ff,
        hemiGroundColor: 0x7e88b2,
        hemiIntensity: 1.05
      },
      {
        shadowFrustumExtent: 28,
        practicalLights: [
          { position: [0, 10.5, -12], color: ctx.palette.lampWarm, intensity: 1.6, distance: 14 },
          { position: [-10, 5.8, -2], color: ctx.palette.lampWarm, intensity: 1.1, distance: 9 },
          { position: [10, 5.8, -2], color: ctx.palette.lampWarm, intensity: 1.1, distance: 9 }
        ]
      }
    );

    const stoneLightMat = ctx.materials.toon(ctx.palette.wallCream, { surface: 'stone' });
    const stoneTrimMat = ctx.materials.toon(ctx.palette.linenWhite, { surface: 'stone' });
    const ruinShadeMat = ctx.materials.toon(ctx.palette.shadowSoft, { surface: 'stone' });
    const cloudMat = ctx.materials.toon(0xf8fbff);
    const cloudUnderMat = ctx.materials.toon(0xdbe8f8);
    const goldMat = ctx.materials.toon(ctx.palette.butterYellow);

    // Helper: stylized cumulus platform (matching cumulus_platform_a / cumulus_platform_b)
    const buildCumulusPlatform = (w: number, h: number, d: number, x: number, baseY: number, z: number) => {
      const g = new THREE.Group();
      g.position.set(x, baseY, z);

      // Flat walkable cloud deck near top
      const topCap = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.48, w * 0.52, h * 0.24, 16), cloudMat);
      topCap.position.y = h - h * 0.12;
      topCap.receiveShadow = true;
      g.add(topCap);

      // Billowing puffs underneath
      const puffSpecs: Array<[number, number, number, number]> = [
        [0, h * 0.45, 0, w * 0.42],
        [-w * 0.28, h * 0.62, d * 0.16, w * 0.27],
        [w * 0.28, h * 0.62, -d * 0.14, w * 0.26],
        [-w * 0.2, h * 0.58, -d * 0.22, w * 0.24],
        [w * 0.22, h * 0.56, d * 0.22, w * 0.25],
        [0, h * 0.18, 0, w * 0.3]
      ];
      for (const [px, py, pz, r] of puffSpecs) {
        const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), py < h * 0.4 ? cloudUnderMat : cloudMat);
        puff.position.set(px, py, pz);
        puff.scale.set(1, 0.72, 1);
        g.add(puff);
      }
      root.add(g);
      return g;
    };

    // Spawn cumulus platform + flanking & altar cradle clouds
    buildCumulusPlatform(8.25, 5.95, 7.6, 0, -5.95, 16);
    buildCumulusPlatform(8.25, 9.27, 7.6, -12, -10.5, 14);
    buildCumulusPlatform(8.25, 9.27, 7.6, 12, -10.5, 14);
    buildCumulusPlatform(8.25, 9.27, 7.6, 0, -3.5, -12);

    // Drifting ambient cloud sea around the sky courtyard
    const driftingClouds: Array<{ mesh: THREE.Group; baseY: number; speed: number; phase: number }> = [];
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2;
      const dist = 25 + (i % 4) * 6;
      const cloud = ctx.assets.createCloudCluster(1.4 + (i % 3) * 0.5);
      const baseY = -5.5 + (i % 4) * 2.1;
      cloud.position.set(Math.cos(angle) * dist, baseY, Math.sin(angle) * dist);
      root.add(cloud);
      driftingClouds.push({ mesh: cloud, baseY, speed: 0.03 + (i % 3) * 0.012, phase: i * 0.8 });
    }

    // Spawn & central fork pavers (paver_2m)
    const paverCoords: Array<[number, number]> = [
      [0, 16],
      [0, 14],
      [0, 12],
      [0, 10],
      [-2, 10],
      [2, 10]
    ];
    for (const [px, pz] of paverCoords) {
      const paver = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.2, 1.92), stoneTrimMat);
      paver.position.set(px, 0.02, pz);
      paver.receiveShadow = true;
      root.add(paver);
    }

    // Ascending stair wings (stair_2m_1m)
    const buildStairBlock = (x: number, y: number, z: number, rotDeg: number) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = THREE.MathUtils.degToRad(rotDeg);
      const steps = 4;
      for (let i = 0; i < steps; i++) {
        const stepH = ((i + 1) / steps) * 1.0;
        const step = new THREE.Mesh(new THREE.BoxGeometry(2.0, stepH, 2.0 / steps), stoneLightMat);
        step.position.set(0, stepH * 0.5, 1.0 - ((i + 0.5) * 2.0) / steps);
        step.castShadow = true;
        step.receiveShadow = true;
        g.add(step);
      }
      // Subtle floating stone underside trim
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.24, 1.85), ruinShadeMat);
      base.position.y = -0.12;
      g.add(base);
      root.add(g);
    };

    const stairSpecs: Array<[number, number, number, number]> = [
      [-4, 0, 8, 35],
      [-6, 1, 6, 35],
      [-8, 2, 4, 35],
      [-10, 3, 2, 0],
      [4, 0, 8, -35],
      [6, 1, 6, -35],
      [8, 2, 4, -35],
      [10, 3, 2, 0]
    ];
    for (const [sx, sy, sz, rot] of stairSpecs) {
      buildStairBlock(sx, sy, sz, rot);
    }

    // Floating ruin islands (floating_ruin_island_6m)
    const buildFloatingIsland = (x: number, baseY: number, z: number, scaleXZ = 1) => {
      const g = new THREE.Group();
      g.position.set(x, baseY, z);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(6.2 * scaleXZ, 0.65, 6.2 * scaleXZ), stoneLightMat);
      deck.position.y = 4.68;
      deck.castShadow = true;
      deck.receiveShadow = true;
      g.add(deck);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(6.5 * scaleXZ, 0.22, 6.5 * scaleXZ), stoneTrimMat);
      trim.position.y = 4.92;
      trim.receiveShadow = true;
      g.add(trim);

      const rockCone = new THREE.Mesh(new THREE.ConeGeometry(3.5 * scaleXZ, 4.4, 7), ruinShadeMat);
      rockCone.rotation.x = Math.PI;
      rockCone.position.y = 2.2;
      rockCone.castShadow = true;
      g.add(rockCone);

      root.add(g);
      return g;
    };

    buildFloatingIsland(-10, -1, -2, 1.0);
    buildFloatingIsland(10, -1, -2, 1.0);
    buildFloatingIsland(0, 3, -12, 1.45);

    // Stone balustrades paired with BlockingVolume guardrails along diagonal stairs
    // and non-launch cliff edges (leaving inner gate-island launch overlooks and bridge approaches open).
    const addBalustradeGuardrail = (
      id: string,
      x0: number,
      y0: number,
      z0: number,
      x1: number,
      y1: number,
      z1: number,
      options?: { blockerBottomY?: number; blockerHeight?: number; postSpacing?: number; addStringer?: boolean }
    ) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const horizLen = Math.hypot(dx, dz);
      if (horizLen < 0.2) return;

      const postSpacing = options?.postSpacing ?? 1.65;
      const postCount = Math.max(2, Math.round(horizLen / postSpacing) + 1);
      const railHeight = 0.96;
      const g = new THREE.Group();

      if (options?.addStringer) {
        // Continuous sloped stone stringer/curb beam supporting stair balustrade posts along the ramp
        const baseStart = new THREE.Vector3(x0, y0 - 0.12, z0);
        const baseEnd = new THREE.Vector3(x1, y1 - 0.12, z1);
        const stringer = new THREE.Mesh(
          new THREE.BoxGeometry(0.36, 0.34, baseStart.distanceTo(baseEnd) + 0.2),
          ruinShadeMat
        );
        stringer.position.copy(baseStart).add(baseEnd).multiplyScalar(0.5);
        stringer.lookAt(baseEnd);
        stringer.castShadow = true;
        stringer.receiveShadow = true;
        g.add(stringer);
      }

      for (let i = 0; i < postCount; i++) {
        const t = i / (postCount - 1);
        const px = THREE.MathUtils.lerp(x0, x1, t);
        const py = THREE.MathUtils.lerp(y0, y1, t);
        const pz = THREE.MathUtils.lerp(z0, z1, t);

        // Stone plinth anchored into the deck/stair structure
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), ruinShadeMat);
        plinth.position.set(px, py - 0.02, pz);
        g.add(plinth);

        const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, railHeight, 0.18), stoneLightMat);
        post.position.set(px, py + railHeight * 0.5, pz);
        post.castShadow = true;
        post.receiveShadow = true;
        g.add(post);

        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.1, 0.25), stoneTrimMat);
        cap.position.set(px, py + railHeight + 0.04, pz);
        g.add(cap);
      }

      const topStart = new THREE.Vector3(x0, y0 + railHeight - 0.05, z0);
      const topEnd = new THREE.Vector3(x1, y1 + railHeight - 0.05, z1);
      const railLen = topStart.distanceTo(topEnd);
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, railLen), stoneTrimMat);
      topRail.position.copy(topStart).add(topEnd).multiplyScalar(0.5);
      topRail.lookAt(topEnd);
      topRail.castShadow = true;
      g.add(topRail);

      const midStart = new THREE.Vector3(x0, y0 + railHeight * 0.48, z0);
      const midEnd = new THREE.Vector3(x1, y1 + railHeight * 0.48, z1);
      const midRail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, midStart.distanceTo(midEnd)), stoneLightMat);
      midRail.position.copy(midStart).add(midEnd).multiplyScalar(0.5);
      midRail.lookAt(midEnd);
      g.add(midRail);

      root.add(g);

      const minY = Math.min(y0, y1);
      const maxY = Math.max(y0, y1);
      const blockerBottomY = options?.blockerBottomY ?? minY - 0.15;
      const blockerHeight = options?.blockerHeight ?? maxY - minY + 1.45;
      const collisionRotY = Math.atan2(-dx, dz);

      ctx.collision?.addBlocker({
        id,
        center: [(x0 + x1) * 0.5, blockerBottomY, (z0 + z1) * 0.5],
        size: [0.24, blockerHeight, horizLen + 0.16],
        rotationY: collisionRotY
      });
    };

    // Diagonal stair corridor railings (west & east): offset ±1.24m perpendicular to centerline (absX + z = 12),
    // yielding 2.24m clear width (> 2.0m minPassageClearanceM) with continuous stone stringers resting against the stairs.
    const diagPerp = 1.24 / Math.SQRT2;
    for (const side of ['west', 'east'] as const) {
      const s: -1 | 1 = side === 'west' ? -1 : 1;
      const startAbsX = 3.2;
      const startZ = 8.8;
      const endAbsX = 9.5;
      const endZ = 2.5;
      const startY = THREE.MathUtils.clamp((10.0 - startZ) / 8.0, 0, 1) * 4.0;
      const endY = THREE.MathUtils.clamp((10.0 - endZ) / 8.0, 0, 1) * 4.0;

      // Outer diagonal rail (offset outward: absX + diagPerp, z + diagPerp)
      const outerX0 = s * (startAbsX + diagPerp);
      const outerZ0 = startZ + diagPerp;
      const outerX1 = s * (endAbsX + diagPerp);
      const outerZ1 = endZ + diagPerp;
      addBalustradeGuardrail(
        `${side}_stair_rail_outer`,
        outerX0,
        startY,
        outerZ0,
        outerX1,
        endY,
        outerZ1,
        { blockerBottomY: -0.2, blockerHeight: 5.4, postSpacing: 1.7, addStringer: true }
      );

      // Seal outer corner transition from stair 4 into the 4m gate island south edge
      addBalustradeGuardrail(
        `${side}_stair_rail_outer_top`,
        outerX1,
        endY,
        outerZ1,
        s * 11.35,
        4.0,
        1.05,
        { blockerBottomY: 2.8, blockerHeight: 2.45, postSpacing: 1.4, addStringer: true }
      );

      // Inner diagonal rail (offset inward: absX - diagPerp, z - diagPerp)
      const innerX0 = s * (startAbsX - diagPerp);
      const innerZ0 = startZ - diagPerp;
      const innerX1 = s * (endAbsX - diagPerp);
      const innerZ1 = endZ - diagPerp;
      addBalustradeGuardrail(
        `${side}_stair_rail_inner`,
        innerX0,
        startY,
        innerZ0,
        innerX1,
        endY,
        innerZ1,
        { blockerBottomY: -0.2, blockerHeight: 5.4, postSpacing: 1.7, addStringer: true }
      );

      // 4m gate island non-launch cliff edges (outer west/east, north, and south wings flanking the 2.7m stair landing).
      // Inner overlook edge (x = ±6.9, z in [-5.1, 1.1]) remains open for stepping off into the waterfall updraft.
      addBalustradeGuardrail(
        `${side}_island_rail_outer`,
        s * 13.0,
        4.0,
        1.05,
        s * 13.0,
        4.0,
        -5.0,
        { blockerBottomY: 3.9, blockerHeight: 1.35, postSpacing: 1.55 }
      );
      addBalustradeGuardrail(
        `${side}_island_rail_north`,
        s * 13.0,
        4.0,
        -5.0,
        s * 6.95,
        4.0,
        -5.0,
        { blockerBottomY: 3.9, blockerHeight: 1.35, postSpacing: 1.55 }
      );
      addBalustradeGuardrail(
        `${side}_island_rail_south_outer`,
        s * 13.0,
        4.0,
        1.05,
        s * 11.35,
        4.0,
        1.05,
        { blockerBottomY: 3.9, blockerHeight: 1.35, postSpacing: 1.4 }
      );
      addBalustradeGuardrail(
        `${side}_island_rail_south_inner`,
        s * 8.65,
        4.0,
        1.05,
        s * 6.95,
        4.0,
        1.05,
        { blockerBottomY: 3.9, blockerHeight: 1.35, postSpacing: 1.4 }
      );
    }

    // 8m celestial altar terrace non-launch cliff edges (north rear edge, rear west/east flanks,
    // and south flanks leaving a 4.7m central bridge opening and 5.2m side glider landing gaps).
    addBalustradeGuardrail('altar_rail_north', -4.45, 8.0, -16.4, 4.45, 8.0, -16.4, {
      blockerBottomY: 7.9,
      blockerHeight: 1.35,
      postSpacing: 1.8
    });
    addBalustradeGuardrail('altar_rail_west_rear', -4.45, 8.0, -16.4, -4.45, 8.0, -12.8, {
      blockerBottomY: 7.9,
      blockerHeight: 1.35,
      postSpacing: 1.7
    });
    addBalustradeGuardrail('altar_rail_east_rear', 4.45, 8.0, -16.4, 4.45, 8.0, -12.8, {
      blockerBottomY: 7.9,
      blockerHeight: 1.35,
      postSpacing: 1.7
    });
    addBalustradeGuardrail('altar_rail_south_west', -4.45, 8.0, -7.55, -2.35, 8.0, -7.55, {
      blockerBottomY: 7.9,
      blockerHeight: 1.35,
      postSpacing: 1.2
    });
    addBalustradeGuardrail('altar_rail_south_east', 2.35, 8.0, -7.55, 4.45, 8.0, -7.55, {
      blockerBottomY: 7.9,
      blockerHeight: 1.35,
      postSpacing: 1.2
    });

    // Towering sky aqueduct arches (sky_aqueduct_arch_6m) & elevated channels (aqueduct_channel_4m)
    const buildAqueductArch = (x: number, baseY: number, z: number) => {
      const g = new THREE.Group();
      g.position.set(x, baseY, z);

      for (const px of [-2.4, 2.4]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.15, 6.0, 3.6), stoneLightMat);
        pillar.position.set(px, 3.0, 0);
        pillar.castShadow = true;
        pillar.receiveShadow = true;
        g.add(pillar);

        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.35, 3.9), stoneTrimMat);
        cap.position.set(px, 5.7, 0);
        g.add(cap);
      }

      // Top aqueduct deck beam
      const crown = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.9, 4.0), stoneLightMat);
      crown.position.set(0, 5.55, 0);
      crown.castShadow = true;
      crown.receiveShadow = true;
      g.add(crown);

      // Decorative arch curve segments
      const archRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.9, 0.32, 8, 16, Math.PI),
        ctx.materials.toon(ctx.palette.hydrangeaBlue)
      );
      archRing.position.set(0, 3.6, 1.65);
      g.add(archRing);

      const archRingBack = archRing.clone();
      archRingBack.position.z = -1.65;
      g.add(archRingBack);

      root.add(g);
    };

    buildAqueductArch(-10, 4, -8);
    buildAqueductArch(10, 4, -8);

    const buildAqueductChannel = (x: number, y: number, z: number, rotDeg: number) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = THREE.MathUtils.degToRad(rotDeg);

      const floor = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.25, 1.8), stoneTrimMat);
      floor.position.y = 0.12;
      floor.receiveShadow = true;
      g.add(floor);

      for (const wz of [-0.78, 0.78]) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.47, 0.24), stoneLightMat);
        wall.position.set(0, 0.28, wz);
        wall.castShadow = true;
        g.add(wall);
      }
      root.add(g);
    };

    buildAqueductChannel(-8, 9.6, -8, 0);
    buildAqueductChannel(-4, 9.6, -10, 25);
    buildAqueductChannel(8, 9.6, -8, 0);
    buildAqueductChannel(4, 9.6, -10, -25);

    // Stone lanterns (stone_lantern_ruin) & broken column pairs (broken_column_pair)
    const lanternPositions: Array<[number, number, number]> = [
      [-3, 0, 15],
      [3, 0, 15],
      [-12.5, 4, 0.5],
      [12.5, 4, 0.5]
    ];
    const lanternGlows: THREE.Mesh[] = [];
    for (const [lx, ly, lz] of lanternPositions) {
      const lantern = ctx.assets.createStoneLantern({ lit: false });
      lantern.group.position.set(lx, ly, lz);
      root.add(lantern.group);
      lanternGlows.push(lantern.glow);
    }

    const buildBrokenColumnPair = (x: number, y: number, z: number, rotDeg: number) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = THREE.MathUtils.degToRad(rotDeg);

      const colTall = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 5.2, 10), stoneLightMat);
      colTall.position.set(-1.1, 2.6, 0);
      colTall.castShadow = true;
      g.add(colTall);

      const colShort = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 3.4, 10), stoneLightMat);
      colShort.position.set(1.1, 1.7, 0.15);
      colShort.castShadow = true;
      g.add(colShort);

      const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.56, 0.36, 1.46), stoneTrimMat);
      plinth.position.y = 0.18;
      plinth.receiveShadow = true;
      g.add(plinth);

      root.add(g);
    };

    buildBrokenColumnPair(-6.5, 8, -17.5, 25);
    buildBrokenColumnPair(6.5, 8, -17.5, -25);

    // Central Celestial Altar (celestial_altar_hero) & Celestial Ring Orb (celestial_ring_orb)
    const altarGroup = new THREE.Group();
    altarGroup.position.set(0, 8, -12);

    const altarStep1 = new THREE.Mesh(new THREE.CylinderGeometry(4.25, 4.45, 0.42, 20), stoneTrimMat);
    altarStep1.position.y = 0.21;
    altarStep1.receiveShadow = true;
    const altarStep2 = new THREE.Mesh(new THREE.CylinderGeometry(3.15, 3.4, 0.44, 20), stoneLightMat);
    altarStep2.position.y = 0.64;
    altarStep2.receiveShadow = true;
    const altarInlay = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 2.6, 24),
      ctx.materials.glow(ctx.palette.hydrangeaBlue, 0.45)
    );
    altarInlay.rotation.x = -Math.PI / 2;
    altarInlay.position.y = 0.88;
    altarGroup.add(altarStep1, altarStep2, altarInlay);
    root.add(altarGroup);

    const orbGroup = new THREE.Group();
    orbGroup.position.set(0, 10.6, -12);

    const orbCoreMat = ctx.materials.glow(ctx.palette.hydrangeaBlue, 0.75);
    const orbCore = new THREE.Mesh(new THREE.IcosahedronGeometry(0.68, 1), orbCoreMat);
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.08, 10, 28), goldMat);
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.065, 10, 24), stoneTrimMat);
    innerRing.rotation.x = Math.PI / 3;
    const haloRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.75, 0.04, 8, 28),
      ctx.materials.glow(ctx.palette.lampWarm, 0.4)
    );
    haloRing.rotation.y = Math.PI / 4;
    orbGroup.add(orbCore, outerRing, innerRing, haloRing);
    root.add(orbGroup);

    // Central rising stone bridge (causeway_riser_stone)
    const bridgeSlabs: BridgeSlabEntry[] = [];
    for (let i = 0; i < BRIDGE_SLAB_SPECS.length; i++) {
      const spec = BRIDGE_SLAB_SPECS[i];
      const slabGroup = new THREE.Group();
      const slabMat = ctx.materials.toon(ctx.palette.linenWhite);
      const topStone = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.32, 2.0), slabMat);
      topStone.position.y = 0.16;
      topStone.castShadow = true;
      topStone.receiveShadow = true;

      const runeTrim = new THREE.Mesh(
        new THREE.BoxGeometry(2.08, 0.08, 2.08),
        ctx.materials.glow(ctx.palette.oceanBlue, 0.35)
      );
      runeTrim.position.y = 0.06;

      slabGroup.add(topStone, runeTrim);
      const dormantY = spec.targetY - 3.6;
      slabGroup.position.set(0, dormantY, spec.z);
      root.add(slabGroup);

      bridgeSlabs.push({
        mesh: slabGroup,
        slabMat,
        z: spec.z,
        targetY: spec.targetY,
        dormantY,
        phase: i * 0.55
      });
    }

    // Build West & East aqueduct gates (puzzle_pedestal), water flows (d05_aqueduct_water_flow),
    // and 14m waterfalls (d05_waterfall_ribbon_sheet)
    const buildWing = (side: 'west' | 'east'): AqueductWing => {
      const sign: -1 | 1 = side === 'west' ? -1 : 1;
      const gateId = `${side}_aqueduct_gate`;
      const updraftId = `${side}_waterfall_updraft`;
      const label = side === 'west' ? '西侧水渠闸门' : '东侧水渠闸门';
      const px = sign * 10;
      const py = 4.0;
      const pz = -2;
      const updraftCenter = new THREE.Vector3(sign * 5.6, -1.0, -3.8);

      // Register gate-unlocked updraft column in the open canyon beside the gate-island launch overlook & waterfall
      ctx.collision?.addUpdraft({
        id: updraftId,
        center: [updraftCenter.x, updraftCenter.y, updraftCenter.z],
        size: [3.2, 14.2, 3.2],
        liftSpeed: 5.2,
        maxHeight: 12.8,
        enabled: false
      });

      // Puzzle Pedestal gate control
      const pedGroup = new THREE.Group();
      pedGroup.position.set(px, py, pz);
      const pedBase = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.96, 0.82), stoneLightMat);
      pedBase.position.y = 0.48;
      pedBase.castShadow = true;
      pedBase.receiveShadow = true;
      const pedCap = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.18, 0.96), goldMat);
      pedCap.position.y = 1.02;
      const crystalMat = ctx.materials.glow(ctx.palette.hydrangeaBlue, 0.45);
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), crystalMat);
      crystal.position.y = 1.48;
      pedGroup.add(pedBase, pedCap, crystal);
      root.add(pedGroup);

      // Aqueduct water flow strip (d05_aqueduct_water_flow)
      const waterMat = ctx.materials.water(0x63c5f0, 0.18);
      waterMat.emissive = new THREE.Color(0x3ba7e0);
      waterMat.emissiveIntensity = 0.05;
      const waterMesh = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.12, 1.36), waterMat);
      waterMesh.position.set(sign * 6.5, 10.02, -8.8);
      waterMesh.rotation.y = THREE.MathUtils.degToRad(sign * -18);
      root.add(waterMesh);

      const waterRipples: THREE.Mesh[] = [];
      const rippleMat = ctx.materials.toon(0xffffff, { transparent: true, opacity: 0.65 });
      for (let i = 0; i < 4; i++) {
        const r = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.55), rippleMat);
        r.position.set(sign * (8.5 - i * 1.4), 10.12, -8.3 - i * 0.35);
        r.visible = false;
        root.add(r);
        waterRipples.push(r);
      }

      // Animated surface shimmer bands along the aqueduct channel
      const waterShimmerStrips: THREE.Mesh[] = [];
      for (let i = 0; i < 5; i++) {
        const shimmerMat = ctx.materials.toon(0xdbf6ff, { transparent: true, opacity: 0.52 });
        const strip = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.03, 0.24), shimmerMat);
        strip.position.set(sign * (8.8 - i * 1.15), 10.1, -8.15 - i * 0.28);
        strip.rotation.y = THREE.MathUtils.degToRad(sign * -18);
        strip.visible = false;
        root.add(strip);
        waterShimmerStrips.push(strip);
      }

      // 14m Waterfall Ribbon Sheet (d05_waterfall_ribbon_sheet)
      const waterfallMat = ctx.materials.water(0x7cd4f8, 0.14);
      waterfallMat.emissive = new THREE.Color(0x64c8f5);
      waterfallMat.emissiveIntensity = 0.04;
      const waterfallMesh = new THREE.Mesh(new THREE.BoxGeometry(1.36, 14.0, 0.16), waterfallMat);
      waterfallMesh.position.set(sign * 10, 3.0, -10.1);
      root.add(waterfallMesh);

      // Translucent side-splash curtains flanking the 14m waterfall
      const waterfallSplashSheets: THREE.Mesh[] = [];
      for (const sideOff of [-1, 1] as const) {
        const splashMat = ctx.materials.toon(0xe6f8ff, { transparent: true, opacity: 0.38 });
        const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.46, 13.4, 0.1), splashMat);
        sheet.position.set(sign * 10 + sideOff * 0.84, 2.7, -10.02);
        sheet.rotation.y = sideOff * 0.22;
        sheet.visible = false;
        root.add(sheet);
        waterfallSplashSheets.push(sheet);
      }

      const waterfallFoamBands: THREE.Mesh[] = [];
      const foamMat = ctx.materials.toon(0xf5fbff, { transparent: true, opacity: 0.72 });
      for (let i = 0; i < 6; i++) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.45, 0.24), foamMat);
        band.position.set(sign * 10, 9.2 - i * 2.2, -10.12);
        band.visible = false;
        root.add(band);
        waterfallFoamBands.push(band);
      }

      const mistRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.3, 0.28, 8, 16),
        ctx.materials.toon(0xf0f8ff, { transparent: true, opacity: 0.5 })
      );
      mistRing.rotation.x = Math.PI / 2;
      mistRing.position.set(sign * 10, -3.8, -10.1);
      mistRing.visible = false;
      root.add(mistRing);

      // Rising vertical mist rings visualizing the active UpdraftVolume column height
      const updraftMistRings: THREE.Mesh[] = [];
      for (let i = 0; i < 6; i++) {
        const ringMat = ctx.materials.toon(0xf4fcff, { transparent: true, opacity: 0.6 });
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.14, 8, 20), ringMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(updraftCenter.x, updraftCenter.y + 0.5 + i * 2.1, updraftCenter.z);
        ring.visible = false;
        root.add(ring);
        updraftMistRings.push(ring);
      }

      return {
        side,
        sign,
        gateId,
        updraftId,
        label,
        pedestalPos: new THREE.Vector3(px, py + 1.2, pz),
        updraftCenter,
        crystal,
        crystalMat,
        waterMesh,
        waterMat,
        waterRipples,
        waterShimmerStrips,
        waterfallMesh,
        waterfallMat,
        waterfallFoamBands,
        waterfallSplashSheets,
        mistRing,
        updraftMistRings,
        open: false,
        flowLevel: 0
      };
    };

    const westWing = buildWing('west');
    const eastWing = buildWing('east');
    const wings = [westWing, eastWing];

    // Companion actor starting on the lower cumulus terrace
    const companion = ctx.createCompanion([2.0, 0, 15.0]);

    const syncObjectivesAndLead = () => {
      ctx.hud.setObjectives([
        { id: 'obj_west_gate', label: `开启西侧水渠闸门${westGateOpen ? '（已引流）' : ''}`, done: westGateOpen },
        { id: 'obj_east_gate', label: `开启东侧水渠闸门${eastGateOpen ? '（已引流）' : ''}`, done: eastGateOpen },
        { id: 'obj_altar', label: `踏上中央浮石桥，唤醒天球祭坛${altarAwakened ? '（已苏醒）' : ''}`, done: altarAwakened }
      ]);

      if (!westGateOpen) {
        companion.setState('lead');
        companion.setTarget(westWing.pedestalPos);
      } else if (!eastGateOpen) {
        companion.setState('lead');
        companion.setTarget(eastWing.pedestalPos);
      } else if (!altarAwakened) {
        companion.setState('lead');
        companion.setTarget(new THREE.Vector3(0, 8.8, -12));
      } else {
        companion.setState('celebrate');
        companion.setTarget(null);
      }
    };

    const activateGate = (wing: AqueductWing) => {
      if (wing.open) return;
      wing.open = true;
      if (wing.side === 'west') {
        westGateOpen = true;
      } else {
        eastGateOpen = true;
      }

      wing.crystalMat.color.setHex(ctx.palette.lampWarm);
      wing.crystalMat.emissive.setHex(ctx.palette.lampWarm);
      wing.crystalMat.emissiveIntensity = 1.65;
      wing.waterMat.opacity = 0.82;
      wing.waterMat.emissiveIntensity = 0.45;
      wing.waterfallMat.opacity = 0.78;
      wing.waterfallMat.emissiveIntensity = 0.4;
      wing.mistRing.visible = true;
      for (const r of wing.waterRipples) r.visible = true;
      for (const s of wing.waterShimmerStrips) s.visible = true;
      for (const b of wing.waterfallFoamBands) b.visible = true;
      for (const sh of wing.waterfallSplashSheets) sh.visible = true;
      for (const mr of wing.updraftMistRings) mr.visible = true;
      ctx.collision?.setUpdraftEnabled(wing.updraftId, true);

      ctx.setInteractableEnabled(wing.gateId, false);
      ctx.audio.playChime(wing.side === 'west' ? 1 : 3);

      const openedCount = (westGateOpen ? 1 : 0) + (eastGateOpen ? 1 : 0);
      if (openedCount === 1) {
        ctx.hud.setStatusBadge('水渠引流中 · 1/2 闸门已开');
        ctx.hud.showToast(`「${wing.label}」已开启！空中瀑布倾泻而下（1/2）`, 3800);
        companion.say('水渠里的水流过来了！快去另一侧把第二道闸门也打开吧！', 4.6);
      } else {
        bridgeRaised = true;
        ctx.hud.setStatusBadge('双闸合流 · 中央浮石桥升起');
        ctx.audio.playInteract();
        ctx.hud.showToast('东西双闸全部引流！中央浮石桥正在升起，前往天球祭坛！', 4500);
        companion.say('两道瀑布一起涌下来了！快看中间——通往天球祭坛的浮石桥升起来啦！', 5.2);
      }
      syncObjectivesAndLead();
    };

    const awakenAltar = () => {
      if (!bridgeRaised) {
        ctx.hud.showToast('需要先开启东、西两座水渠闸门，升起中央浮石桥！', 3400);
        companion.say('天球祭坛还在沉睡呢，先去左右浮岛打开两处水闸吧。', 4.0);
        return false;
      }
      if (altarAwakened) return true;

      altarAwakened = true;
      bridgeProgress = 1;
      ctx.audio.playAwakenChord();
      ctx.setInteractableEnabled('celestial_altar_orb', false);

      // Warm golden summer zenith shift
      ctx.scene.background = new THREE.Color(0x88ccf8);
      if (ctx.scene.fog instanceof THREE.FogExp2) {
        ctx.scene.fog.color.setHex(0xfff4dd);
        ctx.scene.fog.density = 0.0046;
      } else {
        ctx.scene.fog = new THREE.FogExp2(0xfff4dd, 0.0046);
      }
      if (atmosphere) {
        atmosphere.sunLight.color.setHex(0xffe7b8);
        atmosphere.sunLight.intensity = 1.85;
        atmosphere.hemiLight.intensity = 1.25;
      }

      orbCoreMat.color.setHex(ctx.palette.lampWarm);
      orbCoreMat.emissive.setHex(ctx.palette.lampWarm);
      orbCoreMat.emissiveIntensity = 1.85;

      for (const glow of lanternGlows) {
        const mat = glow.material as THREE.MeshStandardMaterial;
        mat.color.setHex(ctx.palette.lampWarm);
        mat.emissive.setHex(ctx.palette.lampWarm);
        mat.emissiveIntensity = 1.5;
      }

      ctx.hud.setStatusBadge('积雨云空中庭院 · 天球已苏醒');
      ctx.hud.showToast('天球仪共鸣！积雨云空中庭院在晴空瀑布中完全苏醒', 4800);
      companion.say('好壮观呀！高空瀑布和天球仪一起闪闪发光，像漂浮在夏天的云端！', 5.5);
      syncObjectivesAndLead();
      return true;
    };

    // Register 3 interactables: West Gate, East Gate, Central Celestial Altar Orb
    ctx.registerInteractable({
      id: 'west_aqueduct_gate',
      label: '开启西侧水渠闸门',
      object: westWing.crystal,
      radius: 4.5,
      onInteract: () => activateGate(westWing)
    });

    ctx.registerInteractable({
      id: 'east_aqueduct_gate',
      label: '开启东侧水渠闸门',
      object: eastWing.crystal,
      radius: 4.5,
      onInteract: () => activateGate(eastWing)
    });

    ctx.registerInteractable({
      id: 'celestial_altar_orb',
      label: '唤醒中央天球祭坛',
      object: orbGroup,
      radius: 5.5,
      onInteract: () => {
        awakenAltar();
      }
    });

    ctx.hud.setCustomActions([
      {
        id: 'pulse_gates',
        label: '查看双闸进度 (G)',
        hotkey: 'KeyG',
        onClick: () => {
          const count = (westGateOpen ? 1 : 0) + (eastGateOpen ? 1 : 0);
          ctx.audio.playChime(count);
          ctx.hud.showToast(`水渠闸门进度：${count}/2 · 中央浮石桥${bridgeRaised ? '已升起' : '待升起'}`);
        }
      }
    ]);

    ctx.hud.setHint('WASD 攀登云阶 · [E] 开启东西水渠闸门与天球祭坛 · [Space] 瀑布上升气流滑翔 · [V] 切换上帝视角 · [P] 拍照');
    ctx.hud.setStatusBadge('积雨云空中庭院 · 待引流');
    ctx.audio.startAmbience('wind');
    syncObjectivesAndLead();
    companion.say('抬头看那座云端高架水桥！先跟我去西侧浮岛打开第一道水闸吧！', 5.2);

    return {
      update(dt, state) {
        // 1. Animate aqueduct water flows & 14m waterfalls
        for (const wing of wings) {
          wing.crystal.rotation.y += (wing.open ? 2.4 : 0.7) * dt;
          wing.crystal.position.y = 1.48 + Math.sin(state.elapsed * 2.6 + wing.sign) * 0.08;

          const targetFlow = wing.open ? 1 : 0;
          wing.flowLevel = THREE.MathUtils.lerp(wing.flowLevel, targetFlow, Math.min(1, dt * 4.0));

          if (wing.open) {
            wing.waterMat.emissiveIntensity = 0.4 + Math.sin(state.elapsed * 4.5 + wing.sign) * 0.14;
            wing.waterfallMat.emissiveIntensity = 0.35 + Math.sin(state.elapsed * 5.2) * 0.12;

            for (let i = 0; i < wing.waterRipples.length; i++) {
              const r = wing.waterRipples[i];
              const progress = ((state.elapsed * 0.85 + i * 0.25) % 1);
              r.position.x = wing.sign * (9.2 - progress * 5.4);
              r.position.z = -8.1 - progress * 1.4;
            }

            for (let i = 0; i < wing.waterShimmerStrips.length; i++) {
              const strip = wing.waterShimmerStrips[i];
              const shimmerProgress = (state.elapsed * 0.65 + i / wing.waterShimmerStrips.length) % 1;
              strip.position.x = wing.sign * (9.4 - shimmerProgress * 5.8);
              strip.position.z = -8.05 - shimmerProgress * 1.5;
              const mat = strip.material as THREE.MeshToonMaterial;
              mat.opacity = 0.28 + Math.sin(shimmerProgress * Math.PI) * 0.42;
            }

            for (let i = 0; i < wing.waterfallFoamBands.length; i++) {
              const band = wing.waterfallFoamBands[i];
              const fallProgress = ((state.elapsed * 0.75 + i / wing.waterfallFoamBands.length) % 1);
              band.position.y = 9.8 - fallProgress * 13.6;
            }

            for (let i = 0; i < wing.waterfallSplashSheets.length; i++) {
              const sheet = wing.waterfallSplashSheets[i];
              const mat = sheet.material as THREE.MeshToonMaterial;
              const flutter = Math.sin(state.elapsed * 6.0 + i * 1.9 + wing.sign);
              mat.opacity = 0.3 + flutter * 0.1;
              sheet.scale.set(1 + flutter * 0.08, 1, 1);
            }

            const pulse = 1 + Math.sin(state.elapsed * 3.8 + wing.sign) * 0.16;
            wing.mistRing.scale.set(pulse, pulse, 1);

            for (let i = 0; i < wing.updraftMistRings.length; i++) {
              const ring = wing.updraftMistRings[i];
              const liftProgress = (state.elapsed * 0.48 + i / wing.updraftMistRings.length) % 1;
              ring.position.y = wing.updraftCenter.y + 0.4 + liftProgress * 13.2;
              const radiusScale = 0.85 + Math.sin(liftProgress * Math.PI) * 0.42;
              ring.scale.set(radiusScale, radiusScale, 1);
              const mat = ring.material as THREE.MeshToonMaterial;
              mat.opacity = 0.12 + Math.sin(liftProgress * Math.PI) * 0.56;
            }
          }
        }

        // 2. Animate central stone bridge elevation
        const targetBridge = bridgeRaised ? 1 : (westGateOpen || eastGateOpen ? 0.35 : 0);
        bridgeProgress = THREE.MathUtils.lerp(bridgeProgress, targetBridge, Math.min(1, dt * 2.4));
        if (bridgeRaised && Math.abs(1 - bridgeProgress) < 0.01) {
          bridgeProgress = 1;
        }

        for (const slab of bridgeSlabs) {
          const baseY = THREE.MathUtils.lerp(slab.dormantY, slab.targetY, bridgeProgress);
          const bob = bridgeProgress < 0.98 ? Math.sin(state.elapsed * 1.8 + slab.phase) * 0.14 : 0;
          slab.mesh.position.y = baseY + bob;
          slab.slabMat.emissive.setHex(bridgeRaised ? ctx.palette.oceanBlue : 0x000000);
          slab.slabMat.emissiveIntensity = bridgeRaised ? 0.18 : 0;
        }

        // 3. Animate celestial ring orb rotation & hover
        const orbSpin = altarAwakened ? 1.85 : bridgeRaised ? 0.95 : 0.42;
        outerRing.rotation.y += orbSpin * dt;
        outerRing.rotation.x += orbSpin * 0.45 * dt;
        innerRing.rotation.z -= orbSpin * 0.85 * dt;
        innerRing.rotation.y += orbSpin * 0.6 * dt;
        haloRing.rotation.z += orbSpin * 0.55 * dt;
        orbCore.rotation.y -= orbSpin * 0.7 * dt;
        orbGroup.position.y = 10.6 + Math.sin(state.elapsed * 1.6) * 0.22;

        // 4. Gently drift surrounding clouds
        for (const c of driftingClouds) {
          c.mesh.position.y = c.baseY + Math.sin(state.elapsed * 0.45 + c.phase) * 0.38;
          c.mesh.rotation.y += c.speed * dt;
        }
      },

      getStateSnapshot() {
        return {
          westGateOpen,
          eastGateOpen,
          bridgeRaised,
          bridgeProgress: Number(bridgeProgress.toFixed(2)),
          altarAwakened,
          companionState: companion.getState()
        };
      },

      runHeadlessSelfTest() {
        const steps: string[] = [];

        activateGate(westWing);
        steps.push(`Activated west_aqueduct_gate (westGateOpen=${westGateOpen})`);

        activateGate(eastWing);
        steps.push(`Activated east_aqueduct_gate (eastGateOpen=${eastGateOpen}, bridgeRaised=${bridgeRaised})`);

        // Advance bridge elevation cleanly in headless verification
        bridgeProgress = 1;
        for (const slab of bridgeSlabs) {
          slab.mesh.position.y = slab.targetY;
        }
        const bridgeDeckMidY = skyCourtyardHeight(0, 0);
        steps.push(`Confirmed central bridge raised (deckY@0,0=${bridgeDeckMidY.toFixed(2)}m)`);

        const awakenedOk = awakenAltar();
        steps.push(`Awakened celestial_altar_orb (altarAwakened=${awakenedOk})`);

        return {
          passed: westGateOpen && eastGateOpen && bridgeRaised && bridgeDeckMidY > 2.0 && altarAwakened,
          steps,
          details: {
            westGateOpen,
            eastGateOpen,
            bridgeRaised,
            bridgeProgress,
            bridgeDeckMidY,
            altarAwakened
          }
        };
      },

      dispose() {
        atmosphere?.dispose();
      }
    };
  }
};

export default d05SkyCourtyard;
