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

const SHRINE_COLORS = {
  stonePath: 0x6f737d,
  mossGround: 0x3f5e48,
  woodCedar: 0x7b4c33,
  fireflyGold: 0xffe97d,
  fireflyMint: 0x9cf7c8,
  twilightPond: 0x264b68,
  lanternWarm: 0xffb85c
} as const;

const terrainHeight = (x: number, z: number): number => {
  if (Math.abs(x) > 15) return -0.3;
  // Tier 3 Firefly Sanctuary (z <= -18)
  if (z <= -18) return 6.0;
  // Stairway 2 (-18 < z < -12)
  if (z < -12 && z > -18) {
    const t = THREE.MathUtils.clamp((-12 - z) / 6, 0, 1);
    return 3.0 + t * 3.0;
  }
  // Tier 2 Ema & Bamboo Courtyard (-12 <= z <= 2)
  if (z <= 2 && z >= -12) return 3.0;
  // Stairway 1 (2 < z < 8)
  if (z < 8 && z > 2) {
    const t = THREE.MathUtils.clamp((8 - z) / 6, 0, 1);
    return t * 3.0;
  }
  return 0.0;
};

const blueprint = blueprintData as unknown as DioramaBlueprint;

export interface D09DebugHandle {
  commandCompanion: () => void;
  ringFireflyChime: () => void;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
}

