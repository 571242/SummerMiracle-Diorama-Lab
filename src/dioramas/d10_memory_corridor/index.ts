import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import { disposeObjectTree } from '../../engine/palette';
import type {
  CustomActionButton,
  DioramaContext,
  DioramaInstance,
  DioramaModule,
  ObjectiveItem,
  RuntimeState,
  SelfTestResult
} from '../../engine/types';
import { MemoryCorridorAudio, type AudioRuleMode } from './audioSynth';
import blueprintData from './blueprint.json';

export type WeatherRule = 'clear' | 'rain' | 'petals' | 'mist';
export type GravityRule = 'normal' | 'low-gravity' | 'buoyant';
export type PaletteRule = 'gallery-white' | 'summer-gold' | 'twilight-indigo' | 'monochrome-ink';
export type { AudioRuleMode };

export const WEATHER_RULES: readonly WeatherRule[] = ['clear', 'rain', 'petals', 'mist'];
export const GRAVITY_RULES: readonly GravityRule[] = ['normal', 'low-gravity', 'buoyant'];
export const PALETTE_RULES: readonly PaletteRule[] = [
  'gallery-white',
  'summer-gold',
  'twilight-indigo',
  'monochrome-ink'
];
export const AUDIO_RULES: readonly AudioRuleMode[] = [
  'silence-chime',
  'wind-drone',
  'tidal-bell',
  'starlight-chord'
];

interface PaletteTheme {
  label: string;
  bg: number;
  fog: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sunColor: number;
  sunIntensity: number;
  accentColor: number;
  portalColor: number;
  floorTint: number;
}

const PALETTE_THEMES: Record<PaletteRule, PaletteTheme> = {
  'gallery-white': {
    label: '纯白',
    bg: 0xf0f4fa,
    fog: 0xeaf0f8,
    hemiSky: 0xffffff,
    hemiGround: 0xc5cde0,
    hemiIntensity: 1.05,
    sunColor: 0xfffaf0,
    sunIntensity: 1.3,
    accentColor: 0x6fb3e0,
    portalColor: 0x7ec8f2,
    floorTint: 0xf7f9fc
  },
  'summer-gold': {
    label: '鎏金',
    bg: 0xffdfb2,
    fog: 0xf8d2a0,
    hemiSky: 0xfff1d0,
    hemiGround: 0xc99c72,
    hemiIntensity: 1.0,
    sunColor: 0xffc978,
    sunIntensity: 1.45,
    accentColor: 0xe89b8b,
    portalColor: 0xffbe6b,
    floorTint: 0xfcf2e1
  },
  'twilight-indigo': {
    label: '靛蓝',
    bg: 0x1b2345,
    fog: 0x242f59,
    hemiSky: 0x8ea8e6,
    hemiGround: 0x323354,
    hemiIntensity: 0.9,
    sunColor: 0xc7dcff,
    sunIntensity: 1.15,
    accentColor: 0x7de0ff,
    portalColor: 0x99b8ff,
    floorTint: 0xdbe3f5
  },
  'monochrome-ink': {
    label: '水墨',
    bg: 0xe4e5e8,
    fog: 0xd6d8dc,
    hemiSky: 0xfafafa,
    hemiGround: 0x7d808a,
    hemiIntensity: 0.95,
    sunColor: 0xffffff,
    sunIntensity: 1.25,
    accentColor: 0x454954,
    portalColor: 0x8e95a3,
    floorTint: 0xededf0
  }
};

const WEATHER_LABELS: Record<WeatherRule, string> = {
  clear: '晴朗',
  rain: '微雨',
  petals: '花瓣',
  mist: '浓雾'
};

const WEATHER_FOG_DENSITY: Record<WeatherRule, number> = {
  clear: 0.0075,
  rain: 0.0145,
  petals: 0.0105,
  mist: 0.027
};

const GRAVITY_LABELS: Record<GravityRule, string> = {
  normal: '常规',
  'low-gravity': '低重',
  buoyant: '浮空'
};

const AUDIO_LABELS: Record<AudioRuleMode, string> = {
  'silence-chime': '静谧',
  'wind-drone': '微风',
  'tidal-bell': '钟鸣',
  'starlight-chord': '星夜'
};

interface RulePreset {
  name: string;
  weather: WeatherRule;
  gravity: GravityRule;
  palette: PaletteRule;
  audio: AudioRuleMode;
  line: string;
}

const RULE_PRESETS: RulePreset[] = [
  {
    name: '盛夏微风浮廊',
    weather: 'petals',
    gravity: 'low-gravity',
    palette: 'summer-gold',
    audio: 'wind-drone',
    line: '花瓣和暖风把白色画廊变成了盛夏！看，升力通道亮起来了！'
  },
  {
    name: '星夜浮空镜廊',
    weather: 'rain',
    gravity: 'buoyant',
    palette: 'twilight-indigo',
    audio: 'starlight-chord',
    line: '星夜微雨里，两侧的浮空踏石全部漂起来了，我们一起登上高台吧！'
  },
  {
    name: '水墨云雾回廊',
    weather: 'mist',
    gravity: 'low-gravity',
    palette: 'monochrome-ink',
    audio: 'tidal-bell',
    line: '整个画廊化作了流动的水墨与薄雾，钟声在拱廊间回荡呢。'
  }
];

/**
 * Pure terrain elevation function modulated live by the active Gravity rule.
 * Tier 1 (Ground Nave): Y = 0.0m (Z >= -1)
 * Tier 2 (Mezzanine):   Y = 3.0m (Z in [-16, -8])
 * Tier 3 (Overlook):    Y = 6.0m (Z in [-30, -22])
 * Ascent shafts (Z in (-8, -1) and (-22, -16)) dynamically elevate under low-gravity / buoyant rules.
 */
export function computeGalleryHeight(
  x: number,
  z: number,
  gravity: GravityRule,
  elapsed = 0
): number {
  const absX = Math.abs(x);

  // Tier 3: Upper Meta-Overlook (Y = 6.0m)
  if (z <= -22 && z >= -30 && absX <= 7.0) {
    return 6.0;
  }

  // Tier 2: Mezzanine Gallery (Y = 3.0m)
  if (z <= -8 && z >= -16 && absX <= 7.0) {
    return 3.0;
  }

  // Upper ascent shaft between Mezzanine (Z = -16, Y = 3m) and Overlook (Z = -22, Y = 6m)
  if (z < -16 && z > -22 && absX <= 3.6) {
    if (gravity === 'normal') return 3.0;
    const t = THREE.MathUtils.clamp((-16 - z) / 6.0, 0, 1);
    const wave = gravity === 'buoyant' ? Math.sin(elapsed * 2.4 + z * 0.7) * 0.14 : 0;
    return 3.0 + t * 3.0 + wave;
  }

  // Lower ascent shaft between Ground (Z = -1, Y = 0m) and Mezzanine (Z = -8, Y = 3m)
  if (z < -1 && z > -8) {
    // Central causeway riser shaft
    if (absX <= 3.6) {
      if (gravity === 'normal') {
        // Only the entry stair_2m_1m (Z = -1..-3) rises 1.0m, stopping short of the 3.0m mezzanine
        if (z >= -3) {
          return THREE.MathUtils.clamp((-1 - z) / 2.0, 0, 1);
        }
        return 0;
      }
      const t = THREE.MathUtils.clamp((-1 - z) / 7.0, 0, 1);
      const wave = gravity === 'buoyant' ? Math.sin(elapsed * 2.4 + z * 0.7) * 0.14 : 0;
      return t * 3.0 + wave;
    }

    // Lateral floating stepping stone lanes (X around +/-8m) unlocked in buoyant mode
    if (gravity === 'buoyant' && absX >= 6.2 && absX <= 9.8) {
      const t = THREE.MathUtils.clamp((-1 - z) / 7.0, 0, 1);
      const wave = Math.sin(elapsed * 2.6 + z * 0.8 + (x > 0 ? 1.0 : 0)) * 0.16;
      return Math.max(0, t * 3.0 + wave);
    }
  }

  return 0;
}

