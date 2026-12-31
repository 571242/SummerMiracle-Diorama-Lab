import { describe, expect, it } from 'vitest';
import {
  FIRST_PERSON_PITCH_MAX,
  FIRST_PERSON_PITCH_MIN,
  ORBIT_PITCH_MAX,
  ORBIT_PITCH_MIN,
  ORBIT_RADIUS_MAX,
  ORBIT_RADIUS_MIN,
  applyCameraLook,
  applyOrbitZoom,
  isSingleCharacterShortcutCode,
  shouldIgnoreShortcutEvent
} from '../src/engine/controls';
import { DioramaRuntime } from '../src/engine/runtime';

describe('shouldIgnoreShortcutEvent', () => {
  const closedDoc = {
    activeElement: { tagName: 'BODY' },
    querySelector: () => null
  };

  it('ignores events with ctrl, meta, or alt modifiers', () => {
    expect(shouldIgnoreShortcutEvent({ code: 'KeyV', ctrlKey: true, target: { tagName: 'CANVAS' } }, closedDoc)).toBe(true);
    expect(shouldIgnoreShortcutEvent({ code: 'KeyV', metaKey: true, target: { tagName: 'CANVAS' } }, closedDoc)).toBe(true);
    expect(shouldIgnoreShortcutEvent({ code: 'KeyV', altKey: true, target: { tagName: 'CANVAS' } }, closedDoc)).toBe(true);
  });

  it('ignores events when a modal <dialog open> exists', () => {
    const openDialogDoc = {
      activeElement: { tagName: 'PRE' },
      querySelector: (selector: string) => (selector === 'dialog[open]' ? { tagName: 'DIALOG' } : null)
    };
    expect(shouldIgnoreShortcutEvent({ code: 'KeyV', target: { tagName: 'CANVAS' } }, openDialogDoc)).toBe(true);
  });

  it('ignores events targeting input, textarea, select, button, anchor, or contenteditable elements', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A']) {
      expect(shouldIgnoreShortcutEvent({ code: 'KeyV', target: { tagName } }, closedDoc)).toBe(true);
    }
    expect(
      shouldIgnoreShortcutEvent({ code: 'KeyV', target: { tagName: 'DIV', isContentEditable: true } }, closedDoc)
    ).toBe(true);
    expect(
      shouldIgnoreShortcutEvent(
        {
          code: 'KeyV',
          target: { tagName: 'SPAN', closest: () => ({ tagName: 'BUTTON' }) }
        },
        closedDoc
      )
    ).toBe(true);
  });

  it('ignores events when document.activeElement is a select or button even if target is body', () => {
    const selectFocusedDoc = {
      activeElement: { tagName: 'SELECT' },
      querySelector: () => null
    };
    expect(shouldIgnoreShortcutEvent({ code: 'KeyV', target: { tagName: 'BODY' } }, selectFocusedDoc)).toBe(true);

    const buttonFocusedDoc = {
      activeElement: { tagName: 'BUTTON' },
      querySelector: () => null
    };
    expect(shouldIgnoreShortcutEvent({ code: 'Space', target: { tagName: 'BODY' } }, buttonFocusedDoc)).toBe(true);
  });

  it('allows normal events on canvas or body when no dialog is open', () => {
    expect(shouldIgnoreShortcutEvent({ code: 'KeyV', target: { tagName: 'CANVAS' } }, closedDoc)).toBe(false);
    expect(shouldIgnoreShortcutEvent({ code: 'KeyJ', target: { tagName: 'BODY' } }, closedDoc)).toBe(false);
  });
});

describe('isSingleCharacterShortcutCode', () => {
  it('classifies single-character keys as disableable and keeps Arrow/Escape/Shift keys enabled', () => {
    for (const code of ['KeyW', 'KeyE', 'KeyV', 'KeyP', 'KeyF', 'KeyG', 'KeyT', 'KeyI', 'KeyJ', 'KeyK', 'KeyL', 'Space', 'Equal', 'Minus']) {
      expect(isSingleCharacterShortcutCode(code)).toBe(true);
    }
    for (const code of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Escape']) {
      expect(isSingleCharacterShortcutCode(code)).toBe(false);
    }
  });
});

