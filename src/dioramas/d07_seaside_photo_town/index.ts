import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import { CompanionWaypointRouter } from '../../engine/coop-mechanics';
import { disposeObjectTree } from '../../engine/palette';
import type {
  ActiveToolUseInfo,
  CompanionCommandInfo,
  CustomActionButton,
  DioramaContext,
  DioramaInstance,
  DioramaModule,
  SelfTestResult
} from '../../engine/types';
import blueprintData from './blueprint.json';

const TOWN_COLORS = {
  limestone: 0xebe2d0,
  terracotta: 0xd97d5b,
  seaBlue: 0x3b8fb8,
  bridgeWood: 0xc28a59,
  viewfinderGold: 0xffe07d,
  beaconCyan: 0x7be9ff,
  sailCream: 0xfff8ea,
  hullNavy: 0x2f5578
} as const;

const terrainHeight = (x: number, z: number): number => {
  // Distant ocean & inlet
  if (Math.abs(x) > 15 || z < -28 || z > 24) return -0.55;
  // Tidal inlet channel between Tier 1 promenade and Harbor Plaza
  if (z > 0 && z < 8) return -0.55;
  // Tier 2 Lighthouse Overlook Terrace (z <= -20)
  if (z <= -20) return 3.0;
  // Gentle ramp from Harbor Plaza (-14) to Lighthouse Overlook (-20)
  if (z < -14 && z > -20) {
    const t = THREE.MathUtils.clamp((-14 - z) / 6, 0, 1);
    return t * 3.0;
  }
  return 0.0;
};

const blueprint = blueprintData as unknown as DioramaBlueprint;
const SKIP_BLUEPRINT_IDS = ['d07_vista_sailing_yacht'];

export interface D07DebugHandle {
  commandNextTarget: () => void;
  snapViewfinder: (cameraPos?: THREE.Vector3, cameraDir?: THREE.Vector3) => void;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
}

