import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import d04ResortPeninsula from '../src/dioramas/d04_resort_peninsula';
import { createAssetToolkit } from '../src/engine/assets';
import { CollisionWorld } from '../src/engine/collision';
import { createCompanionActor } from '../src/engine/companion';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type {
  CustomActionButton,
  DioramaContext,
  DioramaHudBridge,
  InteractableSpec,
  RuntimeState,
  VehicleAttachment
} from '../src/engine/types';

function createD04Harness() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
  camera.position.set(0, 1.65, 22);
  camera.rotation.set(0, 0, 0);

  const materials = createMaterialToolkit();
  const assets = createAssetToolkit(materials);
  const collision = new CollisionWorld();
  const interactables = new Map<string, InteractableSpec>();
  let customActions: CustomActionButton[] = [];
  let terrainHeight: (x: number, z: number) => number = () => 0;

  let activeAttachment: VehicleAttachment | null = null;
  const attachToVehicle = vi.fn((attachment: VehicleAttachment) => {
    activeAttachment = attachment;
  });
  const detachFromVehicle = vi.fn(() => {
    const prev = activeAttachment;
    activeAttachment = null;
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
      const s = interactables.get(id);
      if (s) s.enabled = enabled;
    },
    setInteractableLabel: (id, label) => {
      const s = interactables.get(id);
      if (s) s.label = label;
    },
    createCompanion: (startPos) => {
      const actor = createCompanionActor(materials, hud, (x, z) => terrainHeight(x, z), startPos);
      scene.add(actor.root);
      return actor;
    },
    onPhotoTaken: () => () => {},
    setTerrainHeightSampler: (fn) => {
      terrainHeight = fn;
    },
    applyBlueprint: () => {
      throw new Error('Not used in D04');
    },
    setBlueprint: () => {},
    recordPlacement: () => {},
    requestCustomAsset: () => {},
    collision,
    attachToVehicle,
    detachFromVehicle
  };

  const instance = d04ResortPeninsula.create(ctx);

  const stepFrames = (count: number, dt = 1 / 60, startElapsed = 0) => {
    for (let i = 0; i < count; i++) {
      const state: RuntimeState = {
        elapsed: startElapsed + (i + 1) * dt,
        cameraMode: 'first-person',
        playerPosition: new THREE.Vector3(0, 1.65, 20),
        playerForward: new THREE.Vector3(0, 0, -1),
        playerSpeed: 0,
        idleSeconds: 0
      };
      instance.update(dt, state);
    }
  };

  const cleanup = () => {
    instance.dispose();
    disposeObjectTree(scene);
  };

  return {
    scene,
    camera,
    collision,
    interactables,
    getCustomActions: () => customActions,
    getAttachment: () => activeAttachment,
    attachToVehicle,
    detachFromVehicle,
    instance,
    stepFrames,
    cleanup
  };
}