export const d09FireflyShrineGarden: DioramaModule = {
  meta: {
    id: 'd09_firefly_shrine_garden',
    title: 'D09 · 夏祭萤火虫神社阶梯（Firefly Shrine Garden）',
    subtitle: 'AI 同伴活人感与双人灯笼共鸣实验：同伴会逗猫、看绘马、领路回头催促；按 [F] 邀她守住西侧石灯笼，再按左键 / [Q] 摇响萤火风铃同步点亮三层神社石灯阵。',
    theme: '夏祭黄昏 · 萤火虫神社与同伴活人感',
    mechanics: ['AI 活人感状态机', '萤火风铃共鸣', '双人石灯笼同步', '阶梯领路与回头', '萤火旋涡终章'],
    tags: ['co-op', 'companion-ai', 'fireflies', 'shrine', 'botanical', 'expansion-assets'],
    inspirations: ['ICO', 'Journey', 'Hotarubi no Mori e'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 21],
    spawnLookAt: [0, 2.0, 12],
    boundsRadius: 46
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);

    const atmosphere = ctx.applyAtmosphere?.('twilight', {
      shadowFrustumExtent: 46,
      practicalLights: [
        { position: [0, 2.6, 12], color: SHRINE_COLORS.lanternWarm, intensity: 1.9, distance: 18 },
        { position: [0, 5.6, -6], color: SHRINE_COLORS.fireflyGold, intensity: 2.0, distance: 20 },
        { position: [0, 9.2, -24], color: SHRINE_COLORS.fireflyMint, intensity: 2.4, distance: 24 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    ctx.applyBlueprint(blueprint, [], {
      autoCollide: true,
      excludeCollisionIds: [
        'd09_torii_entrance',
        'd09_iron_gate_tier1',
        'd09_stepping_arc',
        'd09_citrus_trellis',
        'd09_orangery_sanctuary',
        'd09_firefly_swarm',
        'd09_jute_rug'
      ]
    });

    // === 3-Tier Shrine Terraces & Stone Stairways ===
    const mossMat = ctx.materials.matte(SHRINE_COLORS.mossGround, { surface: 'stone' });
    const stoneMat = ctx.materials.matte(SHRINE_COLORS.stonePath, { surface: 'stone' });
    const pondMat = ctx.materials.water(SHRINE_COLORS.twilightPond, 0.85, { surface: 'water' });

    const baseGround = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), mossMat);
    baseGround.rotation.x = -Math.PI / 2;
    baseGround.position.set(0, -0.32, -6);
    baseGround.receiveShadow = true;
    root.add(baseGround);

    const addTerrace = (id: string, cx: number, cz: number, w: number, topY: number, d: number) => {
      const h = topY + 1.0;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), stoneMat);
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

    addTerrace('d09_walk_tier1', 0, 16, 26, 0.0, 16);
    addTerrace('d09_walk_tier2', 0, -5, 26, 3.0, 14);
    addTerrace('d09_walk_tier3', 0, -25, 24, 6.0, 14);

    // Subtle twilight reflection strip flanking the lower steps
    const pondMesh = new THREE.Mesh(new THREE.PlaneGeometry(8, 12), pondMat);
    pondMesh.rotation.x = -Math.PI / 2;
    pondMesh.position.set(-10, -0.22, 4);
    root.add(pondMesh);

    const addStairway = (id: string, zStart: number, zEnd: number, yLow: number, yHigh: number) => {
      const depth = Math.abs(zEnd - zStart);
      const height = yHigh - yLow;
      const cz = (zStart + zEnd) / 2;
      const count = 6;
      for (let i = 0; i < count; i++) {
        const stepH = (height / count) * (i + 1);
        const stepZ = zStart - (depth / count) * (i + 0.5);
        const step = new THREE.Mesh(new THREE.BoxGeometry(5.6, stepH + 0.6, depth / count + 0.08), stoneMat);
        step.position.set(0, yLow + (stepH - 0.6) / 2, stepZ);
        step.receiveShadow = true;
        step.castShadow = true;
        root.add(step);
      }
      ctx.collision?.addWalkable({
        id,
        kind: 'stairs',
        center: [0, yLow, cz],
        size: [5.6, height, depth],
        rampAxis: '-z'
      });
    };

    addStairway('d09_walk_stairs1', 8, 2, 0.0, 3.0);
    addStairway('d09_walk_stairs2', -12, -18, 3.0, 6.0);

    // === Tier Gates (blocked until dual-lantern resonance completes each tier) ===
    const gateBarMat1 = ctx.materials.glow(SHRINE_COLORS.fireflyGold, 0.9);
    const gateBar1 = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 5.4, 10), gateBarMat1);
    gateBar1.rotation.z = Math.PI / 2;
    gateBar1.position.set(0, 1.4, 8);
    root.add(gateBar1);
    ctx.collision?.addBlocker({ id: 'd09_gate1_blocker', center: [0, 0, 8], size: [5.6, 2.6, 0.5] });

    const gateBarMat2 = ctx.materials.glow(SHRINE_COLORS.fireflyMint, 0.9);
    const gateBar2 = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 5.4, 10), gateBarMat2);
    gateBar2.rotation.z = Math.PI / 2;
    gateBar2.position.set(0, 4.4, -12);
    root.add(gateBar2);
    ctx.collision?.addBlocker({ id: 'd09_gate2_blocker', center: [0, 3.0, -12], size: [5.6, 2.6, 0.5] });

    // === Firefly Swarm Orbs (animated living fireflies) ===
    const fireflyGroup = new THREE.Group();
    const fireflies: Array<{ mesh: THREE.Mesh; base: THREE.Vector3; phase: number; radius: number }> = [];
    const fireflyMat = ctx.materials.glow(SHRINE_COLORS.fireflyGold, 1.6);
    const fireflyGeo = new THREE.SphereGeometry(0.085, 8, 8);
    for (let i = 0; i < 30; i++) {
      const tier = i < 10 ? 0 : i < 20 ? 1 : 2;
      const baseY = tier === 0 ? 1.5 : tier === 1 ? 4.5 : 7.6;
      const baseZ = tier === 0 ? 12 - (i % 10) * 0.6 : tier === 1 ? -4 - (i % 10) * 0.6 : -24 + ((i % 10) - 5) * 0.6;
      const baseX = ((i * 7) % 11 - 5) * 1.1;
      const mesh = new THREE.Mesh(fireflyGeo, fireflyMat);
      mesh.position.set(baseX, baseY, baseZ);
      fireflyGroup.add(mesh);
      fireflies.push({
        mesh,
        base: new THREE.Vector3(baseX, baseY, baseZ),
        phase: i * 0.7,
        radius: 0.55 + (i % 4) * 0.25
      });
    }
    root.add(fireflyGroup);

    // Chime resonance ring VFX
    const chimeRingMat = ctx.materials.glow(SHRINE_COLORS.fireflyMint, 1.35);
    const chimeRing = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.6, 24), chimeRingMat);
    chimeRing.rotation.x = -Math.PI / 2;
    chimeRing.visible = false;
    root.add(chimeRing);

    // Lantern resonance beams
    const makeLanternArc = (y: number, z: number, spanX: number) => {
      const mat = ctx.materials.glow(SHRINE_COLORS.fireflyGold, 1.3);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, spanX, 10), mat);
      beam.rotation.z = Math.PI / 2;
      beam.position.set(0, y + 1.85, z);
      beam.visible = false;
      root.add(beam);
      return beam;
    };
    const arcTier1 = makeLanternArc(0, 10, 8);
    const arcTier2 = makeLanternArc(3, -8, 12);
    const arcTier3 = makeLanternArc(6, -22, 8);

    // === Living AI Companion & Command Targets ===
    const companion = ctx.createCompanion([-2.5, 0, 16.5]);
    companion.setState('curious');
    companion.say('你看水盆边那只三花猫！我们一边逗猫一边点亮萤火石灯笼吧～');
    const router = new CompanionWaypointRouter(companion);

    let simTime = 0;
    let chimeTimer = 0;
    let chimeCount = 0;
    let companionTierReady = 0; // 1, 2, 3
    let tier1Lit = false;
    let tier2Lit = false;
    let tier3Lit = false;
    let emaCuriousTriggered = false;

    const padTier1 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(SHRINE_COLORS.lanternWarm, 0.9)
    );
    padTier1.position.set(-4, 0.04, 10);
    root.add(padTier1);

    const padTier2 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(SHRINE_COLORS.fireflyGold, 0.9)
    );
    padTier2.position.set(-6, 3.04, -8);
    root.add(padTier2);

    const padTier3 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(SHRINE_COLORS.fireflyMint, 0.9)
    );
    padTier3.position.set(-4, 6.04, -22);
    root.add(padTier3);

    const refreshHud = () => {
      ctx.hud.setObjectives([
        { id: 'd09_t1', label: '1. [F] 邀同伴守住下层西石灯，按 [Q] 摇响萤火风铃双灯共鸣', done: tier1Lit },
        { id: 'd09_t2', label: '2. 随同伴登阶至绘马中庭，[F] 守住中层石灯并摇铃解锁上层阶梯', done: tier2Lit },
        { id: 'd09_t3', label: '3. 在顶层萤火圣所完成终章双灯共鸣，唤醒满天夏祭萤火阵', done: tier3Lit }
      ]);
      const badge = tier3Lit
        ? '萤火神社全面觉醒 · 夏祭之夜'
        : tier2Lit
          ? '阶梯 3/3 · 萤火圣所共鸣'
          : tier1Lit
            ? '阶梯 2/3 · 绘马中庭共鸣'
            : '阶梯 1/3 · 下层石灯共鸣';
      ctx.hud.setStatusBadge(`${badge} | 同伴: ${companion.getState()}`);

      const actions: CustomActionButton[] = [
        {
          id: 'd09_act_cmd',
          label: '邀同伴守石灯',
          hotkey: 'F',
          onClick: () => issueCompanionCommand()
        },
        {
          id: 'd09_act_chime',
          label: '摇响萤火风铃',
          hotkey: 'Q',
          active: chimeTimer > 0,
          onClick: () => ringFireflyChime()
        }
      ];
      ctx.hud.setCustomActions(actions);
    };

    const completeTier1 = () => {
      if (tier1Lit) return;
      tier1Lit = true;
      arcTier1.visible = true;
      gateBar1.visible = false;
      ctx.collision?.setBlockerEnabled('d09_gate1_blocker', false);
      ctx.audio.playAwakenChord();
      companion.say('下层石灯亮啦！跟我上台阶去看看中庭的绘马架吧，别掉队哦！');
      companion.commandState?.('lead', new THREE.Vector3(3, 3, -4));
      ctx.hud.showToast('第一层萤火石灯阵已点亮，前往绘马中庭的石阶已开启！');
      refreshHud();
    };

    const completeTier2 = () => {
      if (tier2Lit) return;
      if (!tier1Lit) completeTier1();
      tier2Lit = true;
      arcTier2.visible = true;
      gateBar2.visible = false;
      ctx.collision?.setBlockerEnabled('d09_gate2_blocker', false);
      ctx.audio.playAwakenChord();
      companion.say('萤火虫全都往山顶圣所飞去了！走吧，我们一起去最高处！');
      companion.commandState?.('lead', new THREE.Vector3(0, 6, -20));
      ctx.hud.showToast('第二层绘马中庭石灯阵共鸣成功，通往萤火圣所的阶梯已开启！');
      refreshHud();
    };

    const completeTier3 = () => {
      if (tier3Lit) return;
      if (!tier2Lit) completeTier2();
      tier3Lit = true;
      arcTier3.visible = true;
      companion.setState('celebrate');
      ctx.audio.playAwakenChord();
      companion.say('满阶梯都是萤火虫……谢谢你陪我走完这趟夏祭神社！');
      ctx.hud.showToast('夏祭萤火虫神社阶梯全面觉醒！');
      refreshHud();
    };

    const commandTier1 = () => {
      router.setRoute(
        [{ id: 't1', position: new THREE.Vector3(-4, 0, 10), companionState: 'hold', speech: '好，我去西侧石灯笼旁守着灯芯！' }],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionTierReady = Math.max(companionTierReady, 1);
            companion.say('我按住西灯笼啦，快摇响萤火风铃 [Q] 让双灯共鸣！');
          }
        }
      );
    };

    const commandTier2 = () => {
      router.setRoute(
        [
          { id: 't2_s1', position: new THREE.Vector3(0, 1.5, 5), speech: '我先跑去中庭柑橘花架旁的西石灯等你！' },
          { id: 't2_s2', position: new THREE.Vector3(0, 3, -2) },
          { id: 't2_end', position: new THREE.Vector3(-6, 3, -8), companionState: 'hold' }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionTierReady = Math.max(companionTierReady, 2);
            companion.say('中庭石灯就位！摇响萤火风铃 [Q] 吧！');
          }
        }
      );
    };

    const commandTier3 = () => {
      router.setRoute(
        [
          { id: 't3_s1', position: new THREE.Vector3(0, 4.5, -15), speech: '我先上顶层萤火圣所的西石灯就位啦！' },
          { id: 't3_end', position: new THREE.Vector3(-4, 6, -22), companionState: 'hold' }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionTierReady = Math.max(companionTierReady, 3);
            companion.say('圣所石灯准备好了！一起摇响最后的夏祭风铃 [Q]！');
          }
        }
      );
    };

    const issueCompanionCommand = (targetId?: string | null) => {
      if (targetId === 'd09_cmd_t1') {
        commandTier1();
        return;
      }
      if (targetId === 'd09_cmd_t2' && tier1Lit) {
        commandTier2();
        return;
      }
      if (targetId === 'd09_cmd_t3' && tier2Lit) {
        commandTier3();
        return;
      }
      if (!tier1Lit) {
        commandTier1();
      } else if (!tier2Lit) {
        commandTier2();
      } else if (!tier3Lit) {
        commandTier3();
      } else {
        companion.say('今晚的萤火虫比任何烟花都要温柔呢～');
      }
      refreshHud();
    };

    const ringFireflyChime = () => {
      chimeCount++;
      chimeTimer = 0.6;
      ctx.audio.playChime(Math.min(5, chimeCount));
      chimeRing.position.set(ctx.camera.position.x, Math.max(0.12, ctx.camera.position.y - 1.5), ctx.camera.position.z);
      chimeRing.visible = true;

      if (!tier1Lit) {
        if (companionTierReady >= 1) {
          completeTier1();
        } else {
          ctx.hud.showToast('先按 [F] 邀同伴守住下层西石灯，再摇铃共鸣！');
        }
      } else if (!tier2Lit) {
        if (companionTierReady >= 2) {
          completeTier2();
        } else {
          ctx.hud.showToast('先按 [F] 邀同伴守住中庭西石灯，再摇铃共鸣！');
        }
      } else if (!tier3Lit) {
        if (companionTierReady >= 3) {
          completeTier3();
        } else {
          ctx.hud.showToast('先按 [F] 邀同伴守住顶层圣所西石灯，再摇铃共鸣！');
        }
      }
      refreshHud();
    };

    ctx.registerCommandTarget?.({
      id: 'd09_cmd_t1',
      label: '下层西石灯笼',
      actionVerb: '守住灯芯',
      object: padTier1,
      position: new THREE.Vector3(-4, 0, 10),
      arrivalPoint: new THREE.Vector3(-4, 0, 10),
      companionState: 'hold',
      onCommand: () => commandTier1()
    });
    ctx.registerCommandTarget?.({
      id: 'd09_cmd_t2',
      label: '中庭西石灯笼',
      actionVerb: '守住中庭灯芯',
      object: padTier2,
      position: new THREE.Vector3(-6, 3, -8),
      arrivalPoint: new THREE.Vector3(-6, 3, -8),
      companionState: 'hold',
      onCommand: () => commandTier2()
    });
    ctx.registerCommandTarget?.({
      id: 'd09_cmd_t3',
      label: '顶层圣所西石灯',
      actionVerb: '守住圣所灯芯',
      object: padTier3,
      position: new THREE.Vector3(-4, 6, -22),
      arrivalPoint: new THREE.Vector3(-4, 6, -22),
      companionState: 'hold',
      onCommand: () => commandTier3()
    });

    const unsubTool = ctx.onActiveToolUse?.(() => ringFireflyChime());
    const unsubCompanion = ctx.onCompanionCommand?.((info) => issueCompanionCommand(info.targetId));

    ctx.registerInteractable({
      id: 'd09_interact_tier1',
      label: '下层萤火石灯阵：双人同步点亮',
      object: padTier1,
      radius: 4.5,
      onInteract: () => {
        companionTierReady = Math.max(companionTierReady, 1);
        completeTier1();
      }
    });
    ctx.registerInteractable({
      id: 'd09_interact_tier2',
      label: '绘马中庭石灯阵：双人同步点亮',
      object: padTier2,
      radius: 4.5,
      onInteract: () => {
        companionTierReady = Math.max(companionTierReady, 2);
        completeTier2();
      }
    });
    ctx.registerInteractable({
      id: 'd09_interact_tier3',
      label: '顶层萤火圣所：唤醒满天萤火阵',
      object: padTier3,
      radius: 4.5,
      onInteract: () => {
        companionTierReady = Math.max(companionTierReady, 3);
        completeTier3();
      }
    });

    ctx.hud.setHint('[F] 邀同伴守住西侧石灯 · 左键 / [Q] 摇响萤火风铃双灯共鸣 · [E] 石灯交互');
    refreshHud();

    const stepCore = (dt: number) => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      simTime += safeDt;

      if (chimeTimer > 0) {
        chimeTimer = Math.max(0, chimeTimer - safeDt);
        chimeRing.visible = chimeTimer > 0;
        const scale = 1 + (0.6 - chimeTimer) * 5.0;
        chimeRing.scale.set(scale, scale, 1);
      }

      // Trigger curious ema dialogue when companion reaches Tier 2
      if (tier1Lit && !tier2Lit && !emaCuriousTriggered && companion.root.position.z < -2) {
        emaCuriousTriggered = true;
        companion.say('绘马架上写着“希望今年夏天永远不会结束”呢……');
      }

      // Animate floating firefly swarm
      const vortexBoost = tier3Lit ? 2.4 : 1.0;
      for (const ff of fireflies) {
        const ang = simTime * 1.1 * vortexBoost + ff.phase;
        ff.mesh.position.set(
          ff.base.x + Math.cos(ang) * ff.radius,
          ff.base.y + Math.sin(ang * 1.3) * 0.45 + (tier3Lit ? 0.5 : 0),
          ff.base.z + Math.sin(ang) * ff.radius
        );
      }

      router.update();
    };

    const debugHandle: D09DebugHandle = {
      commandCompanion() {
        issueCompanionCommand();
      },
      ringFireflyChime() {
        ringFireflyChime();
      },
      stepSimulation(dt, playerPos = new THREE.Vector3(0, 1.65, 16), playerForward = new THREE.Vector3(0, 0, -1)) {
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
          companionTierReady,
          tier1Lit,
          tier2Lit,
          tier3Lit,
          chimeCount,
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

        // Tier 1
        debugHandle.commandCompanion();
        advance(120, new THREE.Vector3(0, 1.65, 12));
        debugHandle.ringFireflyChime();
        advance(5, new THREE.Vector3(0, 1.65, 12));
        steps.push(`tier1_lit=${tier1Lit}`);

        // Tier 2
        debugHandle.commandCompanion();
        advance(260, new THREE.Vector3(0, 4.65, -4));
        debugHandle.ringFireflyChime();
        advance(5, new THREE.Vector3(0, 4.65, -4));
        steps.push(`tier2_lit=${tier2Lit}`);

        // Tier 3
        debugHandle.commandCompanion();
        advance(260, new THREE.Vector3(0, 7.65, -20));
        debugHandle.ringFireflyChime();
        advance(10, new THREE.Vector3(0, 7.65, -20));
        steps.push(`tier3_lit=${tier3Lit}`);

        const passed = tier1Lit && tier2Lit && tier3Lit && companion.getState() === 'celebrate';
        return {
          passed,
          steps,
          details: { companionTierReady, tier1Lit, tier2Lit, tier3Lit, companionState: companion.getState() }
        };
      },
      dispose() {
        unsubTool?.();
        unsubCompanion?.();
        ctx.unregisterCommandTarget?.('d09_cmd_t1');
        ctx.unregisterCommandTarget?.('d09_cmd_t2');
        ctx.unregisterCommandTarget?.('d09_cmd_t3');
        router.cancel();
        ctx.hud.setCustomActions([]);
        atmosphere?.dispose();
        disposeObjectTree(root);
        ctx.scene.remove(root);
      }
    };
  }
};

export default d09FireflyShrineGarden;
