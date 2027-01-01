import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import {
  CompanionWaypointRouter,
  evaluateDirectionalCone,
  type ConeTargetSpec
} from '../../engine/coop-mechanics';
import { disposeObjectTree } from '../../engine/palette';
import type {
  ActiveToolUseInfo,
  CompanionCommandInfo,
  CustomActionButton,
  DioramaContext,
  DioramaInstance,
  DioramaModule,
  RuntimeState,
  SelfTestResult
} from '../../engine/types';
import blueprintData from './blueprint.json';

const FEST_COLORS = {
  lanternWarm: 0xffb347,
  lanternRed: 0xe85d4a,
  sparkGold: 0xffe07a,
  fireflyLime: 0xb8ff7a,
  pondCyan: 0x2d6d82,
  stoneDark: 0x525766,
  stonePath: 0x7c7b82,
  timberWarm: 0x7d4c32,
  fireworkCoral: 0xff6f8e,
  fireworkGold: 0xffda6b,
  fireworkSky: 0x76d6ff
} as const;

const SPARK_HALF_ANGLE_RAD = THREE.MathUtils.degToRad(28);
const SPARK_MAX_RANGE = 22;

export interface D16DebugHandle {
  setAimOverride: (origin: THREE.Vector3, direction: THREE.Vector3) => void;
  clearAimOverride: () => void;
  fireSparkBaton: () => void;
  triggerCompanionCommand: () => void;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
}

const terrainHeight = (x: number, z: number): number => {
  if (Math.abs(x) > 16) return 0.0;
  // Tier 3 Upper Bon-Dance Plaza (z <= -22)
  if (z <= -22) return 6.0;
  // Slope 2 -> 3 (-22 < z < -14)
  if (z < -14 && z > -22) {
    const t = THREE.MathUtils.clamp((-14 - z) / 8, 0, 1);
    return 3.0 + t * 3.0;
  }
  // Tier 2 Night-Market Stall Street (-14 <= z <= 6)
  if (z <= 6 && z >= -14) return 3.0;
  // Slope 1 -> 2 (6 < z < 14)
  if (z < 14 && z > 6) {
    const t = THREE.MathUtils.clamp((14 - z) / 8, 0, 1);
    return t * 3.0;
  }
  // Tier 1 Shrine Foot & Torii Entrance (z >= 14)
  return 0.0;
};

const blueprint = blueprintData as unknown as DioramaBlueprint;

