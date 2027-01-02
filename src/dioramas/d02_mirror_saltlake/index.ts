import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import type { DioramaContext, DioramaInstance, DioramaModule } from '../../engine/types';
import blueprintData from './blueprint.json';

type TimeSlot = 'afternoon' | 'sunset' | 'starlight';

interface TimePreset {
  label: string;
  sky: number;
  fog: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  waterColor: number;
}

const TIME_PRESETS: Record<TimeSlot, TimePreset> = {
  afternoon: {
    label: '午后晴空',
    sky: 0x9cd3f5,
    fog: 0xe8f5fc,
    sunColor: 0xfff3d4,
    sunIntensity: 1.5,
    hemiSky: 0xe8f5fc,
    hemiGround: 0x8baad0,
    waterColor: 0x89c7eb
  },
  sunset: {
    label: '橘子黄昏',
    sky: 0xf4a58a,
    fog: 0xf9cdb8,
    sunColor: 0xffc680,
    sunIntensity: 1.35,
    hemiSky: 0xffd7ba,
    hemiGround: 0x736b96,
    waterColor: 0xc996b2
  },
  starlight: {
    label: '星夜极光',
    sky: 0x262b4f,
    fog: 0x353c6b,
    sunColor: 0xb7c9ff,
    sunIntensity: 0.72,
    hemiSky: 0x6b7cb8,
    hemiGround: 0x2b2848,
    waterColor: 0x415b8c
  }
};

const TIME_ORDER: TimeSlot[] = ['afternoon', 'sunset', 'starlight'];

