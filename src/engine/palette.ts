import * as THREE from 'three';
import type {
  AtmosphereHandle,
  AtmosphereMood,
  AtmosphereOptions,
  AtmospherePreset,
  MaterialToolkit,
  MaterialToolkitOptions,
  PracticalLightSpec,
  QualityTier,
  SurfaceOverlayKind
} from './types';

/**
 * Default Lo-Fi Summer Palette (inspired by SummerMiracle's 8-color art direction).
 * Dioramas are free to override or invent any palette for experimental moods.
 */
export const LOFI_SUMMER_PALETTE = {
  wallCream: 0xf7f1e5,
  oakWarm: 0xd8b38a,
  woodAccent: 0xb4845c,
  linenWhite: 0xefe6d5,
  sunGold: 0xfff3d4,
  lampWarm: 0xffca7a,
  shadowLavender: 0x736b96,
  shadowSoft: 0x837aa6,
  pencilOutline: 0x4e4259,
  summerSky: 0x9cd3f5,
  skyZenith: 0xe8f5fc,
  oceanBlue: 0x6fb3e0,
  leafGreen: 0x6c9a76,
  leafShadow: 0x446b66,
  coralSoft: 0xe89b8b,
  hydrangeaBlue: 0x8baad0,
  butterYellow: 0xe9c97b
} as const;

let cachedToonGradient: THREE.DataTexture | null = null;

