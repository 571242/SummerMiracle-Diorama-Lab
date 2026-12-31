import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { CollisionWorld } from '../src/engine/collision';
import { ContinuousInputState, RaycastHelper } from '../src/engine/input-hooks';
import { DioramaRuntime } from '../src/engine/runtime';
import type { DioramaContext, DioramaModule, PointerDragInfo } from '../src/engine/types';

function createBoxMesh(name: string, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial()
  );
  mesh.name = name;
  mesh.position.set(x, y, z);
  return mesh;
}

function createMockRuntimeInstance() {
  const runtime = Object.create(DioramaRuntime.prototype) as unknown as {
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: {
      localClippingEnabled: boolean;
      clippingPlanes: THREE.Plane[];
      toneMappingExposure: number;
      domElement: Record<string, unknown>;
    };
    audio: { stopAmbience: ReturnType<typeof vi.fn> };
    hud: {
      setHint: ReturnType<typeof vi.fn>;
      showToast: ReturnType<typeof vi.fn>;
      setObjectives: ReturnType<typeof vi.fn>;
      setCustomActions: ReturnType<typeof vi.fn>;
      setStatusBadge: ReturnType<typeof vi.fn>;
      setCompanionSpeech: ReturnType<typeof vi.fn>;
    };
    callbacks: {
      onInteractableFocus: ReturnType<typeof vi.fn>;
      onCameraModeChange: ReturnType<typeof vi.fn>;
      onDiagnostics: ReturnType<typeof vi.fn>;
      onPhotoFlash: ReturnType<typeof vi.fn>;
    };
    activeModule: DioramaModule | null;
    activeInstance: { dispose: ReturnType<typeof vi.fn> } | null;
    activeBlueprint: unknown;
    interactables: Map<string, unknown>;
    companions: Array<{ dispose: () => void }>;
    photoHandlers: Set<unknown>;
    terrainHeightSampler: (x: number, z: number) => number;
    collision: CollisionWorld;
    cameraMode: 'first-person' | 'orbit' | 'photo';
    yaw: number;
    pitch: number;
    orbitYaw: number;
    orbitPitch: number;
    orbitRadius: number;
    orbitTarget: THREE.Vector3;
    playerPos: THREE.Vector3;
    playerForward: THREE.Vector3;
    velocityY: number;
    isGrounded: boolean;
    movementMode: string;
    glideConfig: Record<string, unknown>;
    vehicleAttachment: unknown;
    idleSeconds: number;
    boundsRadius: number;
    keys: Set<string>;
    shortcutsEnabled: boolean;
    isDragging: boolean;
    raycastHelper: RaycastHelper;
    continuousInput: ContinuousInputState;
    focusedInteractable: unknown;
    raycast: DioramaRuntime['raycast'];
    raycastFromCamera: DioramaRuntime['raycastFromCamera'];
    isKeyHeld: DioramaRuntime['isKeyHeld'];
    onPointerDrag: DioramaRuntime['onPointerDrag'];
    setGlobalClippingPlanes: DioramaRuntime['setGlobalClippingPlanes'];
    setShortcutsEnabled: DioramaRuntime['setShortcutsEnabled'];
    clearHeldKeys: DioramaRuntime['clearHeldKeys'];
    loadDiorama: DioramaRuntime['loadDiorama'];
    unloadCurrent: DioramaRuntime['unloadCurrent'];
  };

  runtime.scene = new THREE.Scene();
  runtime.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
  runtime.renderer = {
    localClippingEnabled: true,
    clippingPlanes: [],
    toneMappingExposure: 1.06,
    domElement: {}
  };
  runtime.audio = { stopAmbience: vi.fn() };
  runtime.hud = {
    setHint: vi.fn(),
    showToast: vi.fn(),
    setObjectives: vi.fn(),
    setCustomActions: vi.fn(),
    setStatusBadge: vi.fn(),
    setCompanionSpeech: vi.fn()
  };
  runtime.callbacks = {
    onInteractableFocus: vi.fn(),
    onCameraModeChange: vi.fn(),
    onDiagnostics: vi.fn(),
    onPhotoFlash: vi.fn()
  };
  runtime.activeModule = null;
  runtime.activeInstance = null;
  runtime.activeBlueprint = null;
  runtime.interactables = new Map();
  runtime.companions = [];
  runtime.photoHandlers = new Set();
  runtime.terrainHeightSampler = () => 0;
  runtime.collision = new CollisionWorld();
  runtime.cameraMode = 'first-person';
  runtime.yaw = 0;
  runtime.pitch = 0;
  runtime.orbitYaw = 0.7;
  runtime.orbitPitch = 0.55;
  runtime.orbitRadius = 30;
  runtime.orbitTarget = new THREE.Vector3();
  runtime.playerPos = new THREE.Vector3(0, 1.65, 10);
  runtime.playerForward = new THREE.Vector3(0, 0, -1);
  runtime.velocityY = 0;
  runtime.isGrounded = true;
  runtime.movementMode = 'grounded';
  runtime.glideConfig = { enabled: true, maxFallSpeed: 2.1, horizontalSpeed: 8.2, updraftBoost: 1.0 };
  runtime.vehicleAttachment = null;
  runtime.idleSeconds = 0;
  runtime.boundsRadius = 26;
  runtime.keys = new Set();
  runtime.shortcutsEnabled = true;
  runtime.isDragging = false;
  runtime.raycastHelper = new RaycastHelper();
  runtime.continuousInput = new ContinuousInputState();
  runtime.focusedInteractable = null;

  return runtime;
}

