import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import {
  CompanionWaypointRouter,
  createMeshOcclusionChecker,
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

const ATELIER_COLORS = {
  starBeam: 0xffe49e,
  prismCyan: 0x8be6ff,
  stainedRose: 0xff8ab8,
  terraceLimestone: 0xdfd3bf,
  woodCedar: 0x9b6b45,
  shojiPaper: 0xf6efe1,
  shojiFrame: 0x6f4a2e,
  seaBlue: 0x3b7fa4,
  brassGold: 0xd6aa4c,
  starMint: 0x9ff7d6
} as const;

const LENS_HALF_ANGLE_RAD = THREE.MathUtils.degToRad(24);
const LENS_MAX_RANGE = 24;

export interface D24DebugHandle {
  setAimOverride: (origin: THREE.Vector3, direction: THREE.Vector3) => void;
  clearAimOverride: () => void;
  fireStarLens: () => void;
  triggerCompanionCommand: () => void;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
}

const terrainHeight = (x: number, z: number): number => {
  if (Math.abs(x) > 16) return -0.5;
  // Tier 3 Stargazing Camp & Observatory Deck (z <= -22)
  if (z <= -22) return 6.0;
  // Slope 2 -> 3 (-22 < z < -14)
  if (z < -14 && z > -22) {
    const t = THREE.MathUtils.clamp((-14 - z) / 8, 0, 1);
    return 3.0 + t * 3.0;
  }
  // Tier 2 Artisan Atelier & Bakery Café Terrace (-14 <= z <= 2)
  if (z <= 2 && z >= -14) return 3.0;
  // Slope 1 -> 2 (2 < z < 10)
  if (z < 10 && z > 2) {
    const t = THREE.MathUtils.clamp((10 - z) / 8, 0, 1);
    return t * 3.0;
  }
  // Tier 1 Coastal Engawa Villa Courtyard (z >= 10)
  return 0.0;
};

const blueprint = blueprintData as unknown as DioramaBlueprint;

const SKIP_BLUEPRINT_IDS = ['d24_beat1_shoji_wall', 'd24_engawa_gate'];

export const d24CoastalAtelierStargazingCoop: DioramaModule = {
  meta: {
    id: 'd24_coastal_atelier_stargazing_coop',
    title: 'D24 · 海岸缘侧工坊与观星天文台协同（Coastal Atelier & Stargazing Co-op）',
    subtitle: '主角操控星镜聚光轮投射星光，[F] 指挥 AI 同伴滑开障子门、平衡鹿威配重、举稳彩绘折光镜并点亮天文台满天星海。',
    theme: '海岸缘侧 · 工坊观星协同',
    mechanics: ['星镜聚光', '障子门遮挡', '鹿威配重', '彩绘玻璃折射', '观星折光镜', '星象投影终章'],
    tags: ['co-op', 'engawa', 'atelier', 'bakery', 'stargazing', 'observatory', 'expansion-assets'],
    inspirations: ['It Takes Two', 'Whisper of the Heart', 'The Witness'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 22],
    spawnLookAt: [0, 2.0, 12],
    boundsRadius: 46
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);

    const atmosphere = ctx.applyAtmosphere?.('sunset', {
      shadowFrustumExtent: 46,
      practicalLights: [
        { position: [0, 3.4, 15], color: ATELIER_COLORS.starBeam, intensity: 1.9, distance: 18 },
        { position: [-4, 6.2, -4], color: ATELIER_COLORS.stainedRose, intensity: 2.0, distance: 18 },
        { position: [0, 10.6, -30], color: ATELIER_COLORS.prismCyan, intensity: 2.4, distance: 22 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    ctx.applyBlueprint(blueprint, SKIP_BLUEPRINT_IDS, {
      autoCollide: true,
      excludeCollisionIds: [
        ...SKIP_BLUEPRINT_IDS,
        'd24_engawa_gate',
        'd24_stepping_path',
        'd24_engawa_veranda_west',
        'd24_engawa_veranda_east',
        'd24_camp_overlook_deck',
        'd24_obs_dome_shell',
        'd24_obs_zodiac_floor'
      ]
    });

    // === Coastal Sea & 3-Tier Villa Terraces ===
    const stoneMat = ctx.materials.matte(ATELIER_COLORS.terraceLimestone, { surface: 'stone' });
    const woodMat = ctx.materials.toon(ATELIER_COLORS.woodCedar, { surface: 'timber' });
    const seaMat = ctx.materials.water(ATELIER_COLORS.seaBlue, 0.86, { surface: 'water' });

    const seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), seaMat);
    seaMesh.rotation.x = -Math.PI / 2;
    seaMesh.position.set(0, -0.45, -6);
    seaMesh.receiveShadow = true;
    root.add(seaMesh);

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

    // Tier 1 Engawa Courtyard (Y = 0, z in [10, 26])
    addTerrace('d24_walk_tier1', 0, 18, 26, 0.0, 16, stoneMat);
    // Tier 2 Artisan Atelier & Bakery Café Terrace (Y = 3, z in [-14, 2])
    addTerrace('d24_walk_tier2', 0, -6, 26, 3.0, 16, stoneMat);
    // Tier 3 Stargazing Camp & Observatory Deck (Y = 6, z in [-36, -22])
    addTerrace('d24_walk_tier3', 0, -29, 28, 6.0, 14, stoneMat);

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
          woodMat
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

    addSlopeStairs('d24_walk_slope1', 10, 2, 0.0, 3.0);
    addSlopeStairs('d24_walk_slope2', -14, -22, 3.0, 6.0);

    // === Hero Open-Center Engawa Wooden Garden Gate (z = 18) ===
    const engawaGateGroup = new THREE.Group();
    engawaGateGroup.position.set(0, 0, 18);
    for (const sx of [-1.85, 1.85]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.75, 0.28), woodMat);
      post.position.set(sx, 1.375, 0);
      post.castShadow = true;
      engawaGateGroup.add(post);
    }
    const gateRoof = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.26, 1.25), woodMat);
    gateRoof.position.set(0, 2.82, 0);
    gateRoof.castShadow = true;
    engawaGateGroup.add(gateRoof);
    root.add(engawaGateGroup);

    // === Hero Beat 1: Sliding Shoji Screen (Real Occluder for evaluateDirectionalCone) ===
    const shojiGroup = new THREE.Group();
    shojiGroup.position.set(0, 0, 14);
    root.add(shojiGroup);

    const shojiFrameMat = ctx.materials.toon(ATELIER_COLORS.shojiFrame, { surface: 'timber' });
    const shojiPaperMat = ctx.materials.matte(ATELIER_COLORS.shojiPaper, { surface: 'plaster' });
    const shojiPanel = new THREE.Mesh(new THREE.BoxGeometry(4.0, 2.6, 0.28), shojiPaperMat);
    shojiPanel.position.set(0, 1.3, 0);
    shojiPanel.castShadow = true;
    shojiPanel.receiveShadow = true;
    shojiGroup.add(shojiPanel);

    const shojiTopRail = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.18, 0.34), shojiFrameMat);
    shojiTopRail.position.set(0, 2.65, 0);
    shojiGroup.add(shojiTopRail);

    ctx.collision?.addBlocker({
      id: 'd24_shoji_blocker',
      center: [0, 0, 14],
      size: [4.2, 2.7, 0.5]
    });

    // Veranda Prism Receiver behind the shoji screen (z = 11.2)
    const verandaPrismMat = ctx.materials.glow(ATELIER_COLORS.prismCyan, 0.65);
    const verandaPrism = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), verandaPrismMat);
    verandaPrism.position.set(0, 1.45, 11.2);
    root.add(verandaPrism);

    // === Beat 2: Stained-Glass Polychromatic Refraction Arc & Stair Barrier ===
    const gate2BarMat = ctx.materials.glow(ATELIER_COLORS.stainedRose, 0.9);
    const gate2Bar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 6.0, 10), gate2BarMat);
    gate2Bar.rotation.z = Math.PI / 2;
    gate2Bar.position.set(0, 4.35, -14);
    root.add(gate2Bar);
    ctx.collision?.addBlocker({
      id: 'd24_tier2_gate_blocker',
      center: [0, 3.0, -14],
      size: [6.4, 2.8, 0.6]
    });

    const stainedBeamMat = ctx.materials.glow(ATELIER_COLORS.stainedRose, 1.25);
    const stainedBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 9.6, 10), stainedBeamMat);
    stainedBeam.rotation.z = Math.PI / 2;
    stainedBeam.position.set(1.0, 4.2, -4.0);
    stainedBeam.visible = false;
    root.add(stainedBeam);

    // === Beat 3: Stargazing Camp Beacon Mirror Beam ===
    const campMirrorMat = ctx.materials.glow(ATELIER_COLORS.starBeam, 1.15);
    const campMirrorRing = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.07, 8, 16), campMirrorMat);
    campMirrorRing.position.set(6, 7.8, -24);
    root.add(campMirrorRing);

    const campToObsBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 8.2, 10), campMirrorMat);
    campToObsBeam.position.set(3.0, 8.4, -27.0);
    campToObsBeam.rotation.z = Math.PI / 2;
    campToObsBeam.rotation.y = Math.PI / 4;
    campToObsBeam.visible = false;
    root.add(campToObsBeam);

    // === Beat 4: Observatory Celestial Constellation Dome Finale ===
    const constellationGroup = new THREE.Group();
    constellationGroup.position.set(0, 12.2, -30);
    constellationGroup.visible = false;
    root.add(constellationGroup);

    const starOrbMat = ctx.materials.glow(ATELIER_COLORS.starMint, 1.5);
    const ringMat = ctx.materials.glow(ATELIER_COLORS.brassGold, 1.1);
    const outerZodiacRing = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.08, 8, 16), ringMat);
    outerZodiacRing.rotation.x = Math.PI / 2;
    constellationGroup.add(outerZodiacRing);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), starOrbMat);
      star.position.set(Math.cos(a) * 5.2, Math.sin(a * 2) * 1.4, Math.sin(a) * 5.2);
      constellationGroup.add(star);
    }

    // Player Star-Lens Dial Beam Visual
    const lensBeamMat = new THREE.MeshBasicMaterial({
      color: ATELIER_COLORS.starBeam,
      transparent: true,
      opacity: 0.36,
      wireframe: true
    });
    const lensBeamMesh = new THREE.Mesh(new THREE.ConeGeometry(1.2, 10.0, 12, 1, true), lensBeamMat);
    lensBeamMesh.rotation.x = Math.PI / 2;
    lensBeamMesh.visible = false;
    root.add(lensBeamMesh);

    // Companion Rally Pads
    const addPad = (x: number, y: number, z: number): THREE.Mesh => {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.75, 0.14, 12), woodMat);
      pad.position.set(x, y + 0.07, z);
      root.add(pad);
      return pad;
    };
    const padShishi = addPad(3.2, 0.0, 16.0);
    const padEasel = addPad(-2.2, 3.0, -4.0);
    const padCampPier = addPad(4.2, 6.0, -24.0);
    const padGlobe = addPad(4.0, 6.0, -26.5);

    // Mesh Occlusion Checker backed by Three.js Raycaster (works both in browser and headless)
    const fallbackRaycaster = new THREE.Raycaster();
    const raycastFn = (
      origin: THREE.Vector3,
      dir: THREE.Vector3,
      targets: THREE.Object3D | THREE.Object3D[] = [shojiPanel],
      maxDist = LENS_MAX_RANGE
    ) => {
      if (ctx.raycast) {
        return ctx.raycast(origin, dir, targets, maxDist);
      }
      fallbackRaycaster.set(origin, dir);
      fallbackRaycaster.near = 0.05;
      fallbackRaycaster.far = maxDist;
      const list = Array.isArray(targets) ? targets : [targets];
      return fallbackRaycaster.intersectObjects(list, true);
    };
    const isOccludedByShoji = createMeshOcclusionChecker(raycastFn, [shojiPanel]);

    // === AI Companion & Waypoint Router ===
    const companion = ctx.createCompanion([2.2, 0, 20.5]);
    const router = new CompanionWaypointRouter(companion);

    // === Co-op State ===
    let simTime = 0;
    let lensBeamTimer = 0;
    let activeToolFireCount = 0;
    let companionCmdCount = 0;

    let shojiSlidOpen = false;
    let beat1Complete = false;

    let companionAtEasel = false;
    let beat2Complete = false;

    let companionAtCampMirror = false;
    let beat3Complete = false;

    let companionAtGlobe = false;
    let finaleAwakened = false;

    let lastHitIds: string[] = [];
    let lastOccludedIds: string[] = [];
    let aimOverride: { origin: THREE.Vector3; direction: THREE.Vector3 } | null = null;

    const refreshHud = () => {
      ctx.hud.setObjectives([
        { id: 'd24_b1', label: '1. [F] 指挥同伴滑开障子门并平衡鹿威 + 星镜聚光点亮缘侧棱镜', done: beat1Complete },
        { id: 'd24_b2', label: '2. [F] 指挥同伴稳住彩绘玻璃折光座 + 星镜穿透彩绘玻璃画架', done: beat2Complete },
        { id: 'd24_b3', label: '3. [F] 指挥同伴前往观星营地举镜 + 星镜校准天文台穹顶天窗', done: beat3Complete },
        { id: 'd24_b4', label: '4. [F] 指挥同伴旋动青铜天球仪 + 星镜注入机械星象仪点亮星海', done: finaleAwakened }
      ]);

      const doneCount =
        (beat1Complete ? 1 : 0) +
        (beat2Complete ? 1 : 0) +
        (beat3Complete ? 1 : 0) +
        (finaleAwakened ? 1 : 0);
      ctx.hud.setStatusBadge(`缘侧工坊观星协同 · ${doneCount}/4`);

      const actions: CustomActionButton[] = [
        {
          id: 'd24_star_lens',
          label: '聚焦星镜光束 [Q]',
          active: lensBeamTimer > 0,
          onClick: () => triggerStarLens()
        },
        {
          id: 'd24_companion_cmd',
          label: '指挥同伴协作 [F]',
          active: router.isRouting(),
          onClick: () => issueCompanionCommand()
        }
      ];
      ctx.hud.setCustomActions(actions);
      syncCommandTargets();
    };

    const openShojiScreen = () => {
      if (shojiSlidOpen) return;
      shojiSlidOpen = true;
      shojiGroup.position.x = 3.8;
      shojiGroup.updateMatrixWorld(true);
      ctx.collision?.setBlockerEnabled('d24_shoji_blocker', false);
      ctx.hud.showToast('同伴滑开了障子门并平衡鹿威配重，星镜光路已畅通！');
    };

    const completeBeat1 = () => {
      if (beat1Complete) return;
      openShojiScreen();
      beat1Complete = true;
      verandaPrismMat.emissiveIntensity = 1.6;
      ctx.audio.playAwakenChord();
      ctx.hud.showToast('缘侧棱镜点亮！沿着木阶登上二层手作工坊与烘焙露台吧。');
      companion.say('障子门后真的藏着星镜棱镜！二层工坊的彩绘玻璃也在发光了！');
      refreshHud();
    };

    const completeBeat2 = () => {
      if (beat2Complete) return;
      beat2Complete = true;
      stainedBeam.visible = true;
      gate2Bar.visible = false;
      ctx.collision?.setBlockerEnabled('d24_tier2_gate_blocker', false);
      ctx.audio.playChime(2);
      ctx.hud.showToast('彩绘玻璃画架折射出虹彩星桥，通往三层观星营地的栈道开启！');
      companion.say('哇，彩绘玻璃的光穿过烘焙露台了！快去山顶观星营地吧！');
      refreshHud();
    };

    const completeBeat3 = () => {
      if (beat3Complete) return;
      beat3Complete = true;
      campToObsBeam.visible = true;
      campMirrorMat.emissiveIntensity = 1.7;
      ctx.audio.playChime(4);
      ctx.hud.showToast('观星营地折光镜校准成功，天文台开槽穹顶已对准夜空！');
      companion.say('天文台穹顶打开了！我去旋动青铜天球仪，准备点亮机械星象仪！');
      refreshHud();
    };

    const completeBeat4 = () => {
      if (finaleAwakened) return;
      finaleAwakened = true;
      constellationGroup.visible = true;
      companion.setState('celebrate');
      ctx.audio.playAwakenChord();
      ctx.hud.showToast('机械星象仪启动！满天黄道星座穹顶在海岸别墅上空绽放！');
      companion.say('整个海湾都在星象穹顶下面闪闪发光，太梦幻了！');
      refreshHud();
    };

    const dispatchShishiShoji = () => {
      router.setRoute(
        [
          {
            id: 'd24_wp_shishi',
            position: new THREE.Vector3(3.2, 0.0, 16.0),
            toleranceM: 1.0,
            speech: '我去平衡鹿威配重并滑开障子门，你准备好用星镜聚光！',
            onArrive: () => {
              openShojiScreen();
            }
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchStainedEasel = () => {
      router.setRoute(
        [
          {
            id: 'd24_wp_slope1',
            position: new THREE.Vector3(0.0, 3.0, 1.5),
            toleranceM: 1.2
          },
          {
            id: 'd24_wp_easel',
            position: new THREE.Vector3(-2.2, 3.0, -4.0),
            toleranceM: 1.1,
            speech: '我来扶稳彩绘玻璃画架的折光座，快把星镜光打过来！',
            onArrive: () => {
              companionAtEasel = true;
              ctx.hud.showToast('同伴已在彩绘玻璃画架就位，聚焦星镜光束 [Q]/左键 或按 [E] 穿透画架！');
            }
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchCampMirror = () => {
      router.setRoute(
        [
          {
            id: 'd24_wp_slope2',
            position: new THREE.Vector3(0.0, 6.0, -22.5),
            toleranceM: 1.2
          },
          {
            id: 'd24_wp_camp_pier',
            position: new THREE.Vector3(4.2, 6.0, -24.0),
            toleranceM: 1.1,
            speech: '我去观星营地穹顶墩举起折光镜，把星光引向天文台！',
            onArrive: () => {
              companionAtCampMirror = true;
              ctx.hud.showToast('同伴已举稳营地折光镜，朝天文墩聚焦星镜光束或按 [E] 校准！');
            }
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchBronzeGlobe = () => {
      router.setRoute(
        [
          {
            id: 'd24_wp_globe',
            position: new THREE.Vector3(4.0, 6.0, -26.5),
            toleranceM: 1.1,
            speech: '我来旋动青铜天球仪对齐黄道，你把星光注入星象投影仪！',
            onArrive: () => {
              companionAtGlobe = true;
              ctx.hud.showToast('同伴已就位青铜天球仪，朝机械星象仪聚焦星镜或按 [E] 开启满天星海！');
            }
          }
        ],
        { holdAtEnd: true }
      );
    };

    const dispatchTargetById = (targetId: string): boolean => {
      if (targetId === 'd24_cmd_shishi' && !beat1Complete) {
        dispatchShishiShoji();
        return true;
      }
      if (targetId === 'd24_cmd_easel' && beat1Complete && !beat2Complete) {
        dispatchStainedEasel();
        return true;
      }
      if (targetId === 'd24_cmd_camp' && beat2Complete && !beat3Complete) {
        dispatchCampMirror();
        return true;
      }
      if (targetId === 'd24_cmd_globe' && beat3Complete && !finaleAwakened) {
        dispatchBronzeGlobe();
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
        dispatchShishiShoji();
      } else if (!beat2Complete) {
        dispatchStainedEasel();
      } else if (!beat3Complete) {
        dispatchCampMirror();
      } else if (!finaleAwakened) {
        dispatchBronzeGlobe();
      } else {
        companion.say('星象穹顶一直在旋转呢，要不要在烘焙露台喝杯下午茶再赏星？');
      }
      refreshHud();
    };

    const evaluateStarLens = (origin: THREE.Vector3, direction: THREE.Vector3) => {
      shojiGroup.updateMatrixWorld(true);
      const targets: ConeTargetSpec[] = [
        { id: 'veranda_prism', position: new THREE.Vector3(0, 1.45, 11.2), radius: 1.2, enabled: !beat1Complete },
        { id: 'stained_easel', position: new THREE.Vector3(-4, 3.8, -4), radius: 1.8, enabled: beat1Complete && !beat2Complete },
        { id: 'camp_mirror', position: new THREE.Vector3(6, 7.8, -24), radius: 2.2, enabled: beat2Complete && !beat3Complete },
        { id: 'star_projector', position: new THREE.Vector3(0, 7.6, -30), radius: 2.8, enabled: beat3Complete && !finaleAwakened }
      ];

      const res = evaluateDirectionalCone(
        {
          origin,
          direction,
          halfAngleRad: LENS_HALF_ANGLE_RAD,
          maxRange: LENS_MAX_RANGE,
          isOccluded: isOccludedByShoji
        },
        targets
      );

      lastHitIds = Array.from(res.hitIds).sort();
      lastOccludedIds = Array.from(res.occludedIds).sort();

      if (res.occludedIds.has('veranda_prism')) {
        ctx.hud.showToast('星镜光束被障子拉门挡住了！先按 [F] 指挥同伴滑开障子门并平衡鹿威。');
      } else if (res.hitIds.has('veranda_prism') && shojiSlidOpen) {
        completeBeat1();
      }

      if (res.hitIds.has('stained_easel') && companionAtEasel) {
        completeBeat2();
      } else if (res.hitIds.has('stained_easel') && !companionAtEasel) {
        ctx.hud.showToast('先按 [F] 指挥同伴扶稳彩绘玻璃画架折光座！');
      }

      if (res.hitIds.has('camp_mirror') && companionAtCampMirror) {
        completeBeat3();
      } else if (res.hitIds.has('camp_mirror') && !companionAtCampMirror) {
        ctx.hud.showToast('先按 [F] 指挥同伴前往观星营地举起折光镜！');
      }

      if (res.hitIds.has('star_projector') && companionAtGlobe) {
        completeBeat4();
      } else if (res.hitIds.has('star_projector') && !companionAtGlobe) {
        ctx.hud.showToast('先按 [F] 指挥同伴旋动青铜天球仪！');
      }
    };

    const triggerStarLens = (info?: ActiveToolUseInfo) => {
      activeToolFireCount++;
      lensBeamTimer = 0.5;
      ctx.audio.playChime(3);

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

      lensBeamMesh.position.copy(origin).addScaledVector(direction, 5.1);
      lensBeamMesh.lookAt(origin.clone().addScaledVector(direction, 14));
      lensBeamMesh.visible = true;

      evaluateStarLens(origin, direction);
      refreshHud();
    };

    // Register static command targets once at setup (toggled via setCommandTargetEnabled on beat transitions)
    ctx.registerCommandTarget?.({
      id: 'd24_cmd_shishi',
      label: '鹿威与障子门位',
      actionVerb: '让同伴滑开障子门并平衡鹿威',
      object: padShishi,
      position: new THREE.Vector3(3.2, 0.9, 16.0),
      ringPosition: new THREE.Vector3(3.2, 0.0, 16.0),
      arrivalPoint: new THREE.Vector3(3.2, 0.0, 16.0),
      companionState: 'hold',
      radius: 2.2,
      ringRadius: 0.95,
      enabled: true
    });
    ctx.registerCommandTarget?.({
      id: 'd24_cmd_easel',
      label: '彩绘玻璃折光座',
      actionVerb: '让同伴扶稳彩绘玻璃折光座',
      object: padEasel,
      position: new THREE.Vector3(-2.2, 3.9, -4.0),
      ringPosition: new THREE.Vector3(-2.2, 3.0, -4.0),
      arrivalPoint: new THREE.Vector3(-2.2, 3.0, -4.0),
      companionState: 'hold_mirror',
      radius: 2.4,
      ringRadius: 0.95,
      enabled: false
    });
    ctx.registerCommandTarget?.({
      id: 'd24_cmd_camp',
      label: '观星营地折光墩',
      actionVerb: '让同伴举起营地折光镜',
      object: padCampPier,
      position: new THREE.Vector3(4.2, 6.9, -24.0),
      ringPosition: new THREE.Vector3(4.2, 6.0, -24.0),
      arrivalPoint: new THREE.Vector3(4.2, 6.0, -24.0),
      companionState: 'hold_mirror',
      radius: 2.4,
      ringRadius: 0.95,
      enabled: false
    });
    ctx.registerCommandTarget?.({
      id: 'd24_cmd_globe',
      label: '青铜天球仪台',
      actionVerb: '让同伴旋动青铜天球仪',
      object: padGlobe,
      position: new THREE.Vector3(4.0, 6.9, -26.5),
      ringPosition: new THREE.Vector3(4.0, 6.0, -26.5),
      arrivalPoint: new THREE.Vector3(4.0, 6.0, -26.5),
      companionState: 'hold',
      radius: 2.4,
      ringRadius: 0.95,
      enabled: false
    });

    function syncCommandTargets(): void {
      ctx.setCommandTargetEnabled?.('d24_cmd_shishi', !beat1Complete);
      ctx.setCommandTargetEnabled?.('d24_cmd_easel', beat1Complete && !beat2Complete);
      ctx.setCommandTargetEnabled?.('d24_cmd_camp', beat2Complete && !beat3Complete);
      ctx.setCommandTargetEnabled?.('d24_cmd_globe', beat3Complete && !finaleAwakened);
    }

    ctx.audio.startAmbience('waves');

    const unsubTool = ctx.onActiveToolUse?.((info) => {
      triggerStarLens(info);
    });
    const unsubCompanion = ctx.onCompanionCommand?.((info) => {
      issueCompanionCommand(info);
    });

    // [E] interactables act as gated completion triggers / explicit co-op assist dispatches
    ctx.registerInteractable({
      id: 'd24_interact_shishi',
      label: '滑开障子门并平衡鹿威配重',
      object: padShishi,
      radius: 4.5,
      onInteract: () => {
        if (beat1Complete) return;
        if (shojiSlidOpen) {
          completeBeat1();
        } else {
          dispatchShishiShoji();
          if (ctx.audio.playCommandDispatch) {
            ctx.audio.playCommandDispatch();
          } else {
            ctx.audio.playInteract();
          }
          ctx.hud.showToast('已派同伴前往滑开障子门并平衡鹿威！开门后再按 [E] 或 [Q] 点亮缘侧棱镜。');
          refreshHud();
        }
      }
    });
    ctx.registerInteractable({
      id: 'd24_interact_easel',
      label: '折射彩绘玻璃画架星桥',
      object: padEasel,
      radius: 4.5,
      onInteract: () => {
        if (!beat1Complete) {
          ctx.hud.showToast('请先点亮一层缘侧棱镜！');
          return;
        }
        if (beat2Complete) return;
        if (companionAtEasel) {
          completeBeat2();
        } else {
          dispatchStainedEasel();
          if (ctx.audio.playCommandDispatch) {
            ctx.audio.playCommandDispatch();
          } else {
            ctx.audio.playInteract();
          }
          ctx.hud.showToast('已派同伴扶稳彩绘玻璃画架折光座！就位后再按 [E] 或 [Q] 折射星桥。');
          refreshHud();
        }
      }
    });
    ctx.registerInteractable({
      id: 'd24_interact_camp',
      label: '校准观星营地折光镜墩',
      object: padCampPier,
      radius: 4.5,
      onInteract: () => {
        if (!beat2Complete) {
          ctx.hud.showToast('请先完成二层彩绘玻璃画架折射！');
          return;
        }
        if (beat3Complete) return;
        if (companionAtCampMirror) {
          completeBeat3();
        } else {
          dispatchCampMirror();
          if (ctx.audio.playCommandDispatch) {
            ctx.audio.playCommandDispatch();
          } else {
            ctx.audio.playInteract();
          }
          ctx.hud.showToast('已派同伴前往观星营地举起折光镜！就位后再按 [E] 或 [Q] 校准天文台。');
          refreshHud();
        }
      }
    });
    ctx.registerInteractable({
      id: 'd24_interact_projector',
      label: '点亮机械星象仪满天星海',
      object: padGlobe,
      radius: 5.0,
      onInteract: () => {
        if (!beat3Complete) {
          ctx.hud.showToast('请先校准观星营地折光镜！');
          return;
        }
        if (finaleAwakened) return;
        if (companionAtGlobe) {
          completeBeat4();
        } else {
          dispatchBronzeGlobe();
          if (ctx.audio.playCommandDispatch) {
            ctx.audio.playCommandDispatch();
          } else {
            ctx.audio.playInteract();
          }
          ctx.hud.showToast('已派同伴旋动青铜天球仪！就位后再按 [E] 或 [Q] 点亮机械星象仪。');
          refreshHud();
        }
      }
    });

    ctx.hud.setHint('左键 / [Q] 聚焦星镜光束 · [F] 指挥 AI 同伴滑门/举镜/旋天球仪 · [E] 机关交互');
    refreshHud();

    const stepCore = (dt: number) => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      simTime += safeDt;

      if (lensBeamTimer > 0) {
        lensBeamTimer = Math.max(0, lensBeamTimer - safeDt);
        lensBeamMesh.visible = lensBeamTimer > 0;
      }

      verandaPrism.rotation.y += safeDt * (beat1Complete ? 2.0 : 0.7);
      campMirrorRing.rotation.y += safeDt * (beat3Complete ? 1.8 : 0.5);

      if (finaleAwakened) {
        constellationGroup.rotation.y += safeDt * 0.35;
      }

      router.update();
    };

    const debugHandle: D24DebugHandle = {
      setAimOverride(origin, direction) {
        aimOverride = { origin: origin.clone(), direction: direction.clone().normalize() };
      },
      clearAimOverride() {
        aimOverride = null;
      },
      fireStarLens() {
        triggerStarLens();
      },
      triggerCompanionCommand() {
        issueCompanionCommand();
      },
      stepSimulation(dt, playerPos = new THREE.Vector3(0, 1.65, 22), playerForward = new THREE.Vector3(0, 0, -1)) {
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
          shojiSlidOpen,
          beat1Complete,
          companionAtEasel,
          beat2Complete,
          companionAtCampMirror,
          beat3Complete,
          companionAtGlobe,
          finaleAwakened,
          activeToolFireCount,
          companionCmdCount,
          lastHitIds,
          lastOccludedIds,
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

        // 0. Verify closed shoji wall occludes star-lens beam aimed at veranda prism
        debugHandle.setAimOverride(new THREE.Vector3(0, 1.45, 19.0), new THREE.Vector3(0, 0, -1));
        debugHandle.fireStarLens();
        stepFrames(2, new THREE.Vector3(0, 1.65, 19.0));
        const shojiBlockedBeam = lastOccludedIds.includes('veranda_prism') && !beat1Complete;
        steps.push(`shoji_occlusion=${shojiBlockedBeam}`);

        // 1. Beat 1: Command companion to slide shoji open & balance shishi-odoshi, then focus star-lens
        debugHandle.triggerCompanionCommand();
        stepFrames(140, new THREE.Vector3(0, 1.65, 19.0));
        debugHandle.setAimOverride(new THREE.Vector3(0, 1.45, 19.0), new THREE.Vector3(0, 0, -1));
        debugHandle.fireStarLens();
        stepFrames(4, new THREE.Vector3(0, 1.65, 19.0));
        steps.push(`beat1_shoji_prism=${beat1Complete}`);

        // 2. Beat 2: Command companion to stained-glass easel, then project star-lens across atelier
        debugHandle.triggerCompanionCommand();
        stepFrames(280, new THREE.Vector3(0, 4.65, 0));
        debugHandle.setAimOverride(
          new THREE.Vector3(0, 4.65, 0),
          new THREE.Vector3(-4, 3.8, -4).sub(new THREE.Vector3(0, 4.65, 0)).normalize()
        );
        debugHandle.fireStarLens();
        stepFrames(4, new THREE.Vector3(0, 4.65, 0));
        steps.push(`beat2_stained_glass=${beat2Complete}`);

        // 3. Beat 3: Command companion to stargazing camp pier mirror, then focus star-lens
        debugHandle.triggerCompanionCommand();
        stepFrames(320, new THREE.Vector3(0, 7.65, -22));
        debugHandle.setAimOverride(
          new THREE.Vector3(0, 7.65, -22),
          new THREE.Vector3(6, 7.8, -24).sub(new THREE.Vector3(0, 7.65, -22)).normalize()
        );
        debugHandle.fireStarLens();
        stepFrames(4, new THREE.Vector3(0, 7.65, -22));
        steps.push(`beat3_camp_mirror=${beat3Complete}`);

        // 4. Beat 4: Command companion to bronze globe console, then focus star-lens into star projector
        debugHandle.triggerCompanionCommand();
        stepFrames(160, new THREE.Vector3(0, 7.65, -23));
        debugHandle.setAimOverride(
          new THREE.Vector3(0, 7.65, -23),
          new THREE.Vector3(0, 7.6, -30).sub(new THREE.Vector3(0, 7.65, -23)).normalize()
        );
        debugHandle.fireStarLens();
        stepFrames(4, new THREE.Vector3(0, 7.65, -23));
        steps.push(`beat4_star_projector=${finaleAwakened}`);

        debugHandle.clearAimOverride();

        const passed =
          shojiBlockedBeam &&
          shojiSlidOpen &&
          beat1Complete &&
          beat2Complete &&
          beat3Complete &&
          finaleAwakened;

        return {
          passed,
          steps,
          details: {
            shojiBlockedBeam,
            shojiSlidOpen,
            beat1Complete,
            companionAtEasel,
            beat2Complete,
            companionAtCampMirror,
            beat3Complete,
            companionAtGlobe,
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

export default d24CoastalAtelierStargazingCoop;