export const d07SeasidePhotoTown: DioramaModule = {
  meta: {
    id: 'd07_seaside_photo_town',
    title: 'D07 · 取景框海边小镇（Seaside Photo Town）',
    subtitle: '《TOEM》式错位拍照解谜：按 [F] 指挥 AI 同伴前往海边取景位摆拍，再用 [Q] / 左键 / 拍照模式将同伴与地标对齐取景框，把照片实体化为跨海木桥并召唤小船。',
    theme: '海边小镇 · 错位取景拍照协同',
    mechanics: ['错位透视拍照', '照片实体化造桥', '反光伞灯塔校准', '同伴摆拍指令', '小船召唤'],
    tags: ['co-op', 'photo-puzzle', 'toem', 'seaside-town', 'forced-perspective', 'expansion-assets'],
    inspirations: ['TOEM', 'Viewfinder', 'It Takes Two'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 20],
    spawnLookAt: [0, 1.8, 8],
    boundsRadius: 48
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);
    ctx.audio.startAmbience('waves');

    const atmosphere = ctx.applyAtmosphere?.('coastal', {
      shadowFrustumExtent: 48,
      practicalLights: [
        { position: [0, 3.2, 12], color: TOWN_COLORS.viewfinderGold, intensity: 1.8, distance: 18 },
        { position: [-6, 3.4, -6], color: TOWN_COLORS.beaconCyan, intensity: 2.0, distance: 20 },
        { position: [12, 3.2, -4], color: TOWN_COLORS.viewfinderGold, intensity: 1.9, distance: 18 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    ctx.applyBlueprint(blueprint, SKIP_BLUEPRINT_IDS, {
      autoCollide: true,
      excludeCollisionIds: ['d07_vista_sailing_yacht', 'd07_vista_lighthouse', 'd07_wooden_row_dock']
    });

    // === Ocean & Multi-Tier Coastal Terraces ===
    const stoneMat = ctx.materials.matte(TOWN_COLORS.limestone, { surface: 'stone' });
    const woodMat = ctx.materials.toon(TOWN_COLORS.bridgeWood, { surface: 'timber' });
    const seaMat = ctx.materials.water(TOWN_COLORS.seaBlue, 0.88, { surface: 'water' });

    const seaPlane = new THREE.Mesh(new THREE.PlaneGeometry(150, 150), seaMat);
    seaPlane.rotation.x = -Math.PI / 2;
    seaPlane.position.set(0, -0.5, -10);
    seaPlane.receiveShadow = true;
    root.add(seaPlane);

    const addDeck = (id: string, cx: number, cz: number, w: number, topY: number, d: number, mat: THREE.Material) => {
      const h = topY + 1.2;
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

    // Tier 1 Seaside Town Promenade (Y=0, z in [8, 24])
    addDeck('d07_walk_promenade', 0, 16, 28, 0, 16, stoneMat);
    // Harbor Plaza across tidal inlet (Y=0, z in [-14, 0])
    addDeck('d07_walk_harbor_plaza', 0, -7, 28, 0, 14, stoneMat);
    // East Row Dock extension (Y=0, x in [10, 16], z in [-6, -2])
    addDeck('d07_walk_east_dock', 13, -4, 6, 0, 5, woodMat);
    // Tier 2 Lighthouse Overlook (Y=3, z in [-28, -20])
    addDeck('d07_walk_overlook', 0, -24, 24, 3.0, 8, stoneMat);

    // Coastal Steps from Harbor Plaza (z=-14, Y=0) to Lighthouse Overlook (z=-20, Y=3)
    for (let i = 0; i < 6; i++) {
      const stepH = (3.0 / 6) * (i + 1);
      const stepZ = -14 - (6 / 6) * (i + 0.5);
      const step = new THREE.Mesh(new THREE.BoxGeometry(6.0, stepH + 0.6, 1.08), stoneMat);
      step.position.set(0, (stepH - 0.6) / 2, stepZ);
      step.receiveShadow = true;
      step.castShadow = true;
      root.add(step);
    }
    ctx.collision?.addWalkable({
      id: 'd07_walk_overlook_stairs',
      kind: 'stairs',
      center: [0, 0, -17],
      size: [6.0, 3.0, 6.0],
      rampAxis: '-z'
    });

    // === Beat 1: Materializable Photo-Bridge over Tidal Inlet (z in [0, 8]) ===
    const photoBridgeGroup = new THREE.Group();
    const bridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.36, 8.4), woodMat);
    bridgeDeck.position.set(0, -0.18, 4);
    bridgeDeck.receiveShadow = true;
    bridgeDeck.castShadow = true;
    photoBridgeGroup.add(bridgeDeck);
    for (const sx of [-2.05, 2.05]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 8.2), woodMat);
      rail.position.set(sx, 0.45, 4);
      photoBridgeGroup.add(rail);
    }
    photoBridgeGroup.visible = false;
    root.add(photoBridgeGroup);

    // Ghost viewfinder outline over the inlet showing where the photo bridge will materialize
    const ghostBridgeMat = ctx.materials.glow(TOWN_COLORS.viewfinderGold, 0.85);
    const ghostBridgeFrame = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.06, 8, 24), ghostBridgeMat);
    ghostBridgeFrame.position.set(0, 1.6, 8.0);
    root.add(ghostBridgeFrame);

    ctx.collision?.addWalkable({
      id: 'd07_photo_bridge_walk',
      kind: 'box',
      center: [0, -0.36, 4],
      size: [4.4, 0.36, 8.4],
      enabled: false
    });
    ctx.collision?.addBlocker({
      id: 'd07_inlet_gate_blocker',
      center: [0, 0, 8.0],
      size: [4.8, 2.6, 0.5]
    });

    // === Beat 2: Harbor Beacon Crystal & Reflector Beam ===
    const beaconOrbMat = ctx.materials.glow(TOWN_COLORS.beaconCyan, 0.55);
    const beaconOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.65, 0), beaconOrbMat);
    beaconOrb.position.set(0, 4.6, -24);
    root.add(beaconOrb);

    const reflectorBeamMat = ctx.materials.glow(TOWN_COLORS.viewfinderGold, 1.25);
    const reflectorBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 19.5, 10), reflectorBeamMat);
    reflectorBeam.position.set(-3, 2.8, -15);
    reflectorBeam.rotation.x = Math.PI / 2 - 0.16;
    reflectorBeam.rotation.z = -0.3;
    reflectorBeam.visible = false;
    root.add(reflectorBeam);

    // === Beat 3: Summonable Seaside Sailboat (moves from [24, -0.3, -6] -> [17.5, -0.3, -4]) ===
    const boatGroup = new THREE.Group();
    boatGroup.position.set(24, -0.3, -6);
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.75, 5.2), ctx.materials.toon(TOWN_COLORS.hullNavy));
    hull.position.y = 0.38;
    hull.castShadow = true;
    boatGroup.add(hull);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 4.4, 8), woodMat);
    mast.position.set(0, 2.5, 0);
    boatGroup.add(mast);
    const sail = new THREE.Mesh(new THREE.ConeGeometry(1.5, 3.6, 3), ctx.materials.toon(TOWN_COLORS.sailCream));
    sail.position.set(0, 2.7, 0.2);
    sail.rotation.y = Math.PI / 2;
    boatGroup.add(sail);
    root.add(boatGroup);

    // === Shutter Flash Ring VFX ===
    const shutterFlashMat = ctx.materials.glow(TOWN_COLORS.viewfinderGold, 1.5);
    const shutterFlashRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.72, 24), shutterFlashMat);
    shutterFlashRing.visible = false;
    root.add(shutterFlashRing);

    // === Companion & Command Targets ===
    const companion = ctx.createCompanion([2.2, 0, 17.5]);
    const router = new CompanionWaypointRouter(companion);

    let simTime = 0;
    let shutterTimer = 0;
    let photoSnapCount = 0;
    let companionPoseStage = 0; // 1 = pose1, 2 = pose2, 3 = pose3
    let beat1BridgeBuilt = false;
    let beat2BeaconLit = false;
    let beat3BoatSummoned = false;
    let boatProgress = 0;

    const padPose1 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(TOWN_COLORS.viewfinderGold, 0.9)
    );
    padPose1.position.set(-2, 0.04, 10);
    root.add(padPose1);

    const padPose2 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(TOWN_COLORS.beaconCyan, 0.9)
    );
    padPose2.position.set(-6, 0.04, -6);
    root.add(padPose2);

    const padPose3 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(TOWN_COLORS.terracotta, 0.9)
    );
    padPose3.position.set(12, 0.04, -4);
    root.add(padPose3);

    const refreshHud = () => {
      ctx.hud.setObjectives([
        { id: 'd07_b1', label: '1. [F] 让同伴到海口取景位摆拍，拍下错位照片实体化跨海木桥', done: beat1BridgeBuilt },
        { id: 'd07_b2', label: '2. [F] 指挥同伴扶正反光伞，拍下折射光影点亮海港灯塔', done: beat2BeaconLit },
        { id: 'd07_b3', label: '3. [F] 指挥同伴到木码头举灯，拍下远方帆船将其召唤靠岸', done: beat3BoatSummoned }
      ]);
      const stageLabel = beat3BoatSummoned
        ? '帆船靠岸 · 海边小镇相册圆满'
        : beat2BeaconLit
          ? '阶段 3/3 · 码头召唤帆船'
          : beat1BridgeBuilt
            ? '阶段 2/3 · 反光伞灯塔校准'
            : '阶段 1/3 · 错位拍照造桥';
      ctx.hud.setStatusBadge(`${stageLabel} | 快门 ${photoSnapCount}`);

      const actions: CustomActionButton[] = [
        {
          id: 'd07_act_cmd',
          label: '指挥同伴摆拍',
          hotkey: 'F',
          onClick: () => issueNextCommand()
        },
        {
          id: 'd07_act_snap',
          label: '取景器实体化拍照',
          hotkey: 'Q',
          active: shutterTimer > 0,
          onClick: () => snapViewfinder()
        }
      ];
      ctx.hud.setCustomActions(actions);
    };

    const completeBeat1 = () => {
      if (beat1BridgeBuilt) return;
      beat1BridgeBuilt = true;
      photoBridgeGroup.visible = true;
      ghostBridgeFrame.visible = false;
      ctx.collision?.setWalkableEnabled('d07_photo_bridge_walk', true);
      ctx.collision?.setBlockerEnabled('d07_inlet_gate_blocker', false);
      ctx.audio.playAwakenChord();
      companion.say('哇！照片里的木桥真的落到海面上了，我们过海去广场吧！');
      ctx.hud.showToast('照片实体化成功！跨海木桥已铺设完成。');
      refreshHud();
    };

    const completeBeat2 = () => {
      if (beat2BeaconLit || !beat1BridgeBuilt) return;
      beat2BeaconLit = true;
      reflectorBeam.visible = true;
      beaconOrbMat.emissiveIntensity = 1.9;
      ctx.audio.playAwakenChord();
      companion.say('反光伞把海风和阳光都折进灯塔了！接下来去东侧木码头吧！');
      ctx.hud.showToast('灯塔光束已对齐，东侧木码头已亮起靠岸信号！');
      refreshHud();
    };

    const completeBeat3 = () => {
      if (beat3BoatSummoned || !beat2BeaconLit) return;
      beat3BoatSummoned = true;
      companion.setState('celebrate');
      ctx.audio.playAwakenChord();
      companion.say('太棒了！那艘白帆船顺着我们的照片驶进海湾了！');
      ctx.hud.showToast('错位拍照成功！夏日帆船已驶抵木码头！');
      refreshHud();
    };

    const commandPose1 = () => {
      router.setRoute(
        [{ id: 'pose1', position: new THREE.Vector3(-2, 0, 10), companionState: 'hold', speech: '好，我站到海口取景框旁边摆好姿势！' }],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionPoseStage = Math.max(companionPoseStage, 1);
            companion.say('我站稳了！把我、拱框和远处灯塔一起拍进去吧！');
          }
        }
      );
    };

    const commandPose2 = () => {
      router.setRoute(
        [
          { id: 'pose2_mid', position: new THREE.Vector3(0, 0, 4), speech: '我去海港广场调整反光伞的角度！' },
          { id: 'pose2_end', position: new THREE.Vector3(-6, 0, -6), companionState: 'hold_mirror' }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionPoseStage = Math.max(companionPoseStage, 2);
            companion.say('反光伞对准灯塔啦，快按下快门锁定光束！');
          }
        }
      );
    };

    const commandPose3 = () => {
      router.setRoute(
        [
          { id: 'pose3_mid', position: new THREE.Vector3(4, 0, -4), speech: '我跑到东侧木码头挥手给帆船当参照点！' },
          { id: 'pose3_end', position: new THREE.Vector3(12, 0, -4), companionState: 'hold' }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionPoseStage = Math.max(companionPoseStage, 3);
            companion.say('我到木码头啦！把我和远处帆船对齐拍下来吧！');
          }
        }
      );
    };

    const issueNextCommand = (info?: CompanionCommandInfo) => {
      if (info?.targetId === 'd07_cmd_pose1') {
        commandPose1();
        return;
      }
      if (info?.targetId === 'd07_cmd_pose2' && beat1BridgeBuilt) {
        commandPose2();
        return;
      }
      if (info?.targetId === 'd07_cmd_pose3' && beat2BeaconLit) {
        commandPose3();
        return;
      }
      if (!beat1BridgeBuilt) {
        commandPose1();
      } else if (!beat2BeaconLit) {
        commandPose2();
      } else if (!beat3BoatSummoned) {
        commandPose3();
      } else {
        companion.say('三张实体化照片都收录进夏日相册啦！');
      }
      refreshHud();
    };

    const snapViewfinder = (overridePos?: THREE.Vector3, overrideDir?: THREE.Vector3) => {
      photoSnapCount++;
      shutterTimer = 0.4;
      ctx.audio.playShutter();

      const camPos = overridePos ?? ctx.camera.position;
      const camDir = overrideDir
        ? overrideDir.clone().normalize()
        : new THREE.Vector3(0, 0, -1).applyQuaternion(ctx.camera.quaternion).normalize();

      shutterFlashRing.position.copy(camPos).addScaledVector(camDir, 2.2);
      shutterFlashRing.lookAt(camPos);
      shutterFlashRing.visible = true;

      const isAimedAt = (target: THREE.Vector3, maxAngleDeg = 48): boolean => {
        const toTarget = target.clone().sub(camPos).normalize();
        const deg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(camDir.dot(toTarget), -1, 1)));
        return deg <= maxAngleDeg;
      };

      if (!beat1BridgeBuilt) {
        if (companionPoseStage >= 1 && isAimedAt(new THREE.Vector3(0, 1.4, 4), 60)) {
          completeBeat1();
        } else if (companionPoseStage < 1) {
          ctx.hud.showToast('先按 [F] 指挥同伴站到海口取景位摆拍！');
        } else {
          ctx.hud.showToast('请面向海口拱框与远处灯塔再按快门！');
        }
      } else if (!beat2BeaconLit) {
        if (companionPoseStage >= 2 && isAimedAt(new THREE.Vector3(-4, 2.0, -10), 65)) {
          completeBeat2();
        } else if (companionPoseStage < 2) {
          ctx.hud.showToast('先按 [F] 指挥同伴前往海港广场扶稳反光伞！');
        } else {
          ctx.hud.showToast('请将反光伞与山顶灯塔收进取景框！');
        }
      } else if (!beat3BoatSummoned) {
        if (companionPoseStage >= 3 && isAimedAt(new THREE.Vector3(16, 1.2, -5), 70)) {
          completeBeat3();
        } else if (companionPoseStage < 3) {
          ctx.hud.showToast('先按 [F] 指挥同伴前往东侧木码头！');
        } else {
          ctx.hud.showToast('请将东侧木码头与远处帆船对齐取景！');
        }
      }
      refreshHud();
    };

    ctx.registerCommandTarget?.({
      id: 'd07_cmd_pose1',
      label: '海口取景位',
      actionVerb: '前往摆拍',
      object: padPose1,
      position: new THREE.Vector3(-2, 0, 10),
      arrivalPoint: new THREE.Vector3(-2, 0, 10),
      companionState: 'hold',
      onCommand: () => commandPose1()
    });
    ctx.registerCommandTarget?.({
      id: 'd07_cmd_pose2',
      label: '海港反光伞',
      actionVerb: '调整反光伞',
      object: padPose2,
      position: new THREE.Vector3(-6, 0, -6),
      arrivalPoint: new THREE.Vector3(-6, 0, -6),
      companionState: 'hold_mirror',
      onCommand: () => commandPose2()
    });
    ctx.registerCommandTarget?.({
      id: 'd07_cmd_pose3',
      label: '东侧木码头',
      actionVerb: '码头举灯参照',
      object: padPose3,
      position: new THREE.Vector3(12, 0, -4),
      arrivalPoint: new THREE.Vector3(12, 0, -4),
      companionState: 'hold',
      onCommand: () => commandPose3()
    });

    const unsubTool = ctx.onActiveToolUse?.((info: ActiveToolUseInfo) => {
      snapViewfinder(info.origin, info.direction);
    });
    const unsubPhoto = ctx.onPhotoTaken(({ cameraPos, cameraDir }) => {
      snapViewfinder(cameraPos, cameraDir);
    });
    const unsubCompanion = ctx.onCompanionCommand?.((info) => {
      issueNextCommand(info);
    });

    ctx.registerInteractable({
      id: 'd07_interact_vantage1',
      label: '海口取景台：查看错位构图提示',
      object: padPose1,
      radius: 4.5,
      onInteract: () => {
        ctx.audio.playInteract();
        if (beat1BridgeBuilt) {
          ctx.hud.showToast('跨海木桥照片已实体化，可以沿木桥前往海港广场！');
        } else {
          ctx.hud.showToast('先按 [F] 指挥同伴站到海口取景位，再面向海口拱框按 [Q] 拍照实体化木桥！');
          companion.say('站好角度后按 [F] 叫我过去摆拍，再用 [Q] 拍下错位木桥吧！');
        }
      }
    });
    ctx.registerInteractable({
      id: 'd07_interact_vantage2',
      label: '海港反光伞：查看折射校准提示',
      object: padPose2,
      radius: 4.5,
      onInteract: () => {
        ctx.audio.playInteract();
        if (beat2BeaconLit) {
          ctx.hud.showToast('反光伞已把海风与阳光折进山顶灯塔！');
        } else if (!beat1BridgeBuilt) {
          ctx.hud.showToast('请先用 [F] + [Q] 在海口取景台实体化跨海木桥！');
        } else {
          ctx.hud.showToast('按 [F] 指挥同伴扶稳海港反光伞，再对准灯塔按 [Q] 拍照校准！');
          companion.say('按 [F] 让我去扶反光伞，你用 [Q] 把反光伞和灯塔收进取景框！');
        }
      }
    });
    ctx.registerInteractable({
      id: 'd07_interact_vantage3',
      label: '木码头取景位：查看帆船召唤提示',
      object: padPose3,
      radius: 4.5,
      onInteract: () => {
        ctx.audio.playInteract();
        if (beat3BoatSummoned) {
          ctx.hud.showToast('白帆船已顺着错位照片停靠在东侧木码头！');
        } else if (!beat2BeaconLit) {
          ctx.hud.showToast('请先用 [F] + [Q] 点亮海港灯塔光束！');
        } else {
          ctx.hud.showToast('按 [F] 指挥同伴到东侧木码头举灯，再对准远处帆船按 [Q] 拍照召唤！');
          companion.say('按 [F] 叫我去码头挥手，你按 [Q] 把我和白帆船拍在同一帧里！');
        }
      }
    });

    ctx.hud.setHint('[F] 指挥 AI 同伴到取景位摆拍 · 左键 / [Q] / 拍照模式错位实体化 · [E] 查看取景台提示');
    refreshHud();

    const stepCore = (dt: number) => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      simTime += safeDt;

      if (shutterTimer > 0) {
        shutterTimer = Math.max(0, shutterTimer - safeDt);
        shutterFlashRing.visible = shutterTimer > 0;
        const s = 1 + (0.4 - shutterTimer) * 1.8;
        shutterFlashRing.scale.set(s, s, 1);
      }

      ghostBridgeFrame.rotation.z = Math.sin(simTime * 1.4) * 0.12;
      beaconOrb.rotation.y += safeDt * (beat2BeaconLit ? 2.2 : 0.6);

      if (beat3BoatSummoned && boatProgress < 1) {
        boatProgress = Math.min(1, boatProgress + safeDt * 0.45);
      }
      boatGroup.position.x = THREE.MathUtils.lerp(24, 17.5, boatProgress);
      boatGroup.position.z = THREE.MathUtils.lerp(-6, -4, boatProgress);
      boatGroup.position.y = -0.3 + Math.sin(simTime * 2.2) * 0.08;

      router.update();
    };

    const debugHandle: D07DebugHandle = {
      commandNextTarget() {
        issueNextCommand();
      },
      snapViewfinder(pos, dir) {
        snapViewfinder(pos, dir);
      },
      stepSimulation(dt, playerPos = new THREE.Vector3(0, 1.65, 14), playerForward = new THREE.Vector3(0, 0, -1)) {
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
          companionPoseStage,
          beat1BridgeBuilt,
          beat2BeaconLit,
          beat3BoatSummoned,
          photoSnapCount,
          boatProgress: Number(boatProgress.toFixed(2)),
          companionState: companion.getState(),
          _debug: debugHandle
        };
      },
      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];
        const advance = (frames: number, playerPos: THREE.Vector3) => {
          for (let i = 0; i < frames; i++) {
            debugHandle.stepSimulation(1 / 30, playerPos);
          }
        };

        // Beat 1: Command companion to pose1, then snap forced-perspective bridge photo
        debugHandle.commandNextTarget();
        advance(120, new THREE.Vector3(0, 1.65, 14));
        debugHandle.snapViewfinder(new THREE.Vector3(0, 1.65, 14), new THREE.Vector3(0, 0, -1));
        advance(5, new THREE.Vector3(0, 1.65, 14));
        steps.push(`beat1_bridge=${beat1BridgeBuilt}`);

        // Beat 2: Command companion across materialized bridge to reflector umbrella, then snap beacon photo
        debugHandle.commandNextTarget();
        advance(260, new THREE.Vector3(0, 1.65, -2));
        debugHandle.snapViewfinder(
          new THREE.Vector3(0, 1.65, -2),
          new THREE.Vector3(-4, 2.0, -10).sub(new THREE.Vector3(0, 1.65, -2)).normalize()
        );
        advance(5, new THREE.Vector3(0, 1.65, -2));
        steps.push(`beat2_beacon=${beat2BeaconLit}`);

        // Beat 3: Command companion to east wooden row dock, then snap sailboat summon photo
        debugHandle.commandNextTarget();
        advance(260, new THREE.Vector3(6, 1.65, -4));
        debugHandle.snapViewfinder(new THREE.Vector3(6, 1.65, -4), new THREE.Vector3(1, 0, -0.1).normalize());
        advance(80, new THREE.Vector3(6, 1.65, -4));
        steps.push(`beat3_boat=${beat3BoatSummoned}`);

        const passed = beat1BridgeBuilt && beat2BeaconLit && beat3BoatSummoned && boatProgress >= 0.9 && photoSnapCount > 0;
        return {
          passed,
          steps,
          details: { companionPoseStage, beat1BridgeBuilt, beat2BeaconLit, beat3BoatSummoned, boatProgress, photoSnapCount }
        };
      },
      dispose() {
        ctx.audio.stopAmbience();
        unsubTool?.();
        unsubPhoto?.();
        unsubCompanion?.();
        ctx.unregisterCommandTarget?.('d07_cmd_pose1');
        ctx.unregisterCommandTarget?.('d07_cmd_pose2');
        ctx.unregisterCommandTarget?.('d07_cmd_pose3');
        router.cancel();
        ctx.hud.setCustomActions([]);
        atmosphere?.dispose();
        disposeObjectTree(root);
        ctx.scene.remove(root);
      }
    };
  }
};

export default d07SeasidePhotoTown;