describe('RaycastHelper & DioramaRuntime raycast hooks', () => {
  it('orders hits nearest-first, respects maxDist, and reuses a single THREE.Raycaster', () => {
    const helper = new RaycastHelper();
    const initialRaycaster = helper.getRaycaster();

    const farBox = createBoxMesh('far', 0, 0, -12);
    const nearBox = createBoxMesh('near', 0, 0, -4);
    const midBox = createBoxMesh('mid', 0, 0, -8);

    const hits = helper.raycast(
      new THREE.Vector3(0.15, 0.05, 0),
      new THREE.Vector3(0, 0, -3), // unnormalized direction should be normalized internally
      [farBox, nearBox, midBox]
    );

    expect(hits.map((h) => h.object.name)).toEqual(['near', 'mid', 'far']);
    expect(hits[0].distance).toBeLessThan(hits[1].distance);
    expect(hits[1].distance).toBeLessThan(hits[2].distance);

    const limitedHits = helper.raycast(
      new THREE.Vector3(0.15, 0.05, 0),
      new THREE.Vector3(0, 0, -1),
      [farBox, nearBox, midBox],
      9
    );
    expect(limitedHits.map((h) => h.object.name)).toEqual(['near', 'mid']);

    // Zero direction or non-positive maxDist returns empty safely
    expect(
      helper.raycast(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0), [nearBox])
    ).toEqual([]);
    expect(
      helper.raycast(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1), [nearBox], 0)
    ).toEqual([]);
    expect(
      helper.raycast(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1), [nearBox], -5)
    ).toEqual([]);

    // Same Raycaster instance reused throughout
    expect(helper.getRaycaster()).toBe(initialRaycaster);
  });

  it('casts rays from camera world position and forward direction via raycastFromCamera', () => {
    const runtime = createMockRuntimeInstance();
    runtime.camera.position.set(2.15, 1.7, 5);
    runtime.camera.lookAt(2.15, 1.7, -10);

    const targetGroup = new THREE.Group();
    const target = createBoxMesh('camera_target', 2, 1.65, -3);
    const offAxis = createBoxMesh('off_axis', 8, 1.65, -3);
    targetGroup.add(target, offAxis);
    runtime.scene.add(targetGroup);

    const hits = runtime.raycastFromCamera(targetGroup, 20);
    expect(hits.length).toBe(1);
    expect(hits[0].object.name).toBe('camera_target');
    expect(hits[0].distance).toBeCloseTo(7.5, 2);

    // Default target falls back to scene.children
    const defaultHits = runtime.raycastFromCamera(undefined, 20);
    expect(defaultHits.length).toBe(1);
    expect(defaultHits[0].object.name).toBe('camera_target');
  });
});

