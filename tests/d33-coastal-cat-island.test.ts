import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { getRegisteredDioramas } from '../src/dioramas/registry';
import d33CoastalCatIslandCoop, { type D33DebugHandle } from '../src/dioramas/d33_coastal_cat_island_coop';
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
import type { CustomActionButton, DioramaContext, InteractableSpec } from '../src/engine/types';

function mountD33() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
  const materials = createMaterialToolkit();
  const assets = createAssetToolkit(materials);
  const collision = new CollisionWorld();
  const interactables = new Map<string, InteractableSpec>();
  const companions: ReturnType<typeof createCompanionActor>[] = [];
  let terrainHeight: (x: number, z: number) => number = () => 0;
  let activeBlueprint: DioramaBlueprint | null = null;
  let lastCustomActions: CustomActionButton[] = [];
  let activeToolHandler: ((info: any) => void) | null = null;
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

  const ctx: DioramaContext = {
    scene,
    camera,
    palette: { ...LOFI_SUMMER_PALETTE },
    materials,
    assets,
    audio: {
      playChime: vi.fn(),
      playInteract: vi.fn(),
      playAwakenChord: vi.fn(),
      playShutter: vi.fn(),
      playFootstep: vi.fn(),
      startAmbience: vi.fn(),
      stopAmbience: vi.fn()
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
    onActiveToolUse: (h) => {
      activeToolHandler = h;
      return () => {
        activeToolHandler = null;
      };
    },
    onCompanionCommand: (h) => {
      companionCmdHandler = h;
      return () => {
        companionCmdHandler = null;
      };
    }
  };

  const instance = d33CoastalCatIslandCoop.create(ctx);
  return {
    scene,
    instance,
    companions,
    interactables,
    hud,
    getBlueprint: () => activeBlueprint!,
    getTerrainHeight: () => terrainHeight,
    getCustomActions: () => lastCustomActions,
    fireActiveTool: (origin?: THREE.Vector3, direction?: THREE.Vector3) =>
      activeToolHandler?.({
        source: 'key',
        origin: origin ?? new THREE.Vector3(0, 1.65, 16),
        direction: direction ?? new THREE.Vector3(0, 0, -1),
        cameraMode: 'first-person',
        locked: false
      }),
    fireCompanionCmd: (targetId?: string) =>
      companionCmdHandler?.({
        source: 'key',
        targetId,
        origin: new THREE.Vector3(0, 1.65, 16),
        direction: new THREE.Vector3(0, 0, -1)
      })
  };
}

describe('D33 Coastal Cat Island Herding Co-op', () => {
  it('is auto-discovered by getRegisteredDioramas() with blueprint and notes', () => {
    const all = getRegisteredDioramas();
    const d33 = all.find((entry) => entry.module.meta.id === 'd33_coastal_cat_island_coop');
    expect(d33).toBeDefined();
    expect(d33?.folder).toBe('d33_coastal_cat_island_coop');
    expect(d33?.blueprint?.placements.length).toBeGreaterThanOrEqual(45);
    expect(d33?.notesMarkdown.length).toBeGreaterThan(200);
  });

  it('activates the required previously unused fauna, cozy, and accessory kits and passes blueprint audit', () => {
    const { scene, instance, companions, getBlueprint, getTerrainHeight } = mountD33();
    const bp = getBlueprint();

    // Collect assets used in other dioramas to verify newly activated counts
    const existingUsed = new Set<string>();
    for (const entry of getRegisteredDioramas()) {
      if (entry.module.meta.id === 'd33_coastal_cat_island_coop') continue;
      for (const p of entry.blueprint?.placements ?? []) {
        existingUsed.add(p.semanticId);
      }
    }

    const expansionById = new Map(getAllGodotExpansionFootprints().map((f) => [f.id, f]));
    const d33UniqueIds = new Set(bp.placements.map((p) => p.semanticId));

    // Verify D33's own per-kit adoption directly
    const usedInKit = (kit: string) =>
      Array.from(d33UniqueIds).filter((id) => expansionById.get(id)?.kit === kit);

    expect(usedInKit('kit_fauna_pets_birds').length).toBeGreaterThanOrEqual(10);
    expect(usedInKit('kit_exp_cozy_props').length).toBeGreaterThanOrEqual(8);
    expect(usedInKit('kit_g2_cozy_minigames_props').length).toBeGreaterThanOrEqual(6);

    const d33AccKits = new Set<string>();
    let d33AccCount = 0;
    for (const id of d33UniqueIds) {
      const info = expansionById.get(id);
      if (info && info.kit.startsWith('kit_character_acc')) {
        d33AccKits.add(info.kit);
        d33AccCount++;
      }
    }
    expect(d33AccCount).toBeGreaterThanOrEqual(12);
    expect(d33AccKits.size).toBeGreaterThanOrEqual(5);

    // Verify net-new main delta (PR #70 d11_cliffside_cableway already uses
    // fauna_cat_orange_nap, exp_cozy_coffee_cart, and exp_cozy_flower_wagon)
    const unusedInKit = (kit: string) =>
      Array.from(d33UniqueIds).filter((id) => expansionById.get(id)?.kit === kit && !existingUsed.has(id));

    expect(unusedInKit('kit_fauna_pets_birds').length).toBeGreaterThanOrEqual(9);
    expect(unusedInKit('kit_exp_cozy_props').length).toBeGreaterThanOrEqual(6);
    expect(unusedInKit('kit_g2_cozy_minigames_props').length).toBeGreaterThanOrEqual(6);

    const accKitsActivated = new Set<string>();
    let unusedAccCount = 0;
    for (const id of d33UniqueIds) {
      const info = expansionById.get(id);
      if (info && info.kit.startsWith('kit_character_acc') && !existingUsed.has(id)) {
        accKitsActivated.add(info.kit);
        unusedAccCount++;
      }
    }
    expect(unusedAccCount).toBeGreaterThanOrEqual(12);
    expect(accKitsActivated.size).toBeGreaterThanOrEqual(5);

    const audit = auditBlueprint(bp, getTerrainHeight());
    expect(audit.passed).toBe(true);
    expect(audit.unintendedFloatingIds).toEqual([]);
    expect(audit.duplicateIds).toEqual([]);
    expect(audit.undocumentedCustomIds).toEqual([]);
    expect(audit.invalidPlacementIds).toEqual([]);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('cycles pitch bands (low -> mid -> high -> low) and passes full runHeadlessSelfTest()', () => {
    const { scene, instance, companions, fireActiveTool } = mountD33();
    const snap0 = instance.getStateSnapshot?.() as { activePitch: string; chimeCount: number; _debug: D33DebugHandle };
    const dbg = snap0._debug;

    expect(snap0.activePitch).toBe('low');
    expect(dbg.cyclePitchBand()).toBe('mid');
    expect(dbg.cyclePitchBand()).toBe('high');
    expect(dbg.cyclePitchBand()).toBe('low');

    fireActiveTool();
    const snap1 = instance.getStateSnapshot?.() as { chimeCount: number };
    expect(snap1.chimeCount).toBe(1);

    const result = instance.runHeadlessSelfTest();
    expect(result.passed, result.steps.join('\n')).toBe(true);
    expect(result.steps.every((s) => s.startsWith('PASS:'))).toBe(true);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });
});
