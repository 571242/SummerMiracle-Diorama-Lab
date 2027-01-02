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

const CLIFF_COLORS = {
  cliffStone: 0x8b867d,
  terracePlaster: 0xe9dfd0,
  seaBlue: 0x2f7ea6,
  cableSteel: 0x3b4856,
  gondolaCoral: 0xe87a5d,
  gondolaMint: 0x62b8a3,
  gondolaGold: 0xf0be54,
  signalCyan: 0x7de8ff
} as const;

const terrainHeight = (x: number, z: number): number => {
  if (Math.abs(x) > 18 || z > 42 || z < -58) return -0.8;
  // Tier 3 Summit Gazebo (Y = 18, z <= -40)
  if (z <= -40) return 18.0;
  // Stairway 3 (-40 < z < -30)
  if (z < -30 && z > -40) {
    return 12.0 + THREE.MathUtils.clamp((-30 - z) / 10, 0, 1) * 6.0;
  }
  // Tier 2 Music Harbor Bandstand (Y = 12, -30 <= z <= -14)
  if (z <= -14 && z >= -30) return 12.0;
  // Stairway 2 (-14 < z < -4)
  if (z < -4 && z > -14) {
    return 6.0 + THREE.MathUtils.clamp((-4 - z) / 10, 0, 1) * 6.0;
  }
  // Tier 1 Cliff Market Terrace (Y = 6, -4 <= z <= 12)
  if (z <= 12 && z >= -4) return 6.0;
  // Stairway 1 (12 < z < 22)
  if (z < 22 && z > 12) {
    return THREE.MathUtils.clamp((22 - z) / 10, 0, 1) * 6.0;
  }
  // Tier 0 Harbor Ferry Pier (Y = 0, z >= 22)
  return 0.0;
};

const blueprint = blueprintData as unknown as DioramaBlueprint;
const SKIP_BLUEPRINT_IDS = ['d11_gondola_seg1', 'd11_gondola_seg2', 'd11_gondola_seg3'];

interface CableSegment {
  id: string;
  start: THREE.Vector3;
  end: THREE.Vector3;
  gondola: THREE.Group;
  powered: boolean;
  phase: number;
}

export interface D11DebugHandle {
  commandCompanion: () => void;
  fireTensionWinch: () => void;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
}

