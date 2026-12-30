import * as THREE from 'three';
import type { MaterialToolkit } from './types';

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
