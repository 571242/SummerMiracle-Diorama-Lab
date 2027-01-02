import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import type { DioramaContext, DioramaInstance, DioramaModule } from '../../engine/types';
import blueprintData from './blueprint.json';

interface GearChamberState {
  id: string;
  crankId: string;
  label: string;
  elevationY: number;
  center: [number, number, number];
  crankPos: [number, number, number];
  stepIndex: number; // 0..3 -> 0, 90, 180, 270 deg; aligned when stepIndex === 0
  currentRad: number;
  targetRad: number;
  crankRad: number;
  crankTargetRad: number;
  aligned: boolean;
  chimeStep: number;
  chamberGroup: THREE.Group;
  runeStrip: THREE.Mesh;
  arrowMesh: THREE.Mesh;
  crankWheel: THREE.Group;
  crankRing: THREE.Mesh;
  crankConsole: THREE.Group;
  nextLeadTarget: THREE.Vector3;
}

const d15ClockworkBellTower: DioramaModule = {
  meta: {
    id: 'd15_clockwork_bell_tower',
    title: 'D15 巨型发条钟楼内部',
    subtitle: '30m × 25m 垂直发条钟楼 × 三层 90° 可旋转齿轮室廊桥 × 彩窗钟摆共鸣',
    theme: '黄金暖光彩绘礼拜堂 / 巨型黄铜机械钟楼内部',
    mechanics: ['90° 索引齿轮室旋转', '动态立体廊桥连通', '同心螺旋垂直登顶', '顶层大钟钟摆共鸣', 'AI 同伴领路与拍照共鸣'],
    tags: ['3D', 'interior', 'clockwork', 'vertical', 'gear-puzzle', 'bell-tower', 'companion', 'photography'],
    inspirations: ['Monument Valley (几何旋转连通廊桥)', 'The Legend of Zelda (巨型机械钟楼内部机关)', 'TOEM (彩窗与钟摆拍照共鸣)'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 12],
    spawnLookAt: [0, 6.5, -2],
    boundsRadius: 16
  },

  create(ctx: DioramaContext): DioramaInstance {
    // Track dynamic alignment flags for deterministic 2D terrainHeightSampler(x, z)
    const alignedFlags = [false, false, false];

    const towerTerrainHeight = (x: number, z: number): number => {
      // 1. Central Belfry Deck (Y = 12.0m): X in [-3.0, 2.9], Z in [-3.0, 3.0]
      if (x >= -3.0 && x <= 2.9 && z >= -3.0 && z <= 3.0) {
        return 12.0;
      }

      // 2. Stair 3 -> 4 (Belfry Ascent, Y = 9.0 -> 12.0m): X in [-3.0, 3.0], Z in [-5.0, -3.0)
      if (x >= -3.0 && x <= 3.0 && z >= -5.0 && z < -3.0) {
        return 9.0 + THREE.MathUtils.clamp((3.0 - x) / 2.0, 0, 3.0);
      }

      // 3. Tier 3 North-Inner Landing (Y = 9.0m): X in (3.0, 5.2], Z in [-5.0, -3.0)
      if (x > 3.0 && x <= 5.2 && z >= -5.0 && z < -3.0) {
        return 9.0;
      }

      // 4. Gear Chamber 3 Catwalk (Y = 9.0m when aligned): X in (3.0, 5.2], Z in [-3.0, 4.0)
      if (x > 3.0 && x <= 5.2 && z >= -3.0 && z < 4.0) {
        return alignedFlags[2] ? 9.0 : 0.0;
      }

      // 5. Tier 3 South-Inner Landing (Y = 9.0m): X in [1.0, 5.2], Z in [4.0, 7.2]
      if (x >= 1.0 && x <= 5.2 && z >= 4.0 && z <= 7.2) {
        return 9.0;
      }

      // 6. Stair 2 -> 3 (Y = 6.0 -> 9.0m): X in [-5.0, 1.0), Z in [5.0, 7.2]
      if (x >= -5.0 && x < 1.0 && z >= 5.0 && z <= 7.2) {
        return 6.0 + THREE.MathUtils.clamp((x + 5.0) / 2.0, 0, 3.0);
      }

      // 7. Tier 2 South-West Landing (Y = 6.0m): X in [-7.2, -5.0), Z in [3.0, 7.2]
      if (x >= -7.2 && x < -5.0 && z >= 3.0 && z <= 7.2) {
        return 6.0;
      }

      // 8. Gear Chamber 2 Catwalk (Y = 6.0m when aligned): X in [-7.2, -4.8], Z in [-5.0, 3.0)
      if (x >= -7.2 && x <= -4.8 && z >= -5.0 && z < 3.0) {
        return alignedFlags[1] ? 6.0 : 0.0;
      }

      // 9. Tier 2 North-West Landing (Y = 6.0m): X in [-7.2, -1.0), Z in [-9.2, -5.0)
      if (x >= -7.2 && x < -1.0 && z >= -9.2 && z < -5.0) {
        return 6.0;
      }

      // 10. Stair 1 -> 2 (Y = 3.0 -> 6.0m): X in [-1.0, 5.0], Z in [-9.2, -6.8]
      if (x >= -1.0 && x <= 5.0 && z >= -9.2 && z <= -6.8) {
        return 3.0 + THREE.MathUtils.clamp((5.0 - x) / 2.0, 0, 3.0);
      }

      // 11. Tier 1 North-East Landing (Y = 3.0m): X in (5.0, 9.2], Z in [-9.2, -7.0]
      if (x > 5.0 && x <= 9.2 && z >= -9.2 && z <= -7.0) {
        return 3.0;
      }

      // 12. Gear Chamber 1 Catwalk (Y = 3.0m when aligned): X in [6.8, 9.2], Z in (-7.0, 0.0)
      if (x >= 6.8 && x <= 9.2 && z > -7.0 && z < 0.0) {
        return alignedFlags[0] ? 3.0 : 0.0;
      }

      // 13. Tier 1 East Landing (Y = 3.0m): X in [6.8, 11.2], Z in [0.0, 4.0]
      if (x >= 6.8 && x <= 11.2 && z >= 0.0 && z <= 4.0) {
        return 3.0;
      }

      // 14. Stair 0 -> 1 (Y = 0.0 -> 3.0m): X in [8.8, 11.2], Z in (4.0, 10.0]
      if (x >= 8.8 && x <= 11.2 && z > 4.0 && z <= 10.0) {
        return THREE.MathUtils.clamp((10.0 - z) / 2.0, 0, 3.0);
      }

      // Ground Chapel Atrium & Outer Ring (Y = 0.0m)
      return 0.0;
    };

    const refreshTerrainSampler = () => {
      ctx.setTerrainHeightSampler((x, z) => towerTerrainHeight(x, z));
    };
    refreshTerrainSampler();

    const root = new THREE.Group();
    ctx.scene.add(root);

    // Apply modular Godot-aligned kit placements from blueprint.json;
    // skip hero/clockwork assemblies that we build with rich animated geometry below.
    // Exclude hollow outer drum, open belfry canopy, hanging pendulum, and rotating gear assemblies
    // from static auto-colliders since we register explicit stacked & dynamic volumes below.
    ctx.applyBlueprint(
      blueprintData as DioramaBlueprint,
      [
        'tower_clock_drum',
        'north_stained_chapel',
        'stained_window_west',
        'stained_window_east',
        'stained_window_nw',
        'stained_window_ne',
        'crank_lower_gear',
        'crank_middle_gear',
        'crank_upper_gear',
        'gear_pillar_1',
        'gear_pillar_2',
        'gear_pillar_3',
        'gear_chamber_1',
        'gear_chamber_2',
        'gear_chamber_3',
        'belfry_spire_frame',
        'belfry_bell_pendulum'
      ],
      {
        autoCollide: true,
        excludeCollisionIds: [
          'tower_clock_drum',
          'belfry_spire_frame',
          'belfry_bell_pendulum',
          'gear_pillar_1',
          'gear_pillar_2',
          'gear_pillar_3',
          'gear_chamber_1',
          'gear_chamber_2',
          'gear_chamber_3'
        ]
      }
    );

    // Warm golden-dusk cathedral atmosphere
    const atmosphere = ctx.applyAtmosphere?.(
      {
        mood: 'twilight',
        skyZenith: 0x1c1c34,
        skyHorizon: 0x282742,
        skyGround: 0x262238,
        fogColor: 0x322d4a,
        fogDensity: 0.0085,
        sunColor: 0xffe6ba,
        sunIntensity: 1.35,
        sunPosition: [16, 30, 14],
        hemiSkyColor: 0xffdfaa,
        hemiGroundColor: 0x3b3556,
        hemiIntensity: 0.95
      },
      {
        shadowFrustumExtent: 26,
        practicalLights: [
          { position: [0, 5.5, 4], color: 0xffc978, intensity: 2.2, distance: 18, decay: 1.5 },
          { position: [0, 16.5, 0], color: 0xffd78a, intensity: 1.8, distance: 18, decay: 1.5 },
          { position: [0, 9.5, -8.5], color: 0xffa96b, intensity: 1.2, distance: 16, decay: 1.5 }
        ]
      }
    );

    // Shared materials (lightweight toon/glow palette)
    const stoneWallMat = ctx.materials.toon(ctx.palette.wallCream, { surface: 'stone' });
    const stoneDarkMat = ctx.materials.toon(0x55526e, { surface: 'stone' });
    const oakMat = ctx.materials.toon(ctx.palette.oakWarm, { surface: 'timber' });
    const timberMat = ctx.materials.toon(ctx.palette.woodAccent, { surface: 'timber' });
    const brassMat = ctx.materials.toon(0xd9a84e);
    const bronzeMat = ctx.materials.toon(0xb87d44);
    const gildedMat = ctx.materials.toon(0xefc86a);
    const ironMat = ctx.materials.toon(0x46485e);

    // =========================================================================
    // 1. 30m DIAMETER × 25m TALL CLOCKWORK TOWER BASE & OUTER DRUM
    // =========================================================================
    const towerFloor = new THREE.Mesh(
      new THREE.CylinderGeometry(15.2, 15.8, 1.2, 24),
      stoneDarkMat
    );
    towerFloor.position.set(0, -0.62, 0);
    towerFloor.receiveShadow = true;
    root.add(towerFloor);

    // Decorative brass inlaid compass & gear pattern on the ground atrium floor
    const floorBrassRingOuter = new THREE.Mesh(
      new THREE.TorusGeometry(11.5, 0.08, 6, 36),
      brassMat
    );
    floorBrassRingOuter.rotation.x = Math.PI / 2;
    floorBrassRingOuter.position.y = 0.02;
    const floorBrassRingInner = new THREE.Mesh(
      new THREE.TorusGeometry(6.5, 0.07, 6, 28),
      bronzeMat
    );
    floorBrassRingInner.rotation.x = Math.PI / 2;
    floorBrassRingInner.position.y = 0.02;
    root.add(floorBrassRingOuter, floorBrassRingInner);

    // Outer 30m-diameter masonry buttress piers (open south-front cutaway arc for unobstructed orbit & entry views)
    const drumRadius = 14.6;
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const px = Math.cos(angle) * drumRadius;
      const pz = Math.sin(angle) * drumRadius;
      // Keep the South-front cutaway arc open above floor level so orbit & first-person views stay unobstructed
      if (pz > 9.5) continue;

      const pier = new THREE.Mesh(new THREE.BoxGeometry(1.15, 20.5, 1.15), stoneWallMat);
      pier.position.set(px, 10.25, pz);
      pier.rotation.y = -angle;
      pier.castShadow = true;
      pier.receiveShadow = true;
      root.add(pier);

      // Decorative vertical brass drive rod inside alternating piers
      if (i % 2 === 0) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 19.5, 8), brassMat);
        rod.position.set(Math.cos(angle) * (drumRadius - 0.85), 9.8, Math.sin(angle) * (drumRadius - 0.85));
        root.add(rod);
      }
    }

    // Horizontal stone & brass ring cornices at Y = 6.5m, 13.0m, 20.2m (radius 14.6m, open south cutaway arc)
    for (const [ry, mat, thickness] of [
      [6.5, stoneWallMat, 0.3],
      [13.0, brassMat, 0.24],
      [20.2, stoneWallMat, 0.38]
    ] as const) {
      const cornice = new THREE.Mesh(new THREE.TorusGeometry(drumRadius, thickness, 8, 32, Math.PI * 1.45), mat);
      cornice.rotation.x = Math.PI / 2;
      cornice.rotation.z = -Math.PI * 1.225;
      cornice.position.y = ry;
      root.add(cornice);
    }

    // Giant translucent illuminated clock face mounted on the South-Upper arch (facing inward & visible in orbit)
    const clockFaceGroup = new THREE.Group();
    clockFaceGroup.position.set(0, 16.5, -13.8);
    const clockRim = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.24, 8, 28), gildedMat);
    const clockDial = new THREE.Mesh(
      new THREE.CylinderGeometry(4.05, 4.05, 0.12, 24),
      ctx.materials.toon(ctx.palette.sunGold, { emissive: ctx.palette.lampWarm, emissiveIntensity: 0.45 })
    );
    clockDial.rotation.x = Math.PI / 2;
    clockFaceGroup.add(clockRim, clockDial);

    for (let h = 0; h < 12; h++) {
      const a = (h / 12) * Math.PI * 2;
      const tick = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, h % 3 === 0 ? 0.65 : 0.38, 0.18),
        ironMat
      );
      tick.position.set(Math.sin(a) * 3.35, Math.cos(a) * 3.35, 0.1);
      tick.rotation.z = -a;
      clockFaceGroup.add(tick);
    }

    const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.3, 0.16), ironMat);
    hourHand.position.set(0, 0.9, 0.16);
    const hourPivot = new THREE.Group();
    hourPivot.add(hourHand);

    const minuteHand = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.25, 0.16), bronzeMat);
    minuteHand.position.set(0, 1.3, 0.22);
    const minutePivot = new THREE.Group();
    minutePivot.add(minuteHand);

    clockFaceGroup.add(hourPivot, minutePivot);
    root.add(clockFaceGroup);

    // =========================================================================
    // 2. KIT_D03_SALT_LAKE HEROES: STAINED CHAPEL & 4 STAINED GLASS WINDOWS
    // =========================================================================
    const stainedGlassMaterials: THREE.MeshStandardMaterial[] = [];

    const createStainedGlassAssembly = (
      x: number,
      y: number,
      z: number,
      rotYDeg: number,
      width = 2.73,
      height = 3.6
    ): THREE.Group => {
      const win = new THREE.Group();
      win.position.set(x, y, z);
      win.rotation.y = THREE.MathUtils.degToRad(rotYDeg);

      // Stone gothic window frame
      const frameW = 0.22;
      const leftJamb = new THREE.Mesh(new THREE.BoxGeometry(frameW, height, 0.24), stoneWallMat);
      leftJamb.position.set(-width * 0.5 + frameW * 0.5, height * 0.5, 0);
      const rightJamb = new THREE.Mesh(new THREE.BoxGeometry(frameW, height, 0.24), stoneWallMat);
      rightJamb.position.set(width * 0.5 - frameW * 0.5, height * 0.5, 0);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(width + 0.16, 0.24, 0.34), stoneWallMat);
      sill.position.set(0, 0.12, 0);
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(width + 0.16, 0.28, 0.28), stoneWallMat);
      lintel.position.set(0, height - 0.14, 0);
      win.add(leftJamb, rightJamb, sill, lintel);

      // 3-panel stained glass mosaic (sapphire, amber-gold, rose-coral)
      const paneColors = [0x6fb3e0, 0xffca7a, 0xe89b8b];
      const paneW = (width - frameW * 2) / 3;
      for (let p = 0; p < 3; p++) {
        const mat = ctx.materials.glow(paneColors[p], 0.65);
        stainedGlassMaterials.push(mat);
        const pane = new THREE.Mesh(new THREE.BoxGeometry(paneW - 0.04, height - 0.52, 0.09), mat);
        pane.position.set(-width * 0.5 + frameW + paneW * (p + 0.5), height * 0.5, 0);
        win.add(pane);
      }

      // Rose-window medallion at top center
      const roseMat = ctx.materials.glow(0xffe099, 0.85);
      stainedGlassMaterials.push(roseMat);
      const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.13, 12), roseMat);
      rose.rotation.x = Math.PI / 2;
      rose.position.set(0, height - 0.85, 0);
      win.add(rose);

      return win;
    };

    // 4 Blueprint-mapped stained_glass_window placements
    root.add(createStainedGlassAssembly(-13, 0, 0, 90));
    root.add(createStainedGlassAssembly(13, 0, 0, -90));
    root.add(createStainedGlassAssembly(-9, 0, -9, 45));
    root.add(createStainedGlassAssembly(9, 0, -9, -45));

    // Upper clerestory decorative stained glass accents at Y = 8.5m for vertical glow
    root.add(createStainedGlassAssembly(-13.6, 8.5, 0, 90, 2.4, 3.2));
    root.add(createStainedGlassAssembly(13.6, 8.5, 0, -90, 2.4, 3.2));

    // North stained_chapel_hero sanctuary facade at [0, 0, -12] (10.02 x 13.5 x 8.37 m envelope)
    const chapelGroup = new THREE.Group();
    chapelGroup.position.set(0, 0, -12);
    const chapelLeftTower = new THREE.Mesh(new THREE.BoxGeometry(2.2, 10.5, 3.4), stoneWallMat);
    chapelLeftTower.position.set(-3.9, 5.25, -1.2);
    chapelLeftTower.castShadow = true;
    const chapelRightTower = chapelLeftTower.clone();
    chapelRightTower.position.x = 3.9;
    const chapelNaveWall = new THREE.Mesh(new THREE.BoxGeometry(5.8, 9.6, 1.4), stoneWallMat);
    chapelNaveWall.position.set(0, 4.8, -2.0);
    const chapelGable = new THREE.Mesh(new THREE.ConeGeometry(4.6, 4.2, 4), timberMat);
    chapelGable.rotation.y = Math.PI / 4;
    chapelGable.position.set(0, 11.4, -1.4);
    const chapelRoseMat = ctx.materials.glow(0xffca7a, 0.85);
    stainedGlassMaterials.push(chapelRoseMat);
    const chapelRose = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.65, 0.2, 16), chapelRoseMat);
    chapelRose.rotation.x = Math.PI / 2;
    chapelRose.position.set(0, 6.4, -1.25);
    const chapelRoseRim = new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.14, 8, 20), brassMat);
    chapelRoseRim.position.set(0, 6.4, -1.22);
    chapelGroup.add(chapelLeftTower, chapelRightTower, chapelNaveWall, chapelGable, chapelRose, chapelRoseRim);
    root.add(chapelGroup);

    // =========================================================================
    // 3. SUPPORT COLUMNS FOR ELEVATED LANDINGS & OPEN CENTRAL BELFRY TRUSS
    // =========================================================================
    const addSupportColumn = (x: number, topY: number, z: number, radius = 0.42, mat = stoneWallMat) => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.88, radius * 1.05, topY, 10), mat);
      col.position.set(x, topY * 0.5, z);
      col.castShadow = true;
      col.receiveShadow = true;
      root.add(col);
    };

    // Slender structural piers under fixed stair landings
    addSupportColumn(9, 2.8, 2, 0.48);
    addSupportColumn(7, 2.8, -8, 0.44);
    addSupportColumn(-4, 5.8, -7, 0.48);
    addSupportColumn(-6, 5.8, 5, 0.44);
    addSupportColumn(3.5, 8.8, 5.8, 0.44);
    addSupportColumn(4, 8.8, -4, 0.42);

    // Open 4-pillar gothic truss supporting the Y = 12.0m Central Belfry Deck (clear sightlines through center)
    for (const [cx, cz] of [
      [-2.35, -2.35],
      [2.35, -2.35],
      [-2.35, 2.35],
      [2.35, 2.35]
    ]) {
      const trussCol = new THREE.Mesh(new THREE.BoxGeometry(0.48, 11.8, 0.48), stoneWallMat);
      trussCol.position.set(cx, 5.9, cz);
      trussCol.castShadow = true;
      root.add(trussCol);
    }
    const coreBrassCollar = new THREE.Mesh(new THREE.TorusGeometry(2.65, 0.14, 8, 24), brassMat);
    coreBrassCollar.rotation.x = Math.PI / 2;
    coreBrassCollar.position.y = 6.0;
    const coreBrassCollarTop = coreBrassCollar.clone();
    coreBrassCollarTop.position.y = 11.5;
    root.add(coreBrassCollar, coreBrassCollarTop);

    // =========================================================================
    // 4. THREE STACKED 90° ROTATING GEAR CHAMBERS + WINDING CRANK CONSOLES
    // =========================================================================
    const buildGearDrivePillar = (x: number, topY: number, z: number) => {
      const pillar = new THREE.Group();
      pillar.position.set(x, 0, z);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.65, 0.6, 12), stoneDarkMat);
      base.position.y = 0.3;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.1, topY, 12), stoneWallMat);
      shaft.position.y = topY * 0.5;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, topY + 0.4, 10), brassMat);
      axle.position.y = topY * 0.5;
      pillar.add(base, shaft, axle);

      const collarCount = Math.max(1, Math.floor(topY / 2.8));
      for (let c = 1; c <= collarCount; c++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.12, 6, 16), bronzeMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = (topY / (collarCount + 1)) * c;
        pillar.add(ring);
      }
      root.add(pillar);
    };

    const buildGearChamberAssembly = (
      center: [number, number, number],
      gearRadius: number,
      catwalkLength: number,
      gearMat: THREE.Material
    ): { group: THREE.Group; runeStrip: THREE.Mesh; arrowMesh: THREE.Mesh } => {
      const group = new THREE.Group();
      group.position.set(center[0], center[1], center[2]);

      // Outer toothed gear ring
      const gearRing = new THREE.Mesh(new THREE.TorusGeometry(gearRadius, 0.34, 8, 24), gearMat);
      gearRing.rotation.x = Math.PI / 2;
      gearRing.position.y = -0.35;
      gearRing.castShadow = true;
      group.add(gearRing);

      // 12 gear teeth around the perimeter
      const toothCount = 12;
      for (let t = 0; t < toothCount; t++) {
        const a = (t / toothCount) * Math.PI * 2;
        const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.42, 0.72), gearMat);
        tooth.position.set(Math.sin(a) * (gearRadius + 0.45), -0.35, Math.cos(a) * (gearRadius + 0.45));
        tooth.rotation.y = a;
        group.add(tooth);
      }

      // 4 radial spokes connecting axle hub to gear ring
      for (let s = 0; s < 4; s++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, gearRadius * 1.95), bronzeMat);
        spoke.position.y = -0.35;
        spoke.rotation.y = (s * Math.PI) / 4;
        group.add(spoke);
      }

      // Walkable 2.0m-wide catwalk bridge spanning along local Z axis when stepIndex === 0
      const deck = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.24, catwalkLength), oakMat);
      deck.position.y = -0.12;
      deck.castShadow = true;
      deck.receiveShadow = true;
      group.add(deck);

      // Brass side railings along the 2.0m catwalk (leaving >= 1.84m interior walk width, 2.0m outer)
      for (const sx of [-0.94, 0.94]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.85, catwalkLength - 0.3), brassMat);
        rail.position.set(sx, 0.42, 0);
        group.add(rail);
      }

      // Glowing alignment rune strip along bridge centerline
      const runeStrip = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.04, catwalkLength - 0.4),
        ctx.materials.glow(ctx.palette.hydrangeaBlue, 0.85)
      );
      runeStrip.position.y = 0.025;
      group.add(runeStrip);

      // Asymmetric bronze counterweight arch on one side + glowing forward pointer so 0° vs 180° is unmistakable
      const archL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.6, 0.28), gearMat);
      archL.position.set(-0.98, 1.3, -catwalkLength * 0.32);
      const archR = archL.clone();
      archR.position.x = 0.98;
      const archTop = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.28, 0.32), gearMat);
      archTop.position.set(0, 2.55, -catwalkLength * 0.32);
      const arrowMesh = new THREE.Mesh(
        new THREE.ConeGeometry(0.34, 0.82, 6),
        ctx.materials.glow(ctx.palette.hydrangeaBlue, 0.95)
      );
      arrowMesh.position.set(0, 2.95, -catwalkLength * 0.32);
      arrowMesh.rotation.x = -Math.PI / 2;
      group.add(archL, archR, archTop, arrowMesh);

      root.add(group);
      return { group, runeStrip, arrowMesh };
    };

    const buildCrankConsole = (
      pos: [number, number, number],
      rotYDeg: number
    ): { consoleGroup: THREE.Group; wheelGroup: THREE.Group; ring: THREE.Mesh } => {
      const consoleGroup = new THREE.Group();
      consoleGroup.position.set(pos[0], pos[1], pos[2]);
      consoleGroup.rotation.y = THREE.MathUtils.degToRad(rotYDeg);

      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 1.05, 10), stoneWallMat);
      pedestal.position.y = 0.525;
      pedestal.castShadow = true;
      pedestal.receiveShadow = true;
      consoleGroup.add(pedestal);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.48, 0.05, 8, 20),
        ctx.materials.glow(ctx.palette.hydrangeaBlue, 0.95)
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 1.06;
      consoleGroup.add(ring);

      const wheelGroup = new THREE.Group();
      wheelGroup.position.set(0, 1.24, 0);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.05, 8, 16), gildedMat);
      rim.rotation.x = Math.PI / 2;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.06, 0.08), brassMat);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.24, 8), timberMat);
      handle.position.set(0.3, 0.14, 0);
      wheelGroup.add(rim, bar, handle);
      consoleGroup.add(wheelGroup);

      root.add(consoleGroup);
      return { consoleGroup, wheelGroup, ring };
    };

    // Instantiate the 3 vertical gear drive pillars
    buildGearDrivePillar(8, 3.0, -3.5);
    buildGearDrivePillar(-6, 6.0, -1.0);
    buildGearDrivePillar(4, 9.0, 0.5);

    const gc1 = buildGearChamberAssembly([8, 3.0, -3.5], 2.75, 7.0, brassMat);
    const gc2 = buildGearChamberAssembly([-6, 6.0, -1.0], 2.65, 8.0, bronzeMat);
    const gc3 = buildGearChamberAssembly([4, 9.0, 0.5], 2.35, 7.0, gildedMat);

    const cr1 = buildCrankConsole([10, 3.0, 2], -90);
    const cr2 = buildCrankConsole([-4, 6.0, -6], 0);
    const cr3 = buildCrankConsole([2, 9.0, 5], 180);

    const chambers: GearChamberState[] = [
      {
        id: 'gear_chamber_1',
        crankId: 'crank_lower_gear',
        label: '1 层下层主齿轮室',
        elevationY: 3.0,
        center: [8, 3.0, -3.5],
        crankPos: [10, 3.0, 2],
        stepIndex: 3, // Starts at 270 deg (1 turn to align)
        currentRad: THREE.MathUtils.degToRad(270),
        targetRad: THREE.MathUtils.degToRad(270),
        crankRad: 0,
        crankTargetRad: 0,
        aligned: false,
        chimeStep: 0,
        chamberGroup: gc1.group,
        runeStrip: gc1.runeStrip,
        arrowMesh: gc1.arrowMesh,
        crankWheel: cr1.wheelGroup,
        crankRing: cr1.ring,
        crankConsole: cr1.consoleGroup,
        nextLeadTarget: new THREE.Vector3(-4, 6.0, -6)
      },
      {
        id: 'gear_chamber_2',
        crankId: 'crank_middle_gear',
        label: '2 层中层擒纵齿轮室',
        elevationY: 6.0,
        center: [-6, 6.0, -1.0],
        crankPos: [-4, 6.0, -6],
        stepIndex: 2, // Starts at 180 deg (2 turns to align)
        currentRad: THREE.MathUtils.degToRad(180),
        targetRad: THREE.MathUtils.degToRad(180),
        crankRad: 0,
        crankTargetRad: 0,
        aligned: false,
        chimeStep: 2,
        chamberGroup: gc2.group,
        runeStrip: gc2.runeStrip,
        arrowMesh: gc2.arrowMesh,
        crankWheel: cr2.wheelGroup,
        crankRing: cr2.ring,
        crankConsole: cr2.consoleGroup,
        nextLeadTarget: new THREE.Vector3(2, 9.0, 5)
      },
      {
        id: 'gear_chamber_3',
        crankId: 'crank_upper_gear',
        label: '3 层上层冠轮齿轮室',
        elevationY: 9.0,
        center: [4, 9.0, 0.5],
        crankPos: [2, 9.0, 5],
        stepIndex: 1, // Starts at 90 deg (3 turns to align)
        currentRad: THREE.MathUtils.degToRad(90),
        targetRad: THREE.MathUtils.degToRad(90),
        crankRad: 0,
        crankTargetRad: 0,
        aligned: false,
        chimeStep: 4,
        chamberGroup: gc3.group,
        runeStrip: gc3.runeStrip,
        arrowMesh: gc3.arrowMesh,
        crankWheel: cr3.wheelGroup,
        crankRing: cr3.ring,
        crankConsole: cr3.consoleGroup,
        nextLeadTarget: new THREE.Vector3(0, 12.0, 1.8)
      }
    ];

    for (const c of chambers) {
      c.chamberGroup.rotation.y = c.currentRad;
    }

    // Explicit stacked WalkableVolume overrides for fixed landings & central belfry deck
    const stackedLandings: Array<{ id: string; center: [number, number, number]; size: [number, number, number] }> = [
      { id: 'd15_landing_t1_east', center: [9.0, 2.75, 2.0], size: [4.4, 0.25, 4.0] },
      { id: 'd15_landing_t1_ne', center: [7.1, 2.75, -8.1], size: [4.2, 0.25, 2.2] },
      { id: 'd15_landing_t2_nw', center: [-4.1, 5.75, -7.1], size: [6.2, 0.25, 4.2] },
      { id: 'd15_landing_t2_sw', center: [-6.1, 5.75, 5.1], size: [2.2, 0.25, 4.2] },
      { id: 'd15_landing_t3_s', center: [3.1, 8.75, 5.6], size: [4.2, 0.25, 3.2] },
      { id: 'd15_landing_t3_n', center: [4.1, 8.75, -4.0], size: [2.2, 0.25, 2.0] },
      { id: 'd15_belfry_deck', center: [0.0, 11.75, 0.0], size: [6.0, 0.25, 6.0] }
    ];
    for (const landing of stackedLandings) {
      ctx.collision?.addWalkable({
        id: landing.id,
        kind: 'box',
        center: landing.center,
        size: landing.size
      });
    }

    // Dynamic WalkableVolume overrides for the 3 rotating gear catwalks + alignment-gated entry barriers
    const catwalkLengths = [7.0, 8.0, 7.0];
    const gearGateCenters: Array<[number, number, number]> = [
      [8.0, 3.0, 0.05],
      [-6.0, 6.0, -5.05],
      [4.0, 9.0, 4.05]
    ];
    chambers.forEach((chamber, idx) => {
      ctx.collision?.addWalkable({
        id: `d15_gear_catwalk_${idx + 1}`,
        kind: 'platform',
        center: [chamber.center[0], chamber.elevationY - 0.24, chamber.center[2]],
        size: [2.0, 0.24, catwalkLengths[idx]],
        object: chamber.chamberGroup,
        localOffset: [0, -0.24, 0],
        enabled: chamber.aligned
      });
      ctx.collision?.addBlocker({
        id: `d15_gear_gate_${idx + 1}`,
        center: gearGateCenters[idx],
        size: [2.0, 1.8, 0.3],
        enabled: !chamber.aligned
      });
    });

    // Protective perimeter guardrails on the 12m central belfry deck (keeps stair entry x in [-3,-1], z=-3 open)
    ctx.collision?.addBlocker({ id: 'd15_belfry_guard_s', center: [0, 12.0, 3.05], size: [6.0, 1.1, 0.2] });
    ctx.collision?.addBlocker({ id: 'd15_belfry_guard_w', center: [-3.05, 12.0, 0], size: [0.2, 1.1, 6.0] });
    ctx.collision?.addBlocker({ id: 'd15_belfry_guard_e', center: [3.05, 12.0, 0], size: [0.2, 1.1, 6.0] });
    ctx.collision?.addBlocker({ id: 'd15_belfry_guard_ne', center: [1.0, 12.0, -3.05], size: [4.0, 1.1, 0.2] });

    // =========================================================================
    // 5. TOP BELFRY CANOPY (Y = 12m -> 25m) & HERO BELL_PENDULUM
    // =========================================================================
    const belfryGroup = new THREE.Group();
    belfryGroup.position.set(0, 12.0, 0);

    // 4 gothic belfry columns rising 8.2m above the Y = 12.0m deck (to Y = 20.2m)
    for (const [bx, bz] of [
      [-2.4, -2.4],
      [2.4, -2.4],
      [-2.4, 2.4],
      [2.4, 2.4]
    ]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, 8.2, 0.55), stoneWallMat);
      col.position.set(bx, 4.1, bz);
      col.castShadow = true;
      belfryGroup.add(col);
    }

    // Belfry yoke beam at local Y = 7.4m (world Y = 19.4m) + open lantern ribs + spire finial reaching world Y = 25.0m
    const yokeBeam = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.45, 0.6), timberMat);
    yokeBeam.position.set(0, 7.2, 0);
    const belfryCrownRing = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.22, 8, 24), gildedMat);
    belfryCrownRing.rotation.x = Math.PI / 2;
    belfryCrownRing.position.set(0, 8.2, 0);
    const belfrySpire = new THREE.Mesh(new THREE.ConeGeometry(3.15, 4.4, 8), bronzeMat);
    belfrySpire.position.set(0, 10.4, 0);
    const spireFinial = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 1.4, 8), gildedMat);
    spireFinial.position.set(0, 12.3, 0); // World Y = 12 + 12.3 + 0.7 = 25.0m!
    belfryGroup.add(yokeBeam, belfryCrownRing, belfrySpire, spireFinial);

    // Suspended bell_pendulum (kit_d03_salt_lake, 1.34 x 1.83 x 1.34 m envelope) pivoting from yoke
    const pendulumPivot = new THREE.Group();
    pendulumPivot.position.set(0, 7.0, 0);

    const pendulumRod = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.2, 8), brassMat);
    pendulumRod.position.y = -1.6;
    const bellCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.68, 1.15, 16), gildedMat);
    bellCrown.position.y = -3.45;
    bellCrown.castShadow = true;
    const bellRim = new THREE.Mesh(new THREE.TorusGeometry(0.67, 0.11, 8, 20), gildedMat);
    bellRim.rotation.x = Math.PI / 2;
    bellRim.position.y = -4.02;
    const bellClapper = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 10),
      ctx.materials.glow(ctx.palette.lampWarm, 1.1)
    );
    bellClapper.position.y = -4.25;
    pendulumPivot.add(pendulumRod, bellCrown, bellRim, bellClapper);
    belfryGroup.add(pendulumPivot);

    // Resonance ring at belfry deck floor (lights up gold when unlocked / rung)
    const belfryRuneRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.85, 0.08, 8, 28),
      ctx.materials.glow(ctx.palette.hydrangeaBlue, 0.75)
    );
    belfryRuneRing.rotation.x = Math.PI / 2;
    belfryRuneRing.position.y = 0.06;
    belfryGroup.add(belfryRuneRing);

    root.add(belfryGroup);

    // Floating golden clockwork light motes (revealed when belfry rings or photo resonance fires)
    const shimmerMotes: Array<{ mesh: THREE.Mesh; basePos: THREE.Vector3; phase: number }> = [];
    for (let i = 0; i < 20; i++) {
      const mote = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        ctx.materials.glow(ctx.palette.lampWarm, 1.55)
      );
      const a = (i / 20) * Math.PI * 2;
      const r = 3.5 + (i % 4) * 2.4;
      const basePos = new THREE.Vector3(Math.cos(a) * r, 3.0 + (i % 5) * 3.4, Math.sin(a) * r);
      mote.position.copy(basePos);
      mote.visible = false;
      root.add(mote);
      shimmerMotes.push({ mesh: mote, basePos, phase: i * 0.65 });
    }

    // =========================================================================
    // 6. GAMEPLAY STATE MACHINE, AUDIO CHIMES, COMPANION & PHOTO RESONANCE
    // =========================================================================
    let allAligned = false;
    let belfryRung = false;
    let photoResonanceTriggered = false;
    let pendulumEnergy = 0;
    let pendulumPhase = 0;
    let shimmerTimer = 0;

    const companion = ctx.createCompanion([2.0, 0, 11.2]);
    companion.setState('lead');
    companion.setTarget(new THREE.Vector3(10, 3.0, 2));

    const updateChamberVisuals = (chamber: GearChamberState) => {
      const activeColor = chamber.aligned ? ctx.palette.lampWarm : ctx.palette.hydrangeaBlue;
      const intensity = chamber.aligned ? 1.65 : 0.85;
      for (const mesh of [chamber.runeStrip, chamber.arrowMesh, chamber.crankRing]) {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        mat.color.setHex(activeColor);
        mat.emissive.setHex(activeColor);
        mat.emissiveIntensity = intensity;
      }
    };

    const syncHud = () => {
      const alignedCount = chambers.filter((c) => c.aligned).length;
      ctx.hud.setObjectives([
        ...chambers.map((c) => ({
          id: `obj_${c.id}`,
          label: `对齐「${c.label}」${c.aligned ? '（廊桥已连通）' : `（当前 ${c.stepIndex * 90}°）`}`,
          done: c.aligned
        })),
        {
          id: 'obj_belfry_bell',
          label: allAligned
            ? '登上 12m 顶层钟室，敲响发条大钟钟摆'
            : '对齐全部 3 层齿轮室廊桥，解锁顶层大钟钟摆',
          done: belfryRung
        }
      ]);

      if (belfryRung) {
        ctx.hud.setStatusBadge('钟楼全轴共振 · 大钟钟摆已敲响');
      } else if (allAligned) {
        ctx.hud.setStatusBadge('三层廊桥全连通 · 顶层大钟已解锁');
      } else {
        ctx.hud.setStatusBadge(`齿轮室对齐进度 · ${alignedCount}/3`);
      }
    };

    const unlockBelfryBell = () => {
      if (allAligned) return;
      allAligned = true;
      ctx.setInteractableEnabled('belfry_bell_pendulum', true);
      const ringMat = belfryRuneRing.material as THREE.MeshStandardMaterial;
      ringMat.color.setHex(ctx.palette.lampWarm);
      ringMat.emissive.setHex(ctx.palette.lampWarm);
      ringMat.emissiveIntensity = 1.6;

      ctx.audio.playAwakenChord();
      ctx.hud.showToast('三层齿轮室全部对齐！顶层钟室大钟钟摆已解锁', 4600);
      companion.setState('lead');
      companion.setTarget(new THREE.Vector3(0, 12.0, 1.8));
      companion.say('整座钟楼的齿轮廊桥全都接通啦！快跟我登上顶层钟室敲响大钟吧！', 5.5);
    };

    const rotateChamber = (index: number) => {
      const chamber = chambers[index];
      if (!chamber) return;
      chamber.stepIndex = (chamber.stepIndex + 1) % 4;
      chamber.targetRad += Math.PI / 2;
      chamber.crankTargetRad += Math.PI;
      chamber.aligned = chamber.stepIndex === 0;
      alignedFlags[index] = chamber.aligned;

      // Refresh deterministic terrain height sampler and dynamic gear catwalk colliders
      refreshTerrainSampler();
      ctx.collision?.setWalkableEnabled(`d15_gear_catwalk_${index + 1}`, chamber.aligned);
      ctx.collision?.setBlockerEnabled(`d15_gear_gate_${index + 1}`, !chamber.aligned);
      updateChamberVisuals(chamber);
      ctx.audio.playChime(chamber.aligned ? chamber.chimeStep + 1 : chamber.chimeStep);

      if (chamber.aligned) {
        ctx.hud.showToast(`「${chamber.label}」锁定 0° 对齐！金色符文廊桥已连通`);
        if (!allAligned) {
          const nextUnaligned = chambers.find((c) => !c.aligned);
          if (nextUnaligned) {
            companion.setState('lead');
            companion.setTarget(new THREE.Vector3(...nextUnaligned.crankPos));
            companion.say(`太棒了！「${chamber.label}」接通了，我们顺着新廊桥去转动下一层摇柄！`, 4.8);
          }
        }
      } else {
        ctx.hud.showToast(`转动「${chamber.label}」→ ${chamber.stepIndex * 90}°`);
      }

      if (chambers.every((c) => c.aligned)) {
        unlockBelfryBell();
      }
      syncHud();
    };

    const ringBelfryBell = () => {
      if (!allAligned) {
        ctx.hud.showToast('请先对齐全部 3 层齿轮室廊桥，再敲响顶层大钟钟摆！', 3600);
        return;
      }
      pendulumEnergy = 1.0;
      shimmerTimer = 9.0;
      ctx.audio.playAwakenChord();
      ctx.audio.playChime(5);

      if (!belfryRung) {
        belfryRung = true;
        // Warm stained-glass lighting bloom
        if (atmosphere?.practicalLights) {
          if (atmosphere.practicalLights[0]) atmosphere.practicalLights[0].intensity = 2.9;
          if (atmosphere.practicalLights[1]) atmosphere.practicalLights[1].intensity = 3.6;
          if (atmosphere.practicalLights[2]) atmosphere.practicalLights[2].intensity = 2.8;
        }
        for (const mat of stainedGlassMaterials) {
          mat.emissiveIntensity = 1.45;
        }
        companion.setState('celebrate');
        companion.setTarget(null);
        companion.say('钟声在彩绘玻璃和齿轮间回荡起来了！站在 25 米高的钟楼里看这一切真是奇迹！', 6.0);
        ctx.hud.showToast('大钟钟摆已敲响！整座 25m 发条钟楼绽放暖金彩窗光辉', 5200);
      } else {
        ctx.hud.showToast('再次敲响顶层大钟，钟摆共鸣回荡钟楼');
      }
      syncHud();
    };

    // Register 3 winding crank interactables
    chambers.forEach((chamber, idx) => {
      ctx.registerInteractable({
        id: chamber.crankId,
        label: `转动 ${chamber.label} 摇柄（+90°）`,
        object: chamber.crankConsole,
        radius: 4.0,
        onInteract: () => rotateChamber(idx)
      });
    });

    // Register top belfry bell_pendulum interactable (initially locked until all 3 chambers align)
    ctx.registerInteractable({
      id: 'belfry_bell_pendulum',
      label: '敲响顶层钟室大钟钟摆',
      object: belfryGroup,
      radius: 6.2,
      enabled: false,
      onInteract: ringBelfryBell
    });

    // Photo mode listener: framing aligned stained-glass windows & swinging belfry pendulum
    const unsubPhoto = ctx.onPhotoTaken(({ cameraPos, cameraDir }) => {
      const toBelfry = new THREE.Vector3(0, 15.0, 0).sub(cameraPos).normalize();
      const lookingAtBelfry = cameraDir.dot(toBelfry) > 0.3;
      if (allAligned && lookingAtBelfry) {
        photoResonanceTriggered = true;
        pendulumEnergy = Math.max(pendulumEnergy, 0.75);
        shimmerTimer = Math.max(shimmerTimer, 6.5);
        ctx.audio.playChime(5);
        ctx.hud.showToast('钟楼共鸣定格！拍下了对齐的彩绘花窗与顶层钟摆', 4200);
        companion.say('这一张把彩绘玻璃、巨型齿轮和顶层钟摆全收进镜头里了，好震撼！', 5.0);
      } else if (lookingAtBelfry) {
        ctx.hud.showToast('提示：对齐全部 3 层齿轮室后，再拍下顶层钟摆与彩窗即可触发钟楼共鸣', 3400);
      }
    });

    // Quick custom action button for easy inspection / accessibility
    ctx.hud.setCustomActions([
      {
        id: 'turn_next_crank',
        label: '转动下一层齿轮摇柄 (R)',
        hotkey: 'KeyR',
        onClick: () => {
          const nextIdx = chambers.findIndex((c) => !c.aligned);
          rotateChamber(nextIdx >= 0 ? nextIdx : 0);
        }
      }
    ]);

    ctx.hud.setHint('WASD 沿螺旋阶梯登塔 · [E] 转动发条摇柄旋转 90° 齿轮室 · [P] 拍照共鸣 · [V] 上帝视角俯瞰');
    ctx.audio.startAmbience('bells');
    syncHud();
    companion.say('好高大的发条钟楼！我们先从东侧阶梯上 1 层，试试转动那座黄铜齿轮摇柄吧？', 5.5);

    const stepClockworkEasing = (dt: number) => {
      const ease = 1 - Math.exp(-7.2 * dt);
      for (const c of chambers) {
        const diff = c.targetRad - c.currentRad;
        if (Math.abs(diff) < 0.0008) {
          c.currentRad = c.targetRad;
        } else {
          c.currentRad += diff * ease;
        }
        c.chamberGroup.rotation.y = c.currentRad;

        const cDiff = c.crankTargetRad - c.crankRad;
        if (Math.abs(cDiff) < 0.001) {
          c.crankRad = c.crankTargetRad;
        } else {
          c.crankRad += cDiff * ease;
        }
        c.crankWheel.rotation.y = c.crankRad;
      }
    };

    return {
      update(dt, state) {
        stepClockworkEasing(dt);

        // Animate upper tower clock hands slowly
        minutePivot.rotation.z = -state.elapsed * 0.14;
        hourPivot.rotation.z = -state.elapsed * 0.018;

        // Animate belfry bell_pendulum (gentle idle sway when unlocked, dramatic swing when rung)
        const minSway = belfryRung ? 0.24 : allAligned ? 0.08 : 0.015;
        if (pendulumEnergy > 0) {
          pendulumEnergy = Math.max(0, pendulumEnergy - dt * 0.14);
        }
        pendulumPhase += dt * (belfryRung ? 2.85 : 1.75);
        const swingAmp = minSway + pendulumEnergy * 0.58;
        pendulumPivot.rotation.z = Math.sin(pendulumPhase) * swingAmp;

        // Golden clockwork motes when belfry rings or photo resonance triggers
        if (shimmerTimer > 0) {
          shimmerTimer = Math.max(0, shimmerTimer - dt);
        }
        const showMotes = shimmerTimer > 0 || belfryRung;
        for (const m of shimmerMotes) {
          m.mesh.visible = showMotes;
          if (!showMotes) continue;
          m.mesh.position.y = m.basePos.y + Math.sin(state.elapsed * 2.1 + m.phase) * 0.55;
          m.mesh.rotation.y += dt * 1.3;
        }
      },

      getStateSnapshot() {
        return {
          alignedChambers: chambers.filter((c) => c.aligned).map((c) => c.id),
          chamberAnglesDeg: chambers.map((c) => c.stepIndex * 90),
          allAligned,
          belfryRung,
          photoResonanceTriggered,
          companionState: companion.getState()
        };
      },

      runHeadlessSelfTest() {
        const steps: string[] = [];

        // 1. Verify misaligned catwalks start unwalkable (Y = 0.0m)
        const preAlignHeights = [
          towerTerrainHeight(8, -3.5),
          towerTerrainHeight(-6, -1.0),
          towerTerrainHeight(4, 0.5)
        ];
        const initiallyBlocked = preAlignHeights.every((h) => h === 0.0);
        steps.push(`Verified initial misaligned catwalks unwalkable: ${initiallyBlocked} (${preAlignHeights.join(', ')})`);

        // 2. Step each crank through its 90-degree indices until aligned (stepIndex === 0)
        chambers.forEach((chamber, idx) => {
          let guard = 0;
          while (!chamber.aligned && guard < 4) {
            rotateChamber(idx);
            guard++;
          }
          steps.push(`Aligned ${chamber.id} via ${chamber.crankId} in ${guard} turn(s)`);
        });

        // 3. Simulate 1.5s of smooth angular easing
        for (let i = 0; i < 90; i++) {
          stepClockworkEasing(1 / 60);
        }
        const rotationsSettled = chambers.every(
          (c) => Math.abs(c.chamberGroup.rotation.y - c.targetRad) < 0.01
        );
        steps.push(`Verified eased 90-degree rotation settled: ${rotationsSettled}`);

        // 4. Verify deterministic terrainHeightSampler now supports all 3 catwalks + belfry deck
        const postAlignHeights = [
          towerTerrainHeight(8, -3.5),
          towerTerrainHeight(-6, -1.0),
          towerTerrainHeight(4, 0.5),
          towerTerrainHeight(0, 0)
        ];
        const walkwaysConnected =
          postAlignHeights[0] === 3.0 &&
          postAlignHeights[1] === 6.0 &&
          postAlignHeights[2] === 9.0 &&
          postAlignHeights[3] === 12.0;
        steps.push(`Verified deterministic catwalk & belfry elevations: ${walkwaysConnected} (${postAlignHeights.join(', ')})`);

        // 5. Ring unlocked belfry bell_pendulum and verify finite scene coordinates
        ringBelfryBell();
        pendulumPhase += 0.5;
        pendulumPivot.rotation.z = Math.sin(pendulumPhase) * 0.55;
        let allFinite = true;
        root.traverse((o) => {
          if (
            !Number.isFinite(o.position.x) ||
            !Number.isFinite(o.position.y) ||
            !Number.isFinite(o.position.z) ||
            !Number.isFinite(o.rotation.y) ||
            !Number.isFinite(o.rotation.z)
          ) {
            allFinite = false;
          }
        });
        steps.push(`Triggered belfry bell_pendulum: ${belfryRung}, allFinite=${allFinite}`);

        const passed =
          initiallyBlocked &&
          chambers.every((c) => c.aligned) &&
          rotationsSettled &&
          walkwaysConnected &&
          allAligned &&
          belfryRung &&
          allFinite;

        return {
          passed,
          steps,
          details: {
            preAlignHeights,
            postAlignHeights,
            rotationsSettled,
            allAligned,
            belfryRung,
            allFinite
          }
        };
      },

      dispose() {
        unsubPhoto();
        atmosphere?.dispose();
      }
    };
  }
};

export default d15ClockworkBellTower;
