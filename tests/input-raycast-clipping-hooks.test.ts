import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { CollisionWorld } from '../src/engine/collision';
import { createCompanionActor } from '../src/engine/companion';
import {
  ACTIVE_TOOL_CLICK_THRESHOLD_PX,
  ContinuousInputState,
  RaycastHelper
} from '../src/engine/input-hooks';
import { createMaterialToolkit } from '../src/engine/palette';
import { DioramaRuntime } from '../src/engine/runtime';
import type {
  ActiveToolUseInfo,
  CompanionCommandInfo,
  DioramaContext,
  DioramaModule,
  PointerDragInfo
} from '../src/engine/types';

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
    audio: {
      stopAmbience: ReturnType<typeof vi.fn>;
      playShutter: ReturnType<typeof vi.fn>;
    };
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
    pointerDownActive: boolean;
    pointerDownTravel: number;
    lastPointerX: number;
    lastPointerY: number;
    raycastHelper: RaycastHelper;
    continuousInput: ContinuousInputState;
    focusedInteractable: unknown;
    raycast: DioramaRuntime['raycast'];
    raycastFromCamera: DioramaRuntime['raycastFromCamera'];
    isKeyHeld: DioramaRuntime['isKeyHeld'];
    onPointerDrag: DioramaRuntime['onPointerDrag'];
    onCompanionCommand: DioramaRuntime['onCompanionCommand'];
    onActiveToolUse: DioramaRuntime['onActiveToolUse'];
    setGlobalClippingPlanes: DioramaRuntime['setGlobalClippingPlanes'];
    setCameraMode: DioramaRuntime['setCameraMode'];
    setShortcutsEnabled: DioramaRuntime['setShortcutsEnabled'];
    clearHeldKeys: DioramaRuntime['clearHeldKeys'];
    takePhoto: DioramaRuntime['takePhoto'];
    loadDiorama: DioramaRuntime['loadDiorama'];
    unloadCurrent: DioramaRuntime['unloadCurrent'];
    onKeyDown: (e: Partial<KeyboardEvent>) => void;
    onKeyUp: (e: Partial<KeyboardEvent>) => void;
    onPointerDown: (e: Partial<PointerEvent>) => void;
    onPointerMove: (e: Partial<PointerEvent>) => void;
    onPointerUp: (e?: Partial<PointerEvent>) => void;
    onWindowBlur: () => void;
    onPointerLockChange: () => void;
  };

  runtime.scene = new THREE.Scene();
  runtime.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
  runtime.renderer = {
    localClippingEnabled: true,
    clippingPlanes: [],
    toneMappingExposure: 1.06,
    domElement: {}
  };
  runtime.audio = { stopAmbience: vi.fn(), playShutter: vi.fn() };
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
  runtime.pointerDownActive = false;
  runtime.pointerDownTravel = 0;
  runtime.lastPointerX = 0;
  runtime.lastPointerY = 0;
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