function buildRuleConsole(ctx: DioramaContext): {
  group: THREE.Group;
  ring: THREE.Mesh;
  prism: THREE.Mesh;
  axisBars: THREE.MeshStandardMaterial[];
} {
  const group = new THREE.Group();

  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(2.15, 0.92, 1.32),
    ctx.materials.toon(0xfafbff)
  );
  plinth.position.y = 0.46;
  plinth.castShadow = true;
  plinth.receiveShadow = true;

  const trim = new THREE.Mesh(
    new THREE.BoxGeometry(2.24, 0.12, 1.42),
    ctx.materials.matte(0x4e4259)
  );
  trim.position.y = 0.96;
  trim.castShadow = true;

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.035, 10, 28),
    ctx.materials.glow(0xe9c97b, 0.9)
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 1.28;

  const prism = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.24, 0),
    ctx.materials.glow(0x7ec8f2, 1.2)
  );
  prism.position.y = 1.32;

  const axisBars: THREE.MeshStandardMaterial[] = [];
  const defaultColors = [0x6fb3e0, 0x7de0ff, 0xe9c97b, 0xe89b8b];
  for (let i = 0; i < 4; i++) {
    const mat = ctx.materials.glow(defaultColors[i], 0.95);
    axisBars.push(mat);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.2), mat);
    bar.position.set(-0.66 + i * 0.44, 1.06, 0.42);
    group.add(bar);
  }

  group.add(plinth, trim, ring, prism);
  return { group, ring, prism, axisBars };
}

function buildTokenOrb(ctx: DioramaContext, initialColor: number): {
  group: THREE.Group;
  core: THREE.Mesh;
  coreMat: THREE.MeshStandardMaterial;
  halo: THREE.Mesh;
} {
  const group = new THREE.Group();
  const coreMat = ctx.materials.glow(initialColor, 1.25);
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 0), coreMat);
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(0.38, 0.025, 8, 24),
    ctx.materials.toon(0xe0b566)
  );
  halo.rotation.x = Math.PI / 3;
  group.add(core, halo);
  return { group, core, coreMat, halo };
}

function buildMirrorPortal(ctx: DioramaContext, scale = 1.0): {
  group: THREE.Group;
  mirrorMat: THREE.MeshStandardMaterial;
  sightlineMat: THREE.MeshStandardMaterial;
  haloRing: THREE.Mesh;
  haloMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  const whiteMat = ctx.materials.toon(0xfafcff);
  const trimMat = ctx.materials.matte(0x5d6478);

  const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.4, 0.58), whiteMat);
  leftPillar.position.set(-1.82, 2.2, 0);
  leftPillar.castShadow = true;
  leftPillar.receiveShadow = true;

  const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.4, 0.58), whiteMat);
  rightPillar.position.set(1.82, 2.2, 0);
  rightPillar.castShadow = true;
  rightPillar.receiveShadow = true;

  const lintel = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.55, 0.62), whiteMat);
  lintel.position.set(0, 4.35, 0);
  lintel.castShadow = true;

  const stepBase = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.16, 0.8), trimMat);
  stepBase.position.set(0, 0.08, 0);
  stepBase.receiveShadow = true;

  const mirrorMat = new THREE.MeshStandardMaterial({
    color: 0x7ec8f2,
    emissive: 0x7ec8f2,
    emissiveIntensity: 0.45,
    roughness: 0.1,
    metalness: 0.4,
    transparent: true,
    opacity: 0.36,
    side: THREE.DoubleSide
  });
  const mirrorPane = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 3.95), mirrorMat);
  mirrorPane.position.set(0, 2.1, 0);

  // Inner sightline depth frame that brightens when the player looks directly into the destination portal
  const sightlineMat = new THREE.MeshStandardMaterial({
    color: 0xeaf6ff,
    emissive: 0x7ec8f2,
    emissiveIntensity: 0.75,
    roughness: 0.08,
    metalness: 0.2,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide
  });
  const sightlinePane = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 3.25), sightlineMat);
  sightlinePane.position.set(0, 2.1, -0.06);

  const haloMat = ctx.materials.glow(0xe9c97b, 1.0);
  const haloRing = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.045, 10, 32), haloMat);
  haloRing.position.set(0, 5.15, 0);

  group.add(leftPillar, rightPillar, lintel, stepBase, mirrorPane, sightlinePane, haloRing);
  group.scale.setScalar(scale);
  return { group, mirrorMat, sightlineMat, haloRing, haloMat };
}

type VitrineThemeId = 'd01' | 'd02' | 'd03' | 'd04' | 'd05' | 'd06_d08';

function buildMemoryVitrine(ctx: DioramaContext, theme: VitrineThemeId): {
  group: THREE.Group;
  turntable: THREE.Group;
  accentMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();

  // Minimalist white pedestal base (0.85m high)
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.82, 1.48), ctx.materials.toon(0xf8f9fc));
  base.position.y = 0.41;
  base.castShadow = true;
  base.receiveShadow = true;

  const rim = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.06, 1.56), ctx.materials.matte(0x5a6173));
  rim.position.y = 0.84;

  // Transparent display case
  const glassCase = new THREE.Mesh(
    new THREE.BoxGeometry(1.32, 0.68, 1.32),
    ctx.materials.glass(0xeaf4ff, 0.22)
  );
  glassCase.position.y = 1.21;

  const accentColors: Record<VitrineThemeId, number> = {
    d01: 0xe89b8b,
    d02: 0x6fb3e0,
    d03: 0x6c9a76,
    d04: 0xe9c97b,
    d05: 0x8baad0,
    d06_d08: 0xffca7a
  };
  const accentMat = ctx.materials.glow(accentColors[theme], 0.85);
  const glowPad = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.56, 0.04, 18), accentMat);
  glowPad.position.y = 0.89;

  // Rotating miniature memory diorama inside the vitrine
  const turntable = new THREE.Group();
  turntable.position.y = 0.92;

  if (theme === 'd01') {
    // D01 Wind Plateau: miniature windmill + coral flower
    const hill = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.44, 0.14, 12), ctx.materials.toon(0x6c9a76));
    hill.position.y = 0.07;
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.34, 8), ctx.materials.toon(0xf7f1e5));
    tower.position.y = 0.28;
    const blade1 = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.02), ctx.materials.toon(0xd8b38a));
    blade1.position.set(0, 0.42, 0.08);
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.02), ctx.materials.toon(0xd8b38a));
    blade2.position.set(0, 0.42, 0.08);
    turntable.add(hill, tower, blade1, blade2);
  } else if (theme === 'd02') {
    // D02 Mirror Saltlake: reflective disc + tiny bell tower + floating lantern
    const lake = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.03, 18), ctx.materials.water(0x6fb3e0, 0.85));
    lake.position.y = 0.02;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 0.16), ctx.materials.toon(0xf7f1e5));
    tower.position.set(0, 0.2, 0);
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), ctx.materials.glow(0xffca7a, 1.4));
    lantern.position.set(0.22, 0.38, 0.1);
    turntable.add(lake, tower, lantern);
  } else if (theme === 'd03') {
    // D03 Glass Conservatory: miniature dome + color prism
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      ctx.materials.glass(0x9cd3f5, 0.45)
    );
    dome.position.y = 0.04;
    const prism = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), ctx.materials.glow(0xe89b8b, 1.2));
    prism.position.y = 0.16;
    turntable.add(dome, prism);
  } else if (theme === 'd04') {
    // D04 Resort Peninsula: infinity pool deck + palm silhouette
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.1, 0.46), ctx.materials.toon(0xd8b38a));
    deck.position.y = 0.05;
    const pool = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.04, 0.28), ctx.materials.water(0x6fb3e0, 0.85));
    pool.position.set(-0.06, 0.11, 0);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.36, 6), ctx.materials.toon(0xb4845c));
    trunk.position.set(0.22, 0.26, 0.1);
    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.14, 7), ctx.materials.toon(0x6c9a76));
    crown.position.set(0.22, 0.45, 0.1);
    turntable.add(deck, pool, trunk, crown);
  } else if (theme === 'd05') {
    // D05 Sky Courtyard: aqueduct arch + floating island
    const archL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.32, 0.12), ctx.materials.toon(0xf7f1e5));
    archL.position.set(-0.18, 0.16, 0);
    const archR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.32, 0.12), ctx.materials.toon(0xf7f1e5));
    archR.position.set(0.18, 0.16, 0);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.08, 0.16), ctx.materials.toon(0x8baad0));
    bridge.position.y = 0.34;
    const orb = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.02, 8, 16), ctx.materials.glow(0xe9c97b, 1.1));
    orb.position.y = 0.46;
    turntable.add(archL, archR, bridge, orb);
  } else {
    // D06 Tidal Tram & D08 Bookshop Observatory collage
    const tram = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.14), ctx.materials.toon(0x6c9a76));
    tram.position.set(-0.16, 0.09, 0.12);
    const domeBase = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.16, 12), ctx.materials.toon(0xf7f1e5));
    domeBase.position.set(0.16, 0.08, -0.1);
    const domeTop = new THREE.Mesh(
      new THREE.SphereGeometry(0.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      ctx.materials.toon(0x526180)
    );
    domeTop.position.set(0.16, 0.16, -0.1);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.018, 8, 18), ctx.materials.glow(0xffca7a, 1.1));
    ring.rotation.x = Math.PI / 2.4;
    ring.position.set(0.16, 0.24, -0.1);
    turntable.add(tram, domeBase, domeTop, ring);
  }

  group.add(base, rim, glassCase, glowPad, turntable);
  return { group, turntable, accentMat };
}

