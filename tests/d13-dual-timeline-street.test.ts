import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import d13DualTimelineStreet, { type D13DebugHandle } from '../src/dioramas/d13_dual_timeline_street';
import { createAssetToolkit } from '../src/engine/assets';
import { auditBlueprint, buildFromBlueprint, type DioramaBlueprint } from '../src/engine/blueprint';
import { CollisionWorld } from '../src/engine/collision';
import { createCompanionActor } from '../src/engine/companion';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type { DioramaContext, InteractableSpec, ObjectiveItem } from '../src/engine/types';

function mountD13() {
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

  const instance = d13DualTimelineStreet.create(ctx);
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

describe('D13 Dual Timeline Street', () => {
  it('starts cicadas ambience on mount, swaps to wind in ruin era, stops on dispose, and passes blueprint audit', () => {
    const { scene, instance, audio, companions, getBlueprint, getTerrainHeight } = mountD13();

    expect(audio.startAmbience).toHaveBeenCalledWith('cicadas');
    const audit = auditBlueprint(getBlueprint(), getTerrainHeight());
    expect(audit.passed).toBe(true);

    let snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.currentEra).toBe('1998');
    expect(snap.activeAmbience).toBe('cicadas');
    expect(snap.ghostRuinVisible).toBe(true);
    expect(snap.ghost1998Visible).toBe(false);
    expect(snap.visible1998PropCount as number).toBeGreaterThan(0);
    expect(snap.visibleRuinPropCount).toBe(0);

    // Shift to Ruin era
    const dbg = snap._debug as D13DebugHandle;
    dbg.toggleTimeline(new THREE.Vector3(0, 1.65, 18));

    snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.currentEra).toBe('ruin');
    expect(snap.activeAmbience).toBe('wind');
    expect(audio.startAmbience).toHaveBeenCalledWith('wind');
    expect(snap.ghost1998Visible).toBe(true);
    expect(snap.ghostRuinVisible).toBe(false);
    expect(snap.visible1998PropCount).toBe(0);
    expect(snap.visibleRuinPropCount as number).toBeGreaterThan(0);

    instance.dispose();
    expect(audio.stopAmbience).toHaveBeenCalledTimes(1);
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('prevents [E] interactables from bypassing dual-timeline beats', () => {
    const { scene, instance, hud, interactables, companions, getLatestObjectives } = mountD13();

    for (const spec of interactables.values()) {
      spec.onInteract();
    }

    const snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.beat1ArcadeCleared).toBe(false);
    expect(snap.beat2RooftopAnchored).toBe(false);
    expect(snap.beat3Converged).toBe(false);
    expect(snap.shiftCount).toBe(0);
    expect(getLatestObjectives().every((o) => !o.done)).toBe(true);
    expect(hud.showToast).toHaveBeenCalled();

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('blocks temporal shift back to 1998 when player overlaps d13_1998_shutter_blocker', () => {
    const { scene, instance, companions } = mountD13();
    const dbg = (instance.getStateSnapshot?.() as { _debug: D13DebugHandle })._debug;

    // Shift to Ruin from safe street position
    dbg.toggleTimeline(new THREE.Vector3(0, 1.65, 14));
    let snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.currentEra).toBe('ruin');

    // Attempt to shift back to 1998 while standing inside d13_1998_shutter_blocker ([0, 0, 8])
    dbg.toggleTimeline(new THREE.Vector3(0, 1.65, 8));
    snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.currentEra).toBe('ruin');
    expect(snap.blockedShiftCount).toBe(1);

    // Move clear of the shutter and shift back to 1998 -> succeeds
    dbg.toggleTimeline(new THREE.Vector3(0, 1.65, 12));
    snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.currentEra).toBe('1998');

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('passes runHeadlessSelfTest with positive shiftCount', () => {
    const { scene, instance, companions } = mountD13();
    const res = instance.runHeadlessSelfTest();
    expect(res.passed).toBe(true);
    const snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.shiftCount as number).toBeGreaterThan(0);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });
});