export const d11CliffsideCableway: DioramaModule = {
  meta: {
    id: 'd11_cliffside_cableway',
    title: 'D11 · 悬崖叠城与空中索道网（Cliffside Cableway）',
    subtitle: '68m 超大垂直叠城（高差 25m）：按 [F] 指挥 AI 同伴松开铁塔制动/校准钟声配重，按左键 / [Q] 启动电磁绞盘驱动三段可乘坐空中缆车，直达山顶观景亭！',
    theme: '垂直海崖叠城 · 多段缆车索道协同',
    mechanics: ['三段空中索道', '可乘坐缆车车厢', '电磁张力绞盘', '同伴铁塔制动协同', '垂直海崖捷径'],
    tags: ['co-op', 'cableway', 'vertical-city', 'vehicle', 'coastal', 'expansion-assets'],
    inspirations: ['A Short Hike', 'Just Cause', 'It Takes Two'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 35],
    spawnLookAt: [0, 6.0, 10],
    boundsRadius: 68
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);
    ctx.audio.startAmbience('wind');

    const atmosphere = ctx.applyAtmosphere?.('daytime', {
      shadowFrustumExtent: 64,
      practicalLights: [
        { position: [8, 4.5, 26], color: CLIFF_COLORS.gondolaGold, intensity: 1.8, distance: 20 },
        { position: [-8, 10.5, 4], color: CLIFF_COLORS.signalCyan, intensity: 2.0, distance: 22 },
        { position: [8, 16.5, -22], color: CLIFF_COLORS.gondolaCoral, intensity: 2.0, distance: 22 },
        { position: [0, 22.5, -48], color: CLIFF_COLORS.gondolaGold, intensity: 2.4, distance: 26 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    ctx.applyBlueprint(blueprint, SKIP_BLUEPRINT_IDS, {
      autoCollide: true,
      excludeCollisionIds: [
        ...SKIP_BLUEPRINT_IDS,
        'd11_ferry_ticket_arch',
        'd11_row_dock',
        'd11_seawall_west',
        'd11_cliff_corner_east',
        'd11_street_bandstand',
        'd11_summit_gazebo',
        'd11_hillside_terrace',
        'd11_string_lights'
      ]
    });

    // === Ocean & 4-Tier Vertical Cliffside City ===
    const cliffMat = ctx.materials.matte(CLIFF_COLORS.cliffStone, { surface: 'stone' });
    const plasterMat = ctx.materials.toon(CLIFF_COLORS.terracePlaster, { surface: 'plaster' });
    const seaMat = ctx.materials.water(CLIFF_COLORS.seaBlue, 0.88, { surface: 'water' });
    const steelMat = ctx.materials.matte(CLIFF_COLORS.cableSteel);

    const ocean = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), seaMat);
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.set(0, -0.75, -10);
    ocean.receiveShadow = true;
    root.add(ocean);

    const addCliffTier = (id: string, cx: number, cz: number, w: number, topY: number, d: number) => {
      const h = topY + 1.8;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), cliffMat);
      mesh.position.set(cx, topY - h / 2, cz);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      root.add(mesh);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.25, d + 0.3), plasterMat);
      cap.position.set(cx, topY - 0.125, cz);
      cap.receiveShadow = true;
      root.add(cap);

      ctx.collision?.addWalkable({
        id,
        kind: 'box',
        center: [cx, topY - h, cz],
        size: [w, h, d]
      });
    };

    addCliffTier('d11_walk_tier0', 0, 31, 32, 0.0, 18);
    addCliffTier('d11_walk_tier1', 0, 4, 32, 6.0, 16);
    addCliffTier('d11_walk_tier2', 0, -22, 30, 12.0, 16);
    addCliffTier('d11_walk_tier3', 0, -48, 28, 18.0, 16);

    const addGrandStair = (id: string, zStart: number, zEnd: number, yLow: number, yHigh: number) => {
      const depth = Math.abs(zEnd - zStart);
      const height = yHigh - yLow;
      const cz = (zStart + zEnd) / 2;
      const stepsCount = 10;
      for (let i = 0; i < stepsCount; i++) {
        const sh = (height / stepsCount) * (i + 1);
        const sz = zStart - (depth / stepsCount) * (i + 0.5);
        const step = new THREE.Mesh(new THREE.BoxGeometry(6.0, sh + 1.0, depth / stepsCount + 0.1), cliffMat);
        step.position.set(0, yLow + (sh - 1.0) / 2, sz);
        step.receiveShadow = true;
        step.castShadow = true;
        root.add(step);
      }
      ctx.collision?.addWalkable({
        id,
        kind: 'stairs',
        center: [0, yLow, cz],
        size: [6.0, height, depth],
        rampAxis: '-z'
      });
    };

    addGrandStair('d11_walk_stair1', 22, 12, 0, 6);
    addGrandStair('d11_walk_stair2', -4, -14, 6, 12);
    addGrandStair('d11_walk_stair3', -30, -40, 12, 18);

    // === Multi-Segment Overhead Cableways & Rideable Gondolas ===
    const createCableLine = (a: THREE.Vector3, b: THREE.Vector3) => {
      const dist = a.distanceTo(b);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const line = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, dist, 8), steelMat);
      line.position.copy(mid);
      line.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      root.add(line);
      return line;
    };

    const createGondola = (color: number): THREE.Group => {
      const g = new THREE.Group();
      const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.4, 8), steelMat);
      hanger.position.y = 1.9;
      g.add(hanger);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.18, 1.8), ctx.materials.toon(color));
      roof.position.y = 1.25;
      roof.castShadow = true;
      g.add(roof);
      const floor = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.22, 1.8), ctx.materials.toon(color));
      floor.position.y = 0.0;
      floor.castShadow = true;
      g.add(floor);
      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(2.0, 1.0, 1.6),
        ctx.materials.glass(CLIFF_COLORS.signalCyan, 0.35)
      );
      glass.position.y = 0.62;
      g.add(glass);
      root.add(g);
      return g;
    };

    const segments: CableSegment[] = [
      {
        id: 'seg1',
        start: new THREE.Vector3(8, 2.2, 26),
        end: new THREE.Vector3(-8, 8.2, 4),
        gondola: createGondola(CLIFF_COLORS.gondolaCoral),
        powered: false,
        phase: 0
      },
      {
        id: 'seg2',
        start: new THREE.Vector3(-8, 8.2, 4),
        end: new THREE.Vector3(8, 14.2, -22),
        gondola: createGondola(CLIFF_COLORS.gondolaMint),
        powered: false,
        phase: 0
      },
      {
        id: 'seg3',
        start: new THREE.Vector3(8, 14.2, -22),
        end: new THREE.Vector3(0, 20.2, -48),
        gondola: createGondola(CLIFF_COLORS.gondolaGold),
        powered: false,
        phase: 0
      }
    ];

    for (const seg of segments) {
      createCableLine(seg.start.clone().add(new THREE.Vector3(0, 2.6, 0)), seg.end.clone().add(new THREE.Vector3(0, 2.6, 0)));
      seg.gondola.position.copy(seg.start);
    }

    // Summit Beacon Orb
    const summitBeaconMat = ctx.materials.glow(CLIFF_COLORS.gondolaGold, 0.55);
    const summitBeacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), summitBeaconMat);
    summitBeacon.position.set(0, 26.2, -48);
    root.add(summitBeacon);

    // === Companion & Command Targets ===
    const companion = ctx.createCompanion([3.0, 0, 31]);
    const router = new CompanionWaypointRouter(companion);

    let simTime = 0;
    let winchFireCount = 0;
    let companionStageReady = 0;
    let ridingSegIndex = -1;

    const padSeg1 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.8, 0.9, 0.08, 16),
      ctx.materials.glow(CLIFF_COLORS.gondolaCoral, 0.9)
    );
    padSeg1.position.set(8, 0.04, 26);
    root.add(padSeg1);

    const padSeg2 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.8, 0.9, 0.08, 16),
      ctx.materials.glow(CLIFF_COLORS.gondolaMint, 0.9)
    );
    padSeg2.position.set(8, 6.04, 6);
    root.add(padSeg2);

    const padSeg3 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.8, 0.9, 0.08, 16),
      ctx.materials.glow(CLIFF_COLORS.gondolaGold, 0.9)
    );
    padSeg3.position.set(4, 12.04, -26);
    root.add(padSeg3);

    const refreshHud = () => {
      ctx.hud.setObjectives([
        { id: 'd11_s1', label: '1. [F] 让同伴松开下站铁塔制动，[Q] 驱动 1 号索道缆车（0m→6m）', done: segments[0].powered },
        { id: 'd11_s2', label: '2. [F] 指挥同伴校准海港钟浮标配重，[Q] 驱动 2 号缆车（6m→12m）', done: segments[1].powered },
        { id: 'd11_s3', label: '3. [F] 让同伴守住乐亭古钟继电器，[Q] 启动山顶特快缆车（12m→18m）', done: segments[2].powered }
      ]);
      const poweredCount = segments.filter((s) => s.powered).length;
      const rideTxt = ridingSegIndex >= 0 ? ` | 乘坐 ${ridingSegIndex + 1} 号缆车` : '';
      ctx.hud.setStatusBadge(`索道通电 ${poweredCount}/3 · 悬崖总高差 25m${rideTxt}`);

      const actions: CustomActionButton[] = [
        {
          id: 'd11_act_cmd',
          label: '指挥同伴松制动',
          hotkey: 'F',
          onClick: () => issueCompanionCommand()
        },
        {
          id: 'd11_act_winch',
          label: '启动电磁绞盘',
          hotkey: 'Q',
          onClick: () => fireTensionWinch()
        }
      ];
      if (ridingSegIndex >= 0) {
        actions.push({
          id: 'd11_act_dismount',
          label: '下缆车',
          onClick: () => dismountGondola()
        });
      }
      ctx.hud.setCustomActions(actions);
    };

    const dismountGondola = () => {
      if (ridingSegIndex < 0) return;
      ridingSegIndex = -1;
      ctx.detachFromVehicle?.();
      refreshHud();
    };

    const boardGondola = (index: number) => {
      const seg = segments[index];
      if (!seg || !seg.powered) {
        ctx.hud.showToast(`请先协同通电第 ${index + 1} 段空中索道！`);
        return;
      }
      if (ridingSegIndex === index) {
        dismountGondola();
        return;
      }
      ridingSegIndex = index;
      ctx.attachToVehicle?.({
        id: `d11_ride_${seg.id}`,
        object: seg.gondola,
        localOffset: [0, 0.15, 0],
        eyeHeight: 1.55,
        allowLook: true,
        onDismount: () => {
          ridingSegIndex = -1;
          refreshHud();
        }
      });
      ctx.hud.showToast(`已登上 ${index + 1} 号空中缆车！按空格或再次交互即可下车。`);
      refreshHud();
    };

    const powerSegment = (index: number) => {
      const seg = segments[index];
      if (!seg || seg.powered) return;
      if (index > 0 && !segments[index - 1].powered) return;
      seg.powered = true;
      ctx.audio.playAwakenChord();
      if (index === 0) {
        companion.say('1 号缆车通电啦！可以坐缆车上悬崖集市，也可以走石阶！');
        ctx.hud.showToast('1 号空中索道（码头→悬崖集市）已通电运转！');
      } else if (index === 1) {
        companion.say('2 号索道越过海崖峡谷连上音乐海港啦！');
        ctx.hud.showToast('2 号空中索道（悬崖集市→音乐海港）已通电运转！');
      } else if (index === 2) {
        summitBeaconMat.emissiveIntensity = 2.0;
        companion.setState('celebrate');
        companion.say('三段空中索道全线贯通！从海面一路直达 25m 山顶观景亭！');
        ctx.hud.showToast('山顶特快索道全面贯通！悬崖叠城信标已点亮！');
      }
      refreshHud();
    };

    const commandSeg1 = () => {
      router.setRoute(
        [{ id: 's1', position: new THREE.Vector3(8, 0, 26), companionState: 'hold', speech: '我去码头 1 号铁塔拉下制动闸！' }],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionStageReady = Math.max(companionStageReady, 1);
            companion.say('1 号铁塔制动已松开！快按 [Q] 启动电磁绞盘！');
          }
        }
      );
    };

    const commandSeg2 = () => {
      router.setRoute(
        [
          { id: 's2_mid', position: new THREE.Vector3(0, 3, 17), speech: '我上二层悬崖集市去稳住海港钟配重！' },
          { id: 's2_end', position: new THREE.Vector3(8, 6, 6), companionState: 'hold' }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionStageReady = Math.max(companionStageReady, 2);
            companion.say('钟浮标配重稳住了！按 [Q] 驱动 2 号跨崖索道！');
          }
        }
      );
    };

    const commandSeg3 = () => {
      router.setRoute(
        [
          { id: 's3_mid', position: new THREE.Vector3(0, 9, -9), speech: '我跑去音乐海港的古钟柱守住山顶继电器！' },
          { id: 's3_end', position: new THREE.Vector3(4, 12, -26), companionState: 'hold' }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionStageReady = Math.max(companionStageReady, 3);
            companion.say('古钟继电器接通啦！按 [Q] 启动山顶特快缆车！');
          }
        }
      );
    };

    const issueCompanionCommand = (targetId?: string | null) => {
      if (targetId === 'd11_cmd_s1') {
        commandSeg1();
        return;
      }
      if (targetId === 'd11_cmd_s2' && segments[0].powered) {
        commandSeg2();
        return;
      }
      if (targetId === 'd11_cmd_s3' && segments[1].powered) {
        commandSeg3();
        return;
      }
      if (!segments[0].powered) {
        commandSeg1();
      } else if (!segments[1].powered) {
        commandSeg2();
      } else if (!segments[2].powered) {
        commandSeg3();
      } else {
        companion.say('整座悬崖叠城的空中索道都在为我们运转啦！');
      }
      refreshHud();
    };

    const fireTensionWinch = () => {
      winchFireCount++;
      ctx.audio.playChime(Math.min(5, winchFireCount));
      if (!segments[0].powered) {
        if (companionStageReady >= 1) powerSegment(0);
        else ctx.hud.showToast('先按 [F] 让同伴松开码头 1 号铁塔制动！');
      } else if (!segments[1].powered) {
        if (companionStageReady >= 2) powerSegment(1);
        else ctx.hud.showToast('先按 [F] 指挥同伴稳住悬崖集市钟浮标配重！');
      } else if (!segments[2].powered) {
        if (companionStageReady >= 3) powerSegment(2);
        else ctx.hud.showToast('先按 [F] 让同伴守住音乐海港古钟继电器！');
      }
      refreshHud();
    };

    ctx.registerCommandTarget?.({
      id: 'd11_cmd_s1',
      label: '码头 1 号索道铁塔',
      actionVerb: '松开制动闸',
      object: padSeg1,
      position: new THREE.Vector3(8, 0, 26),
      arrivalPoint: new THREE.Vector3(8, 0, 26),
      companionState: 'hold',
      onCommand: () => commandSeg1()
    });
    ctx.registerCommandTarget?.({
      id: 'd11_cmd_s2',
      label: '海港钟浮标配重',
      actionVerb: '稳住钟摆配重',
      object: padSeg2,
      position: new THREE.Vector3(8, 6, 6),
      arrivalPoint: new THREE.Vector3(8, 6, 6),
      companionState: 'hold',
      onCommand: () => commandSeg2()
    });
    ctx.registerCommandTarget?.({
      id: 'd11_cmd_s3',
      label: '音乐海港古钟柱',
      actionVerb: '接通山顶继电器',
      object: padSeg3,
      position: new THREE.Vector3(4, 12, -26),
      arrivalPoint: new THREE.Vector3(4, 12, -26),
      companionState: 'hold',
      onCommand: () => commandSeg3()
    });

    const unsubTool = ctx.onActiveToolUse?.(() => fireTensionWinch());
    const unsubCompanion = ctx.onCompanionCommand?.((info) => issueCompanionCommand(info.targetId));

    ctx.registerInteractable({
      id: 'd11_interact_seg1',
      label: '1 号索道站：检查制动 / 乘坐缆车',
      object: padSeg1,
      radius: 5.0,
      onInteract: () => {
        if (!segments[0].powered) {
          ctx.audio.playInteract();
          ctx.hud.showToast('1 号索道尚未通电：先按 [F] 让同伴松开下站铁塔制动，再按 [Q] 启动电磁绞盘！');
          companion.say('按 [F] 叫我去拉下 1 号铁塔制动闸，然后你按 [Q] 接通绞盘！');
        } else {
          boardGondola(0);
        }
      }
    });
    ctx.registerInteractable({
      id: 'd11_interact_seg2',
      label: '2 号索道站：检查配重 / 乘坐缆车',
      object: padSeg2,
      radius: 5.0,
      onInteract: () => {
        if (!segments[1].powered) {
          ctx.audio.playInteract();
          ctx.hud.showToast('2 号索道尚未通电：先按 [F] 指挥同伴稳住海港钟浮标配重，再按 [Q] 启动电磁绞盘！');
          companion.say('按 [F] 让我稳住海港钟配重，再按 [Q] 驱动 2 号跨崖缆车！');
        } else {
          boardGondola(1);
        }
      }
    });
    ctx.registerInteractable({
      id: 'd11_interact_seg3',
      label: '3 号山顶索道站：检查继电器 / 乘坐特快缆车',
      object: padSeg3,
      radius: 5.0,
      onInteract: () => {
        if (!segments[2].powered) {
          ctx.audio.playInteract();
          ctx.hud.showToast('3 号山顶索道尚未通电：先按 [F] 让同伴守住乐亭古钟继电器，再按 [Q] 启动电磁绞盘！');
          companion.say('按 [F] 让我守住古钟继电器，再按 [Q] 启动山顶特快缆车！');
        } else {
          boardGondola(2);
        }
      }
    });

    ctx.hud.setHint('[F] 指挥同伴松制动/稳配重 · 左键 / [Q] 启动电磁绞盘 · [E] 乘坐/下车空中缆车');
    refreshHud();

    const stepCore = (dt: number) => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      simTime += safeDt;

      for (const seg of segments) {
        if (seg.powered) {
          seg.phase += safeDt * 0.32;
        }
        const t = seg.powered ? (1 - Math.cos(seg.phase)) * 0.5 : 0.08;
        seg.gondola.position.lerpVectors(seg.start, seg.end, t);
        seg.gondola.rotation.z = Math.sin(simTime * 1.8) * 0.035;
      }

      summitBeacon.rotation.y += safeDt * (segments[2].powered ? 2.1 : 0.5);
      router.update();
    };

    const debugHandle: D11DebugHandle = {
      commandCompanion() {
        issueCompanionCommand();
      },
      fireTensionWinch() {
        fireTensionWinch();
      },
      stepSimulation(dt, playerPos = new THREE.Vector3(0, 1.65, 32), playerForward = new THREE.Vector3(0, 0, -1)) {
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
          companionStageReady,
          seg1Powered: segments[0].powered,
          seg2Powered: segments[1].powered,
          seg3Powered: segments[2].powered,
          winchFireCount,
          ridingSegIndex,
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

        // Segment 1
        debugHandle.commandCompanion();
        advance(160, new THREE.Vector3(0, 1.65, 28));
        debugHandle.fireTensionWinch();
        advance(10, new THREE.Vector3(0, 1.65, 28));
        steps.push(`seg1=${segments[0].powered}`);

        // Segment 2
        debugHandle.commandCompanion();
        advance(320, new THREE.Vector3(0, 7.65, 6));
        debugHandle.fireTensionWinch();
        advance(10, new THREE.Vector3(0, 7.65, 6));
        steps.push(`seg2=${segments[1].powered}`);

        // Segment 3
        debugHandle.commandCompanion();
        advance(380, new THREE.Vector3(0, 13.65, -22));
        debugHandle.fireTensionWinch();
        advance(20, new THREE.Vector3(0, 13.65, -22));
        steps.push(`seg3=${segments[2].powered}`);

        const passed = segments.every((s) => s.powered) && segments[2].phase > 0 && winchFireCount > 0;
        return {
          passed,
          steps,
          details: {
            seg1Powered: segments[0].powered,
            seg2Powered: segments[1].powered,
            seg3Powered: segments[2].powered,
            seg3Phase: Number(segments[2].phase.toFixed(2)),
            winchFireCount
          }
        };
      },
      dispose() {
        ctx.audio.stopAmbience();
        dismountGondola();
        unsubTool?.();
        unsubCompanion?.();
        ctx.unregisterCommandTarget?.('d11_cmd_s1');
        ctx.unregisterCommandTarget?.('d11_cmd_s2');
        ctx.unregisterCommandTarget?.('d11_cmd_s3');
        router.cancel();
        ctx.hud.setCustomActions([]);
        atmosphere?.dispose();
        disposeObjectTree(root);
        ctx.scene.remove(root);
      }
    };
  }
};

export default d11CliffsideCableway;
