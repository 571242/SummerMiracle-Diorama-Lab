import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import { CompanionWaypointRouter } from '../../engine/coop-mechanics';
import { disposeObjectTree } from '../../engine/palette';
import type {
  CustomActionButton,
  DioramaContext,
  DioramaInstance,
  DioramaModule,
  SelfTestResult
} from '../../engine/types';
import blueprintData from './blueprint.json';

type TimelineEra = '1998' | 'ruin' | 'converged';

const STREET_COLORS = {
  asphalt1998: 0x676b74,
  asphaltRuin: 0x4b514c,
  awning1998: 0xe67e5e,
  shutterSteel: 0x7e8a96,
  ruinDebris: 0x7d7668,
  ruinMoss: 0x567a52,
  skywalkGold: 0xf4c772,
  chronoCyan: 0x7eeeff,
  convergenceRose: 0xff9ec4
} as const;

const terrainHeight = (x: number, z: number): number => {
  if (Math.abs(x) > 13 || z > 26 || z < -28) return -0.35;
  // North Rooftop & Starlight Plaza (Y=3, z <= -18)
  if (z <= -18) return 3.0;
  // Mid-North Rooftop Deck (Y=3, -12 <= z <= -6)
  if (z <= -6 && z >= -12) return 3.0;
  // Street Level (Y=0)
  return 0.0;
};

const blueprint = blueprintData as unknown as DioramaBlueprint;

export interface D13DebugHandle {
  toggleTimeline: () => void;
  commandCompanion: () => void;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
}

