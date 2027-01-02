import type { QualityTier } from './types';

export const QUALITY_STORAGE_KEY = 'diorama-lab:quality-tier';
export const MIN_HIGH_TIER_TEXTURE_SIZE = 2048;

export const SOFTWARE_RENDERER_PATTERN =
  /swiftshader|llvmpipe|software|microsoft basic render driver|mesa offscreen/i;

export interface WebGLDebugRendererInfoLike {
  UNMASKED_RENDERER_WEBGL: number;
}

export interface WebGLContextLike {
  RENDERER: number;
  MAX_TEXTURE_SIZE: number;
  getParameter(pname: number): unknown;
  getExtension(name: string): unknown;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ResolveQualityTierOptions {
  urlTier?: QualityTier | null;
  savedTier?: QualityTier | null;
  detectedTier: QualityTier;
}

export function parseQualityTier(value: unknown): QualityTier | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'high' || normalized === 'standard') {
    return normalized;
  }
  return null;
}

export function detectQualityTierFromWebGLContext(
  gl: WebGLContextLike | null | undefined
): QualityTier {
  if (!gl) return 'standard';

  try {
    const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (typeof maxTextureSize !== 'number' || !Number.isFinite(maxTextureSize) || maxTextureSize < MIN_HIGH_TIER_TEXTURE_SIZE) {
      return 'standard';
    }
  } catch {
    return 'standard';
  }

  const rendererStrings: string[] = [];

  try {
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info') as WebGLDebugRendererInfoLike | null;
    if (debugInfo && typeof debugInfo.UNMASKED_RENDERER_WEBGL === 'number') {
      const unmasked = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
      if (typeof unmasked === 'string' && unmasked.trim().length > 0) {
        rendererStrings.push(unmasked);
      }
    }
  } catch {
    // Ignore restricted debug renderer extension queries
  }

  try {
    const renderer = gl.getParameter(gl.RENDERER);
    if (typeof renderer === 'string' && renderer.trim().length > 0) {
      rendererStrings.push(renderer);
    }
  } catch {
    // Ignore restricted renderer parameter queries
  }

  if (rendererStrings.some((name) => SOFTWARE_RENDERER_PATTERN.test(name))) {
    return 'standard';
  }

  return 'high';
}

export function detectHardwareQualityTier(gl?: WebGLContextLike | null): QualityTier {
  if (gl !== undefined) {
    return detectQualityTierFromWebGLContext(gl);
  }
  if (typeof document === 'undefined') {
    return 'standard';
  }
  try {
    const canvas = document.createElement('canvas');
    const ctx =
      (canvas.getContext('webgl2') as WebGLContextLike | null) ??
      (canvas.getContext('webgl') as WebGLContextLike | null);
    if (!ctx) return 'standard';
    const tier = detectQualityTierFromWebGLContext(ctx);
    try {
      const loseExt = ctx.getExtension('WEBGL_lose_context') as { loseContext?: () => void } | null;
      loseExt?.loseContext?.();
    } catch {
      // Ignore context release errors
    }
    return tier;
  } catch {
    return 'standard';
  }
}

export function parseQualityFromUrl(search: string, hash: string): QualityTier | null {
  const queryStart = hash.indexOf('?');
  if (queryStart >= 0) {
    const hashParams = new URLSearchParams(hash.slice(queryStart + 1));
    const fromHash = parseQualityTier(hashParams.get('quality'));
    if (fromHash) return fromHash;
  }

  if (search) {
    const searchParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    const fromSearch = parseQualityTier(searchParams.get('quality'));
    if (fromSearch) return fromSearch;
  }

  return null;
}

export function parseDioramaRouteId(hash: string): string | null {
  const match = hash.match(/^#\/diorama\/([a-zA-Z0-9_-]+)(?:\?.*)?$/);
  return match ? match[1] : null;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Restricted storage context
  }
  return null;
}

export function readSavedQualityTier(storage?: StorageLike | null): QualityTier | null {
  try {
    const target = storage === undefined ? getDefaultStorage() : storage;
    if (!target) return null;
    return parseQualityTier(target.getItem(QUALITY_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveQualityTier(tier: QualityTier, storage?: StorageLike | null): boolean {
  try {
    const target = storage === undefined ? getDefaultStorage() : storage;
    if (!target) return false;
    target.setItem(QUALITY_STORAGE_KEY, tier);
    return true;
  } catch {
    return false;
  }
}

export function resolveQualityTier(options: ResolveQualityTierOptions): QualityTier {
  return options.urlTier ?? options.savedTier ?? options.detectedTier;
}
