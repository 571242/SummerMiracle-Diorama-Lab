import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  QUALITY_STORAGE_KEY,
  detectQualityTierFromWebGLContext,
  parseDioramaRouteId,
  parseQualityFromUrl,
  parseQualityTier,
  readSavedQualityTier,
  resolveQualityTier,
  saveQualityTier,
  type StorageLike,
  type WebGLContextLike
} from '../src/engine/quality';
import { DioramaRuntime } from '../src/engine/runtime';
import type { CameraMode, QualityTier } from '../src/engine/types';

function createMockWebGLContext(options: {
  unmaskedRenderer?: string | null;
  renderer?: string | null;
  maxTextureSize?: number;
  throwOnDebugInfo?: boolean;
}): WebGLContextLike {
  const RENDERER = 0x1f01;
  const MAX_TEXTURE_SIZE = 0x0d33;
  const UNMASKED_RENDERER_WEBGL = 0x9246;

  return {
    RENDERER,
    MAX_TEXTURE_SIZE,
    getExtension(name: string) {
      if (name === 'WEBGL_debug_renderer_info') {
        if (options.throwOnDebugInfo) {
          throw new Error('extension blocked');
        }
        if (options.unmaskedRenderer === null || options.unmaskedRenderer === undefined) {
          return null;
        }
        return { UNMASKED_RENDERER_WEBGL };
      }
      return null;
    },
    getParameter(pname: number) {
      if (pname === MAX_TEXTURE_SIZE) {
        return options.maxTextureSize ?? 4096;
      }
      if (pname === UNMASKED_RENDERER_WEBGL) {
        return options.unmaskedRenderer ?? null;
      }
      if (pname === RENDERER) {
        return options.renderer ?? 'WebKit WebGL';
      }
      return null;
    }
  };
}

describe('WebGL GPU capability probe (detectQualityTierFromWebGLContext)', () => {
  it('classifies known software renderers as standard', () => {
    const softwareNames = [
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
      'llvmpipe (LLVM 15.0.7, 256 bits)',
      'Apple Software Renderer',
      'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0)',
      'Mesa OffScreen'
    ];

    for (const rendererName of softwareNames) {
      const glUnmasked = createMockWebGLContext({ unmaskedRenderer: rendererName, maxTextureSize: 8192 });
      expect(detectQualityTierFromWebGLContext(glUnmasked)).toBe('standard');

      const glFallback = createMockWebGLContext({
        unmaskedRenderer: null,
        renderer: rendererName,
        maxTextureSize: 8192
      });
      expect(detectQualityTierFromWebGLContext(glFallback)).toBe('standard');
    }
  });

  it('classifies GPUs with MAX_TEXTURE_SIZE < 2048 or missing context as standard', () => {
    expect(detectQualityTierFromWebGLContext(null)).toBe('standard');
    expect(detectQualityTierFromWebGLContext(undefined)).toBe('standard');

    const smallTex = createMockWebGLContext({
      unmaskedRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070)',
      maxTextureSize: 1024
    });
    expect(detectQualityTierFromWebGLContext(smallTex)).toBe('standard');
  });

  it('classifies hardware GPUs with MAX_TEXTURE_SIZE >= 2048 as high', () => {
    const hardwareNames = [
      'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0)',
      'Apple M3 Pro',
      'ANGLE (AMD, AMD Radeon RX 7800 XT)',
      'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics)'
    ];

    for (const rendererName of hardwareNames) {
      const gl = createMockWebGLContext({ unmaskedRenderer: rendererName, maxTextureSize: 4096 });
      expect(detectQualityTierFromWebGLContext(gl)).toBe('high');
    }
  });

  it('falls back safely when WEBGL_debug_renderer_info throws', () => {
    const gl = createMockWebGLContext({
      throwOnDebugInfo: true,
      renderer: 'WebKit WebGL',
      maxTextureSize: 4096
    });
    expect(detectQualityTierFromWebGLContext(gl)).toBe('high');

    const glSoft = createMockWebGLContext({
      throwOnDebugInfo: true,
      renderer: 'Google SwiftShader',
      maxTextureSize: 4096
    });
    expect(detectQualityTierFromWebGLContext(glSoft)).toBe('standard');
  });
});