export const d16SummerFestivalCoop: DioramaModule = {
  meta: {
    id: 'd16_summer_festival_coop',
    title: 'D16 · 夏夜祭典山道双人协同（Summer Festival Co-op）',
    subtitle: '主角挥动提灯火花棒点燃太鼓、池影萤火与祈愿天灯，[F] 指挥 AI 同伴占位联动摊位机括并登上盆舞高台绽放夏夜烟火。',
    theme: '夏夜祭典 · 双人协同',
    mechanics: ['提灯火花棒', '太鼓共鸣', '金鱼池折光', '天灯放飞', '盆舞烟火', '双人协同'],
    tags: ['co-op', 'festival', 'summer', 'night-market', 'expansion-assets'],
    inspirations: ['It Takes Two', 'Spirited Away', 'Summer Wars'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 26],
    spawnLookAt: [0, 2.2, 16],
    boundsRadius: 46
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);

    const atmosphere = ctx.applyAtmosphere?.('twilight', {
      shadowFrustumExtent: 46,
      practicalLights: [
        { position: [0, 4.2, 18], color: FEST_COLORS.lanternWarm, intensity: 2.0, distance: 18 },
        { position: [0, 6.2, -4], color: FEST_COLORS.lanternRed, intensity: 2.2, distance: 20 },
        { position: [0, 10.5, -28], color: FEST_COLORS.sparkGold, intensity: 2.4, distance: 22 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    // Apply 100% local Godot expansion blueprint (hero-override walkthrough torii & lantern gates)
    const skipGateIds = ['d16_entry_torii', 'd16_entry_lantern_gate'];
    ctx.applyBlueprint(blueprint, skipGateIds, {
      autoCollide: true,
      excludeCollisionIds: [
        ...skipGateIds,
        'd16_toro_pair_south',
        'd16_string_banners_mid',
        'd16_beat4_bon_stage',
        'd16_firefly_swarm_tier2'
      ]
    });

    // Hero Open-Center Walkthrough Torii Gate (z = 20) & Lantern Pillar Gate (z = 16)
    const toriiMat = ctx.materials.toon(FEST_COLORS.lanternRed, { surface: 'timber' });
    const toriiGroup = new THREE.Group();
    toriiGroup.position.set(0, 0, 20);
    for (const sx of [-2.1, 2.1]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 4.4, 10), toriiMat);
      pillar.position.set(sx, 2.2, 0);
      pillar.castShadow = true;
      toriiGroup.add(pillar);
    }
    const kasagi = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.34, 0.65), toriiMat);
    kasagi.position.set(0, 4.45, 0);
    kasagi.castShadow = true;
    toriiGroup.add(kasagi);
    const nuki = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.22, 0.35), toriiMat);
    nuki.position.set(0, 3.65, 0);
    toriiGroup.add(nuki);
    root.add(toriiGroup);

    const lanternGateGroup = new THREE.Group();
    lanternGateGroup.position.set(0, 0, 16);
    const lanternPostMat = ctx.materials.toon(FEST_COLORS.timberWarm, { surface: 'timber' });
    const lanternGlowMat = ctx.materials.glow(FEST_COLORS.lanternWarm, 1.35);
    for (const sx of [-2.2, 2.2]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 4.0, 0.32), lanternPostMat);
      post.position.set(sx, 2.0, 0);
      post.castShadow = true;
      lanternGateGroup.add(post);
    }
    const gateBeam = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.24, 0.34), lanternPostMat);
    gateBeam.position.set(0, 3.9, 0);
    lanternGateGroup.add(gateBeam);
    for (const lx of [-1.4, 0, 1.4]) {
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), lanternGlowMat);
      lantern.position.set(lx, 3.35, 0);
      lanternGateGroup.add(lantern);
    }
    root.add(lanternGateGroup);

    // === Stepped Mountain Shrine Terraces & Walkable Slopes ===
    const terraceMat = ctx.materials.matte(FEST_COLORS.stoneDark, { surface: 'stone' });
    const pathMat = ctx.materials.matte(FEST_COLORS.stonePath, { surface: 'stone' });
    const woodMat = ctx.materials.toon(FEST_COLORS.timberWarm, { surface: 'timber' });
    const pondMat = ctx.materials.water(FEST_COLORS.pondCyan, 0.88, { surface: 'water' });

    const addTerrace = (
      id: string,
      cx: number,
      cz: number,
      w: number,
      topY: number,
      d: number,
      mat: THREE.Material
    ) => {
      const h = topY + 1.4;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(cx, topY - h / 2, cz);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      root.add(mesh);
      ctx.collision?.addWalkable({
        id,
        kind: 'box',
        center: [cx, topY - h, cz],
        size: [w, h, d]
      });
    };

    // Tier 1 Shrine Foot Plaza (Y = 0, z in [14, 30])
    addTerrace('d16_walk_tier1', 0, 22, 26, 0.0, 16, terraceMat);
    // Tier 2 Night-Market Stall Street (Y = 3, z in [-14, 6])
    addTerrace('d16_walk_tier2', 0, -4, 24, 3.0, 20, terraceMat);
    // Tier 3 Upper Bon-Dance Plaza (Y = 6, z in [-36, -22])
    addTerrace('d16_walk_tier3', 0, -29, 26, 6.0, 14, terraceMat);

    // Visual & walkable stone stair slopes (6m wide central festival path)
    const addSlopeStairs = (id: string, zStart: number, zEnd: number, yLow: number, yHigh: number) => {
      const depth = Math.abs(zEnd - zStart);
      const height = yHigh - yLow;
      const cz = (zStart + zEnd) / 2;
      const stepsCount = 6;
      for (let i = 0; i < stepsCount; i++) {
        const stepH = (height / stepsCount) * (i + 1);
        const stepZ = zStart - (depth / stepsCount) * (i + 0.5);
        const stepMesh = new THREE.Mesh(
          new THREE.BoxGeometry(6.4, stepH + 0.8, depth / stepsCount + 0.08),
          pathMat
        );
        stepMesh.position.set(0, yLow + (stepH - 0.8) / 2, stepZ);
        stepMesh.receiveShadow = true;
        stepMesh.castShadow = true;
        root.add(stepMesh);
      }
      ctx.collision?.addWalkable({
        id,
        kind: 'stairs',
        center: [0, yLow, cz],
        size: [6.4, height, depth],
        rampAxis: '-z'
      });
    };

    addSlopeStairs('d16_walk_slope1', 14, 6, 0.0, 3.0);
    addSlopeStairs('d16_walk_slope2', -14, -22, 3.0, 6.0);

    // Koi & Goldfish Reflection Pond on Tier 2 west side
    const pondMesh = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.14, 5.2), pondMat);
    pondMesh.position.set(-4.0, 3.05, -2.0);
    root.add(pondMesh);

    // === Dynamic Co-op Visual Accents & Gates ===
    // Beat 1 Lantern Rope Barrier at z = 14 (blocks Tier 1 -> Tier 2 until Taiko Beat 1 completes)
    const gate1Group = new THREE.Group();
    gate1Group.position.set(0, 0, 14);
    root.add(gate1Group);
    const gate1BarMat = ctx.materials.glow(FEST_COLORS.lanternRed, 0.9);
    const gate1Bar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 6.0, 10), gate1BarMat);
    gate1Bar.rotation.z = Math.PI / 2;
    gate1Bar.position.set(0, 1.35, 0);
    gate1Group.add(gate1Bar);
    ctx.collision?.addBlocker({
      id: 'd16_beat1_gate_blocker',
      center: [0, 0, 14],
      size: [6.4, 2.8, 0.6]
    });

    // Beat 1 Taiko Resonance Beacon
    const taikoBeaconMat = ctx.materials.glow(FEST_COLORS.lanternWarm, 0.55);
    const taikoBeacon = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.07, 8, 16), taikoBeaconMat);
    taikoBeacon.rotation.x = Math.PI / 2;
    taikoBeacon.position.set(4, 1.7, 18);
    root.add(taikoBeacon);

    // Beat 2 Firefly Glow Trail (awakens across Tier 2 pond & stall avenue)
    const fireflyGroup = new THREE.Group();
    root.add(fireflyGroup);
    const fireflyMat = ctx.materials.glow(FEST_COLORS.fireflyLime, 1.2);
    const fireflyOrbs: THREE.Mesh[] = [];
    for (let i = 0; i < 10; i++) {
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), fireflyMat);
      orb.position.set(-3.6 + (i % 5) * 1.8, 3.9 + (i % 3) * 0.4, -1.5 - i * 0.6);
      orb.visible = false;
      fireflyGroup.add(orb);
      fireflyOrbs.push(orb);
    }

    // Beat 3 Sky Lantern Flock & Upper Stair Barrier (z = -14)
    const gate3BarMat = ctx.materials.glow(FEST_COLORS.lanternWarm, 0.85);
    const gate3Bar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 6.0, 10), gate3BarMat);
    gate3Bar.rotation.z = Math.PI / 2;
    gate3Bar.position.set(0, 4.35, -14);
    root.add(gate3Bar);
    ctx.collision?.addBlocker({
      id: 'd16_beat3_gate_blocker',
      center: [0, 3.0, -14],
      size: [6.4, 2.8, 0.6]
    });

    const skyLanternGroup = new THREE.Group();
    root.add(skyLanternGroup);
    const skyLanternMat = ctx.materials.glow(FEST_COLORS.sparkGold, 1.15);
    const skyLanterns: { mesh: THREE.Mesh; baseX: number; baseZ: number; speed: number; phase: number }[] = [];
    for (let i = 0; i < 8; i++) {
      const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.18, 0.48, 8), skyLanternMat);
      const bx = -4.5 + i * 1.3;
      const bz = -8.5 - (i % 3) * 1.8;
      lantern.position.set(bx, 5.0, bz);
      lantern.visible = false;
      skyLanternGroup.add(lantern);
      skyLanterns.push({ mesh: lantern, baseX: bx, baseZ: bz, speed: 0.7 + (i % 3) * 0.25, phase: i * 0.9 });
    }

    // Beat 4 Bon-Stage Crown & Multi-Burst Summer Fireworks Finale
    const stageCrownMat = ctx.materials.glow(FEST_COLORS.sparkGold, 0.7);
    const stageCrown = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.09, 8, 16), stageCrownMat);
    stageCrown.rotation.x = Math.PI / 2;
    stageCrown.position.set(0, 9.2, -28);
    root.add(stageCrown);

    const fireworksGroup = new THREE.Group();
    fireworksGroup.position.set(0, 14.5, -34);
    fireworksGroup.visible = false;
    root.add(fireworksGroup);
    const fwColors = [FEST_COLORS.fireworkCoral, FEST_COLORS.fireworkGold, FEST_COLORS.fireworkSky];
    const fwClusters: THREE.Group[] = [];
    for (let c = 0; c < 3; c++) {
      const cluster = new THREE.Group();
      cluster.position.set((c - 1) * 7.5, (c % 2) * 2.4, -c * 1.5);
      const burstMat = ctx.materials.glow(fwColors[c], 1.5);
      for (let s = 0; s < 10; s++) {
        const angle = (s / 10) * Math.PI * 2;
        const spark = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), burstMat);
        spark.position.set(Math.cos(angle) * 2.2, Math.sin(angle) * 2.2, Math.sin(angle * 2) * 0.7);
        cluster.add(spark);
      }
      fireworksGroup.add(cluster);
      fwClusters.push(cluster);
    }

    // Player Lantern-Spark Baton Arc Visual
    const sparkArcMat = new THREE.MeshBasicMaterial({
      color: FEST_COLORS.sparkGold,
      transparent: true,
      opacity: 0.42,
      wireframe: true
    });
    const sparkArcMesh = new THREE.Mesh(new THREE.ConeGeometry(1.4, 9.0, 12, 1, true), sparkArcMat);
    sparkArcMesh.rotation.x = Math.PI / 2;
    sparkArcMesh.visible = false;
    root.add(sparkArcMesh);

    // Companion Lever Pads (visual markers for [F] rally stations)
    const addRallyPad = (x: number, y: number, z: number): THREE.Mesh => {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.75, 0.14, 12), woodMat);
      pad.position.set(x, y + 0.07, z);
      root.add(pad);
      return pad;
    };
    const padBeat1 = addRallyPad(2.2, 0.0, 18.0);
    const padBeat2 = addRallyPad(-2.4, 3.0, -2.0);
    const padBeat3 = addRallyPad(2.8, 3.0, -8.0);
    const padBeat4 = addRallyPad(0.0, 6.0, -25.0);

    // === AI Companion & Waypoint Router ===
    const companion = ctx.createCompanion([2.0, 0, 24.5]);
    const router = new CompanionWaypointRouter(companion);

    // === Co-op State ===
    let simTime = 0;
    let sparkFlashTimer = 0;
    let activeToolFireCount = 0;
    let companionCmdCount = 0;

    let companionAtTaikoLever = false;
    let beat1Complete = false;

    let companionAtPondMirror = false;
    let beat2Complete = false;

    let companionAtYataiLever = false;
    let beat3Complete = false;

    let companionAtBonStage = false;
    let finaleAwakened = false;

    let lastHitIds: string[] = [];
    let aimOverride: { origin: THREE.Vector3; direction: THREE.Vector3 } | null = null;

    const refreshHud = () => {
      ctx.hud.setObjectives([
        { id: 'd16_b1', label: '1. [F] 指挥同伴稳住太鼓拉杆 + 左键/[Q] 火花棒敲响山脚太鼓', done: beat1Complete },
        { id: 'd16_b2', label: '2. [F] 指挥同伴举起金鱼池折光扇 + 点亮池面萤火光带', done: beat2Complete },
        { id: 'd16_b3', label: '3. [F] 指挥同伴牵引屋台风索 + 点燃套圈与屋台天灯群', done: beat3Complete },
        { id: 'd16_b4', label: '4. [F] 指挥同伴登上盆舞高台 + 火花棒点燃盛夏烟火冠', done: finaleAwakened }
      ]);

      const completedCount =
        (beat1Complete ? 1 : 0) +
        (beat2Complete ? 1 : 0) +
        (beat3Complete ? 1 : 0) +
        (finaleAwakened ? 1 : 0);
      ctx.hud.setStatusBadge(`夏夜祭典协同 · ${completedCount}/4`);

      const actions: CustomActionButton[] = [
        {
          id: 'd16_spark_baton',
          label: '挥动提灯火花棒 [Q]',
          active: sparkFlashTimer > 0,
          onClick: () => triggerSparkBaton()
        },
        {
          id: 'd16_companion_rally',
          label: '指挥同伴占位 [F]',
          active: router.isRouting(),
          onClick: () => issueCompanionCommand()
        }
      ];
      ctx.hud.setCustomActions(actions);
      syncCommandTargets();
    };

    const completeBeat1 = () => {
      if (beat1Complete) return;
      beat1Complete = true;
      gate1Group.visible = false;
      ctx.collision?.setBlockerEnabled('d16_beat1_gate_blocker', false);
      taikoBeaconMat.emissiveIntensity = 1.6;
      ctx.audio.playAwakenChord();
      ctx.hud.showToast('咚——！太鼓共鸣响彻山道，夜市提灯结界已开启！');
      companion.say('太棒了！提灯路打开了，快去二层捞金鱼摊和萤火虫池吧！');
      refreshHud();
    };

    const completeBeat2 = () => {
      if (beat2Complete) return;
      beat2Complete = true;
      for (const orb of fireflyOrbs) orb.visible = true;
      ctx.audio.playChime(2);
      ctx.hud.showToast('金鱼池灯影折射成功，夏夜萤火虫光带苏醒了！');
      companion.say('好多萤火虫飞起来了！前面就是套圈摊和屋台天灯架！');
      refreshHud();
    };

    const completeBeat3 = () => {
      if (beat3Complete) return;
      beat3Complete = true;
      gate3Bar.visible = false;
      ctx.collision?.setBlockerEnabled('d16_beat3_gate_blocker', false);
      for (const l of skyLanterns) l.mesh.visible = true;
      ctx.audio.playChime(4);
      ctx.hud.showToast('祈愿天灯齐放升空，通往盆舞高台的石阶已解锁！');
      companion.say('天灯全都飞上去了！我们快去三层盆舞高台看压轴烟火吧！');
      refreshHud();
    };

    const completeBeat4 = () => {
      if (finaleAwakened) return;
      finaleAwakened = true;
      fireworksGroup.visible = true;
      stageCrownMat.emissiveIntensity = 1.8;
      companion.setState('celebrate');
      ctx.audio.playAwakenChord();
      ctx.hud.showToast('盛夏祭典高潮！盆舞高台点亮，夜空烟火齐放！');
      companion.say('夏夜烟火盛开啦！这就是最棒的祭典回忆！');
      refreshHud();
    };

    const dispatchTaikoLever = () => {
      router.setRoute(
        [
          {
            id: 'd16_wp_taiko',
            position: new THREE.Vector3(2.2, 0.0, 18.0),
            toleranceM: 1.0,
            speech: '收到！我去稳住太鼓共鸣拉杆，你快用火花棒点亮太鼓！',
            onArrive: () => {
              companionAtTaikoLever = true;
              ctx.hud.showToast('同伴已稳住太鼓拉杆，挥动火花棒 [Q]/左键 或按 [E] 敲响太鼓！');
            }
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchPondMirror = () => {
      router.setRoute(
        [
          {
            id: 'd16_wp_slope1',
            position: new THREE.Vector3(0.0, 3.0, 5.0),
            toleranceM: 1.2
          },
          {
            id: 'd16_wp_pond',
            position: new THREE.Vector3(-2.4, 3.0, -2.0),
            toleranceM: 1.1,
            speech: '我去金鱼池边举起折光扇，准备接住你的提灯火花！',
            onArrive: () => {
              companionAtPondMirror = true;
              ctx.hud.showToast('同伴已举起池畔折光扇，朝捞金鱼池挥动火花棒或按 [E] 点亮！');
            }
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchYataiLever = () => {
      router.setRoute(
        [
          {
            id: 'd16_wp_yatai',
            position: new THREE.Vector3(2.8, 3.0, -8.0),
            toleranceM: 1.1,
            speech: '我来拉紧屋台放飞风索，你点燃天灯环吧！',
            onArrive: () => {
              companionAtYataiLever = true;
              ctx.hud.showToast('同伴已拉紧屋台风索，挥动火花棒或按 [E] 放飞天灯！');
            }
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchBonStage = () => {
      router.setRoute(
        [
          {
            id: 'd16_wp_slope2',
            position: new THREE.Vector3(0.0, 6.0, -22.5),
            toleranceM: 1.2
          },
          {
            id: 'd16_wp_bon_stage',
            position: new THREE.Vector3(0.0, 6.0, -25.0),
            toleranceM: 1.2,
            speech: '我登上盆舞高台就位啦！点亮烟火灯冠吧！',
            onArrive: () => {
              companionAtBonStage = true;
              ctx.hud.showToast('同伴已在盆舞高台就位，朝高台挥动火花棒或按 [E] 开启烟火终章！');
            }
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchTargetById = (targetId: string): boolean => {
      if (targetId === 'd16_cmd_taiko' && !beat1Complete) {
        dispatchTaikoLever();
        return true;
      }
      if (targetId === 'd16_cmd_pond' && beat1Complete && !beat2Complete) {
        dispatchPondMirror();
        return true;
      }
      if (targetId === 'd16_cmd_yatai' && beat2Complete && !beat3Complete) {
        dispatchYataiLever();
        return true;
      }
      if (targetId === 'd16_cmd_bon_stage' && beat3Complete && !finaleAwakened) {
        dispatchBonStage();
        return true;
      }
      return false;
    };

    const issueCompanionCommand = (info?: CompanionCommandInfo) => {
      companionCmdCount++;
      if (ctx.audio.playCommandDispatch) {
        ctx.audio.playCommandDispatch();
      } else {
        ctx.audio.playInteract();
      }

      const aimedId = info?.targetId ?? ctx.getHoveredCommandTarget?.()?.id ?? null;
      if (aimedId && dispatchTargetById(aimedId)) {
        refreshHud();
        return;
      }

      if (!beat1Complete) {
        dispatchTaikoLever();
      } else if (!beat2Complete) {
        dispatchPondMirror();
      } else if (!beat3Complete) {
        dispatchYataiLever();
      } else if (!finaleAwakened) {
        dispatchBonStage();
      } else {
        companion.say('夏夜烟火还在绽放，一起沿着山道拍照留念吧！');
      }
      refreshHud();
    };

    const evaluateSparkTargets = (origin: THREE.Vector3, direction: THREE.Vector3) => {
      const targets: ConeTargetSpec[] = [
        { id: 'taiko', position: new THREE.Vector3(4, 1.2, 18), radius: 1.8, enabled: !beat1Complete },
        { id: 'pond', position: new THREE.Vector3(-4.5, 3.8, -2), radius: 2.2, enabled: beat1Complete && !beat2Complete },
        { id: 'yatai', position: new THREE.Vector3(5.5, 4.2, -8), radius: 2.4, enabled: beat2Complete && !beat3Complete },
        { id: 'bon_stage', position: new THREE.Vector3(0, 7.8, -28), radius: 3.4, enabled: beat3Complete && !finaleAwakened }
      ];

      const res = evaluateDirectionalCone(
        {
          origin,
          direction,
          halfAngleRad: SPARK_HALF_ANGLE_RAD,
          maxRange: SPARK_MAX_RANGE
        },
        targets
      );
      lastHitIds = Array.from(res.hitIds).sort();

      if (res.hitIds.has('taiko') && companionAtTaikoLever) {
        completeBeat1();
      } else if (res.hitIds.has('taiko') && !companionAtTaikoLever) {
        ctx.hud.showToast('先按 [F] 指挥同伴稳住太鼓拉杆，再挥动火花棒！');
      }

      if (res.hitIds.has('pond') && companionAtPondMirror) {
        completeBeat2();
      } else if (res.hitIds.has('pond') && !companionAtPondMirror) {
        ctx.hud.showToast('先按 [F] 让同伴到金鱼池畔举起折光扇！');
      }

      if (res.hitIds.has('yatai') && companionAtYataiLever) {
        completeBeat3();
      } else if (res.hitIds.has('yatai') && !companionAtYataiLever) {
        ctx.hud.showToast('先按 [F] 让同伴拉紧屋台放飞风索！');
      }

      if (res.hitIds.has('bon_stage') && companionAtBonStage) {
        completeBeat4();
      } else if (res.hitIds.has('bon_stage') && !companionAtBonStage) {
        ctx.hud.showToast('先按 [F] 指挥同伴登上盆舞高台就位！');
      }
    };

    const triggerSparkBaton = (info?: ActiveToolUseInfo) => {
      activeToolFireCount++;
      sparkFlashTimer = 0.45;
      ctx.audio.playChime(1);

      const origin = aimOverride
        ? aimOverride.origin.clone()
        : info
          ? info.origin.clone()
          : ctx.camera.position.clone();
      const direction = aimOverride
        ? aimOverride.direction.clone()
        : info
          ? info.direction.clone()
          : new THREE.Vector3(0, 0, -1).applyQuaternion(ctx.camera.quaternion).normalize();

      sparkArcMesh.position.copy(origin).addScaledVector(direction, 4.6);
      sparkArcMesh.lookAt(origin.clone().addScaledVector(direction, 12));
      sparkArcMesh.visible = true;

      evaluateSparkTargets(origin, direction);
      refreshHud();
    };

    // Register static command targets once at setup (toggled via setCommandTargetEnabled on beat transitions)
    ctx.registerCommandTarget?.({
      id: 'd16_cmd_taiko',
      label: '山脚太鼓拉杆',
      actionVerb: '让同伴稳住太鼓拉杆',
      object: padBeat1,
      position: new THREE.Vector3(2.2, 0.9, 18.0),
      ringPosition: new THREE.Vector3(2.2, 0.0, 18.0),
      arrivalPoint: new THREE.Vector3(2.2, 0.0, 18.0),
      companionState: 'hold',
      radius: 2.2,
      ringRadius: 0.95,
      enabled: true
    });
    ctx.registerCommandTarget?.({
      id: 'd16_cmd_pond',
      label: '金鱼池折光座',
      actionVerb: '让同伴举起池畔折光扇',
      object: padBeat2,
      position: new THREE.Vector3(-2.4, 3.9, -2.0),
      ringPosition: new THREE.Vector3(-2.4, 3.0, -2.0),
      arrivalPoint: new THREE.Vector3(-2.4, 3.0, -2.0),
      companionState: 'hold_mirror',
      radius: 2.4,
      ringRadius: 0.95,
      enabled: false
    });
    ctx.registerCommandTarget?.({
      id: 'd16_cmd_yatai',
      label: '屋台风索桩',
      actionVerb: '让同伴拉紧屋台放飞风索',
      object: padBeat3,
      position: new THREE.Vector3(2.8, 3.9, -8.0),
      ringPosition: new THREE.Vector3(2.8, 3.0, -8.0),
      arrivalPoint: new THREE.Vector3(2.8, 3.0, -8.0),
      companionState: 'hold',
      radius: 2.4,
      ringRadius: 0.95,
      enabled: false
    });
    ctx.registerCommandTarget?.({
      id: 'd16_cmd_bon_stage',
      label: '盆舞高台',
      actionVerb: '让同伴登上盆舞高台就位',
      object: padBeat4,
      position: new THREE.Vector3(0.0, 6.9, -25.0),
      ringPosition: new THREE.Vector3(0.0, 6.0, -25.0),
      arrivalPoint: new THREE.Vector3(0.0, 6.0, -25.0),
      companionState: 'hold',
      radius: 2.8,
      ringRadius: 1.05,
      enabled: false
    });

    function syncCommandTargets(): void {
      ctx.setCommandTargetEnabled?.('d16_cmd_taiko', !beat1Complete);
      ctx.setCommandTargetEnabled?.('d16_cmd_pond', beat1Complete && !beat2Complete);
      ctx.setCommandTargetEnabled?.('d16_cmd_yatai', beat2Complete && !beat3Complete);
      ctx.setCommandTargetEnabled?.('d16_cmd_bon_stage', beat3Complete && !finaleAwakened);
    }

    ctx.audio.startAmbience('cicadas');

    // Wire native engine co-op callbacks
    const unsubTool = ctx.onActiveToolUse?.((info) => {
      triggerSparkBaton(info);
    });
    const unsubCompanion = ctx.onCompanionCommand?.((info) => {
      issueCompanionCommand(info);
    });

    // Register [E] interactables as gated completion triggers / explicit co-op assist dispatches
    ctx.registerInteractable({
      id: 'd16_interact_taiko',
      label: '敲响山脚太鼓（需同伴稳杆）',
      object: padBeat1,
      radius: 4.5,
      onInteract: () => {
        if (beat1Complete) return;
        if (companionAtTaikoLever) {
          completeBeat1();
        } else {
          dispatchTaikoLever();
          if (ctx.audio.playCommandDispatch) {
            ctx.audio.playCommandDispatch();
          } else {
            ctx.audio.playInteract();
          }
          ctx.hud.showToast('已派同伴前往稳住太鼓拉杆！等同伴就位后再按 [E] 或 [Q] 敲响太鼓。');
          refreshHud();
        }
      }
    });
    ctx.registerInteractable({
      id: 'd16_interact_pond',
      label: '点亮捞金鱼池萤火灯影',
      object: padBeat2,
      radius: 4.5,
      onInteract: () => {
        if (!beat1Complete) {
          ctx.hud.showToast('请先完成山脚太鼓协同，开启通往二层夜市的路！');
          return;
        }
        if (beat2Complete) return;
        if (companionAtPondMirror) {
          completeBeat2();
        } else {
          dispatchPondMirror();
          if (ctx.audio.playCommandDispatch) {
            ctx.audio.playCommandDispatch();
          } else {
            ctx.audio.playInteract();
          }
          ctx.hud.showToast('已派同伴前往金鱼池畔举起折光扇！就位后再按 [E] 或 [Q] 点亮萤火。');
          refreshHud();
        }
      }
    });
    ctx.registerInteractable({
      id: 'd16_interact_yatai',
      label: '放飞屋台与套圈天灯群',
      object: padBeat3,
      radius: 4.5,
      onInteract: () => {
        if (!beat2Complete) {
          ctx.hud.showToast('请先点亮金鱼池萤火光带！');
          return;
        }
        if (beat3Complete) return;
        if (companionAtYataiLever) {
          completeBeat3();
        } else {
          dispatchYataiLever();
          if (ctx.audio.playCommandDispatch) {
            ctx.audio.playCommandDispatch();
          } else {
            ctx.audio.playInteract();
          }
          ctx.hud.showToast('已派同伴拉紧屋台放飞风索！就位后再按 [E] 或 [Q] 放飞天灯。');
          refreshHud();
        }
      }
    });
    ctx.registerInteractable({
      id: 'd16_interact_bon_stage',
      label: '点燃盆舞高台盛夏烟火',
      object: padBeat4,
      radius: 5.0,
      onInteract: () => {
        if (!beat3Complete) {
          ctx.hud.showToast('请先放飞屋台天灯群，解锁盆舞高台！');
          return;
        }
        if (finaleAwakened) return;
        if (companionAtBonStage) {
          completeBeat4();
        } else {
          dispatchBonStage();
          if (ctx.audio.playCommandDispatch) {
            ctx.audio.playCommandDispatch();
          } else {
            ctx.audio.playInteract();
          }
          ctx.hud.showToast('已派同伴登上盆舞高台就位！就位后再按 [E] 或 [Q] 点燃盛夏烟火。');
          refreshHud();
        }
      }
    });

    ctx.hud.setHint('左键 / [Q] 挥动提灯火花棒 · [F] 指挥 AI 同伴占位联动 · [E] 摊位交互');
    refreshHud();

    const stepCore = (dt: number) => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      simTime += safeDt;

      if (sparkFlashTimer > 0) {
        sparkFlashTimer = Math.max(0, sparkFlashTimer - safeDt);
        sparkArcMesh.visible = sparkFlashTimer > 0;
      }

      taikoBeacon.rotation.z += safeDt * (beat1Complete ? 1.8 : 0.6);

      if (beat2Complete) {
        for (let i = 0; i < fireflyOrbs.length; i++) {
          const orb = fireflyOrbs[i];
          orb.position.y = 3.9 + Math.sin(simTime * 2.4 + i) * 0.32;
        }
      }

      if (beat3Complete) {
        for (const l of skyLanterns) {
          l.mesh.position.y = 5.0 + ((simTime * l.speed + l.phase) % 9.0);
          l.mesh.position.x = l.baseX + Math.sin(simTime * 0.8 + l.phase) * 0.45;
        }
      }

      if (finaleAwakened) {
        stageCrown.rotation.z += safeDt * 1.1;
        for (let i = 0; i < fwClusters.length; i++) {
          const pulse = 0.65 + 0.55 * Math.sin(simTime * 2.2 + i * 2.1);
          fwClusters[i].scale.setScalar(pulse);
          fwClusters[i].rotation.z += safeDt * 0.55;
        }
      }

      router.update();
    };

    const debugHandle: D16DebugHandle = {
      setAimOverride(origin, direction) {
        aimOverride = { origin: origin.clone(), direction: direction.clone().normalize() };
      },
      clearAimOverride() {
        aimOverride = null;
      },
      fireSparkBaton() {
        triggerSparkBaton();
      },
      triggerCompanionCommand() {
        issueCompanionCommand();
      },
      stepSimulation(dt, playerPos = new THREE.Vector3(0, 1.65, 26), playerForward = new THREE.Vector3(0, 0, -1)) {
        const st: RuntimeState = {
          elapsed: simTime,
          cameraMode: 'first-person',
          playerPosition: playerPos,
          playerForward,
          playerSpeed: 0,
          idleSeconds: 0
        };
        stepCore(dt);
        companion.update(dt, st);
      }
    };

    return {
      update(dt: number, _state: RuntimeState) {
        stepCore(dt);
      },

      getStateSnapshot() {
        return {
          companionAtTaikoLever,
          beat1Complete,
          companionAtPondMirror,
          beat2Complete,
          companionAtYataiLever,
          beat3Complete,
          companionAtBonStage,
          finaleAwakened,
          activeToolFireCount,
          companionCmdCount,
          lastHitIds,
          companionState: companion.getState(),
          _debug: debugHandle
        };
      },

      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];
        const stepFrames = (count: number, pos: THREE.Vector3) => {
          for (let i = 0; i < count; i++) {
            debugHandle.stepSimulation(1 / 30, pos, new THREE.Vector3(0, 0, -1));
          }
        };

        // Beat 1: Command companion to taiko lever, then fire lantern-spark baton at taiko drum
        debugHandle.triggerCompanionCommand();
        stepFrames(140, new THREE.Vector3(0, 1.65, 24));
        debugHandle.setAimOverride(
          new THREE.Vector3(0, 1.65, 22),
          new THREE.Vector3(4, 1.2, 18).sub(new THREE.Vector3(0, 1.65, 22)).normalize()
        );
        debugHandle.fireSparkBaton();
        stepFrames(4, new THREE.Vector3(0, 1.65, 22));
        steps.push(`beat1_taiko=${beat1Complete}`);

        // Beat 2: Command companion to goldfish pond reflector, then spark pond lantern
        debugHandle.triggerCompanionCommand();
        stepFrames(280, new THREE.Vector3(0, 4.65, 2));
        debugHandle.setAimOverride(
          new THREE.Vector3(0, 4.65, 2),
          new THREE.Vector3(-4.5, 3.8, -2).sub(new THREE.Vector3(0, 4.65, 2)).normalize()
        );
        debugHandle.fireSparkBaton();
        stepFrames(4, new THREE.Vector3(0, 4.65, 2));
        steps.push(`beat2_firefly_pond=${beat2Complete}`);

        // Beat 3: Command companion to yatai wind lever, then spark sky lanterns
        debugHandle.triggerCompanionCommand();
        stepFrames(180, new THREE.Vector3(0, 4.65, -4));
        debugHandle.setAimOverride(
          new THREE.Vector3(0, 4.65, -4),
          new THREE.Vector3(5.5, 4.2, -8).sub(new THREE.Vector3(0, 4.65, -4)).normalize()
        );
        debugHandle.fireSparkBaton();
        stepFrames(4, new THREE.Vector3(0, 4.65, -4));
        steps.push(`beat3_sky_lanterns=${beat3Complete}`);

        // Beat 4: Command companion onto bon-dance stage, then spark finale crown
        debugHandle.triggerCompanionCommand();
        stepFrames(300, new THREE.Vector3(0, 7.65, -22));
        debugHandle.setAimOverride(
          new THREE.Vector3(0, 7.65, -22),
          new THREE.Vector3(0, 7.8, -28).sub(new THREE.Vector3(0, 7.65, -22)).normalize()
        );
        debugHandle.fireSparkBaton();
        stepFrames(4, new THREE.Vector3(0, 7.65, -22));
        steps.push(`beat4_fireworks_finale=${finaleAwakened}`);

        debugHandle.clearAimOverride();

        const passed = beat1Complete && beat2Complete && beat3Complete && finaleAwakened;
        return {
          passed,
          steps,
          details: {
            companionAtTaikoLever,
            beat1Complete,
            companionAtPondMirror,
            beat2Complete,
            companionAtYataiLever,
            beat3Complete,
            companionAtBonStage,
            finaleAwakened
          }
        };
      },

      dispose() {
        unsubTool?.();
        unsubCompanion?.();
        router.cancel();
        ctx.hud.setCustomActions([]);
        atmosphere?.dispose();
        disposeObjectTree(root);
        ctx.scene.remove(root);
      }
    };
  }
};

export default d16SummerFestivalCoop;