function getToonGradient(): THREE.DataTexture {
  if (cachedToonGradient) return cachedToonGradient;
  // 4-band soft cel ramp avoiding harsh black shadows
  const data = new Uint8Array([
    115, 115, 130, 255,
    170, 170, 182, 255,
    220, 220, 226, 255,
    255, 255, 255, 255
  ]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  cachedToonGradient = tex;
  return tex;
}

const cachedSurfaceTextures = new Map<SurfaceOverlayKind, THREE.Texture>();

function seededNoise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function createProceduralSurfaceTexture(kind: SurfaceOverlayKind): THREE.Texture {
  const seedMap: Record<SurfaceOverlayKind, number> = {
    stone: 1019,
    plaster: 2027,
    timber: 3037,
    water: 4049
  };
  const rand = seededNoise(seedMap[kind]);

  if (typeof document !== 'undefined') {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    if (ctx) {
      // Base near-white tone so optional albedo multiplication stays faithful to palette
      ctx.fillStyle = '#f2f2f2';
      ctx.fillRect(0, 0, size, size);

      if (kind === 'stone') {
        // Mineral grain, subtle block joints, and lower-edge patina
        for (let i = 0; i < 180; i++) {
          const x = Math.floor(rand() * size);
          const y = Math.floor(rand() * size);
          const v = Math.floor(195 + rand() * 55);
          ctx.fillStyle = `rgb(${v},${v},${Math.min(255, v + 4)})`;
          ctx.fillRect(x, y, 2, 2);
        }
        ctx.strokeStyle = 'rgba(150, 145, 160, 0.32)';
        ctx.lineWidth = 1;
        for (let y = 16; y < size; y += 16) {
          ctx.beginPath();
          ctx.moveTo(0, y + 0.5);
          ctx.lineTo(size, y + 0.5);
          ctx.stroke();
          const offset = (y / 16) % 2 === 0 ? 0 : 16;
          for (let x = offset; x < size; x += 32) {
            ctx.beginPath();
            ctx.moveTo(x + 0.5, y - 16);
            ctx.lineTo(x + 0.5, y);
            ctx.stroke();
          }
        }
        const grime = ctx.createLinearGradient(0, size * 0.72, 0, size);
        grime.addColorStop(0, 'rgba(120, 112, 132, 0)');
        grime.addColorStop(1, 'rgba(120, 112, 132, 0.24)');
        ctx.fillStyle = grime;
        ctx.fillRect(0, size * 0.72, size, size * 0.28);
      } else if (kind === 'plaster') {
        // Chalky stucco micro-grain + subtle vertical rain-streak weathering
        for (let i = 0; i < 220; i++) {
          const x = Math.floor(rand() * size);
          const y = Math.floor(rand() * size);
          const v = Math.floor(218 + rand() * 34);
          ctx.fillStyle = `rgb(${v},${v},${v - 2})`;
          ctx.fillRect(x, y, 2, 2);
        }
        for (let i = 0; i < 10; i++) {
          const x = Math.floor(rand() * size);
          const h = 12 + Math.floor(rand() * 26);
          ctx.fillStyle = 'rgba(145, 138, 152, 0.14)';
          ctx.fillRect(x, 0, 1 + (i % 2), h);
        }
      } else if (kind === 'timber') {
        // Fine horizontal wood grain streaks and subtle plank seams
        for (let y = 0; y < size; y++) {
          const wave = Math.sin(y * 0.45) * 8 + (rand() - 0.5) * 14;
          const v = Math.max(185, Math.min(252, Math.round(230 + wave)));
          ctx.fillStyle = `rgb(${v},${Math.max(180, v - 4)},${Math.max(175, v - 10)})`;
          ctx.fillRect(0, y, size, 1);
        }
        ctx.fillStyle = 'rgba(125, 98, 78, 0.26)';
        for (let y = 16; y < size; y += 16) {
          ctx.fillRect(0, y, size, 1);
        }
      } else {
        // Soft layered water ripple caustics
        for (let y = 0; y < size; y += 2) {
          for (let x = 0; x < size; x += 2) {
            const wave =
              Math.sin((x / size) * Math.PI * 4 + Math.cos((y / size) * Math.PI * 2)) * 0.5 +
              Math.cos((y / size) * Math.PI * 6) * 0.5;
            const v = Math.max(190, Math.min(255, Math.round(226 + wave * 24)));
            ctx.fillStyle = `rgb(${v},${v},${v})`;
            ctx.fillRect(x, y, 2, 2);
          }
        }
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(kind === 'water' ? 3 : 2, kind === 'water' ? 3 : 2);
      tex.needsUpdate = true;
      return tex;
    }
  }

  // Deterministic headless fallback (Node / Vitest without DOM Canvas)
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let lum = 236;
      if (kind === 'stone') {
        const seam = y % 8 === 0 || (x + (Math.floor(y / 8) % 2) * 8) % 16 === 0;
        lum = seam ? 196 : Math.round(218 + rand() * 30);
      } else if (kind === 'plaster') {
        lum = Math.round(224 + rand() * 28);
      } else if (kind === 'timber') {
        const seam = y % 8 === 0;
        lum = seam ? 192 : Math.round(220 + Math.sin(y * 0.6) * 10 + rand() * 14);
      } else {
        lum = Math.round(224 + Math.sin((x / size) * Math.PI * 4 + (y / size) * Math.PI * 2) * 22);
      }
      const idx = (y * size + x) * 4;
      data[idx] = lum;
      data[idx + 1] = lum;
      data[idx + 2] = lum;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(kind === 'water' ? 3 : 2, kind === 'water' ? 3 : 2);
  tex.needsUpdate = true;
  return tex;
}

export function getProceduralSurfaceTexture(kind: SurfaceOverlayKind): THREE.Texture {
  const existing = cachedSurfaceTextures.get(kind);
  if (existing) return existing;
  const tex = createProceduralSurfaceTexture(kind);
  cachedSurfaceTextures.set(kind, tex);
  return tex;
}

export function getCachedSurfaceTextureCount(): number {
  return cachedSurfaceTextures.size;
}

export function disposeCachedSurfaceTextures(): void {
  for (const tex of cachedSurfaceTextures.values()) {
    tex.dispose();
  }
  cachedSurfaceTextures.clear();
}

export interface ContactShadowOptions {
  opacity?: number;
  yOffset?: number;
  color?: number;
}

let cachedContactShadowTexture: THREE.Texture | null = null;

function createContactShadowTexture(): THREE.Texture {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;

    if (ctx) {
      const half = size * 0.5;
      const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
      grad.addColorStop(0, 'rgba(26, 22, 38, 0.92)');
      grad.addColorStop(0.42, 'rgba(26, 22, 38, 0.62)');
      grad.addColorStop(0.74, 'rgba(26, 22, 38, 0.18)');
      grad.addColorStop(1, 'rgba(26, 22, 38, 0)');
      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);

      const tex = new THREE.CanvasTexture(canvas);
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      return tex;
    }
  }

  // Deterministic headless fallback (Node / Vitest without DOM Canvas)
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  const center = (size - 1) * 0.5;
  const invRadius = 1 / (size * 0.5);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - center) * invRadius;
      const dy = (y - center) * invRadius;
      const dist = Math.hypot(dx, dy);
      const t = Math.max(0, 1 - dist);
      const alpha = Math.round(t * t * 235);
      const idx = (y * size + x) * 4;
      data[idx] = 26;
      data[idx + 1] = 22;
      data[idx + 2] = 38;
      data[idx + 3] = alpha;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function getContactShadowTexture(): THREE.Texture {
  if (!cachedContactShadowTexture) {
    cachedContactShadowTexture = createContactShadowTexture();
  }
  return cachedContactShadowTexture;
}

