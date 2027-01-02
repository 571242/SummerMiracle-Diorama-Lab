import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import type {
  AtmosphereHandle,
  CustomActionButton,
  DioramaContext,
  DioramaInstance,
  DioramaModule
} from '../../engine/types';
import { TidalStationAudio, type SoundStemId } from './audioStems';
import blueprintData from './blueprint.json';

interface StemConfig {
  id: SoundStemId;
  interactableId: string;
  name: string;
  shortLabel: string;
  hotkey: string;
  color: number;
  position: [number, number, number];
  collectLine: string;
}

interface StemRuntime {
  config: StemConfig;
  pos: THREE.Vector3;
  collected: boolean;
  consoleActive: boolean;
  ripples: THREE.Mesh[];
  beaconGlow: THREE.Mesh;
  consoleLed: THREE.Mesh;
  faderKnob: THREE.Mesh;
}

const STEM_CONFIGS: StemConfig[] = [
  {
    id: 'waves',
    interactableId: 'sound_waves',
    name: '海浪潮汐声',
    shortLabel: '海浪',
    hotkey: 'Digit1',
    color: 0x6fb3e0,
    position: [-6, 0.2, 10],
    collectLine: '海浪拍打木栈桥的声音收好了，像把整个夏天装进了贝壳！'
  },
  {
    id: 'cicadas',
    interactableId: 'sound_cicadas',
    name: '树梢蝉鸣声',
    shortLabel: '蝉鸣',
    hotkey: 'Digit2',
    color: 0x6c9a76,
    position: [8, 0.2, 6],
    collectLine: '听，午后树影里的蝉鸣，一听到就觉得阳光暖洋洋的。'
  },
  {
    id: 'chimes',
    interactableId: 'sound_chimes',
    name: '拱门风铃声',
    shortLabel: '风铃',
    hotkey: 'Digit3',
    color: 0xe9c97b,
    position: [0, 0.2, 8],
    collectLine: '玻璃风铃好清脆！风穿过海站拱门时一直在轻轻唱呢。'
  },
  {
    id: 'ticket',
    interactableId: 'sound_ticket',
    name: '检票机打孔声',
    shortLabel: '售票机',
    hotkey: 'Digit4',
    color: 0xe89b8b,
    position: [-6, 0.2, 2],
    collectLine: '咔哒咔哒的旧式检票声！好像下一秒就要检票上车啦。'
  },
  {
    id: 'rails',
    interactableId: 'sound_rails',
    name: '浅海铁轨声',
    shortLabel: '铁轨',
    hotkey: 'Digit5',
    color: 0x8baad0,
    position: [8, 0.2, 0],
    collectLine: '铁轨在水面下轻轻共鸣……远处的旧电车好像听见我们了！'
  }
];

function createTidalRailSegment(ctx: DioramaContext, lengthM = 8.0): THREE.Group {
  const group = new THREE.Group();
  const tieMat = ctx.materials.toon(ctx.palette.woodAccent, { surface: 'timber' });
  const railMat = ctx.materials.matte(0x5d6778, { surface: 'stone', overlayStrength: 0.4 });

  const tieCount = 8;
  for (let i = 0; i < tieCount; i++) {
    const x = -lengthM * 0.5 + (i + 0.5) * (lengthM / tieCount);
    const tie = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 2.1), tieMat);
    tie.position.set(x, 0.06, 0);
    tie.receiveShadow = true;
    group.add(tie);
  }

  for (const rz of [-0.72, 0.72]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(lengthM, 0.12, 0.11), railMat);
    rail.position.set(0, 0.18, rz);
    rail.castShadow = true;
    group.add(rail);
  }

  return group;
}

function createTicketPunchKiosk(ctx: DioramaContext): { group: THREE.Group; glow: THREE.Mesh } {
  const group = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(1.15, 1.85, 0.82),
    ctx.materials.toon(ctx.palette.hydrangeaBlue)
  );
  body.position.y = 0.925;
  body.castShadow = true;
  body.receiveShadow = true;

  const cap = new THREE.Mesh(
    new THREE.BoxGeometry(1.24, 0.24, 0.92),
    ctx.materials.toon(ctx.palette.wallCream)
  );
  cap.position.y = 1.96;
  cap.castShadow = true;

  const screenGlow = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, 0.44, 0.08),
    ctx.materials.glow(ctx.palette.lampWarm, 0.85)
  );
  screenGlow.position.set(0, 1.38, 0.41);

  const slot = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.14, 0.12),
    ctx.materials.matte(ctx.palette.pencilOutline)
  );
  slot.position.set(0, 0.85, 0.41);

  group.add(body, cap, screenGlow, slot);
  return { group, glow: screenGlow };
}

