import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import type { DioramaContext, DioramaInstance, DioramaModule } from '../../engine/types';
import blueprintData from './blueprint.json';

/**
 * Sunken arcade heightfield:
 * - Upper south entry terrace (z >= 14): y = 6.0 m
 * - Smooth stepped descent ramp (6 <= z < 14): linearly descends from 6.0 m down to 0.0 m
 * - Sunken conservatory basin (z < 6, |x| <= 14, z >= -14): flat y = 0.0 m
 * - Gentle outer amphitheater rim outside the courtyard bowl
 */
function conservatoryHeight(x: number, z: number): number {
  if (z >= 14) {
    return 6.0;
  }
  if (z >= 6) {
    const t = (z - 6) / 8;
    return t * 6.0;
  }
  // Gentle outer retaining rim around the sunken garden bowl
  const rimX = Math.max(0, Math.abs(x) - 14.5);
  const rimZ = Math.max(0, -14.5 - z);
  const rim = Math.min(5.2, Math.hypot(rimX, rimZ) * 0.65);
  return rim;
}

interface PrismSpec {
  id: string;
  name: string;
  colorName: string;
  colorHex: number;
  position: [number, number, number];
  targetBedId: string;
  targetPosition: [number, number, number];
  initialStep: number;
  targetStep: number;
  chimeStep: number;
}

interface BeamObstacle {
  id: string;
  x: number;
  z: number;
  radius: number;
}

interface BeamOcclusionHit {
  hitLength: number;
  occluded: boolean;
  obstacleId: string | null;
}

interface PrismRuntime {
  spec: PrismSpec;
  group: THREE.Group;
  turntable: THREE.Group;
  crystal: THREE.Mesh;
  beamPivot: THREE.Group;
  beamMesh: THREE.Mesh;
  beamMat: THREE.MeshStandardMaterial;
  hitSpot: THREE.Mesh;
  bedGroup: THREE.Group;
  bedRingMat: THREE.MeshStandardMaterial;
  flowerBuds: THREE.Mesh[];
  pollenDots: THREE.Mesh[];
  currentStep: number;
  aligned: boolean;
  occluded: boolean;
  occludedBy: string | null;
  beamLength: number;
  effectiveBeamLength: number;
}

const PRISM_SPECS: PrismSpec[] = [
  {
    id: 'prism_coral',
    name: '珊瑚红棱镜',
    colorName: '珊瑚红',
    colorHex: 0xf08c7d,
    position: [-4, 0, 2],
    targetBedId: 'bloom_bed_coral',
    targetPosition: [-8, 0, -2],
    // Target direction (-4, -4) -> atan2(-4, -4) = -135 deg = step 5 (5 * 45 = 225 deg)
    initialStep: 3,
    targetStep: 5,
    chimeStep: 0
  },
  {
    id: 'prism_amber',
    name: '琥珀金棱镜',
    colorName: '琥珀金',
    colorHex: 0xf5c869,
    position: [4, 0, 2],
    targetBedId: 'bloom_bed_amber',
    targetPosition: [8, 0, -2],
    // Target direction (+4, -4) -> atan2(+4, -4) = +135 deg -> in [0..360) with +Z=0: step 3 (135 deg)
    initialStep: 0,
    targetStep: 3,
    chimeStep: 2
  },
  {
    id: 'prism_azure',
    name: '晴空蓝棱镜',
    colorName: '晴空蓝',
    colorHex: 0x6ec3f0,
    position: [0, 0, -7.5],
    targetBedId: 'bloom_bed_azure',
    targetPosition: [0, 0, -12],
    // Target direction (0, -4.5) -> atan2(0, -1) = 180 deg = step 4
    initialStep: 2,
    targetStep: 4,
    chimeStep: 4
  }
];

function stepToYawRad(step: number): number {
  return ((step % 8) + 8) % 8 * (Math.PI / 4);
}

/**
 * Tests a horizontal 2D ray segment (ox, oz) + t * (dx, dz) for t in [0, maxLength]
 * against upright cylindrical obstacles, returning the nearest occlusion hit.
 */
function findBeamOcclusion(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  maxLength: number,
  obstacles: readonly BeamObstacle[],
  ignoreId: string
): BeamOcclusionHit {
  let closestT = maxLength;
  let hitId: string | null = null;

  for (const obs of obstacles) {
    if (obs.id === ignoreId) continue;
    const fx = obs.x - ox;
    const fz = obs.z - oz;
    const proj = fx * dx + fz * dz;
    if (proj < 0) continue;

    const perpSq = fx * fx + fz * fz - proj * proj;
    const rSq = obs.radius * obs.radius;
    if (perpSq > rSq) continue;

    const halfChord = Math.sqrt(Math.max(0, rSq - perpSq));
    const entryT = proj - halfChord;
    const exitT = proj + halfChord;
    if (exitT <= 0) continue;

    const hitT = Math.max(0.2, entryT);
    if (hitT < closestT) {
      closestT = hitT;
      hitId = obs.id;
    }
  }

  return {
    hitLength: closestT,
    occluded: hitId !== null,
    obstacleId: hitId
  };
}

/**
 * Builds a single curved arched glazing panel spanning [angleStart, angleEnd]
 * along the elliptical dome profile from eave (r0, y0) to crown (r1, y1).
 */