export function hasCachedContactShadowTexture(): boolean {
  return cachedContactShadowTexture !== null;
}

export function disposeCachedContactShadowTexture(): void {
  if (cachedContactShadowTexture) {
    cachedContactShadowTexture.dispose();
    cachedContactShadowTexture = null;
  }
}

/**
 * Creates a lightweight soft radial contact-shadow decal plane lying slightly above y = 0
 * to anchor props, proxies, and characters to the ground without Z-fighting.
 */
export function createContactShadowDecal(
  width: number,
  depth: number = width,
  options: ContactShadowOptions = {}
): THREE.Mesh {
  const w = Math.max(0.05, width);
  const d = Math.max(0.05, depth);
  const geo = new THREE.PlaneGeometry(w, d);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.MeshBasicMaterial({
    color: options.color ?? 0xffffff,
    map: getContactShadowTexture(),
    transparent: true,
    opacity: options.opacity ?? 0.34,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'engine_contact_shadow';
  mesh.position.y = options.yOffset ?? 0.015;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 1;
  mesh.userData.isContactShadow = true;
  return mesh;
}

function applyProceduralOverlay<T extends THREE.MeshToonMaterial | THREE.MeshStandardMaterial>(
  material: T,
  surface: SurfaceOverlayKind | undefined,
  qualityTier: QualityTier,
  strength = 1
): T {
  if (!surface) return material;
  const tex = getProceduralSurfaceTexture(surface);
  const clampedStrength = THREE.MathUtils.clamp(strength, 0.1, 2.0);
  const bumpScaleBase =
    surface === 'stone' ? 0.032 : surface === 'timber' ? 0.024 : surface === 'water' ? 0.02 : 0.016;

  material.bumpMap = tex;
  material.bumpScale = bumpScaleBase * clampedStrength * (qualityTier === 'high' ? 1.35 : 0.85);

  if (qualityTier === 'high') {
    material.map = tex;
    if (material instanceof THREE.MeshStandardMaterial) {
      material.roughnessMap = tex;
    }
  }
  material.needsUpdate = true;
  return material;
}

export function createMaterialToolkit(options: MaterialToolkitOptions = {}): MaterialToolkit {
  const qualityTier: QualityTier = options.qualityTier ?? 'standard';
  const gradientMap = getToonGradient();

  return {
    qualityTier,
    toon(color, opts = {}) {
      const mat = new THREE.MeshToonMaterial({
        color,
        gradientMap,
        emissive: opts.emissive ?? 0x000000,
        emissiveIntensity: opts.emissiveIntensity ?? 0,
        transparent: opts.transparent ?? false,
        opacity: opts.opacity ?? 1
      });
      return applyProceduralOverlay(mat, opts.surface, qualityTier, opts.overlayStrength);
    },
    matte(color, opts = {}) {
      const mat = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.92,
        metalness: 0.02
      });
      const surface = opts.surface ?? (qualityTier === 'high' ? 'plaster' : undefined);
      return applyProceduralOverlay(mat, surface, qualityTier, opts.overlayStrength);
    },
    glass(color, opacity = 0.42, opts = {}) {
      const mat = new THREE.MeshPhysicalMaterial({
        color,
        transparent: true,
        opacity,
        roughness: qualityTier === 'high' ? 0.09 : 0.12,
        metalness: 0.05,
        transmission: 0.25
      });
      if (qualityTier === 'high' || opts.envMapIntensity !== undefined) {
        mat.envMapIntensity = opts.envMapIntensity ?? 1.25;
      }
      return mat;
    },
    water(color, opacity = 0.78, opts = {}) {
      const mat = new THREE.MeshStandardMaterial({
        color,
        roughness: qualityTier === 'high' ? 0.1 : 0.12,
        metalness: 0.35,
        transparent: true,
        opacity
      });
      if (qualityTier === 'high') {
        mat.envMapIntensity = 1.2;
      }
      const surface = opts.surface ?? (qualityTier === 'high' ? 'water' : undefined);
      return applyProceduralOverlay(mat, surface, qualityTier, opts.overlayStrength);
    },
    glow(color, intensity = 1.15) {
      return new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: intensity,
        roughness: 0.3,
        metalness: 0.05
      });
    }
  };
}

