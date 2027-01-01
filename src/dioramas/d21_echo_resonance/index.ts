import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import {
  CompanionWaypointRouter,
  CrosshairCommandController,
  SonarWaveEmitter,
  type CrosshairCommandTarget,
  type PitchBand,
  type SonarTargetSpec
} from '../../engine/coop-mechanics';
import { hasOpenModalDialog } from '../../engine/controls';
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

const PITCH_COLORS: Record<PitchBand, number> = {
  low: 0xf2a65a, // Warm amber
  mid: 0x6fb3e0, // Sky cyan
  high: 0xb89ce8 // Lavender gold
};

const PITCH_LABELS: Record<PitchBand, string> = {
  low: '低音 (Low · 琥珀)',
  mid: '中音 (Mid · 海青)',
  high: '高音 (High · 紫金)'
};

const PITCH_CHIME_STEPS: Record<PitchBand, number> = {
  low: 0,
  mid: 2,
  high: 4
};

const BRIDGE_MATERIALIZE_DURATION_SEC = 4.0;

export interface D21DebugHandle {
  setAimOverride: (origin: THREE.Vector3, direction: THREE.Vector3) => void;
  clearAimOverride: () => void;
  emitSonarPulse: () => void;
  triggerCompanionCommand: () => void;
  setPitchTier: (pitch: PitchBand) => void;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
}

const terrainHeight = (x: number, z: number): number => {
  // Upper Concert Balcony (z <= -19)
  if (z <= -19 && Math.abs(x) <= 14) return 3.0;
  // Central Conservatory Terrace (-13 <= z <= -5)
  if (z <= -5 && z >= -13 && Math.abs(x) <= 14) return 0.0;
  // Mid Acoustic Island (1 <= z <= 7)
  if (z >= 1 && z <= 7 && Math.abs(x) <= 8) return 0.0;
  // South Cloister Promenade (z >= 13)
  if (z >= 13 && Math.abs(x) <= 14) return 0.0;
  // Reflective acoustic water pool
  return -0.5;
};

const blueprint = blueprintData as DioramaBlueprint;

const SKIP_BLUEPRINT_IDS = [
  'd21_beat1_sonar_bridge',
  'd21_beat1_anchor_pad',
  'd21_beat2_sonar_bridge',
  'd21_beat2_anchor_pad',
  'd21_pitch_anchor_pad',
  'd21_beat3_phase_stairs',
  'd21_beat4_bronze_bell'
];

