import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import type { DioramaContext, DioramaInstance, DioramaModule } from '../../engine/types';
import blueprintData from './blueprint.json';

type TideState = 'high' | 'low';
type FunicularStop = 'lower' | 'upper';

interface LightingPreset {
  sky: number;
  fog: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  sunPos: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  seaColor: number;
  poolColor: number;
}

const AFTERNOON_PRESET: LightingPreset = {
  sky: 0x9cd3f5,
  fog: 0xe6f4fc,
  fogDensity: 0.0052,
  sunColor: 0xfff3d4,
  sunIntensity: 1.55,
  sunPos: [20, 26, 16],
  hemiSky: 0xe8f5fc,
  hemiGround: 0x7a99b8,
  hemiIntensity: 1.05,
  seaColor: 0x5aa6d6,
  poolColor: 0x72c5e8
};

const DUSK_PRESET: LightingPreset = {
  sky: 0xee9a7e,
  fog: 0xf4bea6,
  fogDensity: 0.0072,
  sunColor: 0xffb76b,
  sunIntensity: 1.25,
  sunPos: [-24, 10, -20],
  hemiSky: 0xffcfb3,
  hemiGround: 0x5e5382,
  hemiIntensity: 0.92,
  seaColor: 0x5c6f9c,
  poolColor: 0xd9927c
};

const HIGH_TIDE_WATER_Y = -0.18;
const LOW_TIDE_WATER_Y = -1.35;

function peninsulaHeight(x: number, z: number, tide: TideState): number {
  // Offshore relay islet around (24, 18)
  const relayDist = Math.hypot(x - 24, z - 18);
  if (relayDist <= 3.8) {
    return 0.15;
  }

  // Reef causeway corridor between lower boardwalk (x=10) and relay islet (x=22)
  if (x > 10.2 && x < 22.2 && Math.abs(z - 18) <= 2.4) {
    return tide === 'low' ? -0.12 : -0.85;
  }

  // Main dual-tier peninsula footprint: x in [-15.5, 15.5], z in [-26.5, 24.5]
  const inX = Math.abs(x) <= 15.5;
  if (inX && z >= 10 && z <= 24.5) {
    return 0.0;
  }

  // Continuous 8m hillside slope (covers both west 2m stair/ramp path and east funicular track)
  if (inX && z < 10 && z > -8) {
    const t = THREE.MathUtils.clamp((10 - z) / 18, 0, 1);
    return t * 8.0;
  }

  // Upper cliffside overlook deck (y = 8.0m)
  if (inX && z <= -8 && z >= -26.5) {
    return 8.0;
  }

  // Soft shoreline falloff outside the peninsula
  const dx = Math.max(0, Math.abs(x) - 15.5);
  const dz = z > 24.5 ? z - 24.5 : z < -26.5 ? -26.5 - z : 0;
  const edgeDist = Math.hypot(dx, dz);
  return Math.max(-2.6, -0.35 - edgeDist * 0.45);
}

