import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import { CollisionWorld } from '../../engine/collision';
import { disposeObjectTree } from '../../engine/palette';
import type {
  CustomActionButton,
  DioramaContext,
  DioramaInstance,
  DioramaModule,
  SelfTestResult
} from '../../engine/types';
import blueprintData from './blueprint.json';

const STEP_COUNT = 8;
const STEP_RAD = (Math.PI * 2) / STEP_COUNT; // 45 degrees per crisp detent
const ALIGNMENT_TOLERANCE_RAD = THREE.MathUtils.degToRad(6);

const COLORS = {
  limestone: 0xf4ead8,
  limestoneWarm: 0xe9dbc2,
  sandstone: 0xd9c6a5,
  terracotta: 0xd67c5c,
  terracottaDeep: 0xb85e42,
  brass: 0xc99a4b,
  brassDark: 0x8d672e,
  goldGlow: 0xffe082,
  seaSurface: 0x5aa6d6,
  seaDeep: 0x2d6d96,
  slateStone: 0x7c8594
} as const;

function normalizeAngleRad(rad: number): number {
  let a = rad % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Evaluates optical perspective alignment between a fixed viewing station's sightline angle
 * and a turntable's current rotation angle within a given angular tolerance.
 */
function evaluatePerspectiveAlignment(
  stationSightlineRad: number,
  turntableAngleRad: number,
  toleranceRad = ALIGNMENT_TOLERANCE_RAD
): { aligned: boolean; angularErrorRad: number; closeness: number } {
  const error = Math.abs(normalizeAngleRad(turntableAngleRad - stationSightlineRad));
  const closeness = THREE.MathUtils.clamp(1 - error / Math.PI, 0, 1);
  return {
    aligned: error <= toleranceRad,
    angularErrorRad: error,
    closeness
  };
}

interface SightRingVisual {
  group: THREE.Group;
  guideHaloMat: THREE.MeshStandardMaterial;
  crosshairMat: THREE.MeshStandardMaterial;
  apertureCenterWorld: THREE.Vector3;
}

interface PedestalVisual {
  group: THREE.Group;
  wheel: THREE.Group;
  indicatorMat: THREE.MeshStandardMaterial;
}

const d19AnamorphicPavilion: DioramaModule = {
  meta: {
    id: 'd19_anamorphic_pavilion',
    title: 'D19 错视回廊亭',
    subtitle: '海岸阶梯中庭 × 固定黄铜视窗 × 旋转悬浮石雕透视对齐造桥',
    theme: '暖白石灰岩海岸庭院 / 赤陶瓦檐与做旧黄铜光学视窗',
    mechanics: [
      '固定黄铜视窗透视推演',
      '45° 步进旋转石砌转盘',
      '嵌套双环天桥对齐',
      'CollisionWorld 动态可行走桥面',
      '海滨穹顶日晷钟合鸣'
    ],
    tags: [
      '3D',
      'coastal',
      'optical-illusion',
      'anamorphic',
      'perspective',
      'turntable',
      'architecture',
      'companion'
    ],
    inspirations: [
      'Monument Valley (视觉对齐化作可行走路径)',
      'Moncage (清晰视窗框线引导推演而非盲猜)',
      'The Witness (固定站位透视对齐解谜)'
    ],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 18],
    spawnLookAt: [0, 2.2, 6],
    boundsRadius: 34
  },

  create(ctx: DioramaContext): DioramaInstance {
    // Use engine CollisionWorld when mounted in DioramaRuntime, or a local instance in headless contract tests.
    const collision = ctx.collision ?? new CollisionWorld();

    // Deterministic 2D base terrain height for grounded terraces, stairs, and sea/chasm basin (-1.8m).
    // All 3 chasms stay at -1.8m here; traversable causeways are unlocked via CollisionWorld WalkableVolumes.
    const courtyardTerrainHeight = (x: number, z: number): number => {
      // Belvedere Pavilion Island (Y = 6.0m)
      if (x >= -6.2 && x <= 6.2 && z >= -32.2 && z <= -23.8) {
        return 6.0;
      }
      // Upper West Gallery (Y = 6.0m)
      if (x >= -12.2 && x <= -3.8 && z >= -18.2 && z <= -7.8) {
        return 6.0;
      }
      // Upper North Balcony (Y = 6.0m)
      if (x >= -4.2 && x <= 4.2 && z >= -18.2 && z <= -13.8) {
        return 6.0;
      }
      // Mid-East Terrace (Y = 3.0m)
      if (x >= 3.8 && x <= 14.2 && z >= -14.2 && z <= -7.8) {
        return 3.0;
      }
      // East Terrace Stairway (Y = 0.0 -> 3.0m, ascending North -Z)
      if (x >= 5.8 && x <= 10.2 && z > -8.0 && z < -2.0) {
        return THREE.MathUtils.clamp((-2.0 - z) / 2.0, 0, 3.0);
      }
      // North Lower Landing (Y = 0.0m)
      if (x >= -10.2 && x <= 10.2 && z >= -2.2 && z <= 2.2) {
        return 0.0;
      }
      // South Entry Courtyard (Y = 0.0m)
      if (x >= -10.2 && x <= 10.2 && z >= 9.8 && z <= 22.2) {
        return 0.0;
      }
      // Coastal sea & courtyard chasm basin floor
      return -1.8;
    };

    ctx.setTerrainHeightSampler(courtyardTerrainHeight);

    const atmosphere = ctx.applyAtmosphere?.('coastal');
    ctx.audio.startAmbience('waves');

    const root = new THREE.Group();
    root.name = 'd19_anamorphic_pavilion_root';
    ctx.scene.add(root);

    // Apply Godot-aligned modular placements; skip custom hero assemblies built with animated geometry below.
    const builtBlueprint = ctx.applyBlueprint(blueprintData as DioramaBlueprint, [
      'station_1_sight_ring',
      'station_1_pedestal',
      'station_2_sight_ring',
      'station_2_pedestal',
      'station_3_sight_ring',
      'station_3_pedestal_outer',
      'station_3_pedestal_inner',
      'turntable_1_base',
      'turntable_1_fragment',
      'turntable_2_base',
      'turntable_2_fragment',
      'turntable_3_base',
      'turntable_3_fragment',
      'belvedere_dome',
      'belvedere_solar_bell'
    ]);

    // Shared materials
    const limestoneMat = ctx.materials.toon(COLORS.limestone);
    const limestoneWarmMat = ctx.materials.toon(COLORS.limestoneWarm);
    const sandstoneMat = ctx.materials.matte(COLORS.sandstone);
    const terracottaMat = ctx.materials.toon(COLORS.terracotta);
    const terracottaDeepMat = ctx.materials.toon(COLORS.terracottaDeep);
    const brassMat = new THREE.MeshStandardMaterial({
      color: COLORS.brass,
      roughness: 0.34,
      metalness: 0.72
    });
    const brassDarkMat = new THREE.MeshStandardMaterial({
      color: COLORS.brassDark,
      roughness: 0.45,
      metalness: 0.65
    });
    const waterMat = ctx.materials.water(COLORS.seaSurface, 0.8);
    const seabedMat = ctx.materials.matte(COLORS.seaDeep);

    // -------------------------------------------------------------------------
    // 1. Coastal Sea, Basin Floor & Grounded Stepped Retaining Foundations
    // -------------------------------------------------------------------------
    const seabed = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), seabedMat);
    seabed.rotation.x = -Math.PI / 2;
    seabed.position.y = -2.2;
    seabed.receiveShadow = true;
    root.add(seabed);

    const seaWater = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), waterMat);
    seaWater.rotation.x = -Math.PI / 2;
    seaWater.position.y = -1.15;
    seaWater.receiveShadow = true;
    root.add(seaWater);

    const addTerraceFoundation = (
      cx: number,
      cz: number,
      width: number,
      depth: number,
      topY: number
    ) => {
      const baseY = -2.2;
      const height = topY - baseY;
      const group = new THREE.Group();

      // Main limestone retaining block grounded to seabed
      const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), limestoneWarmMat);
      body.position.set(cx, baseY + height * 0.5, cz);
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);

      // Stepped water-line plinth skirt
      const skirt = new THREE.Mesh(
        new THREE.BoxGeometry(width + 0.6, 1.2, depth + 0.6),
        sandstoneMat
      );
      skirt.position.set(cx, baseY + 0.6, cz);
      skirt.receiveShadow = true;
      group.add(skirt);

      // Terracotta cornice band just below terrace lip
      const cornice = new THREE.Mesh(
        new THREE.BoxGeometry(width + 0.24, 0.24, depth + 0.24),
        terracottaMat
      );
      cornice.position.set(cx, topY - 0.14, cz);
      cornice.receiveShadow = true;
      group.add(cornice);

      root.add(group);
    };

    // Grounded foundations for all 6 structural terraces
    addTerraceFoundation(0, 16, 20, 12, -0.02); // South Entry Courtyard
    addTerraceFoundation(0, 0, 20, 4, -0.02); // North Lower Landing
    addTerraceFoundation(8, -5, 4.2, 6.2, 0.0); // East Stairway base pier
    addTerraceFoundation(9, -11, 10, 6, 2.98); // Mid-East Terrace (Y=3m)
    addTerraceFoundation(-8, -13, 8, 10, 5.98); // Upper West Gallery (Y=6m)
    addTerraceFoundation(0, -16, 8, 4, 5.98); // Upper North Balcony (Y=6m)
    addTerraceFoundation(0, -28, 12, 8, 5.98); // Belvedere Pavilion Island (Y=6m)

    // Distant coastal rock islets & summer clouds for horizon depth
    const isletPositions: Array<[number, number, number, number]> = [
      [-32, -26, 7.5, 4.2],
      [30, -22, 6.4, 3.6],
      [-26, 14, 5.5, 2.8],
      [28, 10, 6.0, 3.2]
    ];
    for (const [ix, iz, rad, h] of isletPositions) {
      const rock = new THREE.Mesh(
        new THREE.CylinderGeometry(rad * 0.55, rad, h, 8),
        sandstoneMat
      );
      rock.position.set(ix, -2.2 + h * 0.5, iz);
      rock.receiveShadow = true;
      root.add(rock);
    }

    const clouds: THREE.Group[] = [];
    const cloudCoords: Array<[number, number, number, number]> = [
      [-24, 24, -36, 1.4],
      [22, 26, -42, 1.6],
      [0, 29, -52, 1.8],
      [-34, 22, 4, 1.2]
    ];
    for (const [cx, cy, cz, sc] of cloudCoords) {
      const cloud = ctx.assets.createCloudCluster(sc);
      cloud.position.set(cx, cy, cz);
      root.add(cloud);
      clouds.push(cloud);
    }

    // -------------------------------------------------------------------------
    // 2. Reusable Builders: Brass Sight-Rings & Inscribed Station Pedestals
    // -------------------------------------------------------------------------
    const buildSightRing = (
      x: number,
      y: number,
      z: number,
      rotY: number,
      isDualRing: boolean
    ): SightRingVisual => {
      const group = new THREE.Group();
      group.position.set(x, y, z);
      group.rotation.y = rotY;

      // Grounded limestone side piers leaving 2.2m clear center passage
      for (const side of [-1, 1]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(0.42, 2.3, 0.48), limestoneMat);
        pier.position.set(side * 1.32, 1.15, 0);
        pier.castShadow = true;
        pier.receiveShadow = true;
        group.add(pier);

        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.16, 0.58), terracottaMat);
        cap.position.set(side * 1.32, 2.34, 0);
        group.add(cap);
      }

      // Main antique brass sight-ring centered at Y = 1.68m (eye height)
      const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.16, 0.075, 12, 36), brassMat);
      outerRing.position.set(0, 1.68, 0);
      outerRing.castShadow = true;
      group.add(outerRing);

      // Inner glowing alignment guide ring (brightens as player deduces correct angle)
      const guideHaloMat = new THREE.MeshStandardMaterial({
        color: COLORS.goldGlow,
        emissive: COLORS.goldGlow,
        emissiveIntensity: 0.2,
        roughness: 0.3,
        metalness: 0.2
      });
      const guideHalo = new THREE.Mesh(new THREE.TorusGeometry(1.03, 0.028, 8, 36), guideHaloMat);
      guideHalo.position.set(0, 1.68, 0);
      group.add(guideHalo);

      if (isDualRing) {
        const innerDualRing = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.04, 10, 32), brassDarkMat);
        innerDualRing.position.set(0, 1.68, 0);
        group.add(innerDualRing);
      }

      // Brass optical crosshairs / sighting ticks at cardinal points (leave center clear to walk through)
      const crosshairMat = new THREE.MeshStandardMaterial({
        color: COLORS.brass,
        emissive: COLORS.goldGlow,
        emissiveIntensity: 0.15,
        roughness: 0.35,
        metalness: 0.7
      });
      const tickAngles = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2];
      for (const ang of tickAngles) {
        const tick = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.05), crosshairMat);
        tick.position.set(Math.sin(ang) * 0.96, 1.68 + Math.cos(ang) * 0.96, 0);
        tick.rotation.z = -ang;
        group.add(tick);
      }

      // Grounded stone viewing medallion right behind the sight-ring
      const medallion = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.86, 0.08, 16), sandstoneMat);
      medallion.position.set(0, 0.04, 1.5);
      medallion.receiveShadow = true;
      group.add(medallion);

      const medallionRing = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.03, 8, 24), brassMat);
      medallionRing.rotation.x = Math.PI / 2;
      medallionRing.position.set(0, 0.09, 1.5);
      group.add(medallionRing);

      root.add(group);
      const apertureCenterWorld = new THREE.Vector3(0, 1.68, 0).applyMatrix4(
        new THREE.Matrix4().compose(
          new THREE.Vector3(x, y, z),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
          new THREE.Vector3(1, 1, 1)
        )
      );
      return { group, guideHaloMat, crosshairMat, apertureCenterWorld };
    };

    const buildStationPedestal = (
      x: number,
      y: number,
      z: number,
      rotY: number,
      silhouetteKind: 'arch' | 'stairs' | 'dual_outer' | 'dual_inner'
    ): PedestalVisual => {
      const group = new THREE.Group();
      group.position.set(x, y, z);
      group.rotation.y = rotY;

      // Grounded limestone plinth
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.24, 1.06), sandstoneMat);
      base.position.y = 0.12;
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);

      const column = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.86, 0.78), limestoneMat);
      column.position.y = 0.67;
      column.castShadow = true;
      column.receiveShadow = true;
      group.add(column);

      // Inscribed silhouette guide plaque on top-front face (Moncage deduction cue)
      const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.42, 0.06), brassDarkMat);
      plaque.position.set(0, 0.76, 0.41);
      group.add(plaque);

      const glyphMat = ctx.materials.glow(COLORS.goldGlow, 0.55);
      if (silhouetteKind === 'arch') {
        const archGlyph = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.025, 8, 16, Math.PI), glyphMat);
        archGlyph.position.set(0, 0.7, 0.45);
        group.add(archGlyph);
      } else if (silhouetteKind === 'stairs') {
        for (let s = 0; s < 3; s++) {
          const stepBar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.03), glyphMat);
          stepBar.position.set(-0.12 + s * 0.12, 0.68 + s * 0.08, 0.45);
          group.add(stepBar);
        }
      } else {
        const outerBar = new THREE.Mesh(
          new THREE.TorusGeometry(silhouetteKind === 'dual_outer' ? 0.15 : 0.09, 0.022, 8, 20),
          glyphMat
        );
        outerBar.position.set(0, 0.76, 0.45);
        group.add(outerBar);
      }

      // Glowing alignment indicator ring around pedestal crown
      const indicatorMat = new THREE.MeshStandardMaterial({
        color: COLORS.goldGlow,
        emissive: COLORS.goldGlow,
        emissiveIntensity: 0.25,
        roughness: 0.3,
        metalness: 0.3
      });
      const indicatorRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.032, 8, 24), indicatorMat);
      indicatorRing.rotation.x = Math.PI / 2;
      indicatorRing.position.y = 1.12;
      group.add(indicatorRing);

      // Rotatable 8-spoke brass dial wheel
      const wheel = new THREE.Group();
      wheel.position.set(0, 1.2, 0);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.04, 8, 24), brassMat);
      rim.rotation.x = Math.PI / 2;
      wheel.add(rim);
      for (let i = 0; i < 4; i++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.04, 0.04), brassMat);
        spoke.rotation.y = (i * Math.PI) / 4;
        wheel.add(spoke);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.1, 12), terracottaMat);
      wheel.add(hub);
      group.add(wheel);

      root.add(group);
      return { group, wheel, indicatorMat };
    };

    const buildGroundedTurntablePier = (
      x: number,
      z: number,
      topY: number,
      radius: number
    ): THREE.Group => {
      const baseY = -2.2;
      const height = topY - baseY;
      const pier = new THREE.Group();
      pier.position.set(x, 0, z);

      // Stepped stone foundation grounded on the sea floor
      const footing = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 1.18, radius * 1.32, 1.0, 20),
        sandstoneMat
      );
      footing.position.y = baseY + 0.5;
      footing.receiveShadow = true;
      pier.add(footing);

      const drum = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius * 1.08, height, 24),
        limestoneWarmMat
      );
      drum.position.y = baseY + height * 0.5;
      drum.castShadow = true;
      drum.receiveShadow = true;
      pier.add(drum);

      // Brass compass detent ring at top of pier (8 cardinal/intercardinal notches)
      const compassRing = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.96, 0.07, 10, 32), brassMat);
      compassRing.rotation.x = Math.PI / 2;
      compassRing.position.y = topY + 0.02;
      pier.add(compassRing);

      for (let i = 0; i < STEP_COUNT; i++) {
        const ang = i * STEP_RAD;
        const notch = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.28), brassDarkMat);
        notch.position.set(Math.sin(ang) * (radius * 0.88), topY + 0.05, Math.cos(ang) * (radius * 0.88));
        notch.rotation.y = ang;
        pier.add(notch);
      }

      root.add(pier);
      return pier;
    };

    // -------------------------------------------------------------------------
    // 3. Stage 1 (Ki): Lower Pool Single Arch Turntable & Viewing Station 1
    // -------------------------------------------------------------------------
    const sightRing1 = buildSightRing(0, 0, 10.5, 0, false);
    const pedestal1 = buildStationPedestal(4, 0, 11.5, THREE.MathUtils.degToRad(-20), 'arch');
    buildGroundedTurntablePier(0, 6, -0.35, 2.2);

    const turntable1Rotor = new THREE.Group();
    turntable1Rotor.position.set(0, -0.3, 6);
    root.add(turntable1Rotor);

    const seam1Mat = new THREE.MeshStandardMaterial({
      color: COLORS.goldGlow,
      emissive: COLORS.goldGlow,
      emissiveIntensity: 0.15,
      roughness: 0.25,
      metalness: 0.3
    });

    // Two cantilevered arch fragments that visually lock into a flat-topped 8.2m limestone causeway
    const stage1HalfSouth = new THREE.Group();
    const stage1HalfNorth = new THREE.Group();
    turntable1Rotor.add(stage1HalfSouth, stage1HalfNorth);

    const buildArchHalf = (dirZ: 1 | -1): THREE.Group => {
      const g = new THREE.Group();
      // Road deck half (length 4.1m, width 3.4m, top at local y = 0.30 -> world Y = 0.0m)
      const deck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.36, 4.1), limestoneMat);
      deck.position.set(0, 0.12, dirZ * 2.05);
      deck.castShadow = true;
      deck.receiveShadow = true;
      g.add(deck);

      // Terracotta kerb strips along edges
      for (const sx of [-1.58, 1.58]) {
        const kerb = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.44, 4.08), terracottaMat);
        kerb.position.set(sx, 0.18, dirZ * 2.05);
        g.add(kerb);
      }

      // Sculpted underside arch rib & brass armature connecting down to the turntable drum
      const rib = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.48, 3.2), limestoneWarmMat);
      rib.position.set(0, -0.22, dirZ * 1.55);
      rib.rotation.x = dirZ * 0.14;
      g.add(rib);

      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.8, 8), brassDarkMat);
      strut.position.set(0, -0.15, dirZ * 1.1);
      strut.rotation.x = dirZ * 0.9;
      g.add(strut);

      // Inlaid golden alignment seam along center
      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 4.02), seam1Mat);
      seam.position.set(0, 0.31, dirZ * 2.05);
      g.add(seam);

      return g;
    };

    stage1HalfSouth.add(buildArchHalf(1));
    stage1HalfNorth.add(buildArchHalf(-1));

    // Central keystone medallion
    const stage1Keystone = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.38, 8), brassMat);
    stage1Keystone.position.set(0, 0.13, 0);
    turntable1Rotor.add(stage1Keystone);

    // -------------------------------------------------------------------------
    // 4. Stage 2 (Sho): Split Stone Stair Sculpture & Viewing Station 2
    // -------------------------------------------------------------------------
    const sightRing2 = buildSightRing(4.5, 3.0, -11, Math.PI / 2, false);
    const pedestal2 = buildStationPedestal(8, 3.0, -13, THREE.MathUtils.degToRad(60), 'stairs');
    buildGroundedTurntablePier(0, -11, 2.7, 2.3);

    const turntable2Rotor = new THREE.Group();
    turntable2Rotor.position.set(0, 3.0, -11);
    root.add(turntable2Rotor);

    const seam2Mat = new THREE.MeshStandardMaterial({
      color: COLORS.goldGlow,
      emissive: COLORS.goldGlow,
      emissiveIntensity: 0.15,
      roughness: 0.25,
      metalness: 0.3
    });

    const stage2LowerFlight = new THREE.Group();
    const stage2UpperFlight = new THREE.Group();
    turntable2Rotor.add(stage2LowerFlight, stage2UpperFlight);

    // 10 ascending limestone steps spanning X = +4.1 (Y=0.0 local -> 3.0m world) to X = -4.1 (Y=3.0 local -> 6.0m world)
    const totalSteps = 10;
    const stepW = 8.2 / totalSteps;
    const stepH = 3.0 / totalSteps;
    for (let i = 0; i < totalSteps; i++) {
      const targetGroup = i < 5 ? stage2LowerFlight : stage2UpperFlight;
      const sx = 4.1 - stepW * (i + 0.5);
      const topLocalY = stepH * (i + 1);
      const tread = new THREE.Mesh(new THREE.BoxGeometry(stepW + 0.04, 0.32, 3.4), limestoneMat);
      tread.position.set(sx, topLocalY - 0.16, 0);
      tread.castShadow = true;
      tread.receiveShadow = true;
      targetGroup.add(tread);

      // Inlaid golden riser strip on each step
      const riser = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 3.1), seam2Mat);
      riser.position.set(sx + stepW * 0.48, topLocalY - 0.05, 0);
      targetGroup.add(riser);

      // Terracotta side stringer caps
      for (const sz of [-1.62, 1.62]) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(stepW + 0.04, 0.36, 0.18), terracottaMat);
        cap.position.set(sx, topLocalY - 0.12, sz);
        targetGroup.add(cap);
      }
    }

    // Brass cantilevered support struts tying split flights to the grounded drum
    const strut2a = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 2.2, 8), brassDarkMat);
    strut2a.position.set(1.4, 0.35, 0);
    strut2a.rotation.z = -0.65;
    stage2LowerFlight.add(strut2a);

    const strut2b = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 3.0, 8), brassDarkMat);
    strut2b.position.set(-1.3, 1.15, 0);
    strut2b.rotation.z = 0.55;
    stage2UpperFlight.add(strut2b);

    // -------------------------------------------------------------------------
    // 5. Stage 3 (Ten): Nested Dual-Ring Sky Bridge & Viewing Station 3
    // -------------------------------------------------------------------------
    const sightRing3 = buildSightRing(0, 6.0, -17.5, 0, true);
    const pedestal3Outer = buildStationPedestal(-4, 6.0, -15.5, THREE.MathUtils.degToRad(20), 'dual_outer');
    const pedestal3Inner = buildStationPedestal(4, 6.0, -15.5, THREE.MathUtils.degToRad(-20), 'dual_inner');
    buildGroundedTurntablePier(0, -21, 5.65, 2.5);

    const turntable3OuterRotor = new THREE.Group();
    turntable3OuterRotor.position.set(0, 5.7, -21);
    root.add(turntable3OuterRotor);

    const turntable3InnerRotor = new THREE.Group();
    turntable3InnerRotor.position.set(0, 5.7, -21);
    root.add(turntable3InnerRotor);

    const seam3OuterMat = new THREE.MeshStandardMaterial({
      color: COLORS.goldGlow,
      emissive: COLORS.goldGlow,
      emissiveIntensity: 0.15,
      roughness: 0.25,
      metalness: 0.3
    });
    const seam3InnerMat = new THREE.MeshStandardMaterial({
      color: COLORS.goldGlow,
      emissive: COLORS.goldGlow,
      emissiveIntensity: 0.15,
      roughness: 0.25,
      metalness: 0.3
    });

    // Outer ring carries the outer brass halo + South sky-bridge lintel (Z: +0.0..+3.2 local -> -21..-17.8 world)
    const outerRingHalo = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.11, 10, 36), brassMat);
    outerRingHalo.rotation.x = Math.PI / 2;
    outerRingHalo.position.y = 0.08;
    turntable3OuterRotor.add(outerRingHalo);

    const outerLintelGroup = new THREE.Group();
    const outerDeck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.34, 3.3), limestoneMat);
    outerDeck.position.set(0, 0.13, 1.65);
    outerDeck.castShadow = true;
    outerDeck.receiveShadow = true;
    outerLintelGroup.add(outerDeck);

    for (const sx of [-1.58, 1.58]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.42, 3.26), terracottaMat);
      curb.position.set(sx, 0.18, 1.65);
      outerLintelGroup.add(curb);
    }
    const outerSeam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 3.2), seam3OuterMat);
    outerSeam.position.set(0, 0.31, 1.65);
    outerLintelGroup.add(outerSeam);
    turntable3OuterRotor.add(outerLintelGroup);

    // Inner ring carries the inner brass gear ring + North sky-bridge lintel (Z: -3.2..0.0 local -> -24.2..-21 world)
    const innerRingHalo = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.1, 10, 32), brassDarkMat);
    innerRingHalo.rotation.x = Math.PI / 2;
    innerRingHalo.position.y = 0.12;
    turntable3InnerRotor.add(innerRingHalo);

    const innerLintelGroup = new THREE.Group();
    const innerDeck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.34, 3.3), limestoneMat);
    innerDeck.position.set(0, 0.13, -1.65);
    innerDeck.castShadow = true;
    innerDeck.receiveShadow = true;
    innerLintelGroup.add(innerDeck);

    for (const sx of [-1.58, 1.58]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.42, 3.26), terracottaDeepMat);
      curb.position.set(sx, 0.18, -1.65);
      innerLintelGroup.add(curb);
    }
    const innerSeam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 3.2), seam3InnerMat);
    innerSeam.position.set(0, 0.31, -1.65);
    innerLintelGroup.add(innerSeam);
    turntable3InnerRotor.add(innerLintelGroup);

    // -------------------------------------------------------------------------
    // 6. Stage 4 (Ketsu): Seaside Belvedere Pavilion Dome & Solar Bell
    // -------------------------------------------------------------------------
    const pavilionGroup = new THREE.Group();
    pavilionGroup.position.set(0, 6.0, -28);
    root.add(pavilionGroup);

    // 8 grounded limestone columns supporting a warm terracotta cornice & ribbed open dome
    const colRadius = 4.2;
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI * 2) / 8 + Math.PI / 8;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 4.6, 12), limestoneMat);
      col.position.set(Math.sin(ang) * colRadius, 2.3, Math.cos(ang) * colRadius);
      col.castShadow = true;
      col.receiveShadow = true;
      pavilionGroup.add(col);

      const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.3, 0.84), sandstoneMat);
      plinth.position.set(Math.sin(ang) * colRadius, 0.15, Math.cos(ang) * colRadius);
      pavilionGroup.add(plinth);
    }

    const domeRing = new THREE.Mesh(new THREE.TorusGeometry(colRadius, 0.32, 10, 32), terracottaMat);
    domeRing.rotation.x = Math.PI / 2;
    domeRing.position.y = 4.65;
    domeRing.castShadow = true;
    pavilionGroup.add(domeRing);

    const domeShell = new THREE.Mesh(
      new THREE.SphereGeometry(colRadius, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.48),
      ctx.materials.glass(COLORS.limestone, 0.34)
    );
    domeShell.position.y = 4.65;
    pavilionGroup.add(domeShell);

    // Brass ribs over the pavilion dome
    for (let i = 0; i < 4; i++) {
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(colRadius + 0.04, 0.07, 8, 24, Math.PI),
        brassMat
      );
      rib.position.y = 4.65;
      rib.rotation.y = (i * Math.PI) / 4;
      pavilionGroup.add(rib);
    }

    const domeFinial = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), brassMat);
    domeFinial.position.y = 9.05;
    pavilionGroup.add(domeFinial);

    // Central Sundial Solar Bell
    const bellStand = new THREE.Group();
    pavilionGroup.add(bellStand);

    const sundialBase = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 0.35, 16), sandstoneMat);
    sundialBase.position.y = 0.175;
    sundialBase.receiveShadow = true;
    bellStand.add(sundialBase);

    const bellArch = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.08, 10, 24, Math.PI), brassMat);
    bellArch.position.y = 1.6;
    bellStand.add(bellArch);

    for (const sx of [-0.95, 0.95]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.5, 10), brassDarkMat);
      post.position.set(sx, 0.95, 0);
      bellStand.add(post);
    }

    const bellPivot = new THREE.Group();
    bellPivot.position.set(0, 2.48, 0);
    bellStand.add(bellPivot);

    const bellGlowMat = new THREE.MeshStandardMaterial({
      color: COLORS.brass,
      emissive: COLORS.goldGlow,
      emissiveIntensity: 0.2,
      roughness: 0.28,
      metalness: 0.78
    });
    const bellBody = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.72, 16), bellGlowMat);
    bellBody.position.y = -0.42;
    bellBody.castShadow = true;
    bellPivot.add(bellBody);

    const bellClapper = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), brassDarkMat);
    bellClapper.position.y = -0.82;
    bellPivot.add(bellClapper);

    // Optical sightline golden threads (illuminated as each bridge locks, and full radiance on solar bell chime)
    const buildSightlineBeam = (from: THREE.Vector3, to: THREE.Vector3): { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial } => {
      const dist = from.distanceTo(to);
      const mid = from.clone().add(to).multiplyScalar(0.5);
      const mat = new THREE.MeshStandardMaterial({
        color: COLORS.goldGlow,
        emissive: COLORS.goldGlow,
        emissiveIntensity: 1.4,
        transparent: true,
        opacity: 0.0,
        roughness: 0.2
      });
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, dist, 8), mat);
      mesh.position.copy(mid);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
      mesh.visible = false;
      root.add(mesh);
      return { mesh, mat };
    };

    const sightlineBeam1 = buildSightlineBeam(sightRing1.apertureCenterWorld, new THREE.Vector3(0, 0.35, 6));
    const sightlineBeam2 = buildSightlineBeam(sightRing2.apertureCenterWorld, new THREE.Vector3(0, 4.6, -11));
    const sightlineBeam3 = buildSightlineBeam(sightRing3.apertureCenterWorld, new THREE.Vector3(0, 8.2, -28));

    // -------------------------------------------------------------------------
    // 7. CollisionWorld WalkableVolumes & Chasm Blockers
    // -------------------------------------------------------------------------
    collision.addWalkable({
      id: 'causeway_1',
      kind: 'box',
      center: [0, -0.3, 6],
      size: [3.6, 0.3, 8.4],
      enabled: false,
      tag: 'anamorphic_causeway'
    });
    collision.addBlocker({
      id: 'blocker_chasm_1',
      center: [0, 0, 9.85],
      size: [3.8, 2.0, 0.35],
      enabled: true
    });

    collision.addWalkable({
      id: 'causeway_2',
      kind: 'stairs',
      rampAxis: '-x',
      center: [0, 3.0, -11],
      size: [8.4, 3.0, 3.6],
      enabled: false,
      tag: 'anamorphic_causeway'
    });
    collision.addBlocker({
      id: 'blocker_chasm_2',
      center: [4.15, 3.0, -11],
      size: [0.35, 2.0, 3.8],
      enabled: true
    });

    collision.addWalkable({
      id: 'causeway_3',
      kind: 'box',
      center: [0, 5.7, -21],
      size: [3.6, 0.3, 6.4],
      enabled: false,
      tag: 'anamorphic_causeway'
    });
    collision.addBlocker({
      id: 'blocker_chasm_3',
      center: [0, 6.0, -17.85],
      size: [3.8, 2.0, 0.35],
      enabled: true
    });

    // -------------------------------------------------------------------------
    // 8. Puzzle State Machine (Kishotenketsu 4-Step Progression)
    // -------------------------------------------------------------------------
    const state = {
      step1: 2, // 90 deg off (target: 0)
      angle1: 2 * STEP_RAD,
      locked1: false,

      step2: 5, // 225 deg off (target: 0)
      angle2: 5 * STEP_RAD,
      locked2: false,

      step3Outer: 3, // 135 deg off (target: 0)
      angle3Outer: 3 * STEP_RAD,
      step3Inner: 6, // 270 deg off (target: 0)
      angle3Inner: 6 * STEP_RAD,
      locked3: false,

      bellChimed: false,
      sightlinesLit: false,
      bellSwingEnergy: 0,
      photoResonances: 0
    };

    const companion = ctx.createCompanion([-2.4, 0, 15.5]);
    companion.setState('lead');
    companion.setTarget(new THREE.Vector3(2.8, 0, 11.8));
    companion.say('站在黄铜视窗前转动石盘，让分离的石拱在视线里合二为一吧。', 6);

    const refreshHud = () => {
      const lockedCount = (state.locked1 ? 1 : 0) + (state.locked2 ? 1 : 0) + (state.locked3 ? 1 : 0);
      ctx.hud.setObjectives([
        {
          id: 'ki_bridge_1',
          label: '起 · 一号视窗对齐下池单拱石桥',
          done: state.locked1
        },
        {
          id: 'sho_bridge_2',
          label: '承 · 二号视窗对齐东台分裂石阶',
          done: state.locked2
        },
        {
          id: 'ten_bridge_3',
          label: '转 · 三号视窗对齐双环嵌套天桥',
          done: state.locked3
        },
        {
          id: 'ketsu_bell',
          label: '合 · 步入海滨穹顶敲响日晷铜钟',
          done: state.bellChimed
        }
      ]);

      ctx.hud.setStatusBadge(
        state.bellChimed
          ? '全庭错视光线已贯通 · 3/3 桥锁合'
          : `透视对齐进度 ${lockedCount}/3`
      );

      if (!state.locked1) {
        ctx.hud.setHint('面向 1 号黄铜视窗，按 [E] 或点击下方按钮旋转 1 号转盘，使石拱对齐锁合。');
      } else if (!state.locked2) {
        ctx.hud.setHint('沿 1 号石桥与东侧阶梯登上二层，操作 2 号转盘对齐分裂石阶。');
      } else if (!state.locked3) {
        ctx.hud.setHint('沿石阶登上三层北挑台，分别旋转 3 号外环与内环，使两段过梁连成天桥。');
      } else if (!state.bellChimed) {
        ctx.hud.setHint('三座错视石桥已全部锁合！跨越天桥前往海滨穹顶，按 [E] 敲响日晷铜钟。');
      } else {
        ctx.hud.setHint('日晷铜钟已点亮全庭三道金色透视光线！可切换 [V] 鸟瞰或 [P] 拍照留念。');
      }

      const actions: CustomActionButton[] = [
        {
          id: 'act_rot_1',
          label: state.locked1 ? '1号拱桥已锁' : `转1号盘 (${state.step1 * 45}°)`,
          hotkey: '1',
          active: state.locked1,
          onClick: () => rotateTurntable1(1)
        },
        {
          id: 'act_rot_2',
          label: state.locked2 ? '2号石阶已锁' : `转2号盘 (${state.step2 * 45}°)`,
          hotkey: '2',
          active: state.locked2,
          onClick: () => rotateTurntable2(1)
        },
        {
          id: 'act_rot_3_outer',
          label: state.locked3 ? '3号外环已锁' : `转3号外环 (${state.step3Outer * 45}°)`,
          hotkey: '3',
          active: state.locked3 || state.step3Outer === 0,
          onClick: () => rotateTurntable3Outer(1)
        },
        {
          id: 'act_rot_3_inner',
          label: state.locked3 ? '3号内环已锁' : `转3号内环 (${state.step3Inner * 45}°)`,
          hotkey: '4',
          active: state.locked3 || state.step3Inner === 0,
          onClick: () => rotateTurntable3Inner(1)
        }
      ];
      ctx.hud.setCustomActions(actions);
    };

    const evaluateStage1 = (playFeedback: boolean) => {
      const targetAngle = state.step1 * STEP_RAD;
      const evalResult = evaluatePerspectiveAlignment(0, targetAngle);
      sightRing1.guideHaloMat.emissiveIntensity = evalResult.aligned ? 1.5 : 0.2 + evalResult.closeness * 0.7;
      pedestal1.indicatorMat.emissiveIntensity = evalResult.aligned ? 1.6 : 0.2 + evalResult.closeness * 0.65;
      seam1Mat.emissiveIntensity = evalResult.aligned ? 1.55 : 0.15 + evalResult.closeness * 0.35;

      if (evalResult.aligned && !state.locked1) {
        state.locked1 = true;
        collision.setWalkableEnabled('causeway_1', true);
        collision.setBlockerEnabled('blocker_chasm_1', false);
        sightlineBeam1.mesh.visible = true;
        sightlineBeam1.mat.opacity = 0.42;
        ctx.setInteractableLabel('dial_station_1', '1 号石拱桥已锁合');
        if (playFeedback) {
          ctx.audio.playChime(1);
          ctx.hud.showToast('1 号透视石拱锁合！下池通道已开启');
          companion.setState('lead');
          companion.setTarget(new THREE.Vector3(8, 3, -11));
          companion.say('石拱真的接上了！我们从东侧阶梯去二层吧。', 5);
        }
      }
      refreshHud();
    };

    const evaluateStage2 = (playFeedback: boolean) => {
      const targetAngle = state.step2 * STEP_RAD;
      const evalResult = evaluatePerspectiveAlignment(0, targetAngle);
      sightRing2.guideHaloMat.emissiveIntensity = evalResult.aligned ? 1.5 : 0.2 + evalResult.closeness * 0.7;
      pedestal2.indicatorMat.emissiveIntensity = evalResult.aligned ? 1.6 : 0.2 + evalResult.closeness * 0.65;
      seam2Mat.emissiveIntensity = evalResult.aligned ? 1.55 : 0.15 + evalResult.closeness * 0.35;

      if (evalResult.aligned && !state.locked2) {
        state.locked2 = true;
        collision.setWalkableEnabled('causeway_2', true);
        collision.setBlockerEnabled('blocker_chasm_2', false);
        sightlineBeam2.mesh.visible = true;
        sightlineBeam2.mat.opacity = 0.42;
        ctx.setInteractableLabel('dial_station_2', '2 号石阶桥已锁合');
        if (playFeedback) {
          ctx.audio.playChime(3);
          ctx.hud.showToast('2 号分裂石阶锁合！通往三层上廊已开启');
          companion.setState('lead');
          companion.setTarget(new THREE.Vector3(0, 6, -15.5));
          companion.say('分裂的石阶拼成了一条完整的长梯！三层还有双环机关。', 5);
        }
      }
      refreshHud();
    };

    const evaluateStage3 = (playFeedback: boolean) => {
      const evalOuter = evaluatePerspectiveAlignment(0, state.step3Outer * STEP_RAD);
      const evalInner = evaluatePerspectiveAlignment(0, state.step3Inner * STEP_RAD);
      const combinedCloseness = (evalOuter.closeness + evalInner.closeness) * 0.5;
      const bothAligned = evalOuter.aligned && evalInner.aligned;

      pedestal3Outer.indicatorMat.emissiveIntensity = evalOuter.aligned ? 1.5 : 0.2 + evalOuter.closeness * 0.65;
      pedestal3Inner.indicatorMat.emissiveIntensity = evalInner.aligned ? 1.5 : 0.2 + evalInner.closeness * 0.65;
      seam3OuterMat.emissiveIntensity = evalOuter.aligned ? 1.55 : 0.15 + evalOuter.closeness * 0.35;
      seam3InnerMat.emissiveIntensity = evalInner.aligned ? 1.55 : 0.15 + evalInner.closeness * 0.35;
      sightRing3.guideHaloMat.emissiveIntensity = bothAligned ? 1.65 : 0.2 + combinedCloseness * 0.7;

      if (bothAligned && !state.locked3) {
        state.locked3 = true;
        collision.setWalkableEnabled('causeway_3', true);
        collision.setBlockerEnabled('blocker_chasm_3', false);
        sightlineBeam3.mesh.visible = true;
        sightlineBeam3.mat.opacity = 0.48;
        ctx.setInteractableLabel('dial_station_3_outer', '3 号双环天桥已锁合');
        ctx.setInteractableLabel('dial_station_3_inner', '3 号双环天桥已锁合');
        if (playFeedback) {
          ctx.audio.playChime(5);
          ctx.hud.showToast('3 号双环天桥锁合！海滨观景穹顶已连通');
          companion.setState('lead');
          companion.setTarget(new THREE.Vector3(0, 6, -26));
          companion.say('内外双环完全重合了！快去海滨穹顶敲响日晷铜钟！', 5);
        }
      }
      refreshHud();
    };

    const rotateTurntable1 = (deltaSteps: number, playFeedback = true) => {
      if (state.locked1) {
        if (playFeedback) ctx.hud.showToast('1 号下池石拱桥已锁定');
        return;
      }
      state.step1 = (state.step1 + deltaSteps + STEP_COUNT) % STEP_COUNT;
      if (playFeedback) ctx.audio.playInteract();
      evaluateStage1(playFeedback);
    };

    const rotateTurntable2 = (deltaSteps: number, playFeedback = true) => {
      if (state.locked2) {
        if (playFeedback) ctx.hud.showToast('2 号分裂石阶桥已锁定');
        return;
      }
      state.step2 = (state.step2 + deltaSteps + STEP_COUNT) % STEP_COUNT;
      if (playFeedback) ctx.audio.playInteract();
      evaluateStage2(playFeedback);
    };

    const rotateTurntable3Outer = (deltaSteps: number, playFeedback = true) => {
      if (state.locked3) {
        if (playFeedback) ctx.hud.showToast('3 号双环天桥已锁定');
        return;
      }
      state.step3Outer = (state.step3Outer + deltaSteps + STEP_COUNT) % STEP_COUNT;
      if (playFeedback) ctx.audio.playInteract();
      evaluateStage3(playFeedback);
    };

    const rotateTurntable3Inner = (deltaSteps: number, playFeedback = true) => {
      if (state.locked3) {
        if (playFeedback) ctx.hud.showToast('3 号双环天桥已锁定');
        return;
      }
      state.step3Inner = (state.step3Inner + deltaSteps + STEP_COUNT) % STEP_COUNT;
      if (playFeedback) ctx.audio.playInteract();
      evaluateStage3(playFeedback);
    };

    const chimeSolarBell = (playFeedback = true) => {
      if (!state.locked1 || !state.locked2 || !state.locked3) {
        if (playFeedback) {
          ctx.audio.playInteract();
          ctx.hud.showToast('请先锁合全部三座错视石桥，再敲响海滨日晷铜钟');
        }
        return;
      }
      state.bellChimed = true;
      state.sightlinesLit = true;
      state.bellSwingEnergy = 1.0;
      bellGlowMat.emissiveIntensity = 1.5;
      sightlineBeam1.mesh.visible = true;
      sightlineBeam2.mesh.visible = true;
      sightlineBeam3.mesh.visible = true;
      sightlineBeam1.mat.opacity = 0.78;
      sightlineBeam2.mat.opacity = 0.78;
      sightlineBeam3.mat.opacity = 0.85;
      if (playFeedback) {
        ctx.audio.playAwakenChord();
        ctx.audio.playChime(6);
        ctx.hud.showToast('日晷铜钟鸣响！全庭三道金色透视光线已点亮');
        companion.setState('celebrate');
        companion.say('整座海岸庭院的视线都连成金色光网了！太美了！', 6);
      }
      refreshHud();
    };

    // Register physical interactables at all 3 viewing stations + belvedere solar bell
    ctx.registerInteractable({
      id: 'dial_station_1',
      label: '旋转 1 号下池石拱转盘 (+45°)',
      object: pedestal1.group,
      radius: 4.8,
      hint: '透过 1 号黄铜视窗观察对齐角度',
      onInteract: () => rotateTurntable1(1)
    });

    ctx.registerInteractable({
      id: 'dial_station_2',
      label: '旋转 2 号分裂石阶转盘 (+45°)',
      object: pedestal2.group,
      radius: 4.8,
      hint: '透过 2 号黄铜视窗将两段石阶拼合',
      onInteract: () => rotateTurntable2(1)
    });

    ctx.registerInteractable({
      id: 'dial_station_3_outer',
      label: '旋转 3 号天桥外环转盘 (+45°)',
      object: pedestal3Outer.group,
      radius: 4.8,
      hint: '对齐外环南侧过梁',
      onInteract: () => rotateTurntable3Outer(1)
    });

    ctx.registerInteractable({
      id: 'dial_station_3_inner',
      label: '旋转 3 号天桥内环转盘 (+45°)',
      object: pedestal3Inner.group,
      radius: 4.8,
      hint: '对齐内环北侧过梁',
      onInteract: () => rotateTurntable3Inner(1)
    });

    ctx.registerInteractable({
      id: 'belvedere_solar_bell',
      label: '敲响海滨穹顶日晷铜钟',
      object: bellStand,
      radius: 4.5,
      hint: '点亮全庭三道金色透视光线',
      onInteract: () => chimeSolarBell(true)
    });

    const unsubPhoto = ctx.onPhotoTaken(() => {
      if (state.locked1 || state.locked2 || state.locked3) {
        state.photoResonances += 1;
        ctx.audio.playChime(4);
        ctx.hud.showToast('光学取景共鸣！已记录海岸错视回廊瞬间');
      }
    });

    // Initialize visual glows & HUD
    evaluateStage1(false);
    evaluateStage2(false);
    evaluateStage3(false);
    refreshHud();

    // Helper for smooth angular interpolation along shortest arc
    const dampAngle = (current: number, target: number, lambda: number, dt: number): number => {
      const diff = normalizeAngleRad(target - current);
      return current + diff * (1 - Math.exp(-lambda * dt));
    };

    const syncRotorTransforms = (dt: number, elapsed: number) => {
      state.angle1 = dampAngle(state.angle1, state.step1 * STEP_RAD, 8.5, dt);
      state.angle2 = dampAngle(state.angle2, state.step2 * STEP_RAD, 8.5, dt);
      state.angle3Outer = dampAngle(state.angle3Outer, state.step3Outer * STEP_RAD, 8.5, dt);
      state.angle3Inner = dampAngle(state.angle3Inner, state.step3Inner * STEP_RAD, 8.5, dt);

      turntable1Rotor.rotation.y = state.angle1;
      pedestal1.wheel.rotation.y = -state.angle1;

      turntable2Rotor.rotation.y = state.angle2;
      pedestal2.wheel.rotation.y = -state.angle2;

      turntable3OuterRotor.rotation.y = state.angle3Outer;
      pedestal3Outer.wheel.rotation.y = -state.angle3Outer;

      turntable3InnerRotor.rotation.y = state.angle3Inner;
      pedestal3Inner.wheel.rotation.y = -state.angle3Inner;

      // Subtle artistic anamorphic separation when misaligned; snaps flush (0 offset) when locked!
      const split1 = state.locked1 ? 0 : 0.28 + Math.sin(elapsed * 1.4) * 0.05;
      stage1HalfSouth.position.set(0, split1 * 0.5, split1);
      stage1HalfNorth.position.set(0, -split1 * 0.35, -split1);

      const split2 = state.locked2 ? 0 : 0.32 + Math.cos(elapsed * 1.3) * 0.05;
      stage2LowerFlight.position.set(split2, -split2 * 0.3, 0);
      stage2UpperFlight.position.set(-split2, split2 * 0.35, 0);

      const split3Outer = state.locked3 ? 0 : 0.26 + Math.sin(elapsed * 1.5) * 0.04;
      const split3Inner = state.locked3 ? 0 : 0.26 + Math.cos(elapsed * 1.5) * 0.04;
      outerLintelGroup.position.set(0, split3Outer * 0.4, split3Outer);
      innerLintelGroup.position.set(0, -split3Inner * 0.3, -split3Inner);

      // Gentle sea shimmer & drifting clouds
      seaWater.position.y = -1.15 + Math.sin(elapsed * 0.9) * 0.035;
      for (let i = 0; i < clouds.length; i++) {
        clouds[i].position.x += Math.sin(elapsed * 0.08 + i) * dt * 0.15;
      }

      // Bell pendulum harmonic swing when chimed
      if (state.bellSwingEnergy > 0.001) {
        state.bellSwingEnergy = Math.max(0, state.bellSwingEnergy - dt * 0.22);
        bellPivot.rotation.z = Math.sin(elapsed * 5.2) * 0.34 * state.bellSwingEnergy;
      } else {
        bellPivot.rotation.z = Math.sin(elapsed * 0.9) * 0.025;
      }

      // Subtle pulse on illuminated sightline beams
      if (state.sightlinesLit) {
        const pulse = 1.35 + Math.sin(elapsed * 2.6) * 0.25;
        sightlineBeam1.mat.emissiveIntensity = pulse;
        sightlineBeam2.mat.emissiveIntensity = pulse;
        sightlineBeam3.mat.emissiveIntensity = pulse;
      }
    };

    // Snap initial transforms immediately on mount
    syncRotorTransforms(1.0, 0);

    return {
      update(dt, runtimeState) {
        syncRotorTransforms(dt, runtimeState.elapsed);
      },

      getStateSnapshot() {
        return {
          stage1: { step: state.step1, locked: state.locked1 },
          stage2: { step: state.step2, locked: state.locked2 },
          stage3: {
            outerStep: state.step3Outer,
            innerStep: state.step3Inner,
            locked: state.locked3
          },
          bellChimed: state.bellChimed,
          sightlinesLit: state.sightlinesLit,
          blueprintPassed: builtBlueprint.audit.passed
        };
      },

      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];

        // 1. Verify all 3 chasms are initially blocked (support falls to basin floor -1.8m)
        const pre1 = collision.sampleSupportHeight(0, 6, 0.0, 0.85, courtyardTerrainHeight);
        const pre2 = collision.sampleSupportHeight(0, -11, 4.5, 0.85, courtyardTerrainHeight);
        const pre3 = collision.sampleSupportHeight(0, -21, 6.0, 0.85, courtyardTerrainHeight);
        const initiallyBlocked =
          pre1.supportId === null &&
          pre1.height < -1.0 &&
          pre2.supportId === null &&
          pre2.height < -1.0 &&
          pre3.supportId === null &&
          pre3.height < -1.0;
        steps.push(`initial_chasms_blocked:${initiallyBlocked}`);

        // 2. Rotate Stage 1 to a misaligned step (step 2 -> 3) and assert causeway_1 remains blocked
        rotateTurntable1(1, false);
        const mis1 = collision.sampleSupportHeight(0, 6, 0.0, 0.85, courtyardTerrainHeight);
        const stage1StaysBlockedWhenMisaligned = !state.locked1 && mis1.supportId === null;
        steps.push(`stage1_misaligned_blocked:${stage1StaysBlockedWhenMisaligned}`);

        // 3. Rotate Stage 1 until aligned (step 3 -> 0) and verify causeway_1 unlocks at Y = 0.0m
        for (let i = 0; i < STEP_COUNT && !state.locked1; i++) {
          rotateTurntable1(1, false);
        }
        const post1 = collision.sampleSupportHeight(0, 6, 0.0, 0.85, courtyardTerrainHeight);
        const stage1Unlocked = state.locked1 && post1.supportId === 'causeway_1' && Math.abs(post1.height - 0.0) < 0.05;
        steps.push(`stage1_aligned_unlocked:${stage1Unlocked}`);

        // 4. Rotate Stage 2 until aligned and verify stair causeway_2 unlocks at mid-stair Y = 4.5m
        for (let i = 0; i < STEP_COUNT && !state.locked2; i++) {
          rotateTurntable2(1, false);
        }
        const post2 = collision.sampleSupportHeight(0, -11, 4.5, 0.85, courtyardTerrainHeight);
        const stage2Unlocked = state.locked2 && post2.supportId === 'causeway_2' && Math.abs(post2.height - 4.5) < 0.15;
        steps.push(`stage2_aligned_unlocked:${stage2Unlocked}`);

        // 5. Align Stage 3 Outer Ring first while Inner Ring stays misaligned -> causeway_3 must remain blocked
        for (let i = 0; i < STEP_COUNT && state.step3Outer !== 0; i++) {
          rotateTurntable3Outer(1, false);
        }
        const half3 = collision.sampleSupportHeight(0, -21, 6.0, 0.85, courtyardTerrainHeight);
        const stage3RequiresBothRings = !state.locked3 && half3.supportId === null;
        steps.push(`stage3_dual_ring_guard:${stage3RequiresBothRings}`);

        // 6. Align Stage 3 Inner Ring -> causeway_3 unlocks at Y = 6.0m
        for (let i = 0; i < STEP_COUNT && !state.locked3; i++) {
          rotateTurntable3Inner(1, false);
        }
        const post3 = collision.sampleSupportHeight(0, -21, 6.0, 0.85, courtyardTerrainHeight);
        const stage3Unlocked = state.locked3 && post3.supportId === 'causeway_3' && Math.abs(post3.height - 6.0) < 0.05;
        steps.push(`stage3_aligned_unlocked:${stage3Unlocked}`);

        // 7. Chime Belvedere Solar Bell to illuminate all courtyard sightlines
        chimeSolarBell(false);
        const bellCompleted = state.bellChimed && state.sightlinesLit;
        steps.push(`ketsu_solar_bell_completed:${bellCompleted}`);

        const passed =
          initiallyBlocked &&
          stage1StaysBlockedWhenMisaligned &&
          stage1Unlocked &&
          stage2Unlocked &&
          stage3RequiresBothRings &&
          stage3Unlocked &&
          bellCompleted &&
          builtBlueprint.audit.passed;

        return {
          passed,
          steps,
          details: {
            causeway1Height: Number(post1.height.toFixed(2)),
            causeway2MidHeight: Number(post2.height.toFixed(2)),
            causeway3Height: Number(post3.height.toFixed(2)),
            blueprintAuditPassed: builtBlueprint.audit.passed,
            narrowPassageWarnings: builtBlueprint.audit.narrowPassageWarnings.length
          }
        };
      },

      dispose() {
        unsubPhoto();
        ctx.audio.stopAmbience();
        ctx.hud.setCustomActions([]);
        ctx.unregisterInteractable('dial_station_1');
        ctx.unregisterInteractable('dial_station_2');
        ctx.unregisterInteractable('dial_station_3_outer');
        ctx.unregisterInteractable('dial_station_3_inner');
        ctx.unregisterInteractable('belvedere_solar_bell');
        atmosphere?.dispose();
        if (root.parent) {
          root.parent.remove(root);
        }
        disposeObjectTree(root);
      }
    };
  }
};

export default d19AnamorphicPavilion;
