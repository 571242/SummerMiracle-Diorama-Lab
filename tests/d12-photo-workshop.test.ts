import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import d12PhotoWorkshop, { type D12DebugHandle } from '../src/dioramas/d12_photo_workshop';
import { createAssetToolkit } from '../src/engine/assets';
import { auditBlueprint, buildFromBlueprint, type DioramaBlueprint } from '../src/engine/blueprint';
import { CollisionWorld } from '../src/engine/collision';
import { createCompanionActor } from '../src/engine/companion';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type { DioramaContext, InteractableSpec, ObjectiveItem } from '../src/engine/types';

function mountD12() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
  const materials = createMaterialToolkit();
  const assets = createAssetToolkit(materials);
  const collision = new CollisionWorld();
  const interactables = new Map<string, InteractableSpec>();
  const companions: ReturnType<typeof createCompanionActor>[] = [];
  let terrainHeight: (x: number, z: number) => number = () => 0;
  let activeBlueprint: DioramaBlueprint | null = null;
  let latestObjectives: ObjectiveItem[] = [];

  const hud = {
    setHint: vi.fn(),
    showToast: vi.fn(),
    setObjectives: vi.fn((items: ObjectiveItem[]) => {
      latestObjectives = items.map((item) => ({ ...item }));
    }),
    setCustomActions: vi.fn(),
    setStatusBadge: vi.fn(),
    setCompanionSpeech: vi.fn()
  };

  const audio = {
    playChime: vi.fn(),
    playInteract: vi.fn(),
    playAwakenChord: vi.fn(),
    playShutter: vi.fn(),
    playFootstep: vi.fn(),
    startAmbience: vi.fn(),
    stopAmbience: vi.fn()
  };

  const ctx: DioramaContext = {
    scene,
    camera,
    palette: { ...LOFI_SUMMER_PALETTE },
    materials,
    assets,
    audio,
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
    },
    applyBlueprint: (bp, skipIds = [], opts) => {
      activeBlueprint = bp;
      const built = buildFromBlueprint(bp, materials, assets, terrainHeight, new Set(skipIds), opts ? { ...opts, collision } : undefined);
      scene.add(built.group);
      return built;
    },
    setBlueprint: (bp) => {
      activeBlueprint = bp;
    },
    recordPlacement: (p) => {
      activeBlueprint?.placements.push(p);
    },
    requestCustomAsset: () => {},
    collision
  };

  const instance = d12PhotoWorkshop.create(ctx);
  return {
    scene,
    instance,
    audio,
    hud,
    interactables,
    companions,
    getBlueprint: () => activeBlueprint!,
    getTerrainHeight: () => terrainHeight,
    getLatestObjectives: () => latestObjectives
  };
}

describe('D12 Photo Workshop', () => {
  it('starts bells ambience on mount, stops on dispose, and passes blueprint audit', () => {
    const { scene, instance, audio, companions, getBlueprint, getTerrainHeight } = mountD12();

    expect(audio.startAmbience).toHaveBeenCalledWith('bells');
    const audit = auditBlueprint(getBlueprint(), getTerrainHeight());
    expect(audit.passed).toBe(true);

    instance.dispose();
    expect(audio.stopAmbience).toHaveBeenCalledTimes(1);
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('prevents [E] interactables from bypassing camera capture/projection stages', () => {
    const { scene, instance, hud, interactables, companions, getLatestObjectives } = mountD12();

    for (const spec of interactables.values()) {
      spec.onInteract();
    }

    const snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.beat1BridgePlaced).toBe(false);
    expect(snap.beat2StairsPlaced).toBe(false);
    expect(snap.beat3SkywalkPlaced).toBe(false);
    expect(snap.cameraUseCount).toBe(0);
    expect(getLatestObjectives().every((o) => !o.done)).toBe(true);
    expect(hud.showToast).toHaveBeenCalled();

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('requires [F] lighting setup and two-step [Q] capture+place per stage', () => {
    const { scene, instance, companions } = mountD12();
    const dbg = (instance.getStateSnapshot?.() as { _debug: D12DebugHandle })._debug;

    // Using camera before companion arrives should not capture
    dbg.useInstantCamera();
    expect((instance.getStateSnapshot?.() as Record<string, unknown>).heldPhoto).toBeNull();

    // Full headless self-test passes with positive cameraUseCount
    const res = instance.runHeadlessSelfTest();
    expect(res.passed).toBe(true);
    const snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.beat1BridgePlaced).toBe(true);
    expect(snap.beat2StairsPlaced).toBe(true);
    expect(snap.beat3SkywalkPlaced).toBe(true);
    expect(snap.cameraUseCount as number).toBeGreaterThan(0);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });
});