describe('ContinuousInputState hold accumulation, drag deltas, and modal/shortcut guards', () => {
  it('accumulates interactHoldSeconds while KeyE is held and resets on release, blur, or modal open', () => {
    const input = new ContinuousInputState();
    const keys = new Set<string>(['KeyE']);

    const f1 = input.stepFrame(0.05, keys, true, false);
    expect(f1.isInteractHeld).toBe(true);
    expect(f1.interactHoldSeconds).toBeCloseTo(0.05, 5);

    const f2 = input.stepFrame(0.1, keys, true, false);
    expect(f2.isInteractHeld).toBe(true);
    expect(f2.interactHoldSeconds).toBeCloseTo(0.15, 5);

    // Modal open immediately resets hold state even if KeyE was still in keys set
    const fModal = input.stepFrame(0.05, keys, true, true);
    expect(fModal.isInteractHeld).toBe(false);
    expect(fModal.interactHoldSeconds).toBe(0);

    // Re-accumulates from 0 once modal closes
    const f3 = input.stepFrame(0.04, keys, true, false);
    expect(f3.isInteractHeld).toBe(true);
    expect(f3.interactHoldSeconds).toBeCloseTo(0.04, 5);

    // Releasing KeyE resets hold timer to 0
    keys.delete('KeyE');
    const fReleased = input.stepFrame(0.05, keys, true, false);
    expect(fReleased.isInteractHeld).toBe(false);
    expect(fReleased.interactHoldSeconds).toBe(0);

    // Re-holding then resetting on window blur
    keys.add('KeyE');
    input.stepFrame(0.2, keys, true, false);
    input.resetTransient();
    keys.clear();
    const fBlurred = input.stepFrame(0.05, keys, true, false);
    expect(fBlurred.isInteractHeld).toBe(false);
    expect(fBlurred.interactHoldSeconds).toBe(0);
  });

  it('respects shortcutsEnabled and modalOpen in isKeyHeld', () => {
    const input = new ContinuousInputState();
    const keys = new Set<string>(['KeyE', 'KeyW', 'ArrowUp', 'ShiftLeft']);

    expect(input.isKeyHeld('KeyE', keys, true, false)).toBe(true);
    expect(input.isKeyHeld('ArrowUp', keys, true, false)).toBe(true);

    // When shortcutsEnabled is false, single-character keys are suppressed while Arrow/Shift remain readable
    expect(input.isKeyHeld('KeyE', keys, false, false)).toBe(false);
    expect(input.isKeyHeld('KeyW', keys, false, false)).toBe(false);
    expect(input.isKeyHeld('ArrowUp', keys, false, false)).toBe(true);
    expect(input.isKeyHeld('ShiftLeft', keys, false, false)).toBe(true);

    // When a modal dialog is open, all keys are suppressed
    expect(input.isKeyHeld('KeyE', keys, true, true)).toBe(false);
    expect(input.isKeyHeld('ArrowUp', keys, true, true)).toBe(false);
    expect(input.isKeyHeld('ShiftLeft', keys, true, true)).toBe(false);
  });

  it('aggregates per-frame pointerDragDelta, dispatches onPointerDrag listeners, and suppresses when blocked', () => {
    const input = new ContinuousInputState();
    const received: PointerDragInfo[] = [];
    const unsubscribe = input.onPointerDrag((info) => received.push(info));

    input.recordPointerDrag({ dx: 6, dy: -4, clientX: 106, clientY: 96, locked: false }, true, false);
    input.recordPointerDrag({ dx: 4, dy: 9, clientX: 110, clientY: 105, locked: false }, true, false);

    expect(received).toHaveLength(2);
    const frame1 = input.stepFrame(1 / 60, new Set(), true, false);
    expect(frame1.pointerDragDelta).toEqual([10, 5]);

    // Next frame with no drag events resets delta to [0, 0]
    const frame2 = input.stepFrame(1 / 60, new Set(), true, false);
    expect(frame2.pointerDragDelta).toEqual([0, 0]);

    // Suppressed when shortcutsEnabled is false or modal is open
    input.recordPointerDrag({ dx: 12, dy: 8, clientX: 122, clientY: 113, locked: false }, false, false);
    input.recordPointerDrag({ dx: 15, dy: -3, clientX: 137, clientY: 110, locked: false }, true, true);
    expect(received).toHaveLength(2);
    expect(input.stepFrame(1 / 60, new Set(), true, false).pointerDragDelta).toEqual([0, 0]);

    // Unsubscribe stops further notifications
    unsubscribe();
    input.recordPointerDrag({ dx: 5, dy: 5, clientX: 142, clientY: 115, locked: false }, true, false);
    expect(received).toHaveLength(2);
    expect(input.getDragHandlerCount()).toBe(0);
  });
});

