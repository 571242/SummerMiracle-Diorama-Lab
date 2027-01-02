import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import type {
  AtmosphereHandle,
  CustomActionButton,
  DioramaContext,
  DioramaInstance,
  DioramaModule
} from '../../engine/types';
import blueprintData from './blueprint.json';

function observatoryTerrainHeight(_x: number, z: number): number {
  if (z >= -10) return 0;
  if (z <= -12) return 1.0;
  return THREE.MathUtils.clamp((-10 - z) / 2, 0, 1);
}

interface ScaleLinkedDial {
  id: string;
  label: string;
  stepIndex: number; // 0..3 representing 0, 90, 180, 270 deg; aligned when stepIndex === 0
  currentRad: number;
  targetRad: number;
  miniHub: THREE.Group;
  macroGroup: THREE.Group;
  indicatorRing: THREE.Mesh;
  chimeStep: number;
  aligned: boolean;
}

const d08BookshopObservatory: DioramaModule = {
  meta: {
    id: 'd08_bookshop_observatory',
    title: 'D08 旧书店与屋顶天文台',
    subtitle: '室内微缩沙盘刻度盘 × 窗外屋顶建筑实时同步旋转 × 星穹望远镜观星',
    theme: '封闭暖光书店 / 微缩联动屋顶天文台',
    mechanics: ['桌案微缩尺度联动', '90° 缓动建筑拼装', '室内外全景窗视线引导', 'AI 同伴好奇与领路', '窗景拍照星光共鸣'],
    tags: ['3D', 'interior', 'scale-link', 'puzzle', 'observatory', 'companion', 'photography'],
    inspirations: ['MiSide (高密度温馨室内陪伴)', 'Maquette (微缩联动宏大建筑)', 'TOEM (窗景拍照共鸣)'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 8.6],
    spawnLookAt: [0, 1.5, -10],
    boundsRadius: 22
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(observatoryTerrainHeight);

    const root = new THREE.Group();
    ctx.scene.add(root);

    // Register & build Godot-aligned modular kit pieces from blueprint.json;
    // skip custom hero/furniture pieces that we build with rich interactive geometry below.
    // Exclude rotating bridge/turntable from static auto-colliders since we bind dynamic volumes below.
    ctx.applyBlueprint(
      blueprintData as DioramaBlueprint,
      [
        'miniature_desk',
        'bookshelf_west',
        'bookshelf_east',
        'reading_lamp',
        'rooftop_starbridge',
        'astrolabe_turntable',
        'observatory_dome'
      ],
      {
        autoCollide: true,
        excludeCollisionIds: ['rooftop_starbridge', 'astrolabe_turntable']
      }
    );

    // Deep twilight-indigo evening atmosphere with bounded warm interior bookshop practical lights
    let atmosphereHandle: AtmosphereHandle | null = null;
    if (ctx.applyAtmosphere) {
      atmosphereHandle = ctx.applyAtmosphere('twilight', {
        shadowFrustumExtent: 28,
        practicalLights: [
          {
            position: [0, 2.45, 6.0],
            color: 0xffcb80,
            intensity: 2.4,
            distance: 10.5,
            decay: 2.0
          },
          {
            position: [3.5, 1.75, 9.5],
            color: 0xffbe6b,
            intensity: 1.6,
            distance: 8.0,
            decay: 2.0,
            backingPlane: {
              width: 0.9,
              height: 1.2,
              offset: [0, 0, 0.35],
              color: 0x3b3556
            }
          }
        ]
      });
    } else {
      ctx.scene.background = new THREE.Color(0x232d54);
      ctx.scene.fog = new THREE.FogExp2(0x2b3661, 0.011);

      const hemi = new THREE.HemisphereLight(0x8ea8e6, 0x3b3556, 0.85);
      const moonLight = new THREE.DirectionalLight(0xd9e6ff, 1.15);
      moonLight.position.set(14, 24, -18);
      moonLight.castShadow = true;
      moonLight.shadow.mapSize.set(1024, 1024);
      moonLight.shadow.camera.left = -24;
      moonLight.shadow.camera.right = 24;
      moonLight.shadow.camera.top = 24;
      moonLight.shadow.camera.bottom = -24;
      root.add(hemi, moonLight);

      const deskWarmLight = new THREE.PointLight(0xffcb80, 2.4, 10.5, 2.0);
      deskWarmLight.position.set(0, 2.45, 6.0);
      const cornerLampLight = new THREE.PointLight(0xffbe6b, 1.6, 8.0, 2.0);
      cornerLampLight.position.set(3.5, 1.75, 9.5);
      root.add(deskWarmLight, cornerLampLight);
    }

    // Rooftop island base skirt beneath the bookshop & observatory deck
    const rooftopFoundation = new THREE.Mesh(
      new THREE.BoxGeometry(11.6, 3.2, 12.6),
      ctx.materials.toon(0x525270, { surface: 'stone' })
    );
    rooftopFoundation.position.set(0, -1.8, 5.2);
    rooftopFoundation.receiveShadow = true;
    root.add(rooftopFoundation);

    const terraceFoundation = new THREE.Mesh(
      new THREE.BoxGeometry(8.4, 4.2, 8.8),
      ctx.materials.toon(0x4a4d6b, { surface: 'stone' })
    );
    terraceFoundation.position.set(0, -1.3, -15.6);
    terraceFoundation.receiveShadow = true;
    root.add(terraceFoundation);

    const turntablePillar = new THREE.Mesh(
      new THREE.CylinderGeometry(1.4, 1.8, 4.0, 12),
      ctx.materials.toon(0x4a4d6b, { surface: 'stone' })
    );
    turntablePillar.position.set(0, -2.2, -8.0);
    root.add(turntablePillar);

    // =========================================================================
    // 1. ENCLOSED BOOKSHOP ROOM (10m x 8m interior footprint, 3.0m ceiling)
    //    X: [-5, +5], Z: [+2, +10], Y: [0, 3.0]
    // =========================================================================
    const roomGroup = new THREE.Group();
    const wallMat = ctx.materials.toon(ctx.palette.wallCream, { surface: 'plaster' });
    const trimMat = ctx.materials.toon(ctx.palette.woodAccent, { surface: 'timber' });
    const oakMat = ctx.materials.toon(ctx.palette.oakWarm, { surface: 'timber' });
    const brassMat = ctx.materials.toon(0xe0b566);
    const glassMat = ctx.materials.glass(0xdbeeff, 0.2);

    const addWallBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat = wallMat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      roomGroup.add(m);
      return m;
    };

    // West wall (x = -5, z = 2..10)
    addWallBox(0.24, 3.0, 8.2, -5.0, 1.5, 6.0);
    // East wall (x = +5, z = 2..10)
    addWallBox(0.24, 3.0, 8.2, 5.0, 1.5, 6.0);
    // South wall (z = 10, x = -5..+5)
    addWallBox(10.2, 3.0, 0.24, 0, 1.5, 10.0);

    // North wall (z = 2.0) with Panoramic Bay Window (x = -3.8..+1.4) and Balcony Doorway (x = +2.0..+4.0)
    addWallBox(1.2, 3.0, 0.26, -4.4, 1.5, 2.0); // West pier
    addWallBox(5.2, 0.75, 0.26, -1.2, 0.375, 2.0); // Window wainscot base
    addWallBox(5.2, 0.28, 0.26, -1.2, 2.86, 2.0); // Window lintel
    addWallBox(5.3, 0.08, 0.42, -1.2, 0.77, 2.0, oakMat); // Panoramic bay window sill
    addWallBox(0.6, 3.0, 0.26, 1.7, 1.5, 2.0); // Pier between window and doorway
    addWallBox(1.0, 3.0, 0.26, 4.5, 1.5, 2.0); // East pier beside doorway
    addWallBox(2.0, 0.42, 0.26, 3.0, 2.79, 2.0); // Header above balcony doorway (clear height >= 2.55m)

    // Panoramic window mullions & clear glass panes
    for (const mx of [-3.76, -2.06, -0.34, 1.36]) {
      addWallBox(0.08, 2.0, 0.14, mx, 1.75, 2.0, trimMat);
    }
    const windowGlass = new THREE.Mesh(new THREE.PlaneGeometry(5.1, 1.94), glassMat);
    windowGlass.position.set(-1.2, 1.75, 2.0);
    roomGroup.add(windowGlass);

    // Explicit solid wall & panoramic bay window BlockingVolumes (balcony doorway x=2..4 stays open)
    ctx.collision?.addBlocker({ id: 'd08_wall_west', center: [-5.0, 0, 6.0], size: [0.24, 3.0, 8.2] });
    ctx.collision?.addBlocker({ id: 'd08_wall_east', center: [5.0, 0, 6.0], size: [0.24, 3.0, 8.2] });
    ctx.collision?.addBlocker({ id: 'd08_wall_south', center: [0, 0, 10.0], size: [10.2, 3.0, 0.24] });
    ctx.collision?.addBlocker({ id: 'd08_wall_north_west_pier', center: [-4.4, 0, 2.0], size: [1.2, 3.0, 0.26] });
    ctx.collision?.addBlocker({ id: 'd08_bay_window_glass', center: [-1.2, 0, 2.0], size: [5.2, 3.0, 0.3] });
    ctx.collision?.addBlocker({ id: 'd08_wall_north_mid_pier', center: [1.7, 0, 2.0], size: [0.6, 3.0, 0.26] });
    ctx.collision?.addBlocker({ id: 'd08_wall_north_east_pier', center: [4.5, 0, 2.0], size: [1.0, 3.0, 0.26] });

    // Ceiling timber beams + roof perimeter (open skylight panel over center so orbit view looks crisp too)
    for (const bz of [2.5, 4.5, 6.5, 8.5]) {
      addWallBox(9.9, 0.16, 0.18, 0, 2.94, bz, trimMat);
    }
    addWallBox(10.4, 0.18, 2.2, 0, 3.08, 3.0, oakMat);
    addWallBox(10.4, 0.18, 2.4, 0, 3.08, 9.0, oakMat);
    addWallBox(2.6, 0.18, 4.2, -3.9, 3.08, 6.0, oakMat);
    addWallBox(2.6, 0.18, 4.2, 3.9, 3.08, 6.0, oakMat);
    const skylight = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 3.8), glassMat);
    skylight.rotation.x = Math.PI / 2;
    skylight.position.set(0, 3.12, 6.0);
    roomGroup.add(skylight);

    // Cozy woven rug beneath the central miniature desk
    const rug = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 0.03, 2.8),
      ctx.materials.toon(ctx.palette.coralSoft)
    );
    rug.position.set(0, 0.015, 6.0);
    rug.receiveShadow = true;
    roomGroup.add(rug);

    // Hanging warm pendant lamps over the miniature desk
    for (const lx of [-0.9, 0.9]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.52, 6), trimMat);
      cord.position.set(lx, 2.68, 6.0);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.22, 10), brassMat);
      shade.position.set(lx, 2.38, 6.0);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), ctx.materials.glow(ctx.palette.lampWarm, 1.5));
      bulb.position.set(lx, 2.3, 6.0);
      roomGroup.add(cord, shade, bulb);
    }

    // Bookshelves (west & east walls, matching blueprint positions [-4.5, 0, 5.5] and [4.5, 0, 5.5])
    const bookColors = [
      ctx.palette.coralSoft,
      ctx.palette.hydrangeaBlue,
      ctx.palette.butterYellow,
      ctx.palette.leafGreen,
      ctx.palette.wallCream,
      0xc27a6e
    ];

    const buildBookshelf = (x: number, z: number, facingRight: boolean): THREE.Group => {
      const shelfGroup = new THREE.Group();
      shelfGroup.position.set(x, 0, z);
      const dir = facingRight ? 1 : -1;

      // Open-fronted cabinet: thin back panel + top/bottom + side uprights
      const backPanel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.5, 2.4), trimMat);
      backPanel.position.set(-dir * 0.24, 1.25, 0);
      backPanel.castShadow = true;
      backPanel.receiveShadow = true;
      shelfGroup.add(backPanel);

      const topCap = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.08, 2.4), trimMat);
      topCap.position.set(0, 2.46, 0);
      const bottomCap = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.1, 2.4), trimMat);
      bottomCap.position.set(0, 0.05, 0);
      shelfGroup.add(topCap, bottomCap);

      for (const sz of [-1.16, 1.16]) {
        const side = new THREE.Mesh(new THREE.BoxGeometry(0.56, 2.5, 0.08), trimMat);
        side.position.set(0, 1.25, sz);
        shelfGroup.add(side);
      }

      for (let row = 0; row < 4; row++) {
        const shelfY = 0.35 + row * 0.54;
        const plank = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.05, 2.24), oakMat);
        plank.position.set(dir * 0.02, shelfY, 0);
        shelfGroup.add(plank);

        for (let b = 0; b < 8; b++) {
          const bh = 0.28 + ((row * 3 + b) % 3) * 0.06;
          const book = new THREE.Mesh(
            new THREE.BoxGeometry(0.28, bh, 0.18),
            ctx.materials.toon(bookColors[(row * 5 + b) % bookColors.length])
          );
          book.position.set(dir * 0.06, shelfY + 0.03 + bh * 0.5, -0.94 + b * 0.26);
          shelfGroup.add(book);
        }
      }
      return shelfGroup;
    };

    roomGroup.add(buildBookshelf(-4.5, 5.5, true));
    roomGroup.add(buildBookshelf(4.5, 5.5, false));

    // Warm brass floor reading lamp at [3.5, 0, 9.5]
    const lampGroup = new THREE.Group();
    lampGroup.position.set(3.5, 0, 9.5);
    const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.08, 12), brassMat);
    lampBase.position.y = 0.04;
    const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 1.55, 8), brassMat);
    lampPole.position.y = 0.82;
    const lampShade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.28, 0.34, 12),
      ctx.materials.toon(ctx.palette.wallCream, { emissive: ctx.palette.lampWarm, emissiveIntensity: 0.45 })
    );
    lampShade.position.y = 1.62;
    const lampCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 8, 8),
      ctx.materials.glow(ctx.palette.lampWarm, 1.6)
    );
    lampCore.position.y = 1.58;
    lampGroup.add(lampBase, lampPole, lampShade, lampCore);
    roomGroup.add(lampGroup);

    root.add(roomGroup);

    // =========================================================================
    // 2. MACRO ROOFTOP OBSERVATORY STRUCTURES (North -Z, visible through window)
    // =========================================================================
    const stoneMat = ctx.materials.toon(ctx.palette.linenWhite);
    const slateMat = ctx.materials.toon(0x52658c);
    const starGlowMat = ctx.materials.glow(ctx.palette.lampWarm, 1.35);

    // --- Macro 1: Rooftop Starbridge at [0, 0, -3] ---
    const macroStarbridge = new THREE.Group();
    macroStarbridge.position.set(0, 0, -3);
    const bridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.28, 6.0), stoneMat);
    bridgeDeck.position.y = -0.06;
    bridgeDeck.castShadow = true;
    bridgeDeck.receiveShadow = true;
    macroStarbridge.add(bridgeDeck);

    for (const sx of [-0.92, 0.92]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.72, 5.8), brassMat);
      rail.position.set(sx, 0.44, 0);
      macroStarbridge.add(rail);
    }
    const bridgeStarStrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.04, 5.6),
      ctx.materials.toon(ctx.palette.hydrangeaBlue, { emissive: ctx.palette.hydrangeaBlue, emissiveIntensity: 0.35 })
    );
    bridgeStarStrip.position.y = 0.09;
    macroStarbridge.add(bridgeStarStrip);
    root.add(macroStarbridge);

    // --- Macro 2: Central Astrolabe Turntable at [0, 0, -8] ---
    const macroAstrolabe = new THREE.Group();
    macroAstrolabe.position.set(0, 0, -8);
    const turntableDisc = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.15, 0.32, 20), stoneMat);
    turntableDisc.position.y = -0.08;
    turntableDisc.receiveShadow = true;
    macroAstrolabe.add(turntableDisc);

    const turntablePath = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 4.0), oakMat);
    turntablePath.position.y = 0.09;
    macroAstrolabe.add(turntablePath);

    // Iconic tall brass astrolabe rings spanning over the walkway (high silhouette readability from window)
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.95, 0.11, 8, 24), brassMat);
    outerRing.position.y = 1.95;
    outerRing.rotation.y = Math.PI / 2;
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.08, 8, 20), brassMat);
    innerRing.position.y = 1.95;
    innerRing.rotation.z = 0.35;
    const astrolabeArrow = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.72, 6), starGlowMat);
    astrolabeArrow.position.set(0, 0.25, -1.75);
    astrolabeArrow.rotation.x = -Math.PI / 2;
    macroAstrolabe.add(outerRing, innerRing, astrolabeArrow);
    root.add(macroAstrolabe);

    // --- Macro 3: Observatory Dome & Telescope at [0, 1.0, -16] ---
    const domeBaseGroup = new THREE.Group();
    domeBaseGroup.position.set(0, 1.0, -16);
    const rotunda = new THREE.Mesh(new THREE.CylinderGeometry(2.65, 2.8, 2.1, 18), wallMat);
    rotunda.position.y = 1.05;
    rotunda.castShadow = true;
    rotunda.receiveShadow = true;
    const rotundaRim = new THREE.Mesh(new THREE.TorusGeometry(2.68, 0.12, 8, 24), brassMat);
    rotundaRim.rotation.x = Math.PI / 2;
    rotundaRim.position.y = 2.12;
    domeBaseGroup.add(rotunda, rotundaRim);

    const macroDome = new THREE.Group();
    macroDome.position.set(0, 2.1, 0);
    // Rotating dome shell with open front slit facing +Z (toward bookshop window when aligned at 0 deg)
    const domeCap = new THREE.Mesh(
      new THREE.SphereGeometry(2.62, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      slateMat
    );
    domeCap.castShadow = true;
    macroDome.add(domeCap);

    // Glowing slit arch & projecting brass telescope tube so rotation is unmistakable through window
    const slitGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 1.85, 0.55),
      ctx.materials.glow(ctx.palette.lampWarm, 0.95)
    );
    slitGlow.position.set(0, 1.15, 2.18);
    macroDome.add(slitGlow);

    const telescopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 2.8, 12), brassMat);
    telescopeTube.position.set(0, 1.55, 2.35);
    telescopeTube.rotation.x = Math.PI * 0.34;
    const telescopeLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.12, 12),
      ctx.materials.glow(0xbde2ff, 1.4)
    );
    telescopeLens.position.set(0, 1.4, 0);
    telescopeTube.add(telescopeLens);

    const eyepieceAnchor = new THREE.Object3D();
    eyepieceAnchor.position.set(0, 0.9, 0);
    telescopeTube.add(eyepieceAnchor);
    macroDome.add(telescopeTube);

    domeBaseGroup.add(macroDome);
    root.add(domeBaseGroup);

    // =========================================================================
    // 3. CENTRAL TABLETOP DIORAMA DESK (custom_miniature_observatory_desk at [0, 0, 6])
    // =========================================================================
    const deskGroup = new THREE.Group();
    deskGroup.position.set(0, 0, 6.0);

    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 1.4), oakMat);
    tableTop.position.y = 0.89;
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;
    deskGroup.add(tableTop);

    const starChartInlay = new THREE.Mesh(
      new THREE.BoxGeometry(2.16, 0.03, 1.16),
      ctx.materials.toon(0x2d3861)
    );
    starChartInlay.position.y = 0.955;
    deskGroup.add(starChartInlay);

    for (const [lx, lz] of [
      [-1.05, -0.55],
      [1.05, -0.55],
      [-1.05, 0.55],
      [1.05, 0.55]
    ]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.84, 0.11), trimMat);
      leg.position.set(lx, 0.42, lz);
      leg.castShadow = true;
      deskGroup.add(leg);
    }

    // Helper to create each tabletop dial + miniature replica
    const createDialAssembly = (
      xOffset: number,
      kind: 'starbridge' | 'astrolabe' | 'dome'
    ): { container: THREE.Group; hub: THREE.Group; ring: THREE.Mesh } => {
      const container = new THREE.Group();
      container.position.set(xOffset, 0.97, 0);

      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.31, 0.06, 16), brassMat);
      pedestal.position.y = 0.03;
      container.add(pedestal);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.3, 0.025, 8, 20),
        ctx.materials.glow(ctx.palette.hydrangeaBlue, 0.85)
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.06;
      container.add(ring);

      const hub = new THREE.Group();
      hub.position.y = 0.07;

      if (kind === 'starbridge') {
        const miniBridge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.44), stoneMat);
        miniBridge.position.y = 0.04;
        const miniRailL = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.07, 0.42), brassMat);
        miniRailL.position.set(-0.07, 0.07, 0);
        const miniRailR = miniRailL.clone();
        miniRailR.position.x = 0.07;
        hub.add(miniBridge, miniRailL, miniRailR);
      } else if (kind === 'astrolabe') {
        const miniDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.21, 0.04, 14), stoneMat);
        miniDisc.position.y = 0.02;
        const miniRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.018, 6, 16), brassMat);
        miniRing1.position.y = 0.17;
        miniRing1.rotation.y = Math.PI / 2;
        const miniRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.014, 6, 14), brassMat);
        miniRing2.position.y = 0.17;
        miniRing2.rotation.z = 0.35;
        hub.add(miniDisc, miniRing1, miniRing2);
      } else {
        const miniRotunda = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.18, 0.12, 14), wallMat);
        miniRotunda.position.y = 0.06;
        const miniCap = new THREE.Mesh(
          new THREE.SphereGeometry(0.17, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
          slateMat
        );
        miniCap.position.y = 0.12;
        const miniScope = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.22, 8), brassMat);
        miniScope.position.set(0, 0.21, 0.14);
        miniScope.rotation.x = Math.PI * 0.34;
        hub.add(miniRotunda, miniCap, miniScope);
      }

      container.add(hub);
      deskGroup.add(container);
      return { container, hub, ring };
    };

    const dial1Asm = createDialAssembly(-0.68, 'starbridge');
    const dial2Asm = createDialAssembly(0.0, 'astrolabe');
    const dial3Asm = createDialAssembly(0.68, 'dome');
    root.add(deskGroup);

    // =========================================================================
    // 4. STARLIGHT WALKWAY RIBBON & NIGHT SKY CONSTELLATIONS
    // =========================================================================
    const starlightWalkway = new THREE.Group();
    const starRibbonMat = ctx.materials.glow(ctx.palette.lampWarm, 1.3);
    const walkwaySegments: Array<[number, number, number, number, number, number]> = [
      [1.5, 0.04, 1.0, 3.0, 0.03, 0.28], // Balcony doorway -> bridge entry
      [0, 0.11, -3.0, 0.36, 0.03, 5.8], // Across starbridge
      [0, 0.14, -8.0, 0.36, 0.03, 3.8], // Across astrolabe turntable
      [0, 1.04, -13.2, 0.42, 0.03, 2.2] // Terrace -> observatory dome
    ];
    for (const [x, y, z, w, h, d] of walkwaySegments) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), starRibbonMat);
      seg.position.set(x, y, z);
      starlightWalkway.add(seg);
    }
    starlightWalkway.visible = false;
    root.add(starlightWalkway);

    // Ambient twinkling stars + climax constellation arc
    const ambientStars: THREE.Mesh[] = [];
    const starMat = ctx.materials.glow(0xfff4d6, 1.2);
    for (let i = 0; i < 32; i++) {
      const angle = (i / 32) * Math.PI * 2;
      const dist = 24 + (i % 4) * 6;
      const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.14 + (i % 3) * 0.04, 0), starMat);
      s.position.set(Math.cos(angle) * dist, 9.5 + (i % 5) * 2.4, -10 + Math.sin(angle) * dist);
      root.add(s);
      ambientStars.push(s);
    }

    const constellationGroup = new THREE.Group();
    const constellationStarMeshes: THREE.Mesh[] = [];
    const constellationBeamMeshes: THREE.Mesh[] = [];
    const shimmerParticles: Array<{ mesh: THREE.Mesh; basePos: THREE.Vector3; phase: number }> = [];
    const constellationNodes: Array<[number, number, number]> = [
      [-6.5, 9.5, -18],
      [-3.2, 11.4, -19],
      [0.0, 10.6, -20],
      [3.4, 12.1, -19],
      [6.8, 10.0, -18]
    ];
    for (let i = 0; i < constellationNodes.length; i++) {
      const [x, y, z] = constellationNodes[i];
      const starNode = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), ctx.materials.glow(0xffe099, 1.8));
      starNode.position.set(x, y, z);
      constellationGroup.add(starNode);
      constellationStarMeshes.push(starNode);
      if (i > 0) {
        const prev = constellationNodes[i - 1];
        const pA = new THREE.Vector3(prev[0], prev[1], prev[2]);
        const pB = new THREE.Vector3(x, y, z);
        const len = pA.distanceTo(pB);
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.03, 0.03, len, 6),
          ctx.materials.glow(0xffd988, 1.1)
        );
        beam.position.copy(pA).add(pB).multiplyScalar(0.5);
        beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), pB.clone().sub(pA).normalize());
        constellationGroup.add(beam);
        constellationBeamMeshes.push(beam);
      }
    }
    constellationGroup.visible = false;
    root.add(constellationGroup);

    // Warm starlight shimmer motes triggered by photo mode or telescope climax
    for (let i = 0; i < 18; i++) {
      const mote = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.11, 0),
        ctx.materials.glow(ctx.palette.lampWarm, 1.6)
      );
      const basePos = new THREE.Vector3(
        -3.2 + (i % 6) * 1.25,
        1.4 + Math.floor(i / 6) * 1.2,
        i < 9 ? 1.6 : -14.5
      );
      mote.position.copy(basePos);
      mote.visible = false;
      root.add(mote);
      shimmerParticles.push({ mesh: mote, basePos, phase: i * 0.55 });
    }

    // =========================================================================
    // 5. SCALE-LINKED DIAL STATE MACHINE & COMPANION STAGING
    // =========================================================================
    const dials: ScaleLinkedDial[] = [
      {
        id: 'dial_starbridge',
        label: '星桥刻度盘',
        stepIndex: 3, // Starts at 270 deg (1 turn to align)
        currentRad: THREE.MathUtils.degToRad(270),
        targetRad: THREE.MathUtils.degToRad(270),
        miniHub: dial1Asm.hub,
        macroGroup: macroStarbridge,
        indicatorRing: dial1Asm.ring,
        chimeStep: 0,
        aligned: false
      },
      {
        id: 'dial_astrolabe',
        label: '星盘转台刻度盘',
        stepIndex: 2, // Starts at 180 deg (2 turns to align)
        currentRad: THREE.MathUtils.degToRad(180),
        targetRad: THREE.MathUtils.degToRad(180),
        miniHub: dial2Asm.hub,
        macroGroup: macroAstrolabe,
        indicatorRing: dial2Asm.ring,
        chimeStep: 2,
        aligned: false
      },
      {
        id: 'dial_dome',
        label: '天文台穹顶刻度盘',
        stepIndex: 3, // Starts at 270 deg (1 turn to align)
        currentRad: THREE.MathUtils.degToRad(270),
        targetRad: THREE.MathUtils.degToRad(270),
        miniHub: dial3Asm.hub,
        macroGroup: macroDome,
        indicatorRing: dial3Asm.ring,
        chimeStep: 4,
        aligned: false
      }
    ];

    // Apply initial misaligned rotations
    for (const d of dials) {
      d.miniHub.rotation.y = d.currentRad;
      d.macroGroup.rotation.y = d.currentRad;
    }

    // Dynamic walkable decks and alignment-gated barriers for rotating starbridge & astrolabe turntable
    ctx.collision?.addWalkable({
      id: 'd08_starbridge_deck',
      kind: 'platform',
      center: [0, -0.2, -3],
      size: [2.0, 0.28, 6.0],
      object: macroStarbridge,
      localOffset: [0, -0.2, 0],
      enabled: false
    });
    ctx.collision?.addWalkable({
      id: 'd08_astrolabe_deck',
      kind: 'platform',
      center: [0, -0.24, -8],
      size: [4.0, 0.32, 4.0],
      object: macroAstrolabe,
      localOffset: [0, -0.24, 0],
      enabled: false
    });
    ctx.collision?.addBlocker({
      id: 'd08_starbridge_gate',
      center: [0, 0, -0.15],
      size: [2.0, 1.8, 0.3],
      enabled: true
    });
    ctx.collision?.addBlocker({
      id: 'd08_astrolabe_gate',
      center: [0, 0, -6.0],
      size: [2.0, 1.8, 0.3],
      enabled: true
    });

    const syncBridgeColliders = () => {
      ctx.collision?.setWalkableEnabled('d08_starbridge_deck', dials[0].aligned);
      ctx.collision?.setBlockerEnabled('d08_starbridge_gate', !dials[0].aligned);
      ctx.collision?.setWalkableEnabled('d08_astrolabe_deck', dials[1].aligned);
      ctx.collision?.setBlockerEnabled('d08_astrolabe_gate', !dials[1].aligned);
    };

    let walkwayAligned = false;
    let stargazingCompleted = false;
    let photoShimmerTriggered = false;
    let shimmerTimer = 0;

    // Rooftop telescope optical eyepiece state
    const EYEPIECE_FOV = 26;
    const defaultCameraFov = Number.isFinite(ctx.camera.fov) && ctx.camera.fov > 0 ? ctx.camera.fov : 62;
    let savedCameraFov = defaultCameraFov;
    let eyepieceActive = false;
    let domeAimActive = false;
    let domeAzimuth = Math.PI - 0.28;
    let tubeElevation = 0.34;
    const lockedConstellationNodes = new Set<number>();
    const optOrigin = new THREE.Vector3();
    const optDir = new THREE.Vector3();
    const optTarget = new THREE.Vector3();
    const optNodeVec = new THREE.Vector3();
    const optQuat = new THREE.Quaternion();

    // Stage AI companion inside the cozy bookshop beside the miniature desk & window
    const companion = ctx.createCompanion([1.55, 0, 5.2]);
    companion.setState('curious');

    const syncHud = () => {
      const alignedCount = dials.filter((d) => d.aligned).length;
      ctx.hud.setObjectives([
        ...dials.map((d) => ({
          id: `obj_${d.id}`,
          label: `对齐「${d.label}」${d.aligned ? '（已对齐）' : `（当前 ${d.stepIndex * 90}°）`}`,
          done: d.aligned
        })),
        {
          id: 'obj_telescope',
          label: walkwayAligned
            ? '穿过阳台门洞走上屋顶，使用天文台望远镜观星'
            : '对齐全部 3 组微缩刻度盘，连通屋顶星光步道',
          done: stargazingCompleted
        }
      ]);
      if (eyepieceActive) {
        ctx.hud.setStatusBadge(
          stargazingCompleted
            ? '望远镜目镜已锁定夏季星图 · [Space]/[E] 退出目镜'
            : `望远镜目镜瞄准中 · WASD/拖拽转动穹顶与镜筒（锁定 ${lockedConstellationNodes.size}/${constellationNodes.length}）`
        );
      } else if (stargazingCompleted) {
        ctx.hud.setStatusBadge('屋顶星穹已点亮 · 观星达成');
      } else if (walkwayAligned) {
        ctx.hud.setStatusBadge('星光步道已连通 · 可前往屋顶天文台');
      } else {
        ctx.hud.setStatusBadge(`尺度联动进度 · ${alignedCount}/3 对齐`);
      }

      const actions: CustomActionButton[] = [
        {
          id: 'rotate_next_dial',
          label: '转动下一组刻度盘 (R)',
          hotkey: 'KeyR',
          onClick: () => {
            const next = dials.find((d) => !d.aligned) ?? dials[0];
            rotateDial(next);
          }
        }
      ];
      if (walkwayAligned) {
        actions.push({
          id: 'toggle_telescope_eyepiece',
          label: eyepieceActive ? '退出望远镜目镜 (T)' : '进入望远镜目镜 (T)',
          hotkey: 'KeyT',
          active: eyepieceActive,
          onClick: () => useTelescope(false)
        });
      }
      ctx.hud.setCustomActions(actions);
    };

    const updateDialVisualState = (dial: ScaleLinkedDial) => {
      const ringMat = dial.indicatorRing.material as THREE.MeshStandardMaterial;
      if (dial.aligned) {
        ringMat.color.setHex(ctx.palette.lampWarm);
        ringMat.emissive.setHex(ctx.palette.lampWarm);
        ringMat.emissiveIntensity = 1.65;
      } else {
        ringMat.color.setHex(ctx.palette.hydrangeaBlue);
        ringMat.emissive.setHex(ctx.palette.hydrangeaBlue);
        ringMat.emissiveIntensity = 0.85;
      }
    };

    const unlockRooftopWalkway = () => {
      if (walkwayAligned) return;
      walkwayAligned = true;
      starlightWalkway.visible = true;
      const stripMat = bridgeStarStrip.material as THREE.MeshToonMaterial;
      stripMat.color.setHex(ctx.palette.lampWarm);
      stripMat.emissive.setHex(ctx.palette.lampWarm);
      stripMat.emissiveIntensity = 1.25;

      ctx.setInteractableEnabled('rooftop_telescope', true);
      ctx.audio.playAwakenChord();
      ctx.hud.showToast('三组屋顶建筑全部对齐！星光步道已连通至天文台', 4600);
      companion.setState('lead');
      companion.setTarget(new THREE.Vector3(0, 1.0, -13.2));
      companion.say('哇！窗外的星桥和天文台全都拼上了！快跟我从右边阳台门出去看看！', 5.5);
    };

    const rotateDial = (dial: ScaleLinkedDial) => {
      dial.stepIndex = (dial.stepIndex + 1) % 4;
      dial.targetRad += Math.PI / 2;
      dial.aligned = dial.stepIndex === 0;

      syncBridgeColliders();
      updateDialVisualState(dial);
      ctx.audio.playChime(dial.aligned ? dial.chimeStep + 1 : dial.chimeStep);

      if (dial.aligned) {
        ctx.hud.showToast(`「${dial.label}」已对齐！窗外建筑锁定正北星轨`);
        if (!walkwayAligned) {
          const count = dials.filter((d) => d.aligned).length;
          if (count === 1) {
            companion.say('快看窗外！桌上的模型一转，屋顶那座大建筑真的跟着转过来了！', 4.8);
          } else if (count === 2) {
            companion.say('太神奇了，只差最后一组刻度盘就能接通天文台啦！', 4.5);
          }
        }
      } else {
        ctx.hud.showToast(`转动「${dial.label}」→ ${dial.stepIndex * 90}°`);
      }

      if (dials.every((d) => d.aligned)) {
        unlockRooftopWalkway();
      }
      syncHud();
    };

    const completeStargazing = () => {
      for (const beam of constellationBeamMeshes) {
        beam.visible = true;
      }
      constellationGroup.visible = true;
      if (stargazingCompleted) {
        ctx.audio.playChime(4);
        shimmerTimer = Math.max(shimmerTimer, 4.5);
        ctx.hud.showToast('再次透过黄铜望远镜仰望夏季星穹');
        return;
      }
      stargazingCompleted = true;
      shimmerTimer = 8.0;
      ctx.audio.playAwakenChord();
      companion.setState('celebrate');
      companion.setTarget(null);
      companion.say('满天星座全都亮起来了！从旧书店的书桌一直走到星空底下，真像一场夏夜奇迹！', 6.0);
      ctx.hud.showToast('屋顶天文台观星完成！夏季星图已在夜空展开', 5200);
      syncHud();
    };

    const syncTelescopeOptics = () => {
      macroDome.rotation.y = domeAzimuth;
      telescopeTube.rotation.x = tubeElevation;
      domeBaseGroup.updateMatrixWorld(true);
      telescopeLens.getWorldPosition(optOrigin);
      telescopeTube.getWorldQuaternion(optQuat);
      optDir.set(0, 1, 0).applyQuaternion(optQuat).normalize();
    };

    const applyTelescopeAim = (deltaAzimuth: number, deltaElevation: number) => {
      domeAzimuth += deltaAzimuth;
      tubeElevation = THREE.MathUtils.clamp(tubeElevation + deltaElevation, 0.12, 1.25);
      syncTelescopeOptics();
    };

    const evaluateConstellationLockOn = (): boolean => {
      let lockedAny = false;
      for (let i = 0; i < constellationNodes.length; i++) {
        const [nx, ny, nz] = constellationNodes[i];
        optNodeVec.set(nx, ny, nz).sub(optOrigin).normalize();
        const align = optDir.dot(optNodeVec);
        const mat = constellationStarMeshes[i].material as THREE.MeshStandardMaterial;
        if (align >= 0.965) {
          lockedAny = true;
          if (!lockedConstellationNodes.has(i)) {
            lockedConstellationNodes.add(i);
            ctx.audio.playChime(Math.min(5, i + 1));
          }
          mat.emissiveIntensity = 2.6;
          constellationStarMeshes[i].scale.setScalar(1.35);
        } else if (!lockedConstellationNodes.has(i)) {
          mat.emissiveIntensity = 1.4;
          constellationStarMeshes[i].scale.setScalar(1.0);
        }
      }
      if (lockedAny && !stargazingCompleted) {
        completeStargazing();
      }
      return lockedAny;
    };

    const exitEyepieceMode = (shouldDetach = true) => {
      if (!eyepieceActive) return;
      eyepieceActive = false;
      ctx.camera.fov = savedCameraFov;
      ctx.camera.updateProjectionMatrix?.();
      if (shouldDetach) {
        ctx.detachFromVehicle?.();
      }
      if (!stargazingCompleted) {
        constellationGroup.visible = false;
      }
      ctx.setInteractableLabel('rooftop_telescope', '使用屋顶天文台黄铜望远镜观星');
      ctx.hud.setHint('WASD 室内外漫步 · [E] 转动微缩刻度盘联动窗外建筑 · [P] 拍照模式 · [V] 切换上帝视角');
      syncHud();
    };

    const enterEyepieceMode = () => {
      if (!walkwayAligned || eyepieceActive) return;
      eyepieceActive = true;
      domeAimActive = true;
      savedCameraFov = Number.isFinite(ctx.camera.fov) && ctx.camera.fov > 0 ? ctx.camera.fov : defaultCameraFov;
      ctx.camera.fov = EYEPIECE_FOV;
      ctx.camera.updateProjectionMatrix?.();

      // Reveal constellation star targets through the eyepiece (beams illuminate on lock-on)
      constellationGroup.visible = true;
      for (const beam of constellationBeamMeshes) {
        beam.visible = stargazingCompleted;
      }
      syncTelescopeOptics();

      ctx.attachToVehicle?.({
        id: 'd08_telescope_eyepiece',
        object: eyepieceAnchor,
        localOffset: [0, 0, 0],
        eyeHeight: 0,
        allowLook: false,
        onDismount: () => exitEyepieceMode(false)
      });

      ctx.setInteractableLabel('rooftop_telescope', '退出黄铜望远镜目镜');
      ctx.hud.setHint('望远镜目镜模式 · WASD / 方向键 / 鼠标拖拽瞄准穹顶与镜筒 · [Space] / [E] / [Esc] 退出');
      ctx.hud.showToast('已进入黄铜望远镜目镜！缓缓转动穹顶与镜筒，锁定夜空星座节点', 4200);
      syncHud();
    };

    const useTelescope = (instant = false) => {
      if (!walkwayAligned) {
        ctx.hud.showToast('请先在室内微缩书桌对齐全部 3 组刻度盘，连通星光步道！', 3600);
        return;
      }
      if (instant) {
        completeStargazing();
        return;
      }
      if (eyepieceActive) {
        exitEyepieceMode(true);
      } else {
        enterEyepieceMode();
      }
    };

    // Register 3 interactive miniature dials on the desk
    const dialContainers = [dial1Asm.container, dial2Asm.container, dial3Asm.container];
    dials.forEach((dial, idx) => {
      ctx.registerInteractable({
        id: dial.id,
        label: `旋转 ${dial.label}（+90°）`,
        object: dialContainers[idx],
        radius: 3.4,
        onInteract: () => rotateDial(dial)
      });
    });

    // Register rooftop telescope climax interactable (unlocked when all 3 dials align)
    ctx.registerInteractable({
      id: 'rooftop_telescope',
      label: '使用屋顶天文台黄铜望远镜观星',
      object: domeBaseGroup,
      radius: 5.5,
      enabled: false,
      onInteract: () => useTelescope(false)
    });

    // Photo mode listener: capturing the aligned rooftop dome through the panoramic window
    const unsubPhoto = ctx.onPhotoTaken(({ cameraPos, cameraDir }) => {
      const toDome = new THREE.Vector3(0, 3.2, -16).sub(cameraPos).normalize();
      const lookingAtDome = cameraDir.dot(toDome) > 0.35;
      if (walkwayAligned && lookingAtDome) {
        photoShimmerTriggered = true;
        shimmerTimer = Math.max(shimmerTimer, 6.0);
        ctx.audio.playChime(5);
        ctx.hud.showToast('星光定格！透过书店全景窗拍下了对齐的天文台穹顶', 4200);
        companion.say('这张透过旧书店窗户拍到的天文台照片好温暖，星光都在镜框里闪烁呢！', 5.0);
      } else if (lookingAtDome) {
        ctx.hud.showToast('提示：先对齐全部 3 组微缩刻度盘，再拍下窗外天文台触发星光共鸣', 3400);
      }
    });

    ctx.hud.setHint('WASD 室内外漫步 · [E] 转动微缩刻度盘联动窗外建筑 · [P] 拍照模式 · [V] 切换上帝视角');
    ctx.audio.startAmbience('bells');
    syncHud();
    companion.say('你看书桌上的微缩模型，和窗外屋顶的天文台长得一模一样！试试转动刻度盘吧？', 5.5);

    const stepRotationEasing = (dt: number) => {
      const easeFactor = 1 - Math.exp(-7.5 * dt);
      for (const d of dials) {
        const diff = d.targetRad - d.currentRad;
        if (Math.abs(diff) < 0.0008) {
          d.currentRad = d.targetRad;
        } else {
          d.currentRad += diff * easeFactor;
        }
        d.miniHub.rotation.y = d.currentRad;
        if (d.id === 'dial_dome' && domeAimActive) continue;
        d.macroGroup.rotation.y = d.currentRad;
      }
    };

    return {
      update(dt, state) {
        stepRotationEasing(dt);

        // Continuous optical telescope aiming while in rooftop eyepiece view
        if (eyepieceActive) {
          if (ctx.isKeyHeld?.('Escape')) {
            exitEyepieceMode(true);
          } else {
            let azInput = 0;
            let elInput = 0;
            if (ctx.isKeyHeld?.('KeyA') || ctx.isKeyHeld?.('ArrowLeft')) azInput += 1;
            if (ctx.isKeyHeld?.('KeyD') || ctx.isKeyHeld?.('ArrowRight')) azInput -= 1;
            if (ctx.isKeyHeld?.('KeyW') || ctx.isKeyHeld?.('ArrowUp')) elInput -= 1;
            if (ctx.isKeyHeld?.('KeyS') || ctx.isKeyHeld?.('ArrowDown')) elInput += 1;

            const drag = state.pointerDragDelta;
            const dragAz = drag ? -drag[0] * 0.004 : 0;
            const dragEl = drag ? drag[1] * 0.003 : 0;

            applyTelescopeAim(azInput * 0.72 * dt + dragAz, elInput * 0.52 * dt + dragEl);
            ctx.camera.position.copy(optOrigin);
            optTarget.copy(optOrigin).addScaledVector(optDir, 24);
            ctx.camera.lookAt(optTarget);
            evaluateConstellationLockOn();
          }
        }

        // Gentle star twinkle
        for (let i = 0; i < ambientStars.length; i++) {
          const scale = 0.8 + Math.sin(state.elapsed * 2.2 + i * 0.9) * 0.25;
          ambientStars[i].scale.setScalar(scale);
        }

        // Starlight shimmer motes when photo resonance or telescope climax is active
        if (shimmerTimer > 0) {
          shimmerTimer = Math.max(0, shimmerTimer - dt);
        }
        const showShimmer = shimmerTimer > 0 || stargazingCompleted;
        for (const p of shimmerParticles) {
          p.mesh.visible = showShimmer;
          if (!showShimmer) continue;
          p.mesh.position.y = p.basePos.y + Math.sin(state.elapsed * 2.4 + p.phase) * 0.45;
          p.mesh.rotation.y += dt * 1.4;
        }
      },

      getStateSnapshot() {
        return {
          alignedDials: dials.filter((d) => d.aligned).map((d) => d.id),
          walkwayAligned,
          stargazingCompleted,
          eyepieceActive,
          domeAzimuthDeg: Number(THREE.MathUtils.radToDeg(macroDome.rotation.y).toFixed(1)),
          tubeElevationDeg: Number(THREE.MathUtils.radToDeg(telescopeTube.rotation.x).toFixed(1)),
          lockedConstellations: lockedConstellationNodes.size,
          photoShimmerTriggered,
          companionState: companion.getState()
        };
      },

      runHeadlessSelfTest() {
        const steps: string[] = [];

        for (const dial of dials) {
          let guard = 0;
          while (!dial.aligned && guard < 4) {
            rotateDial(dial);
            guard++;
          }
          steps.push(`Aligned ${dial.id} in ${guard} turn(s)`);
        }

        // Simulate 1.5 seconds of smooth eased interpolation and verify macro sync
        for (let i = 0; i < 90; i++) {
          stepRotationEasing(1 / 60);
        }

        const macroSynced = dials.every(
          (d) =>
            Math.abs(d.miniHub.rotation.y - d.macroGroup.rotation.y) < 0.01 &&
            Math.abs(d.macroGroup.rotation.y - d.targetRad) < 0.01
        );
        steps.push(`Verified macro rotation sync: ${macroSynced}`);

        // Verify eyepiece mode narrows FOV, aims smoothly onto constellation node, and restores FOV on exit
        enterEyepieceMode();
        const fovNarrowed = ctx.camera.fov < savedCameraFov;
        applyTelescopeAim(Math.PI - domeAzimuth, 0.21 - tubeElevation);
        const lockedOn = evaluateConstellationLockOn();
        if (!stargazingCompleted) {
          useTelescope(true);
        }
        exitEyepieceMode(true);
        const fovRestored = Math.abs(ctx.camera.fov - savedCameraFov) < 0.01;
        steps.push(
          `Verified eyepiece optics (fovNarrowed=${fovNarrowed}, lockedOn=${lockedOn}, fovRestored=${fovRestored}, climax=${stargazingCompleted})`
        );

        const passed =
          dials.every((d) => d.aligned) &&
          macroSynced &&
          walkwayAligned &&
          fovNarrowed &&
          lockedOn &&
          fovRestored &&
          stargazingCompleted;

        return {
          passed,
          steps,
          details: {
            walkwayAligned,
            macroSynced,
            fovNarrowed,
            lockedOn,
            fovRestored,
            stargazingCompleted,
            dialAnglesDeg: dials.map((d) => d.stepIndex * 90)
          }
        };
      },

      dispose() {
        exitEyepieceMode(true);
        ctx.camera.fov = defaultCameraFov;
        ctx.camera.updateProjectionMatrix?.();
        atmosphereHandle?.dispose();
        atmosphereHandle = null;
        unsubPhoto();
      }
    };
  }
};

export default d08BookshopObservatory;
