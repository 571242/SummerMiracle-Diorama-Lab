import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import type {
  AtmosphereHandle,
  AtmospherePreset,
  DioramaContext,
  DioramaInstance,
  DioramaModule
} from '../../engine/types';
import blueprintData from './blueprint.json';

function plateauHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const hill = Math.exp(-((x + 2) * (x + 2) + (z + 6) * (z + 6)) / 130) * 3.2;
  const mound = Math.exp(-((x - 11) * (x - 11) + (z - 4) * (z - 4)) / 65) * 1.4;
  const rimDrop = r > 22 ? -((r - 22) * 0.45) : 0;
  return hill + mound + rimDrop;
}

function shortestAngleDelta(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

const SLUMBERING_ATMOSPHERE: Partial<AtmospherePreset> = {
  mood: 'coastal',
  skyZenith: 0x7ea6d6,
  skyHorizon: 0xdcebf7,
  skyGround: 0x9aa4c2,
  fogColor: 0xd6e4f2,
  fogDensity: 0.0068,
  sunColor: 0xfff0d4,
  sunIntensity: 1.28,
  sunPosition: [18, 28, 14],
  hemiSkyColor: 0xdcebf7,
  hemiGroundColor: 0x837aa6,
  hemiIntensity: 0.95,
  exposure: 1.0
};

const AWAKENED_ATMOSPHERE: Partial<AtmospherePreset> = {
  mood: 'daytime',
  skyZenith: 0x56ace8,
  skyHorizon: 0xcbeeff,
  skyGround: 0x9fd0b4,
  fogColor: 0xe8f5fc,
  fogDensity: 0.0046,
  sunColor: 0xfff6d8,
  sunIntensity: 1.75,
  sunPosition: [24, 34, 18],
  hemiSkyColor: 0xe8f7ff,
  hemiGroundColor: 0x78a285,
  hemiIntensity: 1.18,
  exposure: 1.08
};

interface UpdraftSpec {
  id: string;
  x: number;
  z: number;
  radius: number;
  height: number;
  liftSpeed: number;
}

const UPDRAFT_SPECS: UpdraftSpec[] = [
  // Between west meadow terrace and central windmill summit
  { id: 'updraft_meadow_to_mill', x: -6.2, z: 0.6, radius: 2.2, height: 11.5, liftSpeed: 5.4 },
  // Between east ridge mound and windmill terrace
  { id: 'updraft_ridge_thermal', x: 5.4, z: 1.4, radius: 2.3, height: 11.5, liftSpeed: 5.6 },
  // South-east plateau rim launch thermal
  { id: 'updraft_cliff_rim', x: 3.4, z: 10.6, radius: 2.1, height: 10.0, liftSpeed: 5.1 }
];

const d01WindPlateau: DioramaModule = {
  meta: {
    id: 'd01_wind_plateau',
    title: 'D01 云海风车高原',
    subtitle: '风向矢量滑翔 × 热上升气流 × 偏航风车 × 三风铃唤醒花海',
    theme: '云海高原 / 气动滑翔 × 声风共鸣',
    mechanics: ['二维风向矢量系统', '滑翔与热上升气流', '风车机舱迎风偏航', '风铃音阶共鸣', '沉睡→唤醒动态开花'],
    tags: ['3D', 'first-person', 'landmark', 'wind', 'glide', 'sound', 'companion'],
    inspirations: ['A Short Hike (滑翔与高差地标)', 'Journey (风带引导)', 'MiSide (近景陪伴)'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 17],
    spawnLookAt: [-2, 6, -6],
    boundsRadius: 23
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(plateauHeight);

    // Enable Space-key gliding across plateau terraces and thermal updrafts
    ctx.setGlideConfig?.({
      enabled: true,
      maxFallSpeed: 2.4,
      horizontalSpeed: 7.4,
      updraftBoost: 1.25
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    // Build modular Godot-aligned structural blocks from blueprint.json
    // (skip animated hero/interactables that this script wires with custom state)
    ctx.applyBlueprint(
      blueprintData as DioramaBlueprint,
      [
        'hero_windmill',
        'meadow_bench',
        'chime_meadow',
        'chime_ridge',
        'chime_mill',
        'wind_ribbons_vfx'
      ],
      { autoCollide: true }
    );

    // Atmosphere management via ctx.applyAtmosphere with headless fallback
    let atmosphereHandle: AtmosphereHandle | null = null;
    let fallbackHemi: THREE.HemisphereLight | null = null;
    let fallbackSun: THREE.DirectionalLight | null = null;

    const setAtmosphere = (preset: Partial<AtmospherePreset>) => {
      if (ctx.applyAtmosphere) {
        atmosphereHandle = ctx.applyAtmosphere(preset, {
          shadowFrustumExtent: 30,
          practicalLights: [
            {
              position: [-2, plateauHeight(-2, -6) + 2.2, -3.5],
              color: ctx.palette.lampWarm,
              intensity: 1.4,
              distance: 12
            },
            {
              position: [-10.5, plateauHeight(-10.5, 3.5) + 1.8, 3.5],
              color: ctx.palette.lampWarm,
              intensity: 1.1,
              distance: 9
            }
          ]
        });
      } else {
        ctx.scene.background = new THREE.Color(preset.skyHorizon ?? 0xdcebf7);
        ctx.scene.fog = new THREE.FogExp2(preset.fogColor ?? 0xd6e4f2, preset.fogDensity ?? 0.0068);
        if (!fallbackHemi) {
          fallbackHemi = new THREE.HemisphereLight(
            preset.hemiSkyColor ?? 0xdcebf7,
            preset.hemiGroundColor ?? 0x837aa6,
            preset.hemiIntensity ?? 0.95
          );
          root.add(fallbackHemi);
        } else {
          fallbackHemi.color.setHex(preset.hemiSkyColor ?? 0xdcebf7);
          fallbackHemi.groundColor.setHex(preset.hemiGroundColor ?? 0x837aa6);
          fallbackHemi.intensity = preset.hemiIntensity ?? 0.95;
        }
        if (!fallbackSun) {
          fallbackSun = new THREE.DirectionalLight(
            preset.sunColor ?? 0xfff0d4,
            preset.sunIntensity ?? 1.28
          );
          fallbackSun.castShadow = true;
          root.add(fallbackSun);
        } else {
          fallbackSun.color.setHex(preset.sunColor ?? 0xfff0d4);
          fallbackSun.intensity = preset.sunIntensity ?? 1.28;
        }
        const sp = preset.sunPosition ?? [18, 28, 14];
        fallbackSun.position.set(sp[0], sp[1], sp[2]);
      }
    };

    setAtmosphere(SLUMBERING_ATMOSPHERE);

    // Terrain mesh (54m x 54m rolling hilltop)
    const terrainGeo = new THREE.PlaneGeometry(54, 54, 44, 44);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      posAttr.setY(i, plateauHeight(x, z));
    }
    terrainGeo.computeVertexNormals();

    const grassMat = ctx.materials.toon(0x88b08a, { surface: 'plaster', overlayStrength: 0.55 });
    const terrain = new THREE.Mesh(terrainGeo, grassMat);
    terrain.receiveShadow = true;
    root.add(terrain);

    // Sculpted layered basalt cliff tiers (replaces single inverted cone underside)
    const cliffGroup = new THREE.Group();
    cliffGroup.name = 'basalt_cliff_tiers';
    const basaltMaterials = [
      ctx.materials.toon(0x6d6787, { surface: 'stone' }),
      ctx.materials.toon(0x5b5675, { surface: 'stone' }),
      ctx.materials.toon(0x4c4866, { surface: 'stone' }),
      ctx.materials.toon(0x3f3c56, { surface: 'stone' })
    ];

    const tierSpecs: Array<{
      topR: number;
      botR: number;
      h: number;
      y: number;
      segs: number;
      rotY: number;
      matIdx: number;
    }> = [
      { topR: 26.8, botR: 24.0, h: 3.4, y: -1.9, segs: 14, rotY: 0.1, matIdx: 0 },
      { topR: 23.4, botR: 18.8, h: 4.2, y: -5.4, segs: 12, rotY: 0.38, matIdx: 1 },
      { topR: 18.0, botR: 11.4, h: 4.8, y: -9.6, segs: 10, rotY: 0.72, matIdx: 2 },
      { topR: 10.6, botR: 2.2, h: 5.4, y: -14.2, segs: 8, rotY: 0.25, matIdx: 3 }
    ];

    for (const tier of tierSpecs) {
      const geo = new THREE.CylinderGeometry(tier.topR, tier.botR, tier.h, tier.segs, 1);
      const pAttr = geo.attributes.position;
      for (let i = 0; i < pAttr.count; i++) {
        const vx = pAttr.getX(i);
        const vy = pAttr.getY(i);
        const vz = pAttr.getZ(i);
        const ang = Math.atan2(vz, vx);
        const facetRipple = 1 + Math.sin(ang * 5 + tier.rotY * 4) * 0.055 + Math.cos(ang * 3 - tier.y) * 0.04;
        pAttr.setXYZ(i, vx * facetRipple, vy, vz * facetRipple);
      }
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, basaltMaterials[tier.matIdx]);
      mesh.position.y = tier.y;
      mesh.rotation.y = tier.rotY;
      mesh.receiveShadow = true;
      cliffGroup.add(mesh);
    }

    // Perimeter hexagonal basalt columns clinging to the upper cliff strata
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + (i % 2) * 0.14;
      const dist = 21.5 + (i % 3) * 1.6;
      const colH = 5.2 + (i % 4) * 1.8;
      const colR = 1.65 + (i % 3) * 0.45;
      const colMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(colR * 0.92, colR * 0.68, colH, 6),
        basaltMaterials[(i % 3) + 1]
      );
      colMesh.position.set(
        Math.cos(ang) * dist,
        -2.2 - colH * 0.45,
        Math.sin(ang) * dist
      );
      colMesh.rotation.y = ang;
      cliffGroup.add(colMesh);
    }
    root.add(cliffGroup);

    // Cloud sea drifting around the floating basalt plateau
    const clouds: Array<{ mesh: THREE.Group; speed: number; baseY: number }> = [];
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2;
      const dist = 26 + (i % 4) * 8;
      const cloud = ctx.assets.createCloudCluster(1.6 + (i % 3) * 0.55);
      const y = -4.5 + (i % 3) * 1.4;
      cloud.position.set(Math.cos(angle) * dist, y, Math.sin(angle) * dist);
      root.add(cloud);
      clouds.push({ mesh: cloud, speed: 0.04 + (i % 3) * 0.015, baseY: y });
    }

    // Iconic Windmill Landmark with yawing nacelle pivot facing the active wind vector
    const windmillHeight = 11.5;
    const windmill = ctx.assets.createWindmill({ height: windmillHeight });
    windmill.group.position.set(-2, plateauHeight(-2, -6) - 0.15, -6);

    const nacellePivot = new THREE.Group();
    nacellePivot.name = 'windmill_nacelle_pivot';
    nacellePivot.position.set(0, windmillHeight - 1.1, 0);

    // Reparent blades onto yawing nacelle pivot
    windmill.group.remove(windmill.blades);
    windmill.blades.position.set(0, 0, 1.38);
    nacellePivot.add(windmill.blades);

    // Sculpted nacelle housing + rear aerodynamic tail vane
    const nacelleBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.78, 2.2, 8),
      ctx.materials.toon(ctx.palette.oakWarm)
    );
    nacelleBody.rotation.x = Math.PI / 2;
    nacelleBody.position.set(0, 0, 0.1);
    nacelleBody.castShadow = true;
    nacellePivot.add(nacelleBody);

    const tailBoom = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.14, 2.1),
      ctx.materials.toon(ctx.palette.woodAccent)
    );
    tailBoom.position.set(0, 0.12, -1.65);
    nacellePivot.add(tailBoom);

    const tailVane = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 1.15, 0.95),
      ctx.materials.toon(ctx.palette.coralSoft)
    );
    tailVane.position.set(0, 0.25, -2.55);
    tailVane.castShadow = true;
    nacellePivot.add(tailVane);

    windmill.group.add(nacellePivot);
    root.add(windmill.group);

    // Scenic trees & resting bench
    const treeSpots: Array<[number, number, number]> = [
      [-12, 8, 1.15],
      [-15, -2, 0.95],
      [13, -8, 1.2],
      [9, 12, 0.9],
      [-8, -14, 1.1],
      [15, 3, 1.05]
    ];
    for (const [tx, tz, sc] of treeSpots) {
      const tree = ctx.assets.createTree({ scale: sc });
      tree.position.set(tx, plateauHeight(tx, tz) - 0.1, tz);
      root.add(tree);
    }

    const bench = ctx.assets.createWoodenBench();
    bench.position.set(-10.5, plateauHeight(-10.5, 5.5), 5.5);
    bench.rotation.y = 0.65;
    root.add(bench);

    // Sleeping wildflower clusters (bloom vividly when plateau awakens)
    const flowerBuds: THREE.Mesh[] = [];
    const flowerColors = [ctx.palette.coralSoft, ctx.palette.butterYellow, ctx.palette.hydrangeaBlue, 0xffffff];
    for (let i = 0; i < 38; i++) {
      const angle = i * 2.39996;
      const radius = 4.2 + Math.sqrt(i) * 2.9;
      const fx = Math.cos(angle) * radius;
      const fz = Math.sin(angle) * radius;
      const cluster = ctx.assets.createFlowerCluster({
        color: flowerColors[i % flowerColors.length],
        count: 4,
        bloomed: false
      });
      cluster.position.set(fx, plateauHeight(fx, fz), fz);
      cluster.userData.bloomColor = flowerColors[i % flowerColors.length];
      cluster.traverse((o) => {
        if (o.name === 'flower_bud' && o instanceof THREE.Mesh) {
          o.userData.targetColor = flowerColors[i % flowerColors.length];
          flowerBuds.push(o);
        }
      });
      root.add(cluster);
    }

    // Register active thermal updraft columns + visible rising vortex rings
    interface UpdraftVisual {
      spec: UpdraftSpec;
      baseY: number;
      rings: THREE.Mesh[];
    }
    const updraftVisuals: UpdraftVisual[] = [];
    const updraftRingMat = ctx.materials.toon(0xe6f8ff, { transparent: true, opacity: 0.42 });

    for (const spec of UPDRAFT_SPECS) {
      const baseY = plateauHeight(spec.x, spec.z);
      ctx.collision?.addUpdraft({
        id: spec.id,
        center: [spec.x, baseY - 0.5, spec.z],
        size: [spec.radius * 2, spec.height, spec.radius * 2],
        liftSpeed: spec.liftSpeed,
        maxHeight: baseY + spec.height - 0.8,
        enabled: true
      });

      const rings: THREE.Mesh[] = [];
      for (let r = 0; r < 4; r++) {
        const ringRadius = spec.radius * (0.68 + r * 0.08);
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(ringRadius, 0.045, 6, 20),
          updraftRingMat
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.set(spec.x, baseY + 0.8 + r * (spec.height * 0.22), spec.z);
        root.add(ring);
        rings.push(ring);
      }
      updraftVisuals.push({ spec, baseY, rings });
    }

    // Curved spline wind streamlines aligned to the 2D wind vector & climbing through updrafts
    interface WindStreamline {
      mesh: THREE.Mesh;
      baseYOffset: number;
      phase: number;
      speedFactor: number;
    }

    const streamlineCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, -1.9),
      new THREE.Vector3(0.32, 0.16, -0.95),
      new THREE.Vector3(-0.24, -0.1, 0),
      new THREE.Vector3(0.28, 0.18, 0.95),
      new THREE.Vector3(0, 0.04, 1.9)
    ]);
    const streamlineGeo = new THREE.TubeGeometry(streamlineCurve, 16, 0.048, 5, false);
    const streamlineMat = ctx.materials.toon(0xf5fbff, { transparent: true, opacity: 0.52 });

    const streamlines: WindStreamline[] = [];
    for (let i = 0; i < 16; i++) {
      const mesh = new THREE.Mesh(streamlineGeo, streamlineMat);
      const sx = -20 + ((i * 5.7) % 40);
      const sz = -18 + ((i * 7.3) % 36);
      const baseYOffset = 2.1 + (i % 4) * 1.15;
      mesh.position.set(sx, plateauHeight(sx, sz) + baseYOffset, sz);
      root.add(mesh);
      streamlines.push({
        mesh,
        baseYOffset,
        phase: i * 0.65,
        speedFactor: 0.85 + (i % 3) * 0.18
      });
    }

    // Lightweight drifting wind particles that align with the wind vector and spiral up thermals
    const particleCount = 90;
    const particlePositions = new Float32Array(particleCount * 3);
    const particleSeeds = new Float32Array(particleCount);
    for (let i = 0; i < particleCount; i++) {
      const px = -22 + ((i * 11.3) % 44);
      const pz = -22 + ((i * 17.7) % 44);
      const py = plateauHeight(px, pz) + 0.8 + (i % 7) * 1.25;
      particlePositions[i * 3] = px;
      particlePositions[i * 3 + 1] = py;
      particlePositions[i * 3 + 2] = pz;
      particleSeeds[i] = (i * 0.73) % (Math.PI * 2);
    }
    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    const particleMat = new THREE.PointsMaterial({
      color: 0xf4fbff,
      size: 0.22,
      transparent: true,
      opacity: 0.72,
      depthWrite: false
    });
    const windParticles = new THREE.Points(particleGeo, particleMat);
    windParticles.name = 'wind_particles_vfx';
    root.add(windParticles);

    // 2D directional wind vector state
    let windAngle = 0.42; // Initial breeze bearing in XZ plane (radians)
    let targetWindAngle = windAngle;
    const windDir = new THREE.Vector2(Math.cos(windAngle), Math.sin(windAngle));
    let nacelleYaw = Math.atan2(-windDir.x, -windDir.y);
    nacellePivot.rotation.y = nacelleYaw;
    let windBoost = 0;
    let gustCount = 0;
    let awakened = false;

    // Three interactive Wind Chime Shrines (preserving exact IDs)
    interface ChimeNode {
      id: string;
      name: string;
      pos: THREE.Vector3;
      glow: THREE.Mesh;
      activated: boolean;
      step: number;
      windBearing: number;
    }

    const chimeSpecs: Array<{
      id: string;
      name: string;
      x: number;
      z: number;
      step: number;
      windBearing: number;
    }> = [
      { id: 'chime_meadow', name: '草坡风铃', x: -10.5, z: 3.5, step: 0, windBearing: -0.35 },
      { id: 'chime_ridge', name: '崖畔观测风铃', x: 11.2, z: 4.5, step: 2, windBearing: -1.85 },
      { id: 'chime_mill', name: '风车塔下主风铃', x: -2.0, z: -2.2, step: 4, windBearing: 0.85 }
    ];

    const chimes: ChimeNode[] = [];

    // White-haired AI companion
    const companion = ctx.createCompanion([2.2, plateauHeight(2.2, 14), 14]);

    const syncObjectivesAndLead = () => {
      ctx.hud.setObjectives(
        chimes.map((c) => ({
          id: c.id,
          label: `${c.name}${c.activated ? '（已共鸣）' : ''}`,
          done: c.activated
        }))
      );
      const nextUnlit = chimes.find((c) => !c.activated);
      if (nextUnlit) {
        companion.setState('lead');
        companion.setTarget(nextUnlit.pos);
      } else {
        companion.setState('celebrate');
        companion.setTarget(null);
      }
    };

    const awakenPlateau = () => {
      if (awakened) return;
      awakened = true;
      windBoost = 1.65;
      ctx.audio.playAwakenChord();
      setAtmosphere(AWAKENED_ATMOSPHERE);
      grassMat.color.setHex(0x6fb57d);
      particleMat.color.setHex(0xfff1c9);

      for (const bud of flowerBuds) {
        bud.scale.setScalar(2.35);
        const mat = bud.material as THREE.MeshToonMaterial;
        mat.color.setHex((bud.userData.targetColor as number) ?? ctx.palette.coralSoft);
      }

      ctx.hud.setStatusBadge('高原已唤醒 · 夏风满坡');
      ctx.hud.showToast('三座风铃全部共鸣！云海风车高原苏醒了', 4500);
      companion.say('风终于吹起来了！你看，整片山坡的花都开了，快乘着上升气流滑翔看看！', 5.5);
    };

    const activateChime = (node: ChimeNode) => {
      if (node.activated) return;
      node.activated = true;
      windBoost = Math.min(2.4, windBoost + 0.72);
      targetWindAngle = node.windBearing;

      const mat = node.glow.material as THREE.MeshStandardMaterial;
      mat.color.setHex(ctx.palette.lampWarm);
      mat.emissive.setHex(ctx.palette.lampWarm);
      mat.emissiveIntensity = 1.5;

      ctx.audio.playChime(node.step);
      ctx.setInteractableEnabled(node.id, false);

      const litCount = chimes.filter((c) => c.activated).length;
      ctx.hud.showToast(`敲响了「${node.name}」（${litCount}/${chimes.length}）· 风向已转向`);
      if (litCount === 1) {
        companion.say('听到了吗？风向转了，风车机舱也在迎风转动，顺着上升气流滑去下一处吧！', 4.8);
      } else if (litCount === 2) {
        companion.say('还差风车塔下最后一座风铃啦！', 4.2);
      }

      syncObjectivesAndLead();
      if (litCount === chimes.length) {
        awakenPlateau();
      }
    };

    for (const item of chimeSpecs) {
      const y = plateauHeight(item.x, item.z);
      const lantern = ctx.assets.createStoneLantern({ lit: false });
      lantern.group.position.set(item.x, y, item.z);
      root.add(lantern.group);

      const node: ChimeNode = {
        id: item.id,
        name: item.name,
        pos: new THREE.Vector3(item.x, y + 1.2, item.z),
        glow: lantern.glow,
        activated: false,
        step: item.step,
        windBearing: item.windBearing
      };
      chimes.push(node);

      ctx.registerInteractable({
        id: item.id,
        label: `敲响 ${item.name}`,
        object: lantern.group,
        radius: 4.5,
        onInteract: () => activateChime(node)
      });
    }

    const triggerGustWind = () => {
      gustCount++;
      windBoost = Math.min(2.8, windBoost + 1.05);
      targetWindAngle += 0.68;
      ctx.audio.playChime(3);
      ctx.hud.showToast('一阵海风转向拂过草坡，上升气流增强了！');
      companion.say('哇，风向变了，头发都被吹乱了啦！', 3.2);
    };

    // Custom toy action button (preserving exact ID and hotkey)
    ctx.hud.setCustomActions([
      {
        id: 'gust_wind',
        label: '吹一阵海风 (G)',
        hotkey: 'KeyG',
        onClick: triggerGustWind
      }
    ]);

    ctx.hud.setHint(
      'WASD 漫步 · 跳起后长按 [Space] 滑翔乘上升气流 · [E] 敲响风铃 · [G] 吹海风转向 · [V] 上帝视角 · [P] 拍照'
    );
    ctx.audio.startAmbience('wind');
    syncObjectivesAndLead();
    companion.say('前面那座大风车好醒目呀，先跟我去看看草坡上的风铃吧！', 5.0);

    const sampleThermalLift = (x: number, z: number): number => {
      let lift = 0;
      for (const spec of UPDRAFT_SPECS) {
        const d = Math.hypot(x - spec.x, z - spec.z);
        if (d < spec.radius * 1.45) {
          const factor = 1 - d / (spec.radius * 1.45);
          lift = Math.max(lift, factor * spec.liftSpeed * 0.55);
        }
      }
      return lift;
    };

    const getCurrentWindSpeed = (): number => {
      const litCount = chimes.filter((c) => c.activated).length;
      return 4.4 + litCount * 2.2 + windBoost * 4.2;
    };

    return {
      update(dt, state) {
        const litCount = chimes.filter((c) => c.activated).length;

        // Smoothly steer 2D wind direction toward target bearing
        const angleStep = shortestAngleDelta(windAngle, targetWindAngle);
        windAngle += angleStep * Math.min(1, dt * 2.4);
        windDir.set(Math.cos(windAngle), Math.sin(windAngle));

        // Yaw windmill nacelle smoothly into the active wind vector (upwind = -windDir)
        const targetNacelleYaw = Math.atan2(-windDir.x, -windDir.y);
        nacelleYaw += shortestAngleDelta(nacelleYaw, targetNacelleYaw) * Math.min(1, dt * 1.9);
        nacellePivot.rotation.y = nacelleYaw;

        // Project wind vector onto rotor facing axis so spin responds to nacelle alignment
        const rotorFaceX = Math.sin(nacelleYaw);
        const rotorFaceZ = Math.cos(nacelleYaw);
        const windAlignment = THREE.MathUtils.clamp(
          -(rotorFaceX * windDir.x + rotorFaceZ * windDir.y),
          0.25,
          1.0
        );
        const baseSpin = (0.35 + litCount * 0.48 + windBoost * 0.62) * (0.45 + 0.55 * windAlignment);
        windmill.blades.rotation.z -= baseSpin * dt;
        windBoost = Math.max(0, windBoost - dt * 0.25);

        // Animate drifting cloud sea
        for (const c of clouds) {
          c.mesh.position.y = c.baseY + Math.sin(state.elapsed * 0.5 + c.speed * 20) * 0.35;
          c.mesh.rotation.y += c.speed * dt;
        }

        // Animate thermal updraft vortex rings
        const updraftSpeed = 1.6 + litCount * 0.35 + windBoost * 0.55;
        for (const uv of updraftVisuals) {
          for (let r = 0; r < uv.rings.length; r++) {
            const ring = uv.rings[r];
            const cycle = ((state.elapsed * updraftSpeed + r * 2.6) % uv.spec.height) / uv.spec.height;
            ring.position.y = uv.baseY + 0.4 + cycle * (uv.spec.height - 0.8);
            const scale = 0.72 + Math.sin(cycle * Math.PI) * 0.42;
            ring.scale.set(scale, scale, 1);
            ring.rotation.z = state.elapsed * (1.2 + r * 0.2);
          }
        }

        // Align and advect curved spline streamlines along the 2D wind vector, climbing through updrafts
        const windSpeed = getCurrentWindSpeed();
        const flowYaw = Math.atan2(windDir.x, windDir.y);
        for (const s of streamlines) {
          const p = s.mesh.position;
          p.x += windDir.x * windSpeed * s.speedFactor * dt;
          p.z += windDir.y * windSpeed * s.speedFactor * dt;

          const thermalLift = sampleThermalLift(p.x, p.z);
          const targetY =
            plateauHeight(p.x, p.z) +
            s.baseYOffset +
            Math.sin(state.elapsed * 2.1 + s.phase) * 0.45 +
            thermalLift * 1.1;
          p.y = THREE.MathUtils.lerp(p.y, targetY, Math.min(1, dt * 3.5));

          s.mesh.rotation.y = flowYaw;
          s.mesh.rotation.x = -THREE.MathUtils.clamp(thermalLift * 0.14, 0, 0.48);

          // Wrap smoothly across plateau bounds
          if (p.x > 24) p.x -= 48;
          if (p.x < -24) p.x += 48;
          if (p.z > 24) p.z -= 48;
          if (p.z < -24) p.z += 48;
        }

        // Advect wind particles along 2D wind vector and spiral up inside thermal updrafts
        const pArr = particleGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < particleCount; i++) {
          const idx = i * 3;
          let px = pArr[idx];
          let py = pArr[idx + 1];
          let pz = pArr[idx + 2];

          const thermalLift = sampleThermalLift(px, pz);
          px += (windDir.x * windSpeed * 0.85 + Math.cos(state.elapsed * 2.2 + particleSeeds[i]) * 0.6) * dt;
          pz += (windDir.y * windSpeed * 0.85 + Math.sin(state.elapsed * 2.2 + particleSeeds[i]) * 0.6) * dt;
          if (thermalLift > 0.05) {
            py += (thermalLift * 1.6 + 0.8) * dt;
          } else {
            const groundY = plateauHeight(px, pz) + 1.0 + (i % 6) * 0.95;
            py = THREE.MathUtils.lerp(py, groundY, Math.min(1, dt * 1.1));
          }

          if (px > 24) px -= 48;
          if (px < -24) px += 48;
          if (pz > 24) pz -= 48;
          if (pz < -24) pz += 48;
          if (py > 16) py = plateauHeight(px, pz) + 1.2;

          pArr[idx] = px;
          pArr[idx + 1] = py;
          pArr[idx + 2] = pz;
        }
        particleGeo.attributes.position.needsUpdate = true;

        for (const node of chimes) {
          node.glow.rotation.y += (node.activated ? 2.1 : 0.6) * dt;
        }
      },

      getStateSnapshot() {
        const speed = getCurrentWindSpeed();
        return {
          awakened,
          activatedChimes: chimes.filter((c) => c.activated).map((c) => c.id),
          companionState: companion.getState(),
          windVector: {
            x: Number((windDir.x * speed).toFixed(2)),
            z: Number((windDir.y * speed).toFixed(2)),
            angle: Number(windAngle.toFixed(3)),
            speed: Number(speed.toFixed(2))
          },
          nacelleYaw: Number(nacelleYaw.toFixed(3)),
          updraftCount: ctx.collision?.getCounts().updrafts ?? UPDRAFT_SPECS.length,
          gustCount
        };
      },

      runHeadlessSelfTest() {
        const steps: string[] = [];
        const initialAngle = targetWindAngle;
        triggerGustWind();
        const gustChangedBearing = Math.abs(targetWindAngle - initialAngle) > 0.1;
        steps.push(`Triggered gust_wind (bearing shifted: ${gustChangedBearing})`);

        for (const node of chimes) {
          activateChime(node);
          steps.push(`Activated ${node.id}`);
        }

        const updraftCount = ctx.collision?.getCounts().updrafts ?? 0;
        steps.push(`Verified ${updraftCount} active updraft columns`);

        return {
          passed: awakened && chimes.every((c) => c.activated) && gustChangedBearing && updraftCount >= 2,
          steps,
          details: {
            awakened,
            litCount: chimes.filter((c) => c.activated).length,
            gustChangedBearing,
            updraftCount,
            targetWindAngle: Number(targetWindAngle.toFixed(3))
          }
        };
      },

      dispose() {
        atmosphereHandle?.dispose();
        atmosphereHandle = null;
      }
    };
  }
};

export default d01WindPlateau;
