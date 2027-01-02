import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import d09FireflyShrineGarden, { type D09DebugHandle } from '../src/dioramas/d09_firefly_shrine_garden';
import { createAssetToolkit } from '../src/engine/assets';
import { auditBlueprint, buildFromBlueprint, type DioramaBlueprint } from '../src/engine/blueprint';
import { CollisionWorld } from '../src/engine/collision';
import { createCompanionActor } from '../src/engine/companion';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type { DioramaContext, InteractableSpec, ObjectiveItem } from '../src/engine/types';

function mountD09() {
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

  const instance = d09FireflyShrineGarden.create(ctx);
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

describe('D09 Firefly Shrine Garden', () => {
  it('starts cicadas ambience on mount, stops on dispose, and passes blueprint audit', () => {
    const { scene, instance, audio, companions, getBlueprint, getTerrainHeight } = mountD09();

    expect(audio.startAmbience).toHaveBeenCalledWith('cicadas');
    const audit = auditBlueprint(getBlueprint(), getTerrainHeight());
    expect(audit.passed).toBe(true);

    instance.dispose();
    expect(audio.stopAmbience).toHaveBeenCalledTimes(1);
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('prevents [E] interactables from bypassing lantern tiers', () => {
    const { scene, instance, hud, interactables, companions, getLatestObjectives } = mountD09();

    for (const spec of interactables.values()) {
      spec.onInteract();
    }

    const snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.tier1Lit).toBe(false);
    expect(snap.tier2Lit).toBe(false);
    expect(snap.tier3Lit).toBe(false);
    expect(snap.chimeCount).toBe(0);
    expect(getLatestObjectives().every((o) => !o.done)).toBe(true);
    expect(hud.showToast).toHaveBeenCalled();

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('enforces spatial chime resonance and runs autonomous companion state transitions', () => {
    const { scene, instance, companions } = mountD09();
    const dbg = (instance.getStateSnapshot?.() as { _debug: D09DebugHandle })._debug;

    // Starts curious at basin/cat
    let snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.autonomousPhase).toBe('basin_cat');
    expect(snap.basinCatInspected).toBe(true);
    expect(snap.companionState).toBe('curious');

    // Command companion to Tier 1 west lantern (-4, 0, 10)
    dbg.commandCompanion();
    for (let i = 0; i < 120; i++) {
      dbg.stepSimulation(1 / 30, new THREE.Vector3(-4, 1.65, 20));
    }

    // Ring chime out of range of Tier 1 east lantern (4, 0, 10) -> rejected
    dbg.ringFireflyChime(new THREE.Vector3(-4, 1.65, 20));
    snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.tier1Lit).toBe(false);
    expect(snap.chimeRejectedCount as number).toBeGreaterThanOrEqual(1);

    // Move near east lantern (4, 1.65, 10) and chime -> succeeds
    dbg.ringFireflyChime(new THREE.Vector3(4, 1.65, 10));
    snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.tier1Lit).toBe(true);
    expect(snap.autonomousPhase).toBe('lead_stairs1');
    expect(snap.companionState).toBe('lead');

    // Keep player far behind -> companion enters waitingForPlayer look-back
    for (let i = 0; i < 30; i++) {
      dbg.stepSimulation(1 / 30, new THREE.Vector3(4, 1.65, 16));
    }
    snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.waitingForPlayer).toBe(true);

    // Follow companion up Stairway 1 to Tier 2 -> companion transitions to curious at ema rack
    for (let i = 0; i < 240; i++) {
      const t = Math.min(1, i / 120);
      const playerPos = new THREE.Vector3(THREE.MathUtils.lerp(0, 2, t), THREE.MathUtils.lerp(1.65, 4.65, t), THREE.MathUtils.lerp(8, -3, t));
      dbg.stepSimulation(1 / 30, playerPos);
    }
    snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.autonomousPhase).toBe('ema_rack');
    expect(snap.emaCuriousTriggered).toBe(true);
    expect(snap.companionState).toBe('curious');

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('passes runHeadlessSelfTest with positive chimeCount', () => {
    const { scene, instance, companions } = mountD09();
    const res = instance.runHeadlessSelfTest();
    expect(res.passed).toBe(true);
    const snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.chimeCount as number).toBeGreaterThan(0);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });
});