describe('DioramaRuntime clipping planes, modal guard, and unloadCurrent() cleanup', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sets global clipping planes and resets clipping planes, drag listeners, and hold state on unloadCurrent()', () => {
    const runtime = createMockRuntimeInstance();
    const planeA = new THREE.Plane(new THREE.Vector3(0, -1, 0), 3.0);
    const planeB = new THREE.Plane(new THREE.Vector3(1, 0, 0), 2.0);
    const dragSpy = vi.fn();

    runtime.setGlobalClippingPlanes([planeA, planeB]);
    expect(runtime.renderer.clippingPlanes).toEqual([planeA, planeB]);

    runtime.onPointerDrag(dragSpy);
    runtime.keys.add('KeyE');
    runtime.continuousInput.stepFrame(0.25, runtime.keys, true, false);
    runtime.continuousInput.recordPointerDrag(
      { dx: 8, dy: 4, clientX: 10, clientY: 20, locked: false },
      true,
      false
    );
    expect(dragSpy).toHaveBeenCalledTimes(1);
    expect(runtime.continuousInput.getDragHandlerCount()).toBe(1);

    runtime.unloadCurrent();

    expect(runtime.renderer.clippingPlanes).toEqual([]);
    expect(runtime.continuousInput.getDragHandlerCount()).toBe(0);
    expect(runtime.keys.size).toBe(0);
    expect(runtime.isDragging).toBe(false);

    const postUnload = runtime.continuousInput.stepFrame(0.05, runtime.keys, true, false);
    expect(postUnload.isInteractHeld).toBe(false);
    expect(postUnload.interactHoldSeconds).toBe(0);
    expect(postUnload.pointerDragDelta).toEqual([0, 0]);
  });

  it('wires all 5 composable hooks onto DioramaContext in loadDiorama() and suppresses isKeyHeld when <dialog open> exists', () => {
    vi.stubGlobal('document', {
      pointerLockElement: null,
      querySelector: () => null
    });

    const runtime = createMockRuntimeInstance();
    let capturedCtx: DioramaContext | null = null;
    const disposeSpy = vi.fn();

    const mod: DioramaModule = {
      meta: {
        id: 'd99_hook_probe',
        title: 'Hook Probe',
        subtitle: 'Verifies composable hooks wiring',
        theme: 'test',
        mechanics: ['raycast', 'clipping'],
        tags: ['test'],
        status: 'experimental'
      },
      create: (ctx) => {
        capturedCtx = ctx;
        return {
          update: () => {},
          dispose: disposeSpy,
          runHeadlessSelfTest: () => ({ passed: true, steps: ['ok'] })
        };
      }
    };

    runtime.loadDiorama(mod);

    expect(capturedCtx).not.toBeNull();
    expect(typeof capturedCtx!.raycast).toBe('function');
    expect(typeof capturedCtx!.raycastFromCamera).toBe('function');
    expect(typeof capturedCtx!.isKeyHeld).toBe('function');
    expect(typeof capturedCtx!.onPointerDrag).toBe('function');
    expect(typeof capturedCtx!.setGlobalClippingPlanes).toBe('function');

    // Verify clipping plane hook delegates to renderer
    const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 4);
    capturedCtx!.setGlobalClippingPlanes!([clipPlane]);
    expect(runtime.renderer.clippingPlanes).toEqual([clipPlane]);

    // Verify isKeyHeld responds to held keys and modal dialog guard
    runtime.keys.add('KeyE');
    expect(capturedCtx!.isKeyHeld!('KeyE')).toBe(true);

    vi.stubGlobal('document', {
      pointerLockElement: null,
      querySelector: (selector: string) => (selector === 'dialog[open]' ? { tagName: 'DIALOG' } : null)
    });
    expect(capturedCtx!.isKeyHeld!('KeyE')).toBe(false);
    expect(runtime.keys.size).toBe(0);

    // Unloading resets clipping planes and disposes active instance
    runtime.unloadCurrent();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(runtime.renderer.clippingPlanes).toEqual([]);
  });
});
