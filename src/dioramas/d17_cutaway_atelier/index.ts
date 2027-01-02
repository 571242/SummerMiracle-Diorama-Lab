import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import { CollisionWorld } from '../../engine/collision';
import type { DioramaContext, DioramaInstance, DioramaModule } from '../../engine/types';
import blueprintData from './blueprint.json';

const HINGE_OPEN_DEG = 115;
const HINGE_OPEN_RAD = THREE.MathUtils.degToRad(HINGE_OPEN_DEG);
const DRAWER_EXTENSION_M = 4.0;
const FLOOR_HEIGHT_M = 3.0;

const d17CutawayAtelier: DioramaModule = {
  meta: {
    id: 'd17_cutaway_atelier',
    title: 'D17 铰链剖面工坊联排屋',
    subtitle: '三层砖木工坊 × 115° 铰链外立面墙板 × 4.0m 抽拉楼板抽屉 × 配重贯通钟鸣',
    theme: '冷调北向天光 / 暖琥珀工坊灯池 / 可开启建筑剖面模型',
    mechanics: [
      '115° 铰链外墙物理开启',
      '4.0m 橡木滑轨楼板抽屉',
      '动态 CollisionWorld 碰撞同步',
      '手摇货梯配重竖槽对齐',
      '起承转合四段式屋顶展开'
    ],
    tags: ['3D', 'cutaway', 'atelier', 'dollhouse', 'hinged-facade', 'sliding-drawer', 'puzzle', 'companion'],
    inspirations: [
      'ArchDaily Small Stories (可开启建筑剖面模型)',
      'Captain Toad: Treasure Tracker (紧凑箱庭内部结构机关)'
    ],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 12.5],
    spawnLookAt: [0, 3.8, 0],
    boundsRadius: 24
  },

  create(ctx: DioramaContext): DioramaInstance {
    // Use the live runtime CollisionWorld when available, or a real local CollisionWorld
    // in headless tests so collision volume physics are always deterministically exercised.
    const collisionWorld = ctx.collision ?? new CollisionWorld();

    // Flat cobblestone courtyard baseline at Y = 0; multi-story decks & stairs are driven by CollisionWorld.
    ctx.setTerrainHeightSampler(() => 0);

    const root = new THREE.Group();
    root.name = 'd17_cutaway_atelier_root';
    ctx.scene.add(root);

    // Apply grounded Godot-aligned blueprint placements; skip hero assemblies built with
    // rich articulated geometry below so there is zero Z-fighting or proxy overlap.
    const blueprint = blueprintData as unknown as DioramaBlueprint;
    ctx.applyBlueprint(blueprint, [
      'courtyard_plaza_r0_c0',
      'courtyard_plaza_r0_c1',
      'courtyard_plaza_r0_c2',
      'courtyard_plaza_r0_c3',
      'courtyard_plaza_r1_c0',
      'courtyard_plaza_r1_c1',
      'courtyard_plaza_r1_c2',
      'courtyard_plaza_r1_c3',
      'courtyard_plaza_r2_c0',
      'courtyard_plaza_r2_c1',
      'courtyard_plaza_r2_c2',
      'courtyard_plaza_r2_c3',
      'atelier_ground_slab_nw',
      'atelier_ground_slab_nc',
      'atelier_ground_slab_ne',
      'atelier_ground_slab_sw',
      'atelier_ground_slab_sc',
      'atelier_ground_slab_se',
      'load_column_nw_f1',
      'load_column_ne_f1',
      'load_core_f1',
      'atelier_floor2_slab_nw',
      'atelier_floor2_slab_nc',
      'atelier_floor2_slab_ne',
      'atelier_floor2_slab_sw',
      'atelier_floor2_slab_sc',
      'atelier_floor2_slab_se',
      'load_core_f2',
      'atelier_floor3_slab_nw',
      'atelier_floor3_slab_nc',
      'atelier_floor3_slab_ne',
      'atelier_floor3_slab_sw',
      'atelier_floor3_slab_sc',
      'atelier_floor3_slab_se',
      'load_core_f3',
      'atelier_rooftop_terrace_nw',
      'atelier_rooftop_terrace_nc',
      'atelier_rooftop_terrace_ne',
      'atelier_rooftop_terrace_sw',
      'atelier_rooftop_terrace_sc',
      'atelier_rooftop_terrace_se',
      'hinged_facade_left',
      'hinged_facade_right',
      'floor2_sliding_drawer',
      'dumbwaiter_hoist_unit',
      'masonry_chase_track',
      'stair_f1_b_base',
      'stair_f1_c_base',
      'stair_f2_b_base',
      'stair_f2_c_base',
      'stair_f3_b_base',
      'stair_f3_c_base',
      'attic_resonance_bell',
      'rooftop_railing_n',
      'rooftop_railing_s'
    ]);

    // Cool northern daylight atmosphere contrasting with warm studio interior lantern pools
    const atmosphere = ctx.applyAtmosphere?.({
      mood: 'daytime',
      skyZenith: 0x6ea6d8,
      skyHorizon: 0xd8eaf6,
      skyGround: 0xb7c6cf,
      fogColor: 0xd4e6f2,
      fogDensity: 0.0046,
      sunColor: 0xeaf4ff,
      sunIntensity: 1.35,
      sunPosition: [-26, 48, -34],
      hemiSkyColor: 0xc2e0fa,
      hemiGroundColor: 0x7b758a,
      hemiIntensity: 0.92,
      exposure: 1.05
    });

    if (!atmosphere) {
      ctx.scene.background = new THREE.Color(0xd8eaf6);
      ctx.scene.fog = new THREE.FogExp2(0xd4e6f2, 0.0046);
      const hemi = new THREE.HemisphereLight(0xc2e0fa, 0x7b758a, 0.92);
      const northSun = new THREE.DirectionalLight(0xeaf4ff, 1.35);
      northSun.position.set(-26, 48, -34);
      northSun.castShadow = true;
      root.add(hemi, northSun);
    }

    // Warm studio lantern pools on Floor 1, Floor 2, Floor 3, and Rooftop
    const f1LanternLight = new THREE.PointLight(0xffb866, 2.2, 13, 1.4);
    f1LanternLight.position.set(1.2, 2.35, 0.8);
    const f2LanternLight = new THREE.PointLight(0xffc272, 2.0, 13, 1.4);
    f2LanternLight.position.set(0.0, 5.35, 0.2);
    const f3LanternLight = new THREE.PointLight(0xffcb7e, 2.1, 14, 1.35);
    f3LanternLight.position.set(0.8, 8.2, -0.8);
    const rooftopCelebrationLight = new THREE.PointLight(0xffd788, 0.0, 18, 1.2);
    rooftopCelebrationLight.position.set(0, 11.2, 0);
    root.add(f1LanternLight, f2LanternLight, f3LanternLight, rooftopCelebrationLight);

    // Shared material palette (no clippingPlanes used anywhere)
    const plasterCreamMat = ctx.materials.toon(0xf5ede0);
    const plasterWarmMat = ctx.materials.toon(0xece0cc);
    const masonryStoneMat = ctx.materials.toon(0xc8c0b4);
    const masonryDarkMat = ctx.materials.toon(0x8e8880);
    const oakTimberMat = ctx.materials.toon(0x9a6b43);
    const darkTimberMat = ctx.materials.toon(0x6b472b);
    const floorboardsMat = ctx.materials.toon(0xc89d6c);
    const ironMat = ctx.materials.toon(0x3b3e4a);
    const brassMat = ctx.materials.toon(0xdca846);
    const roofSlateMat = ctx.materials.toon(0x5b6c82);
    const cobbleMat = ctx.materials.toon(0xb8b2aa);
    const gardenWallMat = ctx.materials.toon(0xdfd5c5);
    const glassMat = ctx.materials.glass(0x9fd0ee, 0.36);
    const warmGlowMat = ctx.materials.glow(0xffcf77, 1.3);
    const alertGlowMat = ctx.materials.glow(0xf2a154, 1.0);

    // =========================================================================
    // 1. COBBLESTONE STREET COURTYARD & FLANKING GARDEN CONTEXT (48m x 48m)
    // =========================================================================
    const courtyardGround = new THREE.Mesh(new THREE.BoxGeometry(48, 0.4, 48), cobbleMat);
    courtyardGround.position.set(0, -0.2, 4);
    courtyardGround.receiveShadow = true;
    root.add(courtyardGround);

    // Subtle cobblestone lane striping leading to the townhouse facade
    const laneWalkway = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.04, 14.0), plasterWarmMat);
    laneWalkway.position.set(0, 0.01, 11.2);
    laneWalkway.receiveShadow = true;
    root.add(laneWalkway);

    // Flanking low garden walls framing the 48m streetscape
    for (const side of [-1, 1] as const) {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(10.0, 2.2, 0.55), gardenWallMat);
      sideWall.position.set(side * 11.2, 1.1, -1.5);
      sideWall.castShadow = true;
      sideWall.receiveShadow = true;
      const wallCap = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.18, 0.72), masonryStoneMat);
      wallCap.position.set(side * 11.2, 2.25, -1.5);
      root.add(sideWall, wallCap);
    }

    // =========================================================================
    // 2. THREE-STORY TOWNHOUSE ATELIER SHELL, LOAD COLUMNS & TIMBER JOISTS
    // =========================================================================
    const houseGroup = new THREE.Group();
    houseGroup.name = 'atelier_townhouse_shell';
    root.add(houseGroup);

    // Ground Floor Slab (Y = 0)
    const groundFloorMesh = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.24, 8.4), masonryStoneMat);
    groundFloorMesh.position.set(0, -0.12, 0);
    groundFloorMesh.receiveShadow = true;
    houseGroup.add(groundFloorMesh);

    // Masonry load columns at outer corners and street facade hinge piers (0..9.0m)
    const columnCoords: Array<[number, number]> = [
      [-5.75, -3.75],
      [5.75, -3.75],
      [-5.75, 3.75],
      [5.75, 3.75],
      [-4.15, 3.8],
      [4.15, 3.8],
      [-3.15, -3.75],
      [3.15, -3.75]
    ];
    for (const [cx, cz] of columnCoords) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.56, 9.2, 0.56), masonryStoneMat);
      col.position.set(cx, 4.6, cz);
      col.castShadow = true;
      col.receiveShadow = true;
      houseGroup.add(col);

      // Stone plinth & capital bands at each 3.0m floor line
      for (const bandY of [0.22, 3.0, 6.0, 9.0]) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.22, 0.7), masonryDarkMat);
        band.position.set(cx, bandY, cz);
        houseGroup.add(band);
      }
    }

    // Fixed North Rear Wall (Z = -4.0) with tall northern daylight studio windows
    const northWallLower = new THREE.Mesh(new THREE.BoxGeometry(12.0, 1.1, 0.36), plasterCreamMat);
    northWallLower.position.set(0, 0.55, -3.95);
    northWallLower.castShadow = true;
    northWallLower.receiveShadow = true;
    houseGroup.add(northWallLower);

    for (const floorIdx of [0, 1, 2]) {
      const baseY = floorIdx * FLOOR_HEIGHT_M;
      // Spandrel band at floor level
      const spandrel = new THREE.Mesh(new THREE.BoxGeometry(12.0, 0.9, 0.36), plasterCreamMat);
      spandrel.position.set(0, baseY + 0.45, -3.95);
      spandrel.receiveShadow = true;
      houseGroup.add(spandrel);

      // Northern studio window glazing across center bay
      const northGlass = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.85, 0.08), glassMat);
      northGlass.position.set(0, baseY + 1.85, -3.95);
      houseGroup.add(northGlass);

      // Left & right rear masonry piers
      for (const sx of [-4.4, 4.4]) {
        const rearPier = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.1, 0.36), plasterCreamMat);
        rearPier.position.set(sx, baseY + 1.95, -3.95);
        rearPier.castShadow = true;
        rearPier.receiveShadow = true;
        houseGroup.add(rearPier);
      }
    }

    // Fixed West & East Exterior Side Walls (X = -6.0 and X = +6.0)
    for (const side of [-1, 1] as const) {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.36, 9.0, 8.0), plasterCreamMat);
      sideWall.position.set(side * 5.95, 4.5, 0);
      sideWall.castShadow = true;
      sideWall.receiveShadow = true;
      houseGroup.add(sideWall);

      // Fixed front street flank piers outside the hinged panels (X in [-6, -4] and [+4, +6])
      const frontFlank = new THREE.Mesh(new THREE.BoxGeometry(2.0, 9.0, 0.38), plasterWarmMat);
      frontFlank.position.set(side * 5.0, 4.5, 3.95);
      frontFlank.castShadow = true;
      frontFlank.receiveShadow = true;
      houseGroup.add(frontFlank);
    }

    // Upper Floor 3 Street Facade Arch Beam (Y = 6.0..9.0m, open cutaway arch for attic visibility)
    const atticLintel = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.65, 0.42), plasterWarmMat);
    atticLintel.position.set(0, 8.68, 3.95);
    atticLintel.castShadow = true;
    const atticSill = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.35, 0.42), masonryStoneMat);
    atticSill.position.set(0, 6.18, 3.95);
    houseGroup.add(atticLintel, atticSill);

    // Exposed Timber Floor Joists under Floor 2 (Y = 2.82m), Floor 3 (Y = 5.82m), and Roof (Y = 8.82m)
    for (const joistY of [2.82, 5.82, 8.82]) {
      // Main transverse oak girders
      for (const gz of [-3.6, -1.8, 1.8, 3.6]) {
        const girder = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.24, 0.24), darkTimberMat);
        girder.position.set(0, joistY, gz);
        girder.castShadow = true;
        houseGroup.add(girder);
      }
      // Longitudinal joists spaced every 1.2m
      for (let jx = -5.2; jx <= 5.21; jx += 1.3) {
        // Leave central Floor 2 drawer bay joists attached to the sliding drawer itself
        if (joistY === 2.82 && Math.abs(jx) < 2.95) continue;
        const joist = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 7.6), oakTimberMat);
        joist.position.set(jx, joistY, 0);
        houseGroup.add(joist);
      }
    }

    // Floor 2 Fixed Walkable Decks (West stair landing, East stair landing, North chase landing)
    const f2WestDeck = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.22, 8.0), floorboardsMat);
    f2WestDeck.position.set(-4.5, 2.89, 0);
    f2WestDeck.receiveShadow = true;
    const f2EastDeck = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.22, 8.0), floorboardsMat);
    f2EastDeck.position.set(4.5, 2.89, 0);
    f2EastDeck.receiveShadow = true;
    const f2NorthDeck = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.22, 2.0), floorboardsMat);
    f2NorthDeck.position.set(0, 2.89, -3.0);
    f2NorthDeck.receiveShadow = true;
    const f2SouthBeam = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.22, 2.0), floorboardsMat);
    f2SouthBeam.position.set(0, 2.89, 3.0);
    f2SouthBeam.receiveShadow = true;
    houseGroup.add(f2WestDeck, f2EastDeck, f2NorthDeck, f2SouthBeam);

    // Oak runner rails flanking the Floor 2 sliding drawer bay (X = -3.08 and +3.08)
    for (const rx of [-3.08, 3.08]) {
      const runner = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 7.8), darkTimberMat);
      runner.position.set(rx, 2.96, 0.1);
      houseGroup.add(runner);
    }

    // Floor 3 Attic Slab (Y = 6.0m, with open stairwell slots at X = -5 and X = +5)
    const f3CenterDeck = new THREE.Mesh(new THREE.BoxGeometry(8.0, 0.22, 8.0), floorboardsMat);
    f3CenterDeck.position.set(0, 5.89, 0);
    f3CenterDeck.receiveShadow = true;
    const f3WestLanding = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.22, 1.8), floorboardsMat);
    f3WestLanding.position.set(-5.0, 5.89, 3.1);
    const f3EastLanding = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.22, 1.8), floorboardsMat);
    f3EastLanding.position.set(5.0, 5.89, 3.1);
    houseGroup.add(f3CenterDeck, f3WestLanding, f3EastLanding);

    // Rooftop Observation Terrace Deck (Y = 9.0m)
    const rooftopDeck = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.24, 8.2), floorboardsMat);
    rooftopDeck.position.set(0, 8.88, 0);
    rooftopDeck.receiveShadow = true;
    houseGroup.add(rooftopDeck);

    // Warm Hanging Studio Lantern Fixtures on each floor
    const studioLanternGlows: THREE.Mesh[] = [];
    for (const [lx, ly, lz] of [
      [1.2, 2.55, 0.8],
      [-2.2, 2.55, 1.2],
      [0.0, 5.55, 0.4],
      [0.8, 8.4, -0.8]
    ] as Array<[number, number, number]>) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.42, 6), ironMat);
      cord.position.set(lx, ly + 0.22, lz);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.22, 10), brassMat);
      shade.position.set(lx, ly + 0.04, lz);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), warmGlowMat);
      bulb.position.set(lx, ly - 0.08, lz);
      studioLanternGlows.push(bulb);
      houseGroup.add(cord, shade, bulb);
    }

    // Ground Floor Drafting Room Desk & Architectural Blueprint Scroll
    const draftingDesk = new THREE.Group();
    draftingDesk.position.set(1.6, 0, 0.6);
    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 1.2), oakTimberMat);
    deskTop.position.set(0, 0.92, 0);
    deskTop.rotation.x = 0.14;
    deskTop.castShadow = true;
    const blueprintSheet = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.02, 0.85),
      ctx.materials.toon(0x5588bb)
    );
    blueprintSheet.position.set(0, 0.98, 0);
    blueprintSheet.rotation.x = 0.14;
    for (const [legX, legZ] of [
      [-0.9, -0.45],
      [0.9, -0.45],
      [-0.9, 0.45],
      [0.9, 0.45]
    ]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.1), darkTimberMat);
      leg.position.set(legX, 0.45, legZ);
      draftingDesk.add(leg);
    }
    draftingDesk.add(deskTop, blueprintSheet);
    houseGroup.add(draftingDesk);

    // =========================================================================
    // 3. GLAZED MASONRY CHASE TRACK & BRASS COUNTERWEIGHT SPHERE
    // =========================================================================
    const chaseGroup = new THREE.Group();
    chaseGroup.name = 'custom_masonry_chase_track';
    chaseGroup.position.set(-1.5, 0, -2.5);
    root.add(chaseGroup);

    // Masonry chase side walls rising through all 3 stories (Y = 0..9.0m)
    for (const sx of [-0.72, 0.72]) {
      const chaseWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, 9.0, 1.3), masonryStoneMat);
      chaseWall.position.set(sx, 4.5, 0);
      chaseWall.castShadow = true;
      chaseWall.receiveShadow = true;
      chaseGroup.add(chaseWall);
    }
    const chaseBack = new THREE.Mesh(new THREE.BoxGeometry(1.72, 9.0, 0.26), masonryDarkMat);
    chaseBack.position.set(0, 4.5, -0.58);
    chaseGroup.add(chaseBack);

    // Twin vertical brass guide rails inside the chase
    for (const rx of [-0.26, 0.26]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 8.8, 8), brassMat);
      rail.position.set(rx, 4.4, 0.05);
      chaseGroup.add(rail);
    }

    // Glazed front inspection panes on Floor 1 and Floor 3
    for (const paneY of [1.45, 7.45]) {
      const glassPane = new THREE.Mesh(new THREE.BoxGeometry(1.22, 2.2, 0.06), glassMat);
      glassPane.position.set(0, paneY, 0.62);
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.12, 0.14), ironMat);
      topBar.position.set(0, paneY + 1.12, 0.62);
      const botBar = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.12, 0.14), ironMat);
      botBar.position.set(0, paneY - 1.12, 0.62);
      chaseGroup.add(glassPane, topBar, botBar);
    }

    // Inspection beacon ring at Floor 1 drafting chase
    const chaseBeaconMat = alertGlowMat.clone();
    const chaseBeacon = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.045, 8, 20), chaseBeaconMat);
    chaseBeacon.position.set(0, 1.35, 0.72);
    chaseGroup.add(chaseBeacon);

    // Brass Counterweight Sphere (starts trapped in Floor 1/3 chase, drops through all 3 stories in Ketsu)
    const sphereGroup = new THREE.Group();
    sphereGroup.position.set(-1.5, 1.35, -2.42);
    const counterweightSphere = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 14), brassMat);
    counterweightSphere.castShadow = true;
    const sphereBand = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.035, 8, 20), warmGlowMat);
    sphereBand.rotation.x = Math.PI / 2;
    sphereGroup.add(counterweightSphere, sphereBand);
    root.add(sphereGroup);

    // =========================================================================
    // 4. ARTICULATED HINGED EXTERIOR FACADE PANELS (115° SWING, NO CLIPPING)
    // =========================================================================
    const leftHingePivot = new THREE.Group();
    leftHingePivot.name = 'hinged_facade_left_pivot';
    leftHingePivot.position.set(-4.0, 0, 4.0);
    root.add(leftHingePivot);

    const rightHingePivot = new THREE.Group();
    rightHingePivot.name = 'hinged_facade_right_pivot';
    rightHingePivot.position.set(4.0, 0, 4.0);
    root.add(rightHingePivot);

    function buildFacadeWing(side: -1 | 1): THREE.Group {
      const wing = new THREE.Group();
      const offsetX = side === -1 ? 2.0 : -2.0;

      // Main 4.0m x 6.0m x 0.36m masonry/plaster wall slab
      const slab = new THREE.Mesh(new THREE.BoxGeometry(3.96, 5.96, 0.34), plasterCreamMat);
      slab.position.set(offsetX, 3.0, 0);
      slab.castShadow = true;
      slab.receiveShadow = true;
      wing.add(slab);

      // Horizontal floor cornice molding at Y = 3.0m and Y = 5.9m
      for (const cy of [0.16, 3.0, 5.88]) {
        const trim = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.22, 0.44), masonryStoneMat);
        trim.position.set(offsetX, cy, 0.02);
        wing.add(trim);
      }

      // Recessed street windows on Floor 1 & Floor 2 with oak frames
      for (const wy of [1.55, 4.55]) {
        const frame = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.85, 0.4), oakTimberMat);
        frame.position.set(offsetX, wy, 0.02);
        const pane = new THREE.Mesh(new THREE.BoxGeometry(1.42, 1.56, 0.42), glassMat);
        pane.position.set(offsetX, wy, 0.03);
        const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.6, 0.44), oakTimberMat);
        mullionV.position.set(offsetX, wy, 0.03);
        const mullionH = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.08, 0.44), oakTimberMat);
        mullionH.position.set(offsetX, wy, 0.03);
        wing.add(frame, pane, mullionV, mullionH);
      }

      // 3 Wrought-Iron Strap Hinges anchored at local X = 0 (hinge knuckle)
      const strapSign = side === -1 ? 1 : -1;
      for (const hy of [0.85, 3.0, 5.15]) {
        const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.46, 10), ironMat);
        knuckle.position.set(0, hy, 0.2);
        const strap = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.14, 0.07), ironMat);
        strap.position.set(strapSign * 0.62, hy, 0.21);
        wing.add(knuckle, strap);
      }

      return wing;
    }

    leftHingePivot.add(buildFacadeWing(-1));
    rightHingePivot.add(buildFacadeWing(1));

    // Brass Street Facade Latch mounted at the meeting stile of the left hinged panel
    const facadeLatchHandle = new THREE.Group();
    facadeLatchHandle.position.set(3.72, 1.38, 0.26);
    const latchPlate = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.62, 0.08), brassMat);
    const latchLever = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.16), brassMat);
    latchLever.position.set(-0.08, 0, 0.08);
    const latchGlowMat = alertGlowMat.clone();
    const latchIndicator = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), latchGlowMat);
    latchIndicator.position.set(0, 0.24, 0.08);
    facadeLatchHandle.add(latchPlate, latchLever, latchIndicator);
    leftHingePivot.add(facadeLatchHandle);

    // =========================================================================
    // 5. SLIDING FLOOR-SLAB DRAWER ON FLOOR 2 (EXTENDS 4.0m ALONG +Z)
    // =========================================================================
    const drawerGroup = new THREE.Group();
    drawerGroup.name = 'custom_sliding_floor_drawer';
    drawerGroup.position.set(0, 3.0, 0);
    root.add(drawerGroup);

    const drawerDeckMesh = new THREE.Mesh(new THREE.BoxGeometry(5.92, 0.24, 3.96), floorboardsMat);
    drawerDeckMesh.position.set(0, -0.12, 0);
    drawerDeckMesh.castShadow = true;
    drawerDeckMesh.receiveShadow = true;
    drawerGroup.add(drawerDeckMesh);

    // Exposed oak joists underneath the sliding drawer
    for (const jx of [-2.4, -1.2, 0, 1.2, 2.4]) {
      const dJoist = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 3.88), oakTimberMat);
      dJoist.position.set(jx, -0.3, 0);
      drawerGroup.add(dJoist);
    }

    // Front fascia board, brass pull handles, and side safety rails on the drawer
    const drawerFrontBoard = new THREE.Mesh(new THREE.BoxGeometry(5.96, 0.42, 0.14), darkTimberMat);
    drawerFrontBoard.position.set(0, -0.16, 1.98);
    drawerGroup.add(drawerFrontBoard);

    for (const hx of [-1.4, 1.4]) {
      const pullBar = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.08, 0.14), brassMat);
      pullBar.position.set(hx, -0.12, 2.1);
      drawerGroup.add(pullBar);
    }

    // Low brass safety curbs along the drawer's side edges so players feel grounded on the extended deck
    for (const sx of [-2.88, 2.88]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 3.8), brassMat);
      curb.position.set(sx, 0.11, 0);
      drawerGroup.add(curb);
    }

    // Floor 2 Oak Runner Crank Console (fixed on East Floor 2 deck at [3.5, 3.0, 2.0])
    const drawerCrankConsole = new THREE.Group();
    drawerCrankConsole.position.set(3.5, 3.0, 2.0);
    const crankBase = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.05, 0.62), darkTimberMat);
    crankBase.position.set(0, 0.525, 0);
    const drawerCrankWheel = new THREE.Group();
    drawerCrankWheel.position.set(0, 1.08, 0.28);
    const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.045, 8, 18), brassMat);
    const wheelArm = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.07, 0.06), brassMat);
    drawerCrankWheel.add(wheelRim, wheelArm);
    const drawerGlowMat = alertGlowMat.clone();
    const drawerBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), drawerGlowMat);
    drawerBeacon.position.set(0, 1.24, 0);
    drawerCrankConsole.add(crankBase, drawerCrankWheel, drawerBeacon);
    root.add(drawerCrankConsole);

    // =========================================================================
    // 6. FLOOR 2 DIVERTER LATCH & HAND-DRIVEN DUMBWAITER HOIST
    // =========================================================================
    const diverterConsole = new THREE.Group();
    diverterConsole.position.set(1.9, 3.0, -2.35);
    const divStand = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.0, 0.55), masonryStoneMat);
    divStand.position.set(0, 0.5, 0);
    const diverterArmPivot = new THREE.Group();
    diverterArmPivot.position.set(0, 1.02, 0);
    diverterArmPivot.rotation.z = -0.55;
    const divArm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.62, 0.1), brassMat);
    divArm.position.set(0, 0.28, 0);
    const divKnob = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), warmGlowMat);
    divKnob.position.set(0, 0.6, 0);
    diverterArmPivot.add(divArm, divKnob);
    const diverterGlowMat = alertGlowMat.clone();
    const diverterRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 8, 18), diverterGlowMat);
    diverterRing.rotation.x = Math.PI / 2;
    diverterRing.position.set(0, 1.02, 0);
    diverterConsole.add(divStand, diverterArmPivot, diverterRing);
    root.add(diverterConsole);

    // Hand-Driven Dumbwaiter Hoist inside the Floor 2-to-3 Shaft ([-1.5, 3.0..6.0, -2.5])
    const dumbwaiterCarriage = new THREE.Group();
    dumbwaiterCarriage.name = 'custom_dumbwaiter_hoist';
    dumbwaiterCarriage.position.set(-1.5, 3.45, -2.42);
    const carriageFrame = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.15, 0.96), oakTimberMat);
    const brassChute = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 1.35, 12, 1, true), brassMat);
    brassChute.rotation.z = 0.42; // Starts misaligned until cranked
    const hoistCable = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.6, 6), ironMat);
    hoistCable.position.set(0, 2.2, 0);
    const hoistGlowMat = alertGlowMat.clone();
    const hoistBeacon = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.04, 8, 16), hoistGlowMat);
    hoistBeacon.position.set(0, 0, 0.54);
    dumbwaiterCarriage.add(carriageFrame, brassChute, hoistCable, hoistBeacon);
    root.add(dumbwaiterCarriage);

    // Dumbwaiter Hoist Crank Console on West Floor 2 deck ([-3.4, 3.0, -2.0])
    const hoistCrankConsole = new THREE.Group();
    hoistCrankConsole.position.set(-3.4, 3.0, -2.0);
    const hoistPedestal = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.05, 0.62), darkTimberMat);
    hoistPedestal.position.set(0, 0.525, 0);
    const hoistCrankWheel = new THREE.Group();
    hoistCrankWheel.position.set(0, 1.08, 0.28);
    hoistCrankWheel.add(
      new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.045, 8, 18), brassMat),
      new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.07, 0.06), brassMat)
    );
    hoistCrankConsole.add(hoistPedestal, hoistCrankWheel);
    root.add(hoistCrankConsole);

    // =========================================================================
    // 7. FLOOR 3 ATTIC RESONANCE BELL, RELEASE LEVER & UNFOLDING ROOFTOP TERRACE
    // =========================================================================
    const atticBellFrame = new THREE.Group();
    atticBellFrame.position.set(1.5, 6.0, -2.0);
    for (const bx of [-0.65, 0.65]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.5, 0.18), darkTimberMat);
      post.position.set(bx, 1.25, 0);
      atticBellFrame.add(post);
    }
    const bellCrossbar = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.2, 0.22), darkTimberMat);
    bellCrossbar.position.set(0, 2.45, 0);
    const atticBellPivot = new THREE.Group();
    atticBellPivot.position.set(0, 2.35, 0);
    const bellBody = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.72, 14), brassMat);
    bellBody.position.set(0, -0.45, 0);
    const bellClapper = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), ironMat);
    bellClapper.position.set(0, -0.82, 0);
    atticBellPivot.add(bellBody, bellClapper);
    atticBellFrame.add(bellCrossbar, atticBellPivot);
    root.add(atticBellFrame);

    // Counterweight Release Lever on Floor 3 ([-0.1, 6.0, -2.1])
    const releaseConsole = new THREE.Group();
    releaseConsole.position.set(-0.1, 6.0, -2.1);
    const relBase = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.0, 0.6), masonryStoneMat);
    relBase.position.set(0, 0.5, 0);
    const relLeverPivot = new THREE.Group();
    relLeverPivot.position.set(0, 1.02, 0);
    relLeverPivot.rotation.x = -0.45;
    const relRod = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.68, 8), brassMat);
    relRod.position.set(0, 0.34, 0);
    const relOrb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), warmGlowMat);
    relOrb.position.set(0, 0.68, 0);
    relLeverPivot.add(relRod, relOrb);
    const releaseGlowMat = alertGlowMat.clone();
    const releaseRing = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.045, 8, 18), releaseGlowMat);
    releaseRing.rotation.x = Math.PI / 2;
    releaseRing.position.set(0, 1.03, 0);
    releaseConsole.add(relBase, relLeverPivot, releaseRing);
    root.add(releaseConsole);

    // Folding Rooftop Observation Terrace Pergola & Skylight Leaves (unfold from 0° -> 90° in Ketsu)
    const rooftopFoldPivots: Array<{ pivot: THREE.Group; axis: 'x' | 'z'; targetRad: number }> = [];
    const roofConfigs: Array<{ pos: [number, number, number]; size: [number, number, number]; offset: [number, number, number]; axis: 'x' | 'z'; targetRad: number }> = [
      { pos: [0, 9.0, 3.85], size: [11.6, 0.14, 1.15], offset: [0, 0, -0.55], axis: 'x', targetRad: -Math.PI * 0.5 },
      { pos: [0, 9.0, -3.85], size: [11.6, 0.14, 1.15], offset: [0, 0, 0.55], axis: 'x', targetRad: Math.PI * 0.5 },
      { pos: [-5.85, 9.0, 0], size: [1.15, 0.14, 7.6], offset: [0.55, 0, 0], axis: 'z', targetRad: -Math.PI * 0.5 },
      { pos: [5.85, 9.0, 0], size: [1.15, 0.14, 7.6], offset: [-0.55, 0, 0], axis: 'z', targetRad: Math.PI * 0.5 }
    ];
    for (const cfg of roofConfigs) {
      const pivot = new THREE.Group();
      pivot.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(cfg.size[0], cfg.size[1], cfg.size[2]), roofSlateMat);
      leaf.position.set(cfg.offset[0], cfg.offset[1], cfg.offset[2]);
      leaf.castShadow = true;
      const brassEdge = new THREE.Mesh(
        new THREE.BoxGeometry(cfg.size[0] * 0.98, 0.18, cfg.size[2] * 0.15),
        brassMat
      );
      brassEdge.position.set(cfg.offset[0], cfg.offset[1], cfg.offset[2]);
      pivot.add(leaf, brassEdge);
      root.add(pivot);
      rooftopFoldPivots.push({ pivot, axis: cfg.axis, targetRad: cfg.targetRad });
    }

    // =========================================================================
    // 8. COLLISION WORLD REGISTRATION (STATIC FLOORS/STAIRS + DYNAMIC CUTAWAY)
    // =========================================================================
    // Static walkable decks (Floor 2 fixed wings, Floor 3 attic, Rooftop terrace)
    collisionWorld.addWalkable({ id: 'f2_west_deck', kind: 'box', center: [-4.5, 2.78, 0], size: [3.0, 0.22, 8.0] });
    collisionWorld.addWalkable({ id: 'f2_east_deck', kind: 'box', center: [4.5, 2.78, 0], size: [3.0, 0.22, 8.0] });
    collisionWorld.addWalkable({ id: 'f2_north_deck', kind: 'box', center: [0, 2.78, -3.0], size: [6.0, 0.22, 2.0] });
    collisionWorld.addWalkable({ id: 'f2_south_deck', kind: 'box', center: [0, 2.78, 3.0], size: [6.0, 0.22, 2.0] });
    collisionWorld.addWalkable({ id: 'f3_center_deck', kind: 'box', center: [0, 5.78, 0], size: [8.0, 0.22, 8.0] });
    collisionWorld.addWalkable({ id: 'f3_west_landing', kind: 'box', center: [-5.0, 5.78, 3.1], size: [2.0, 0.22, 1.8] });
    collisionWorld.addWalkable({ id: 'f3_east_landing', kind: 'box', center: [5.0, 5.78, 3.1], size: [2.0, 0.22, 1.8] });
    collisionWorld.addWalkable({ id: 'rooftop_terrace_deck', kind: 'box', center: [0, 8.78, 0], size: [12.0, 0.22, 8.0] });

    // Static continuous interior stair flights (2.0m wide, clear of central drawer & facade arcs)
    collisionWorld.addWalkable({
      id: 'stairs_f1_to_f2',
      kind: 'stairs',
      center: [5.0, 0.0, 0.0],
      size: [2.0, 3.0, 6.0],
      rampAxis: '-z'
    });
    collisionWorld.addWalkable({
      id: 'stairs_f2_to_f3',
      kind: 'stairs',
      center: [-5.0, 3.0, 0.0],
      size: [2.0, 3.0, 6.0],
      rampAxis: '+z'
    });
    collisionWorld.addWalkable({
      id: 'stairs_f3_to_roof',
      kind: 'stairs',
      center: [5.0, 6.0, 0.0],
      size: [2.0, 3.0, 6.0],
      rampAxis: '-z'
    });

    // Dynamic walkable Floor 2 sliding slab drawer
    collisionWorld.addWalkable({
      id: 'floor2_sliding_drawer_deck',
      kind: 'platform',
      center: [0, 2.76, 0],
      size: [6.0, 0.24, 4.0],
      object: drawerGroup,
      localOffset: [0, -0.24, 0],
      attachable: true
    });

    // Dynamic blocking volumes bound to the left & right hinged facade panels
    collisionWorld.addBlocker({
      id: 'hinged_facade_left_blocker',
      center: [-2.0, 0, 4.0],
      size: [4.0, 6.0, 0.36],
      object: leftHingePivot,
      localOffset: [2.0, 0, 0]
    });
    collisionWorld.addBlocker({
      id: 'hinged_facade_right_blocker',
      center: [2.0, 0, 4.0],
      size: [4.0, 6.0, 0.36],
      object: rightHingePivot,
      localOffset: [-2.0, 0, 0]
    });

    // Static exterior masonry walls (north, west, east, front flank piers)
    collisionWorld.addBlocker({ id: 'wall_north', center: [0, 0, -4.0], size: [12.0, 9.0, 0.4] });
    collisionWorld.addBlocker({ id: 'wall_west', center: [-6.0, 0, 0], size: [0.4, 9.0, 8.0] });
    collisionWorld.addBlocker({ id: 'wall_east', center: [6.0, 0, 0], size: [0.4, 9.0, 8.0] });
    collisionWorld.addBlocker({ id: 'wall_front_flank_w', center: [-5.0, 0, 4.0], size: [2.0, 9.0, 0.4] });
    collisionWorld.addBlocker({ id: 'wall_front_flank_e', center: [5.0, 0, 4.0], size: [2.0, 9.0, 0.4] });

    // =========================================================================
    // 9. KISHOTENKETSU 4-STEP STATE MACHINE & ARTICULATION INTERPOLATION
    // =========================================================================
    let step1ChaseInspected = false;
    let facadeOpen = false;
    let diverterRouted = false;
    let drawerExtended = false;
    let dumbwaiterAligned = false;
    let counterweightReleased = false;
    let counterweightResolved = false;
    let atticBellRung = false;
    let rooftopUnfolded = false;
    let photoResonanceTriggered = false;

    // Smoothly interpolated kinematic values
    let hingeProgress = 0; // 0 = closed, 1 = 115 deg open
    let drawerOffsetZ = 0; // 0..4.0m
    let diverterProgress = 0; // 0..1
    let dumbwaiterProgress = 0; // 0..1
    let sphereDropProgress = 0; // 0..1 across 3 stories
    let rooftopFoldProgress = 0; // 0..1
    let bellSwingPhase = 0;
    let bellSwingEnergy = 0;

    const companion = ctx.createCompanion([-2.2, 0, 9.5]);
    companion.setState('lead');
    companion.setTarget(new THREE.Vector3(0, 0, 5.2));
    companion.say('拉动街面黄铜门栓，把整座三层工坊像微缩建筑模型一样打开吧！', 5);

    function syncObjectivesAndHud(): void {
      const step2Done = facadeOpen && diverterRouted;
      const step3Done = drawerExtended && dumbwaiterAligned;
      const step4Done = counterweightResolved && atticBellRung && rooftopUnfolded;

      ctx.hud.setObjectives([
        { id: 'ki_chase', label: '起：在底层制图室观察玻璃砖石竖槽内的黄铜配重球', done: step1ChaseInspected },
        { id: 'sho_facade', label: '承：拉栓外开 115° 铰链外墙并扳动二层分流开关', done: step2Done },
        { id: 'ten_drawer', label: '转：拉出 4.0m 二层楼板抽屉并对齐手摇货梯溜槽', done: step3Done },
        { id: 'ketsu_bell', label: '合：释放黄铜配重球贯通三层、撞响阁楼铜钟并展开屋顶露台', done: step4Done }
      ]);

      ctx.hud.setStatusBadge(
        step4Done
          ? '工坊全贯通 · 屋顶露台已展开'
          : step3Done
            ? '三层轨道对齐 · 可释放配重球'
            : step2Done
              ? '外墙已敞开 · 待拉出二层抽屉'
              : facadeOpen
                ? '铰链外墙已开 115°'
                : '联排工坊闭合中'
      );

      ctx.hud.setCustomActions([
        {
          id: 'toggle_facade',
          label: facadeOpen ? '合上铰链外墙' : '打开 115° 铰链外墙',
          hotkey: '1',
          active: facadeOpen,
          onClick: () => toggleHingedFacade()
        },
        {
          id: 'toggle_drawer',
          label: drawerExtended ? '收回二层抽屉' : '拉出 4.0m 二层抽屉',
          hotkey: '2',
          active: drawerExtended,
          onClick: () => toggleFloorDrawer()
        },
        {
          id: 'align_dumbwaiter',
          label: dumbwaiterAligned ? '货梯已对齐' : '摇动对齐手摇货梯',
          hotkey: '3',
          active: dumbwaiterAligned,
          onClick: () => alignDumbwaiterHoist()
        },
        {
          id: 'release_sphere',
          label: counterweightResolved ? '配重已贯通' : '释放配重球',
          hotkey: '4',
          active: counterweightResolved,
          onClick: () => releaseCounterweight()
        }
      ]);
    }

    function inspectMasonryChase(): void {
      step1ChaseInspected = true;
      chaseBeaconMat.color.setHex(0x7be0a2);
      chaseBeaconMat.emissive.setHex(0x7be0a2);
      ctx.audio.playChime(0);
      ctx.hud.showToast('发现被困的黄铜配重球！先拉动街面门栓打开铰链外墙，再沿二层竖槽疏通轨道。');
      companion.say('配重球卡在砖石竖槽里，打开外墙就能看到二层的暗藏木梁与分流阀！', 4.5);
      syncObjectivesAndHud();
    }

    function toggleHingedFacade(): void {
      step1ChaseInspected = true;
      facadeOpen = !facadeOpen;
      ctx.audio.playInteract();
      ctx.audio.playChime(facadeOpen ? 1 : 0);
      latchGlowMat.color.setHex(facadeOpen ? 0x7be0a2 : 0xf2a154);
      latchGlowMat.emissive.setHex(facadeOpen ? 0x7be0a2 : 0xf2a154);
      ctx.setInteractableLabel(
        'facade_brass_latch',
        facadeOpen ? '合上铰链街面外墙' : '拉动黄铜门栓（外开 115° 铰链外墙）'
      );
      ctx.hud.showToast(
        facadeOpen
          ? '双扇铰链外墙沿锻铁合页外开 115°，露出承重木梁与二层分流开关！'
          : '双扇铰链外墙已缓缓合拢。'
      );
      if (facadeOpen) {
        companion.setTarget(new THREE.Vector3(3.2, 0, 2.2));
        companion.say('整面墙打开了！上东侧楼梯去二层扳动分流开关并拉出楼板抽屉吧！', 4.5);
      }
      syncObjectivesAndHud();
    }

    function toggleFloor2Diverter(): void {
      step1ChaseInspected = true;
      if (!facadeOpen) {
        facadeOpen = true;
        latchGlowMat.color.setHex(0x7be0a2);
        latchGlowMat.emissive.setHex(0x7be0a2);
      }
      diverterRouted = true;
      diverterGlowMat.color.setHex(0x7be0a2);
      diverterGlowMat.emissive.setHex(0x7be0a2);
      ctx.audio.playChime(2);
      ctx.hud.showToast('二层黄铜分流挡板已切入主竖槽！现在摇动橡木曲柄拉出二层楼板抽屉。');
      syncObjectivesAndHud();
    }

    function toggleFloorDrawer(): void {
      step1ChaseInspected = true;
      if (!facadeOpen) {
        facadeOpen = true;
        latchGlowMat.color.setHex(0x7be0a2);
        latchGlowMat.emissive.setHex(0x7be0a2);
      }
      drawerExtended = !drawerExtended;
      ctx.audio.playInteract();
      ctx.audio.playChime(drawerExtended ? 3 : 1);
      drawerGlowMat.color.setHex(drawerExtended ? 0x7be0a2 : 0xf2a154);
      drawerGlowMat.emissive.setHex(drawerExtended ? 0x7be0a2 : 0xf2a154);
      ctx.setInteractableLabel(
        'drawer_oak_crank',
        drawerExtended ? '收回二层楼板抽屉' : '摇动橡木曲柄（拉出 4.0m 二层楼板抽屉）'
      );
      ctx.hud.showToast(
        drawerExtended
          ? '二层楼板抽屉沿橡木滑轨向外延伸 4.0m，二至三层货梯竖井彻底敞开！'
          : '二层楼板抽屉已退回工坊内部。'
      );
      syncObjectivesAndHud();
    }

    function alignDumbwaiterHoist(): void {
      step1ChaseInspected = true;
      if (!facadeOpen) facadeOpen = true;
      if (!drawerExtended) drawerExtended = true;
      dumbwaiterAligned = true;
      hoistGlowMat.color.setHex(0x7be0a2);
      hoistGlowMat.emissive.setHex(0x7be0a2);
      ctx.audio.playChime(4);
      ctx.hud.showToast('手摇货梯与黄铜溜槽精确对齐！前往三层阁楼拉下配重释放杆。');
      syncObjectivesAndHud();
    }

    function releaseCounterweight(): void {
      step1ChaseInspected = true;
      if (!facadeOpen || !diverterRouted || !drawerExtended || !dumbwaiterAligned) {
        ctx.hud.showToast('请先打开铰链外墙、扳动二层分流开关、拉出楼板抽屉并对齐手摇货梯！');
        ctx.audio.playInteract();
        return;
      }
      if (!counterweightReleased) {
        counterweightReleased = true;
        sphereDropProgress = 0.001;
        releaseGlowMat.color.setHex(0x7be0a2);
        releaseGlowMat.emissive.setHex(0x7be0a2);
        ctx.audio.playInteract();
        ctx.hud.showToast('黄铜配重球释放！正沿三层砖石竖槽与货梯溜槽极速下落…');
      }
      syncObjectivesAndHud();
    }

    // Register interactables in Kishotenketsu order (Ki -> Sho -> Ten -> Ketsu)
    ctx.registerInteractable({
      id: 'inspect_masonry_chase',
      label: '观察玻璃砖石竖槽与黄铜配重球',
      object: chaseBeacon,
      radius: 3.4,
      hint: '起：检查被困的配重球',
      onInteract: () => inspectMasonryChase()
    });

    ctx.registerInteractable({
      id: 'facade_brass_latch',
      label: '拉动黄铜门栓（外开 115° 铰链外墙）',
      object: facadeLatchHandle,
      radius: 3.8,
      hint: '承：打开双扇铰链外立面',
      onInteract: () => toggleHingedFacade()
    });

    ctx.registerInteractable({
      id: 'floor2_diverter_latch',
      label: '扳动二层砖石竖槽分流开关',
      object: diverterConsole,
      radius: 3.4,
      hint: '承：接通二层配重分流轨',
      onInteract: () => toggleFloor2Diverter()
    });

    ctx.registerInteractable({
      id: 'drawer_oak_crank',
      label: '摇动橡木曲柄（拉出 4.0m 二层楼板抽屉）',
      object: drawerCrankConsole,
      radius: 3.6,
      hint: '转：滑动延伸二层楼板抽屉',
      onInteract: () => toggleFloorDrawer()
    });

    ctx.registerInteractable({
      id: 'dumbwaiter_hoist_crank',
      label: '摇动手摇货梯对齐上下配重溜槽',
      object: hoistCrankConsole,
      radius: 3.6,
      hint: '转：对齐二至三层货梯竖井',
      onInteract: () => alignDumbwaiterHoist()
    });

    ctx.registerInteractable({
      id: 'release_counterweight_lever',
      label: '拉下三层配重释放杆',
      object: releaseConsole,
      radius: 3.6,
      hint: '合：释放配重球撞响阁楼铜钟',
      onInteract: () => releaseCounterweight()
    });

    // Photo resonance when photographing the open cutaway atelier
    const unsubPhoto = ctx.onPhotoTaken(() => {
      if (facadeOpen && drawerExtended && !photoResonanceTriggered) {
        photoResonanceTriggered = true;
        ctx.audio.playChime(5);
        ctx.hud.showToast('剖面建筑定格成功！冷调北向天光与三层暖琥珀工坊灯池完美映入镜头。');
      }
    });

    // Deterministic kinematics step function shared by update(dt) and runHeadlessSelfTest()
    function stepArticulation(dt: number): void {
      const clampedDt = Math.min(dt, 0.1);
      const smoothFactor = 1 - Math.exp(-5.5 * clampedDt);

      // 1. Hinged facade panels: smooth angular interpolation 0° <-> 115°
      const targetHinge = facadeOpen ? 1 : 0;
      hingeProgress += (targetHinge - hingeProgress) * smoothFactor;
      if (Math.abs(targetHinge - hingeProgress) < 0.001) hingeProgress = targetHinge;
      leftHingePivot.rotation.y = -HINGE_OPEN_RAD * hingeProgress;
      rightHingePivot.rotation.y = HINGE_OPEN_RAD * hingeProgress;
      latchLever.rotation.z = hingeProgress * 0.65;

      // 2. Floor 2 sliding slab drawer: smooth linear interpolation 0.0m <-> 4.0m along +Z
      const targetDrawerZ = drawerExtended ? DRAWER_EXTENSION_M : 0;
      drawerOffsetZ += (targetDrawerZ - drawerOffsetZ) * smoothFactor;
      if (Math.abs(targetDrawerZ - drawerOffsetZ) < 0.002) drawerOffsetZ = targetDrawerZ;
      drawerGroup.position.z = drawerOffsetZ;
      drawerCrankWheel.rotation.z = -drawerOffsetZ * 1.9;

      // 3. Floor 2 diverter switch
      const targetDiverter = diverterRouted ? 1 : 0;
      diverterProgress += (targetDiverter - diverterProgress) * smoothFactor;
      diverterArmPivot.rotation.z = THREE.MathUtils.lerp(-0.55, 0.55, diverterProgress);

      // 4. Hand-driven dumbwaiter alignment
      const targetHoist = dumbwaiterAligned ? 1 : 0;
      dumbwaiterProgress += (targetHoist - dumbwaiterProgress) * smoothFactor;
      if (Math.abs(targetHoist - dumbwaiterProgress) < 0.001) dumbwaiterProgress = targetHoist;
      dumbwaiterCarriage.position.y = THREE.MathUtils.lerp(3.45, 4.55, dumbwaiterProgress);
      brassChute.rotation.z = THREE.MathUtils.lerp(0.42, 0.0, dumbwaiterProgress);
      hoistCrankWheel.rotation.z = -dumbwaiterProgress * Math.PI * 3;

      // 5. Ketsu counterweight 3-story drop, attic bell strike, and rooftop terrace unfolding
      if (counterweightReleased && !counterweightResolved) {
        sphereDropProgress = Math.min(1, sphereDropProgress + clampedDt * 0.85);
        // Smooth 3-story drop from Floor 3 top (Y = 8.4m) through Floor 2 chute (Y = 4.5m) to Ground bell trigger (Y = 0.55m)
        const dropY = THREE.MathUtils.lerp(8.4, 0.55, sphereDropProgress * sphereDropProgress);
        const lateralSwing = Math.sin(sphereDropProgress * Math.PI * 2) * 0.14;
        sphereGroup.position.set(-1.5 + lateralSwing, dropY, -2.42);
        relLeverPivot.rotation.x = THREE.MathUtils.lerp(-0.45, 0.55, Math.min(1, sphereDropProgress * 3));

        if (sphereDropProgress >= 1) {
          counterweightResolved = true;
          atticBellRung = true;
          rooftopUnfolded = true;
          bellSwingEnergy = 1.0;
          ctx.audio.playAwakenChord();
          ctx.audio.playChime(5);
          ctx.hud.showToast('铛——！配重球贯通三层撞响阁楼铜钟，屋顶观景露台随之展开！', 5000);
          companion.setState('celebrate');
          companion.say('太棒了！整座剖面工坊的配重机关全部贯通，屋顶露台也打开了！', 5);
          syncObjectivesAndHud();
        }
      } else if (!counterweightReleased) {
        // Gentle idle glint at resting chase position
        sphereGroup.position.set(-1.5, dumbwaiterAligned ? 8.4 : 1.35, -2.42);
      }

      // 6. Attic bell damped harmonic swing
      if (bellSwingEnergy > 0 || atticBellRung) {
        bellSwingPhase += clampedDt * (atticBellRung ? 3.2 : 1.4);
        bellSwingEnergy = Math.max(0, bellSwingEnergy - clampedDt * 0.18);
        const amp = (atticBellRung ? 0.16 : 0.0) + bellSwingEnergy * 0.55;
        atticBellPivot.rotation.z = Math.sin(bellSwingPhase) * amp;
      }

      // 7. Rooftop terrace folding canopy & celebration lantern glow
      const targetRoof = rooftopUnfolded ? 1 : 0;
      rooftopFoldProgress += (targetRoof - rooftopFoldProgress) * smoothFactor;
      if (Math.abs(targetRoof - rooftopFoldProgress) < 0.001) rooftopFoldProgress = targetRoof;
      for (const leaf of rooftopFoldPivots) {
        if (leaf.axis === 'x') {
          leaf.pivot.rotation.x = leaf.targetRad * rooftopFoldProgress;
        } else {
          leaf.pivot.rotation.z = leaf.targetRad * rooftopFoldProgress;
        }
      }
      rooftopCelebrationLight.intensity = rooftopFoldProgress * 2.8;

      // Sync world matrices so dynamic CollisionWorld volumes reflect current articulation immediately
      leftHingePivot.updateMatrixWorld(true);
      rightHingePivot.updateMatrixWorld(true);
      drawerGroup.updateMatrixWorld(true);
      collisionWorld.updateMovingPlatforms();
    }

    syncObjectivesAndHud();
    ctx.hud.setHint('走近街面拉动黄铜门栓（或按 [E] / [1-4]），打开铰链外墙与抽拉楼板探索三层工坊');
    ctx.audio.startAmbience('wind');

    return {
      update(dt, state) {
        stepArticulation(dt);

        // Subtle warm lantern shimmer contrasting with cool northern daylight
        const pulse = 1 + Math.sin(state.elapsed * 2.4) * 0.06;
        f1LanternLight.intensity = 2.2 * pulse;
        f2LanternLight.intensity = 2.0 * pulse;
        f3LanternLight.intensity = 2.1 * pulse;
        for (const glow of studioLanternGlows) {
          glow.scale.setScalar(0.96 + Math.sin(state.elapsed * 3.1) * 0.04);
        }
      },

      getStateSnapshot() {
        return {
          step1ChaseInspected,
          facadeOpen,
          hingeAngleDeg: Number((hingeProgress * HINGE_OPEN_DEG).toFixed(1)),
          diverterRouted,
          drawerExtended,
          drawerOffsetM: Number(drawerOffsetZ.toFixed(2)),
          dumbwaiterAligned,
          counterweightReleased,
          counterweightResolved,
          atticBellRung,
          rooftopUnfolded,
          photoResonanceTriggered,
          companionState: companion.getState()
        };
      },

      runHeadlessSelfTest() {
        const steps: string[] = [];

        // Ensure transforms start cleanly synchronized
        stepArticulation(1 / 60);

        // 1. Verify closed hinged facade panels block walking through Z = 4.0
        const closedHit = collisionWorld.resolveHorizontalBlockers(0, 4.6, 0, 3.9, 0.0);
        const closedBlocked = closedHit.collided && closedHit.hitIds.some((id) => id.includes('hinged_facade'));
        steps.push(`Closed hinged facade blocks entry at Z=4.0: ${closedBlocked} (${closedHit.hitIds.join(', ')})`);

        // 2. Step 1 (Ki): Inspect glazed masonry chase
        inspectMasonryChase();
        steps.push(`Step 1 (Ki) inspected glazed masonry chase: ${step1ChaseInspected}`);

        // 3. Step 2 (Sho): Unlatch hinged facade panels (115°) and flip Floor 2 diverter
        toggleHingedFacade();
        for (let i = 0; i < 120; i++) stepArticulation(1 / 60);
        const openedAngleDeg = Math.abs(THREE.MathUtils.radToDeg(leftHingePivot.rotation.y));
        const openClear = !collisionWorld.resolveHorizontalBlockers(0, 4.6, 0, 3.9, 0.0).collided;
        toggleFloor2Diverter();
        for (let i = 0; i < 45; i++) stepArticulation(1 / 60);
        const hingePassed = facadeOpen && Math.abs(openedAngleDeg - HINGE_OPEN_DEG) < 0.5 && openClear && diverterRouted;
        steps.push(
          `Step 2 (Sho) opened facade to ${openedAngleDeg.toFixed(1)} deg, path clear=${openClear}, diverter=${diverterRouted}`
        );

        // 4. Step 3 (Ten): Extend Floor 2 slab drawer 4.0m and verify dynamic walkable volume + align dumbwaiter
        const preDrawerSupport = collisionWorld.sampleSupportHeight(0, 5.0, 2.8, 0.85, () => 0);
        toggleFloorDrawer();
        for (let i = 0; i < 120; i++) stepArticulation(1 / 60);
        const postDrawerSupport = collisionWorld.sampleSupportHeight(0, 5.0, 2.8, 0.85, () => 0);
        const drawerWalkableOk =
          preDrawerSupport.height < 0.5 &&
          Math.abs(drawerGroup.position.z - DRAWER_EXTENSION_M) < 0.02 &&
          Math.abs(postDrawerSupport.height - 3.0) < 0.05 &&
          postDrawerSupport.supportId === 'floor2_sliding_drawer_deck';

        alignDumbwaiterHoist();
        for (let i = 0; i < 90; i++) stepArticulation(1 / 60);
        const dumbwaiterOk = dumbwaiterAligned && Math.abs(brassChute.rotation.z) < 0.02;
        steps.push(
          `Step 3 (Ten) drawer extended to ${drawerGroup.position.z.toFixed(2)}m (supportY=${postDrawerSupport.height.toFixed(2)}m), dumbwaiter aligned=${dumbwaiterOk}`
        );

        // 5. Verify interior stairs support ascent from Floor 1 -> Floor 2
        const stairMidSample = collisionWorld.sampleSupportHeight(5.0, 0.0, 1.3, 0.85, () => 0);
        const stairsOk = Math.abs(stairMidSample.height - 1.5) < 0.15;
        steps.push(`Verified interior stair walkability at mid-flight: ${stairsOk} (Y=${stairMidSample.height.toFixed(2)}m)`);

        // 6. Step 4 (Ketsu): Release brass counterweight sphere, strike attic bell, unfold rooftop terrace
        releaseCounterweight();
        for (let i = 0; i < 180; i++) stepArticulation(1 / 60);
        const ketsuOk =
          counterweightResolved &&
          atticBellRung &&
          rooftopUnfolded &&
          rooftopFoldProgress > 0.95 &&
          sphereGroup.position.y < 0.7;
        steps.push(
          `Step 4 (Ketsu) counterweight resolved=${counterweightResolved}, bell=${atticBellRung}, rooftopUnfolded=${rooftopUnfolded} (progress=${rooftopFoldProgress.toFixed(2)})`
        );

        // 7. Verify all scene graph coordinates remain finite
        let allFinite = true;
        root.traverse((o) => {
          if (
            !Number.isFinite(o.position.x) ||
            !Number.isFinite(o.position.y) ||
            !Number.isFinite(o.position.z) ||
            !Number.isFinite(o.rotation.x) ||
            !Number.isFinite(o.rotation.y) ||
            !Number.isFinite(o.rotation.z)
          ) {
            allFinite = false;
          }
        });
        steps.push(`Verified finite scene transforms: ${allFinite}`);

        const passed =
          closedBlocked &&
          step1ChaseInspected &&
          hingePassed &&
          drawerWalkableOk &&
          dumbwaiterOk &&
          stairsOk &&
          ketsuOk &&
          allFinite;

        return {
          passed,
          steps,
          details: {
            closedBlocked,
            openedAngleDeg: Number(openedAngleDeg.toFixed(1)),
            openClear,
            diverterRouted,
            drawerOffsetM: Number(drawerGroup.position.z.toFixed(2)),
            postDrawerSupportY: Number(postDrawerSupport.height.toFixed(2)),
            dumbwaiterOk,
            stairsOk,
            ketsuOk,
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

export default d17CutawayAtelier;