export function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        m.dispose();
      }
    }
  });
}

/**
 * Reusable sky dome, fog, and lighting mood presets for 45m–80m multi-tier dioramas.
 */
export const ATMOSPHERE_PRESETS: Record<AtmosphereMood, AtmospherePreset> = {
  daytime: {
    mood: 'daytime',
    skyZenith: 0x6fb7ec,
    skyHorizon: 0xdff2fc,
    skyGround: 0xc5d8c8,
    fogColor: 0xd8eef9,
    fogDensity: 0.0042,
    sunColor: 0xfff4d6,
    sunIntensity: 1.55,
    sunPosition: [42, 64, 36],
    hemiSkyColor: 0xbce2ff,
    hemiGroundColor: 0x8f889e,
    hemiIntensity: 0.85,
    exposure: 1.06
  },
  sunset: {
    mood: 'sunset',
    skyZenith: 0x5d6ea8,
    skyHorizon: 0xf7a47a,
    skyGround: 0x7b5d72,
    fogColor: 0xe8a892,
    fogDensity: 0.0052,
    sunColor: 0xffb978,
    sunIntensity: 1.65,
    sunPosition: [-58, 24, 34],
    hemiSkyColor: 0xffcca3,
    hemiGroundColor: 0x63557a,
    hemiIntensity: 0.78,
    exposure: 1.04
  },
  twilight: {
    mood: 'twilight',
    skyZenith: 0x20284c,
    skyHorizon: 0x6d689c,
    skyGround: 0x2c2b44,
    fogColor: 0x484973,
    fogDensity: 0.0064,
    sunColor: 0xb8c8ff,
    sunIntensity: 0.95,
    sunPosition: [-36, 44, -48],
    hemiSkyColor: 0x7f8cc4,
    hemiGroundColor: 0x35324e,
    hemiIntensity: 0.72,
    exposure: 0.98
  },
  coastal: {
    mood: 'coastal',
    skyZenith: 0x56a8e8,
    skyHorizon: 0xcdeef8,
    skyGround: 0x7dbad6,
    fogColor: 0xcce8f5,
    fogDensity: 0.0038,
    sunColor: 0xfff8e2,
    sunIntensity: 1.6,
    sunPosition: [52, 56, -28],
    hemiSkyColor: 0xaadfff,
    hemiGroundColor: 0x7099b2,
    hemiIntensity: 0.92,
    exposure: 1.08
  }
};

/**
 * Creates a lightweight vertex-colored gradient sky dome that renders cleanly on SwiftShader
 * without custom GLSL shader compilation overhead.
 */
