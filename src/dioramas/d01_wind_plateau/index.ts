import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import type { DioramaContext, DioramaInstance, DioramaModule } from '../../engine/types';
import blueprintData from './blueprint.json';

function plateauHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const hill = Math.exp(-((x + 2) * (x + 2) + (z + 6) * (z + 6)) / 130) * 3.2;
  const mound = Math.exp(-((x - 11) * (x - 11) + (z - 4) * (z - 4)) / 65) * 1.4;
  const rimDrop = r > 22 ? -((r - 22) * 0.45) : 0;
  return hill + mound + rimDrop;
}

const d01WindPlateau: DioramaModule = {
  meta: {
    id: 'd01_wind_plateau',
    title: 'D01 云海风车高原',
    subtitle: '风向视觉引导 × 三风铃共鸣 × 沉睡到唤醒的夏日花海',
    theme: '云海高原 / 声风共鸣',
    mechanics: ['视觉锚点导引', '风铃音阶共鸣', '沉睡→唤醒动态开花', 'AI 女主领路陪伴'],
    tags: ['3D', 'first-person', 'landmark', 'wind', 'sound', 'companion'],
    inspirations: ['A Short Hike (高差地标)', 'Journey (风带引导)', 'MiSide (近景陪伴)'],
    status: 'seed',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 17],
    spawnLookAt: [-2, 6, -6],
    boundsRadius: 23
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(plateauHeight);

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

    // Lighting — starts softly slumbering (cool lavender tint), warms on awaken
    const atmosphere = ctx.applyAtmosphere?.(
      {
        mood: 'daytime',
        skyZenith: 0x7cb8e4,
        skyHorizon: 0xdcebf7,
        skyGround: 0xaab4c8,
        fogColor: 0xdcebf7,
        fogDensity: 0.0068,
        sunColor: 0xfff3d4,
        sunIntensity: 1.35,
        sunPosition: [18, 28, 14],
        hemiSkyColor: 0xdcebf7,
        hemiGroundColor: 0x837aa6,
        hemiIntensity: 0.95
      },
      {
        shadowFrustumExtent: 28,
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
      }
    );

    // Terrain mesh (50m x 50m rolling hilltop)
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

    // Floating island underside & cloud sea
    const cliff = new THREE.Mesh(
      new THREE.ConeGeometry(27, 15, 16),
      ctx.materials.toon(ctx.palette.shadowSoft, { surface: 'stone' })
    );
    cliff.rotation.x = Math.PI;
    cliff.position.y = -8.5;
    root.add(cliff);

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

    // Iconic Windmill Landmark (visible immediately from spawn)
    const windmill = ctx.assets.createWindmill({ height: 11.5 });
    windmill.group.position.set(-2, plateauHeight(-2, -6) - 0.15, -6);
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
      const angle = i * 2.39996; // Golden angle distribution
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

    // Wind ribbons drifting across the plateau
    const ribbons: THREE.Mesh[] = [];
    const ribbonMat = ctx.materials.toon(0xffffff, { transparent: true, opacity: 0.45 });
    for (let i = 0; i < 14; i++) {
      const rMesh = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.06, 0.14), ribbonMat);
      rMesh.position.set(-20 + i * 3.1, 3.4 + (i % 4) * 1.1, -14 + ((i * 7) % 28));
      root.add(rMesh);
      ribbons.push(rMesh);
    }

    // Three interactive Wind Chime Shrines
    interface ChimeNode {
      id: string;
      name: string;
      pos: THREE.Vector3;
      glow: THREE.Mesh;
      activated: boolean;
      step: number;
    }

    const chimeSpecs: Array<{ id: string; name: string; x: number; z: number; step: number }> = [
      { id: 'chime_meadow', name: '草坡风铃', x: -10.5, z: 3.5, step: 0 },
      { id: 'chime_ridge', name: '崖畔观测风铃', x: 11.2, z: 4.5, step: 2 },
      { id: 'chime_mill', name: '风车塔下主风铃', x: -2.0, z: -2.2, step: 4 }
    ];

    const chimes: ChimeNode[] = [];
    let windBoost = 0;
    let awakened = false;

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
      windBoost = 1.6;
      ctx.audio.playAwakenChord();
      ctx.scene.background = new THREE.Color(ctx.palette.summerSky);
      if (ctx.scene.fog instanceof THREE.FogExp2) {
        ctx.scene.fog.color.setHex(ctx.palette.skyZenith);
        ctx.scene.fog.density = 0.0055;
      } else {
        ctx.scene.fog = new THREE.FogExp2(ctx.palette.skyZenith, 0.0055);
      }
      grassMat.color.setHex(0x6fb57d);
      if (atmosphere) {
        atmosphere.sunLight.intensity = 1.75;
        atmosphere.hemiLight.intensity = 1.2;
      }

      for (const bud of flowerBuds) {
        bud.scale.setScalar(2.35);
        const mat = bud.material as THREE.MeshToonMaterial;
        mat.color.setHex((bud.userData.targetColor as number) ?? ctx.palette.coralSoft);
      }

      ctx.hud.setStatusBadge('高原已唤醒 · 夏风满坡');
      ctx.hud.showToast('三座风铃全部共鸣！云海风车高原苏醒了', 4500);
      companion.say('风终于吹起来了！你看，整片山坡的花都开了！', 5.5);
    };

    const activateChime = (node: ChimeNode) => {
      if (node.activated) return;
      node.activated = true;
      windBoost = Math.min(2.2, windBoost + 0.65);
      const mat = node.glow.material as THREE.MeshStandardMaterial;
      mat.color.setHex(ctx.palette.lampWarm);
      mat.emissive.setHex(ctx.palette.lampWarm);
      mat.emissiveIntensity = 1.5;

      ctx.audio.playChime(node.step);
      ctx.setInteractableEnabled(node.id, false);

      const litCount = chimes.filter((c) => c.activated).length;
      ctx.hud.showToast(`敲响了「${node.name}」（${litCount}/${chimes.length}）`);
      if (litCount === 1) {
        companion.say('听到了吗？风车开始转得更快了，我们去下一处看看吧！', 4.5);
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
        step: item.step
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

    // Custom toy action button
    ctx.hud.setCustomActions([
      {
        id: 'gust_wind',
        label: '吹一阵海风 (G)',
        hotkey: 'KeyG',
        onClick: () => {
          windBoost = Math.min(2.6, windBoost + 0.9);
          ctx.audio.playChime(3);
          ctx.hud.showToast('一阵温暖的海风拂过草坡');
          companion.say('哇，头发被吹乱了啦！', 3.2);
        }
      }
    ]);

    ctx.hud.setHint('WASD 漫步 · 拖拽/IJKL/视角按钮转视角 · [E] 敲响风铃 · [V] 切换上帝视角 · [P] 拍照');
    ctx.audio.startAmbience('wind');
    syncObjectivesAndLead();
    companion.say('前面那座大风车好醒目呀，先跟我去看看草坡上的风铃吧！', 5.0);

    return {
      update(dt, state) {
        const litCount = chimes.filter((c) => c.activated).length;
        const baseSpin = 0.25 + litCount * 0.48 + windBoost * 0.55;
        windmill.blades.rotation.z -= baseSpin * dt;
        windBoost = Math.max(0, windBoost - dt * 0.25);

        for (const c of clouds) {
          c.mesh.position.y = c.baseY + Math.sin(state.elapsed * 0.5 + c.speed * 20) * 0.35;
          c.mesh.rotation.y += c.speed * dt;
        }

        const windSpeed = 4.2 + litCount * 2.4 + windBoost * 4.5;
        for (const r of ribbons) {
          r.position.x += windSpeed * dt;
          r.position.y += Math.sin(state.elapsed * 2.5 + r.position.z) * dt * 0.35;
          if (r.position.x > 24) {
            r.position.x = -24;
          }
        }

        for (const node of chimes) {
          node.glow.rotation.y += (node.activated ? 2.1 : 0.6) * dt;
        }
      },

      getStateSnapshot() {
        return {
          awakened,
          activatedChimes: chimes.filter((c) => c.activated).map((c) => c.id),
          companionState: companion.getState()
        };
      },

      runHeadlessSelfTest() {
        const steps: string[] = [];
        for (const node of chimes) {
          activateChime(node);
          steps.push(`Activated ${node.id}`);
        }
        return {
          passed: awakened && chimes.every((c) => c.activated),
          steps,
          details: { awakened, litCount: chimes.filter((c) => c.activated).length }
        };
      },

      dispose() {
        atmosphere?.dispose();
      }
    };
  }
};

export default d01WindPlateau;