describe('adjustCameraLook and adjustOrbitZoom bounds', () => {
  it('clamps first-person and photo pitch within [-1.25, 1.25] while updating yaw freely', () => {
    const base = { yaw: 0, pitch: 0, orbitYaw: 0.7, orbitPitch: 0.55 };

    const up = applyCameraLook(base, 'first-person', 0.4, 5.0);
    expect(up.yaw).toBeCloseTo(0.4);
    expect(up.pitch).toBe(FIRST_PERSON_PITCH_MAX);
    expect(up.orbitYaw).toBe(base.orbitYaw);

    const down = applyCameraLook(base, 'photo', -0.5, -5.0);
    expect(down.yaw).toBeCloseTo(-0.5);
    expect(down.pitch).toBe(FIRST_PERSON_PITCH_MIN);
  });

  it('clamps orbit pitch within [0.18, 1.38] without mutating first-person look', () => {
    const base = { yaw: 0.2, pitch: -0.1, orbitYaw: 0.7, orbitPitch: 0.55 };

    const high = applyCameraLook(base, 'orbit', 0.3, 4.0);
    expect(high.orbitYaw).toBeCloseTo(1.0);
    expect(high.orbitPitch).toBe(ORBIT_PITCH_MAX);
    expect(high.yaw).toBe(base.yaw);
    expect(high.pitch).toBe(base.pitch);

    const low = applyCameraLook(base, 'orbit', -0.2, -4.0);
    expect(low.orbitYaw).toBeCloseTo(0.5);
    expect(low.orbitPitch).toBe(ORBIT_PITCH_MIN);
  });

  it('clamps orbit radius within [10, 70]', () => {
    expect(applyOrbitZoom(30, -50)).toBe(ORBIT_RADIUS_MIN);
    expect(applyOrbitZoom(30, 100)).toBe(ORBIT_RADIUS_MAX);
    expect(applyOrbitZoom(30, -5)).toBe(25);
  });

  it('delegates DioramaRuntime.prototype.adjustCameraLook and adjustOrbitZoom with identical bounds', () => {
    const mockRuntime = Object.create(DioramaRuntime.prototype) as {
      cameraMode: 'first-person' | 'orbit' | 'photo';
      yaw: number;
      pitch: number;
      orbitYaw: number;
      orbitPitch: number;
      orbitRadius: number;
      adjustCameraLook: (deltaYaw: number, deltaPitch: number) => void;
      adjustOrbitZoom: (deltaRadius: number) => void;
    };
    mockRuntime.cameraMode = 'first-person';
    mockRuntime.yaw = 0;
    mockRuntime.pitch = 0;
    mockRuntime.orbitYaw = 0.7;
    mockRuntime.orbitPitch = 0.55;
    mockRuntime.orbitRadius = 30;

    mockRuntime.adjustCameraLook(0.25, 3.0);
    expect(mockRuntime.yaw).toBeCloseTo(0.25);
    expect(mockRuntime.pitch).toBe(FIRST_PERSON_PITCH_MAX);

    mockRuntime.cameraMode = 'orbit';
    mockRuntime.adjustCameraLook(-0.2, -3.0);
    expect(mockRuntime.orbitYaw).toBeCloseTo(0.5);
    expect(mockRuntime.orbitPitch).toBe(ORBIT_PITCH_MIN);

    mockRuntime.adjustOrbitZoom(-100);
    expect(mockRuntime.orbitRadius).toBe(ORBIT_RADIUS_MIN);
    mockRuntime.adjustOrbitZoom(200);
    expect(mockRuntime.orbitRadius).toBe(ORBIT_RADIUS_MAX);
  });
});