export function createSkyDome(
  zenithHex: number,
  horizonHex: number,
  groundHex: number,
  radius = 420
): THREE.Mesh {
  const geo = new THREE.SphereGeometry(radius, 18, 12);
  const posAttr = geo.getAttribute('position');
  const colors = new Float32Array(posAttr.count * 3);
  const zenith = new THREE.Color(zenithHex);
  const horizon = new THREE.Color(horizonHex);
  const ground = new THREE.Color(groundHex);
  const tmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const ny = THREE.MathUtils.clamp(posAttr.getY(i) / radius, -1, 1);
    if (ny >= 0) {
      const t = Math.pow(ny, 0.65);
      tmp.copy(horizon).lerp(zenith, t);
    } else {
      const t = Math.pow(-ny, 0.6);
      tmp.copy(horizon).lerp(ground, t);
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false
  });
  const dome = new THREE.Mesh(geo, mat);
  dome.name = 'engine_sky_dome';
  dome.renderOrder = -10;
  return dome;
}

/**
 * Generates a lightweight PMREM sky environment map for physically-based glass & water reflections.
 * Caller owns the returned WebGLRenderTarget and must call `.dispose()` on scene unload.
 */
export function createSkyEnvironmentMap(
  renderer: THREE.WebGLRenderer,
  zenithHex: number,
  horizonHex: number,
  groundHex: number
): THREE.WebGLRenderTarget | null {
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const dome = createSkyDome(zenithHex, horizonHex, groundHex, 48);
    envScene.add(dome);
    const envRT = pmrem.fromScene(envScene, 0.04);
    disposeObjectTree(envScene);
    pmrem.dispose();
    return envRT;
  } catch {
    return null;
  }
}

/**
 * Builds a bounded warm practical interior light pool with optional opaque backing plane
 * to prevent light bleed through thin walls (Double G Diecast lighting guidance).
 */
export function createPracticalLightPool(spec: PracticalLightSpec): {
  group: THREE.Group;
  light: THREE.PointLight;
  backingPlane: THREE.Mesh | null;
} {
  const group = new THREE.Group();
  group.name = 'engine_practical_light_pool';
  group.position.set(spec.position[0], spec.position[1], spec.position[2]);

  const color = spec.color ?? LOFI_SUMMER_PALETTE.lampWarm;
  const intensity = spec.intensity ?? 1.35;
  const distance = THREE.MathUtils.clamp(spec.distance ?? 7.5, 1.5, 18);
  const decay = Math.max(1.5, spec.decay ?? 2);

  const light = new THREE.PointLight(color, intensity, distance, decay);
  light.castShadow = false;
  group.add(light);

  let backingPlane: THREE.Mesh | null = null;
  if (spec.backingPlane) {
    const bp = spec.backingPlane;
    const planeGeo = new THREE.PlaneGeometry(Math.max(0.2, bp.width), Math.max(0.2, bp.height));
    const planeMat = new THREE.MeshStandardMaterial({
      color: bp.color ?? LOFI_SUMMER_PALETTE.pencilOutline,
      roughness: 0.95,
      metalness: 0,
      side: THREE.DoubleSide
    });
    backingPlane = new THREE.Mesh(planeGeo, planeMat);
    backingPlane.name = 'engine_practical_light_backing';
    const off = bp.offset ?? [0, 0, -0.12];
    backingPlane.position.set(off[0], off[1], off[2]);
    if (bp.rotationY !== undefined) {
      backingPlane.rotation.y = bp.rotationY;
    }
    backingPlane.castShadow = false;
    backingPlane.receiveShadow = false;
    group.add(backingPlane);
  }

  return { group, light, backingPlane };
}

/**
 * Applies a reusable atmosphere preset (sky dome, exponential fog, hemisphere light, and
 * shadow-casting directional sun) to a scene, replacing any previous preset cleanly.
 */
