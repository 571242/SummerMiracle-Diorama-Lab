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

const STUDIO_COLORS = {
  warmFloor: 0xdccab0,
  plasterWall: 0xf4ece0,
  chasmShadow: 0x2c394d,
  polaroidFrame: 0xffffff,
  photoBridgeTint: 0x8be4ff,
  photoStairTint: 0xffd180,
  photoSkywalkTint: 0xd7a8ff,
  brassAccent: 0xd9a84e
} as const;

const terrainHeight = (x: number, z: number): number => {
  // Light-well chasm between South Main Atelier (z >= 6) and North Loft (z <= -2)
  if (z > -2 && z < 6) return -1.2;
  // West Mezzanine Gallery (Y=3, x <= -4, z <= -2)
  if (x <= -4 && z <= -2 && z >= -14) return 3.0;
  // East Exhibition Mezzanine (Y=3, x >= 4, z <= -2)
  if (x >= 4 && z <= -2 && z >= -14) return 3.0;
  return 0.0;
};

const blueprint = blueprintData as unknown as DioramaBlueprint;
type PhotoCardKind = null | 'bridge' | 'stairs' | 'skywalk';

export interface D12DebugHandle {
  commandCompanion: () => void;
  useInstantCamera: () => void;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
}

export const d12PhotoWorkshop: DioramaModule = {
  meta: {
    id: 'd12_photo_workshop',
    title: 'D12 · 实体化相机工坊（Viewfinder Photo Workshop）',
    subtitle: '《Viewfinder》式「拍照→贴入 3D 空间实体化造桥/搭梯」：按 [F] 指挥 AI 同伴调整摄影反光板与棱镜，按左键 / [Q] 先拍下结构照片、再按一次直接把照片实体化为真实 3D 木桥、楼梯与空中廊桥！',
    theme: '阳光摄影工坊 · 照片实体化空间解谜',
    mechanics: ['拍照取景缓存', '照片 3D 实体化造桥', '照片实体化搭梯', '阁楼投影天桥', '同伴布光协同'],
    tags: ['co-op', 'viewfinder', 'photo-to-3d', 'studio', 'interior', 'expansion-assets'],
    inspirations: ['Viewfinder', 'Superliminal', 'It Takes Two'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 16],
    spawnLookAt: [0, 1.8, 6],
    boundsRadius: 42
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);
    ctx.audio.startAmbience('bells');

    const atmosphere = ctx.applyAtmosphere?.('daytime', {
      shadowFrustumExtent: 42,
      practicalLights: [
        { position: [-4, 3.6, 10], color: STUDIO_COLORS.photoStairTint, intensity: 2.0, distance: 18 },
        { position: [2, 3.2, -8], color: STUDIO_COLORS.photoBridgeTint, intensity: 1.9, distance: 18 },
        { position: [-6, 6.2, -8], color: STUDIO_COLORS.photoSkywalkTint, intensity: 2.2, distance: 20 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    ctx.applyBlueprint(blueprint, [], {
      autoCollide: true,
      excludeCollisionIds: ['d12_spiral_loft_stairs']
    });

    // === Double-Height Sunlit Studio Architecture ===
    const floorMat = ctx.materials.matte(STUDIO_COLORS.warmFloor, { surface: 'timber' });
    const wallMat = ctx.materials.matte(STUDIO_COLORS.plasterWall, { surface: 'plaster' });
    const chasmMat = ctx.materials.matte(STUDIO_COLORS.chasmShadow, { surface: 'stone' });

    const pitFloor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), chasmMat);
    pitFloor.rotation.x = -Math.PI / 2;
    pitFloor.position.set(0, -1.25, 0);
    pitFloor.receiveShadow = true;
    root.add(pitFloor);

    const addDeck = (id: string, cx: number, cz: number, w: number, topY: number, d: number) => {
      const h = topY + 1.4;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), floorMat);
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

    // South Main Atelier (Y=0, z in [6, 20])
    addDeck('d12_walk_south_atelier', 0, 13, 24, 0.0, 14);
    // North Central Loft Floor (Y=0, x in [-4, 4], z in [-14, -2])
    addDeck('d12_walk_north_center', 0, -8, 8, 0.0, 12);
    // West Mezzanine Gallery (Y=3, x in [-14, -4], z in [-14, -2])
    addDeck('d12_walk_west_mezz', -9, -8, 10, 3.0, 12);
    // East Exhibition Mezzanine (Y=3, x in [4, 14], z in [-14, -2])
    addDeck('d12_walk_east_mezz', 9, -8, 10, 3.0, 12);

    // Decorative Sunlit Studio Back Wall (z = -15)
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(28, 8, 0.4), wallMat);
    backWall.position.set(0, 4, -15);
    backWall.receiveShadow = true;
    root.add(backWall);

    // === Materializable 3D Photo Structures (Hidden until Captured & Projected) ===
    const makePolaroidFrameMesh = (w: number, h: number, d: number, tint: number) => {
      const grp = new THREE.Group();
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), ctx.materials.toon(tint, { surface: 'timber' }));
      slab.castShadow = true;
      slab.receiveShadow = true;
      grp.add(slab);
      const border = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.16, 0.08, d + 0.16),
        ctx.materials.glow(STUDIO_COLORS.polaroidFrame, 0.65)
      );
      border.position.y = h / 2 + 0.02;
      grp.add(border);
      return grp;
    };

    // Beat 1: Photo-Bridge across light-well chasm (z in [-2, 6], Y=0)
    const photoBridge = makePolaroidFrameMesh(4.4, 0.36, 8.4, STUDIO_COLORS.photoBridgeTint);
    photoBridge.position.set(0, -0.18, 2);
    photoBridge.visible = false;
    root.add(photoBridge);
    ctx.collision?.addWalkable({
      id: 'd12_photo_bridge_walk',
      kind: 'box',
      center: [0, -0.36, 2],
      size: [4.4, 0.36, 8.4],
      enabled: false
    });
    ctx.collision?.addBlocker({
      id: 'd12_chasm_gate_blocker',
      center: [0, 0, 6],
      size: [5.0, 2.5, 0.5]
    });

    // Beat 2: Photo-Staircase Ramp from North Loft (x=0, Y=0) to West Mezzanine (x=-4, Y=3)
    const photoStairsGroup = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const stepH = (3.0 / 6) * (i + 1);
      const stepX = -0.3 - (3.7 / 6) * (i + 0.5);
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(3.7 / 6 + 0.06, stepH + 0.4, 4.0),
        ctx.materials.toon(STUDIO_COLORS.photoStairTint, { surface: 'timber' })
      );
      step.position.set(stepX, (stepH - 0.4) / 2, -6);
      step.castShadow = true;
      step.receiveShadow = true;
      photoStairsGroup.add(step);
    }
    photoStairsGroup.visible = false;
    root.add(photoStairsGroup);
    ctx.collision?.addWalkable({
      id: 'd12_photo_stairs_walk',
      kind: 'stairs',
      center: [-2.15, 0, -6],
      size: [3.8, 3.0, 4.0],
      rampAxis: '-x',
      enabled: false
    });

    // Beat 3: Photo-Skywalk bridging West Mezzanine (x=-4, Y=3) to East Mezzanine (x=4, Y=3)
    const photoSkywalk = makePolaroidFrameMesh(8.4, 0.36, 3.6, STUDIO_COLORS.photoSkywalkTint);
    photoSkywalk.position.set(0, 2.82, -8);
    photoSkywalk.visible = false;
    root.add(photoSkywalk);
    ctx.collision?.addWalkable({
      id: 'd12_photo_skywalk_walk',
      kind: 'box',
      center: [0, 2.64, -8],
      size: [8.4, 0.36, 3.6],
      enabled: false
    });

    // Floating Polaroid Exhibition Prints (celebration finale)
    const galleryPrints = new THREE.Group();
    galleryPrints.visible = false;
    const printMat = ctx.materials.glow(STUDIO_COLORS.polaroidFrame, 1.1);
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const card = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.1, 0.06), printMat);
      card.position.set(Math.cos(ang) * 4.5, 5.2 + (i % 2) * 0.5, -8 + Math.sin(ang) * 3.5);
      card.lookAt(0, 5.2, -8);
      galleryPrints.add(card);
    }
    root.add(galleryPrints);

    // === Companion & Command Targets ===
    const companion = ctx.createCompanion([2.4, 0, 14]);
    const router = new CompanionWaypointRouter(companion);

    let simTime = 0;
    let heldPhoto: PhotoCardKind = null;
    let companionStageReady = 0;
    let beat1BridgePlaced = false;
    let beat2StairsPlaced = false;
    let beat3SkywalkPlaced = false;
    let cameraUseCount = 0;

    const padEasel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(STUDIO_COLORS.photoBridgeTint, 0.9)
    );
    padEasel.position.set(-4, 0.04, 10);
    root.add(padEasel);

    const padPrism = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(STUDIO_COLORS.photoStairTint, 0.9)
    );
    padPrism.position.set(2, 0.04, -8);
    root.add(padPrism);

    const padProjector = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.08, 16),
      ctx.materials.glow(STUDIO_COLORS.photoSkywalkTint, 0.9)
    );
    padProjector.position.set(-6, 3.04, -8);
    root.add(padProjector);

    const refreshHud = () => {
      ctx.hud.setObjectives([
        { id: 'd12_b1', label: '1. [F] 让同伴转正画架补光，[Q] 拍下木桥照片并再次 [Q] 贴入天井造桥', done: beat1BridgePlaced },
        { id: 'd12_b2', label: '2. [F] 指挥同伴校准彩虹棱镜，[Q] 拍下阁楼阶梯并贴入空间搭梯（0m→3m）', done: beat2StairsPlaced },
        { id: 'd12_b3', label: '3. [F] 启动西阁楼星穹投影仪，[Q] 拍摄并实体化双阁楼空中廊桥', done: beat3SkywalkPlaced }
      ]);
      const heldTxt =
        heldPhoto === 'bridge'
          ? '手持照片：[跨井木桥] → 再按 [Q] 实体化'
          : heldPhoto === 'stairs'
            ? '手持照片：[阁楼阶梯] → 再按 [Q] 实体化'
            : heldPhoto === 'skywalk'
              ? '手持照片：[空中廊桥] → 再按 [Q] 实体化'
              : beat3SkywalkPlaced
                ? '工坊摄影展全面点亮'
                : '相机待机 · 先 [F] 布光再 [Q] 拍摄';
      ctx.hud.setStatusBadge(`${heldTxt} | 快门 ${cameraUseCount}`);

      const actions: CustomActionButton[] = [
        {
          id: 'd12_act_cmd',
          label: '指挥同伴布光',
          hotkey: 'F',
          onClick: () => issueCompanionCommand()
        },
        {
          id: 'd12_act_cam',
          label: heldPhoto ? '把照片贴进 3D 空间' : '拍摄结构照片',
          hotkey: 'Q',
          active: heldPhoto !== null,
          onClick: () => useInstantCamera()
        }
      ];
      ctx.hud.setCustomActions(actions);
    };

    const placeBridge = () => {
      if (beat1BridgePlaced) return;
      beat1BridgePlaced = true;
      heldPhoto = null;
      photoBridge.visible = true;
      ctx.collision?.setWalkableEnabled('d12_photo_bridge_walk', true);
      ctx.collision?.setBlockerEnabled('d12_chasm_gate_blocker', false);
      ctx.audio.playAwakenChord();
      companion.say('哇！整张照片直接化成了横跨天井的实体木桥！我们过去北侧阁楼区吧！');
      ctx.hud.showToast('照片已实体化：跨井木桥（可通行 WalkableVolume 已激活）！');
      refreshHud();
    };

    const placeStairs = () => {
      if (beat2StairsPlaced || !beat1BridgePlaced) return;
      beat2StairsPlaced = true;
      heldPhoto = null;
      photoStairsGroup.visible = true;
      ctx.collision?.setWalkableEnabled('d12_photo_stairs_walk', true);
      ctx.audio.playAwakenChord();
      companion.say('阶梯照片贴上去就成了通往 3m 西阁楼的真楼梯！');
      ctx.hud.showToast('照片已实体化：西阁楼实体阶梯已搭好！');
      refreshHud();
    };

    const placeSkywalk = () => {
      if (beat3SkywalkPlaced || !beat2StairsPlaced) return;
      beat3SkywalkPlaced = true;
      heldPhoto = null;
      photoSkywalk.visible = true;
      galleryPrints.visible = true;
      ctx.collision?.setWalkableEnabled('d12_photo_skywalk_walk', true);
      companion.setState('celebrate');
      ctx.audio.playAwakenChord();
      companion.say('双阁楼空中廊桥连上啦！满屋子都是我们拍下的漂浮相片！');
      ctx.hud.showToast('终章实体化完成：相机工坊空中摄影展全面开启！');
      refreshHud();
    };

    const commandEasel = () => {
      router.setRoute(
        [{ id: 'easel', position: new THREE.Vector3(-4, 0, 10), companionState: 'hold', speech: '我去把工坊画架的补光角度调正！' }],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionStageReady = Math.max(companionStageReady, 1);
            companion.say('画架上的木桥蓝图照亮啦！快按 [Q] 拍下它，再按一次 [Q] 贴到天井上！');
          }
        }
      );
    };

    const commandPrism = () => {
      router.setRoute(
        [
          { id: 'prism_mid', position: new THREE.Vector3(0, 0, 2), speech: '我过桥去北侧阁楼校准彩虹棱镜！' },
          { id: 'prism_end', position: new THREE.Vector3(2, 0, -8), companionState: 'hold_mirror' }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionStageReady = Math.max(companionStageReady, 2);
            companion.say('棱镜把旋转楼梯的光影定格啦！按 [Q] 拍下并贴成通往西阁楼的楼梯！');
          }
        }
      );
    };

    const commandProjector = () => {
      router.setRoute(
        [
          { id: 'proj_mid', position: new THREE.Vector3(-2, 1.5, -6), speech: '我登上西阁楼去打开星穹投影仪！' },
          { id: 'proj_end', position: new THREE.Vector3(-6, 3, -8), companionState: 'hold' }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            companionStageReady = Math.max(companionStageReady, 3);
            companion.say('星穹投影仪亮起来了！按 [Q] 拍下廊桥并贴向东阁楼！');
          }
        }
      );
    };

    const issueCompanionCommand = (targetId?: string | null) => {
      if (targetId === 'd12_cmd_easel') {
        commandEasel();
        return;
      }
      if (targetId === 'd12_cmd_prism' && beat1BridgePlaced) {
        commandPrism();
        return;
      }
      if (targetId === 'd12_cmd_projector' && beat2StairsPlaced) {
        commandProjector();
        return;
      }
      if (!beat1BridgePlaced) commandEasel();
      else if (!beat2StairsPlaced) commandPrism();
      else if (!beat3SkywalkPlaced) commandProjector();
      else companion.say('三张空间照片都实体化在工坊里啦！');
      refreshHud();
    };

    const useInstantCamera = () => {
      cameraUseCount++;
      ctx.audio.playShutter();

      if (heldPhoto === 'bridge') {
        placeBridge();
        return;
      }
      if (heldPhoto === 'stairs') {
        placeStairs();
        return;
      }
      if (heldPhoto === 'skywalk') {
        placeSkywalk();
        return;
      }

      // Capture phase
      if (!beat1BridgePlaced) {
        if (companionStageReady >= 1) {
          heldPhoto = 'bridge';
          ctx.hud.showToast('咔嚓！已拍下【跨井木桥】照片，再按一次 [Q] 贴入 3D 空间！');
          companion.say('拍到了！再按一次 [Q] 把木桥照片贴进天井吧！');
        } else {
          ctx.hud.showToast('先按 [F] 指挥同伴到画架前补光，再按 [Q] 拍照！');
        }
      } else if (!beat2StairsPlaced) {
        if (companionStageReady >= 2) {
          heldPhoto = 'stairs';
          ctx.hud.showToast('咔嚓！已拍下【阁楼阶梯】照片，再按一次 [Q] 实体化搭梯！');
          companion.say('楼梯轮廓抓拍成功！再按 [Q] 搭起通往西阁楼的楼梯！');
        } else {
          ctx.hud.showToast('先按 [F] 指挥同伴校准彩虹棱镜，再按 [Q] 拍照！');
        }
      } else if (!beat3SkywalkPlaced) {
        if (companionStageReady >= 3) {
          heldPhoto = 'skywalk';
          ctx.hud.showToast('咔嚓！已拍下【星穹廊桥】照片，再按一次 [Q] 贯通双阁楼！');
          companion.say('最后一张廊桥照片到手！按 [Q] 把它贴进空中吧！');
        } else {
          ctx.hud.showToast('先按 [F] 指挥同伴开启西阁楼星穹投影仪！');
        }
      }
      refreshHud();
    };

    ctx.registerCommandTarget?.({
      id: 'd12_cmd_easel',
      label: '工坊摄影画架',
      actionVerb: '调整画架补光',
      object: padEasel,
      position: new THREE.Vector3(-4, 0, 10),
      arrivalPoint: new THREE.Vector3(-4, 0, 10),
      companionState: 'hold',
      onCommand: () => commandEasel()
    });
    ctx.registerCommandTarget?.({
      id: 'd12_cmd_prism',
      label: '彩虹晶体棱镜',
      actionVerb: '校准棱镜光影',
      object: padPrism,
      position: new THREE.Vector3(2, 0, -8),
      arrivalPoint: new THREE.Vector3(2, 0, -8),
      companionState: 'hold_mirror',
      onCommand: () => commandPrism()
    });
    ctx.registerCommandTarget?.({
      id: 'd12_cmd_projector',
      label: '西阁楼星穹投影仪',
      actionVerb: '开启星穹投影',
      object: padProjector,
      position: new THREE.Vector3(-6, 3, -8),
      arrivalPoint: new THREE.Vector3(-6, 3, -8),
      companionState: 'hold',
      onCommand: () => commandProjector()
    });

    const unsubTool = ctx.onActiveToolUse?.(() => useInstantCamera());
    const unsubPhoto = ctx.onPhotoTaken(() => useInstantCamera());
    const unsubCompanion = ctx.onCompanionCommand?.((info) => issueCompanionCommand(info.targetId));

    ctx.registerInteractable({
      id: 'd12_interact_bridge',
      label: '画架摄影位：查看跨井木桥构图',
      object: padEasel,
      radius: 4.5,
      onInteract: () => {
        ctx.audio.playInteract();
        if (beat1BridgePlaced) {
          ctx.hud.showToast('跨井木桥已实体化，可以通行前往北侧阁楼区！');
        } else {
          ctx.hud.showToast('先按 [F] 让同伴调正画架补光，再按 [Q] 拍下木桥照片并再次 [Q] 贴入天井！');
          companion.say('按 [F] 叫我调正画架补光，再按两次 [Q] 拍下并贴出木桥吧！');
        }
      }
    });
    ctx.registerInteractable({
      id: 'd12_interact_stairs',
      label: '棱镜摄影位：查看阁楼阶梯构图',
      object: padPrism,
      radius: 4.5,
      onInteract: () => {
        ctx.audio.playInteract();
        if (beat2StairsPlaced) {
          ctx.hud.showToast('西阁楼实体阶梯已搭好，可以沿阶梯登上二层！');
        } else if (!beat1BridgePlaced) {
          ctx.hud.showToast('请先用 [F] + [Q] 拍下并贴出跨井木桥！');
        } else {
          ctx.hud.showToast('按 [F] 让同伴校准彩虹棱镜，再按 [Q] 拍下阶梯并再次 [Q] 贴入空间！');
          companion.say('按 [F] 让我稳住棱镜光影，你按 [Q] 抓拍阶梯再贴到西阁楼！');
        }
      }
    });
    ctx.registerInteractable({
      id: 'd12_interact_skywalk',
      label: '星穹投影仪：查看双阁楼廊桥构图',
      object: padProjector,
      radius: 4.5,
      onInteract: () => {
        ctx.audio.playInteract();
        if (beat3SkywalkPlaced) {
          ctx.hud.showToast('双阁楼空中廊桥已贯通，漂浮摄影展已点亮！');
        } else if (!beat2StairsPlaced) {
          ctx.hud.showToast('请先用 [F] + [Q] 实体化通往西阁楼的阶梯！');
        } else {
          ctx.hud.showToast('按 [F] 指挥同伴开启星穹投影仪，再按两次 [Q] 拍下并贴出空中廊桥！');
          companion.say('按 [F] 让我打开投影仪，你按 [Q] 拍下廊桥并贴向东阁楼！');
        }
      }
    });

    ctx.hud.setHint('[F] 指挥同伴补光/校棱镜 · 左键 / [Q] 先拍照再实体化贴入 3D 空间 · [E] 查看布光提示');
    refreshHud();

    const stepCore = (dt: number) => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      simTime += safeDt;

      if (galleryPrints.visible) {
        galleryPrints.rotation.y += safeDt * 0.45;
      }
      router.update();
    };

    const debugHandle: D12DebugHandle = {
      commandCompanion() {
        issueCompanionCommand();
      },
      useInstantCamera() {
        useInstantCamera();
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
          heldPhoto,
          companionStageReady,
          beat1BridgePlaced,
          beat2StairsPlaced,
          beat3SkywalkPlaced,
          cameraUseCount,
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

        // Beat 1: Companion illuminates easel -> Capture bridge photo -> Project bridge into 3D
        debugHandle.commandCompanion();
        advance(140, new THREE.Vector3(0, 1.65, 12));
        debugHandle.useInstantCamera();
        const capturedBridge = heldPhoto === 'bridge';
        debugHandle.useInstantCamera();
        advance(5, new THREE.Vector3(0, 1.65, 12));
        steps.push(`beat1_bridge=${capturedBridge && beat1BridgePlaced}`);

        // Beat 2: Companion aligns prism -> Capture stairs photo -> Project 3D ramp to mezzanine
        debugHandle.commandCompanion();
        advance(260, new THREE.Vector3(0, 1.65, -4));
        debugHandle.useInstantCamera();
        const capturedStairs = heldPhoto === 'stairs';
        debugHandle.useInstantCamera();
        advance(5, new THREE.Vector3(0, 1.65, -4));
        steps.push(`beat2_stairs=${capturedStairs && beat2StairsPlaced}`);

        // Beat 3: Companion climbs to West Mezzanine projector -> Capture skywalk -> Project finale
        debugHandle.commandCompanion();
        advance(220, new THREE.Vector3(-6, 4.65, -6));
        debugHandle.useInstantCamera();
        const capturedSkywalk = heldPhoto === 'skywalk';
        debugHandle.useInstantCamera();
        advance(10, new THREE.Vector3(-6, 4.65, -6));
        steps.push(`beat3_skywalk=${capturedSkywalk && beat3SkywalkPlaced}`);

        const passed =
          capturedBridge &&
          beat1BridgePlaced &&
          capturedStairs &&
          beat2StairsPlaced &&
          capturedSkywalk &&
          beat3SkywalkPlaced &&
          cameraUseCount > 0;

        return {
          passed,
          steps,
          details: { beat1BridgePlaced, beat2StairsPlaced, beat3SkywalkPlaced, cameraUseCount }
        };
      },
      dispose() {
        ctx.audio.stopAmbience();
        unsubTool?.();
        unsubPhoto?.();
        unsubCompanion?.();
        ctx.unregisterCommandTarget?.('d12_cmd_easel');
        ctx.unregisterCommandTarget?.('d12_cmd_prism');
        ctx.unregisterCommandTarget?.('d12_cmd_projector');
        router.cancel();
        ctx.hud.setCustomActions([]);
        atmosphere?.dispose();
        disposeObjectTree(root);
        ctx.scene.remove(root);
      }
    };
  }
};

export default d12PhotoWorkshop;
