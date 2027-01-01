import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  CompanionWaypointRouter,
  SonarWaveEmitter,
  createMeshOcclusionChecker,
  evaluateDirectionalCone,
  evaluateMultiCone
} from '../src/engine/coop-mechanics';
import { createCompanionActor } from '../src/engine/companion';
import { ContinuousInputState, RaycastHelper } from '../src/engine/input-hooks';
import { createMaterialToolkit } from '../src/engine/palette';
import { DEFAULT_HUD_HINT, DioramaRuntime } from '../src/engine/runtime';
import type { DioramaHudBridge, DioramaModule, RuntimeState } from '../src/engine/types';

function createDummyHud(): DioramaHudBridge {
  return {
    setHint: vi.fn(),
    showToast: vi.fn(),
    setObjectives: vi.fn(),
    setCustomActions: vi.fn(),
    setStatusBadge: vi.fn(),
    setCompanionSpeech: vi.fn()
  };
}

describe('Shared Co-op Mechanics Toolkit (src/engine/coop-mechanics.ts)', () => {
  it('evaluates directional cone hits, respects range/angle, and blocks occluded targets behind solid walls', () => {
    const raycastHelper = new RaycastHelper();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 0.5), new THREE.MeshBasicMaterial());
    wall.position.set(0, 1.5, -5);

    const isOccluded = createMeshOcclusionChecker(
      (origin, dir, targets, maxDist) => raycastHelper.raycast(origin, dir, targets ?? [], maxDist),
      [wall]
    );

    const targets = [
      { id: 'front_clear', position: new THREE.Vector3(0, 1.5, -3), radius: 0.5 },
      { id: 'behind_wall', position: new THREE.Vector3(0, 1.5, -8), radius: 0.5 },
      { id: 'outside_angle', position: new THREE.Vector3(10, 1.5, -3), radius: 0.5 },
      { id: 'out_of_range', position: new THREE.Vector3(0, 1.5, -30), radius: 0.5 }
    ];

    const res = evaluateDirectionalCone(
      {
        origin: new THREE.Vector3(0, 1.5, 0),
        direction: new THREE.Vector3(0, 0, -1),
        halfAngleRad: THREE.MathUtils.degToRad(25),
        maxRange: 15,
        isOccluded
      },
      targets
    );

    expect(res.hitIds.has('front_clear')).toBe(true);
    expect(res.hitIds.has('behind_wall')).toBe(false);
    expect(res.occludedIds.has('behind_wall')).toBe(true);
    expect(res.hitIds.has('outside_angle')).toBe(false);
    expect(res.hitIds.has('out_of_range')).toBe(false);
  });

  it('merges split-beam prism hits via evaluateMultiCone', () => {
    const targets = [
      { id: 'left_gate', position: new THREE.Vector3(-7, 2, -10), radius: 1.0 },
      { id: 'right_gate', position: new THREE.Vector3(7, 2, -10), radius: 1.0 }
    ];
    const prismOrigin = new THREE.Vector3(0, 2, -4);
    const leftDir = new THREE.Vector3(-7, 2, -10).sub(prismOrigin).normalize();
    const rightDir = new THREE.Vector3(7, 2, -10).sub(prismOrigin).normalize();

    const res = evaluateMultiCone(
      [
        { origin: prismOrigin, direction: leftDir, halfAngleRad: 0.3, maxRange: 14 },
        { origin: prismOrigin, direction: rightDir, halfAngleRad: 0.3, maxRange: 14 }
      ],
      targets
    );

    expect(res.hitIds.has('left_gate')).toBe(true);
    expect(res.hitIds.has('right_gate')).toBe(true);
    expect(res.hits.length).toBe(2);
  });

  it('sweeps directional targets once per sonar pulse, enforces pitch band filtering, and expires pulses', () => {
    const emitter = new SonarWaveEmitter(4);
    const targets = [
      { id: 'bridge_any', position: new THREE.Vector3(0, 0, -6), radius: 1.0 },
      { id: 'stairs_high', position: new THREE.Vector3(0, 0, -10), radius: 1.0, requiredPitch: 'high' as const },
      { id: 'behind_player', position: new THREE.Vector3(0, 0, 8), radius: 1.0 }
    ];

    emitter.emit({
      origin: new THREE.Vector3(0, 0, 0),
      direction: new THREE.Vector3(0, 0, -1),
      halfAngleRad: Math.PI / 3,
      speed: 10,
      maxRadius: 12,
      ringThickness: 1.5,
      pitchBand: 'mid'
    });

    const allHitsMid: string[] = [];
    for (let i = 0; i < 15; i++) {
      for (const ev of emitter.step(0.1, targets)) {
        allHitsMid.push(ev.targetId);
      }
    }
    expect(allHitsMid).toEqual(['bridge_any']);
    expect(emitter.getActivePulses().length).toBe(0);

    // Emit high-pitch pulse: should hit both bridge_any and stairs_high
    emitter.emit({
      origin: new THREE.Vector3(0, 0, 0),
      direction: new THREE.Vector3(0, 0, -1),
      halfAngleRad: Math.PI / 3,
      speed: 12,
      maxRadius: 14,
      ringThickness: 1.5,
      pitchBand: 'high'
    });
    const allHitsHigh: string[] = [];
    for (let i = 0; i < 15; i++) {
      for (const ev of emitter.step(0.1, targets)) {
        allHitsHigh.push(ev.targetId);
      }
    }
    expect(allHitsHigh).toEqual(['bridge_any', 'stairs_high']);
  });

  it('routes AI companion across multi-waypoint sequences and supports safe retreat', () => {
    const hud = createDummyHud();
    const companion = createCompanionActor(createMaterialToolkit(), hud, () => 0, [0, 0, 0]);
    const router = new CompanionWaypointRouter(companion);

    const arrived: string[] = [];
    let completed = false;
    router.setRoute(
      [
        { id: 'wp1', position: new THREE.Vector3(0, 0, -3), onArrive: () => arrived.push('wp1') },
        { id: 'wp2', position: new THREE.Vector3(3, 0, -3), onArrive: () => arrived.push('wp2') }
      ],
      { holdAtEnd: true, onComplete: () => { completed = true; } }
    );

    const runtimeState: RuntimeState = {
      elapsed: 0,
      cameraMode: 'first-person',
      playerPosition: new THREE.Vector3(0, 1.65, 2),
      playerForward: new THREE.Vector3(0, 0, -1),
      playerSpeed: 0,
      idleSeconds: 0
    };

    for (let i = 0; i < 120; i++) {
      runtimeState.elapsed = i / 30;
      companion.update(1 / 30, runtimeState);
      router.update();
    }

    expect(arrived).toEqual(['wp1', 'wp2']);
    expect(completed).toBe(true);
    expect(router.isRouting()).toBe(false);
    expect(companion.getState()).toBe('hold');

    // Now start a route and trigger safe retreat mid-way
    let retreated = false;
    router.setRoute([{ id: 'danger', position: new THREE.Vector3(0, 0, -12) }]);
    router.retreatTo(new THREE.Vector3(0, 0, 0), 'Retreating!', () => {
      retreated = true;
    });
    expect(router.isRetreating()).toBe(true);

    for (let i = 0; i < 120; i++) {
      companion.update(1 / 30, runtimeState);
      router.update();
    }
    expect(retreated).toBe(true);
    expect(router.isRetreating()).toBe(false);
  });

  it('resets HUD hint bar to DEFAULT_HUD_HINT whenever loadDiorama switches scenes', () => {
    const setHint = vi.fn();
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
      hud: DioramaHudBridge;
      callbacks: {
        onInteractableFocus: ReturnType<typeof vi.fn>;
        onCameraModeChange: ReturnType<typeof vi.fn>;
        onDiagnostics: ReturnType<typeof vi.fn>;
        onPhotoFlash: ReturnType<typeof vi.fn>;
      };
      activeModule: DioramaModule | null;
      activeInstance: { dispose: ReturnType<typeof vi.fn> } | null;
      activeBlueprint: unknown;
      qualityTier: 'standard' | 'high';
      activeAtmosphereHandle: null;
      activeEnvRT: null;
      interactables: Map<string, unknown>;
      companions: Array<{ dispose: () => void }>;
      photoHandlers: Set<unknown>;
      terrainHeightSampler: (x: number, z: number) => number;
      collision: { clear: ReturnType<typeof vi.fn>; sampleSupportHeight: () => { height: number } };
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
      vehicleAttachment: null;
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
      focusedInteractable: null;
      loadDiorama: DioramaRuntime['loadDiorama'];
      unloadCurrent: DioramaRuntime['unloadCurrent'];
      setCameraMode: DioramaRuntime['setCameraMode'];
      clearHeldKeys: DioramaRuntime['clearHeldKeys'];
    };

    runtime.scene = new THREE.Scene();
    runtime.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
    runtime.renderer = { localClippingEnabled: true, clippingPlanes: [], toneMappingExposure: 1.06, domElement: {} };
    runtime.audio = { stopAmbience: vi.fn() };
    runtime.hud = {
      setHint,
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
    runtime.qualityTier = 'standard';
    runtime.activeAtmosphereHandle = null;
    runtime.activeEnvRT = null;
    runtime.interactables = new Map();
    runtime.companions = [];
    runtime.photoHandlers = new Set();
    runtime.terrainHeightSampler = () => 0;
    runtime.collision = { clear: vi.fn(), sampleSupportHeight: () => ({ height: 0 }) };
    runtime.cameraMode = 'first-person';
    runtime.yaw = 0;
    runtime.pitch = 0;
    runtime.orbitYaw = 0.7;
    runtime.orbitPitch = 0.55;
    runtime.orbitRadius = 30;
    runtime.orbitTarget = new THREE.Vector3();
    runtime.playerPos = new THREE.Vector3();
    runtime.playerForward = new THREE.Vector3(0, 0, -1);
    runtime.velocityY = 0;
    runtime.isGrounded = true;
    runtime.movementMode = 'grounded';
    runtime.glideConfig = {};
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

    const coopMod: DioramaModule = {
      meta: { id: 'd99_coop', title: 'Coop', subtitle: 'Sub', theme: 'Coop', mechanics: ['a'], tags: [], status: 'prototype' },
      create(ctx) {
        ctx.hud.setHint('Custom Co-op Hint [Q] [F]');
        return { update: () => {}, dispose: () => {}, runHeadlessSelfTest: () => ({ passed: true, steps: ['ok'] }) };
      }
    };
    const classicMod: DioramaModule = {
      meta: { id: 'd98_classic', title: 'Classic', subtitle: 'Sub', theme: 'Classic', mechanics: ['a'], tags: [], status: 'prototype' },
      create() {
        return { update: () => {}, dispose: () => {}, runHeadlessSelfTest: () => ({ passed: true, steps: ['ok'] }) };
      }
    };

    runtime.loadDiorama(coopMod);
    expect(setHint).toHaveBeenLastCalledWith('Custom Co-op Hint [Q] [F]');

    runtime.loadDiorama(classicMod);
    expect(setHint).toHaveBeenLastCalledWith(DEFAULT_HUD_HINT);
  });
});