describe('Quality tier precedence, URL parsing, route matching, and storage resilience', () => {
  it('enforces strict precedence: URL > localStorage > GPU auto-detection', () => {
    expect(resolveQualityTier({ urlTier: 'standard', savedTier: 'high', detectedTier: 'high' })).toBe('standard');
    expect(resolveQualityTier({ urlTier: 'high', savedTier: 'standard', detectedTier: 'standard' })).toBe('high');
    expect(resolveQualityTier({ urlTier: null, savedTier: 'high', detectedTier: 'standard' })).toBe('high');
    expect(resolveQualityTier({ urlTier: null, savedTier: 'standard', detectedTier: 'high' })).toBe('standard');
    expect(resolveQualityTier({ urlTier: null, savedTier: null, detectedTier: 'high' })).toBe('high');
    expect(resolveQualityTier({ urlTier: null, savedTier: null, detectedTier: 'standard' })).toBe('standard');
  });

  it('parses ?quality= from both location.search and hash query strings', () => {
    expect(parseQualityFromUrl('?quality=high', '#/')).toBe('high');
    expect(parseQualityFromUrl('?quality=standard', '#/diorama/d02_mirror_saltlake')).toBe('standard');
    expect(parseQualityFromUrl('', '#/diorama/d02_mirror_saltlake?quality=high')).toBe('high');
    expect(parseQualityFromUrl('?quality=standard', '#/diorama/d02_mirror_saltlake?quality=high')).toBe('high');
    expect(parseQualityFromUrl('?quality=ultra', '#/diorama/d02_mirror_saltlake')).toBeNull();
    expect(parseQualityTier('  HIGH ')).toBe('high');
    expect(parseQualityTier('invalid')).toBeNull();
  });

  it('parses diorama route IDs while ignoring optional query strings', () => {
    expect(parseDioramaRouteId('#/diorama/d02_mirror_saltlake')).toBe('d02_mirror_saltlake');
    expect(parseDioramaRouteId('#/diorama/d02_mirror_saltlake?quality=high')).toBe('d02_mirror_saltlake');
    expect(parseDioramaRouteId('#/diorama/d20_chrono-flashlight?foo=1&quality=standard')).toBe('d20_chrono-flashlight');
    expect(parseDioramaRouteId('#/')).toBeNull();
    expect(parseDioramaRouteId('#/?quality=high')).toBeNull();
  });

  it('reads and writes localStorage safely and survives storage errors', () => {
    const backing = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => {
        backing.set(k, v);
      }
    };

    expect(readSavedQualityTier(storage)).toBeNull();
    expect(saveQualityTier('high', storage)).toBe(true);
    expect(backing.get(QUALITY_STORAGE_KEY)).toBe('high');
    expect(readSavedQualityTier(storage)).toBe('high');

    const throwingStorage: StorageLike = {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      }
    };
    expect(readSavedQualityTier(throwingStorage)).toBeNull();
    expect(saveQualityTier('standard', throwingStorage)).toBe(false);
  });
});

