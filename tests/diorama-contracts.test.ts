import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getRegisteredDioramas } from '../src/dioramas/registry';
import { createAssetToolkit } from '../src/engine/assets';
import { createCompanionActor } from '../src/engine/companion';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type { DioramaContext, DioramaHudBridge, InteractableSpec, RuntimeState } from '../src/engine/types';

function createMockContext(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  const materials = createMaterialToolkit();
  const assets = createAssetToolkit(materials);
  const interactables = new Map<string, InteractableSpec>();
  const companions: ReturnType<typeof createCompanionActor>[] = [];
  let terrainHeight: (x: number, z: number) => number = () => 0;

  const hud: DioramaHudBridge = {
    setHint: () => {},
    showToast: () => {},
    setObjectives: () => {},
    setCustomActions: () => {},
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
      interactables.set(spec.id, spec);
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
      companions.push(actor);
      return actor;
    },
    onPhotoTaken: () => () => {},
    setTerrainHeightSampler: (fn) => {
      terrainHeight = fn;
    }
  };

  return { ctx, interactables, companions };
}

describe('Diorama Lab Registry & Automated Contract Self-Tests', () => {
  const registered = getRegisteredDioramas();

  it('auto-discovers at least 2 playable dioramas with unique IDs', () => {
    expect(registered.length).toBeGreaterThanOrEqual(2);
    const ids = registered.map((r) => r.module.meta.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  for (const entry of registered) {
    const { meta } = entry.module;

    describe(`Diorama: ${meta.id} (${meta.title})`, () => {
      it('has valid metadata, gameplay mechanics tags, and a non-empty notes.md design diary', () => {
        expect(meta.id).toMatch(/^d\d+_[a-z0-9_]+$/);
        expect(meta.title.trim().length).toBeGreaterThan(2);
        expect(meta.subtitle.trim().length).toBeGreaterThan(4);
        expect(meta.mechanics.length).toBeGreaterThanOrEqual(1);
        expect(entry.notesMarkdown.trim().length).toBeGreaterThanOrEqual(60);
      });

      it('mounts cleanly, simulates 90 frames without NaN/errors, passes self-test, and disposes cleanly', () => {
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
        const { ctx, interactables, companions } = createMockContext(scene, camera);

        const instance = entry.module.create(ctx);

        // Must add actual 3D content to the scene
        let meshCount = 0;
        scene.traverse((o) => {
          if (o instanceof THREE.Mesh) meshCount++;
        });
        expect(meshCount).toBeGreaterThan(3);

        // Simulate 90 frames of runtime updates
        for (let frame = 0; frame < 90; frame++) {
          const dt = 1 / 60;
          const state: RuntimeState = {
            elapsed: frame * dt,
            cameraMode: 'first-person',
            playerPosition: new THREE.Vector3(Math.sin(frame * 0.05) * 4, 1.65, 10 - frame * 0.04),
            playerForward: new THREE.Vector3(0, 0, -1),
            playerSpeed: 3.5,
            idleSeconds: 0
          };
          instance.update(dt, state);
          for (const c of companions) {
            c.update(dt, state);
          }
        }

        // Assert no NaN coordinates leaked into the scene graph
        scene.traverse((o) => {
          expect(Number.isFinite(o.position.x)).toBe(true);
          expect(Number.isFinite(o.position.y)).toBe(true);
          expect(Number.isFinite(o.position.z)).toBe(true);
        });

        // Must expose interactables or self-test verifying gameplay progression
        expect(interactables.size).toBeGreaterThanOrEqual(1);
        if (instance.runHeadlessSelfTest) {
          const result = instance.runHeadlessSelfTest();
          expect(result.passed).toBe(true);
          expect(result.steps.length).toBeGreaterThanOrEqual(1);
        }

        instance.dispose();
        for (const c of companions) c.dispose();
        disposeObjectTree(scene);
      });
    });
  }
});