function createArchedGlazingPanelGeometry(
  angleStart: number,
  angleEnd: number,
  r0: number,
  y0: number,
  r1: number,
  y1: number,
  radialSegs = 6,
  archSegs = 8
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let v = 0; v <= archSegs; v++) {
    const t = v / archSegs;
    const theta = t * Math.PI * 0.5;
    const r = r1 + (r0 - r1) * Math.cos(theta);
    const y = y0 + (y1 - y0) * Math.sin(theta);

    for (let u = 0; u <= radialSegs; u++) {
      const frac = u / radialSegs;
      const angle = angleStart + (angleEnd - angleStart) * frac;
      positions.push(Math.cos(angle) * r, y, Math.sin(angle) * r);
      uvs.push(frac, t);
    }
  }

  const stride = radialSegs + 1;
  for (let v = 0; v < archSegs; v++) {
    for (let u = 0; u < radialSegs; u++) {
      const a = v * stride + u;
      const b = a + 1;
      const c = a + stride + 1;
      const d = a + stride;
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const d03GlassConservatory: DioramaModule = {
  meta: {
    id: 'd03_glass_conservatory',
    title: 'D03 海湾玻璃花房',
    subtitle: '下沉拱廊纵深 × 三色棱镜折射 × 天窗开合唤醒花房生态',
    theme: '海湾玻璃花房 / 光影折射',
    mechanics: ['三色棱镜 45° 折射解谜', '穹顶天窗动态开合', '焦散光斑与野花逐片绽放', 'AI 同伴领路与声景切换'],
    tags: ['3D', 'first-person', 'sunken-arcade', 'refraction', 'skylight', 'companion'],
    inspirations: ['The Witness (光影折射)', 'Okami (沉睡花坛唤醒)', 'Bay Expo (下沉拱廊玻璃穹顶)'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 6.0, 15.6],
    spawnLookAt: [0, 1.8, -2.0],
    boundsRadius: 24
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(conservatoryHeight);

    const root = new THREE.Group();
    ctx.scene.add(root);

    // Apply blueprint for Godot 1:1 structural blocks; skip bespoke animated/hero/interactable elements
    const skipIds = [
      'conservatory_dome',
      'center_fountain',
      'skylight_leaf_0',
      'skylight_leaf_1',
      'skylight_leaf_2',
      'skylight_leaf_3',
      'skylight_leaf_4',
      'skylight_leaf_5',
      'fountain_water_jet',
      'dome_caustics',
      'prism_coral',
      'prism_amber',
      'prism_azure',
      'beam_coral',
      'beam_amber',
      'beam_azure',
      'bloom_bed_coral',
      'bloom_bed_amber',
      'bloom_bed_azure',
      'wildflower_bed_coral',
      'wildflower_bed_amber',
      'wildflower_bed_azure',
      'terrace_signpost',
      'banner_west',
      'banner_east',
      'awning_west',
      'awning_east',
      'vine_arch_west',
      'vine_arch_east'
    ];
    ctx.applyBlueprint(blueprintData as DioramaBlueprint, skipIds, {
      autoCollide: true,
      excludeCollisionIds: ['conservatory_dome']
    });

    // Sky & atmospheric lighting
    const atmosphere = ctx.applyAtmosphere?.(
      {
        mood: 'daytime',
        skyZenith: 0x76b8e8,
        skyHorizon: 0xbce0f7,
        skyGround: 0xa7c0cc,
        fogColor: 0xe6f2fa,
        fogDensity: 0.0072,
        sunColor: 0xfff1d0,
        sunIntensity: 1.38,
        sunPosition: [16, 28, 12],
        hemiSkyColor: 0xedf7ff,
        hemiGroundColor: 0x7e87a8,
        hemiIntensity: 0.98
      },
      {
        shadowFrustumExtent: 26,
        practicalLights: [
          { position: [0, 3.2, 0], color: ctx.palette.lampWarm, intensity: 1.4, distance: 14 },
          { position: [0, 7.6, 14.5], color: ctx.palette.lampWarm, intensity: 1.2, distance: 10 }
        ]
      }
    );

    // Sunken courtyard terrain mesh matching conservatoryHeight(x, z)
    const terrainGeo = new THREE.PlaneGeometry(54, 54, 48, 48);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const tx = posAttr.getX(i);
      const tz = posAttr.getZ(i);
      posAttr.setY(i, conservatoryHeight(tx, tz));
    }
    terrainGeo.computeVertexNormals();
    const terrainMat = ctx.materials.toon(0x95bc8f, { surface: 'plaster', overlayStrength: 0.5 });
    const terrain = new THREE.Mesh(terrainGeo, terrainMat);
    terrain.receiveShadow = true;
    root.add(terrain);

    // Scenic botanical perimeter trees & summer bay clouds framing the sunken conservatory
    const perimeterTrees: Array<[number, number, number]> = [
      [-15, -10, 1.2],
      [-16, 4, 1.05],
      [15, -10, 1.15],
      [16, 4, 1.1],
      [-11, -17, 1.25],
      [11, -17, 1.15]
    ];
    for (const [tx, tz, sc] of perimeterTrees) {
      const tree = ctx.assets.createTree({ scale: sc });
      tree.position.set(tx, conservatoryHeight(tx, tz) - 0.15, tz);
      root.add(tree);
    }

    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2 + 0.4;
      const cloud = ctx.assets.createCloudCluster(1.4 + (i % 2) * 0.4);
      cloud.position.set(Math.cos(angle) * 34, 15 + (i % 3) * 2.2, Math.sin(angle) * 34 - 6);
      root.add(cloud);
    }

    // Lush sunken garden courtyard floor disc
    const courtyardDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(13.6, 13.8, 0.14, 32),
      ctx.materials.toon(ctx.palette.linenWhite, { surface: 'stone' })
    );
    courtyardDisc.position.set(0, -0.02, -2);
    courtyardDisc.receiveShadow = true;
    root.add(courtyardDisc);

    // ---- Upper Entry Arcade Accents (awnings, banners, vines, vintage signpost) ----
    const terraceY = conservatoryHeight(0, 14);
    for (const ax of [-4, 4]) {
      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(2.0, 0.22, 1.25),
        ctx.materials.toon(ctx.palette.coralSoft)
      );
      awning.position.set(ax, terraceY + 3.1, 15.2);
      awning.rotation.x = 0.28;
      awning.castShadow = true;
      root.add(awning);
    }

    const banners: THREE.Mesh[] = [];
    for (const bx of [-2, 2]) {
      const banner = new THREE.Mesh(
        new THREE.BoxGeometry(1.18, 2.4, 0.08),
        ctx.materials.toon(bx < 0 ? ctx.palette.hydrangeaBlue : ctx.palette.butterYellow)
      );
      banner.position.set(bx, terraceY + 2.5, 13.35);
      banner.castShadow = true;
      root.add(banner);
      banners.push(banner);
    }

    // Bougainvillea vines draping the entry arches
    for (const vx of [-5.5, 5.5]) {
      const vineGroup = new THREE.Group();
      vineGroup.position.set(vx, terraceY + 2.4, 14);
      for (let i = 0; i < 4; i++) {
        const leaf = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.45 - i * 0.05, 0),
          ctx.materials.toon(i % 2 === 0 ? ctx.palette.leafGreen : 0xd96b8a)
        );
        leaf.position.set((i % 2 === 0 ? -0.2 : 0.2), 0.7 - i * 0.42, (i % 2 === 0 ? 0.12 : -0.1));
        vineGroup.add(leaf);
      }
      root.add(vineGroup);
    }

    // Vintage botanical signpost on upper entry terrace
    const signpost = new THREE.Group();
    signpost.position.set(-6, conservatoryHeight(-6, 18), 18);
    signpost.rotation.y = THREE.MathUtils.degToRad(24);
    const signPole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.11, 2.9, 8),
      ctx.materials.toon(ctx.palette.woodAccent)
    );
    signPole.position.y = 1.45;
    signPole.castShadow = true;
    const signBoard = new THREE.Mesh(
      new THREE.BoxGeometry(1.55, 0.78, 0.14),
      ctx.materials.toon(ctx.palette.wallCream)
    );
    signBoard.position.set(0.2, 2.4, 0);
    signBoard.castShadow = true;
    const signTrim = new THREE.Mesh(
      new THREE.BoxGeometry(1.65, 0.12, 0.2),
      ctx.materials.toon(ctx.palette.leafGreen)
    );
    signTrim.position.set(0.2, 2.82, 0);
    signpost.add(signPole, signBoard, signTrim);
    root.add(signpost);

    // ---- Hero Glass Conservatory Dome (12.22m x 9.81m x 12.22m) ----
    const domeCenterX = 0;
    const domeCenterZ = -2;
    const domeGroup = new THREE.Group();
    domeGroup.position.set(domeCenterX, 0, domeCenterZ);
    root.add(domeGroup);

    const domeRadius = 6.1;
    const crownRadius = 2.55;
    const eaveY = 4.6;
    const crownY = 8.45;
    const domeFrameMat = ctx.materials.toon(ctx.palette.wallCream);
    const domeIronMat = ctx.materials.toon(ctx.palette.shadowSoft);
    const domeGlassMat = ctx.materials.glass(0xdaf3ff, 0.26);
    domeGlassMat.side = THREE.DoubleSide;
    domeGlassMat.depthWrite = false;

    const beamObstacles: BeamObstacle[] = [];

    // Perimeter stone ring + eave ring + mid-dome purlin bracing + crown ring
    const ringBase = new THREE.Mesh(
      new THREE.TorusGeometry(domeRadius, 0.22, 8, 28),
      domeFrameMat
    );
    ringBase.rotation.x = Math.PI / 2;
    ringBase.position.y = 0.18;
    domeGroup.add(ringBase);

    const eaveRing = new THREE.Mesh(
      new THREE.TorusGeometry(domeRadius, 0.18, 8, 28),
      domeIronMat
    );
    eaveRing.rotation.x = Math.PI / 2;
    eaveRing.position.y = eaveY;
    domeGroup.add(eaveRing);

    const midArchTheta = Math.PI * 0.25;
    const midPurlinRadius = crownRadius + (domeRadius - crownRadius) * Math.cos(midArchTheta);
    const midPurlinY = eaveY + (crownY - eaveY) * Math.sin(midArchTheta);
    const midPurlinRing = new THREE.Mesh(
      new THREE.TorusGeometry(midPurlinRadius, 0.085, 6, 28),
      domeIronMat
    );
    midPurlinRing.name = 'dome_purlin_ring';
    midPurlinRing.rotation.x = Math.PI / 2;
    midPurlinRing.position.y = midPurlinY;
    domeGroup.add(midPurlinRing);

    const crownRing = new THREE.Mesh(
      new THREE.TorusGeometry(crownRadius, 0.16, 8, 24),
      domeIronMat
    );
    crownRing.rotation.x = Math.PI / 2;
    crownRing.position.y = crownY;
    domeGroup.add(crownRing);

    const createDomeArchCurve = (angle: number, radiusOffset = 0): THREE.CatmullRomCurve3 => {
      const pts: THREE.Vector3[] = [];
      const steps = 8;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const theta = t * Math.PI * 0.5;
        const r = crownRadius + (domeRadius - crownRadius) * Math.cos(theta) + radiusOffset;
        const y = eaveY + (crownY - eaveY) * Math.sin(theta);
        pts.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
      }
      return new THREE.CatmullRomCurve3(pts);
    };

    // 6 main structural column piers + curved arched iron ribs + segmented arched glazing panels
    // Placed at 0°, 60°, 120°, 180°, 240°, 300° so ribs frame the 6 skylight bays and leave wide N/S cardinal entries
    const bayStep = (Math.PI * 2) / 6;
    for (let i = 0; i < 6; i++) {
      const angle = i * bayStep;
      const localX = Math.cos(angle) * domeRadius;
      const localZ = Math.sin(angle) * domeRadius;
      const worldX = domeCenterX + localX;
      const worldZ = domeCenterZ + localZ;

      // Grounded stone plinth + fluted pier + eave capital transferring rib load to foundation
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.42, 8), domeFrameMat);
      plinth.position.set(localX, 0.21, localZ);
      plinth.castShadow = true;
      plinth.receiveShadow = true;

      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, eaveY, 8), domeFrameMat);
      col.name = `dome_column_${i}`;
      col.position.set(localX, eaveY * 0.5, localZ);
      col.castShadow = true;

      const capital = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.17, 0.28, 8), domeIronMat);
      capital.position.set(localX, eaveY - 0.12, localZ);

      domeGroup.add(plinth, col, capital);

      // Register column pier for beam occlusion and 3D player/companion collision
      beamObstacles.push({
        id: `dome_column_${i}`,
        x: worldX,
        z: worldZ,
        radius: 0.26
      });
      ctx.collision?.addBlocker({
        id: `d03_dome_col_${i}`,
        center: [worldX, 0, worldZ],
        size: [0.56, eaveY, 0.56]
      });

      // Curved arched iron rib rising smoothly from the column pier capital to the crown ring
      const ribCurve = createDomeArchCurve(angle, 0.02);
      const rib = new THREE.Mesh(new THREE.TubeGeometry(ribCurve, 14, 0.11, 6, false), domeIronMat);
      rib.name = `dome_arched_rib_${i}`;
      rib.castShadow = true;
      domeGroup.add(rib);

      // Secondary slender arched glazing mullion at bay midpoint (eave to crown only)
      const midAngle = angle + bayStep * 0.5;
      const mullionCurve = createDomeArchCurve(midAngle, 0.01);
      const mullion = new THREE.Mesh(new THREE.TubeGeometry(mullionCurve, 12, 0.055, 5, false), domeIronMat);
      mullion.name = `dome_glazing_mullion_${i}`;
      domeGroup.add(mullion);

      // Segmented arched glazing panel spanning this bay between adjacent ribs
      const panelGeo = createArchedGlazingPanelGeometry(
        angle + 0.018,
        angle + bayStep - 0.018,
        domeRadius - 0.04,
        eaveY,
        crownRadius - 0.03,
        crownY
      );
      const glazingPanel = new THREE.Mesh(panelGeo, domeGlassMat);
      glazingPanel.name = `dome_glazing_panel_${i}`;
      domeGroup.add(glazingPanel);
    }

    // ---- 6 Hinged Conservatory Skylight Leaves (Socket_Skylight_0..5) ----
    const skylightLeaves: THREE.Group[] = [];
    const leafMat = ctx.materials.glass(0xfff6dc, 0.52);
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const hinge = new THREE.Group();
      hinge.position.set(Math.sin(angle) * 2.55, 8.48, Math.cos(angle) * 2.55);
      // Local +Z points radially outward, so local -Z points toward dome center (0, 8.48, 0)
      hinge.rotation.y = angle;

      const frame = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.12, 2.35), domeFrameMat);
      frame.position.set(0, 0.08, -1.18);
      const pane = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.06, 2.1), leafMat);
      pane.position.set(0, 0.1, -1.18);
      hinge.add(frame, pane);

      domeGroup.add(hinge);
      skylightLeaves.push(hinge);
    }

    // Soft Volumetric Sunbeam Shafts descending from skylight into the sunken courtyard
    const sunbeamMat = ctx.materials.glow(0xfff5d4, 0.65);
    sunbeamMat.transparent = true;
    sunbeamMat.opacity = 0.18;
    sunbeamMat.depthWrite = false;
    const sunbeams: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 2.35, 8.6, 12, 1, true), sunbeamMat);
      shaft.position.set((i - 1) * 1.15, 4.35, (i === 1 ? -0.5 : 0.45));
      shaft.rotation.z = -0.14 + i * 0.05;
      domeGroup.add(shaft);
      sunbeams.push(shaft);
    }

    // ---- Central Sunken Fountain Basin + Water Jet VFX ----
    const fountainGroup = new THREE.Group();
    fountainGroup.position.set(0, 0, -2);
    root.add(fountainGroup);

    // Register central fountain for beam occlusion and 3D collision
    beamObstacles.push({
      id: 'center_fountain',
      x: 0,
      z: -2,
      radius: 2.55
    });
    ctx.collision?.addBlocker({
      id: 'd03_center_fountain',
      center: [0, 0, -2],
      size: [5.1, 2.4, 5.1]
    });

    const basinOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(2.55, 2.62, 0.82, 20),
      ctx.materials.toon(ctx.palette.wallCream)
    );
    basinOuter.position.y = 0.41;
    basinOuter.castShadow = true;
    basinOuter.receiveShadow = true;
    fountainGroup.add(basinOuter);

    const basinWater = new THREE.Mesh(
      new THREE.CylinderGeometry(2.22, 2.22, 0.12, 20),
      ctx.materials.water(ctx.palette.oceanBlue, 0.82)
    );
    basinWater.position.y = 0.78;
    fountainGroup.add(basinWater);

    const fountainSpire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.56, 2.1, 12),
      ctx.materials.toon(ctx.palette.linenWhite)
    );
    fountainSpire.position.y = 1.2;
    fountainSpire.castShadow = true;
    fountainGroup.add(fountainSpire);

    const fountainBowl = new THREE.Mesh(
      new THREE.CylinderGeometry(1.05, 0.42, 0.35, 16),
      ctx.materials.toon(ctx.palette.wallCream)
    );
    fountainBowl.position.y = 2.18;
    fountainGroup.add(fountainBowl);

    // d02_fountain_water_jet procedural VFX (hidden until full awakening)
    const fountainJetGroup = new THREE.Group();
    fountainJetGroup.position.set(0, 2.35, 0);
    fountainJetGroup.visible = false;
    fountainGroup.add(fountainJetGroup);

    const jetMat = ctx.materials.glow(0xcbf0ff, 0.95);
    jetMat.transparent = true;
    jetMat.opacity = 0.72;
    const centerJet = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.34, 2.1, 12), jetMat);
    centerJet.position.y = 1.05;
    fountainJetGroup.add(centerJet);

    const jetArcs: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.06, 8, 16, Math.PI), jetMat);
      arc.position.set(Math.cos(a) * 0.95, 0.1, Math.sin(a) * 0.95);
      arc.rotation.y = -a;
      fountainJetGroup.add(arc);
      jetArcs.push(arc);
    }

    // ---- d02_dome_caustics_projector (brightens as prisms align) ----
    const causticsMat = ctx.materials.glow(0xbdeeff, 0.35);
    causticsMat.transparent = true;
    causticsMat.opacity = 0.16;
    causticsMat.depthWrite = false;
    const causticsDisc = new THREE.Mesh(new THREE.RingGeometry(2.75, 5.65, 32), causticsMat);
    causticsDisc.rotation.x = -Math.PI / 2;
    causticsDisc.position.set(0, 0.07, -2);
    root.add(causticsDisc);

    // ---- Build Three Interactive Prism Stands + Refraction Beams + Dormant Flower Beds ----
    const prisms: PrismRuntime[] = [];
    let skylightOpen = true;
    let awakened = false;
    let fountainJetActive = false;
    let currentSkylightPitch = 0.55; // Gently open on arrival so soft sunbeams stream down

    const companion = ctx.createCompanion([2.0, conservatoryHeight(2.0, 16.5), 16.5]);

    const buildPrismAndBed = (spec: PrismSpec): PrismRuntime => {
      const [px, , pz] = spec.position;
      const py = conservatoryHeight(px, pz);

      const standGroup = new THREE.Group();
      standGroup.position.set(px, py, pz);
      root.add(standGroup);

      // Stone pedestal base
      const pedBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.48, 0.95, 10),
        ctx.materials.toon(ctx.palette.wallCream)
      );
      pedBase.position.y = 0.475;
      pedBase.castShadow = true;
      pedBase.receiveShadow = true;
      standGroup.add(pedBase);

      // Brass compass collar
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.46, 0.46, 0.1, 16),
        ctx.materials.toon(ctx.palette.butterYellow)
      );
      collar.position.y = 0.98;
      standGroup.add(collar);

      // Rotatable turntable + colored crystal prism
      const turntable = new THREE.Group();
      turntable.position.y = 1.05;
      standGroup.add(turntable);

      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.36, 0),
        ctx.materials.glass(spec.colorHex, 0.78)
      );
      crystal.scale.set(0.85, 1.35, 0.85);
      crystal.position.y = 0.45;
      crystal.castShadow = true;
      turntable.add(crystal);

      // Directional pointer nozzle on the turntable showing beam direction (+Z local)
      const nozzle = new THREE.Mesh(
        new THREE.ConeGeometry(0.11, 0.34, 8),
        ctx.materials.glow(spec.colorHex, 1.1)
      );
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(0, 0.36, 0.38);
      turntable.add(nozzle);

      // Register prism pedestal for neighboring beam occlusion and 3D player collision
      beamObstacles.push({
        id: spec.id,
        x: px,
        z: pz,
        radius: 0.48
      });
      ctx.collision?.addBlocker({
        id: `d03_pedestal_${spec.id}`,
        center: [px, py, pz],
        size: [0.96, 1.5, 0.96]
      });

      // Volumetric Refraction Beam extending from prism along +Z local (unit-height cylinder scaled dynamically)
      const [bx, , bz] = spec.targetPosition;
      const beamLength = Math.hypot(bx - px, bz - pz);
      const beamPivot = new THREE.Group();
      beamPivot.position.set(0, 1.38, 0);
      standGroup.add(beamPivot);

      const beamMat = ctx.materials.glow(spec.colorHex, 1.35);
      beamMat.transparent = true;
      beamMat.opacity = 0.62;
      beamMat.depthWrite = false;

      const beamMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.22, 1, 10, 1, true),
        beamMat
      );
      beamMesh.name = `beam_${spec.id}`;
      beamMesh.rotation.x = Math.PI / 2;
      beamMesh.scale.set(1, beamLength, 1);
      beamMesh.position.z = beamLength * 0.5;
      beamPivot.add(beamMesh);

      const hitSpot = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 8, 8),
        ctx.materials.glow(spec.colorHex, 1.8)
      );
      hitSpot.name = `beam_hit_${spec.id}`;
      hitSpot.visible = false;
      beamPivot.add(hitSpot);

      // Dormant Flower Bed (custom_prism_bloom_bed + wildflower_cluster buds)
      const by = conservatoryHeight(bx, bz);
      const bedGroup = new THREE.Group();
      bedGroup.position.set(bx, by, bz);
      root.add(bedGroup);

      const bedRim = new THREE.Mesh(
        new THREE.CylinderGeometry(1.3, 1.4, 0.32, 16),
        ctx.materials.toon(ctx.palette.wallCream)
      );
      bedRim.position.y = 0.16;
      bedRim.receiveShadow = true;
      bedGroup.add(bedRim);

      const bedSoil = new THREE.Mesh(
        new THREE.CylinderGeometry(1.12, 1.12, 0.16, 16),
        ctx.materials.toon(0x6f5e53)
      );
      bedSoil.position.y = 0.28;
      bedGroup.add(bedSoil);

      const bedRingMat = ctx.materials.glow(spec.colorHex, 0.35);
      const bedRing = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.06, 8, 20), bedRingMat);
      bedRing.rotation.x = Math.PI / 2;
      bedRing.position.y = 0.37;
      bedGroup.add(bedRing);

      // Dormant wildflower_cluster buds inside the flower bed
      const flowerBuds: THREE.Mesh[] = [];
      const clusterOffsets: Array<[number, number]> = [
        [0, 0],
        [-0.55, 0.35],
        [0.55, 0.3],
        [-0.35, -0.52],
        [0.45, -0.45]
      ];
      for (const [ox, oz] of clusterOffsets) {
        const cluster = ctx.assets.createFlowerCluster({
          color: spec.colorHex,
          count: 4,
          bloomed: false
        });
        cluster.position.set(ox, 0.32, oz);
        cluster.traverse((o) => {
          if (o.name === 'flower_bud' && o instanceof THREE.Mesh) {
            flowerBuds.push(o);
          }
        });
        bedGroup.add(cluster);
      }

      // Rising warm pollen particles when aligned
      const pollenDots: THREE.Mesh[] = [];
      const pollenMat = ctx.materials.glow(spec.colorHex, 1.4);
      for (let i = 0; i < 6; i++) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.065, 6, 6), pollenMat);
        const a = (i / 6) * Math.PI * 2;
        dot.position.set(Math.cos(a) * 0.65, 0.6 + (i % 3) * 0.35, Math.sin(a) * 0.65);
        dot.visible = false;
        bedGroup.add(dot);
        pollenDots.push(dot);
      }

      const initialYaw = stepToYawRad(spec.initialStep);
      turntable.rotation.y = initialYaw;
      beamPivot.rotation.y = initialYaw;

      return {
        spec,
        group: standGroup,
        turntable,
        crystal,
        beamPivot,
        beamMesh,
        beamMat,
        hitSpot,
        bedGroup,
        bedRingMat,
        flowerBuds,
        pollenDots,
        currentStep: spec.initialStep,
        aligned: false,
        occluded: false,
        occludedBy: null,
        beamLength,
        effectiveBeamLength: beamLength
      };
    };

    for (const spec of PRISM_SPECS) {
      prisms.push(buildPrismAndBed(spec));
    }

    const getAlignedCount = () => prisms.filter((p) => p.aligned).length;

    const syncHudAndCompanion = () => {
      const alignedCount = getAlignedCount();
      ctx.hud.setObjectives(
        prisms.map((p) => ({
          id: p.spec.id,
          label: `旋转${p.spec.name}对准${p.spec.colorName}花坛${p.aligned ? '（已绽放）' : ''}`,
          done: p.aligned
        }))
      );

      ctx.hud.setCustomActions([
        {
          id: 'toggle_skylight',
          label: skylightOpen ? '关闭穹顶天窗 (L)' : '开启穹顶天窗 (L)',
          hotkey: 'KeyL',
          active: skylightOpen,
          onClick: () => setSkylightOpen(!skylightOpen)
        }
      ]);

      if (awakened) {
        ctx.hud.setStatusBadge('玻璃花房已唤醒 · 彩光满园');
        companion.setState('celebrate');
        companion.setTarget(null);
      } else {
        ctx.hud.setStatusBadge(
          skylightOpen
            ? `折射进度 ${alignedCount}/3 · 天窗开启`
            : `折射进度 ${alignedCount}/3 · 天窗已合拢`
        );
        const nextUnaligned = prisms.find((p) => !p.aligned);
        if (nextUnaligned) {
          companion.setState('lead');
          companion.setTarget(nextUnaligned.group.position.clone().add(new THREE.Vector3(0, 0, 1.5)));
        }
      }
    };

    const refreshOpticsAndBeds = (silent = false) => {
      for (const p of prisms) {
        const yaw = stepToYawRad(p.currentStep);
        p.turntable.rotation.y = yaw;
        p.beamPivot.rotation.y = yaw;

        const [px, , pz] = p.spec.position;
        const dirX = Math.sin(yaw);
        const dirZ = Math.cos(yaw);
        const occlusion = findBeamOcclusion(
          px,
          pz,
          dirX,
          dirZ,
          p.beamLength,
          beamObstacles,
          p.spec.id
        );

        p.occluded = occlusion.occluded;
        p.occludedBy = occlusion.obstacleId;
        p.effectiveBeamLength = occlusion.hitLength;

        // Dynamically scale and position beamMesh to the hit distance (or full target distance if clear)
        p.beamMesh.scale.set(1, p.effectiveBeamLength, 1);
        p.beamMesh.position.z = p.effectiveBeamLength * 0.5;
        p.hitSpot.position.z = p.effectiveBeamLength;
        p.hitSpot.visible = skylightOpen && p.occluded;

        const isPointingAtTarget = p.currentStep % 8 === p.spec.targetStep;
        p.aligned = skylightOpen && isPointingAtTarget && !p.occluded;

        // Beam visibility depends on skylight state
        p.beamMesh.visible = skylightOpen;
        p.beamMat.opacity = p.aligned ? 0.85 : 0.56;
        p.beamMat.emissiveIntensity = p.aligned ? 1.95 : 1.2;

        // Flower bed bloom feedback
        p.bedRingMat.emissiveIntensity = p.aligned ? 1.75 : 0.3;
        for (const bud of p.flowerBuds) {
          bud.scale.setScalar(p.aligned ? 2.25 : 0.65);
          const mat = bud.material as THREE.MeshToonMaterial;
          mat.color.setHex(p.aligned ? p.spec.colorHex : 0x9aa396);
        }
        for (const dot of p.pollenDots) {
          dot.visible = p.aligned;
        }
      }

      // Brighten dome caustics projector based on aligned count and skylight state
      const alignedCount = getAlignedCount();
      causticsDisc.visible = skylightOpen;
      causticsMat.opacity = skylightOpen ? 0.16 + alignedCount * 0.14 : 0.0;
      causticsMat.emissiveIntensity = 0.35 + alignedCount * 0.45;
      for (const shaft of sunbeams) {
        shaft.visible = skylightOpen;
      }
      sunbeamMat.opacity = awakened ? 0.28 : 0.16 + alignedCount * 0.03;

      // Check full conservatory awakening
      if (!awakened && skylightOpen && alignedCount === prisms.length) {
        awakened = true;
        fountainJetActive = true;
        fountainJetGroup.visible = true;
        ctx.scene.background = new THREE.Color(ctx.palette.summerSky);
        if (ctx.scene.fog instanceof THREE.FogExp2) {
          ctx.scene.fog.color.setHex(ctx.palette.skyZenith);
          ctx.scene.fog.density = 0.0052;
        } else {
          ctx.scene.fog = new THREE.FogExp2(ctx.palette.skyZenith, 0.0052);
        }
        if (atmosphere) {
          atmosphere.sunLight.intensity = 1.75;
          atmosphere.hemiLight.intensity = 1.22;
        }
        terrainMat.color.setHex(0x78b57d);
        ctx.audio.startAmbience('bells');
        ctx.audio.playAwakenChord();
        if (!silent) {
          ctx.hud.showToast('三束彩光汇聚！穹顶天窗全开，玻璃花房苏醒了', 4800);
          companion.say('天窗全打开了！喷泉和三片花坛一起醒过来了，好美呀！', 5.5);
        }
      }

      syncHudAndCompanion();
    };

    const setSkylightOpen = (open: boolean, silent = false) => {
      skylightOpen = open;
      if (!silent) {
        ctx.audio.playInteract();
        ctx.hud.showToast(
          open ? '穹顶天窗已开启，阳光重新洒进花房' : '穹顶天窗已合拢，棱镜光束暂时隐去',
          3200
        );
        companion.say(
          open ? '光线照进来了，棱镜又亮起来了！' : '天窗关上后光束消失了，我们再打开看看吧。',
          3.8
        );
      }
      refreshOpticsAndBeds(silent);
    };

    const rotatePrism = (prism: PrismRuntime, silent = false) => {
      const wasAligned = prism.aligned;
      prism.currentStep = (prism.currentStep + 1) % 8;
      ctx.audio.playChime(prism.spec.chimeStep + (prism.currentStep % 3));

      refreshOpticsAndBeds(silent);

      if (!silent) {
        if (!skylightOpen) {
          ctx.hud.showToast(`旋转了${prism.spec.name}（提示：按 [L] 开启天窗才能折射日光）`);
        } else if (prism.aligned && !wasAligned) {
          ctx.audio.playChime(prism.spec.chimeStep + 1);
          const count = getAlignedCount();
          ctx.hud.showToast(`${prism.spec.name}已对准${prism.spec.colorName}花坛！（${count}/3）`);
          if (count < prisms.length) {
            companion.say(`这片${prism.spec.colorName}花坛盛开了！我带你去下一座棱镜吧！`, 4.5);
          }
        } else {
          ctx.hud.showToast(`旋转了${prism.spec.name}（当前朝向 ${prism.currentStep * 45}°）`, 2200);
        }
      }
    };

    for (const prism of prisms) {
      ctx.registerInteractable({
        id: prism.spec.id,
        label: `旋转 ${prism.spec.name} (+45°)` ,
        object: prism.group,
        radius: 4.2,
        onInteract: () => rotatePrism(prism)
      });
    }

    ctx.hud.setHint('WASD 沿阶梯步入下沉花房 · [E] 旋转棱镜 (+45°) · [L] 开合穹顶天窗 · [V] 上帝视角');
    ctx.audio.startAmbience('cicadas');
    refreshOpticsAndBeds(true);
    companion.say('穿过圆拱往下看！下面那座玻璃花房里有三座彩色棱镜，我们下去试试吧！', 5.2);

    return {
      update(dt, state) {
        // Smoothly animate 6 conservatory_skylight_leaf panels (open upward like petals)
        const targetPitch = !skylightOpen ? 0.0 : awakened ? 1.05 : 0.52;
        currentSkylightPitch += (targetPitch - currentSkylightPitch) * Math.min(1, dt * 4.5);
        for (const leaf of skylightLeaves) {
          leaf.rotation.x = currentSkylightPitch;
        }

        // Gentle banner sway & caustics rotation
        for (let i = 0; i < banners.length; i++) {
          banners[i].rotation.x = Math.sin(state.elapsed * 1.8 + i * 1.3) * 0.06;
        }
        causticsDisc.rotation.z += dt * (awakened ? 0.35 : 0.14);

        // Crystal bobbing & aligned pollen float
        for (let i = 0; i < prisms.length; i++) {
          const p = prisms[i];
          p.crystal.position.y = 0.45 + Math.sin(state.elapsed * 2.4 + i * 1.4) * 0.04;
          if (p.aligned) {
            for (let j = 0; j < p.pollenDots.length; j++) {
              const dot = p.pollenDots[j];
              dot.position.y = 0.55 + ((state.elapsed * 0.55 + j * 0.28) % 1.45);
            }
          }
        }

        // Animate fountain water jet once awakened
        if (fountainJetActive) {
          fountainJetGroup.rotation.y += dt * 1.2;
          const pulse = 0.92 + Math.sin(state.elapsed * 6.0) * 0.1;
          centerJet.scale.set(1, pulse, 1);
          for (let i = 0; i < jetArcs.length; i++) {
            jetArcs[i].scale.y = 0.9 + Math.sin(state.elapsed * 5.2 + i) * 0.12;
          }
        }
      },

      getStateSnapshot() {
        return {
          awakened,
          skylightOpen,
          fountainJetActive,
          alignedCount: getAlignedCount(),
          prisms: prisms.map((p) => ({
            id: p.spec.id,
            step: p.currentStep,
            aligned: p.aligned,
            occluded: p.occluded,
            occludedBy: p.occludedBy,
            effectiveBeamLength: Number(p.effectiveBeamLength.toFixed(3))
          })),
          companionState: companion.getState()
        };
      },

      runHeadlessSelfTest() {
        const steps: string[] = [];

        // Verify skylight toggle turns beams off and back on
        setSkylightOpen(false, true);
        const beamsHiddenWhenClosed = prisms.every((p) => !p.beamMesh.visible);
        steps.push(`Closed skylight (beams hidden: ${beamsHiddenWhenClosed})`);

        setSkylightOpen(true, true);
        const beamsVisibleWhenOpen = prisms.every((p) => p.beamMesh.visible);
        steps.push(`Opened skylight (beams visible: ${beamsVisibleWhenOpen})`);

        // Verify occluded beam clipping against central fountain and dome column
        const coralPrism = prisms.find((p) => p.spec.id === 'prism_coral');
        const azurePrism = prisms.find((p) => p.spec.id === 'prism_azure');
        const fountainOcclusionVerified = Boolean(
          coralPrism &&
            coralPrism.occluded &&
            coralPrism.occludedBy === 'center_fountain' &&
            coralPrism.effectiveBeamLength < coralPrism.beamLength - 0.5 &&
            Math.abs(coralPrism.beamMesh.scale.y - coralPrism.effectiveBeamLength) < 1e-4 &&
            !coralPrism.aligned
        );
        steps.push(
          `Verified fountain occlusion on prism_coral (hit=${coralPrism?.occludedBy}, len=${coralPrism?.effectiveBeamLength.toFixed(2)}/${coralPrism?.beamLength.toFixed(2)}m)`
        );

        const columnOcclusionVerified = Boolean(
          azurePrism &&
            azurePrism.occluded &&
            azurePrism.occludedBy?.startsWith('dome_column_') &&
            azurePrism.effectiveBeamLength < azurePrism.beamLength - 0.5 &&
            Math.abs(azurePrism.beamMesh.scale.y - azurePrism.effectiveBeamLength) < 1e-4 &&
            !azurePrism.aligned
        );
        steps.push(
          `Verified column occlusion on prism_azure (hit=${azurePrism?.occludedBy}, len=${azurePrism?.effectiveBeamLength.toFixed(2)}/${azurePrism?.beamLength.toFixed(2)}m)`
        );

        // Rotate all three prisms in 45° steps until aligned
        for (const p of prisms) {
          let guard = 0;
          while (!p.aligned && guard < 8) {
            rotatePrism(p, true);
            guard++;
          }
          steps.push(`Aligned ${p.spec.id} in ${guard} step(s)`);
        }

        const allUnoccludedFullLength = prisms.every(
          (p) => !p.occluded && Math.abs(p.effectiveBeamLength - p.beamLength) < 1e-4
        );

        const passed =
          beamsHiddenWhenClosed &&
          beamsVisibleWhenOpen &&
          fountainOcclusionVerified &&
          columnOcclusionVerified &&
          allUnoccludedFullLength &&
          skylightOpen &&
          awakened &&
          fountainJetActive &&
          prisms.every((p) => p.aligned) &&
          companion.getState() === 'celebrate';

        return {
          passed,
          steps,
          details: {
            awakened,
            skylightOpen,
            fountainJetActive,
            fountainOcclusionVerified,
            columnOcclusionVerified,
            allUnoccludedFullLength,
            alignedCount: getAlignedCount(),
            companionState: companion.getState()
          }
        };
      },

      dispose() {
        atmosphere?.dispose();
      }
    };
  }
};

export default d03GlassConservatory;