const d02MirrorSaltLake: DioramaModule = {
  meta: {
    id: 'd02_mirror_saltlake',
    title: 'D02 天空之镜盐湖岛',
    subtitle: '黑胶日晷切换时段 × 倒影虚实石阶 × 星空钟楼拍照共鸣',
    theme: '镜面盐湖 / 时段切换 × 拍照构图',
    mechanics: ['黑胶日晷三时段瞬切', '水下倒影隐藏路径', '拍照模式构图解谜', '星夜浮空灯笼唤醒'],
    tags: ['3D', 'reflection', 'time-slice', 'photography', 'companion'],
    inspirations: ['TOEM (拍照交互)', 'Monument Valley (倒影对称)', 'Gris (色彩情感转场)'],
    status: 'seed',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 17.5],
    spawnLookAt: [0, 3.2, -5],
    boundsRadius: 24
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(() => 0);

    const root = new THREE.Group();
    ctx.scene.add(root);

    // Register full blueprint for Godot 1:1 export & audit (all visuals below match its coordinates)
    ctx.setBlueprint(blueprintData as DioramaBlueprint);
    ctx.registerBlueprintColliders?.(blueprintData as DioramaBlueprint);

    const atmosphere = ctx.applyAtmosphere?.(
      {
        mood: 'daytime',
        skyZenith: 0x6cb8eb,
        skyHorizon: TIME_PRESETS.afternoon.sky,
        skyGround: 0xaad4ed,
        fogColor: TIME_PRESETS.afternoon.fog,
        fogDensity: 0.0075,
        sunColor: TIME_PRESETS.afternoon.sunColor,
        sunIntensity: TIME_PRESETS.afternoon.sunIntensity,
        sunPosition: [16, 22, 12],
        hemiSkyColor: TIME_PRESETS.afternoon.hemiSky,
        hemiGroundColor: TIME_PRESETS.afternoon.hemiGround,
        hemiIntensity: 1.0
      },
      {
        shadowFrustumExtent: 30,
        practicalLights: [
          { position: [0, 3.2, -4.5], color: ctx.palette.lampWarm, intensity: 1.5, distance: 12 },
          { position: [2.4, 1.5, 15.0], color: ctx.palette.lampWarm, intensity: 1.1, distance: 8 }
        ]
      }
    );

    // Mirror salt lake surface
    const waterMat = ctx.materials.water(0x89c7eb, 0.74, { surface: 'water' });
    const water = new THREE.Mesh(new THREE.CircleGeometry(30, 48), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.04;
    water.receiveShadow = true;
    root.add(water);

    // Shallow reflective floor underneath so reflections pop visually
    const lakeBed = new THREE.Mesh(
      new THREE.CircleGeometry(30, 48),
      ctx.materials.matte(0xcfe8f7, { surface: 'stone', overlayStrength: 0.45 })
    );
    lakeBed.rotation.x = -Math.PI / 2;
    lakeBed.position.y = -0.65;
    root.add(lakeBed);

    // Starting stone dock
    const dock = new THREE.Mesh(
      new THREE.CylinderGeometry(4.2, 4.6, 0.35, 16),
      ctx.materials.toon(ctx.palette.wallCream, { surface: 'stone' })
    );
    dock.position.set(0, -0.1, 16.5);
    dock.receiveShadow = true;
    root.add(dock);

    // Central Bell Tower Island
    const island = new THREE.Mesh(
      new THREE.CylinderGeometry(5.6, 6.2, 0.45, 20),
      ctx.materials.toon(ctx.palette.linenWhite, { surface: 'stone' })
    );
    island.position.set(0, -0.08, -4.5);
    island.receiveShadow = true;
    root.add(island);

    const bellTower = ctx.assets.createBellTower();
    bellTower.group.position.set(0, 0.1, -4.5);
    root.add(bellTower.group);

    // Mirrored inverted ghost reflection beneath the salt lake!
    const bellReflection = ctx.assets.createBellTower();
    bellReflection.group.position.set(0, -0.15, -4.5);
    bellReflection.group.scale.y = -0.82;
    bellReflection.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (obj.userData?.isContactShadow) {
          obj.visible = false;
          return;
        }
        obj.material = ctx.materials.toon(0xdbe9ff, { transparent: true, opacity: 0.34 });
      }
    });
    root.add(bellReflection.group);

    // Stepping stones connecting dock -> island (glow softly in sunset/starlight)
    const steppingStones: THREE.Mesh[] = [];
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const z = 12.2 - t * 11.2;
      const x = Math.sin(t * Math.PI * 1.5) * 2.4;
      const stone = new THREE.Mesh(
        new THREE.CylinderGeometry(0.95, 1.05, 0.18, 10),
        ctx.materials.toon(ctx.palette.wallCream, { surface: 'stone' })
      );
      stone.position.set(x, -0.04, z);
      root.add(stone);
      steppingStones.push(stone);
    }

    // Vinyl Time Sundial on the east side of the dock
    const sundial = ctx.assets.createVinylSundial();
    sundial.group.position.set(2.4, 0.05, 15.0);
    root.add(sundial.group);

    // Starlight-only glowing reflection markers & floating sky lanterns
    const skyLanterns: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }> = [];
    for (let i = 0; i < 20; i++) {
      const angle = (i / 20) * Math.PI * 2;
      const radius = 7.5 + (i % 4) * 3.5;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.52, 0.36),
        ctx.materials.glow(ctx.palette.lampWarm, 1.35)
      );
      const baseY = 1.6 + (i % 5) * 1.4;
      mesh.position.set(Math.cos(angle) * radius, baseY, -4.5 + Math.sin(angle) * radius);
      mesh.visible = false;
      root.add(mesh);
      skyLanterns.push({ mesh, baseY, phase: i * 0.7 });
    }

    // Photo vantage stone arch (west side)
    const archGroup = new THREE.Group();
    archGroup.position.set(-8.5, 0, 4.5);
    archGroup.rotation.y = 0.65;
    for (const px of [-1.2, 1.2]) {
      const col = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 3.2, 0.28),
        ctx.materials.toon(ctx.palette.wallCream, { surface: 'stone' })
      );
      col.position.set(px, 1.6, 0);
      archGroup.add(col);
    }
    const lintel = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 0.28, 0.34),
      ctx.materials.toon(ctx.palette.hydrangeaBlue, { surface: 'stone' })
    );
    lintel.position.set(0, 3.2, 0);
    archGroup.add(lintel);
    root.add(archGroup);

    let timeSlot: TimeSlot = 'afternoon';
    let visitedStarlight = false;
    let bellRung = false;
    let reflectionCaptured = false;
    let bellSwing = 0;

    const companion = ctx.createCompanion([-2.2, 0, 15.2]);

    const syncObjectives = () => {
      ctx.hud.setObjectives([
        { id: 'obj_time', label: '拨动黑胶日晷，切到「星夜极光」', done: visitedStarlight },
        { id: 'obj_bell', label: '踏过镜面石阶，敲响湖心钟楼', done: bellRung },
        { id: 'obj_photo', label: '星夜下拍下钟楼倒影（[P] 拍照模式 → [F] 快门，或点击下方拍照）', done: reflectionCaptured }
      ]);
    };

    const applyTimeSlot = (slot: TimeSlot, silent = false) => {
      timeSlot = slot;
      const preset = TIME_PRESETS[slot];
      ctx.scene.background = new THREE.Color(preset.sky);
      const targetFogDensity = slot === 'starlight' ? 0.011 : 0.0075;
      if (ctx.scene.fog instanceof THREE.FogExp2) {
        ctx.scene.fog.color.setHex(preset.fog);
        ctx.scene.fog.density = targetFogDensity;
      } else {
        ctx.scene.fog = new THREE.FogExp2(preset.fog, targetFogDensity);
      }
      if (atmosphere) {
        atmosphere.sunLight.color.setHex(preset.sunColor);
        atmosphere.sunLight.intensity = preset.sunIntensity;
        atmosphere.hemiLight.color.setHex(preset.hemiSky);
        atmosphere.hemiLight.groundColor.setHex(preset.hemiGround);
      }
      waterMat.color.setHex(preset.waterColor);

      for (const stone of steppingStones) {
        const mat = stone.material as THREE.MeshToonMaterial;
        mat.emissive.setHex(slot === 'starlight' ? ctx.palette.lampWarm : 0x000000);
        mat.emissiveIntensity = slot === 'starlight' ? 0.35 : 0;
      }

      ctx.hud.setStatusBadge(`盐湖时段 · ${preset.label}`);
      if (slot === 'starlight') {
        visitedStarlight = true;
        if (!silent) {
          companion.say('星夜下的倒影好清楚！快去敲响湖心钟楼，再拍张纪念照吧！', 4.8);
        }
      } else if (!silent) {
        companion.say(`切换到了「${preset.label}」，湖面颜色整个变了呢。`, 3.5);
      }

      if (!silent) {
        ctx.audio.playInteract();
        ctx.hud.showToast(`时段已切换：${preset.label}`);
      }
      syncObjectives();
    };

    const cycleTimeSlot = () => {
      const idx = TIME_ORDER.indexOf(timeSlot);
      const next = TIME_ORDER[(idx + 1) % TIME_ORDER.length];
      applyTimeSlot(next);
    };

    const ringBell = () => {
      bellRung = true;
      bellSwing = 0.65;
      ctx.audio.playChime(0);
      ctx.audio.playChime(4);
      ctx.hud.showToast('湖心古钟悠悠回荡在盐湖上空');
      companion.say('钟声在水面上荡开了！如果现在是星夜，拍张照片一定绝美！', 4.8);
      syncObjectives();
    };

    const checkReflectionPhoto = (cameraDir?: THREE.Vector3) => {
      if (timeSlot !== 'starlight') {
        ctx.hud.showToast('提示：先切到「星夜极光」再拍倒影才会触发极光共鸣！', 3800);
        return false;
      }
      // Accept either looking roughly toward the bell tower or triggered from custom button
      let aligned = true;
      if (cameraDir) {
        const toBell = new THREE.Vector3(0, 1.5, -4.5).sub(ctx.camera.position).normalize();
        aligned = cameraDir.dot(toBell) > 0.35;
      }
      if (!aligned) {
        ctx.hud.showToast('镜头再往湖心钟楼与倒影方向对准一点哦！', 3000);
        return false;
      }
      if (!reflectionCaptured) {
        reflectionCaptured = true;
        for (const l of skyLanterns) {
          l.mesh.visible = true;
        }
        ctx.audio.playAwakenChord();
        companion.setState('celebrate');
        companion.say('拍到了！满湖天灯全升起来了，像把星星装进了相册！', 5.5);
        ctx.hud.showToast('倒影构图成功！星夜盐湖已完全唤醒', 4800);
        syncObjectives();
      }
      return true;
    };

    ctx.registerInteractable({
      id: 'vinyl_sundial',
      label: '拨动黑胶日晷（切换午后/黄昏/星空）',
      object: sundial.group,
      radius: 4.5,
      onInteract: cycleTimeSlot
    });

    ctx.registerInteractable({
      id: 'lake_bell_tower',
      label: '敲响湖心钟楼',
      object: bellTower.group,
      radius: 5.5,
      onInteract: ringBell
    });

    ctx.registerInteractable({
      id: 'photo_vantage_arch',
      label: '在石拱取景框拍下钟楼倒影',
      object: archGroup,
      radius: 4.8,
      onInteract: () => {
        ctx.audio.playShutter();
        checkReflectionPhoto();
      }
    });

    const unsubPhoto = ctx.onPhotoTaken(({ cameraDir }) => {
      checkReflectionPhoto(cameraDir);
    });

    ctx.hud.setCustomActions([
      {
        id: 'cycle_time',
        label: '切换时段 (T)',
        hotkey: 'KeyT',
        onClick: cycleTimeSlot
      },
      {
        id: 'snap_reflection',
        label: '拍下盐湖倒影',
        onClick: () => {
          ctx.audio.playShutter();
          checkReflectionPhoto();
        }
      }
    ]);

    ctx.hud.setHint('WASD 踏水漫步 · 拖拽/IJKL/视角按钮转视角 · [E] 交互黑胶日晷/钟楼 · [P] 进拍照模式后按 [F] 或快门拍倒影');
    ctx.audio.startAmbience('waves');
    applyTimeSlot('afternoon', true);
    companion.setState('follow');
    companion.say('这里的盐湖像镜子一样！先去右边拨动那台黑胶日晷试试看？', 5.0);

    return {
      update(dt, state) {
        sundial.disc.rotation.y += dt * 0.9;
        if (bellSwing > 0.001) {
          bellTower.bell.rotation.z = Math.sin(state.elapsed * 9) * bellSwing;
          bellSwing = Math.max(0, bellSwing - dt * 0.28);
        }
        for (const l of skyLanterns) {
          if (!l.mesh.visible) continue;
          l.mesh.position.y = l.baseY + Math.sin(state.elapsed * 0.9 + l.phase) * 0.6 + (state.elapsed * 0.12) % 3.5;
          l.mesh.rotation.y += dt * 0.45;
        }
      },

      getStateSnapshot() {
        return {
          timeSlot,
          visitedStarlight,
          bellRung,
          reflectionCaptured
        };
      },

      runHeadlessSelfTest() {
        const steps: string[] = [];
        applyTimeSlot('sunset', true);
        steps.push('Switched to sunset');
        applyTimeSlot('starlight', true);
        steps.push('Switched to starlight');
        ringBell();
        steps.push('Rung lake bell');
        const photoOk = checkReflectionPhoto();
        steps.push(`Captured reflection photo: ${photoOk}`);
        return {
          passed: visitedStarlight && bellRung && reflectionCaptured,
          steps,
          details: { timeSlot, visitedStarlight, bellRung, reflectionCaptured }
        };
      },

      dispose() {
        unsubPhoto();
        atmosphere?.dispose();
      }
    };
  }
};

export default d02MirrorSaltLake;