const d10MemoryCorridor: DioramaModule = {
  meta: {
    id: 'd10_memory_corridor',
    title: 'D10 记忆拼贴白色回廊',
    subtitle: '56m 纯白极简三层画廊 × 四轴规则实时改写（天气/重力/色盘/音乐）× 非欧镜门终章',
    theme: '纯白极简画廊 / 规则改写 Meta 终章',
    mechanics: [
      '四轴自由组合规则改写',
      '重力升力与浮空踏石跃层',
      '微缩记忆拼贴展柜叙事',
      '程序化 Web Audio 声景合成',
      'AI 同伴领路与镜门拍照共鸣'
    ],
    tags: ['3D', 'gallery', 'meta', 'rule-rewriting', 'gravity', 'weather', 'audio', 'photography'],
    inspirations: [
      'Antichamber & Manifold Garden (非欧纯白镜面回廊)',
      'What Remains of Edith Finch (记忆拼贴环境叙事)',
      'Baba Is You (词条组合实时改写空间规则)'
    ],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 20],
    spawnLookAt: [0, 2.2, -16],
    boundsRadius: 30
  },

  create(ctx: DioramaContext): DioramaInstance {
    let weather: WeatherRule = 'clear';
    let gravity: GravityRule = 'normal';
    let palette: PaletteRule = 'gallery-white';
    let audioMode: AudioRuleMode = 'silence-chime';
    let presetIndex = 0;
    let simElapsed = 0;

    const changedAxes = new Set<string>();
    let reachedOverlook = false;
    let finaleTriggered = false;
    let resonanceFlash = 0;
    let portalTransitCount = 0;
    let portalCooldown = 0;

    // Register real vertical lift column UpdraftVolumes for the ascent shafts
    const UPDRAFT_IDS = [
      'd10_updraft_lower_central',
      'd10_updraft_upper_central',
      'd10_updraft_buoyant_west',
      'd10_updraft_buoyant_east'
    ] as const;

    ctx.collision?.addUpdraft({
      id: UPDRAFT_IDS[0],
      center: [0, 0, -4.5],
      size: [4.4, 4.4, 6.2],
      liftSpeed: 4.6,
      enabled: false
    });
    ctx.collision?.addUpdraft({
      id: UPDRAFT_IDS[1],
      center: [0, 3.0, -19.0],
      size: [4.4, 4.4, 5.8],
      liftSpeed: 5.0,
      enabled: false
    });
    ctx.collision?.addUpdraft({
      id: UPDRAFT_IDS[2],
      center: [-8, 0, -5.0],
      size: [3.6, 4.2, 5.6],
      liftSpeed: 5.4,
      enabled: false
    });
    ctx.collision?.addUpdraft({
      id: UPDRAFT_IDS[3],
      center: [8, 0, -5.0],
      size: [3.6, 4.2, 5.6],
      liftSpeed: 5.4,
      enabled: false
    });

    const syncGravityPhysics = (rule: GravityRule): void => {
      if (rule === 'normal') {
        ctx.setGlideConfig?.({
          enabled: false,
          maxFallSpeed: 2.2,
          horizontalSpeed: 7.4,
          updraftBoost: 1.25
        });
        for (const id of UPDRAFT_IDS) {
          ctx.collision?.setUpdraftEnabled(id, false);
        }
      } else if (rule === 'low-gravity') {
        ctx.setGlideConfig?.({
          enabled: true,
          maxFallSpeed: 1.4,
          horizontalSpeed: 7.6,
          updraftBoost: 1.35
        });
        ctx.collision?.setUpdraftEnabled(UPDRAFT_IDS[0], true);
        ctx.collision?.setUpdraftEnabled(UPDRAFT_IDS[1], true);
        ctx.collision?.setUpdraftEnabled(UPDRAFT_IDS[2], false);
        ctx.collision?.setUpdraftEnabled(UPDRAFT_IDS[3], false);
      } else {
        ctx.setGlideConfig?.({
          enabled: true,
          maxFallSpeed: 0.75,
          horizontalSpeed: 8.6,
          updraftBoost: 1.65
        });
        for (const id of UPDRAFT_IDS) {
          ctx.collision?.setUpdraftEnabled(id, true);
        }
      }
    };
    syncGravityPhysics(gravity);

    const memoryAudio = new MemoryCorridorAudio();

    const sampleHeight = (x: number, z: number): number =>
      computeGalleryHeight(x, z, gravity, simElapsed);
    ctx.setTerrainHeightSampler(sampleHeight);

    const root = new THREE.Group();
    root.name = 'd10_memory_corridor_root';
    ctx.scene.add(root);

    // Apply Godot-aligned modular kit pieces; skip custom interactive/animated meshes built richly below
    const customSkipIds = [
      'rule_console_center',
      'orb_weather',
      'orb_gravity',
      'orb_palette',
      'orb_audio',
      'vitrine_d01_wind',
      'vitrine_d02_saltlake',
      'vitrine_d03_conservatory',
      'vitrine_d04_resort',
      'vitrine_d05_sky',
      'vitrine_d06_d08_meta',
      'riser_lower_1',
      'riser_lower_2',
      'riser_upper_1',
      'riser_upper_2',
      'lift_ring_lower_1',
      'lift_ring_lower_2',
      'lift_ring_upper_1',
      'lift_ring_upper_2',
      'buoyant_step_w1',
      'buoyant_step_w2',
      'buoyant_step_e1',
      'buoyant_step_e2',
      'mezzanine_mirror_portal',
      'overlook_mirror_portal'
    ];
    ctx.applyBlueprint(blueprintData as DioramaBlueprint, customSkipIds, { autoCollide: true });

    // Lighting & atmosphere (updated live by Palette & Weather rules)
    const initialTheme = PALETTE_THEMES[palette];
    const atmosphere = ctx.applyAtmosphere?.(
      {
        mood: 'daytime',
        skyZenith: initialTheme.bg,
        skyHorizon: initialTheme.bg,
        skyGround: initialTheme.hemiGround,
        fogColor: initialTheme.fog,
        fogDensity: WEATHER_FOG_DENSITY[weather],
        sunColor: initialTheme.sunColor,
        sunIntensity: initialTheme.sunIntensity,
        sunPosition: [16, 28, 18],
        hemiSkyColor: initialTheme.hemiSky,
        hemiGroundColor: initialTheme.hemiGround,
        hemiIntensity: initialTheme.hemiIntensity
      },
      {
        shadowFrustumExtent: 34,
        practicalLights: [
          { position: [0, 3.6, 2], color: ctx.palette.lampWarm, intensity: 1.3, distance: 12 },
          { position: [0, 6.6, -12], color: ctx.palette.lampWarm, intensity: 1.3, distance: 12 },
          { position: [0, 9.6, -26], color: ctx.palette.lampWarm, intensity: 1.4, distance: 14 }
        ]
      }
    );

    const bgColor = new THREE.Color(initialTheme.bg);
    ctx.scene.background = bgColor;
    if (!ctx.scene.fog) {
      ctx.scene.fog = new THREE.FogExp2(initialTheme.fog, WEATHER_FOG_DENSITY[weather]);
    }

    const consoleLight = new THREE.PointLight(initialTheme.accentColor, 1.4, 14, 1.5);
    consoleLight.position.set(0, 2.4, 10);
    const overlookLight = new THREE.PointLight(initialTheme.portalColor, 1.8, 18, 1.4);
    overlookLight.position.set(0, 8.2, -25);
    root.add(consoleLight, overlookLight);

    // =========================================================================
    // 1. ARCHITECTURAL SHELL (56m Pure-White Gallery Nave, Side Wings & Supports)
    // =========================================================================
    const floorMat = ctx.materials.toon(initialTheme.floorTint, { surface: 'stone', overlayStrength: 0.5 });
    const wallMat = ctx.materials.toon(0xfafbff, { surface: 'plaster', overlayStrength: 0.55 });
    const accentTrimMat = ctx.materials.glow(initialTheme.accentColor, 0.75);

    // Wide ground gallery floor slab spanning the nave + vitrine wings (20m x 30m, Z = -2..+26)
    const groundSlab = new THREE.Mesh(new THREE.BoxGeometry(20, 0.36, 28), floorMat);
    groundSlab.position.set(0, -0.19, 12);
    groundSlab.receiveShadow = true;
    root.add(groundSlab);

    // Subtle recessed central luminous guide runner along the 56m spine
    const spineStrip = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.02, 24), accentTrimMat);
    spineStrip.position.set(0, 0.012, 11);
    root.add(spineStrip);

    // Minimalist white architectural colonnade walls framing the west & east gallery wings
    for (const side of [-1, 1]) {
      const wallX = side * 10.2;
      const wingWall = new THREE.Mesh(new THREE.BoxGeometry(0.36, 5.2, 27.6), wallMat);
      wingWall.position.set(wallX, 2.6, 12);
      wingWall.receiveShadow = true;
      root.add(wingWall);

      // Architectural pilaster ribs for crisp shadow rhythm
      for (const rz of [22, 14, 6, -2]) {
        const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.55, 5.4, 0.55), wallMat);
        pilaster.position.set(side * 9.85, 2.7, rz);
        pilaster.castShadow = true;
        pilaster.receiveShadow = true;
        root.add(pilaster);
      }
    }

    // Overhead white gallery skylight ribs (open sky between ribs for crisp orbit view)
    for (const bz of [22, 16, 10, 4, -10, -14, -24]) {
      const ribY = bz <= -20 ? 11.4 : bz <= -8 ? 8.6 : 5.4;
      const span = bz <= -8 ? 12.8 : 20.6;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 0.28, 0.34), wallMat);
      beam.position.set(0, ribY, bz);
      beam.castShadow = true;
      root.add(beam);
    }

    // Monumental architectural support columns beneath Y=3m Mezzanine and Y=6m Overlook
    for (const [cx, cy, cz, ch] of [
      [-5.2, 1.34, -9.5, 2.68],
      [5.2, 1.34, -9.5, 2.68],
      [-5.2, 1.34, -14.5, 2.68],
      [5.2, 1.34, -14.5, 2.68],
      [-5.2, 2.84, -23.5, 5.68],
      [5.2, 2.84, -23.5, 5.68],
      [-2.2, 2.84, -27.5, 5.68],
      [2.2, 2.84, -27.5, 5.68]
    ]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, ch, 12), wallMat);
      col.position.set(cx, cy, cz);
      col.castShadow = true;
      col.receiveShadow = true;
      root.add(col);
    }

    // =========================================================================
    // 2. CENTRAL RULE CONSOLE & 4 FLOATING MEMORY TOKEN ORBS
    // =========================================================================
    const ruleConsole = buildRuleConsole(ctx);
    ruleConsole.group.position.set(0, 0, 10);
    root.add(ruleConsole.group);

    const orbWeather = buildTokenOrb(ctx, 0x7ec8f2);
    orbWeather.group.position.set(-4, 2.05, 6);
    const orbGravity = buildTokenOrb(ctx, 0x6c9a76);
    orbGravity.group.position.set(4, 2.05, 6);
    const orbPalette = buildTokenOrb(ctx, 0xe9c97b);
    orbPalette.group.position.set(-4, 2.05, 14);
    const orbAudio = buildTokenOrb(ctx, 0xe89b8b);
    orbAudio.group.position.set(4, 2.05, 14);
    root.add(orbWeather.group, orbGravity.group, orbPalette.group, orbAudio.group);

    // =========================================================================
    // 3. SIX MINIATURE MEMORY COLLAGE VITRINES (D01–D08)
    // =========================================================================
    const vitrineSpecs: Array<{ theme: VitrineThemeId; pos: [number, number, number] }> = [
      { theme: 'd01', pos: [-6, 0, 18] },
      { theme: 'd02', pos: [6, 0, 18] },
      { theme: 'd03', pos: [-6, 0, 10] },
      { theme: 'd04', pos: [6, 0, 10] },
      { theme: 'd05', pos: [-6, 0, 2] },
      { theme: 'd06_d08', pos: [6, 0, 2] }
    ];
    const vitrines = vitrineSpecs.map((spec) => {
      const v = buildMemoryVitrine(ctx, spec.theme);
      v.group.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      root.add(v.group);
      return v;
    });

    // =========================================================================
    // 4. TWO NON-EUCLIDEAN MIRROR PORTALS (Y=3m Mezzanine & Y=6m Overlook)
    // =========================================================================
    const mezzaninePortal = buildMirrorPortal(ctx, 1.0);
    mezzaninePortal.group.position.set(0, 3.0, -14);
    const overlookPortal = buildMirrorPortal(ctx, 1.1);
    overlookPortal.group.position.set(0, 6.0, -26);
    root.add(mezzaninePortal.group, overlookPortal.group);

    // =========================================================================
    // 5. ANIMATED GRAVITY RISER PADS, BUOYANT STONES & LIFT RINGS
    // =========================================================================
    interface AnimatedPad {
      mesh: THREE.Group;
      x: number;
      z: number;
      baseY: number;
      targetLiftY: number;
      buoyantOnly: boolean;
      phase: number;
      rimMat: THREE.MeshStandardMaterial;
    }

    const createLiftPad = (
      x: number,
      z: number,
      baseY: number,
      targetLiftY: number,
      buoyantOnly: boolean,
      phase: number
    ): AnimatedPad => {
      const padGroup = new THREE.Group();
      const slab = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.3, 2.0), ctx.materials.toon(0xfafcff));
      slab.position.y = -0.15;
      slab.castShadow = true;
      slab.receiveShadow = true;
      const rimMat = ctx.materials.glow(0x7de0ff, 0.2);
      const rim = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.06, 2.08), rimMat);
      rim.position.y = -0.02;
      padGroup.add(slab, rim);
      padGroup.position.set(x, baseY, z);
      root.add(padGroup);
      return { mesh: padGroup, x, z, baseY, targetLiftY, buoyantOnly, phase, rimMat };
    };

    const animatedPads: AnimatedPad[] = [
      // Lower central risers (Ground -> Mezzanine)
      createLiftPad(0, -4, 0.0, 1.35, false, 0.0),
      createLiftPad(0, -6, 0.0, 2.25, false, 0.8),
      // Upper central risers (Mezzanine -> Overlook)
      createLiftPad(0, -18, 3.0, 4.1, false, 1.4),
      createLiftPad(0, -20, 3.0, 5.1, false, 2.1),
      // Lateral buoyant stepping stones (unlocked in buoyant mode)
      createLiftPad(-8, -4, 0.15, 1.45, true, 0.4),
      createLiftPad(-8, -6, 0.15, 2.35, true, 1.2),
      createLiftPad(8, -4, 0.15, 1.45, true, 1.8),
      createLiftPad(8, -6, 0.15, 2.35, true, 2.6)
    ];

    const liftRingMat = ctx.materials.glow(0x7de0ff, 0.2);
    const liftRings: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }> = [];
    for (const [rx, ry, rz, phase] of [
      [0, 1.4, -4, 0.0],
      [0, 2.5, -6, 1.1],
      [0, 4.4, -18, 2.2],
      [0, 5.5, -20, 3.3]
    ]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.055, 10, 28), liftRingMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(rx, ry, rz);
      root.add(ring);
      liftRings.push({ mesh: ring, baseY: ry, phase });
    }

    // =========================================================================
    // 6. WEATHER PARTICLE SYSTEMS (Clear Dust / Rain Streaks / Petals / Mist)
    // =========================================================================
    // 6a. Clear sunlit dust motes
    const dustCount = 90;
    const dustPositions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPositions[i * 3] = (Math.random() - 0.5) * 20;
      dustPositions[i * 3 + 1] = 0.6 + Math.random() * 8.5;
      dustPositions[i * 3 + 2] = -26 + Math.random() * 50;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.14,
      transparent: true,
      opacity: 0.55
    });
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    root.add(dustPoints);

    // 6b. Rain streaks (LineSegments)
    const rainCount = 180;
    const rainPositions = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) {
      const rx = (Math.random() - 0.5) * 24;
      const ry = Math.random() * 14;
      const rz = -28 + Math.random() * 54;
      rainPositions[i * 6] = rx;
      rainPositions[i * 6 + 1] = ry;
      rainPositions[i * 6 + 2] = rz;
      rainPositions[i * 6 + 3] = rx;
      rainPositions[i * 6 + 4] = ry - 0.65;
      rainPositions[i * 6 + 5] = rz;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0x9ed4ff,
      transparent: true,
      opacity: 0.65
    });
    const rainLines = new THREE.LineSegments(rainGeo, rainMat);
    rainLines.visible = false;
    root.add(rainLines);

    // 6c. Drifting summer petals
    const petalCount = 150;
    const petalPositions = new Float32Array(petalCount * 3);
    for (let i = 0; i < petalCount; i++) {
      petalPositions[i * 3] = (Math.random() - 0.5) * 22;
      petalPositions[i * 3 + 1] = 0.5 + Math.random() * 11;
      petalPositions[i * 3 + 2] = -28 + Math.random() * 54;
    }
    const petalGeo = new THREE.BufferGeometry();
    petalGeo.setAttribute('position', new THREE.BufferAttribute(petalPositions, 3));
    const petalMat = new THREE.PointsMaterial({
      color: 0xf7b2b7,
      size: 0.24,
      transparent: true,
      opacity: 0.85
    });
    const petalPoints = new THREE.Points(petalGeo, petalMat);
    petalPoints.visible = false;
    root.add(petalPoints);

    // 6d. Ethereal corridor mist ribbons
    const mistGroup = new THREE.Group();
    const mistMat = new THREE.MeshBasicMaterial({
      color: 0xf0f4fa,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const mistPlanes: THREE.Mesh[] = [];
    for (let i = 0; i < 8; i++) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(16, 4.2), mistMat);
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(0, 0.35 + (i % 3) * 0.45, 20 - i * 6.5);
      mistGroup.add(plane);
      mistPlanes.push(plane);
    }
    mistGroup.visible = false;
    root.add(mistGroup);

    // =========================================================================
    // 7. AI COMPANION & HUD OBJECTIVES / CUSTOM ACTIONS
    // =========================================================================
    const companion = ctx.createCompanion([2.2, 0, 18.0]);
    companion.setState('curious');
    companion.say('欢迎来到纯白记忆回廊！试试触碰四座词条石座，或按 [1]-[4] 改写这里的规则吧。', 5.0);

    const updateObjectives = (): void => {
      const items: ObjectiveItem[] = [
        {
          id: 'rewrite_rules',
          label: `组合改写画廊规则（已改写 ${changedAxes.size}/2 轴）`,
          done: changedAxes.size >= 2
        },
        {
          id: 'unlock_gravity',
          label: '改写重力轴为「低重」或「浮空」，升起跃层通路',
          done: gravity !== 'normal'
        },
        {
          id: 'reach_overlook',
          label: '沿升力通道登上 Y=6m 终章镜门高台',
          done: reachedOverlook
        },
        {
          id: 'photo_resonance',
          label: '在终章镜门互动或按 [P]→[F] 拍照触发记忆共鸣',
          done: finaleTriggered
        }
      ];
      ctx.hud.setObjectives(items);
    };

    const updateStatusBadge = (): void => {
      ctx.hud.setStatusBadge(
        `天气:${WEATHER_LABELS[weather]} · 重力:${GRAVITY_LABELS[gravity]} · 色盘:${PALETTE_THEMES[palette].label} · 音乐:${AUDIO_LABELS[audioMode]}`
      );
    };

    const syncVisualRules = (): void => {
      const theme = PALETTE_THEMES[palette];

      bgColor.setHex(theme.bg);
      ctx.scene.background = bgColor;
      if (ctx.scene.fog instanceof THREE.FogExp2) {
        ctx.scene.fog.color.setHex(theme.fog);
        ctx.scene.fog.density = WEATHER_FOG_DENSITY[weather];
      } else {
        ctx.scene.fog = new THREE.FogExp2(theme.fog, WEATHER_FOG_DENSITY[weather]);
      }

      if (atmosphere) {
        atmosphere.hemiLight.color.setHex(theme.hemiSky);
        atmosphere.hemiLight.groundColor.setHex(theme.hemiGround);
        atmosphere.hemiLight.intensity = theme.hemiIntensity;
        atmosphere.sunLight.color.setHex(theme.sunColor);
        atmosphere.sunLight.intensity = theme.sunIntensity;
      }

      consoleLight.color.setHex(theme.accentColor);
      overlookLight.color.setHex(theme.portalColor);

      floorMat.color.setHex(theme.floorTint);
      accentTrimMat.color.setHex(theme.accentColor);
      accentTrimMat.emissive.setHex(theme.accentColor);

      mezzaninePortal.mirrorMat.color.setHex(theme.portalColor);
      mezzaninePortal.mirrorMat.emissive.setHex(theme.portalColor);
      mezzaninePortal.sightlineMat.emissive.setHex(theme.accentColor);
      overlookPortal.mirrorMat.color.setHex(theme.portalColor);
      overlookPortal.mirrorMat.emissive.setHex(theme.portalColor);
      overlookPortal.sightlineMat.emissive.setHex(theme.accentColor);

      // Update weather visibility
      dustPoints.visible = weather === 'clear';
      rainLines.visible = weather === 'rain';
      petalPoints.visible = weather === 'petals';
      mistGroup.visible = weather === 'mist';
      mistMat.color.setHex(theme.fog);

      // Update orb & console indicator colors
      const weatherColorMap: Record<WeatherRule, number> = {
        clear: 0x7ec8f2,
        rain: 0x5ea2e6,
        petals: 0xf2a7b3,
        mist: 0xd0d8e8
      };
      const gravityColorMap: Record<GravityRule, number> = {
        normal: 0x8d97ad,
        'low-gravity': 0x6ce5ff,
        buoyant: 0x7bf0b8
      };
      const audioColorMap: Record<AudioRuleMode, number> = {
        'silence-chime': 0xcfd6e6,
        'wind-drone': 0x84d4a4,
        'tidal-bell': 0x7ec8f2,
        'starlight-chord': 0xffca7a
      };

      const wCol = weatherColorMap[weather];
      const gCol = gravityColorMap[gravity];
      const pCol = theme.accentColor;
      const aCol = audioColorMap[audioMode];

      orbWeather.coreMat.color.setHex(wCol);
      orbWeather.coreMat.emissive.setHex(wCol);
      orbGravity.coreMat.color.setHex(gCol);
      orbGravity.coreMat.emissive.setHex(gCol);
      orbPalette.coreMat.color.setHex(pCol);
      orbPalette.coreMat.emissive.setHex(pCol);
      orbAudio.coreMat.color.setHex(aCol);
      orbAudio.coreMat.emissive.setHex(aCol);

      const barColors = [wCol, gCol, pCol, aCol];
      ruleConsole.axisBars.forEach((mat, idx) => {
        mat.color.setHex(barColors[idx]);
        mat.emissive.setHex(barColors[idx]);
      });

      // Lift ring intensity reflects gravity unlock state
      const gravityActive = gravity !== 'normal';
      liftRingMat.color.setHex(gCol);
      liftRingMat.emissive.setHex(gCol);
      liftRingMat.emissiveIntensity = gravityActive ? 1.35 : 0.18;

      for (const pad of animatedPads) {
        const padActive = gravity === 'buoyant' || (gravity === 'low-gravity' && !pad.buoyantOnly);
        pad.rimMat.color.setHex(gCol);
        pad.rimMat.emissive.setHex(gCol);
        pad.rimMat.emissiveIntensity = padActive ? 1.15 : 0.15;
      }

      updateStatusBadge();
      updateObjectives();
      refreshCustomActions();
    };

    const applyAudioRule = (mode: AudioRuleMode): void => {
      audioMode = mode;
      if (mode === 'silence-chime') {
        ctx.audio.stopAmbience();
      } else if (mode === 'wind-drone') {
        ctx.audio.startAmbience('wind');
      } else if (mode === 'tidal-bell') {
        ctx.audio.startAmbience('bells');
      } else {
        ctx.audio.startAmbience('cicadas');
      }
      memoryAudio.setMode(mode);
    };

    const setWeather = (next: WeatherRule, silent = false): void => {
      weather = next;
      changedAxes.add('weather');
      syncVisualRules();
      if (!silent) {
        const idx = WEATHER_RULES.indexOf(next);
        ctx.audio.playChime(idx);
        memoryAudio.playRuleChime(idx, next === 'petals');
        ctx.hud.showToast(`天气规则已改写：${WEATHER_LABELS[next]}`);
        companion.setState('curious');
        companion.say(`空气变成了「${WEATHER_LABELS[next]}」的质感，光影也跟着呼吸起来了。`, 3.6);
      }
    };

    const setGravity = (next: GravityRule, silent = false): void => {
      gravity = next;
      changedAxes.add('gravity');
      // Refresh terrain height sampler registration & real glide/updraft physics
      ctx.setTerrainHeightSampler((x, z) => computeGalleryHeight(x, z, gravity, simElapsed));
      syncGravityPhysics(gravity);
      syncVisualRules();
      if (!silent) {
        const idx = GRAVITY_RULES.indexOf(next);
        ctx.audio.playChime(idx + 2);
        memoryAudio.playRuleChime(idx + 2, next !== 'normal');
        ctx.hud.showToast(`重力规则已改写：${GRAVITY_LABELS[next]}`);
        if (next === 'normal') {
          companion.setState('follow');
          companion.setTarget(null);
          companion.say('重力恢复常规了，升力石阶缓缓落回地面。', 3.4);
        } else {
          companion.setState('lead');
          companion.setTarget(new THREE.Vector3(0, 6.0, -24));
          companion.say(
            next === 'low-gravity'
              ? '低重升力通道启动了！快跟着光环一起走上夹层和终章高台！'
              : '浮空踏石升起来了！中轴和两侧都能轻松跃上高台哦！',
            4.2
          );
        }
      }
    };

    const setPalette = (next: PaletteRule, silent = false): void => {
      palette = next;
      changedAxes.add('palette');
      syncVisualRules();
      if (!silent) {
        const idx = PALETTE_RULES.indexOf(next);
        ctx.audio.playChime(idx + 1);
        memoryAudio.playRuleChime(idx + 1, next === 'summer-gold');
        ctx.hud.showToast(`色盘规则已改写：${PALETTE_THEMES[next].label}`);
        companion.setState('curious');
        companion.say(`整个画廊染上了「${PALETTE_THEMES[next].label}」记忆色调！`, 3.6);
      }
    };

    const setAudioRule = (next: AudioRuleMode, silent = false): void => {
      applyAudioRule(next);
      changedAxes.add('audio');
      syncVisualRules();
      if (!silent) {
        const idx = AUDIO_RULES.indexOf(next);
        ctx.audio.playChime(idx + 3);
        memoryAudio.playRuleChime(idx + 3, true);
        ctx.hud.showToast(`音乐规则已改写：${AUDIO_LABELS[next]}`);
        companion.setState('curious');
        companion.say(`听见了吗？回廊里响起了「${AUDIO_LABELS[next]}」的和声。`, 3.6);
      }
    };

    const cycleWeather = (): void => {
      const next = WEATHER_RULES[(WEATHER_RULES.indexOf(weather) + 1) % WEATHER_RULES.length];
      setWeather(next);
    };

    const cycleGravity = (): void => {
      const next = GRAVITY_RULES[(GRAVITY_RULES.indexOf(gravity) + 1) % GRAVITY_RULES.length];
      setGravity(next);
    };

    const cyclePalette = (): void => {
      const next = PALETTE_RULES[(PALETTE_RULES.indexOf(palette) + 1) % PALETTE_RULES.length];
      setPalette(next);
    };

    const cycleAudio = (): void => {
      const next = AUDIO_RULES[(AUDIO_RULES.indexOf(audioMode) + 1) % AUDIO_RULES.length];
      setAudioRule(next);
    };

    const applyNextPreset = (): void => {
      const preset = RULE_PRESETS[presetIndex % RULE_PRESETS.length];
      presetIndex++;
      weather = preset.weather;
      gravity = preset.gravity;
      palette = preset.palette;
      applyAudioRule(preset.audio);
      changedAxes.add('weather');
      changedAxes.add('gravity');
      changedAxes.add('palette');
      changedAxes.add('audio');
      ctx.setTerrainHeightSampler((x, z) => computeGalleryHeight(x, z, gravity, simElapsed));
      syncGravityPhysics(gravity);
      syncVisualRules();
      ctx.audio.playAwakenChord();
      memoryAudio.playRuleChime(4, true);
      ctx.hud.showToast(`已切换组合预设：${preset.name}`);
      companion.setState('lead');
      companion.setTarget(new THREE.Vector3(0, 6.0, -24));
      companion.say(preset.line, 4.5);
    };

    const teleportBetweenPortals = (direction: 'mezzanine-to-overlook' | 'overlook-to-mezzanine'): void => {
      portalTransitCount += 1;
      portalCooldown = 1.6;
      resonanceFlash = Math.max(resonanceFlash, 0.75);
      ctx.audio.playChime(direction === 'mezzanine-to-overlook' ? 4 : 2);
      memoryAudio.playRuleChime(direction === 'mezzanine-to-overlook' ? 4 : 2, true);

      if (direction === 'mezzanine-to-overlook') {
        ctx.teleportPlayer?.(0, 6.0 + 1.65, -23.6);
        reachedOverlook = true;
        ctx.hud.showToast('穿过夹层镜门，跃迁至 Y=6m 终章高台！', 3800);
        companion.setState('celebrate');
        companion.say('哇，镜门把我们直接带到了高台！试试再穿过镜门回到夹层，或者拍张照吧！', 4.6);
      } else {
        ctx.teleportPlayer?.(0, 3.0 + 1.65, -11.6);
        ctx.hud.showToast('穿过终章镜门，返回 Y=3m 夹层回廊', 3400);
      }
      updateObjectives();
    };

    const triggerFinaleResonance = (source: 'portal' | 'photo'): void => {
      finaleTriggered = true;
      resonanceFlash = 1.0;
      ctx.audio.playAwakenChord();
      memoryAudio.playRuleChime(5, true);
      companion.setState('celebrate');
      companion.say(
        source === 'photo'
          ? '咔嚓——这一瞬的纯白回廊与你改写的世界规则，已经永久定格在夏日记忆里啦！'
          : '镜门共鸣点亮了整座记忆回廊！所有箱庭的夏天，都在这里重逢了。',
        5.5
      );
      ctx.hud.showToast(
        source === 'photo'
          ? '拍照共鸣成功！记忆拼贴终章已定格'
          : '终章镜门共鸣！再次互动可经镜门往返夹层'
      );
      updateObjectives();
    };

    const refreshCustomActions = (): void => {
      const actions: CustomActionButton[] = [
        {
          id: 'd10_weather',
          label: `[1] 天气·${WEATHER_LABELS[weather]}`,
          hotkey: 'Digit1',
          active: weather !== 'clear',
          onClick: cycleWeather
        },
        {
          id: 'd10_gravity',
          label: `[2] 重力·${GRAVITY_LABELS[gravity]}`,
          hotkey: 'Digit2',
          active: gravity !== 'normal',
          onClick: cycleGravity
        },
        {
          id: 'd10_palette',
          label: `[3] 色盘·${PALETTE_THEMES[palette].label}`,
          hotkey: 'Digit3',
          active: palette !== 'gallery-white',
          onClick: cyclePalette
        },
        {
          id: 'd10_audio',
          label: `[4] 音乐·${AUDIO_LABELS[audioMode]}`,
          hotkey: 'Digit4',
          active: audioMode !== 'silence-chime',
          onClick: cycleAudio
        }
      ];
      ctx.hud.setCustomActions(actions);
    };

    // Register interactables
    const registeredIds = [
      'token_weather',
      'token_gravity',
      'token_palette',
      'token_audio',
      'rule_console',
      'mezzanine_mirror_portal',
      'overlook_mirror_portal'
    ];

    ctx.registerInteractable({
      id: 'token_weather',
      label: '改写天气词条',
      object: orbWeather.group,
      radius: 4.5,
      onInteract: cycleWeather
    });

    ctx.registerInteractable({
      id: 'token_gravity',
      label: '改写重力词条',
      object: orbGravity.group,
      radius: 4.5,
      onInteract: cycleGravity
    });

    ctx.registerInteractable({
      id: 'token_palette',
      label: '改写色盘词条',
      object: orbPalette.group,
      radius: 4.5,
      onInteract: cyclePalette
    });

    ctx.registerInteractable({
      id: 'token_audio',
      label: '改写音乐词条',
      object: orbAudio.group,
      radius: 4.5,
      onInteract: cycleAudio
    });

    ctx.registerInteractable({
      id: 'rule_console',
      label: '切换记忆规则组合预设',
      object: ruleConsole.group,
      radius: 4.8,
      onInteract: applyNextPreset
    });

    ctx.registerInteractable({
      id: 'mezzanine_mirror_portal',
      label: '穿过夹层镜门跃迁至终章高台',
      object: mezzaninePortal.group,
      radius: 4.8,
      onInteract: () => teleportBetweenPortals('mezzanine-to-overlook')
    });

    ctx.registerInteractable({
      id: 'overlook_mirror_portal',
      label: '触碰终章镜门触发共鸣 / 往返夹层',
      object: overlookPortal.group,
      radius: 5.5,
      onInteract: () => {
        if (!finaleTriggered) {
          triggerFinaleResonance('portal');
        } else {
          teleportBetweenPortals('overlook-to-mezzanine');
        }
      }
    });

    // Photo resonance listener
    const unsubscribePhoto = ctx.onPhotoTaken(({ cameraPos, cameraDir }) => {
      const toPortal = new THREE.Vector3(0, 7.8, -26).sub(cameraPos).normalize();
      const lookingNorth = cameraDir.z < -0.25 || cameraDir.dot(toPortal) > 0.35;
      if (lookingNorth || cameraPos.y >= 3.5) {
        triggerFinaleResonance('photo');
      } else {
        ctx.audio.playChime(2);
        memoryAudio.playRuleChime(2, false);
        ctx.hud.showToast('已记录当前画廊光影，面向北方镜门拍摄可触发终章共鸣');
      }
    });

    ctx.hud.setHint('WASD 移动 · [1]-[4] 或词条石座改写天气/重力/色盘/音乐 · [P]→[F] 镜门拍照共鸣');
    syncVisualRules();

    // =========================================================================
    // 8. PER-FRAME UPDATE, SNAPSHOT, SELF-TEST & DISPOSE
    // =========================================================================
    const update = (dt: number, state: RuntimeState): void => {
      simElapsed = state.elapsed;

      // Track player reaching Y=6.0m upper overlook
      if (!reachedOverlook && state.playerPosition.y >= 6.5 && state.playerPosition.z <= -21) {
        reachedOverlook = true;
        companion.setState('celebrate');
        companion.say('我们登上 Y=6m 终章高台了！在大镜门前互动或按下 [P]→[F] 拍一张纪念照吧！', 4.8);
        updateObjectives();
      }

      // Animate central rule console & 4 floating token orbs
      const orbLift = gravity === 'buoyant' ? 0.38 : gravity === 'low-gravity' ? 0.22 : 0;
      const spinMult = gravity === 'normal' ? 1.0 : 1.75;

      ruleConsole.ring.rotation.z = state.elapsed * 0.7 * spinMult;
      ruleConsole.prism.rotation.y = state.elapsed * 1.1 * spinMult;
      ruleConsole.prism.position.y = 1.32 + Math.sin(state.elapsed * 2.2) * 0.08 + orbLift * 0.35;

      const orbs = [orbWeather, orbGravity, orbPalette, orbAudio];
      orbs.forEach((orb, idx) => {
        orb.group.position.y = 2.05 + orbLift + Math.sin(state.elapsed * 2.1 + idx * 1.3) * 0.12;
        orb.core.rotation.y = state.elapsed * (0.9 + idx * 0.15) * spinMult;
        orb.halo.rotation.z = -state.elapsed * 1.2 * spinMult;
      });

      // Rotate miniature memory exhibits inside the 6 vitrines
      vitrines.forEach((v, idx) => {
        v.turntable.rotation.y = state.elapsed * (0.45 + (idx % 3) * 0.12);
      });

      // Animate mirror portal halos, directional sightline alignment & proximity step-through
      if (resonanceFlash > 0) {
        resonanceFlash = Math.max(0, resonanceFlash - dt * 0.7);
      }
      if (portalCooldown > 0) {
        portalCooldown = Math.max(0, portalCooldown - dt);
      }
      const haloIntensity = 0.95 + Math.sin(state.elapsed * 2.5) * 0.2 + resonanceFlash * 1.6;
      mezzaninePortal.haloMat.emissiveIntensity = haloIntensity;
      overlookPortal.haloMat.emissiveIntensity = haloIntensity + (finaleTriggered ? 0.45 : 0);
      mezzaninePortal.haloRing.rotation.z = state.elapsed * 0.45;
      overlookPortal.haloRing.rotation.z = -state.elapsed * (finaleTriggered ? 1.1 : 0.55);

      const toMezz = new THREE.Vector3(0, 5.1, -14).sub(state.playerPosition);
      const mezzDist = toMezz.length();
      const mezzAlign = mezzDist > 0.001 ? Math.max(0, state.playerForward.dot(toMezz.normalize())) : 0;
      mezzaninePortal.sightlineMat.opacity = 0.16 + mezzAlign * 0.42 + resonanceFlash * 0.2;
      mezzaninePortal.mirrorMat.emissiveIntensity = 0.42 + mezzAlign * 0.65 + resonanceFlash * 0.7;

      const toOverlook = new THREE.Vector3(0, 8.1, -26).sub(state.playerPosition);
      const overlookDist = toOverlook.length();
      const overlookAlign =
        overlookDist > 0.001 ? Math.max(0, state.playerForward.dot(toOverlook.normalize())) : 0;
      overlookPortal.sightlineMat.opacity = 0.16 + overlookAlign * 0.42 + resonanceFlash * 0.2;
      overlookPortal.mirrorMat.emissiveIntensity = 0.42 + overlookAlign * 0.65 + resonanceFlash * 0.7;

      if (portalCooldown <= 0) {
        const px = state.playerPosition.x;
        const py = state.playerPosition.y;
        const pz = state.playerPosition.z;
        if (Math.abs(px) < 1.35 && Math.abs(pz - -14) < 0.55 && Math.abs(py - 4.65) < 1.25 && state.playerForward.z < -0.25) {
          teleportBetweenPortals('mezzanine-to-overlook');
        } else if (Math.abs(px) < 1.45 && Math.abs(pz - -26) < 0.55 && Math.abs(py - 7.65) < 1.25 && state.playerForward.z < -0.25) {
          teleportBetweenPortals('overlook-to-mezzanine');
        }
      }

      // Smoothly animate gravity riser pads & buoyant stepping stones
      const lerpAlpha = Math.min(1, dt * 5.0);
      for (const pad of animatedPads) {
        let targetY = pad.baseY;
        if (gravity === 'low-gravity' && !pad.buoyantOnly) {
          targetY = pad.targetLiftY;
        } else if (gravity === 'buoyant') {
          targetY = pad.targetLiftY + Math.sin(state.elapsed * 2.5 + pad.phase) * 0.15;
        }
        pad.mesh.position.y = THREE.MathUtils.lerp(pad.mesh.position.y, targetY, lerpAlpha);
      }

      // Animate gravity lift rings
      for (const ring of liftRings) {
        const riseSpeed = gravity === 'normal' ? 0.4 : 1.8;
        const amp = gravity === 'normal' ? 0.08 : 0.35;
        ring.mesh.position.y = ring.baseY + Math.sin(state.elapsed * riseSpeed + ring.phase) * amp;
        ring.mesh.rotation.z = state.elapsed * (gravity === 'normal' ? 0.2 : 1.2);
      }

      // Animate active weather particles
      if (weather === 'clear') {
        const posAttr = dustGeo.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < dustCount; i++) {
          let y = posAttr.getY(i) + dt * 0.18;
          if (y > 9.5) y = 0.6;
          posAttr.setY(i, y);
        }
        posAttr.needsUpdate = true;
      } else if (weather === 'rain') {
        const posAttr = rainGeo.getAttribute('position') as THREE.BufferAttribute;
        const fall = dt * 11.5;
        for (let i = 0; i < rainCount; i++) {
          let topY = posAttr.getY(i * 2) - fall;
          if (topY < 0.2) topY = 13.5;
          posAttr.setY(i * 2, topY);
          posAttr.setY(i * 2 + 1, topY - 0.65);
        }
        posAttr.needsUpdate = true;
      } else if (weather === 'petals') {
        const posAttr = petalGeo.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < petalCount; i++) {
          let x = posAttr.getX(i) + Math.sin(state.elapsed + i) * dt * 0.55;
          let y = posAttr.getY(i) - dt * 1.15;
          if (y < 0.2) {
            y = 11.0;
            x = (Math.random() - 0.5) * 22;
          }
          posAttr.setX(i, x);
          posAttr.setY(i, y);
        }
        posAttr.needsUpdate = true;
      } else if (weather === 'mist') {
        mistPlanes.forEach((plane, idx) => {
          plane.position.x = Math.sin(state.elapsed * 0.35 + idx) * 2.4;
        });
      }
    };

    const getStateSnapshot = (): Record<string, unknown> => ({
      weather,
      gravity,
      palette,
      audio: audioMode,
      changedAxesCount: changedAxes.size,
      reachedOverlook,
      finaleTriggered,
      glideEnabled: gravity !== 'normal',
      portalTransitCount,
      companionState: companion.getState(),
      lowerRampHeightM: Number(computeGalleryHeight(0, -5, gravity, simElapsed).toFixed(2)),
      upperRampHeightM: Number(computeGalleryHeight(0, -19, gravity, simElapsed).toFixed(2))
    });

    const runHeadlessSelfTest = (): SelfTestResult => {
      const steps: string[] = [];
      let allOk = true;

      // 1. Cycle all 4 weather rules and verify fog density changes
      const observedFogs: number[] = [];
      for (const w of WEATHER_RULES) {
        setWeather(w, true);
        observedFogs.push(ctx.scene.fog instanceof THREE.FogExp2 ? ctx.scene.fog.density : 0);
      }
      const weatherOk = new Set(observedFogs).size === WEATHER_RULES.length;
      if (!weatherOk) allOk = false;
      steps.push(`Weather axis cycled (${WEATHER_RULES.join(' -> ')}): fog densities verified (${weatherOk ? 'OK' : 'FAIL'})`);

      // 2. Cycle all 3 gravity rules and verify terrain elevation + companion guidance
      setGravity('normal', true);
      const normalLowerY = computeGalleryHeight(0, -5, gravity, 0);
      const normalUpperY = computeGalleryHeight(0, -19, gravity, 0);

      setGravity('low-gravity', false);
      const lowGravLowerY = computeGalleryHeight(0, -5, gravity, 0);
      const lowGravUpperY = computeGalleryHeight(0, -19, gravity, 0);
      const companionLeadState = companion.getState();

      setGravity('buoyant', true);
      const buoyantSideY = computeGalleryHeight(8, -5, gravity, 0);

      const gravityOk =
        normalLowerY === 0 &&
        lowGravLowerY > 1.2 &&
        normalUpperY === 3.0 &&
        lowGravUpperY > 4.0 &&
        buoyantSideY > 1.0 &&
        companionLeadState === 'lead';
      if (!gravityOk) allOk = false;
      steps.push(
        `Gravity axis cycled (normal -> low-gravity -> buoyant): ramp Y ${normalLowerY.toFixed(2)}m->${lowGravLowerY.toFixed(2)}m, upper ${normalUpperY.toFixed(2)}m->${lowGravUpperY.toFixed(2)}m, side=${buoyantSideY.toFixed(2)}m, companion=${companionLeadState} (${gravityOk ? 'OK' : 'FAIL'})`
      );

      // 3. Cycle all 4 palette rules and verify scene background color updates
      const bgHexes: number[] = [];
      for (const p of PALETTE_RULES) {
        setPalette(p, true);
        bgHexes.push(bgColor.getHex());
      }
      const paletteOk = new Set(bgHexes).size === PALETTE_RULES.length;
      if (!paletteOk) allOk = false;
      steps.push(`Palette axis cycled (${PALETTE_RULES.join(' -> ')}): unique backgrounds=${new Set(bgHexes).size} (${paletteOk ? 'OK' : 'FAIL'})`);

      // 4. Cycle all 4 audio rules and verify synth mode state updates safely in headless mode
      const audioModesSeen: AudioRuleMode[] = [];
      for (const a of AUDIO_RULES) {
        setAudioRule(a, true);
        audioModesSeen.push(memoryAudio.getMode());
      }
      const audioOk = audioModesSeen.length === AUDIO_RULES.length && audioModesSeen[3] === 'starlight-chord';
      if (!audioOk) allOk = false;
      steps.push(`Audio axis cycled (${AUDIO_RULES.join(' -> ')}): synth mode verified (${audioOk ? 'OK' : 'FAIL'})`);

      // 5. Simulate upper overlook arrival + mirror portal finale + assert all scene coordinates finite
      update(1 / 60, {
        elapsed: 2.0,
        cameraMode: 'first-person',
        playerPosition: new THREE.Vector3(0, 7.65, -24),
        playerForward: new THREE.Vector3(0, 0, -1),
        playerSpeed: 2.0,
        idleSeconds: 0
      });
      triggerFinaleResonance('portal');

      let finiteCoords = true;
      ctx.scene.traverse((obj) => {
        if (
          !Number.isFinite(obj.position.x) ||
          !Number.isFinite(obj.position.y) ||
          !Number.isFinite(obj.position.z)
        ) {
          finiteCoords = false;
        }
      });
      if (!finiteCoords || !reachedOverlook || !finaleTriggered) allOk = false;
      steps.push(
        `Overlook finale & finite coordinate audit: reachedOverlook=${reachedOverlook}, finaleTriggered=${finaleTriggered}, finiteCoords=${finiteCoords} (${finiteCoords ? 'OK' : 'FAIL'})`
      );

      // Restore clean sunlit gallery default after self-test
      setWeather('clear', true);
      setGravity('normal', true);
      setPalette('gallery-white', true);
      setAudioRule('silence-chime', true);

      return {
        passed: allOk,
        steps,
        details: getStateSnapshot()
      };
    };

    const dispose = (): void => {
      unsubscribePhoto();
      memoryAudio.dispose();
      atmosphere?.dispose();
      ctx.audio.stopAmbience();
      ctx.setGlideConfig?.({
        enabled: false,
        maxFallSpeed: 2.2,
        horizontalSpeed: 7.4,
        updraftBoost: 1.25
      });
      for (const id of UPDRAFT_IDS) {
        ctx.collision?.removeUpdraft(id);
      }
      ctx.hud.setCustomActions([]);
      ctx.hud.setCompanionSpeech(null);
      for (const id of registeredIds) {
        ctx.unregisterInteractable(id);
      }
      ctx.scene.remove(root);
      disposeObjectTree(root);
    };

    return {
      update,
      dispose,
      getStateSnapshot,
      runHeadlessSelfTest
    };
  }
};

export default d10MemoryCorridor;
