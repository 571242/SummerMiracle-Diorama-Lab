import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import d26LetterpressPrintshop, { type D26DebugHandle } from '../src/dioramas/d26_letterpress_printshop';
import { getRegisteredDioramas } from '../src/dioramas/registry';
import { createAssetToolkit } from '../src/engine/assets';
import {
  auditBlueprint,
  buildFromBlueprint,
  getAllGodotExpansionFootprints,
  type DioramaBlueprint
} from '../src/engine/blueprint';
import { CollisionWorld } from '../src/engine/collision';
import { createCompanionActor } from '../src/engine/companion';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type {
  CommandTargetSpec,
  CustomActionButton,
  DioramaContext,
  InteractableSpec
} from '../src/engine/types';

function mountD26() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
  const materials = createMaterialToolkit();
  const assets = createAssetToolkit(materials);
  const collision = new CollisionWorld();
  const interactables = new Map<string, InteractableSpec>();
  const commandTargets = new Map<string, CommandTargetSpec>();
  const companions: ReturnType<typeof createCompanionActor>[] = [];
  let terrainHeight: (x: number, z: number) => number = () => 0;
  let activeBlueprint: DioramaBlueprint | null = null;
  let lastCustomActions: CustomActionButton[] = [];
  let companionCmdHandler: ((info: any) => void) | null = null;

  const hud = {
    setHint: vi.fn(),
    showToast: vi.fn(),
    setObjectives: vi.fn(),
    setCustomActions: vi.fn((acts: CustomActionButton[]) => {
      lastCustomActions = acts;
    }),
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
      const actor = createCompanionActor(
        materials,
        hud,
        (x, z) => terrainHeight(x, z),
        startPos,
        {
          sampleSurfaceHeight: (x, z, fromY) =>
            collision.sampleSupportHeight(x, z, fromY, 0.85, terrainHeight).height
        }
      );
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
      const built = buildFromBlueprint(
        bp,
        materials,
        assets,
        terrainHeight,
        new Set(skipIds),
        opts ? { ...opts, collision } : undefined
      );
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
    collision,
    registerCommandTarget: (spec) => {
      commandTargets.set(spec.id, spec);
    },
    unregisterCommandTarget: (id) => {
      commandTargets.delete(id);
    },
    setCommandTargetEnabled: (id, enabled) => {
      const t = commandTargets.get(id);
      if (t) t.enabled = enabled;
    },
    onCompanionCommand: (h) => {
      companionCmdHandler = h;
      return () => {
        companionCmdHandler = null;
      };
    }
  };

  const instance = d26LetterpressPrintshop.create(ctx);
  const getDebug = () => (instance.getStateSnapshot?.()._debug as D26DebugHandle);

  const cleanup = () => {
    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  };

  return {
    scene,
    instance,
    collision,
    companions,
    interactables,
    commandTargets,
    hud,
    audio,
    getBlueprint: () => activeBlueprint!,
    getTerrainHeight: () => terrainHeight,
    getCustomActions: () => lastCustomActions,
    getDebug,
    fireCompanionCmd: (targetId?: string) =>
      companionCmdHandler?.({
        origin: new THREE.Vector3(0, 1.65, 5),
        direction: new THREE.Vector3(0, 0, -1),
        hit: null,
        hits: [],
        hitPoint: null,
        hitObject: null,
        cameraMode: 'first-person',
        targetId: targetId ?? null
      }),
    cleanup
  };
}