function createStationSoundConsole(ctx: DioramaContext): {
  group: THREE.Group;
  leds: THREE.Mesh[];
  knobs: THREE.Mesh[];
  reel: THREE.Mesh;
} {
  const group = new THREE.Group();

  const base = new THREE.Mesh(
    new THREE.BoxGeometry(1.96, 0.88, 0.92),
    ctx.materials.toon(ctx.palette.oakWarm)
  );
  base.position.y = 0.44;
  base.castShadow = true;
  base.receiveShadow = true;

  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(2.04, 0.14, 1.02),
    ctx.materials.toon(ctx.palette.wallCream)
  );
  deck.position.y = 0.93;
  deck.castShadow = true;

  const backboard = new THREE.Mesh(
    new THREE.BoxGeometry(1.92, 0.34, 0.16),
    ctx.materials.toon(ctx.palette.woodAccent)
  );
  backboard.position.set(0, 1.14, -0.36);

  const reel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.18, 0.06, 16),
    ctx.materials.toon(ctx.palette.pencilOutline)
  );
  reel.rotation.x = Math.PI / 2;
  reel.position.set(0, 1.15, -0.25);

  const leds: THREE.Mesh[] = [];
  const knobs: THREE.Mesh[] = [];

  for (let i = 0; i < 5; i++) {
    const x = -0.68 + i * 0.34;
    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 12, 12),
      ctx.materials.glow(0x5d6778, 0.2)
    );
    led.position.set(x, 1.16, -0.25);
    leds.push(led);

    const track = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.04, 0.36),
      ctx.materials.matte(ctx.palette.pencilOutline)
    );
    track.position.set(x, 1.01, 0.12);

    const knob = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.09, 0.1),
      ctx.materials.toon(ctx.palette.butterYellow)
    );
    knob.position.set(x, 1.05, 0.24);
    knobs.push(knob);

    group.add(led, track, knob);
  }

  group.add(base, deck, backboard, reel);
  return { group, leds, knobs, reel };
}

function createSeasideTramCar(ctx: DioramaContext): {
  group: THREE.Group;
  windowsMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  beam: THREE.Mesh;
} {
  const group = new THREE.Group();

  const lowerBody = new THREE.Mesh(
    new THREE.BoxGeometry(6.2, 1.15, 2.3),
    ctx.materials.toon(ctx.palette.leafGreen)
  );
  lowerBody.position.y = 0.92;
  lowerBody.castShadow = true;

  const upperBody = new THREE.Mesh(
    new THREE.BoxGeometry(6.1, 1.25, 2.24),
    ctx.materials.toon(ctx.palette.wallCream)
  );
  upperBody.position.y = 2.1;
  upperBody.castShadow = true;

  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(6.35, 0.34, 2.4),
    ctx.materials.toon(ctx.palette.oakWarm)
  );
  roof.position.y = 2.86;
  roof.castShadow = true;

  const pantograph = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 0.36, 0.14),
    ctx.materials.matte(ctx.palette.pencilOutline)
  );
  pantograph.position.y = 3.18;

  const windowsMat = ctx.materials.glow(ctx.palette.lampWarm, 0.25);
  for (let i = 0; i < 4; i++) {
    const wx = -2.1 + i * 1.4;
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.72, 2.32), windowsMat);
    win.position.set(wx, 2.08, 0);
    group.add(win);
  }

  const headlightMat = ctx.materials.glow(ctx.palette.sunGold, 0.3);
  const headlight = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 14), headlightMat);
  headlight.rotation.z = Math.PI / 2;
  headlight.position.set(3.14, 1.15, 0);

  const beam = new THREE.Mesh(
    new THREE.ConeGeometry(1.5, 4.6, 16, 1, true),
    ctx.materials.toon(ctx.palette.sunGold, { transparent: true, opacity: 0.18 })
  );
  beam.rotation.z = Math.PI / 2;
  beam.position.set(5.4, 1.1, 0);
  beam.visible = false;

  // Bogie wheels resting on rails
  const wheelMat = ctx.materials.matte(ctx.palette.pencilOutline);
  for (const wx of [-2.0, 2.0]) {
    const bogie = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.38, 1.6), wheelMat);
    bogie.position.set(wx, 0.24, 0);
    group.add(bogie);
  }

  group.add(lowerBody, upperBody, roof, pantograph, headlight, beam);
  return { group, windowsMat, headlightMat, beam };
}

function createRippleRingSet(
  ctx: DioramaContext,
  pos: THREE.Vector3,
  color: number,
  root: THREE.Group
): THREE.Mesh[] {
  const rings: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.62, 24),
      ctx.materials.toon(color, { transparent: true, opacity: 0.55 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, pos.y + 0.08 + i * 0.02, pos.z);
    ring.userData.phase = i * 0.5;
    root.add(ring);
    rings.push(ring);
  }
  return rings;
}

