import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import d06TidalTramStation from '../src/dioramas/d06_tidal_tram_station';
import { TidalStationAudio } from '../src/dioramas/d06_tidal_tram_station/audioStems';
import d08BookshopObservatory from '../src/dioramas/d08_bookshop_observatory';
import d10MemoryCorridor from '../src/dioramas/d10_memory_corridor';
import { createAssetToolkit } from '../src/engine/assets';
import { buildFromBlueprint, type DioramaBlueprint } from '../src/engine/blueprint';
import { CollisionWorld } from '../src/engine/collision';
import { createCompanionActor } from '../src/engine/companion';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type {
  AtmosphereHandle,
  AtmosphereMood,
  AtmosphereOptions,
  AtmospherePreset,
  CustomActionButton,
  DioramaContext,
  DioramaHudBridge,
  GlideConfig,
  InteractableSpec,
  RuntimeState,
  VehicleAttachment
} from '../src/engine/types';

function createUpgradeHarness() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
  const materials = createMaterialToolkit();
  const assets = createAssetToolkit(materials);
  const collision = new CollisionWorld();
  const interactables = new Map<string, InteractableSpec>();
  const companions: ReturnType<typeof createCompanionActor>[] = [];
  const heldKeys = new Set<string>();
  let customActions: CustomActionButton[] = [];
  let terrainHeight: (x: number, z: number) => number = () => 0;
  let activeBlueprint: DioramaBlueprint | null = null;
  let currentVehicle: VehicleAttachment | null = null;
  const atmosphereCalls: Array<{ mood: AtmosphereMood | Partial<AtmospherePreset>; options?: AtmosphereOptions }> = [];
  const atmosphereDisposeSpies: Array<ReturnType<typeof vi.fn>> = [];
  const glideCalls: Array<Partial<GlideConfig>> = [];
  const teleportCalls: Array<[number, number | null, number]> = [];
  const attachCalls: VehicleAttachment[] = [];
  const detachSpy = vi.fn(() => {
    const prev = currentVehicle;
    currentVehicle = null;
    prev?.onDismount?.();
  });

  const hud: DioramaHudBridge = {
    setHint: () => {},
    showToast: () => {},
    setObjectives: () => {},
    setCustomActions: (actions) => {
      customActions = actions;
    },
    setStatusBadge: () => {},
    setCompanionSpeech: () => {}
  };

  const ctx: DioramaContext = {
    scene,
    camera,
    palette: { ...LOFI_SUMMER_PALETTE },
    materials,
    assets,
    audio: {
      playChime: () => {},
      playInteract: () => {},
      playAwakenChord: () => {},
      playShutter: () => {},
      playFootstep: () => {},
      startAmbience: () => {},
      stopAmbience: () => {}
    },
    hud,
    registerInteractable: (spec) => {
      interactables.set(spec.id, { ...spec, enabled: spec.enabled ?? true });
    },
    unregisterInteractable: (id) => {
      interactables.delete(id);
    },
    setInteractableEnabled: (id, enabled) => {
      const spec = interactables.get(id);
      if (spec) spec.enabled = enabled;
    },
    setInteractableLabel: (id, label) => {
      const spec = interactables.get(id);
      if (spec) spec.label = label;
    },
    createCompanion: (startPos) => {
      const actor = createCompanionActor(materials, hud, (x, z) => terrainHeight(x, z), startPos);
      scene.add(actor.root);
      companions.push(actor);
      return actor;
    },
    onPhotoTaken: () => () => {},
    setTerrainHeightSampler: (fn) => {
      terrainHeight = fn;
    },
    applyBlueprint: (blueprint, skipIds = [], options) => {
      activeBlueprint = blueprint;
      const built = buildFromBlueprint(
        blueprint,
        materials,
        assets,
        terrainHeight,
        new Set(skipIds),
        options ? { ...options, collision } : undefined
      );
      scene.add(built.group);
      return built;
    },
    setBlueprint: (blueprint) => {
      activeBlueprint = blueprint;
    },
    recordPlacement: (placement) => {
      activeBlueprint?.placements.push(placement);
    },
    requestCustomAsset: () => {},
    collision,
    setGlideConfig: (config) => {
      glideCalls.push(config);
    },
    attachToVehicle: (att) => {
      currentVehicle = att;
      attachCalls.push(att);
    },
    detachFromVehicle: detachSpy,
    teleportPlayer: (x, y, z) => {
      teleportCalls.push([x, y, z]);
    },
    isKeyHeld: (code) => heldKeys.has(code),
    applyAtmosphere: (mood, options) => {
      atmosphereCalls.push({ mood, options });
      const disposeSpy = vi.fn();
      atmosphereDisposeSpies.push(disposeSpy);
      const group = new THREE.Group();
      const skyDome = new THREE.Mesh();
      const sunLight = new THREE.DirectionalLight();
      const hemiLight = new THREE.HemisphereLight();
      return {
        group,
        skyDome,
        sunLight,
        hemiLight,
        dispose: disposeSpy
      } as AtmosphereHandle;
    }
  };

  return {
    scene,
    camera,
    collision,
    ctx,
    interactables,
    companions,
    heldKeys,
    atmosphereCalls,
    atmosphereDisposeSpies,
    glideCalls,
    teleportCalls,
    attachCalls,
    detachSpy,
    getCurrentVehicle: () => currentVehicle,
    getCustomActions: () => customActions,
    cleanup: () => {
      for (const c of companions) c.dispose();
      disposeObjectTree(scene);
    }
  };
}