const d04ResortPeninsula: DioramaModule = {
  meta: {
    id: 'd04_resort_peninsula',
    title: 'D04 无人海滨度假半岛',
    subtitle: '潮汐涨落露出礁石堤道 × 山坡缆车纵览全岛 × 崖顶无边泳池黄昏露天影院',
    theme: '海滨度假半岛 / 潮汐切换 × 缆车纵览 × 黄昏影院',
    mechanics: ['涨退潮切换解锁礁石堤道', '离岸中继供电唤醒缆车', '山坡缆车观景搭乘与步行阶梯双连通', '崖顶无边泳池黄昏露天影院点亮'],
    tags: ['3D', 'peninsula', 'tide', 'funicular', 'cinema', 'dusk', 'companion'],
    inspirations: ['Outer Wilds (潮汐可达性)', 'A Short Hike (高低双层纵览)', 'Firewatch (黄昏氛围剧变)'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 22],
    spawnLookAt: [0, 5.5, -10],
    boundsRadius: 34
  },

  create(ctx: DioramaContext): DioramaInstance {
    let tideState: TideState = 'high';
    const sampleHeight = (x: number, z: number) => peninsulaHeight(x, z, tideState);
    ctx.setTerrainHeightSampler(sampleHeight);

    const root = new THREE.Group();
    ctx.scene.add(root);

    // Register blueprint for Godot 1:1 export and automated contract audit
    ctx.setBlueprint(blueprintData as DioramaBlueprint);
    ctx.registerBlueprintColliders?.(blueprintData as DioramaBlueprint, ['funicular_car_hero']);

    // Lighting
    const atmosphere = ctx.applyAtmosphere?.(
      {
        mood: 'coastal',
        skyZenith: 0x5aaae6,
        skyHorizon: AFTERNOON_PRESET.sky,
        skyGround: 0x7dbad6,
        fogColor: AFTERNOON_PRESET.fog,
        fogDensity: AFTERNOON_PRESET.fogDensity,
        sunColor: AFTERNOON_PRESET.sunColor,
        sunIntensity: AFTERNOON_PRESET.sunIntensity,
        sunPosition: AFTERNOON_PRESET.sunPos,
        hemiSkyColor: AFTERNOON_PRESET.hemiSky,
        hemiGroundColor: AFTERNOON_PRESET.hemiGround,
        hemiIntensity: AFTERNOON_PRESET.hemiIntensity
      },
      {
        shadowFrustumExtent: 32,
        practicalLights: [
          { position: [0, 10.2, -16], color: ctx.palette.lampWarm, intensity: 1.6, distance: 14 },
          { position: [0, 2.6, 17.5], color: ctx.palette.lampWarm, intensity: 1.2, distance: 12 }
        ]
      }
    );

    const skyColor = new THREE.Color(AFTERNOON_PRESET.sky);
    const fogColor = new THREE.Color(AFTERNOON_PRESET.fog);
    if (!ctx.scene.fog) {
      ctx.scene.fog = new THREE.FogExp2(AFTERNOON_PRESET.fog, AFTERNOON_PRESET.fogDensity);
    }

    // 1. Ocean plane & seabed
    const seabed = new THREE.Mesh(
      new THREE.CircleGeometry(72, 36),
      ctx.materials.matte(0x4c6e8a, { surface: 'stone', overlayStrength: 0.45 })
    );
    seabed.rotation.x = -Math.PI / 2;
    seabed.position.y = -2.75;
    root.add(seabed);

    const seaMat = ctx.materials.water(AFTERNOON_PRESET.seaColor, 0.78, { surface: 'water' });
    const seaMesh = new THREE.Mesh(new THREE.CircleGeometry(72, 48), seaMat);
    seaMesh.rotation.x = -Math.PI / 2;
    seaMesh.position.y = HIGH_TIDE_WATER_Y;
    seaMesh.receiveShadow = true;
    root.add(seaMesh);

    // 2. Dual-tier peninsula massing (lower terrace, hillside cliff, upper cliffside plateau)
    const cliffMat = ctx.materials.toon(ctx.palette.wallCream, { surface: 'stone' });
    const sandMat = ctx.materials.toon(ctx.palette.linenWhite, { surface: 'plaster' });
    const woodMat = ctx.materials.toon(ctx.palette.oakWarm, { surface: 'timber' });
    const accentWoodMat = ctx.materials.toon(ctx.palette.woodAccent, { surface: 'timber' });
    const rockMat = ctx.materials.toon(ctx.palette.shadowSoft, { surface: 'stone' });
    const coralMat = ctx.materials.toon(ctx.palette.coralSoft);
    const leafMat = ctx.materials.toon(ctx.palette.leafGreen);
    const hydroMat = ctx.materials.toon(ctx.palette.hydrangeaBlue);

    // Lower coastal pier & boardwalk slab (y = 0.0 top)
    const lowerBase = new THREE.Mesh(new THREE.BoxGeometry(31, 3.0, 15), sandMat);
    lowerBase.position.set(0, -1.5, 17.5);
    lowerBase.receiveShadow = true;
    root.add(lowerBase);

    const boardwalkDeck = new THREE.Mesh(new THREE.BoxGeometry(24, 0.22, 13.5), woodMat);
    boardwalkDeck.position.set(0, -0.09, 17.5);
    boardwalkDeck.receiveShadow = true;
    root.add(boardwalkDeck);

    // Hillside slope geometry connecting lower (z=10, y=0) to upper (z=-8, y=8)
    const slopeGeo = new THREE.PlaneGeometry(31, 18.2, 24, 16);
    slopeGeo.rotateX(-Math.PI / 2);
    const slopePos = slopeGeo.attributes.position;
    for (let i = 0; i < slopePos.count; i++) {
      const localZ = slopePos.getZ(i);
      const worldZ = 1 + localZ;
      const t = THREE.MathUtils.clamp((10 - worldZ) / 18, 0, 1);
      slopePos.setY(i, t * 8.0);
    }
    slopeGeo.computeVertexNormals();
    const slopeMesh = new THREE.Mesh(slopeGeo, ctx.materials.toon(0x88b08a, { surface: 'plaster', overlayStrength: 0.5 }));
    slopeMesh.position.set(0, -0.02, 1);
    slopeMesh.receiveShadow = true;
    root.add(slopeMesh);

    // Exact wedge underfill beneath the hillside slope so sides are solid without clipping stairs or track
    const wedgeShape = new THREE.Shape();
    wedgeShape.moveTo(10, -2.8);
    wedgeShape.lineTo(10, -0.06);
    wedgeShape.lineTo(-8, 7.94);
    wedgeShape.lineTo(-8, -2.8);
    wedgeShape.closePath();
    const wedgeGeo = new THREE.ExtrudeGeometry(wedgeShape, { depth: 30.8, bevelEnabled: false });
    // ExtrudeGeometry extrudes along +Z from 0..30.8 with (shapeX, shapeY). Map shapeX -> worldZ, depth -> worldX:
    wedgeGeo.rotateY(-Math.PI / 2);
    wedgeGeo.translate(15.4, 0, 0);
    const slopeUnderfill = new THREE.Mesh(wedgeGeo, cliffMat);
    slopeUnderfill.receiveShadow = true;
    root.add(slopeUnderfill);

    // Upper cliffside overlook plateau (y = 8.0 top, z = -8..-26.5)
    const upperCliff = new THREE.Mesh(new THREE.BoxGeometry(31, 10.6, 18.8), cliffMat);
    upperCliff.position.set(0, 2.7, -17.4);
    upperCliff.receiveShadow = true;
    root.add(upperCliff);

    const upperTerraceTop = new THREE.Mesh(new THREE.BoxGeometry(30.8, 0.24, 18.6), sandMat);
    upperTerraceTop.position.set(0, 7.9, -17.4);
    upperTerraceTop.receiveShadow = true;
    root.add(upperTerraceTop);

    // 3. Offshore Reef Causeway & Power Relay Islet
    const relayIslet = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 4.4, 3.2, 14), rockMat);
    relayIslet.position.set(24, -1.45, 18);
    relayIslet.receiveShadow = true;
    root.add(relayIslet);

    const relayPad = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.32, 4.0), sandMat);
    relayPad.position.set(24, 0.02, 18);
    relayPad.receiveShadow = true;
    root.add(relayPad);

    const causewaySlabs: THREE.Mesh[] = [];
    for (const cx of [12, 16, 20]) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.42, 2.4), rockMat);
      slab.position.set(cx, -0.95, 18);
      slab.receiveShadow = true;
      root.add(slab);
      causewaySlabs.push(slab);
    }

    const relayPedestal = ctx.assets.createStoneLantern({ lit: false });
    relayPedestal.group.position.set(24, 0.16, 18);
    root.add(relayPedestal.group);
    const relayGlowMat = relayPedestal.glow.material as THREE.MeshStandardMaterial;

    // 4. Coastal Tide Gate Wheel (custom_tide_gate_wheel)
    const tideWheelGroup = new THREE.Group();
    tideWheelGroup.position.set(8, 0, 20);
    tideWheelGroup.rotation.y = THREE.MathUtils.degToRad(-20);
    const wheelBase = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.68, 1.15, 12), cliffMat);
    wheelBase.position.y = 0.58;
    wheelBase.castShadow = true;
    const wheelRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.52, 0.08, 8, 18),
      ctx.materials.toon(ctx.palette.butterYellow)
    );
    wheelRing.position.set(0, 1.25, 0.25);
    const wheelSpokeA = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.08, 0.08), accentWoodMat);
    wheelSpokeA.position.copy(wheelRing.position);
    const wheelSpokeB = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 0.08), accentWoodMat);
    wheelSpokeB.position.copy(wheelRing.position);
    const wheelSpinner = new THREE.Group();
    wheelSpinner.position.set(0, 1.25, 0.25);
    wheelRing.position.set(0, 0, 0);
    wheelSpokeA.position.set(0, 0, 0);
    wheelSpokeB.position.set(0, 0, 0);
    wheelSpinner.add(wheelRing, wheelSpokeA, wheelSpokeB);

    const tideIndicatorMat = ctx.materials.glow(ctx.palette.oceanBlue, 0.7);
    const tideIndicator = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.14, 16), tideIndicatorMat);
    tideIndicator.position.y = 0.12;
    tideWheelGroup.add(wheelBase, wheelSpinner, tideIndicator);
    root.add(tideWheelGroup);

    // 5. Lower Vinyl Café Pavilion (vinyl_cafe_pavilion)
    const cafeGroup = new THREE.Group();
    cafeGroup.position.set(-8, 0, 18);
    cafeGroup.rotation.y = THREE.MathUtils.degToRad(25);
    const cafeFloor = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.25, 4.54), woodMat);
    cafeFloor.position.y = 0.125;
    const cafeCounter = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.1, 1.1), cliffMat);
    cafeCounter.position.set(0, 0.65, -0.8);
    const cafeRoof = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.35, 4.8), coralMat);
    cafeRoof.position.y = 3.85;
    cafeRoof.castShadow = true;
    cafeGroup.add(cafeFloor, cafeCounter, cafeRoof);
    for (const px of [-2.7, 2.7]) {
      for (const pz of [-2.0, 2.0]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3.6, 8), accentWoodMat);
        post.position.set(px, 1.9, pz);
        post.castShadow = true;
        cafeGroup.add(post);
      }
    }
    const cafeLanternMat = ctx.materials.glow(ctx.palette.lampWarm, 0.35);
    const cafeLantern = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 10), cafeLanternMat);
    cafeLantern.position.set(0, 3.3, 0.6);
    cafeGroup.add(cafeLantern);
    root.add(cafeGroup);

    // 6. Continuous West Pedestrian Staircase & Ramp Path (y=0 -> y=8m, 2.0m wide)
    const stairGroup = new THREE.Group();
    for (let i = 0; i < 18; i++) {
      const z = 9.5 - i * 1.0;
      const y = (i + 0.5) * (8.0 / 18);
      const step = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.48, 1.05), sandMat);
      step.position.set(-8, y - 0.18, z);
      step.receiveShadow = true;
      step.castShadow = true;
      stairGroup.add(step);
    }
    // Side wooden handrail posts along the staircase
    for (let z = 10; z >= -8; z -= 3) {
      const y = THREE.MathUtils.clamp((10 - z) / 18, 0, 1) * 8.0;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.05, 6), accentWoodMat);
      post.position.set(-9.15, y + 0.52, z);
      stairGroup.add(post);
    }
    root.add(stairGroup);

    // 7. Funicular Track, Lower & Upper Stations, and Animated Funicular Car
    const trackSlopeAngle = Math.atan2(8.0, 18.0);
    const trackLength = Math.hypot(18.0, 8.0);
    const trackGroup = new THREE.Group();
    trackGroup.position.set(4, 4.0, 1);
    trackGroup.rotation.x = trackSlopeAngle;
    const trackBed = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.28, trackLength), rockMat);
    trackBed.receiveShadow = true;
    trackGroup.add(trackBed);
    for (const rx of [-0.75, 0.75]) {
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.16, trackLength),
        ctx.materials.matte(0x525a69)
      );
      rail.position.set(rx, 0.2, 0);
      trackGroup.add(rail);
    }
    root.add(trackGroup);

    const buildFunicularStation = (x: number, y: number, z: number, rotYDeg: number) => {
      const station = new THREE.Group();
      station.position.set(x, y, z);
      station.rotation.y = THREE.MathUtils.degToRad(rotYDeg);
      const platform = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.3, 4.54), sandMat);
      platform.position.y = 0.15;
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.3, 4.54), hydroMat);
      canopy.position.y = 3.92;
      canopy.castShadow = true;
      station.add(platform, canopy);
      for (const px of [-1.8, 1.8]) {
        for (const pz of [-2.0, 2.0]) {
          const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.65, 0.24), cliffMat);
          pillar.position.set(px, 2.0, pz);
          pillar.castShadow = true;
          station.add(pillar);
        }
      }
      const beaconMat = ctx.materials.glow(0x6b7280, 0.25);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 12), beaconMat);
      beacon.position.set(0, 3.45, 0);
      station.add(beacon);
      root.add(station);
      return { group: station, beaconMat };
    };

    const lowerStation = buildFunicularStation(4, 0, 10, 0);
    const upperStation = buildFunicularStation(4, 8.0, -10, 180);

    // Funicular Car
    const funicularCar = new THREE.Group();
    const carBody = new THREE.Mesh(new THREE.BoxGeometry(2.45, 2.35, 3.2), coralMat);
    carBody.position.y = 1.65;
    carBody.castShadow = true;
    const carRoof = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.28, 3.31), cliffMat);
    carRoof.position.y = 2.95;
    const carChassis = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.45, 3.0), ctx.materials.matte(0x4a5260));
    carChassis.position.y = 0.28;
    const carWindow = new THREE.Mesh(
      new THREE.BoxGeometry(2.5, 0.95, 2.3),
      ctx.materials.glass(0xdaf0ff, 0.52)
    );
    carWindow.position.y = 1.95;
    const carLampMat = ctx.materials.glow(ctx.palette.lampWarm, 0.2);
    const carLamp = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 10), carLampMat);
    carLamp.position.set(0, 1.0, -1.65);
    funicularCar.add(carChassis, carBody, carWindow, carRoof, carLamp);
    funicularCar.position.set(4, 0.2, 9.2);
    root.add(funicularCar);

    // 8. Upper Infinity Pool Deck, Water Surface & Pool Lounger Umbrella
    const poolDeckGroup = new THREE.Group();
    poolDeckGroup.position.set(-4, 8.0, -16);
    const poolFrame = new THREE.Mesh(new THREE.BoxGeometry(14.0, 0.45, 10.0), sandMat);
    poolFrame.position.y = 0.22;
    poolFrame.receiveShadow = true;
    const poolBasin = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.35, 5.2), ctx.materials.matte(0x3a6e8c));
    poolBasin.position.y = 0.32;
    const poolWaterMat = ctx.materials.water(AFTERNOON_PRESET.poolColor, 0.84);
    const poolWater = new THREE.Mesh(new THREE.PlaneGeometry(8.0, 5.0), poolWaterMat);
    poolWater.rotation.x = -Math.PI / 2;
    poolWater.position.y = 0.54;
    poolDeckGroup.add(poolFrame, poolBasin, poolWater);
    root.add(poolDeckGroup);

    // Pool lounger + umbrella
    const loungerGroup = new THREE.Group();
    loungerGroup.position.set(8, 8.0, -18);
    loungerGroup.rotation.y = THREE.MathUtils.degToRad(-25);
    const loungerBed = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.42, 2.2), cliffMat);
    loungerBed.position.set(-0.5, 0.24, 0);
    const umbrellaPole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.7, 8), accentWoodMat);
    umbrellaPole.position.set(0.55, 1.35, 0);
    const umbrellaCanopy = new THREE.Mesh(new THREE.ConeGeometry(1.45, 0.65, 10), coralMat);
    umbrellaCanopy.position.set(0.55, 2.65, 0);
    umbrellaCanopy.castShadow = true;
    loungerGroup.add(loungerBed, umbrellaPole, umbrellaCanopy);
    root.add(loungerGroup);

    // 9. Upper Dusk Open-Air Cinema Screen, Projector Booth & Volumetric Beam
    const screenGroup = new THREE.Group();
    screenGroup.position.set(-4, 8.0, -24);
    const screenBase = new THREE.Mesh(new THREE.BoxGeometry(11.8, 0.9, 2.4), rockMat);
    screenBase.position.y = 0.45;
    const leftPost = new THREE.Mesh(new THREE.BoxGeometry(0.55, 7.2, 0.55), accentWoodMat);
    leftPost.position.set(-5.5, 4.1, 0);
    const rightPost = new THREE.Mesh(new THREE.BoxGeometry(0.55, 7.2, 0.55), accentWoodMat);
    rightPost.position.set(5.5, 4.1, 0);
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(11.8, 0.55, 0.65), accentWoodMat);
    topBar.position.set(0, 7.45, 0);
    const screenCanvasMat = ctx.materials.toon(0xf5efe6, {
      emissive: 0x000000,
      emissiveIntensity: 0
    });
    const screenCanvas = new THREE.Mesh(new THREE.BoxGeometry(10.4, 5.6, 0.22), screenCanvasMat);
    screenCanvas.position.set(0, 4.3, 0);
    screenGroup.add(screenBase, leftPost, rightPost, topBar, screenCanvas);
    root.add(screenGroup);

    // Procedural animated CanvasTexture for dusk open-air cinema (safe no-DOM fallback in headless tests)
    const CINEMA_W = 384;
    const CINEMA_H = 208;
    let cinemaCtx: CanvasRenderingContext2D | null = null;
    let cinemaTexture: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const cinemaCanvas = document.createElement('canvas');
      cinemaCanvas.width = CINEMA_W;
      cinemaCanvas.height = CINEMA_H;
      const ctx2d = cinemaCanvas.getContext('2d');
      if (ctx2d) {
        cinemaCtx = ctx2d;
        cinemaTexture = new THREE.CanvasTexture(cinemaCanvas);
        cinemaTexture.colorSpace = THREE.SRGBColorSpace;
        cinemaTexture.minFilter = THREE.LinearFilter;
        cinemaTexture.magFilter = THREE.LinearFilter;
      }
    }

    const renderCinemaFilmFrame = (t: number) => {
      if (!cinemaCtx || !cinemaTexture) return;
      const c = cinemaCtx;
      const w = CINEMA_W;
      const h = CINEMA_H;
      const loopT = t % 24;
      const horizonY = h * 0.57;

      // Subtle 35mm projector brightness flicker
      const flicker = 0.96 + Math.sin(t * 27.3) * 0.025 + Math.sin(t * 11.7) * 0.015;

      // 1. Warm dusk sunset sky gradient
      const skyGrad = c.createLinearGradient(0, 0, 0, horizonY);
      skyGrad.addColorStop(0, '#2a244c');
      skyGrad.addColorStop(0.42, '#7d4467');
      skyGrad.addColorStop(0.78, '#df7959');
      skyGrad.addColorStop(1, '#ffcf86');
      c.fillStyle = skyGrad;
      c.fillRect(0, 0, w, horizonY + 2);

      // 2. Setting sun with soft halo
      const sunX = w * 0.52;
      const sunY = horizonY - 14 + Math.sin(loopT * (Math.PI / 12)) * 8;
      const sunHalo = c.createRadialGradient(sunX, sunY, 4, sunX, sunY, 54);
      sunHalo.addColorStop(0, 'rgba(255, 246, 206, 0.95)');
      sunHalo.addColorStop(0.35, 'rgba(255, 198, 122, 0.55)');
      sunHalo.addColorStop(1, 'rgba(255, 148, 92, 0)');
      c.fillStyle = sunHalo;
      c.beginPath();
      c.arc(sunX, sunY, 54, 0, Math.PI * 2);
      c.fill();

      c.fillStyle = '#fff5cf';
      c.beginPath();
      c.arc(sunX, sunY, 17, 0, Math.PI * 2);
      c.fill();

      // 3. Drifting pastel dusk clouds
      c.fillStyle = 'rgba(255, 214, 178, 0.45)';
      for (let i = 0; i < 4; i++) {
        const cx = ((t * (7 + i * 2.2) + i * 112) % (w + 110)) - 55;
        const cy = 34 + (i % 2) * 20 + Math.sin(t * 0.6 + i) * 3;
        c.beginPath();
        c.ellipse(cx, cy, 34 - i * 3, 9, 0, 0, Math.PI * 2);
        c.ellipse(cx + 18, cy + 2, 22, 7, 0, 0, Math.PI * 2);
        c.fill();
      }

      // 4. Shimmering ocean & golden sunset reflection path
      const seaGrad = c.createLinearGradient(0, horizonY, 0, h);
      seaGrad.addColorStop(0, '#4f4e7d');
      seaGrad.addColorStop(0.45, '#2b345c');
      seaGrad.addColorStop(1, '#191f3b');
      c.fillStyle = seaGrad;
      c.fillRect(0, horizonY, w, h - horizonY);

      for (let i = 0; i < 14; i++) {
        const frac = i / 13;
        const wy = horizonY + 4 + frac * (h - horizonY - 22);
        const waveW = 26 + frac * 54 + Math.sin(t * 3.2 + i * 1.4) * 8;
        const wx = sunX + Math.sin(t * 2.1 + i * 0.9) * (3 + frac * 6) - waveW * 0.5;
        c.fillStyle = `rgba(255, 212, 138, ${(0.52 - frac * 0.24) * flicker})`;
        c.fillRect(wx, wy, waveW, 2.2);
      }

      // 5. Distant coastal headland & lighthouse silhouette
      c.fillStyle = '#201e36';
      c.beginPath();
      c.moveTo(0, horizonY + 2);
      c.lineTo(0, horizonY - 12);
      c.quadraticCurveTo(56, horizonY - 24, 118, horizonY + 2);
      c.closePath();
      c.fill();

      // Lighthouse tower + rotating warm beam pulse
      c.fillRect(46, horizonY - 32, 6, 18);
      const beamAlpha = 0.16 + 0.18 * (0.5 + 0.5 * Math.sin(t * 2.4));
      c.fillStyle = `rgba(255, 236, 178, ${beamAlpha})`;
      c.beginPath();
      c.moveTo(52, horizonY - 30);
      c.lineTo(156, horizonY - 46);
      c.lineTo(156, horizonY - 18);
      c.closePath();
      c.fill();

      // 6. Gliding sailboat silhouette across the twilight bay
      const boatX = ((w - ((t * 14) % (w + 60))) + 30) - 30;
      const boatY = horizonY + 18 + Math.sin(t * 2.5) * 1.8;
      c.fillStyle = '#18182d';
      c.beginPath();
      c.moveTo(boatX - 11, boatY);
      c.lineTo(boatX + 11, boatY);
      c.lineTo(boatX + 7, boatY + 4.5);
      c.lineTo(boatX - 8, boatY + 4.5);
      c.closePath();
      c.fill();
      c.beginPath();
      c.moveTo(boatX, boatY - 17);
      c.lineTo(boatX + 9, boatY - 1);
      c.lineTo(boatX, boatY - 1);
      c.closePath();
      c.fill();

      // 7. Distant coastal seabirds
      c.strokeStyle = 'rgba(34, 24, 46, 0.72)';
      c.lineWidth = 1.4;
      for (let b = 0; b < 3; b++) {
        const bx = ((t * 18 + b * 24 + 80) % (w + 40)) - 20;
        const by = 48 + b * 9 + Math.sin(t * 4 + b) * 3;
        const wing = Math.sin(t * 8 + b * 1.8) * 3;
        c.beginPath();
        c.moveTo(bx - 5, by + wing);
        c.quadraticCurveTo(bx - 2, by - 3, bx, by);
        c.quadraticCurveTo(bx + 2, by - 3, bx + 5, by + wing);
        c.stroke();
      }

      // 8. Subtle 35mm film grain line & widescreen letterbox bars
      const scratchX = ((Math.floor(t * 24) * 73) % w);
      c.fillStyle = 'rgba(255, 242, 214, 0.08)';
      c.fillRect(scratchX, 14, 1, h - 28);

      c.fillStyle = '#120f1c';
      c.fillRect(0, 0, w, 14);
      c.fillRect(0, h - 14, w, 14);

      cinemaTexture.needsUpdate = true;
    };

    const boothGroup = new THREE.Group();
    boothGroup.position.set(-12, 8.0, -10);
    boothGroup.rotation.y = THREE.MathUtils.degToRad(35);
    const boothBody = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.8, 2.5), cliffMat);
    boothBody.position.y = 1.4;
    boothBody.castShadow = true;
    const boothRoof = new THREE.Mesh(new THREE.BoxGeometry(3.55, 0.34, 2.85), hydroMat);
    boothRoof.position.y = 2.95;
    const lensMat = ctx.materials.glow(ctx.palette.lampWarm, 0.2);
    const boothLens = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.45, 12), lensMat);
    boothLens.rotation.x = Math.PI / 2;
    boothLens.position.set(0, 2.0, -1.35);
    boothGroup.add(boothBody, boothRoof, boothLens);
    root.add(boothGroup);

    // Volumetric Cinema Projector Beam (pointing from projector_booth [-12, 10, -10] to cinema_screen [-4, 12.2, -24])
    const beamStart = new THREE.Vector3(-11.2, 10.0, -11.2);
    const beamEnd = new THREE.Vector3(-4.0, 12.2, -23.6);
    const beamVec = beamEnd.clone().sub(beamStart);
    const beamLen = beamVec.length();
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffd599,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const beamGeo = new THREE.ConeGeometry(3.1, beamLen, 18, 1, true);
    beamGeo.translate(0, -beamLen * 0.5, 0);
    beamGeo.rotateX(Math.PI / 2);
    const projectorBeam = new THREE.Mesh(beamGeo, beamMat);
    projectorBeam.position.copy(beamStart);
    projectorBeam.lookAt(beamEnd);
    projectorBeam.visible = false;
    root.add(projectorBeam);

    // 10. Stylized Coastal Palm Trees (palm_tree_stylized)
    const buildPalmTree = (x: number, y: number, z: number, rotDeg: number) => {
      const palm = new THREE.Group();
      palm.position.set(x, y, z);
      palm.rotation.y = THREE.MathUtils.degToRad(rotDeg);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.42, 6.8, 8), accentWoodMat);
      trunk.position.y = 3.4;
      trunk.rotation.z = 0.08;
      trunk.castShadow = true;
      palm.add(trunk);
      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2;
        const frond = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.14, 3.1), leafMat);
        frond.position.set(Math.cos(angle) * 1.35 + 0.35, 6.7, Math.sin(angle) * 1.35);
        frond.rotation.y = -angle + Math.PI / 2;
        frond.rotation.x = 0.35;
        palm.add(frond);
      }
      root.add(palm);
      return palm;
    };

    const palmTrees = [
      buildPalmTree(-12, 0, 22, 18),
      buildPalmTree(10, 0, 12, -42),
      buildPalmTree(-14, 8.0, -18, 65),
      buildPalmTree(12, 8.0, -22, -30)
    ];

    // 11. CollisionWorld 3D Blockers (8m upper cliff perimeter, station walls/pillars, projector booth, cinema screen)
    // West staircase (x in [-10, -6]) and station boarding corridors (x in [2.38, 5.62]) remain unobstructed.
    const registerBlockers = () => {
      if (!ctx.collision) return;
      const blockers = [
        // 8m upper cliff perimeter boundaries (y = 8.0 plateau: x in [-15.5, 15.5], z in [-26.5, -8.0])
        { id: 'cliff_upper_north', center: [0, 7.6, -26.6] as [number, number, number], size: [31.4, 3.0, 0.8] as [number, number, number] },
        { id: 'cliff_upper_west', center: [-15.6, 7.6, -17.25] as [number, number, number], size: [0.8, 3.0, 18.7] as [number, number, number] },
        { id: 'cliff_upper_east', center: [15.6, 7.6, -17.25] as [number, number, number], size: [0.8, 3.0, 18.7] as [number, number, number] },
        { id: 'cliff_upper_south_west', center: [-12.8, 7.6, -7.9] as [number, number, number], size: [5.2, 3.0, 0.7] as [number, number, number] },
        { id: 'cliff_upper_south_center', center: [-2.0, 7.6, -7.9] as [number, number, number], size: [7.6, 3.0, 0.7] as [number, number, number] },
        { id: 'cliff_upper_south_east', center: [10.8, 7.6, -7.9] as [number, number, number], size: [9.2, 3.0, 0.7] as [number, number, number] },

        // Lower & upper funicular station side walls / pillar lines (leaving central boarding corridor x=4 clear)
        { id: 'station_lower_wall_west', center: [2.15, 0, 10] as [number, number, number], size: [0.45, 3.8, 4.3] as [number, number, number] },
        { id: 'station_lower_wall_east', center: [5.85, 0, 10] as [number, number, number], size: [0.45, 3.8, 4.3] as [number, number, number] },
        { id: 'station_upper_wall_west', center: [2.15, 8.0, -10] as [number, number, number], size: [0.45, 3.8, 4.3] as [number, number, number] },
        { id: 'station_upper_wall_east', center: [5.85, 8.0, -10] as [number, number, number], size: [0.45, 3.8, 4.3] as [number, number, number] },

        // Upper terrace projector booth & cinema screen frame
        {
          id: 'cinema_projector_booth',
          center: [-12, 8.0, -10] as [number, number, number],
          size: [3.2, 3.2, 2.5] as [number, number, number],
          rotationY: THREE.MathUtils.degToRad(35)
        },
        { id: 'cinema_screen_frame', center: [-4, 8.0, -24] as [number, number, number], size: [11.8, 7.6, 0.9] as [number, number, number] }
      ];

      for (const vol of blockers) {
        ctx.collision.addBlocker(vol);
      }
    };
    registerBlockers();

    // --- State Machines ---
    let powerRestored = false;
    let funicularStop: FunicularStop = 'lower';
    let funicularProgress = 0; // 0 = lower, 1 = upper
    let funicularTarget = 0;
    let funicularDispatched = false;
    let rideCameraActive = false;
    let duskCinemaLit = false;
    let duskBlend = 0; // 0 = afternoon, 1 = dusk
    let tideWheelAngle = 0;
    let currentWaterY = HIGH_TIDE_WATER_Y;
    let cinemaFilmAccum = 0;

    const companion = ctx.createCompanion([-2.2, 0, 20]);

    const syncObjectives = () => {
      ctx.hud.setObjectives([
        {
          id: 'obj_tide',
          label: '转动海岸潮汐闸轮，切到低潮露出礁石堤道',
          done: tideState === 'low' || powerRestored
        },
        {
          id: 'obj_power',
          label: '踏过低潮礁石堤道，恢复离岸缆车供电中继',
          done: powerRestored
        },
        {
          id: 'obj_funicular',
          label: '启动山坡小缆车（或走西侧阶梯）登上崖顶露台',
          done: funicularDispatched
        },
        {
          id: 'obj_cinema',
          label: '在崖顶放映亭点亮黄昏露天影院',
          done: duskCinemaLit
        }
      ]);
    };

    const syncStatusBadge = () => {
      const tideLabel = tideState === 'low' ? '低潮 · 堤道通行' : '高潮 · 礁石淹没';
      const powerLabel = powerRestored ? '缆车已通电' : '缆车断电';
      const cinemaLabel = duskCinemaLit ? '黄昏影院放映中' : '午后晴空';
      ctx.hud.setStatusBadge(`${tideLabel} | ${powerLabel} | ${cinemaLabel}`);
    };

    const applyTideState = (next: TideState, silent = false) => {
      tideState = next;
      ctx.setTerrainHeightSampler((x, z) => peninsulaHeight(x, z, tideState));
      ctx.setInteractableEnabled('offshore_power_relay', tideState === 'low' && !powerRestored);
      tideIndicatorMat.color.setHex(tideState === 'low' ? ctx.palette.lampWarm : ctx.palette.oceanBlue);
      tideIndicatorMat.emissive.setHex(tideState === 'low' ? ctx.palette.lampWarm : ctx.palette.oceanBlue);
      tideIndicatorMat.emissiveIntensity = tideState === 'low' ? 1.35 : 0.7;

      if (silent) {
        currentWaterY = tideState === 'low' ? LOW_TIDE_WATER_Y : HIGH_TIDE_WATER_Y;
        seaMesh.position.y = currentWaterY;
        for (const slab of causewaySlabs) {
          slab.position.y = tideState === 'low' ? -0.32 : -0.95;
        }
      } else {
        ctx.audio.playInteract();
        if (tideState === 'low') {
          ctx.hud.showToast('海水退去！东侧礁石堤道已露出水面，可前往离岸供电中继');
          companion.setState('lead');
          companion.setTarget(new THREE.Vector3(22, 0.2, 18));
          companion.say('退潮啦！看东边露出来的礁石小路，快去重启缆车中继吧！', 4.8);
        } else {
          ctx.hud.showToast('涨潮了，东侧礁石堤道再次被海水淹没');
          companion.say('海水涨上来了，礁石路暂时被淹没了呢。', 3.5);
        }
      }

      syncStatusBadge();
      syncObjectives();
    };

    const toggleTide = () => {
      applyTideState(tideState === 'high' ? 'low' : 'high');
    };

    const restorePower = (silent = false) => {
      if (powerRestored) return;
      if (tideState !== 'low') {
        if (!silent) {
          ctx.hud.showToast('需要先退潮才能抵达离岸供电中继！');
        }
        return;
      }
      powerRestored = true;
      ctx.setInteractableEnabled('offshore_power_relay', false);

      relayGlowMat.color.setHex(ctx.palette.lampWarm);
      relayGlowMat.emissive.setHex(ctx.palette.lampWarm);
      relayGlowMat.emissiveIntensity = 1.6;

      for (const st of [lowerStation, upperStation]) {
        st.beaconMat.color.setHex(ctx.palette.lampWarm);
        st.beaconMat.emissive.setHex(ctx.palette.lampWarm);
        st.beaconMat.emissiveIntensity = 1.5;
      }
      carLampMat.emissiveIntensity = 1.3;

      if (!silent) {
        ctx.audio.playAwakenChord();
        ctx.hud.showToast('供电已恢复！上下层缆车站指示灯亮起，随时可搭乘观景缆车', 4200);
        companion.setState('lead');
        companion.setTarget(new THREE.Vector3(4, 0, 11.5));
        companion.say('通电了！缆车站全亮起来了，我们去坐缆车上崖顶吧！', 4.8);
      }
      syncStatusBadge();
      syncObjectives();
    };

    const attachFunicularRider = () => {
      if (rideCameraActive) return;
      rideCameraActive = true;
      ctx.attachToVehicle?.({
        id: 'd04_funicular_car',
        object: funicularCar,
        localOffset: [0, 0.55, 0],
        eyeHeight: 1.55,
        allowLook: true,
        onDismount: () => {
          rideCameraActive = false;
        }
      });
    };

    const detachFunicularRider = () => {
      if (!rideCameraActive) return;
      rideCameraActive = false;
      ctx.detachFromVehicle?.();
    };

    const dispatchFunicular = (enableRideCam = true, silent = false) => {
      if (!powerRestored) {
        if (!silent) {
          ctx.hud.showToast('缆车尚未通电！请先退潮并前往东侧离岸中继恢复电力', 3800);
          companion.say('缆车站还没通电呢，先试试东边的潮汐闸轮吧！', 4.0);
        }
        return false;
      }
      funicularDispatched = true;
      const goingUp = funicularStop === 'lower';
      funicularTarget = goingUp ? 1 : 0;
      funicularStop = goingUp ? 'upper' : 'lower';
      if (enableRideCam) {
        attachFunicularRider();
      } else {
        detachFunicularRider();
      }

      if (!silent) {
        ctx.audio.playChime(goingUp ? 2 : 0);
        ctx.hud.showToast(
          goingUp ? '山坡缆车发车，正在驶向崖顶无边泳池露台！' : '山坡缆车返航，正在返回下层海岸木栈道！',
          3600
        );
        companion.say(
          goingUp
            ? '哇——从缆车上俯瞰整座海滨半岛太治愈了！崖顶还有无边泳池和露天影院呢！'
            : '顺着斜轨缓缓滑回海边木栈道，海风吹得好舒服。',
          5.0
        );
      }
      syncObjectives();
      return true;
    };

    const igniteDuskCinema = (silent = false) => {
      if (duskCinemaLit) {
        if (!silent) {
          ctx.hud.showToast('黄昏露天影院正在放映中');
        }
        return;
      }
      duskCinemaLit = true;
      projectorBeam.visible = true;
      lensMat.emissiveIntensity = 1.85;
      cafeLanternMat.emissiveIntensity = 1.65;
      if (cinemaTexture) {
        renderCinemaFilmFrame(0);
        screenCanvasMat.map = cinemaTexture;
        screenCanvasMat.emissiveMap = cinemaTexture;
        screenCanvasMat.color.setHex(0xffffff);
        screenCanvasMat.emissive.setHex(0xffe0b2);
        screenCanvasMat.emissiveIntensity = 0.85;
        screenCanvasMat.needsUpdate = true;
      } else {
        screenCanvasMat.color.setHex(0xfff1d6);
        screenCanvasMat.emissive.setHex(0xffc987);
        screenCanvasMat.emissiveIntensity = 0.72;
      }

      if (silent) {
        duskBlend = 1;
        applyLightingBlend(1);
      } else {
        ctx.audio.playAwakenChord();
        ctx.hud.showToast('黄昏露天影院已点亮！海风、泳池倒影与胶片暖光洒满半岛', 5000);
        companion.setState('celebrate');
        companion.setTarget(null);
        companion.say('露天影院亮起来了！橘色黄昏倒映在无边泳池里，今晚就留在这里看电影吧！', 5.8);
      }
      syncStatusBadge();
      syncObjectives();
    };

    const applyLightingBlend = (t: number) => {
      skyColor.setHex(AFTERNOON_PRESET.sky).lerp(new THREE.Color(DUSK_PRESET.sky), t);
      fogColor.setHex(AFTERNOON_PRESET.fog).lerp(new THREE.Color(DUSK_PRESET.fog), t);
      ctx.scene.background = skyColor;
      const targetDensity = THREE.MathUtils.lerp(AFTERNOON_PRESET.fogDensity, DUSK_PRESET.fogDensity, t);
      if (ctx.scene.fog instanceof THREE.FogExp2) {
        ctx.scene.fog.color.copy(fogColor);
        ctx.scene.fog.density = targetDensity;
      } else {
        ctx.scene.fog = new THREE.FogExp2(fogColor.getHex(), targetDensity);
      }

      if (atmosphere) {
        atmosphere.sunLight.color.setHex(AFTERNOON_PRESET.sunColor).lerp(new THREE.Color(DUSK_PRESET.sunColor), t);
        atmosphere.sunLight.intensity = THREE.MathUtils.lerp(AFTERNOON_PRESET.sunIntensity, DUSK_PRESET.sunIntensity, t);
        atmosphere.sunLight.position.set(
          THREE.MathUtils.lerp(AFTERNOON_PRESET.sunPos[0], DUSK_PRESET.sunPos[0], t),
          THREE.MathUtils.lerp(AFTERNOON_PRESET.sunPos[1], DUSK_PRESET.sunPos[1], t),
          THREE.MathUtils.lerp(AFTERNOON_PRESET.sunPos[2], DUSK_PRESET.sunPos[2], t)
        );

        atmosphere.hemiLight.color.setHex(AFTERNOON_PRESET.hemiSky).lerp(new THREE.Color(DUSK_PRESET.hemiSky), t);
        atmosphere.hemiLight.groundColor.setHex(AFTERNOON_PRESET.hemiGround).lerp(new THREE.Color(DUSK_PRESET.hemiGround), t);
        atmosphere.hemiLight.intensity = THREE.MathUtils.lerp(AFTERNOON_PRESET.hemiIntensity, DUSK_PRESET.hemiIntensity, t);
      }

      seaMat.color.setHex(AFTERNOON_PRESET.seaColor).lerp(new THREE.Color(DUSK_PRESET.seaColor), t);
      poolWaterMat.color.setHex(AFTERNOON_PRESET.poolColor).lerp(new THREE.Color(DUSK_PRESET.poolColor), t);
    };

    const syncFunicularPose = () => {
      const z = THREE.MathUtils.lerp(9.2, -9.2, funicularProgress);
      const y = THREE.MathUtils.lerp(0.2, 8.2, funicularProgress);
      funicularCar.position.set(4, y, z);
      const inTransit = Math.abs(funicularTarget - funicularProgress) > 0.002;
      funicularCar.rotation.x = inTransit ? trackSlopeAngle * 0.45 : 0;
    };

    // Register interactables in natural gameplay progression order
    ctx.registerInteractable({
      id: 'tide_gate_wheel',
      label: '转动海岸潮汐闸轮（切换涨潮/退潮）',
      object: tideWheelGroup,
      radius: 4.5,
      onInteract: toggleTide
    });

    ctx.registerInteractable({
      id: 'offshore_power_relay',
      label: '重启离岸缆车供电中继',
      object: relayPedestal.group,
      radius: 4.5,
      enabled: false,
      onInteract: () => restorePower(false)
    });

    ctx.registerInteractable({
      id: 'funicular_station_lower',
      label: '搭乘下层山坡缆车（前往崖顶露台）',
      object: lowerStation.group,
      radius: 5.0,
      onInteract: () => dispatchFunicular(true, false)
    });

    ctx.registerInteractable({
      id: 'funicular_station_upper',
      label: '搭乘上层山坡缆车（返回海岸木栈道）',
      object: upperStation.group,
      radius: 5.0,
      onInteract: () => dispatchFunicular(true, false)
    });

    ctx.registerInteractable({
      id: 'cinema_projector_booth',
      label: '点亮崖顶黄昏露天影院',
      object: boothGroup,
      radius: 5.2,
      onInteract: () => igniteDuskCinema(false)
    });

    ctx.hud.setCustomActions([
      {
        id: 'toggle_tide',
        label: '切换潮汐 (T)',
        hotkey: 'KeyT',
        onClick: toggleTide
      },
      {
        id: 'ride_funicular',
        label: '搭乘缆车 (G)',
        hotkey: 'KeyG',
        onClick: () => dispatchFunicular(true, false)
      },
      {
        id: 'toggle_ride_cam',
        label: '退出/切换缆车视角',
        onClick: () => {
          if (rideCameraActive) {
            detachFunicularRider();
            ctx.hud.showToast('已离开缆车，返回自由视角');
          } else {
            attachFunicularRider();
            ctx.hud.showToast('已搭乘山坡缆车（可自由环顾，按空格键离开）');
          }
        }
      },
      {
        id: 'ignite_dusk_cinema',
        label: '点亮黄昏影院 (C)',
        hotkey: 'KeyC',
        onClick: () => igniteDuskCinema(false)
      }
    ]);

    ctx.hud.setHint('WASD 探索双层半岛（西侧阶梯可直达崖顶）· [T] 切换潮汐 · [E] 交互供电/缆车/放映亭');
    ctx.audio.startAmbience('waves');
    applyTideState('high', true);
    companion.setState('follow');
    companion.say('前面就是通往崖顶泳池的小缆车，不过好像断电了——先去右边转动潮汐闸轮退潮看看吧！', 5.2);

    return {
      update(dt, state) {
        // Smooth ocean tide animation & reef causeway emergence
        const targetWaterY = tideState === 'low' ? LOW_TIDE_WATER_Y : HIGH_TIDE_WATER_Y;
        currentWaterY = THREE.MathUtils.lerp(currentWaterY, targetWaterY, Math.min(1, dt * 3.2));
        seaMesh.position.y = currentWaterY + Math.sin(state.elapsed * 1.4) * 0.04;

        const targetSlabY = tideState === 'low' ? -0.32 : -0.95;
        for (const slab of causewaySlabs) {
          slab.position.y = THREE.MathUtils.lerp(slab.position.y, targetSlabY, Math.min(1, dt * 3.5));
        }

        // Spin tide gate wheel smoothly toward active orientation
        const targetWheelAngle = tideState === 'low' ? Math.PI : 0;
        tideWheelAngle = THREE.MathUtils.lerp(tideWheelAngle, targetWheelAngle, Math.min(1, dt * 4.0));
        wheelSpinner.rotation.z = tideWheelAngle;

        // Funicular car transit animation along the inclined track
        const diff = funicularTarget - funicularProgress;
        if (Math.abs(diff) > 0.001) {
          const step = Math.sign(diff) * Math.min(Math.abs(diff), dt * 0.24);
          funicularProgress = THREE.MathUtils.clamp(funicularProgress + step, 0, 1);
          syncFunicularPose();
          if (Math.abs(funicularTarget - funicularProgress) <= 0.001) {
            detachFunicularRider();
          }
        }

        // Smooth dusk lighting transition
        const targetDusk = duskCinemaLit ? 1 : 0;
        if (Math.abs(targetDusk - duskBlend) > 0.001) {
          duskBlend = THREE.MathUtils.lerp(duskBlend, targetDusk, Math.min(1, dt * 1.8));
          applyLightingBlend(duskBlend);
        }

        // Procedural dusk cinema film loop (~24fps) & projector beam flicker
        if (duskCinemaLit && cinemaTexture) {
          cinemaFilmAccum += dt;
          if (cinemaFilmAccum >= 1 / 24) {
            cinemaFilmAccum = 0;
            renderCinemaFilmFrame(state.elapsed);
          }
        }
        if (projectorBeam.visible) {
          beamMat.opacity = 0.2 + Math.sin(state.elapsed * 4.2) * 0.035;
        }
        for (let i = 0; i < palmTrees.length; i++) {
          palmTrees[i].rotation.z = Math.sin(state.elapsed * 1.1 + i * 1.3) * 0.03;
        }
      },

      getStateSnapshot() {
        return {
          tideState,
          powerRestored,
          funicularStop,
          funicularProgress: Number(funicularProgress.toFixed(3)),
          funicularDispatched,
          rideCameraActive,
          duskCinemaLit
        };
      },

      runHeadlessSelfTest() {
        const steps: string[] = [];

        // 1. Toggle tide to low and verify reef causeway becomes walkable
        const highHeight = peninsulaHeight(16, 18, tideState);
        applyTideState('low', true);
        const lowHeight = peninsulaHeight(16, 18, tideState);
        steps.push(`Tide lowered: causeway height ${highHeight.toFixed(2)}m -> ${lowHeight.toFixed(2)}m`);

        // 2. Restore funicular power at offshore relay
        restorePower(true);
        steps.push(`Power restored: ${powerRestored}`);

        // 3. Dispatch funicular and advance transit deterministically
        const dispatched = dispatchFunicular(false, true);
        for (let i = 0; i < 60; i++) {
          const diff = funicularTarget - funicularProgress;
          if (Math.abs(diff) <= 0.001) break;
          funicularProgress = THREE.MathUtils.clamp(
            funicularProgress + Math.sign(diff) * Math.min(Math.abs(diff), 0.1),
            0,
            1
          );
          syncFunicularPose();
        }
        steps.push(`Funicular dispatched=${dispatched}, progress=${funicularProgress.toFixed(2)}, carY=${funicularCar.position.y.toFixed(2)}m`);

        // 4. Ignite dusk open-air cinema at projector booth
        igniteDuskCinema(true);
        steps.push(`Dusk cinema lit=${duskCinemaLit}, beamVisible=${projectorBeam.visible}`);

        const passed =
          tideState === 'low' &&
          lowHeight > highHeight &&
          powerRestored &&
          funicularDispatched &&
          funicularProgress >= 0.99 &&
          duskCinemaLit &&
          projectorBeam.visible;

        return {
          passed,
          steps,
          details: {
            tideState,
            causewayHeightHigh: highHeight,
            causewayHeightLow: lowHeight,
            powerRestored,
            funicularProgress,
            funicularCarY: funicularCar.position.y,
            duskCinemaLit
          }
        };
      },

      dispose() {
        detachFunicularRider();
        atmosphere?.dispose();
        if (cinemaTexture) {
          screenCanvasMat.map = null;
          screenCanvasMat.emissiveMap = null;
          cinemaTexture.dispose();
          cinemaTexture = null;
          cinemaCtx = null;
        }
      }
    };
  }
};

export default d04ResortPeninsula;