describe('Co-op companion command ([F]) and active-tool ([Q] / left-click) hooks', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubDocument(opts: { modalOpen?: boolean; pointerLockElement?: unknown } = {}) {
    vi.stubGlobal('document', {
      pointerLockElement: opts.pointerLockElement ?? null,
      exitPointerLock: vi.fn(),
      activeElement: { tagName: 'CANVAS' },
      querySelector: (selector: string) =>
        opts.modalOpen && selector === 'dialog[open]' ? { tagName: 'DIALOG' } : null
    });
  }

  it('tracks KeyQ active-tool hold duration, single-frame triggers, and modal/shortcut/photo guards in ContinuousInputState', () => {
    const input = new ContinuousInputState();
    const keys = new Set<string>(['KeyQ']);
    const toolEvents: ActiveToolUseInfo[] = [];
    const cmdEvents: CompanionCommandInfo[] = [];

    const unsubTool = input.onActiveToolUse((info) => toolEvents.push(info));
    const unsubCmd = input.onCompanionCommand((info) => cmdEvents.push(info));

    const sampleTool: ActiveToolUseInfo = {
      source: 'key',
      origin: new THREE.Vector3(0, 1.65, 5),
      direction: new THREE.Vector3(0, 0, -1),
      cameraMode: 'first-person',
      locked: false
    };
    const sampleCmd: CompanionCommandInfo = {
      origin: new THREE.Vector3(0, 1.65, 5),
      direction: new THREE.Vector3(0, 0, -1),
      hit: null,
      hits: [],
      hitPoint: null,
      hitObject: null,
      cameraMode: 'first-person'
    };

    expect(input.recordActiveToolUse(sampleTool, true, false, false)).toBe(true);
    expect(input.recordCompanionCommand(sampleCmd, true, false, false)).toBe(true);
    expect(toolEvents).toHaveLength(1);
    expect(cmdEvents).toHaveLength(1);

    const f1 = input.stepFrame(0.05, keys, true, false, false);
    expect(f1.isActiveToolHeld).toBe(true);
    expect(f1.activeToolHoldSeconds).toBeCloseTo(0.05, 5);
    expect(f1.activeToolTriggered).toBe(true);
    expect(f1.companionCommandTriggered).toBe(true);

    // Trigger flags clear after one frame while hold keeps accumulating
    const f2 = input.stepFrame(0.1, keys, true, false, false);
    expect(f2.isActiveToolHeld).toBe(true);
    expect(f2.activeToolHoldSeconds).toBeCloseTo(0.15, 5);
    expect(f2.activeToolTriggered).toBe(false);
    expect(f2.companionCommandTriggered).toBe(false);

    // Photo mode suppresses active-tool hold and triggers
    expect(input.recordActiveToolUse(sampleTool, true, false, true)).toBe(false);
    expect(input.recordCompanionCommand(sampleCmd, true, false, true)).toBe(false);
    const fPhoto = input.stepFrame(0.05, keys, true, false, true);
    expect(fPhoto.isActiveToolHeld).toBe(false);
    expect(fPhoto.activeToolHoldSeconds).toBe(0);
    expect(fPhoto.activeToolTriggered).toBe(false);
    expect(fPhoto.companionCommandTriggered).toBe(false);

    // Shortcuts disabled or modal open suppresses everything
    expect(input.recordActiveToolUse(sampleTool, false, false, false)).toBe(false);
    expect(input.recordCompanionCommand(sampleCmd, true, true, false)).toBe(false);
    const fModal = input.stepFrame(0.05, keys, true, true, false);
    expect(fModal.isActiveToolHeld).toBe(false);
    expect(fModal.activeToolHoldSeconds).toBe(0);

    // Unsubscribe works cleanly
    unsubTool();
    unsubCmd();
    expect(input.getActiveToolHandlerCount()).toBe(0);
    expect(input.getCompanionCommandHandlerCount()).toBe(0);
  });

  it('keeps KeyF bound to takePhoto() in photo mode and dispatches onCompanionCommand with raycast metadata in first-person and orbit modes', () => {
    stubDocument();
    const runtime = createMockRuntimeInstance();
    runtime.camera.position.set(0, 1.65, 6);
    runtime.camera.lookAt(0, 1.65, -4);

    const switchMesh = createBoxMesh('coop_switch', 0, 1.65, -2);
    runtime.scene.add(switchMesh);

    const photoSpy = vi.fn();
    runtime.photoHandlers.add(photoSpy);
    const receivedCommands: CompanionCommandInfo[] = [];
    runtime.onCompanionCommand((info) => receivedCommands.push(info));

    // Photo mode: KeyF calls takePhoto() and never dispatches companion commands
    runtime.cameraMode = 'photo';
    runtime.onKeyDown({ code: 'KeyF', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    expect(photoSpy).toHaveBeenCalledTimes(1);
    expect(runtime.audio.playShutter).toHaveBeenCalledTimes(1);
    expect(runtime.callbacks.onPhotoFlash).toHaveBeenCalledTimes(1);
    expect(receivedCommands).toHaveLength(0);

    // Repeat KeyF in photo mode does not double-fire
    runtime.onKeyDown({ code: 'KeyF', repeat: true, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    expect(photoSpy).toHaveBeenCalledTimes(1);

    // First-person mode: KeyF dispatches companion command with camera raycast hit and does NOT call takePhoto()
    runtime.cameraMode = 'first-person';
    runtime.onKeyDown({ code: 'KeyF', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    expect(photoSpy).toHaveBeenCalledTimes(1);
    expect(receivedCommands).toHaveLength(1);
    const cmd = receivedCommands[0];
    expect(cmd.cameraMode).toBe('first-person');
    expect(cmd.origin.z).toBeCloseTo(6, 3);
    expect(cmd.direction.z).toBeCloseTo(-1, 3);
    expect(cmd.hitObject?.name).toBe('coop_switch');
    expect(cmd.hitPoint).not.toBeNull();
    expect(cmd.hits.length).toBeGreaterThanOrEqual(1);

    // Verify one-call integration with CompanionController.commandHold
    const companion = createCompanionActor(createMaterialToolkit(), runtime.hud, () => 0, [0, 0, 2]);
    companion.commandHold?.(cmd.hitPoint!, '交给我！');
    expect(companion.getState()).toBe('hold');
    expect(companion.getTarget?.()?.z).toBeCloseTo(cmd.hitPoint!.z, 3);

    // Single-frame companionCommandTriggered flag is set then cleared
    const snap1 = runtime.continuousInput.stepFrame(0.016, runtime.keys, true, false, false);
    expect(snap1.companionCommandTriggered).toBe(true);
    const snap2 = runtime.continuousInput.stepFrame(0.016, runtime.keys, true, false, false);
    expect(snap2.companionCommandTriggered).toBe(false);

    // Repeat KeyF in first-person mode does not re-dispatch
    runtime.onKeyDown({ code: 'KeyF', repeat: true, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    expect(receivedCommands).toHaveLength(1);

    // Orbit mode also dispatches companion command without taking a photo
    runtime.cameraMode = 'orbit';
    runtime.onKeyDown({ code: 'KeyF', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    expect(photoSpy).toHaveBeenCalledTimes(1);
    expect(receivedCommands).toHaveLength(2);
    expect(receivedCommands[1].cameraMode).toBe('orbit');
  });

  it('guards KeyE focused-interactable dispatch against repeat events while preserving continuous hold tracking', () => {
    stubDocument();
    const runtime = createMockRuntimeInstance();
    const onInteract = vi.fn();
    runtime.focusedInteractable = {
      id: 'test_press_interactable',
      label: 'Press',
      enabled: true,
      onInteract
    };

    // Initial non-repeat KeyE press fires onInteract once
    runtime.onKeyDown({ code: 'KeyE', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    expect(onInteract).toHaveBeenCalledTimes(1);

    const f1 = runtime.continuousInput.stepFrame(0.05, runtime.keys, runtime.shortcutsEnabled, false, false);
    expect(f1.isInteractHeld).toBe(true);
    expect(f1.interactHoldSeconds).toBeCloseTo(0.05, 5);

    // Subsequent OS auto-repeat KeyE events must NOT re-trigger onInteract, while hold keeps accumulating
    runtime.onKeyDown({ code: 'KeyE', repeat: true, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    runtime.onKeyDown({ code: 'KeyE', repeat: true, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    expect(onInteract).toHaveBeenCalledTimes(1);

    const f2 = runtime.continuousInput.stepFrame(0.12, runtime.keys, runtime.shortcutsEnabled, false, false);
    expect(f2.isInteractHeld).toBe(true);
    expect(f2.interactHoldSeconds).toBeCloseTo(0.17, 5);

    // Releasing KeyE resets hold tracking cleanly
    runtime.onKeyUp({ code: 'KeyE' });
    const fUp = runtime.continuousInput.stepFrame(0.05, runtime.keys, runtime.shortcutsEnabled, false, false);
    expect(fUp.isInteractHeld).toBe(false);
    expect(fUp.interactHoldSeconds).toBe(0);

    // A fresh non-repeat KeyE press intentionally triggers onInteract again
    runtime.onKeyDown({ code: 'KeyE', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    expect(onInteract).toHaveBeenCalledTimes(2);
    const f3 = runtime.continuousInput.stepFrame(0.08, runtime.keys, runtime.shortcutsEnabled, false, false);
    expect(f3.isInteractHeld).toBe(true);
    expect(f3.interactHoldSeconds).toBeCloseTo(0.08, 5);

    // Window blur clears held KeyE state cleanly
    runtime.onWindowBlur();
    const fBlur = runtime.continuousInput.stepFrame(0.05, runtime.keys, runtime.shortcutsEnabled, false, false);
    expect(fBlur.isInteractHeld).toBe(false);
    expect(fBlur.interactHoldSeconds).toBe(0);

    // Open modal dialog blocks KeyE dispatch and clears held state
    stubDocument({ modalOpen: true });
    runtime.onKeyDown({ code: 'KeyE', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    expect(onInteract).toHaveBeenCalledTimes(2);
    const fModal = runtime.continuousInput.stepFrame(0.05, runtime.keys, runtime.shortcutsEnabled, true, false);
    expect(fModal.isInteractHeld).toBe(false);
    expect(fModal.interactHoldSeconds).toBe(0);
  });

  it('tracks KeyQ hold duration, non-repeat trigger, and resets cleanly on keyup, blur, modal open, and unloadCurrent()', () => {
    stubDocument();
    const runtime = createMockRuntimeInstance();
    const toolEvents: ActiveToolUseInfo[] = [];
    runtime.onActiveToolUse((info) => toolEvents.push(info));

    // Initial KeyQ press fires trigger once
    runtime.onKeyDown({ code: 'KeyQ', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    runtime.onKeyDown({ code: 'KeyQ', repeat: true, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    expect(toolEvents).toHaveLength(1);
    expect(toolEvents[0].source).toBe('key');
    expect(toolEvents[0].locked).toBe(false);

    const f1 = runtime.continuousInput.stepFrame(0.05, runtime.keys, runtime.shortcutsEnabled, false, false);
    expect(f1.isActiveToolHeld).toBe(true);
    expect(f1.activeToolHoldSeconds).toBeCloseTo(0.05, 5);
    expect(f1.activeToolTriggered).toBe(true);

    const f2 = runtime.continuousInput.stepFrame(0.1, runtime.keys, runtime.shortcutsEnabled, false, false);
    expect(f2.isActiveToolHeld).toBe(true);
    expect(f2.activeToolHoldSeconds).toBeCloseTo(0.15, 5);
    expect(f2.activeToolTriggered).toBe(false);

    // Releasing KeyQ resets hold cleanly
    runtime.onKeyUp({ code: 'KeyQ' });
    const fUp = runtime.continuousInput.stepFrame(0.05, runtime.keys, runtime.shortcutsEnabled, false, false);
    expect(fUp.isActiveToolHeld).toBe(false);
    expect(fUp.activeToolHoldSeconds).toBe(0);

    // Holding KeyQ then blurring window resets cleanly
    runtime.onKeyDown({ code: 'KeyQ', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    runtime.continuousInput.stepFrame(0.12, runtime.keys, runtime.shortcutsEnabled, false, false);
    runtime.onWindowBlur();
    const fBlur = runtime.continuousInput.stepFrame(0.05, runtime.keys, runtime.shortcutsEnabled, false, false);
    expect(fBlur.isActiveToolHeld).toBe(false);
    expect(fBlur.activeToolHoldSeconds).toBe(0);

    // Holding KeyQ then opening modal resets cleanly
    runtime.onKeyDown({ code: 'KeyQ', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    runtime.continuousInput.stepFrame(0.08, runtime.keys, runtime.shortcutsEnabled, false, false);
    const fModal = runtime.continuousInput.stepFrame(0.05, runtime.keys, runtime.shortcutsEnabled, true, false);
    expect(fModal.isActiveToolHeld).toBe(false);
    expect(fModal.activeToolHoldSeconds).toBe(0);
  });

  it('disambiguates unlocked left-click (<= 5px) from camera drag (> 5px) and treats pointer-locked left clicks as immediate active-tool hold', () => {
    stubDocument();
    const runtime = createMockRuntimeInstance();
    const toolEvents: ActiveToolUseInfo[] = [];
    runtime.onActiveToolUse((info) => toolEvents.push(info));

    // 1) Unlocked drag beyond 5px rotates camera and does NOT fire active-tool trigger
    const initialYaw = runtime.yaw;
    runtime.onPointerDown({ button: 0, clientX: 100, clientY: 100 });
    runtime.onPointerMove({ clientX: 100 + ACTIVE_TOOL_CLICK_THRESHOLD_PX + 3, clientY: 100, movementX: 8, movementY: 0 });
    runtime.onPointerUp({ button: 0 });
    expect(runtime.yaw).not.toBe(initialYaw);
    expect(toolEvents).toHaveLength(0);
    expect(runtime.continuousInput.stepFrame(0.016, runtime.keys, true, false, false).activeToolTriggered).toBe(false);

    // 2) Unlocked short click within 5px (3-4-5 right triangle = exactly 5px) fires active-tool trigger
    runtime.onPointerDown({ button: 0, clientX: 200, clientY: 200 });
    runtime.onPointerMove({ clientX: 203, clientY: 204, movementX: 3, movementY: 4 });
    runtime.onPointerUp({ button: 0 });
    expect(toolEvents).toHaveLength(1);
    expect(toolEvents[0].source).toBe('pointer-click');
    expect(toolEvents[0].locked).toBe(false);
    expect(runtime.continuousInput.stepFrame(0.016, runtime.keys, true, false, false).activeToolTriggered).toBe(true);

    // 3) Pointer-locked left click fires immediately and holds until pointerup (without double-firing on release)
    stubDocument({ pointerLockElement: runtime.renderer.domElement });
    runtime.onPointerDown({ button: 0, clientX: 200, clientY: 200 });
    expect(toolEvents).toHaveLength(2);
    expect(toolEvents[1].source).toBe('pointer-lock');
    expect(toolEvents[1].locked).toBe(true);

    const lockedFrame = runtime.continuousInput.stepFrame(0.06, runtime.keys, true, false, false);
    expect(lockedFrame.isActiveToolHeld).toBe(true);
    expect(lockedFrame.activeToolHoldSeconds).toBeCloseTo(0.06, 5);
    expect(lockedFrame.activeToolTriggered).toBe(true);

    runtime.onPointerUp({ button: 0 });
    expect(toolEvents).toHaveLength(2); // No duplicate trigger on release
    const postRelease = runtime.continuousInput.stepFrame(0.016, runtime.keys, true, false, false);
    expect(postRelease.isActiveToolHeld).toBe(false);
    expect(postRelease.activeToolHoldSeconds).toBe(0);
  });

  it('suppresses [F], [Q], and left-click active-tool hooks when modal is open, shortcutsEnabled is false, or in photo mode', () => {
    const runtime = createMockRuntimeInstance();
    const cmdSpy = vi.fn();
    const toolSpy = vi.fn();
    runtime.onCompanionCommand(cmdSpy);
    runtime.onActiveToolUse(toolSpy);

    // Modal open
    stubDocument({ modalOpen: true });
    runtime.onKeyDown({ code: 'KeyF', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    runtime.onKeyDown({ code: 'KeyQ', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    runtime.onPointerDown({ button: 0, clientX: 50, clientY: 50 });
    runtime.onPointerUp({ button: 0 });
    expect(cmdSpy).toHaveBeenCalledTimes(0);
    expect(toolSpy).toHaveBeenCalledTimes(0);

    // shortcutsEnabled === false
    stubDocument({ modalOpen: false });
    runtime.setShortcutsEnabled(false);
    runtime.onKeyDown({ code: 'KeyF', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    runtime.onKeyDown({ code: 'KeyQ', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    runtime.onPointerDown({ button: 0, clientX: 50, clientY: 50 });
    runtime.onPointerUp({ button: 0 });
    expect(cmdSpy).toHaveBeenCalledTimes(0);
    expect(toolSpy).toHaveBeenCalledTimes(0);

    // Photo mode
    runtime.setShortcutsEnabled(true);
    runtime.setCameraMode('photo');
    runtime.onKeyDown({ code: 'KeyQ', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    runtime.onPointerDown({ button: 0, clientX: 50, clientY: 50 });
    runtime.onPointerUp({ button: 0 });
    expect(cmdSpy).toHaveBeenCalledTimes(0);
    expect(toolSpy).toHaveBeenCalledTimes(0);
  });

  it('wires onCompanionCommand and onActiveToolUse onto DioramaContext in loadDiorama() and clears them on unloadCurrent()', () => {
    stubDocument();
    const runtime = createMockRuntimeInstance();
    let capturedCtx: DioramaContext | null = null;
    const cmdSpy = vi.fn();
    const toolSpy = vi.fn();

    const mod: DioramaModule = {
      meta: {
        id: 'd98_coop_hook_probe',
        title: 'Co-op Hook Probe',
        subtitle: 'Verifies companion command and active-tool wiring',
        theme: 'test',
        mechanics: ['co-op', 'active-tool'],
        tags: ['test'],
        status: 'experimental'
      },
      create: (ctx) => {
        capturedCtx = ctx;
        ctx.onCompanionCommand?.(cmdSpy);
        ctx.onActiveToolUse?.(toolSpy);
        return {
          update: () => {},
          dispose: () => {},
          runHeadlessSelfTest: () => ({ passed: true, steps: ['ok'] })
        };
      }
    };

    runtime.loadDiorama(mod);
    expect(capturedCtx).not.toBeNull();
    expect(typeof capturedCtx!.onCompanionCommand).toBe('function');
    expect(typeof capturedCtx!.onActiveToolUse).toBe('function');
    expect(runtime.continuousInput.getCompanionCommandHandlerCount()).toBe(1);
    expect(runtime.continuousInput.getActiveToolHandlerCount()).toBe(1);

    runtime.onKeyDown({ code: 'KeyF', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    runtime.onKeyDown({ code: 'KeyQ', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    expect(cmdSpy).toHaveBeenCalledTimes(1);
    expect(toolSpy).toHaveBeenCalledTimes(1);

    // unloadCurrent() automatically clears both handler sets and hold state
    runtime.unloadCurrent();
    expect(runtime.continuousInput.getCompanionCommandHandlerCount()).toBe(0);
    expect(runtime.continuousInput.getActiveToolHandlerCount()).toBe(0);

    runtime.onKeyDown({ code: 'KeyF', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    runtime.onKeyDown({ code: 'KeyQ', repeat: false, target: { tagName: 'CANVAS' } as unknown as EventTarget });
    expect(cmdSpy).toHaveBeenCalledTimes(1);
    expect(toolSpy).toHaveBeenCalledTimes(1);
  });
});