function makeRuntimeState(overrides: Partial<RuntimeState> = {}): RuntimeState {
  return {
    elapsed: 1.0,
    cameraMode: 'first-person',
    playerPosition: new THREE.Vector3(0, 1.85, 10),
    playerForward: new THREE.Vector3(0, 0, -1),
    playerSpeed: 0,
    idleSeconds: 0,
    ...overrides
  };
}

describe('D06 Tidal Tram Station tactile transit & HRTF spatial audio', () => {
  it('routes all 5 stems through HRTF PannerNodes and syncs AudioListener orientation', () => {
    const createdPanners: Array<{
      panningModel: string;
      positionX: { setTargetAtTime: ReturnType<typeof vi.fn> };
      positionY: { setTargetAtTime: ReturnType<typeof vi.fn> };
      positionZ: { setTargetAtTime: ReturnType<typeof vi.fn> };
      connect: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    }> = [];

    const makeParam = () => ({ value: 0, setTargetAtTime: vi.fn(), setValueAtTime: vi.fn() });
    const listener = {
      positionX: makeParam(),
      positionY: makeParam(),
      positionZ: makeParam(),
      forwardX: makeParam(),
      forwardY: makeParam(),
      forwardZ: makeParam(),
      upX: makeParam(),
      upY: makeParam(),
      upZ: makeParam()
    };

    class MockAudioContext {
      public currentTime = 1.25;
      public sampleRate = 44100;
      public state = 'running';
      public destination = {};
      public listener = listener;
      public close = vi.fn().mockResolvedValue(undefined);
      public resume = vi.fn().mockResolvedValue(undefined);
      public createGain = () => ({
        gain: { value: 0, setTargetAtTime: vi.fn(), setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn()
      });
      public createBiquadFilter = () => ({
        type: 'lowpass',
        frequency: makeParam(),
        Q: makeParam(),
        connect: vi.fn(),
        disconnect: vi.fn()
      });
      public createOscillator = () => ({
        type: 'sine',
        frequency: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn()
      });
      public createBuffer = (_ch: number, len: number) => ({
        getChannelData: () => new Float32Array(len)
      });
      public createBufferSource = () => ({
        buffer: null,
        loop: false,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn()
      });
      public createPanner = () => {
        const panner = {
          panningModel: 'equalpower',
          distanceModel: 'inverse',
          refDistance: 1,
          maxDistance: 100,
          rolloffFactor: 1,
          positionX: makeParam(),
          positionY: makeParam(),
          positionZ: makeParam(),
          connect: vi.fn(),
          disconnect: vi.fn()
        };
        createdPanners.push(panner);
        return panner;
      };
    }

    const prevWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = { AudioContext: MockAudioContext };
    try {
      const audio = new TidalStationAudio();
      expect(audio.ensureStarted()).toBe(true);
      expect(audio.getPannerCount()).toBe(5);
      expect(createdPanners).toHaveLength(5);
      expect(createdPanners.every((p) => p.panningModel === 'HRTF')).toBe(true);

      audio.updateSpatialMix(
        new THREE.Vector3(1, 2, 3),
        [{ id: 'waves', position: new THREE.Vector3(-6, 0.2, 10), collected: false, consoleActive: false }],
        new THREE.Vector3(0.6, 0, -0.8),
        new THREE.Vector3(0, 1, 0)
      );

      expect(listener.positionX.setTargetAtTime).toHaveBeenCalledWith(1, 1.25, 0.04);
      expect(listener.forwardX.setTargetAtTime).toHaveBeenCalledWith(0.6, 1.25, 0.04);
      expect(listener.forwardZ.setTargetAtTime).toHaveBeenCalledWith(-0.8, 1.25, 0.04);
      expect(createdPanners[0].positionX.setTargetAtTime).toHaveBeenCalledWith(-6, 1.25, 0.06);

      audio.dispose();
      expect(createdPanners.every((p) => p.disconnect.mock.calls.length > 0)).toBe(true);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = prevWindow;
      }
    }
  });

  it('applies coastal/sunset atmosphere, animates waterline, and supports tram riding & safe dismount', () => {
    const h = createUpgradeHarness();
    const instance = d06TidalTramStation.create(h.ctx);

    expect(h.atmosphereCalls[0]?.mood).toBe('coastal');
    expect(h.interactables.get('board_seaside_tram')?.enabled).toBe(false);

    // Animate waterline across time
    instance.update(0.1, makeRuntimeState({ elapsed: 0.5 }));
    const y1 = Number(instance.getStateSnapshot!().waterY);
    instance.update(0.1, makeRuntimeState({ elapsed: 3.8 }));
    const y2 = Number(instance.getStateSnapshot!().waterY);
    expect(y1).not.toBe(y2);

    // Awaken and dock tram via self-test
    const selfTest = instance.runHeadlessSelfTest();
    expect(selfTest.passed).toBe(true);
    expect(h.atmosphereCalls.some((c) => c.mood === 'sunset')).toBe(true);
    expect(h.interactables.get('board_seaside_tram')?.enabled).toBe(true);

    // Board arrived tram and ride along coastal loop
    h.interactables.get('board_seaside_tram')!.onInteract();
    expect(h.attachCalls).toHaveLength(1);
    expect(instance.getStateSnapshot!().tramRiding).toBe(true);

    instance.update(1.5, makeRuntimeState({ elapsed: 5.5 }));
    expect(Math.abs(Number(instance.getStateSnapshot!().tramX))).toBeGreaterThan(1.0);

    // Dismount via Space (onDismount callback) -> teleports safely to station platform
    h.detachSpy();
    expect(instance.getStateSnapshot!().tramRiding).toBe(false);
    expect(h.teleportCalls.length).toBeGreaterThanOrEqual(1);

    instance.dispose();
    expect(h.atmosphereDisposeSpies[h.atmosphereDisposeSpies.length - 1]).toHaveBeenCalled();
    h.cleanup();
  });
});