export const d21EchoResonance: DioramaModule = {
  meta: {
    id: 'd21_echo_resonance',
    title: 'D21 · 声呐回响音乐厅（Echo-Resonance Co-op）',
    subtitle: '主角发射定向声呐脉冲让隐形声桥现形 4 秒，[F] 指挥 AI 同伴和声锚定永久锁桥、变调开梯并双音程合鸣。',
    theme: '海滨音乐厅 · 声呐协奏',
    mechanics: ['定向声呐', '限时现形', '和声锚定', '调性切换', '双音程合鸣', '静音友好'],
    tags: ['co-op', 'sonar', 'music', 'expansion-assets', 'it-takes-two'],
    inspirations: ['It Takes Two', 'Chants of Sennaar', 'Wandersong'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 20],
    spawnLookAt: [0, 2.5, 4],
    boundsRadius: 42
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);

    const atmosphere = ctx.applyAtmosphere?.('twilight', {
      shadowFrustumExtent: 44,
      practicalLights: [
        { position: [0, 6.2, -26], color: 0xffe09a, intensity: 2.0, distance: 20 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    ctx.applyBlueprint(blueprint, SKIP_BLUEPRINT_IDS, {
      autoCollide: true,
      excludeCollisionIds: [
        ...SKIP_BLUEPRINT_IDS,
        'd21_mid_melody_pads'
      ]
    });

    // === Acoustic Reflective Pool & Terraces ===
    const stoneMat = ctx.materials.matte(0xe9e2d6, { surface: 'stone' });
    const terraceMat = ctx.materials.toon(0xdcd3c5, { surface: 'plaster' });
    const brassMat = ctx.materials.matte(0xd4a854);
    const bronzeMat = ctx.materials.matte(0x9a713c);
    const poolMat = ctx.materials.water(0x3a6e92, 0.85, { surface: 'water' });

    const poolMesh = new THREE.Mesh(new THREE.PlaneGeometry(130, 130), poolMat);
    poolMesh.rotation.x = -Math.PI / 2;
    poolMesh.position.set(0, -0.32, -4);
    poolMesh.receiveShadow = true;
    root.add(poolMesh);

    const addTerrace = (
      id: string,
      cx: number,
      cz: number,
      w: number,
      topY: number,
      d: number,
      mat: THREE.Material
    ) => {
      const h = topY + 1.0;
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

    // South Arrival Cloister (Y=0, z=13..23)
    addTerrace('d21_walk_south', 0, 18, 28, 0.0, 10, stoneMat);
    // Mid Acoustic Island (Y=0, z=1..7)
    addTerrace('d21_walk_mid', 0, 4, 16, 0.0, 6, terraceMat);
    // Central Conservatory Terrace (Y=0, z=-13..-5)
    addTerrace('d21_walk_center', 0, -9, 28, 0.0, 8, stoneMat);
    // Upper Concert Balcony (Y=3, z=-30..-19)
    addTerrace('d21_walk_upper', 0, -24.5, 28, 3.0, 11, terraceMat);

    // === Helper: Phase Bridge Visual & Countdown Bar ===
    interface PhaseBridgeVisual {
      group: THREE.Group;
      slatsMat: THREE.MeshStandardMaterial;
      timerBar: THREE.Mesh;
      timerBarMat: THREE.MeshStandardMaterial;
    }

    const createPhaseBridgeVisual = (
      x: number,
      y: number,
      z: number,
      isStairs: boolean,
      baseColor: number
    ): PhaseBridgeVisual => {
      const group = new THREE.Group();
      group.position.set(x, y, z);
      root.add(group);

      const slatsMat = ctx.materials.glow(baseColor, 0.65);
      slatsMat.transparent = true;
      slatsMat.opacity = 0.14;

      const count = 6;
      for (let i = 0; i < count; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.24, 0.85), slatsMat);
        const lz = 2.5 - i * 1.0;
        const ly = isStairs ? 0.25 + i * 0.5 : -0.12;
        slat.position.set(0, ly, lz);
        group.add(slat);
      }

      // Visual countdown bar (mute-friendly progress gauge)
      const timerBarMat = ctx.materials.glow(baseColor, 1.1);
      const timerBar = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 0.18), timerBarMat);
      timerBar.position.set(0, isStairs ? 1.8 : 0.2, 0);
      timerBar.visible = false;
      group.add(timerBar);

      return { group, slatsMat, timerBar, timerBarMat };
    };

    // Bridge 1 (z = 7..13, Y=0)
    const bridge1Vis = createPhaseBridgeVisual(0, 0, 10, false, PITCH_COLORS.mid);
    ctx.collision?.addWalkable({
      id: 'd21_walk_bridge1',
      kind: 'box',
      center: [0, -0.4, 10],
      size: [2.8, 0.4, 6.2],
      enabled: false
    });

    // Bridge 2 (z = -5..1, Y=0)
    const bridge2Vis = createPhaseBridgeVisual(0, 0, -2, false, PITCH_COLORS.mid);
    ctx.collision?.addWalkable({
      id: 'd21_walk_bridge2',
      kind: 'box',
      center: [0, -0.4, -2],
      size: [2.8, 0.4, 6.2],
      enabled: false
    });

    // Upper High-Pitch Phase Stairs (x=4, z = -19..-13, Y=0..3)
    const upperStairsVis = createPhaseBridgeVisual(4, 0, -16, true, PITCH_COLORS.high);
    ctx.collision?.addWalkable({
      id: 'd21_walk_upper_stairs',
      kind: 'stairs',
      center: [4, 0.0, -16],
      size: [2.8, 3.0, 6.2],
      rampAxis: '-z',
      enabled: false
    });

    // === Helper: Harmonic Anchor Pad ===
    const createAnchorPad = (x: number, y: number, z: number, colorHex: number) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      root.add(g);

      const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, 0.16, 16), stoneMat);
      disc.position.y = 0.08;
      g.add(disc);

      const ringMat = ctx.materials.glow(colorHex, 0.9);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.07, 8, 24), ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.18;
      g.add(ring);

      return { group: g, ringMat };
    };

    const anchor1 = createAnchorPad(0, 0, 5, PITCH_COLORS.mid);
    const anchor2 = createAnchorPad(0, 0, -7, PITCH_COLORS.mid);
    const pitchPad = createAnchorPad(-4, 0, -10, PITCH_COLORS.high);

    // === Beat 4: Suspended Low Bronze Bell ([-5, 3, -24]) ===
    const bellGroup = new THREE.Group();
    bellGroup.position.set(-5, 3.0, -24);
    root.add(bellGroup);

    for (const s of [-0.95, 0.95]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 3.4, 8), stoneMat);
      post.position.set(s, 1.7, 0);
      bellGroup.add(post);
    }
    const bellBeam = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.24, 0.34), brassMat);
    bellBeam.position.set(0, 3.35, 0);
    bellGroup.add(bellBeam);

    const bellBody = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.72, 1.15, 16), bronzeMat);
    bellBody.position.set(0, 2.55, 0);
    bellBody.castShadow = true;
    bellGroup.add(bellBody);

    const bellArcMat = ctx.materials.glow(PITCH_COLORS.low, 1.2);
    const bellArc = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.06, 8, 24), bellArcMat);
    bellArc.rotation.x = Math.PI / 2;
    bellArc.position.set(0, 2.0, 0);
    bellArc.visible = false;
    bellGroup.add(bellArc);

    // Finale Dome Harmonic Crown Rings
    const finaleCrown = new THREE.Group();
    finaleCrown.position.set(0, 9.5, -27);
    finaleCrown.visible = false;
    root.add(finaleCrown);
    for (let i = 0; i < 3; i++) {
      const cRing = new THREE.Mesh(
        new THREE.TorusGeometry(3.2 + i * 1.4, 0.12, 8, 32),
        ctx.materials.glow(i === 0 ? PITCH_COLORS.low : i === 1 ? PITCH_COLORS.mid : PITCH_COLORS.high, 1.3)
      );
      cRing.rotation.x = Math.PI / 2;
      cRing.position.y = i * 0.9;
      finaleCrown.add(cRing);
    }

    // === Expanding Sonar Ripple Ring Pool (Visual Feedback) ===
    const ripplePool: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: PITCH_COLORS.mid,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.82, 1.0, 28), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      root.add(mesh);
      ripplePool.push(mesh);
    }

    // === Shared Co-op Mechanics ===
    const sonar = new SonarWaveEmitter(6);
    const companion = ctx.createCompanion([2.0, 0, 18.0]);
    const router = new CompanionWaypointRouter(companion);

    // === Gameplay State ===
    let simTime = 0;
    let currentPitch: PitchBand = 'mid';

    // Beat 1
    let bridge1Timer = 0;
    let bridge1Locked = false;

    // Beat 2
    let bridge2Timer = 0;
    let bridge2Locked = false;

    // Beat 3
    let pitchShiftedToHigh = false;
    let upperStairsTimer = 0;
    let upperStairsLocked = false;

    // Beat 4
    let companionAtHarp = false;
    let bellRingTimer = 0;
    let finaleAwakened = false;

    // Diagnostics
    let pulseEmitCount = 0;
    let retreatCount = 0;
    let activeToolFireCount = 0;
    let companionCmdCount = 0;
    let lastHitTargets: string[] = [];

    let aimOverride: { origin: THREE.Vector3; direction: THREE.Vector3 } | null = null;

    const refreshHud = () => {
      ctx.hud.setObjectives([
        { id: 'b1', label: '起 · 发射声呐现形 1 号声桥并 [F] 锚定锁定', done: bridge1Locked },
        { id: 'b2', label: '承 · 交替接力现形并锚定 2 号声桥', done: bridge2Locked },
        { id: 'b3', label: '转 · 派同伴变调高音并脉冲锁定高阶相位梯', done: upperStairsLocked },
        { id: 'b4', label: '合 · 低音青铜钟 × 高音竖琴双音程合鸣', done: finaleAwakened }
      ]);

      const actions: CustomActionButton[] = [
        {
          id: 'd21_emit_sonar',
          label: '发射声呐脉冲 [Q]',
          active: sonar.getActivePulses().length > 0,
          onClick: () => {
            if (hasOpenModalDialog()) return;
            triggerSonarPulse();
          }
        },
        {
          id: 'd21_command_harmony',
          label: '同伴和声锚定 [F]',
          onClick: () => {
            if (hasOpenModalDialog()) return;
            issueCompanionCommand();
          }
        },
        {
          id: 'd21_cycle_pitch',
          label: `切换调性：${currentPitch === 'low' ? '低音' : currentPitch === 'mid' ? '中音' : '高音'}`,
          active: currentPitch === 'high',
          hotkey: 'Digit1',
          onClick: () => {
            if (hasOpenModalDialog()) return;
            const order: PitchBand[] = ['low', 'mid', 'high'];
            const next = order[(order.indexOf(currentPitch) + 1) % order.length];
            setPitch(next);
          }
        }
      ];
      ctx.hud.setCustomActions(actions);

      ctx.hud.setStatusBadge(
        finaleAwakened ? '音乐厅穹顶合鸣完成 · 4/4' : `调性：${PITCH_LABELS[currentPitch]}`
      );
      syncCommandTargets();
    };

    const setPitch = (next: PitchBand) => {
      currentPitch = next;
      if (next === 'high') {
        pitchShiftedToHigh = true;
      }
      ctx.audio.playChime(PITCH_CHIME_STEPS[next]);
      ctx.hud.showToast(`空间和声调性已切换为：${PITCH_LABELS[next]}`);
      refreshHud();
    };

    const lockBridge1 = () => {
      if (bridge1Locked) return;
      bridge1Locked = true;
      bridge1Timer = 0;
      ctx.collision?.setWalkableEnabled('d21_walk_bridge1', true);
      anchor1.ringMat.color.setHex(0x74c99b);
      anchor1.ringMat.emissive.setHex(0x74c99b);
      ctx.audio.playChime(2);
      ctx.hud.showToast('1 号声桥已由和声永久锁定！');
      companion.say('和声锚定完成！1 号声桥稳稳锁住啦，快走过来继续接力！');
      refreshHud();
    };

    const lockBridge2 = () => {
      if (bridge2Locked) return;
      bridge2Locked = true;
      bridge2Timer = 0;
      ctx.collision?.setWalkableEnabled('d21_walk_bridge2', true);
      anchor2.ringMat.color.setHex(0x74c99b);
      anchor2.ringMat.emissive.setHex(0x74c99b);
      ctx.audio.playChime(3);
      ctx.hud.showToast('2 号声桥已永久锁定！中央音乐花房露台已连通。');
      companion.say('2 号声桥也锁定啦！接下来按 [F] 让我去钢琴台切换高音调性！');
      refreshHud();
    };

    const lockUpperStairs = () => {
      if (upperStairsLocked) return;
      upperStairsLocked = true;
      upperStairsTimer = 0;
      ctx.collision?.setWalkableEnabled('d21_walk_upper_stairs', true);
      ctx.audio.playChime(4);
      ctx.hud.showToast('高阶相位阶梯已锁定！可以登上二层音乐厅了。');
      companion.say('高音阶梯实体化并锁住啦！按 [F] 派我上二层弹响风铃竖琴！');
      refreshHud();
    };

    const awakenFinale = () => {
      if (finaleAwakened) return;
      finaleAwakened = true;
      finaleCrown.visible = true;
      companion.setState('celebrate');
      companion.say('低音青铜钟和高音竖琴合鸣成功了！整个音乐厅穹顶都在共鸣！');
      ctx.audio.playAwakenChord();
      ctx.hud.showToast('双音程和弦共鸣达成！音乐厅穹顶与水晶风铃塔已点亮！', 4800);
      refreshHud();
    };

    const getPulseRay = (state?: RuntimeState): { origin: THREE.Vector3; direction: THREE.Vector3 } => {
      if (aimOverride) {
        return {
          origin: aimOverride.origin.clone(),
          direction: aimOverride.direction.clone().normalize()
        };
      }
      if (state && state.cameraMode === 'orbit') {
        return {
          origin: state.playerPosition.clone(),
          direction: state.playerForward.clone().normalize()
        };
      }
      ctx.camera.updateMatrixWorld();
      const origin = new THREE.Vector3();
      const direction = new THREE.Vector3();
      ctx.camera.getWorldPosition(origin);
      ctx.camera.getWorldDirection(direction).normalize();
      return { origin, direction };
    };

    const triggerSonarPulse = (overrideRay?: { origin: THREE.Vector3; direction: THREE.Vector3 }) => {
      pulseEmitCount++;
      const ray = overrideRay ?? getPulseRay();
      sonar.emit({
        origin: ray.origin,
        direction: ray.direction,
        halfAngleRad: THREE.MathUtils.degToRad(58),
        speed: 16,
        maxRadius: 26,
        ringThickness: 2.0,
        pitchBand: currentPitch
      });
      ctx.audio.playChime(PITCH_CHIME_STEPS[currentPitch]);
      refreshHud();
    };

    const D21_DEFAULT_HINT = 'WASD 移动 · [Q]/左键 发射定向声呐 · [F] 同伴和声锚定/变调 · [1] 切换调性';
    const usesRuntimeCommandRegistry = typeof ctx.registerCommandTarget === 'function';
    const crosshairController = usesRuntimeCommandRegistry
      ? null
      : new CrosshairCommandController({
          parent: root,
          materials: ctx.materials,
          hud: ctx.hud,
          defaultHint: D21_DEFAULT_HINT,
          raycast: ctx.raycast,
          maxRange: 30,
          coneHalfAngleRad: THREE.MathUtils.degToRad(18),
          ringColor: PITCH_COLORS.mid,
          router,
          companion
        });

    const isDescendant = (obj: THREE.Object3D | null | undefined, ancestor: THREE.Object3D): boolean => {
      let cur: THREE.Object3D | null | undefined = obj;
      while (cur) {
        if (cur === ancestor) return true;
        cur = cur.parent;
      }
      return false;
    };

    const dispatchBridge1 = () => {
      if (bridge1Timer > 0) {
        companion.setSafeAnchor?.(new THREE.Vector3(1.5, 0, 15.5));
        router.setRoute(
          [
            {
              id: 'd21_b1_mid',
              position: new THREE.Vector3(0, 0, 10),
              companionState: 'cross_hazard',
              speech: '声桥现形了！我冲过去锚定它！'
            },
            {
              id: 'd21_b1_anchor',
              position: new THREE.Vector3(0, 0, 5),
              toleranceM: 1.0,
              companionState: 'cross_hazard',
              onArrive: lockBridge1
            }
          ],
          { holdAtEnd: true }
        );
      } else {
        companion.say('前面还是虚空呢！先按 [Q] 发射声呐脉冲让 1 号声桥现形，再派我过去锚定！');
        ctx.hud.showToast('提示：先按 [Q] 发射声呐让 1 号声桥现形（4 秒），再按 [F] 派同伴锁定');
      }
    };

    const dispatchBridge2 = () => {
      if (bridge2Timer > 0) {
        companion.setSafeAnchor?.(new THREE.Vector3(0, 0, 4.5));
        router.setRoute(
          [
            {
              id: 'd21_b2_mid',
              position: new THREE.Vector3(0, 0, -2),
              companionState: 'cross_hazard',
              speech: '2 号声桥亮起来了！我马上去锚定！'
            },
            {
              id: 'd21_b2_anchor',
              position: new THREE.Vector3(0, 0, -7),
              toleranceM: 1.0,
              companionState: 'cross_hazard',
              onArrive: lockBridge2
            }
          ],
          { holdAtEnd: true }
        );
      } else {
        companion.say('走到中岛再用 [Q] 打脉冲现形 2 号声桥，我立刻跟上锚定！');
        ctx.hud.showToast('提示：按 [Q] 脉冲现形 2 号声桥，再按 [F] 派同伴锚定');
      }
    };

    const dispatchPitchKeyboard = () => {
      router.setRoute(
        [
          {
            id: 'd21_pitch_shift',
            position: new THREE.Vector3(-4, 0, -10),
            toleranceM: 1.1,
            companionState: 'sprint',
            speech: '我去钢琴声源节点把调性切到高音！',
            onArrive: () => {
              setPitch('high');
              companion.say('高音调性就绪！现在朝东侧阶梯按 [Q] 发射高音声呐脉冲吧！');
              if (upperStairsTimer > 0) {
                lockUpperStairs();
              }
            }
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchWindHarp = () => {
      router.setRoute(
        [
          {
            id: 'd21_stair_entry',
            position: new THREE.Vector3(4, 0, -13),
            companionState: 'sprint',
            speech: '我顺着高音阶梯上二层弹响风铃竖琴！'
          },
          {
            id: 'd21_stair_top',
            position: new THREE.Vector3(4, 3.0, -19.5),
            companionState: 'sprint'
          },
          {
            id: 'd21_harp_obelisk',
            position: new THREE.Vector3(5, 3.0, -24),
            toleranceM: 1.2,
            companionState: 'hold',
            onArrive: () => {
              companionAtHarp = true;
              companion.say('高音竖琴合声已经响起！快朝西侧青铜悬钟发射声呐脉冲 [Q] 合鸣！');
              ctx.hud.showToast('同伴正在演奏高音竖琴！朝西侧低音青铜钟发射声呐 [Q] 开启穹顶！');
              refreshHud();
            }
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchTargetById = (targetId: string): boolean => {
      if (targetId === 'd21_cmd_bridge1' && !bridge1Locked) {
        dispatchBridge1();
        return true;
      }
      if (targetId === 'd21_cmd_bridge2' && bridge1Locked && !bridge2Locked) {
        dispatchBridge2();
        return true;
      }
      if (targetId === 'd21_cmd_pitch' && bridge2Locked && !upperStairsLocked) {
        dispatchPitchKeyboard();
        return true;
      }
      if (targetId === 'd21_cmd_harp' && upperStairsLocked && !finaleAwakened) {
        dispatchWindHarp();
        return true;
      }
      return false;
    };

    const resolveAimedTargetId = (info?: CompanionCommandInfo): string | null => {
      if (info?.targetId) return info.targetId;
      if (info?.hitObject) {
        if (!bridge1Locked && (isDescendant(info.hitObject, bridge1Vis.group) || isDescendant(info.hitObject, anchor1.group))) {
          return 'd21_cmd_bridge1';
        }
        if (bridge1Locked && !bridge2Locked && (isDescendant(info.hitObject, bridge2Vis.group) || isDescendant(info.hitObject, anchor2.group))) {
          return 'd21_cmd_bridge2';
        }
        if (bridge2Locked && !upperStairsLocked && isDescendant(info.hitObject, pitchPad.group)) {
          return 'd21_cmd_pitch';
        }
      }
      if (info?.hitPoint) {
        const candidates: Array<{ id: string; pos: THREE.Vector3; radius: number; enabled: boolean }> = [
          { id: 'd21_cmd_bridge1', pos: new THREE.Vector3(0, 0.2, 10), radius: 3.8, enabled: !bridge1Locked },
          { id: 'd21_cmd_bridge2', pos: new THREE.Vector3(0, 0.2, -2), radius: 3.8, enabled: bridge1Locked && !bridge2Locked },
          { id: 'd21_cmd_pitch', pos: new THREE.Vector3(-4, 0.4, -10), radius: 3.2, enabled: bridge2Locked && !upperStairsLocked },
          { id: 'd21_cmd_harp', pos: new THREE.Vector3(5, 3.2, -24), radius: 3.6, enabled: upperStairsLocked && !finaleAwakened }
        ];
        let bestId: string | null = null;
        let bestDist = Infinity;
        for (const c of candidates) {
          if (!c.enabled) continue;
          const dist = info.hitPoint.distanceTo(c.pos);
          if (dist <= c.radius && dist < bestDist) {
            bestDist = dist;
            bestId = c.id;
          }
        }
        if (bestId) return bestId;
      }
      return ctx.getHoveredCommandTarget?.()?.id ?? crosshairController?.getHoveredTarget()?.id ?? null;
    };

    const issueCompanionCommand = (info?: CompanionCommandInfo) => {
      companionCmdCount++;
      if (ctx.audio.playCommandDispatch) {
        ctx.audio.playCommandDispatch();
      } else {
        ctx.audio.playInteract();
      }

      // 1. Prefer aimed crosshair target (via CompanionCommandInfo.targetId, raycast hit, or hovered target)
      const aimedId = resolveAimedTargetId(info);
      if (aimedId && dispatchTargetById(aimedId)) {
        return;
      }

      // 2. Graceful linear beat fallback when no target is aimed
      if (!bridge1Locked) {
        dispatchBridge1();
        return;
      }
      if (!bridge2Locked) {
        dispatchBridge2();
        return;
      }
      if (!upperStairsLocked) {
        dispatchPitchKeyboard();
        return;
      }
      if (!finaleAwakened) {
        dispatchWindHarp();
      }
    };

    // Register static command targets once at setup (toggled via setCommandTargetEnabled on beat transitions)
    const staticCommandSpecs = [
      {
        id: 'd21_cmd_bridge1',
        position: new THREE.Vector3(0, 0.2, 10),
        ringPosition: new THREE.Vector3(0, 0.0, 5),
        arrivalPoint: new THREE.Vector3(0, 0, 5),
        safeRetreatAnchor: new THREE.Vector3(1.5, 0, 15.5),
        companionState: 'cross_hazard' as const,
        actionVerb: '让千夏穿越 1 号声桥并锚定',
        label: '1 号声桥锚点',
        object: bridge1Vis.group,
        radius: 2.8,
        ringRadius: 1.1,
        enabled: true
      },
      {
        id: 'd21_cmd_bridge2',
        position: new THREE.Vector3(0, 0.2, -2),
        ringPosition: new THREE.Vector3(0, 0.0, -7),
        arrivalPoint: new THREE.Vector3(0, 0, -7),
        safeRetreatAnchor: new THREE.Vector3(0, 0, 4.5),
        companionState: 'cross_hazard' as const,
        actionVerb: '让千夏穿越 2 号声桥并锚定',
        label: '2 号声桥锚点',
        object: bridge2Vis.group,
        radius: 2.8,
        ringRadius: 1.1,
        enabled: false
      },
      {
        id: 'd21_cmd_pitch',
        position: new THREE.Vector3(-4, 0.5, -10),
        ringPosition: new THREE.Vector3(-4, 0.0, -10),
        arrivalPoint: new THREE.Vector3(-4, 0, -10),
        companionState: 'sprint' as const,
        actionVerb: '让千夏到钢琴节点切换高音调性',
        label: '和声钢琴节点',
        object: pitchPad.group,
        radius: 2.2,
        ringRadius: 1.0,
        enabled: false
      },
      {
        id: 'd21_cmd_harp',
        position: new THREE.Vector3(5, 3.2, -24),
        ringPosition: new THREE.Vector3(5, 3.0, -24),
        arrivalPoint: new THREE.Vector3(5, 3.0, -24),
        companionState: 'sprint' as const,
        actionVerb: '让千夏登上二层弹响高音风铃竖琴',
        label: '高音风铃竖琴',
        radius: 2.6,
        ringRadius: 1.05,
        enabled: false
      }
    ];

    const fallbackCommandTargets: CrosshairCommandTarget[] = staticCommandSpecs.map((spec) => ({
      id: spec.id,
      position: spec.position,
      ringPosition: spec.ringPosition,
      actionVerb: spec.actionVerb,
      label: spec.label,
      object: spec.object,
      radius: spec.radius,
      ringRadius: spec.ringRadius,
      enabled: spec.enabled,
      onDispatch: () => {
        dispatchTargetById(spec.id);
      }
    }));

    if (usesRuntimeCommandRegistry) {
      for (const spec of staticCommandSpecs) {
        ctx.registerCommandTarget!(spec);
      }
    }

    function syncCommandTargets(): void {
      const enabledById: Record<string, boolean> = {
        d21_cmd_bridge1: !bridge1Locked && !finaleAwakened,
        d21_cmd_bridge2: bridge1Locked && !bridge2Locked && !finaleAwakened,
        d21_cmd_pitch: bridge2Locked && !upperStairsLocked && !finaleAwakened,
        d21_cmd_harp: upperStairsLocked && !companionAtHarp && !finaleAwakened
      };
      for (const target of fallbackCommandTargets) {
        const nextEnabled = Boolean(enabledById[target.id]);
        target.enabled = nextEnabled;
        if (usesRuntimeCommandRegistry) {
          ctx.setCommandTargetEnabled?.(target.id, nextEnabled);
        }
      }
    }

    ctx.audio.startAmbience('bells');

    // Wire PR #48 co-op hooks
    const unsubTool = ctx.onActiveToolUse?.((info: ActiveToolUseInfo) => {
      activeToolFireCount++;
      triggerSonarPulse({ origin: info.origin, direction: info.direction });
    });
    const unsubCompanion = ctx.onCompanionCommand?.((info: CompanionCommandInfo) => {
      issueCompanionCommand(info);
    });

    // Register [E] interactables
    ctx.registerInteractable({
      id: 'd21_lectern_pulse',
      label: '声学共鸣讲台：发射声呐脉冲',
      object: anchor1.group,
      radius: 4.5,
      onInteract: () => triggerSonarPulse()
    });
    ctx.registerInteractable({
      id: 'd21_pitch_keyboard',
      label: '和声钢琴节点：召唤同伴切换高音',
      object: pitchPad.group,
      radius: 4.5,
      onInteract: () => issueCompanionCommand()
    });
    ctx.registerInteractable({
      id: 'd21_bronze_bell_interact',
      label: '敲响低音青铜共鸣钟',
      object: bellBody,
      radius: 4.5,
      onInteract: () => {
        bellRingTimer = 3.0;
        ctx.audio.playChime(0);
        if (companionAtHarp && !finaleAwakened) {
          awakenFinale();
        }
      }
    });

    ctx.hud.setHint(D21_DEFAULT_HINT);
    refreshHud();
    companion.say('欢迎来到声呐回响音乐厅！先按 [Q] 朝前方水池发射声呐让声桥现形，再按 [F] 派我锁定！');

    const stepCore = (dt: number, state: RuntimeState) => {
      simTime += dt;
      const safeDt = Math.min(dt, 0.05);

      const sonarTargets: SonarTargetSpec[] = [
        { id: 'bridge1', position: new THREE.Vector3(0, 0, 10), radius: 3.0, enabled: !bridge1Locked },
        { id: 'bridge2', position: new THREE.Vector3(0, 0, -2), radius: 3.0, enabled: !bridge2Locked },
        {
          id: 'upper_stairs',
          position: new THREE.Vector3(4, 1.5, -16),
          radius: 3.2,
          enabled: !upperStairsLocked,
          requiredPitch: 'high'
        },
        {
          id: 'bronze_bell',
          position: new THREE.Vector3(-5, 5.2, -24),
          radius: 2.6,
          enabled: !finaleAwakened
        }
      ];

      const hits = sonar.step(safeDt, sonarTargets);
      if (hits.length > 0) {
        lastHitTargets = hits.map((h) => h.targetId);
      }

      for (const hit of hits) {
        if (hit.targetId === 'bridge1' && !bridge1Locked) {
          bridge1Timer = BRIDGE_MATERIALIZE_DURATION_SEC;
          ctx.collision?.setWalkableEnabled('d21_walk_bridge1', true);
          ctx.audio.playChime(1);
          ctx.hud.showToast('1 号声桥已实体化（4.0s）！快按 [F] 派同伴冲上去锚定！');
        } else if (hit.targetId === 'bridge2' && !bridge2Locked) {
          bridge2Timer = BRIDGE_MATERIALIZE_DURATION_SEC;
          ctx.collision?.setWalkableEnabled('d21_walk_bridge2', true);
          ctx.audio.playChime(2);
          ctx.hud.showToast('2 号声桥已实体化（4.0s）！快按 [F] 派同伴锚定！');
        } else if (hit.targetId === 'upper_stairs' && !upperStairsLocked) {
          upperStairsTimer = BRIDGE_MATERIALIZE_DURATION_SEC;
          // Since companion already shifted room pitch to high at the keyboard, lock immediately
          if (pitchShiftedToHigh) {
            lockUpperStairs();
          } else {
            ctx.collision?.setWalkableEnabled('d21_walk_upper_stairs', true);
          }
        } else if (hit.targetId === 'bronze_bell' && !finaleAwakened) {
          bellRingTimer = 3.0;
          ctx.audio.playChime(0);
          if (companionAtHarp) {
            awakenFinale();
          } else {
            ctx.hud.showToast('青铜悬钟鸣响！先按 [F] 让同伴到东侧弹响高音竖琴，再敲钟合鸣！');
          }
        }
      }

      // === Countdown & Safe Retreat for Temporary Bridges ===
      if (!bridge1Locked && bridge1Timer > 0) {
        bridge1Timer = Math.max(0, bridge1Timer - safeDt);
        if (bridge1Timer === 0) {
          ctx.collision?.setWalkableEnabled('d21_walk_bridge1', false);
          // Safe retreat if companion was still crossing Bridge 1 when it faded
          const cz = companion.root.position.z;
          if (router.isRouting() && !router.isRetreating() && cz > 6.8 && cz < 13.2) {
            retreatCount++;
            ctx.audio.playRetreatCue?.();
            router.retreatTo(
              new THREE.Vector3(1.5, 0, 15.5),
              '呀！声桥的回响消散啦！我先跳回南岸，再打一次声呐脉冲吧！'
            );
          }
        }
      }

      if (!bridge2Locked && bridge2Timer > 0) {
        bridge2Timer = Math.max(0, bridge2Timer - safeDt);
        if (bridge2Timer === 0) {
          ctx.collision?.setWalkableEnabled('d21_walk_bridge2', false);
          const cz = companion.root.position.z;
          if (router.isRouting() && !router.isRetreating() && cz > -5.2 && cz < 1.2) {
            retreatCount++;
            ctx.audio.playRetreatCue?.();
            router.retreatTo(
              new THREE.Vector3(0, 0, 4.5),
              '2 号声桥消散了！我跳回中岛啦，再来一道声呐！'
            );
          }
        }
      }

      if (!upperStairsLocked && upperStairsTimer > 0) {
        upperStairsTimer = Math.max(0, upperStairsTimer - safeDt);
        if (upperStairsTimer === 0) {
          ctx.collision?.setWalkableEnabled('d21_walk_upper_stairs', false);
        }
      }

      // === Update Bridge Visuals ===
      const updateBridgeVisual = (vis: PhaseBridgeVisual, timer: number, locked: boolean, baseColor: number) => {
        if (locked) {
          vis.slatsMat.color.setHex(0x74c99b);
          vis.slatsMat.emissive.setHex(0x74c99b);
          vis.slatsMat.opacity = 0.96;
          vis.timerBar.visible = false;
        } else if (timer > 0) {
          const frac = THREE.MathUtils.clamp(timer / BRIDGE_MATERIALIZE_DURATION_SEC, 0, 1);
          vis.slatsMat.color.setHex(baseColor);
          vis.slatsMat.emissive.setHex(baseColor);
          vis.slatsMat.opacity = 0.45 + frac * 0.48;
          vis.timerBar.visible = true;
          vis.timerBar.scale.x = Math.max(0.05, frac);
        } else {
          vis.slatsMat.color.setHex(baseColor);
          vis.slatsMat.emissive.setHex(baseColor);
          vis.slatsMat.opacity = 0.12 + Math.sin(simTime * 2.5) * 0.04;
          vis.timerBar.visible = false;
        }
      };

      updateBridgeVisual(bridge1Vis, bridge1Timer, bridge1Locked, PITCH_COLORS.mid);
      updateBridgeVisual(bridge2Vis, bridge2Timer, bridge2Locked, PITCH_COLORS.mid);
      updateBridgeVisual(upperStairsVis, upperStairsTimer, upperStairsLocked, PITCH_COLORS.high);

      // Bronze bell ring animation & mute-friendly arc
      if (bellRingTimer > 0) {
        bellRingTimer = Math.max(0, bellRingTimer - safeDt);
        bellBody.rotation.z = Math.sin(simTime * 18) * 0.22 * (bellRingTimer / 3.0);
        bellArc.visible = true;
        const s = 1 + (1 - bellRingTimer / 3.0) * 1.4;
        bellArc.scale.set(s, s, 1);
      } else {
        bellBody.rotation.z = 0;
        bellArc.visible = finaleAwakened;
      }

      if (finaleAwakened) {
        finaleCrown.rotation.y += safeDt * 0.6;
      }

      // Update expanding sonar ripple meshes
      const activePulses = sonar.getActivePulses();
      for (let i = 0; i < ripplePool.length; i++) {
        const mesh = ripplePool[i];
        const pulse = activePulses[i];
        if (pulse) {
          mesh.visible = true;
          mesh.position.set(pulse.origin.x, Math.max(0.15, pulse.origin.y - 1.2), pulse.origin.z);
          const scale = Math.max(0.4, pulse.currentRadius);
          mesh.scale.set(scale, scale, 1);
          const mat = mesh.material as THREE.MeshBasicMaterial;
          mat.color.setHex(PITCH_COLORS[pulse.pitchBand]);
          mat.opacity = Math.max(0.08, 0.72 * (1 - pulse.currentRadius / pulse.maxRadius));
        } else {
          mesh.visible = false;
        }
      }

      // Keep HUD pulse button active indicator in sync
      if (state.cameraMode === 'photo' && activePulses.length > 0) {
        sonar.clear();
      }

      // Update fallback crosshair controller when runtime registry is absent (zero per-frame allocations)
      if (!usesRuntimeCommandRegistry && crosshairController) {
        if (state.cameraMode === 'photo' || finaleAwakened) {
          crosshairController.clearHover();
        } else {
          const aimRay = getPulseRay(state);
          crosshairController.update(safeDt, aimRay.origin, aimRay.direction, fallbackCommandTargets);
        }
      }

      router.update();
    };

    const debugHandle: D21DebugHandle = {
      setAimOverride(origin, direction) {
        aimOverride = { origin: origin.clone(), direction: direction.clone().normalize() };
      },
      clearAimOverride() {
        aimOverride = null;
      },
      emitSonarPulse() {
        triggerSonarPulse();
      },
      triggerCompanionCommand() {
        issueCompanionCommand();
      },
      setPitchTier(pitch) {
        setPitch(pitch);
      },
      stepSimulation(dt, playerPos = new THREE.Vector3(0, 1.65, 20), playerForward = new THREE.Vector3(0, 0, -1)) {
        const st: RuntimeState = {
          elapsed: simTime,
          cameraMode: 'first-person',
          playerPosition: playerPos,
          playerForward,
          playerSpeed: 0,
          idleSeconds: 0
        };
        stepCore(dt, st);
        companion.update(dt, st);
      }
    };

    return {
      update(dt: number, state: RuntimeState) {
        stepCore(dt, state);
      },

      getStateSnapshot() {
        return {
          currentPitch,
          bridge1Timer: Number(bridge1Timer.toFixed(2)),
          bridge1Locked,
          bridge2Timer: Number(bridge2Timer.toFixed(2)),
          bridge2Locked,
          pitchShiftedToHigh,
          upperStairsTimer: Number(upperStairsTimer.toFixed(2)),
          upperStairsLocked,
          companionAtHarp,
          bellRingTimer: Number(bellRingTimer.toFixed(2)),
          finaleAwakened,
          pulseEmitCount,
          activePulseCount: sonar.getActivePulses().length,
          retreatCount,
          activeToolFireCount,
          companionCmdCount,
          lastHitTargets,
          hoveredCommandTargetId: ctx.getHoveredCommandTarget?.()?.id ?? crosshairController?.getHoveredTarget()?.id ?? null,
          companionState: companion.getState(),
          _debug: debugHandle
        };
      },

      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];
        const stepFrames = (count: number, playerPos: THREE.Vector3) => {
          for (let i = 0; i < count; i++) {
            debugHandle.stepSimulation(1 / 30, playerPos, new THREE.Vector3(0, 0, -1));
          }
        };

        // 1. Beat 1: Emit sonar pulse -> Bridge 1 materializes -> companion anchors & locks it
        debugHandle.setAimOverride(new THREE.Vector3(0, 1.65, 16), new THREE.Vector3(0, 0, -1));
        debugHandle.emitSonarPulse();
        stepFrames(20, new THREE.Vector3(0, 1.65, 16));
        const b1Materialized = bridge1Timer > 0;
        debugHandle.triggerCompanionCommand();
        // Refresh pulse mid-sprint if needed and let companion reach Anchor 1
        stepFrames(60, new THREE.Vector3(0, 1.65, 16));
        debugHandle.emitSonarPulse();
        stepFrames(100, new THREE.Vector3(0, 1.65, 16));
        steps.push(`beat1_materialized=${b1Materialized},locked=${bridge1Locked}`);

        // 2. Beat 2: Advance to mid island, pulse Bridge 2 -> companion anchors & locks Bridge 2
        debugHandle.setAimOverride(new THREE.Vector3(0, 1.65, 4), new THREE.Vector3(0, 0, -1));
        debugHandle.emitSonarPulse();
        stepFrames(20, new THREE.Vector3(0, 1.65, 4));
        debugHandle.triggerCompanionCommand();
        stepFrames(60, new THREE.Vector3(0, 1.65, 4));
        debugHandle.emitSonarPulse();
        stepFrames(100, new THREE.Vector3(0, 1.65, 4));
        steps.push(`beat2_locked=${bridge2Locked}`);

        // 3. Beat 3: Command companion to keyboard anchor -> pitch shifts to high -> high sonar locks upper stairs
        debugHandle.triggerCompanionCommand();
        stepFrames(100, new THREE.Vector3(0, 1.65, -9));
        debugHandle.setAimOverride(new THREE.Vector3(4, 1.65, -10), new THREE.Vector3(0, 0, -1));
        debugHandle.emitSonarPulse();
        stepFrames(30, new THREE.Vector3(4, 1.65, -10));
        steps.push(`beat3_pitch=${currentPitch},upper_stairs=${upperStairsLocked}`);

        // 4. Beat 4: Command companion up phase stairs to High Wind-Harp -> pulse Low Bronze Bell -> Finale
        debugHandle.triggerCompanionCommand();
        stepFrames(260, new THREE.Vector3(0, 4.65, -20));
        debugHandle.setAimOverride(new THREE.Vector3(-2, 4.65, -20), new THREE.Vector3(-0.7, 0.1, -0.7).normalize());
        debugHandle.emitSonarPulse();
        stepFrames(30, new THREE.Vector3(0, 4.65, -20));
        steps.push(`beat4_harp=${companionAtHarp},finale=${finaleAwakened}`);

        debugHandle.clearAimOverride();

        const passed =
          b1Materialized &&
          bridge1Locked &&
          bridge2Locked &&
          currentPitch === 'high' &&
          upperStairsLocked &&
          companionAtHarp &&
          finaleAwakened;

        return {
          passed,
          steps,
          details: {
            b1Materialized,
            bridge1Locked,
            bridge2Locked,
            currentPitch,
            upperStairsLocked,
            companionAtHarp,
            finaleAwakened
          }
        };
      },

      dispose() {
        unsubTool?.();
        unsubCompanion?.();
        ctx.unregisterCommandTarget?.('d21_cmd_bridge1');
        ctx.unregisterCommandTarget?.('d21_cmd_bridge2');
        ctx.unregisterCommandTarget?.('d21_cmd_pitch');
        ctx.unregisterCommandTarget?.('d21_cmd_harp');
        crosshairController?.dispose();
        router.cancel();
        sonar.clear();
        ctx.hud.setCustomActions([]);
        atmosphere?.dispose();
        disposeObjectTree(root);
        ctx.scene.remove(root);
      }
    };
  }
};

export default d21EchoResonance;