describe('D26 Letterpress Printshop & Bookbindery', () => {
  it('auto-discovers d26_letterpress_printshop with required interior tags and raises interior count to 4', () => {
    const registered = getRegisteredDioramas();
    const d26 = registered.find((r) => r.module.meta.id === 'd26_letterpress_printshop');
    expect(d26).toBeDefined();
    expect(d26?.module.meta.tags).toEqual([
      '3D',
      'interior',
      'co-op',
      'workshop',
      'printshop',
      'expansion-assets'
    ]);

    const interiorCount = registered.filter((r) => r.module.meta.tags.includes('interior')).length;
    expect(interiorCount).toBeGreaterThanOrEqual(4);
  });

  it('passes auditBlueprint with verified expansion assets and grounded placements', () => {
    const { getBlueprint, getTerrainHeight, cleanup } = mountD26();
    const bp = getBlueprint();
    const expansionIds = new Set(getAllGodotExpansionFootprints().map((f) => f.id));

    for (const requiredId of [
      'clutter_folded_newspapers_bundle',
      'clutter_indoor_scattered_books',
      'clutter_wooden_apple_crates',
      'acc_hardcover_picture_book',
      'exp_desk_retro_typewriter'
    ]) {
      expect(bp.placements.some((p) => p.semanticId === requiredId)).toBe(true);
    }

    for (const placement of bp.placements) {
      expect(expansionIds.has(placement.semanticId)).toBe(true);
    }

    const audit = auditBlueprint(bp, getTerrainHeight());
    expect(audit.passed).toBe(true);
    expect(audit.unintendedFloatingIds).toEqual([]);
    expect(audit.undocumentedCustomIds).toEqual([]);
    expect(audit.duplicateIds).toEqual([]);

    cleanup();
  });

  it('registers HUD custom actions for motif, chase, and spot-ink selection and plays SynthAudio cues', () => {
    const { instance, audio, getCustomActions, cleanup } = mountD26();

    const motifBtn = getCustomActions().find((a) => a.id === 'd26_action_motif');
    const chaseBtn = getCustomActions().find((a) => a.id === 'd26_action_chase');
    const spotBtn = getCustomActions().find((a) => a.id === 'd26_action_spot_ink');
    const lockBtn = getCustomActions().find((a) => a.id === 'd26_action_lock_chase');

    expect(motifBtn).toBeDefined();
    expect(chaseBtn).toBeDefined();
    expect(spotBtn).toBeDefined();
    expect(lockBtn).toBeDefined();

    motifBtn!.onClick();
    chaseBtn!.onClick();
    spotBtn!.onClick();
    lockBtn!.onClick();

    const snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.motif).toBe('botanical_fern');
    expect(snap.chase).toBe('woodtype_poster');
    expect(snap.spotInk).toBe('leaf_gold');
    expect(snap.chaseLocked).toBe(true);
    expect(audio.playInteract).toHaveBeenCalled();

    cleanup();
  });

  it('drives roller rotation, paper feed, multi-pass CMY+spot overprinting, and safe headless proof rendering from continuous [E] hold', () => {
    const { instance, audio, getDebug, cleanup } = mountD26();
    const debug = getDebug();

    const initialMetrics = debug.getPressMetrics();
    expect(initialMetrics.completedPasses).toBe(0);
    // In Node/Vitest without DOM, CanvasTexture falls back safely without throwing
    expect(initialMetrics.hasCanvasTexture).toBe(false);
    expect(initialMetrics.proofRenderCount).toBe(1);

    let holdSec = 0;
    let sawMidCrankMotion = false;
    for (let i = 0; i < 240 && debug.getPressMetrics().completedPasses < 4; i++) {
      holdSec += 1 / 30;
      debug.stepSimulation(1 / 30, {
        playerPos: new THREE.Vector3(0, 1.65, 2.0),
        isInteractHeld: true,
        interactHoldSeconds: holdSec
      });
      const m = debug.getPressMetrics();
      if (m.rollerAngle > 0.2 && m.paperFeedOffset < 0.65) {
        sawMidCrankMotion = true;
      }
    }

    const finalMetrics = debug.getPressMetrics();
    expect(sawMidCrankMotion).toBe(true);
    expect(finalMetrics.completedPasses).toBe(4);
    expect(finalMetrics.rollerAngle).toBeGreaterThan(5);
    expect(finalMetrics.proofRenderCount).toBeGreaterThanOrEqual(5);
    expect(audio.playChime).toHaveBeenCalledTimes(3);
    expect(audio.playAwakenChord).toHaveBeenCalled();

    const snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.lastProofSignature).toContain('passes=4');

    cleanup();
  });

  it('registers [F] companion command targets for ink-drum swap, mezzanine pulley tension, and shopfront bookbinding', () => {
    const { instance, commandTargets, companions, audio, getDebug, fireCompanionCmd, cleanup } = mountD26();
    const debug = getDebug();

    expect(commandTargets.has('d26_cmd_ink_bench')).toBe(true);
    expect(commandTargets.has('d26_cmd_pulley')).toBe(true);
    expect(commandTargets.has('d26_cmd_bindery')).toBe(true);

    // 1. Ink-drum swap at ink-roller bench
    fireCompanionCmd('d26_cmd_ink_bench');
    for (let i = 0; i < 120; i++) debug.stepSimulation(1 / 30);
    expect((instance.getStateSnapshot?.() as Record<string, unknown>).drumSwapsCompleted).toBeGreaterThanOrEqual(1);

    // 2. Mezzanine drying-line pulley tension (companion climbs stairs to Y = 3.0m)
    fireCompanionCmd('d26_cmd_pulley');
    for (let i = 0; i < 280; i++) debug.stepSimulation(1 / 30);
    expect((instance.getStateSnapshot?.() as Record<string, unknown>).pulleyTensioned).toBe(true);
    expect(companions[0].root.position.y).toBeGreaterThanOrEqual(2.8);

    // 3. Bookbinding cured broadsheets to shopfront display
    fireCompanionCmd('d26_cmd_bindery');
    for (let i = 0; i < 280; i++) debug.stepSimulation(1 / 30);
    expect((instance.getStateSnapshot?.() as Record<string, unknown>).boundBooksCount).toBeGreaterThanOrEqual(1);
    expect(audio.playAwakenChord).toHaveBeenCalled();

    cleanup();
  });

  it('registers ground floor, walkable staircase, mezzanine deck, and perimeter wall blockers in CollisionWorld and disposes cleanly', () => {
    const { instance, collision, commandTargets, interactables, getTerrainHeight, getCustomActions, cleanup } =
      mountD26();

    // Ground floor support
    const groundSupport = collision.sampleSupportHeight(0, 6.5, 0, 0.85, getTerrainHeight());
    expect(groundSupport.height).toBeCloseTo(0, 2);

    // Staircase climbs smoothly from Y=0 (z=0) to Y=3.0 (z=-5.4) along X=7.9
    const stairBottom = collision.sampleSupportHeight(7.9, -0.2, 0.1, 0.85, getTerrainHeight());
    const stairMid = collision.sampleSupportHeight(7.9, -2.7, 1.4, 0.85, getTerrainHeight());
    const stairTop = collision.sampleSupportHeight(7.9, -5.2, 2.8, 0.85, getTerrainHeight());
    expect(stairBottom.height).toBeGreaterThanOrEqual(0);
    expect(stairMid.height).toBeGreaterThan(1.2);
    expect(stairMid.height).toBeLessThan(1.8);
    expect(stairTop.height).toBeGreaterThan(2.6);

    // Mezzanine deck support at Y=3.0m
    const mezzSupport = collision.sampleSupportHeight(1.5, -7.2, 3.0, 0.85, getTerrainHeight());
    expect(mezzSupport.height).toBeCloseTo(3.0, 2);

    // Ground floor beneath mezzanine stays at Y=0 (doesn't snap up to 3.0m ceiling)
    const underMezz = collision.sampleSupportHeight(1.5, -7.2, 0.0, 0.85, getTerrainHeight());
    expect(underMezz.height).toBeCloseTo(0.0, 2);

    // Perimeter walls block clipping on all four sides
    expect(collision.resolveHorizontalBlockers(0, -9.5, 0, -10.1, 0).collided).toBe(true);
    expect(collision.resolveHorizontalBlockers(0, 9.5, 0, 10.1, 0).collided).toBe(true);
    expect(collision.resolveHorizontalBlockers(-9.5, 0, -10.1, 0, 0).collided).toBe(true);
    expect(collision.resolveHorizontalBlockers(9.5, 0, 10.1, 0, 0).collided).toBe(true);

    // Headless self-test passes end-to-end
    const selfTest = instance.runHeadlessSelfTest();
    expect(selfTest.passed).toBe(true);

    // Continuing to hold [E] after reaching 4/4 passes must not reset progress
    const dbg = (instance.getStateSnapshot?.() as { _debug: D26DebugHandle })._debug;
    expect((instance.getStateSnapshot?.() as Record<string, unknown>).completedPasses).toBe(4);
    for (let i = 0; i < 60; i++) {
      dbg.stepSimulation(1 / 30, { isInteractHeld: true, interactHoldSeconds: 3.0 + i / 30 });
    }
    expect((instance.getStateSnapshot?.() as Record<string, unknown>).completedPasses).toBe(4);

    // Disposal unregisters targets, interactables, and clears custom actions
    cleanup();
    expect(commandTargets.size).toBe(0);
    expect(interactables.size).toBe(0);
    expect(getCustomActions()).toEqual([]);
  });
});