describe('D08 Bookshop Observatory twilight atmosphere & rooftop telescope eyepiece', () => {
  it('applies twilight atmosphere with practical lights, narrows FOV in eyepiece, locks on constellations, and restores FOV on dispose', () => {
    const h = createUpgradeHarness();
    const initialFov = h.camera.fov;
    const instance = d08BookshopObservatory.create(h.ctx);

    expect(h.atmosphereCalls[0]?.mood).toBe('twilight');
    expect((h.atmosphereCalls[0]?.options?.practicalLights?.length ?? 0)).toBeGreaterThanOrEqual(2);

    // Align all 3 dials via existing interactables
    for (const id of ['dial_starbridge', 'dial_astrolabe', 'dial_dome']) {
      for (let i = 0; i < 4; i++) {
        const snap = instance.getStateSnapshot!();
        if ((snap.alignedDials as string[]).includes(id)) break;
        h.interactables.get(id)!.onInteract();
      }
    }
    expect(instance.getStateSnapshot!().walkwayAligned).toBe(true);
    expect(h.interactables.get('rooftop_telescope')?.enabled).toBe(true);

    // Enter eyepiece view
    h.interactables.get('rooftop_telescope')!.onInteract();
    expect(instance.getStateSnapshot!().eyepieceActive).toBe(true);
    expect(h.camera.fov).toBeLessThan(initialFov);
    expect(h.attachCalls).toHaveLength(1);

    // Continuous aiming via held keys updates dome azimuth and tube elevation
    const azBefore = Number(instance.getStateSnapshot!().domeAzimuthDeg);
    const elBefore = Number(instance.getStateSnapshot!().tubeElevationDeg);
    h.heldKeys.add('KeyA');
    h.heldKeys.add('KeyW');
    instance.update(0.45, makeRuntimeState({ elapsed: 2.0 }));
    h.heldKeys.clear();

    const azAfter = Number(instance.getStateSnapshot!().domeAzimuthDeg);
    const elAfter = Number(instance.getStateSnapshot!().tubeElevationDeg);
    expect(azAfter).not.toBe(azBefore);
    expect(elAfter).not.toBe(elBefore);
    expect(instance.getStateSnapshot!().stargazingCompleted).toBe(true);

    // Dispose while still in eyepiece mode restores FOV and disposes atmosphere
    instance.dispose();
    expect(h.camera.fov).toBe(initialFov);
    expect(h.atmosphereDisposeSpies[0]).toHaveBeenCalled();
    h.cleanup();
  });
});

