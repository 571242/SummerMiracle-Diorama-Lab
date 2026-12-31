import * as THREE from 'three';
import type { AtmosphereHandle, AtmosphereMood, AtmospherePreset, MaterialToolkit } from './types';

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

export function createMaterialToolkit(): MaterialToolkit {
  const gradientMap = getToonGradient();

  return {
    toon(color, opts = {}) {
      return new THREE.MeshToonMaterial({
        color,
        gradientMap,
        emissive: opts.emissive ?? 0x000000,
        emissiveIntensity: opts.emissiveIntensity ?? 0,
        transparent: opts.transparent ?? false,
        opacity: opts.opacity ?? 1
      });
    },
    matte(color) {
      return new THREE.MeshStandardMaterial({
        color,
        roughness: 0.92,
        metalness: 0.02
      });
    },
    glass(color, opacity = 0.42) {
      return new THREE.MeshPhysicalMaterial({
        color,
        transparent: true,
        opacity,
        roughness: 0.12,
        metalness: 0.05,
        transmission: 0.25
      });
    },
    water(color, opacity = 0.78) {
      return new THREE.MeshStandardMaterial({
        color,
        roughness: 0.12,
        metalness: 0.35,
        transparent: true,
        opacity
      });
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
 * Applies a reusable atmosphere preset (sky dome, exponential fog, hemisphere light, and
 * wide-coverage shadow-casting directional sun) to a scene, replacing any previous preset cleanly.
 */
export function applyAtmospherePreset(
  scene: THREE.Scene,
  moodOrOverrides: AtmosphereMood | Partial<AtmospherePreset> = 'daytime',
  renderer?: THREE.WebGLRenderer
): AtmosphereHandle {
  // Dispose any previously applied engine atmosphere group
  const existing = scene.children.filter((child) => child.userData?.__engineAtmosphere === true);
  for (const old of existing) {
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
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 220;
  sunLight.shadow.camera.left = -64;
  sunLight.shadow.camera.right = 64;
  sunLight.shadow.camera.top = 64;
  sunLight.shadow.camera.bottom = -64;
  sunLight.shadow.bias = -0.0005;
  group.add(sunLight);

  scene.add(group);

  return {
    group,
    skyDome,
    sunLight,
    hemiLight,
    dispose() {
      if (group.parent) {
        group.parent.remove(group);
      }
      disposeObjectTree(group);
    }
  };
}
