import type { CameraMode } from './types';

export const FIRST_PERSON_PITCH_MIN = -1.25;
export const FIRST_PERSON_PITCH_MAX = 1.25;
export const ORBIT_PITCH_MIN = 0.18;
export const ORBIT_PITCH_MAX = 1.38;
export const ORBIT_RADIUS_MIN = 10;
export const ORBIT_RADIUS_MAX = 120;

export interface CameraLookState {
  yaw: number;
  pitch: number;
  orbitYaw: number;
  orbitPitch: number;
}

export interface ShortcutEventLike {
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: EventTarget | { tagName?: string; isContentEditable?: boolean; getAttribute?: (name: string) => string | null; closest?: (selector: string) => unknown } | null;
}

export interface DocumentLike {
  activeElement?: unknown;
  querySelector?: (selector: string) => unknown;
}

const INTERACTIVE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A']);
const INTERACTIVE_SELECTOR = 'input, textarea, select, button, a, [contenteditable]:not([contenteditable="false"])';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isInteractiveOrEditableElement(node: unknown): boolean {
  if (!node || typeof node !== 'object') return false;
  const el = node as {
    tagName?: unknown;
    isContentEditable?: unknown;
    getAttribute?: (name: string) => string | null;
    closest?: (selector: string) => unknown;
  };

  if (typeof el.tagName === 'string' && INTERACTIVE_TAGS.has(el.tagName.toUpperCase())) {
    return true;
  }
  if (el.isContentEditable === true) {
    return true;
  }
  if (typeof el.getAttribute === 'function') {
    const contentEditable = el.getAttribute('contenteditable');
    if (contentEditable === '' || contentEditable === 'true' || contentEditable === 'plaintext-only') {
      return true;
    }
  }
  if (typeof el.closest === 'function') {
    try {
      if (el.closest(INTERACTIVE_SELECTOR)) {
        return true;
      }
    } catch {
      // Ignore selector errors on non-standard nodes
    }
  }
  return false;
}

export function hasOpenModalDialog(doc?: DocumentLike | null): boolean {
  const resolvedDoc = doc ?? (typeof document !== 'undefined' ? document : null);
  if (!resolvedDoc || typeof resolvedDoc.querySelector !== 'function') return false;
  return resolvedDoc.querySelector('dialog[open]') !== null;
}

export function shouldIgnoreShortcutEvent(e: ShortcutEventLike, doc?: DocumentLike | null): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return true;
  if (hasOpenModalDialog(doc)) return true;
  if (isInteractiveOrEditableElement(e.target)) return true;

  const resolvedDoc = doc ?? (typeof document !== 'undefined' ? document : null);
  if (resolvedDoc?.activeElement && resolvedDoc.activeElement !== e.target) {
    if (isInteractiveOrEditableElement(resolvedDoc.activeElement)) {
      return true;
    }
  }

  return false;
}

const NON_CHARACTER_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight',
  'Escape'
]);

export function isSingleCharacterShortcutCode(code: string): boolean {
  if (!code || NON_CHARACTER_KEYS.has(code)) return false;
  return (
    code.startsWith('Key') ||
    code.startsWith('Digit') ||
    code === 'Space' ||
    code === 'Equal' ||
    code === 'Minus' ||
    code === 'NumpadAdd' ||
    code === 'NumpadSubtract'
  );
}

export function applyCameraLook(
  state: CameraLookState,
  mode: CameraMode,
  deltaYaw: number,
  deltaPitch: number
): CameraLookState {
  if (mode === 'orbit') {
    return {
      ...state,
      orbitYaw: state.orbitYaw + deltaYaw,
      orbitPitch: clamp(state.orbitPitch + deltaPitch, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX)
    };
  }
  return {
    ...state,
    yaw: state.yaw + deltaYaw,
    pitch: clamp(state.pitch + deltaPitch, FIRST_PERSON_PITCH_MIN, FIRST_PERSON_PITCH_MAX)
  };
}

export function applyOrbitZoom(
  orbitRadius: number,
  deltaRadius: number,
  maxRadius: number = ORBIT_RADIUS_MAX
): number {
  return clamp(orbitRadius + deltaRadius, ORBIT_RADIUS_MIN, Math.max(ORBIT_RADIUS_MIN, maxRadius));
}