export function applyAtmospherePreset(
  scene: THREE.Scene,
  moodOrOverrides: AtmosphereMood | Partial<AtmospherePreset> = 'daytime',
  renderer?: THREE.WebGLRenderer,
  options: AtmosphereOptions = {}
): AtmosphereHandle {
  // Dispose any previously applied engine atmosphere group and its PMREM env map
  const existing = scene.children.filter((child) => child.userData?.__engineAtmosphere === true);
  for (const old of existing) {
    const oldEnvRT = old.userData?.__engineEnvRT as THREE.WebGLRenderTarget | undefined;
    if (oldEnvRT) {
      if (scene.environment === oldEnvRT.texture) {
        scene.environment = null;
      }
      oldEnvRT.dispose();
    }
    scene.remove(old);
    disposeObjectTree(old);
  }

  const basePreset =
    typeof moodOrOverrides === 'string'
      ? ATMOSPHERE_PRESETS[moodOrOverrides]
      : ATMOSPHERE_PRESETS[moodOrOverrides.mood ?? 'daytime'];

  const preset: AtmospherePreset =
    typeof moodOrOverrides === 'string'
      ? basePreset
      : { ...basePreset, ...moodOrOverrides };

  const qualityTier: QualityTier = options.qualityTier ?? 'standard';
  const shadowMapSize = qualityTier === 'high' ? 2048 : 1024;
  const shadowExtent = THREE.MathUtils.clamp(
    options.shadowFrustumExtent ?? (qualityTier === 'high' ? 32 : 40),
    12,
    64
  );

  scene.background = new THREE.Color(preset.skyHorizon);
  scene.fog = new THREE.FogExp2(preset.fogColor, preset.fogDensity);
  if (renderer) {
    renderer.toneMappingExposure = preset.exposure;
  }

  const group = new THREE.Group();
  group.name = `engine_atmosphere_${preset.mood}`;
  group.userData.__engineAtmosphere = true;

  const skyDome = createSkyDome(preset.skyZenith, preset.skyHorizon, preset.skyGround);
  group.add(skyDome);

  const hemiLight = new THREE.HemisphereLight(
    preset.hemiSkyColor,
    preset.hemiGroundColor,
    preset.hemiIntensity
  );
  group.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(preset.sunColor, preset.sunIntensity);
  sunLight.position.set(preset.sunPosition[0], preset.sunPosition[1], preset.sunPosition[2]);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 200;
  sunLight.shadow.camera.left = -shadowExtent;
  sunLight.shadow.camera.right = shadowExtent;
  sunLight.shadow.camera.top = shadowExtent;
  sunLight.shadow.camera.bottom = -shadowExtent;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.02;
  sunLight.shadow.camera.updateProjectionMatrix();
  group.add(sunLight);

  // Opt-in PMREMGenerator sky IBL (enabled automatically in 'high' tier when renderer is present)
  const enableIBL = options.enableEnvironmentIBL ?? (qualityTier === 'high');
  let envRT: THREE.WebGLRenderTarget | null = null;
  if (enableIBL && renderer) {
    envRT = createSkyEnvironmentMap(renderer, preset.skyZenith, preset.skyHorizon, preset.skyGround);
    if (envRT) {
      scene.environment = envRT.texture;
      group.userData.__engineEnvRT = envRT;
    }
  }

  // Optional bounded warm practical interior light pools
  const practicalLights: THREE.PointLight[] = [];
  if (options.practicalLights && options.practicalLights.length > 0) {
    for (const spec of options.practicalLights) {
      const pool = createPracticalLightPool(spec);
      group.add(pool.group);
      practicalLights.push(pool.light);
    }
  }

  scene.add(group);

  let disposed = false;
  return {
    group,
    skyDome,
    sunLight,
    hemiLight,
    envMap: envRT?.texture ?? null,
    practicalLights,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (envRT) {
        if (scene.environment === envRT.texture) {
          scene.environment = null;
        }
        envRT.dispose();
        envRT = null;
      }
      if (group.parent) {
        group.parent.remove(group);
      }
      disposeObjectTree(group);
    }
  };
}