describe('D10 Memory Corridor glide physics, updraft lift columns, and mirror portals', () => {
  it('wires setGlideConfig & UpdraftVolumes per gravity rule and supports two-way mirror portal teleportation', () => {
    const h = createUpgradeHarness();
    const instance = d10MemoryCorridor.create(h.ctx);

    // Initially normal gravity: updrafts disabled
    expect(h.collision.sampleUpdraft(0, 1.0, -4.5).active).toBe(false);
    expect(h.collision.sampleUpdraft(8, 1.0, -5.0).active).toBe(false);

    // Switch to low-gravity -> glide enabled & central updrafts active, lateral inactive
    h.interactables.get('token_gravity')!.onInteract();
    expect(instance.getStateSnapshot!().gravity).toBe('low-gravity');
    expect(h.glideCalls[h.glideCalls.length - 1]?.enabled).toBe(true);
    expect(h.collision.sampleUpdraft(0, 1.0, -4.5).active).toBe(true);
    expect(h.collision.sampleUpdraft(0, 4.0, -19.0).active).toBe(true);
    expect(h.collision.sampleUpdraft(8, 1.0, -5.0).active).toBe(false);

    // Switch to buoyant -> lateral updrafts also active
    h.interactables.get('token_gravity')!.onInteract();
    expect(instance.getStateSnapshot!().gravity).toBe('buoyant');
    expect(h.collision.sampleUpdraft(8, 1.0, -5.0).active).toBe(true);
    expect(h.collision.sampleUpdraft(-8, 1.0, -5.0).active).toBe(true);

    // Two-way mirror portals: mezzanine -> overlook, then overlook finale + overlook -> mezzanine
    h.interactables.get('mezzanine_mirror_portal')!.onInteract();
    expect(h.teleportCalls).toHaveLength(1);
    expect(h.teleportCalls[0]).toEqual([0, 7.65, -23.6]);
    expect(instance.getStateSnapshot!().reachedOverlook).toBe(true);

    // First overlook portal interact triggers finale resonance; second teleports back to mezzanine
    h.interactables.get('overlook_mirror_portal')!.onInteract();
    expect(instance.getStateSnapshot!().finaleTriggered).toBe(true);
    h.interactables.get('overlook_mirror_portal')!.onInteract();
    expect(h.teleportCalls).toHaveLength(2);
    expect(h.teleportCalls[1]).toEqual([0, 4.65, -11.6]);

    // Dispose resets glide config, removes updrafts, and clears interactables
    instance.dispose();
    expect(h.glideCalls[h.glideCalls.length - 1]?.enabled).toBe(false);
    expect(h.collision.sampleUpdraft(0, 1.0, -4.5).active).toBe(false);
    expect(h.interactables.size).toBe(0);
    h.cleanup();
  });
});