const d06TidalTramStation: DioramaModule = {
  meta: {
    id: 'd06_tidal_tram_station',
    title: 'D06 潮汐旧电车海站',
    subtitle: '听觉声波导航 × 五轨夏日声景采集 × 混音台唤醒浅海旧电车',
    theme: '海边旧电车站 / 声景拼图 × 听觉探索',
    mechanics: ['空间听觉声源导航', '声波涟漪无障碍视觉提示', '五轨声音采集与混音台叠放', '全轨合鸣唤醒潮汐电车'],
    tags: ['3D', 'audio-puzzle', 'coastal', 'mixer', 'tram', 'companion'],
    inspirations: ['GitHub Issue #5 (潮汐旧电车海站)', 'Chants of Sennaar (听觉探索)', 'Spirited Away (浅海电车)'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0.2, 14],
    spawnLookAt: [0, 2.2, -4],
    boundsRadius: 23
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(() => 0);

    const root = new THREE.Group();
    ctx.scene.add(root);

    const stationAudio = new TidalStationAudio();

    // Apply blueprint modular Godot kit blocks (skip custom animated/interactive pieces built below)
    const built = ctx.applyBlueprint(
      blueprintData as DioramaBlueprint,
      [
        'tidal_rail_w2',
        'tidal_rail_w1',
        'tidal_rail_e1',
        'tidal_rail_e2',
        'ticket_punch_kiosk',
        'station_sound_console',
        'seaside_tram_car',
        'acoustic_ripple_vfx'
      ],
      {
        autoCollide: true,
        excludeCollisionIds: ['seaside_tram_car']
      }
    );

    // Track lamp post glow meshes so they brighten dramatically when the tram awakens
    const stationLampGlows: THREE.MeshStandardMaterial[] = [];
    for (const lampId of ['lamp_entry_west', 'lamp_entry_east', 'lamp_platform_west', 'lamp_platform_east']) {
      const obj = built.objectsById.get(lampId);
      if (!obj) continue;
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
          if (child.material.emissiveIntensity > 0 || child.geometry instanceof THREE.OctahedronGeometry) {
            stationLampGlows.push(child.material);
          }
        }
      });
    }

    // Coastal summer sky & lighting via shared atmosphere preset (shifts to sunset upon tram awakening)
    const stationPracticalLights = [
      { position: [0, 3.2, 6] as [number, number, number], color: ctx.palette.lampWarm, intensity: 1.5, distance: 12 },
      { position: [-6, 2.4, 2] as [number, number, number], color: ctx.palette.lampWarm, intensity: 1.1, distance: 9 }
    ];
    let atmosphereHandle: AtmosphereHandle | null = null;
    let fallbackHemi: THREE.HemisphereLight | null = null;
    let fallbackSun: THREE.DirectionalLight | null = null;
    if (ctx.applyAtmosphere) {
      atmosphereHandle = ctx.applyAtmosphere('coastal', {
        shadowFrustumExtent: 34,
        practicalLights: stationPracticalLights
      });
    } else {
      ctx.scene.background = new THREE.Color(ctx.palette.summerSky);
      ctx.scene.fog = new THREE.FogExp2(ctx.palette.skyZenith, 0.0085);

      fallbackHemi = new THREE.HemisphereLight(0xe8f5fc, 0x7a9cc2, 1.0);
      fallbackSun = new THREE.DirectionalLight(0xfff3d4, 1.4);
      fallbackSun.position.set(16, 24, 14);
      fallbackSun.castShadow = true;
      fallbackSun.shadow.mapSize.set(1024, 1024);
      root.add(fallbackHemi, fallbackSun);
    }

    // Shallow tidal sea & sandy seabed
    const waterMat = ctx.materials.water(ctx.palette.oceanBlue, 0.76, { surface: 'water' });
    const water = new THREE.Mesh(new THREE.CircleGeometry(42, 48), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.06;
    water.receiveShadow = true;
    root.add(water);

    const seabed = new THREE.Mesh(
      new THREE.CircleGeometry(42, 48),
      ctx.materials.matte(0xcde3ee, { surface: 'stone', overlayStrength: 0.45 })
    );
    seabed.rotation.x = -Math.PI / 2;
    seabed.position.y = -0.65;
    root.add(seabed);

    // Distant horizon clouds
    const clouds: Array<{ mesh: THREE.Group; speed: number; baseY: number }> = [];
    for (let i = 0; i < 10; i++) {
      const angle = -Math.PI * 0.9 + (i / 9) * Math.PI * 1.1;
      const dist = 28 + (i % 3) * 5;
      const cloud = ctx.assets.createCloudCluster(1.5 + (i % 3) * 0.45);
      const baseY = 7.5 + (i % 3) * 1.6;
      cloud.position.set(Math.cos(angle) * dist, baseY, Math.sin(angle) * dist - 6);
      root.add(cloud);
      clouds.push({ mesh: cloud, speed: 0.015 + (i % 3) * 0.008, baseY });
    }

    // Sunken tidal rail tracks along z = -4
    for (const rx of [-12, -4, 4, 12]) {
      const seg = createTidalRailSegment(ctx, 8.0);
      seg.position.set(rx, -0.04, -4);
      root.add(seg);
    }

    // Build custom station console at [0, 0.2, 2]
    const consoleModel = createStationSoundConsole(ctx);
    consoleModel.group.position.set(0, 0.2, 2);
    root.add(consoleModel.group);

    // Build seaside tram car starting west on the sunken track
    const tramStartX = -20;
    const tramDockX = 0;
    const tram = createSeasideTramCar(ctx);
    tram.group.position.set(tramStartX, 0.05, -4);
    root.add(tram.group);

    // Build 5 sound source landmarks + ripple rings
    const stems = new Map<SoundStemId, StemRuntime>();
    let hangingChimeObj: THREE.Group | null = null;

    STEM_CONFIGS.forEach((cfg, idx) => {
      const pos = new THREE.Vector3(...cfg.position);
      let interactObj: THREE.Object3D;
      let beaconGlow: THREE.Mesh;

      if (cfg.id === 'waves') {
        const postGroup = new THREE.Group();
        postGroup.position.copy(pos);
        const bollard = new THREE.Mesh(
          new THREE.CylinderGeometry(0.24, 0.28, 0.95, 12),
          ctx.materials.toon(ctx.palette.woodAccent)
        );
        bollard.position.y = 0.475;
        bollard.castShadow = true;
        const conch = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.22, 0),
          ctx.materials.glow(cfg.color, 0.85)
        );
        conch.position.y = 1.15;
        postGroup.add(bollard, conch);
        root.add(postGroup);
        interactObj = postGroup;
        beaconGlow = conch;
      } else if (cfg.id === 'cicadas') {
        const treeGroup = ctx.assets.createTree({ scale: 1.05, foliageColor: ctx.palette.leafGreen });
        treeGroup.position.copy(pos);
        const orb = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.2, 0),
          ctx.materials.glow(cfg.color, 0.85)
        );
        orb.position.set(0, 1.85, 0.45);
        treeGroup.add(orb);
        root.add(treeGroup);
        interactObj = treeGroup;
        beaconGlow = orb;
      } else if (cfg.id === 'chimes') {
        const chimeGroup = new THREE.Group();
        chimeGroup.position.set(pos.x, pos.y + 2.45, pos.z);
        const bell = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.22, 0.34, 12),
          ctx.materials.glow(cfg.color, 0.9)
        );
        const strip = new THREE.Mesh(
          new THREE.BoxGeometry(0.1, 0.46, 0.02),
          ctx.materials.toon(ctx.palette.coralSoft)
        );
        strip.position.y = -0.38;
        chimeGroup.add(bell, strip);
        root.add(chimeGroup);
        hangingChimeObj = chimeGroup;
        interactObj = chimeGroup;
        beaconGlow = bell;
      } else if (cfg.id === 'ticket') {
        const kiosk = createTicketPunchKiosk(ctx);
        kiosk.group.position.copy(pos);
        kiosk.group.rotation.y = Math.PI / 2;
        root.add(kiosk.group);
        interactObj = kiosk.group;
        beaconGlow = kiosk.glow;
      } else {
        // rails signal post
        const signalGroup = new THREE.Group();
        signalGroup.position.copy(pos);
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.09, 0.12, 2.3, 10),
          ctx.materials.toon(ctx.palette.pencilOutline)
        );
        pole.position.y = 1.15;
        const lamp = new THREE.Mesh(
          new THREE.SphereGeometry(0.22, 12, 12),
          ctx.materials.glow(cfg.color, 0.85)
        );
        lamp.position.y = 2.25;
        const crossBar = new THREE.Mesh(
          new THREE.BoxGeometry(0.85, 0.12, 0.12),
          ctx.materials.toon(ctx.palette.wallCream)
        );
        crossBar.position.y = 1.85;
        signalGroup.add(pole, lamp, crossBar);
        root.add(signalGroup);
        interactObj = signalGroup;
        beaconGlow = lamp;
      }

      const ripples = createRippleRingSet(ctx, pos, cfg.color, root);
      const runtime: StemRuntime = {
        config: cfg,
        pos,
        collected: false,
        consoleActive: false,
        ripples,
        beaconGlow,
        consoleLed: consoleModel.leds[idx],
        faderKnob: consoleModel.knobs[idx]
      };
      stems.set(cfg.id, runtime);

      ctx.registerInteractable({
        id: cfg.interactableId,
        label: `采集 ${cfg.name}`,
        object: interactObj,
        radius: 4.2,
        onInteract: () => collectStem(cfg.id)
      });
    });

    // Console ripple rings (visible once at least one stem is playing)
    const consoleRipples = createRippleRingSet(
      ctx,
      new THREE.Vector3(0, 0.25, 2),
      ctx.palette.lampWarm,
      root
    );

    let tramAwakened = false;
    let tramArrived = false;
    let tramProgress = 0;
    let tramRiding = false;
    let tramLoopActive = false;
    let tramLoopAngle = 0;
    let tramRideCount = 0;
    const camForward = new THREE.Vector3(0, 0, -1);
    const camUp = new THREE.Vector3(0, 1, 0);

    const companion = ctx.createCompanion([2.0, 0.2, 12.2]);

    const getCollectedCount = () => Array.from(stems.values()).filter((s) => s.collected).length;
    const getActiveCount = () => Array.from(stems.values()).filter((s) => s.consoleActive).length;

    const syncConsoleVisuals = () => {
      for (const s of stems.values()) {
        const ledMat = s.consoleLed.material as THREE.MeshStandardMaterial;
        if (s.consoleActive) {
          ledMat.color.setHex(s.config.color);
          ledMat.emissive.setHex(s.config.color);
          ledMat.emissiveIntensity = 1.5;
          s.faderKnob.position.z = -0.02;
        } else if (s.collected) {
          ledMat.color.setHex(s.config.color);
          ledMat.emissive.setHex(s.config.color);
          ledMat.emissiveIntensity = 0.45;
          s.faderKnob.position.z = 0.16;
        } else {
          ledMat.color.setHex(0x5d6778);
          ledMat.emissive.setHex(0x3a404f);
          ledMat.emissiveIntensity = 0.12;
          s.faderKnob.position.z = 0.24;
        }
      }
    };

    const syncHudAndCompanion = () => {
      const collectedCount = getCollectedCount();
      const activeCount = getActiveCount();

      ctx.hud.setObjectives([
        ...Array.from(stems.values()).map((s) => ({
          id: `obj_${s.config.id}`,
          label: `采集 ${s.config.name}${s.collected ? (s.consoleActive ? '（混音中）' : '（已采集）') : ''}`,
          done: s.collected
        })),
        {
          id: 'obj_mix_tram',
          label: `在站台混音台合鸣 5 种声音，唤醒旧电车（${activeCount}/5）`,
          done: tramAwakened
        }
      ]);

      const badge = tramRiding
        ? '潮汐电车环海行驶中 · [Space] 安全返回站台'
        : tramArrived
          ? '潮汐电车已进站 · [E] 登车环游海岸'
          : tramAwakened
            ? '旧电车正沿浅海铁轨进站…'
            : `夏日声轨 · 已采集 ${collectedCount}/5 · 混音 ${activeCount}/5`;
      ctx.hud.setStatusBadge(badge);

      const actions: CustomActionButton[] = Array.from(stems.values()).map((s) => ({
        id: `toggle_${s.config.id}`,
        label: s.collected
          ? `${s.config.shortLabel} [${s.consoleActive ? 'ON' : 'OFF'}]`
          : `${s.config.shortLabel} [空]`,
        hotkey: s.config.hotkey,
        active: s.consoleActive,
        onClick: () => toggleStemOnConsole(s.config.id)
      }));

      actions.push({
        id: 'console_mix_all',
        label: activeCount === collectedCount && collectedCount > 0 ? '暂停合奏 (M)' : '混音合奏 (M)',
        hotkey: 'KeyM',
        active: activeCount === 5,
        onClick: () => interactWithConsole()
      });

      ctx.hud.setCustomActions(actions);

      // Guide companion to next uncollected sound, or to the console once all 5 are gathered
      const nextUncollected = Array.from(stems.values()).find((s) => !s.collected);
      if (tramAwakened) {
        companion.setState('celebrate');
        companion.setTarget(null);
      } else if (nextUncollected) {
        companion.setState('lead');
        companion.setTarget(nextUncollected.pos);
      } else {
        companion.setState('curious');
        companion.setTarget(new THREE.Vector3(0, 0.2, 3.2));
      }
    };

    const awakenSeasideTram = () => {
      if (tramAwakened) return;
      tramAwakened = true;
      ctx.audio.playAwakenChord();

      // Warm golden coastal sunset atmosphere transition
      if (ctx.applyAtmosphere) {
        atmosphereHandle = ctx.applyAtmosphere('sunset', {
          shadowFrustumExtent: 34,
          practicalLights: stationPracticalLights
        });
      } else {
        ctx.scene.background = new THREE.Color(0xf6b995);
        ctx.scene.fog = new THREE.FogExp2(0xfad7bd, 0.0068);
        if (fallbackSun) {
          fallbackSun.color.setHex(0xffcf88);
          fallbackSun.intensity = 1.75;
        }
        if (fallbackHemi) {
          fallbackHemi.color.setHex(0xffe1c2);
          fallbackHemi.groundColor.setHex(0x7c749e);
          fallbackHemi.intensity = 1.2;
        }
      }
      waterMat.color.setHex(0x9cb9d9);

      // Brighten station lamp posts & tram headlights/windows
      for (const lampMat of stationLampGlows) {
        lampMat.color.setHex(ctx.palette.lampWarm);
        lampMat.emissive.setHex(ctx.palette.lampWarm);
        lampMat.emissiveIntensity = 1.75;
      }
      tram.windowsMat.emissiveIntensity = 1.65;
      tram.headlightMat.emissiveIntensity = 2.0;
      tram.beam.visible = true;

      ctx.hud.showToast('五种夏日声音合鸣！潮汐旧电车正沿浅海铁轨驶来！', 5000);
      companion.say('五段声音合成完整的夏天了！快看海面，旧电车亮着暖灯开过来了！', 5.8);
      syncHudAndCompanion();
    };

    const checkTramAwakening = () => {
      if (!tramAwakened && getCollectedCount() === 5 && getActiveCount() === 5) {
        awakenSeasideTram();
      }
    };

    const collectStem = (id: SoundStemId) => {
      const stem = stems.get(id);
      if (!stem || stem.collected) return;

      stem.collected = true;
      stationAudio.ensureStarted();
      stationAudio.playStemCue(id);
      ctx.audio.playInteract();
      ctx.setInteractableEnabled(stem.config.interactableId, false);

      const glowMat = stem.beaconGlow.material as THREE.MeshStandardMaterial;
      glowMat.emissiveIntensity = 1.4;

      const count = getCollectedCount();
      ctx.hud.showToast(`采集了「${stem.config.name}」（${count}/5）— 可在混音台叠加播放`);
      companion.say(stem.config.collectLine, 4.6);

      syncConsoleVisuals();
      syncHudAndCompanion();
    };

    const toggleStemOnConsole = (id: SoundStemId) => {
      const stem = stems.get(id);
      if (!stem) return;
      if (!stem.collected) {
        ctx.hud.showToast(`尚未采集「${stem.config.name}」，循着声波涟漪去站台找找吧！`, 3000);
        return;
      }

      stationAudio.ensureStarted();
      stem.consoleActive = !stem.consoleActive;
      stationAudio.playStemCue(id);
      ctx.audio.playChime(STEM_CONFIGS.findIndex((c) => c.id === id));

      ctx.hud.showToast(
        stem.consoleActive
          ? `混音台已开启「${stem.config.shortLabel}」声轨（${getActiveCount()}/5）`
          : `混音台已关闭「${stem.config.shortLabel}」声轨（${getActiveCount()}/5）`
      );

      syncConsoleVisuals();
      checkTramAwakening();
      syncHudAndCompanion();
    };

    const interactWithConsole = () => {
      const collected = Array.from(stems.values()).filter((s) => s.collected);
      if (collected.length === 0) {
        ctx.audio.playInteract();
        ctx.hud.showToast('混音台还空着，先沿着声波涟漪采集海站的 5 种夏日声音吧！', 3800);
        companion.say('这里有五个空的音轨槽呢，我们去收集海浪、蝉鸣、风铃、售票机和铁轨声吧！', 5.0);
        return;
      }

      stationAudio.ensureStarted();
      const anyInactive = collected.some((s) => !s.consoleActive);
      for (const s of collected) {
        s.consoleActive = anyInactive;
      }
      ctx.audio.playChime(collected.length);

      if (anyInactive) {
        ctx.hud.showToast(`已合奏已采集的 ${collected.length}/5 路声轨！`);
      } else {
        ctx.hud.showToast('已暂停混音台全部声轨');
      }

      syncConsoleVisuals();
      checkTramAwakening();
      syncHudAndCompanion();
    };

    // Register station sound console LAST before tram boarding so automated sequential interactable walks collect all 5 stems first
    ctx.registerInteractable({
      id: 'station_sound_console',
      label: '操作站台五轨声景混音台',
      object: consoleModel.group,
      radius: 4.5,
      onInteract: interactWithConsole
    });

    const handleTramDismount = () => {
      if (!tramRiding) return;
      tramRiding = false;
      ctx.setInteractableLabel('board_seaside_tram', '登上潮汐旧电车环游海岸');
      const safeX = THREE.MathUtils.clamp(tram.group.position.x, -4.5, 4.5);
      ctx.teleportPlayer?.(safeX, null, 1.8);
      ctx.hud.showToast('已安全返回海站站台，旧电车将缓缓驶回泊位', 3400);
      syncHudAndCompanion();
    };

    const toggleBoardTram = () => {
      if (!tramArrived) {
        ctx.hud.showToast('潮汐旧电车尚未进站，先在混音台合鸣五轨夏日声音吧！', 3200);
        return;
      }
      if (tramRiding) {
        if (ctx.detachFromVehicle) {
          ctx.detachFromVehicle();
        }
        handleTramDismount();
        return;
      }
      tramRiding = true;
      tramLoopActive = true;
      tramRideCount += 1;
      ctx.setInteractableLabel('board_seaside_tram', '下车返回海站站台');
      ctx.audio.playInteract();
      ctx.hud.showToast('已登上潮汐旧电车！自由环视海面，按 [Space] 或 [E] 返回站台', 4600);
      companion.say('电车沿着浅海铁轨缓缓出发啦！海风好舒服，随时可以按空格键回到站台哦！', 5.2);
      ctx.attachToVehicle?.({
        id: 'd06_seaside_tram',
        object: tram.group,
        localOffset: [0, 0.65, 0],
        eyeHeight: 1.65,
        allowLook: true,
        onDismount: handleTramDismount
      });
      syncHudAndCompanion();
    };

    ctx.registerInteractable({
      id: 'board_seaside_tram',
      label: '登上潮汐旧电车环游海岸',
      object: tram.group,
      radius: 5.5,
      enabled: false,
      onInteract: toggleBoardTram
    });

    const TRAM_LOOP_RADIUS_X = 17.5;
    const TRAM_LOOP_RADIUS_Z = 6.5;
    const applyTramLoopPose = (angle: number) => {
      const x = Math.sin(angle) * TRAM_LOOP_RADIUS_X;
      const z = -4 - (1 - Math.cos(angle)) * TRAM_LOOP_RADIUS_Z;
      const dx = Math.cos(angle) * TRAM_LOOP_RADIUS_X;
      const dz = -Math.sin(angle) * TRAM_LOOP_RADIUS_Z;
      tram.group.position.x = x;
      tram.group.position.z = z;
      tram.group.rotation.y = Math.atan2(-dz, dx);
    };

    const stepTramAnimation = (dt: number) => {
      if (!tramAwakened) return;
      if (!tramArrived) {
        tramProgress = Math.min(1, tramProgress + dt / 4.2);
        // Smooth ease-out cubic arrival
        const eased = 1 - Math.pow(1 - tramProgress, 3);
        tram.group.position.x = tramStartX + (tramDockX - tramStartX) * eased;
        if (tramProgress >= 1) {
          tramArrived = true;
          tram.group.position.x = tramDockX;
          tram.group.position.z = -4;
          tram.group.rotation.y = 0;
          ctx.setInteractableEnabled('board_seaside_tram', true);
          ctx.hud.showToast('潮汐旧电车已稳稳进站！靠近车厢按 [E] 登车环游海岸', 4600);
          syncHudAndCompanion();
        }
        return;
      }

      if (tramRiding) {
        tramLoopAngle += dt * 0.28;
        applyTramLoopPose(tramLoopAngle);
      } else if (tramLoopActive) {
        const twoPi = Math.PI * 2;
        const wrapped = ((tramLoopAngle % twoPi) + twoPi) % twoPi;
        const distToDock = Math.min(wrapped, twoPi - wrapped);
        if (distToDock < 0.04) {
          tramLoopAngle = 0;
          tramLoopActive = false;
          tram.group.position.x = tramDockX;
          tram.group.position.z = -4;
          tram.group.rotation.y = 0;
        } else {
          const step = dt * 0.45;
          tramLoopAngle += wrapped > Math.PI ? step : -step;
          applyTramLoopPose(tramLoopAngle);
        }
      }
    };

    ctx.hud.setHint('WASD 听声漫步 · [E] 采集声源 / 操作混音台 · [1-5] 独立开关声轨 · [M] 合奏 · [V] 俯瞰');
    syncConsoleVisuals();
    syncHudAndCompanion();
    companion.say('好安静的海边旧电车站呀……仔细听，附近有五种夏天的声音在轻轻脉动呢！', 5.5);

    return {
      update(dt, state) {
        // Sync Web Audio HRTF listener orientation from player camera + update stem panners & gain
        if (typeof ctx.camera?.getWorldDirection === 'function') {
          ctx.camera.getWorldDirection(camForward);
          camUp.set(0, 1, 0).applyQuaternion(ctx.camera.quaternion).normalize();
        } else {
          camForward.copy(state.playerForward);
          camUp.set(0, 1, 0);
        }
        stationAudio.updateSpatialMix(
          state.playerPosition,
          Array.from(stems.values()).map((s) => ({
            id: s.config.id,
            position: s.pos,
            collected: s.collected,
            consoleActive: s.consoleActive
          })),
          camForward,
          camUp
        );

        // Animate tidal waterline rising and falling around the sunken rails (base y = -0.06)
        water.position.y =
          -0.06 + Math.sin(state.elapsed * 0.45) * 0.09 + Math.sin(state.elapsed * 1.15) * 0.025;

        // Animate acoustic ripple rings (visual guide for muted & headless play)
        for (const s of stems.values()) {
          const speed = s.consoleActive ? 1.15 : s.collected ? 0.55 : 0.85;
          for (const ring of s.ripples) {
            const phase = ((state.elapsed * speed + (ring.userData.phase as number)) % 1);
            const scale = 0.75 + phase * (s.collected ? 1.6 : 2.35);
            ring.scale.setScalar(scale);
            const mat = ring.material as THREE.MeshToonMaterial;
            mat.opacity = (1 - phase) * (s.consoleActive ? 0.65 : s.collected ? 0.25 : 0.58);
          }
          s.beaconGlow.rotation.y += dt * (s.collected ? 1.8 : 0.8);
        }

        // Console tape reel & mixing ripples
        const activeCount = getActiveCount();
        if (activeCount > 0) {
          consoleModel.reel.rotation.z -= dt * (0.9 + activeCount * 0.45);
        }
        for (const ring of consoleRipples) {
          ring.visible = activeCount > 0;
          if (!ring.visible) continue;
          const phase = ((state.elapsed * (0.6 + activeCount * 0.12) + (ring.userData.phase as number)) % 1);
          ring.scale.setScalar(0.9 + phase * 2.4);
          const mat = ring.material as THREE.MeshToonMaterial;
          mat.opacity = (1 - phase) * 0.52;
        }

        // Gentle wind chime sway under the coastal arch
        if (hangingChimeObj) {
          hangingChimeObj.rotation.z = Math.sin(state.elapsed * 2.2) * 0.12;
        }

        // Horizon cloud drift
        for (const c of clouds) {
          c.mesh.position.y = c.baseY + Math.sin(state.elapsed * 0.4 + c.speed * 40) * 0.25;
          c.mesh.rotation.y += c.speed * dt;
        }

        // Tram arrival & subtle rail sway
        stepTramAnimation(dt);
        if (tramAwakened) {
          tram.group.position.y = 0.05 + Math.sin(state.elapsed * 2.4) * 0.015;
        }
      },

      getStateSnapshot() {
        return {
          collectedStems: Array.from(stems.values())
            .filter((s) => s.collected)
            .map((s) => s.config.id),
          activeStems: Array.from(stems.values())
            .filter((s) => s.consoleActive)
            .map((s) => s.config.id),
          tramAwakened,
          tramArrived,
          tramRiding,
          tramRideCount,
          waterY: Number(water.position.y.toFixed(3)),
          tramX: Number(tram.group.position.x.toFixed(2))
        };
      },

      runHeadlessSelfTest() {
        const steps: string[] = [];
        for (const cfg of STEM_CONFIGS) {
          collectStem(cfg.id);
          steps.push(`Collected stem: ${cfg.id}`);
        }
        interactWithConsole();
        steps.push(`Activated console mix (${getActiveCount()}/5)`);

        // Advance tram arrival animation to dock
        for (let i = 0; i < 60; i++) {
          stepTramAnimation(0.1);
        }
        steps.push(`Tram arrived at x=${tram.group.position.x.toFixed(2)}`);

        const passed =
          getCollectedCount() === 5 &&
          getActiveCount() === 5 &&
          tramAwakened &&
          tramArrived &&
          Math.abs(tram.group.position.x - tramDockX) < 0.05;

        return {
          passed,
          steps,
          details: {
            collectedCount: getCollectedCount(),
            activeCount: getActiveCount(),
            tramAwakened,
            tramArrived,
            tramX: tram.group.position.x
          }
        };
      },

      dispose() {
        if (tramRiding) {
          tramRiding = false;
          ctx.detachFromVehicle?.();
        }
        atmosphereHandle?.dispose();
        atmosphereHandle = null;
        stationAudio.dispose();
      }
    };
  }
};

export default d06TidalTramStation;