export const d13DualTimelineStreet: DioramaModule = {
  meta: {
    id: 'd13_dual_timeline_street',
    title: 'D13 · 时光回响旧商店街（1998 vs Ruin Dual-Timeline）',
    subtitle: '《泰坦陨落2 因果效应》式双时空无缝切换：按左键 / [Q] 一键在「盛夏 1998」与「废墟今夏」间穿梭，利用废墟塌陷雨棚爬上天台、切回 1998 走过完好空中连廊，与 AI 同伴在星光拱门完成时空重合！',
    theme: '海滨旧商店街 · 1998/废墟双时间线解谜',
    mechanics: ['一键双时空切换', '跨时空物理碰撞同步', '1998卷帘门与废墟捷径', '废墟塌棚爬梯×1998天桥', '星光拱门时空重合'],
    tags: ['co-op', 'dual-timeline', 'time-shift', 'shopping-street', 'memories', 'expansion-assets'],
    inspirations: ['Titanfall 2 Effect and Cause', 'Zelda Oracle of Ages', 'It Takes Two'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 22],
    spawnLookAt: [0, 2.0, 8],
    boundsRadius: 56
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);

    const atmosphere = ctx.applyAtmosphere?.('sunset', {
      shadowFrustumExtent: 56,
      practicalLights: [
        { position: [0, 3.6, 14], color: STREET_COLORS.skywalkGold, intensity: 1.9, distance: 20 },
        { position: [0, 4.8, -8], color: STREET_COLORS.chronoCyan, intensity: 2.0, distance: 22 },
        { position: [0, 6.2, -24], color: STREET_COLORS.convergenceRose, intensity: 2.4, distance: 24 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    ctx.applyBlueprint(blueprint, [], {
      autoCollide: true,
      excludeCollisionIds: ['d13_rusted_grate', 'd13_carousel_gazebo', 'd13_starlight_bench']
    });

    // === 54m Japanese Seaside Shopping Street Deck & Rooftops ===
    const streetMat = ctx.materials.matte(STREET_COLORS.asphalt1998, { surface: 'stone' });
    const roofMat = ctx.materials.matte(0xc9c2b6, { surface: 'stone' });

    const groundPlane = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), ctx.materials.matte(0x4c585c));
    groundPlane.rotation.x = -Math.PI / 2;
    groundPlane.position.set(0, -0.38, -2);
    groundPlane.receiveShadow = true;
    root.add(groundPlane);

    const addDeck = (id: string, cx: number, cz: number, w: number, topY: number, d: number, mat: THREE.Material) => {
      const h = topY + 0.9;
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

    // Main Street Floor (Y=0, z in [-6, 26])
    addDeck('d13_walk_street_main', 0, 10, 22, 0.0, 32, streetMat);
    // Mid-North 2F Arcade Rooftop (Y=3, z in [-12, -6])
    addDeck('d13_walk_roof_mid', 0, -9, 20, 3.0, 6, roofMat);
    // North Starlight Rooftop Plaza (Y=3, z in [-28, -18])
    addDeck('d13_walk_roof_north', 0, -23, 22, 3.0, 10, roofMat);

    // Side arcade facade strips flanking the 54m street
    for (const sx of [-10.5, 10.5]) {
      const facade = new THREE.Mesh(new THREE.BoxGeometry(1.2, 4.4, 34), ctx.materials.toon(0xe8dfd2, { surface: 'plaster' }));
      facade.position.set(sx, 2.2, 8);
      facade.receiveShadow = true;
      facade.castShadow = true;
      root.add(facade);
    }

    // === Dual-Timeline Visual & Collision Layers ===
    const era1998Group = new THREE.Group();
    const eraRuinGroup = new THREE.Group();
    root.add(era1998Group);
    root.add(eraRuinGroup);

    // 1998 Era: Vibrant awnings + Closed Arcade Shutter at z = 8 + Intact Rooftop Skywalk (z in [-18, -12], Y=3)
    const shutter1998 = new THREE.Mesh(
      new THREE.BoxGeometry(8.6, 3.0, 0.35),
      ctx.materials.toon(STREET_COLORS.shutterSteel)
    );
    shutter1998.position.set(0, 1.5, 8);
    shutter1998.castShadow = true;
    era1998Group.add(shutter1998);
    ctx.collision?.addBlocker({
      id: 'd13_1998_shutter_blocker',
      center: [0, 0, 8],
      size: [8.8, 3.0, 0.6],
      enabled: true
    });

    for (const zAwning of [18, 12, 4, -2]) {
      for (const sx of [-8.4, 8.4]) {
        const awning = new THREE.Mesh(
          new THREE.BoxGeometry(2.8, 0.22, 3.4),
          ctx.materials.toon(STREET_COLORS.awning1998)
        );
        awning.position.set(sx, 3.2, zAwning);
        awning.rotation.z = sx < 0 ? -0.18 : 0.18;
        era1998Group.add(awning);
      }
    }

    const skywalk1998 = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 0.36, 6.4),
      ctx.materials.toon(STREET_COLORS.skywalkGold, { surface: 'timber' })
    );
    skywalk1998.position.set(0, 2.82, -15);
    skywalk1998.castShadow = true;
    skywalk1998.receiveShadow = true;
    era1998Group.add(skywalk1998);
    ctx.collision?.addWalkable({
      id: 'd13_1998_skywalk_walk',
      kind: 'box',
      center: [0, 2.64, -15],
      size: [5.2, 0.36, 6.4],
      enabled: true
    });

    // Ruin Era: Open rusted shutter frame + Fallen Debris Ramp (z=0 -> -6, Y=0 -> 3) + Mossy Rubble
    const ruinRampMat = ctx.materials.matte(STREET_COLORS.ruinDebris, { surface: 'stone' });
    for (let i = 0; i < 6; i++) {
      const sh = (3.0 / 6) * (i + 1);
      const sz = 0 - (6 / 6) * (i + 0.5);
      const slab = new THREE.Mesh(new THREE.BoxGeometry(5.2, sh + 0.4, 1.08), ruinRampMat);
      slab.position.set(0, (sh - 0.4) / 2, sz);
      slab.castShadow = true;
      slab.receiveShadow = true;
      eraRuinGroup.add(slab);
    }
    ctx.collision?.addWalkable({
      id: 'd13_ruin_ramp_walk',
      kind: 'stairs',
      center: [0, 0, -3],
      size: [5.2, 3.0, 6.0],
      rampAxis: '-z',
      enabled: false
    });

    for (const [rx, rz] of [[-5, 4], [5, 2], [-4, -15], [4, -15]]) {
      const moss = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.75, 0),
        ctx.materials.toon(STREET_COLORS.ruinMoss)
      );
      moss.position.set(rx, 0.45, rz);
      eraRuinGroup.add(moss);
    }

    // Convergence Halo at Starlight Arch Bench (finale VFX)
    const convergenceHalo = new THREE.Mesh(
      new THREE.TorusGeometry(2.6, 0.1, 10, 32),
      ctx.materials.glow(STREET_COLORS.convergenceRose, 1.5)
    );
    convergenceHalo.position.set(0, 5.4, -24);
    convergenceHalo.visible = false;
    root.add(convergenceHalo);

    // === Companion & Command Targets ===
    const companion = ctx.createCompanion([2.4, 0, 19]);
    const router = new CompanionWaypointRouter(companion);

    let simTime = 0;
    let currentEra: TimelineEra = '1998';
    let shiftCount = 0;
    let companionStageReady = 0;
    let beat1ArcadeCleared = false;
    let beat2RooftopAnchored = false;
    let beat3Converged = false;

    const padBusStop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(STREET_COLORS.skywalkGold, 0.9)
    );
    padBusStop.position.set(-6, 0.04, 14);
    root.add(padBusStop);

    const padPiano = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(STREET_COLORS.chronoCyan, 0.9)
    );
    padPiano.position.set(-4, 3.04, -10);
    root.add(padPiano);

    const padStarlight = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 0.95, 0.08, 16),
      ctx.materials.glow(STREET_COLORS.convergenceRose, 0.9)
    );
    padStarlight.position.set(0, 3.04, -24);
    root.add(padStarlight);

    const applyEraVisualsAndPhysics = () => {
      const show1998 = currentEra === '1998' || currentEra === 'converged';
      const showRuin = currentEra === 'ruin' || currentEra === 'converged';
      era1998Group.visible = show1998;
      eraRuinGroup.visible = showRuin;

      // Shutter blocks ONLY in 1998 before Beat 1 clears it
      const shutterBlocking = currentEra === '1998' && !beat1ArcadeCleared;
      shutter1998.visible = shutterBlocking;
      ctx.collision?.setBlockerEnabled('d13_1998_shutter_blocker', shutterBlocking);

      // Ruin debris ramp is walkable in Ruin or Converged era
      ctx.collision?.setWalkableEnabled('d13_ruin_ramp_walk', showRuin);
      // 1998 rooftop skywalk is walkable in 1998 or Converged era
      ctx.collision?.setWalkableEnabled('d13_1998_skywalk_walk', show1998);

      streetMat.color.setHex(currentEra === 'ruin' ? STREET_COLORS.asphaltRuin : STREET_COLORS.asphalt1998);
      convergenceHalo.visible = currentEra === 'converged';
    };

    const refreshHud = () => {
      ctx.hud.setObjectives([
        { id: 'd13_b1', label: '1. [F] 让同伴守住 1998 公交站继电器，按 [Q] 切到「废墟今夏」穿过锈蚀卷帘门', done: beat1ArcadeCleared },
        { id: 'd13_b2', label: '2. 沿废墟塌棚登上天台，[F] 让同伴按住钢琴记忆锚，切回「盛夏 1998」走过天桥', done: beat2RooftopAnchored },
        { id: 'd13_b3', label: '3. [F] 邀同伴坐上星光拱门长椅，按 [Q] 触发双时间线重合终章', done: beat3Converged }
      ]);
      const eraLabel =
        currentEra === 'converged'
          ? '时空重合 · 1998 ∩ 今夏'
          : currentEra === '1998'
            ? '当前时空：盛夏 1998'
            : '当前时空：废墟今夏';
      ctx.hud.setStatusBadge(`${eraLabel} | 切换 ${shiftCount} 次`);

      const actions: CustomActionButton[] = [
        {
          id: 'd13_act_cmd',
          label: '指挥同伴守记忆锚',
          hotkey: 'F',
          onClick: () => issueCompanionCommand()
        },
        {
          id: 'd13_act_shift',
          label: currentEra === '1998' ? '切至「废墟今夏」' : '切回「盛夏 1998」',
          hotkey: 'Q',
          active: currentEra === 'ruin',
          onClick: () => toggleTimeline()
        }
      ];
      ctx.hud.setCustomActions(actions);
    };

    const completeBeat1 = () => {
      if (beat1ArcadeCleared) return;
      beat1ArcadeCleared = true;
      ctx.audio.playAwakenChord();
      companion.say('卷帘门在废墟时空里早就锈开了！而且前面塌落的雨棚正好能爬上二楼天台！');
      ctx.hud.showToast('时空穿越成功！商店街中段已贯通，废墟塌棚斜坡已显现！');
      applyEraVisualsAndPhysics();
      refreshHud();
    };

    const completeBeat2 = () => {
      if (beat2RooftopAnchored) return;
      if (!beat1ArcadeCleared) completeBeat1();
      beat2RooftopAnchored = true;
      ctx.audio.playAwakenChord();
      companion.say('我按住天台立式钢琴稳住 1998 的空中连廊啦！快切回 1998 走过去吧！');
      ctx.hud.showToast('天台钢琴记忆锚已锁定！1998 空中连廊通往星光广场！');
      applyEraVisualsAndPhysics();
      refreshHud();
    };

    const completeBeat3 = () => {
      if (beat3Converged) return;
      if (!beat2RooftopAnchored) completeBeat2();
      beat3Converged = true;
      currentEra = 'converged';
      companion.setState('celebrate');
      ctx.audio.playAwakenChord();
      companion.say('1998 年的蝉鸣和今天的晚风重叠在一起了……这条旧商店街永远不会消失！');
      ctx.hud.showToast('双时间线圆满重合！盛夏 1998 与今夏在此刻共存！');
      applyEraVisualsAndPhysics();
      refreshHud();
    };

    const commandBusStop = () => {
      router.setRoute(
        [{ id: 'bus', position: new THREE.Vector3(-6, 0, 14), companionState: 'hold', speech: '我去 1998 年的公交站亭守住商店街电源继电器！' }],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionStageReady = Math.max(companionStageReady, 1);
            companion.say('公交站继电器稳住了！现在按 [Q] 切到「废墟今夏」穿过卷帘门吧！');
          }
        }
      );
    };

    const commandPiano = () => {
      router.setRoute(
        [
          { id: 'piano_mid', position: new THREE.Vector3(0, 1.5, -3), speech: '我顺着废墟塌棚爬上二楼天台去弹响那架立式钢琴！' },
          { id: 'piano_end', position: new THREE.Vector3(-4, 3, -10), companionState: 'hold' }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionStageReady = Math.max(companionStageReady, 2);
            companion.say('天台钢琴记忆锚就位！按 [Q] 切回「盛夏 1998」走过空中天桥！');
          }
        }
      );
    };

    const commandStarlight = () => {
      router.setRoute(
        [
          { id: 'star_mid', position: new THREE.Vector3(0, 3, -15), speech: '我跨过 1998 天桥去星光拱门长椅等你！' },
          { id: 'star_end', position: new THREE.Vector3(0, 3, -24), companionState: 'hold' }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionStageReady = Math.max(companionStageReady, 3);
            companion.say('我在星光拱门下啦！按 [Q] 让两段夏天的时光合二为一吧！');
          }
        }
      );
    };

    const issueCompanionCommand = (targetId?: string | null) => {
      if (targetId === 'd13_cmd_bus') {
        commandBusStop();
        return;
      }
      if (targetId === 'd13_cmd_piano' && beat1ArcadeCleared) {
        commandPiano();
        return;
      }
      if (targetId === 'd13_cmd_starlight' && beat2RooftopAnchored) {
        commandStarlight();
        return;
      }
      if (!beat1ArcadeCleared) commandBusStop();
      else if (!beat2RooftopAnchored) commandPiano();
      else if (!beat3Converged) commandStarlight();
      else companion.say('1998 与今夏已经彻底重合啦！');
      refreshHud();
    };

    const toggleTimeline = () => {
      shiftCount++;
      ctx.audio.playChime(currentEra === '1998' ? 2 : 4);

      if (beat3Converged) {
        ctx.hud.showToast('两条时间线已在星光拱门完美重合！');
        return;
      }

      if (beat2RooftopAnchored && companionStageReady >= 3) {
        completeBeat3();
        return;
      }

      currentEra = currentEra === '1998' ? 'ruin' : '1998';
      applyEraVisualsAndPhysics();

      if (!beat1ArcadeCleared && currentEra === 'ruin' && companionStageReady >= 1) {
        completeBeat1();
      } else if (beat1ArcadeCleared && !beat2RooftopAnchored && currentEra === '1998' && companionStageReady >= 2) {
        completeBeat2();
      } else {
        ctx.hud.showToast(
          currentEra === 'ruin'
            ? '已切换至【废墟今夏】：卷帘门消失，中段塌棚斜坡可登天台！'
            : '已切回【盛夏 1998】：二楼天台空中连廊完好可通行！'
        );
      }
      refreshHud();
    };

    ctx.registerCommandTarget?.({
      id: 'd13_cmd_bus',
      label: '1998 公交站亭',
      actionVerb: '守住电源继电器',
      object: padBusStop,
      position: new THREE.Vector3(-6, 0, 14),
      arrivalPoint: new THREE.Vector3(-6, 0, 14),
      companionState: 'hold',
      onCommand: () => commandBusStop()
    });
    ctx.registerCommandTarget?.({
      id: 'd13_cmd_piano',
      label: '天台立式钢琴',
      actionVerb: '锚定 1998 天桥',
      object: padPiano,
      position: new THREE.Vector3(-4, 3, -10),
      arrivalPoint: new THREE.Vector3(-4, 3, -10),
      companionState: 'hold',
      onCommand: () => commandPiano()
    });
    ctx.registerCommandTarget?.({
      id: 'd13_cmd_starlight',
      label: '星光拱门长椅',
      actionVerb: '共鸣时空重合',
      object: padStarlight,
      position: new THREE.Vector3(0, 3, -24),
      arrivalPoint: new THREE.Vector3(0, 3, -24),
      companionState: 'hold',
      onCommand: () => commandStarlight()
    });

    const unsubTool = ctx.onActiveToolUse?.(() => toggleTimeline());
    const unsubCompanion = ctx.onCompanionCommand?.((info) => issueCompanionCommand(info.targetId));

    ctx.registerInteractable({
      id: 'd13_interact_bus',
      label: '1998 公交站：时空切换穿过卷帘门',
      object: padBusStop,
      radius: 4.5,
      onInteract: () => {
        companionStageReady = Math.max(companionStageReady, 1);
        currentEra = 'ruin';
        completeBeat1();
      }
    });
    ctx.registerInteractable({
      id: 'd13_interact_piano',
      label: '天台立式钢琴：锚定 1998 空中连廊',
      object: padPiano,
      radius: 4.5,
      onInteract: () => {
        companionStageReady = Math.max(companionStageReady, 2);
        currentEra = '1998';
        completeBeat2();
      }
    });
    ctx.registerInteractable({
      id: 'd13_interact_starlight',
      label: '星光拱门长椅：触发双时空重合',
      object: padStarlight,
      radius: 4.5,
      onInteract: () => {
        companionStageReady = Math.max(companionStageReady, 3);
        completeBeat3();
      }
    });

    applyEraVisualsAndPhysics();
    ctx.hud.setHint('左键 / [Q] 一键切换「盛夏 1998 ⇄ 废墟今夏」· [F] 指挥同伴守记忆锚 · [E] 交互');
    refreshHud();

    const stepCore = (dt: number) => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      simTime += safeDt;

      if (convergenceHalo.visible) {
        convergenceHalo.rotation.y += safeDt * 0.8;
        convergenceHalo.rotation.x = Math.sin(simTime * 0.9) * 0.25;
      }
      router.update();
    };

    const debugHandle: D13DebugHandle = {
      toggleTimeline() {
        toggleTimeline();
      },
      commandCompanion() {
        issueCompanionCommand();
      },
      stepSimulation(dt, playerPos = new THREE.Vector3(0, 1.65, 18), playerForward = new THREE.Vector3(0, 0, -1)) {
        stepCore(dt);
        companion.update(dt, {
          elapsed: simTime,
          cameraMode: 'first-person',
          playerPosition: playerPos,
          playerForward,
          playerSpeed: 0,
          idleSeconds: 0
        });
      }
    };

    return {
      update(dt: number) {
        stepCore(dt);
      },
      getStateSnapshot() {
        return {
          currentEra,
          shiftCount,
          companionStageReady,
          beat1ArcadeCleared,
          beat2RooftopAnchored,
          beat3Converged,
          companionState: companion.getState(),
          _debug: debugHandle
        };
      },
      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];
        const advance = (frames: number, pos: THREE.Vector3) => {
          for (let i = 0; i < frames; i++) {
            debugHandle.stepSimulation(1 / 30, pos);
          }
        };

        // Beat 1: Companion holds bus stop relay -> Shift to Ruin -> Clears shutter & enables debris ramp
        debugHandle.commandCompanion();
        advance(160, new THREE.Vector3(0, 1.65, 14));
        debugHandle.toggleTimeline();
        advance(5, new THREE.Vector3(0, 1.65, 14));
        const ruinRampActive = currentEra === 'ruin' && beat1ArcadeCleared;
        steps.push(`beat1_ruin_shift=${ruinRampActive}`);

        // Beat 2: Companion climbs Ruin ramp to rooftop piano -> Shift back to 1998 -> Activates skywalk
        debugHandle.commandCompanion();
        advance(320, new THREE.Vector3(0, 4.65, -8));
        debugHandle.toggleTimeline();
        advance(5, new THREE.Vector3(0, 4.65, -8));
        const backTo1998 = currentEra === '1998' && beat2RooftopAnchored;
        steps.push(`beat2_1998_skywalk=${backTo1998}`);

        // Beat 3: Companion crosses skywalk to Starlight Arch -> Trigger Timeline Convergence
        debugHandle.commandCompanion();
        advance(260, new THREE.Vector3(0, 4.65, -20));
        debugHandle.toggleTimeline();
        advance(10, new THREE.Vector3(0, 4.65, -20));
        steps.push(`beat3_converged=${beat3Converged && currentEra === 'converged'}`);

        const passed = ruinRampActive && backTo1998 && beat3Converged && currentEra === 'converged';
        return {
          passed,
          steps,
          details: { currentEra, shiftCount, beat1ArcadeCleared, beat2RooftopAnchored, beat3Converged }
        };
      },
      dispose() {
        unsubTool?.();
        unsubCompanion?.();
        ctx.unregisterCommandTarget?.('d13_cmd_bus');
        ctx.unregisterCommandTarget?.('d13_cmd_piano');
        ctx.unregisterCommandTarget?.('d13_cmd_starlight');
        router.cancel();
        ctx.hud.setCustomActions([]);
        atmosphere?.dispose();
        disposeObjectTree(root);
        ctx.scene.remove(root);
      }
    };
  }
};

export default d13DualTimelineStreet;