describe('D04 Resort Peninsula — Funicular Attachment, Blockers & Canvas Cinema', () => {
  it('attaches rider via ctx.attachToVehicle without manipulating ctx.camera and detaches on arrival', () => {
    const h = createD04Harness();
    try {
      // Preserve interactable IDs & hotkeys
      expect(Array.from(h.interactables.keys())).toEqual([
        'tide_gate_wheel',
        'offshore_power_relay',
        'funicular_station_lower',
        'funicular_station_upper',
        'cinema_projector_booth'
      ]);
      expect(h.getCustomActions().map((a) => a.hotkey).filter(Boolean)).toEqual(['KeyT', 'KeyG', 'KeyC']);

      // Lower tide -> restore power -> dispatch funicular
      h.interactables.get('tide_gate_wheel')!.onInteract();
      h.interactables.get('offshore_power_relay')!.onInteract();
      h.interactables.get('funicular_station_lower')!.onInteract();

      expect(h.attachToVehicle).toHaveBeenCalledTimes(1);
      const attachment = h.getAttachment();
      expect(attachment).not.toBeNull();
      expect(attachment?.id).toBe('d04_funicular_car');
      expect(attachment?.allowLook).toBe(true);

      // Camera must NOT be overwritten directly by diorama update()
      const camPosBefore = h.camera.position.clone();
      const camRotBefore = h.camera.rotation.clone();
      h.stepFrames(30, 1 / 60);
      expect(h.camera.position.x).toBe(camPosBefore.x);
      expect(h.camera.position.y).toBe(camPosBefore.y);
      expect(h.camera.position.z).toBe(camPosBefore.z);
      expect(h.camera.rotation.x).toBe(camRotBefore.x);
      expect(h.camera.rotation.y).toBe(camRotBefore.y);

      // Advance until arrival at upper station (speed 0.24/s -> ~4.2s)
      h.stepFrames(300, 1 / 60, 0.5);
      expect(h.detachFromVehicle).toHaveBeenCalledTimes(1);
      expect(h.getAttachment()).toBeNull();
      expect(h.instance.getStateSnapshot?.()?.rideCameraActive).toBe(false);

      // Toggling ride action attaches and detaches cleanly
      const toggleBtn = h.getCustomActions().find((a) => a.id === 'toggle_ride_cam')!;
      toggleBtn.onClick();
      expect(h.attachToVehicle).toHaveBeenCalledTimes(2);
      expect(h.getAttachment()).not.toBeNull();
      toggleBtn.onClick();
      expect(h.detachFromVehicle).toHaveBeenCalledTimes(2);
      expect(h.getAttachment()).toBeNull();
    } finally {
      h.cleanup();
    }
  });

  it('registers CollisionWorld blockers for 8m cliff edges, station walls, and projector booth while keeping passages clear', () => {
    const h = createD04Harness();
    try {
      expect(h.collision.getCounts().blockers).toBeGreaterThanOrEqual(11);

      // 8m cliff perimeter edges block walking off
      expect(h.collision.resolveHorizontalBlockers(0, -25.5, 0, -26.5, 8.0).collided).toBe(true);
      expect(h.collision.resolveHorizontalBlockers(-14.5, -17, -15.5, -17, 8.0).collided).toBe(true);
      expect(h.collision.resolveHorizontalBlockers(14.5, -17, 15.5, -17, 8.0).collided).toBe(true);
      expect(h.collision.resolveHorizontalBlockers(-2, -8.5, -2, -7.8, 8.0).collided).toBe(true);
      expect(h.collision.resolveHorizontalBlockers(10, -8.5, 10, -7.8, 8.0).collided).toBe(true);

      // Station side walls / pillars block horizontal passage
      expect(h.collision.resolveHorizontalBlockers(3.2, 10, 2.2, 10, 0).collided).toBe(true);
      expect(h.collision.resolveHorizontalBlockers(4.8, 10, 5.8, 10, 0).collided).toBe(true);
      expect(h.collision.resolveHorizontalBlockers(3.2, -10, 2.2, -10, 8.0).collided).toBe(true);
      expect(h.collision.resolveHorizontalBlockers(4.8, -10, 5.8, -10, 8.0).collided).toBe(true);

      // Projector booth blocks walking through it
      expect(h.collision.resolveHorizontalBlockers(-10, -10, -12, -10, 8.0).collided).toBe(true);

      // West staircase opening (x = -8, z = -8) remains completely unobstructed
      expect(h.collision.resolveHorizontalBlockers(-8, -7, -8, -8.5, 8.0).collided).toBe(false);

      // Lower and upper station central boarding corridors (x = 4) remain unobstructed
      expect(h.collision.resolveHorizontalBlockers(4, 12.5, 4, 9.2, 0).collided).toBe(false);
      expect(h.collision.resolveHorizontalBlockers(4, -12.5, 4, -9.2, 8.0).collided).toBe(false);
    } finally {
      h.cleanup();
    }
  });

  it('binds, animates, and disposes a procedural CanvasTexture when DOM 2D canvas is available', () => {
    const fillRect = vi.fn();
    const mockCtx2d = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
      createRadialGradient: () => ({ addColorStop: vi.fn() }),
      fillRect,
      beginPath: vi.fn(),
      arc: vi.fn(),
      ellipse: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn()
    };
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => mockCtx2d)
    };
    const origDocument = globalThis.document;
    vi.stubGlobal('document', {
      createElement: vi.fn(() => mockCanvas)
    });

    try {
      const h = createD04Harness();
      const disposeSpy = vi.spyOn(THREE.CanvasTexture.prototype, 'dispose');
      try {
        h.interactables.get('cinema_projector_booth')!.onInteract();
        expect(fillRect).toHaveBeenCalled();

        // Find screenCanvas mesh and verify CanvasTexture is bound
        let foundTexture: THREE.CanvasTexture | null = null;
        h.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshToonMaterial) {
            if (obj.material.map instanceof THREE.CanvasTexture) {
              foundTexture = obj.material.map;
            }
          }
        });
        expect(foundTexture).not.toBeNull();

        const callsAfterIgnite = fillRect.mock.calls.length;
        h.stepFrames(10, 1 / 30);
        expect(fillRect.mock.calls.length).toBeGreaterThan(callsAfterIgnite);

        h.cleanup();
        expect(disposeSpy).toHaveBeenCalledTimes(1);
      } finally {
        disposeSpy.mockRestore();
      }
    } finally {
      if (origDocument === undefined) {
        vi.unstubAllGlobals();
      } else {
        vi.stubGlobal('document', origDocument);
      }
    }
  });
});