describe('DioramaRuntime pose-preserving setQualityTier', () => {
  it('snapshots and restores playerPos, yaw, pitch, orbitTarget, orbit angles, orbitRadius, and cameraMode on reload', () => {
    const cameraModeChanges: CameraMode[] = [];
    const mockRuntime = Object.create(DioramaRuntime.prototype) as {
      qualityTier: QualityTier;
      activeModule: { meta: { id: string } } | null;
      playerPos: THREE.Vector3;
      yaw: number;
      pitch: number;
      orbitTarget: THREE.Vector3;
      orbitYaw: number;
      orbitPitch: number;
      orbitRadius: number;
      cameraMode: CameraMode;
      velocityY: number;
      camera: THREE.PerspectiveCamera | null;
      callbacks: { onCameraModeChange: (mode: CameraMode) => void };
      setCameraMode: (mode: CameraMode) => void;
      loadDiorama: (mod: unknown) => void;
      setQualityTier: (tier: QualityTier) => void;
    };

    mockRuntime.qualityTier = 'standard';
    mockRuntime.activeModule = { meta: { id: 'd02_mirror_saltlake' } };
    mockRuntime.playerPos = new THREE.Vector3(12.5, 4.2, -9.8);
    mockRuntime.yaw = 1.35;
    mockRuntime.pitch = -0.24;
    mockRuntime.orbitTarget = new THREE.Vector3(3.5, 2.8, -4.1);
    mockRuntime.orbitYaw = 2.15;
    mockRuntime.orbitPitch = 0.88;
    mockRuntime.orbitRadius = 41.5;
    mockRuntime.cameraMode = 'orbit';
    mockRuntime.velocityY = -2.5;
    mockRuntime.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 600);
    mockRuntime.callbacks = {
      onCameraModeChange: (mode) => cameraModeChanges.push(mode)
    };
    mockRuntime.setCameraMode = vi.fn((mode: CameraMode) => {
      mockRuntime.cameraMode = mode;
      cameraModeChanges.push(mode);
    });

    // Simulate loadDiorama resetting pose to spawn defaults
    mockRuntime.loadDiorama = vi.fn(() => {
      mockRuntime.playerPos.set(0, 1.65, 15);
      mockRuntime.yaw = 0;
      mockRuntime.pitch = -0.05;
      mockRuntime.orbitTarget.set(0, 2, 0);
      mockRuntime.orbitYaw = 0.72;
      mockRuntime.orbitPitch = 0.56;
      mockRuntime.orbitRadius = 30;
      mockRuntime.setCameraMode('first-person');
    });

    mockRuntime.setQualityTier('high');

    expect(mockRuntime.qualityTier).toBe('high');
    expect(mockRuntime.loadDiorama).toHaveBeenCalledTimes(1);
    expect(mockRuntime.playerPos.toArray()).toEqual([12.5, 4.2, -9.8]);
    expect(mockRuntime.yaw).toBeCloseTo(1.35);
    expect(mockRuntime.pitch).toBeCloseTo(-0.24);
    expect(mockRuntime.orbitTarget.toArray()).toEqual([3.5, 2.8, -4.1]);
    expect(mockRuntime.orbitYaw).toBeCloseTo(2.15);
    expect(mockRuntime.orbitPitch).toBeCloseTo(0.88);
    expect(mockRuntime.orbitRadius).toBeCloseTo(41.5);
    expect(mockRuntime.cameraMode).toBe('orbit');
    expect(mockRuntime.velocityY).toBe(0);
    expect(cameraModeChanges[cameraModeChanges.length - 1]).toBe('orbit');
  });

  it('preserves photo mode and first-person look angles when toggling back to standard', () => {
    const mockRuntime = Object.create(DioramaRuntime.prototype) as {
      qualityTier: QualityTier;
      activeModule: { meta: { id: string } } | null;
      playerPos: THREE.Vector3;
      yaw: number;
      pitch: number;
      orbitTarget: THREE.Vector3;
      orbitYaw: number;
      orbitPitch: number;
      orbitRadius: number;
      cameraMode: CameraMode;
      velocityY: number;
      camera: THREE.PerspectiveCamera | null;
      setCameraMode: (mode: CameraMode) => void;
      loadDiorama: (mod: unknown) => void;
      setQualityTier: (tier: QualityTier) => void;
    };

    mockRuntime.qualityTier = 'high';
    mockRuntime.activeModule = { meta: { id: 'd01_summer_harbor' } };
    mockRuntime.playerPos = new THREE.Vector3(-6.2, 3.1, 8.4);
    mockRuntime.yaw = -0.92;
    mockRuntime.pitch = 0.31;
    mockRuntime.orbitTarget = new THREE.Vector3(0, 2, 0);
    mockRuntime.orbitYaw = 0.72;
    mockRuntime.orbitPitch = 0.56;
    mockRuntime.orbitRadius = 26;
    mockRuntime.cameraMode = 'photo';
    mockRuntime.velocityY = 0;
    mockRuntime.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 600);
    mockRuntime.setCameraMode = vi.fn((mode: CameraMode) => {
      mockRuntime.cameraMode = mode;
    });
    mockRuntime.loadDiorama = vi.fn(() => {
      mockRuntime.playerPos.set(0, 1.65, 15);
      mockRuntime.yaw = 0;
      mockRuntime.pitch = 0;
      mockRuntime.setCameraMode('first-person');
    });

    mockRuntime.setQualityTier('standard');

    expect(mockRuntime.qualityTier).toBe('standard');
    expect(mockRuntime.playerPos.toArray()).toEqual([-6.2, 3.1, 8.4]);
    expect(mockRuntime.yaw).toBeCloseTo(-0.92);
    expect(mockRuntime.pitch).toBeCloseTo(0.31);
    expect(mockRuntime.cameraMode).toBe('photo');
  });
});
