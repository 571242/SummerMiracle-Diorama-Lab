import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import d20ChronoFlashlight, { type D20DebugHandle } from '../src/dioramas/d20_chrono_flashlight';
import { createAssetToolkit } from '../src/engine/assets';
import { auditBlueprint, buildFromBlueprint, getAllGodotExpansionFootprints, type DioramaBlueprint } from '../src/engine/blueprint';
import { CollisionWorld } from '../src/engine/collision';
import { createCompanionActor } from '../src/engine/companion';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type { CustomActionButton, DioramaContext, InteractableSpec } from '../src/engine/types';

function mountD20() {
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
    registerInteractable: (spec) => { interactables.set(spec.id, spec); },
    unregisterInteractable: (id) => { interactables.delete(id); },
    setInteractableEnabled: (id, enabled) => { const s = interactables.get(id); if (s) s.enabled = enabled; },
    setInteractableLabel: (id, label) => { const s = interactables.get(id); if (s) s.label = label; },
    createCompanion: (startPos) => {
      const actor = createCompanionActor(materials, hud, (x, z) => terrainHeight(x, z), startPos);
      scene.add(actor.root);
      companions.push(actor);
      return actor;
    },
    onPhotoTaken: () => () => {},
    setTerrainHeightSampler: (fn) => { terrainHeight = fn; },
    applyBlueprint: (bp, skipIds = [], opts) => {
      activeBlueprint = bp;
      const built = buildFromBlueprint(bp, materials, assets, terrainHeight, new Set(skipIds), opts ? { ...opts, collision } : undefined);
      scene.add(built.group);
      return built;
    },
    setBlueprint: (bp) => { activeBlueprint = bp; },
    recordPlacement: (p) => { activeBlueprint?.placements.push(p); },
    requestCustomAsset: () => {},
    collision,
    onActiveToolUse: (h) => { activeToolHandler = h; return () => { activeToolHandler = null; }; },
    onCompanionCommand: (h) => { companionCmdHandler = h; return () => { companionCmdHandler = null; }; }
  };

  const instance = d20ChronoFlashlight.create(ctx);
  return {
    scene,
    instance,
    collision,
    companions,
    hud,
    getBlueprint: () => activeBlueprint!,
    getTerrainHeight: () => terrainHeight,
    getCustomActions: () => lastCustomActions,
    fireActiveTool: () => activeToolHandler?.({ source: 'key', origin: new THREE.Vector3(0, 1.8, 18), direction: new THREE.Vector3(0, 0, -1), cameraMode: 'first-person', locked: false }),
    fireCompanionCmd: () => companionCmdHandler?.({ origin: new THREE.Vector3(0, 1.8, 18), direction: new THREE.Vector3(0, 0, -1), hit: null, hits: [], hitPoint: null, hitObject: null, cameraMode: 'first-person' })
  };
}

describe('D20 Chrono-Flashlight Co-op (Issue #44)', () => {
  it('uses verified non-custom expansion assets for primary structures and passes blueprint audit', () => {
    const { scene, instance, companions, getBlueprint, getTerrainHeight } = mountD20();
    const bp = getBlueprint();
    const expansionIds = new Set(getAllGodotExpansionFootprints().map((f) => f.id));

    const expansionPlacements = bp.placements.filter((p) => !p.semanticId.startsWith('custom_') && expansionIds.has(p.semanticId));
    expect(expansionPlacements.length).toBeGreaterThanOrEqual(20);

    const audit = auditBlueprint(bp, getTerrainHeight());
    expect(audit.passed).toBe(true);
    expect(audit.unintendedFloatingIds).toEqual([]);
    expect(audit.undocumentedCustomIds).toEqual([]);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('exposes toggleable HUD active state without double-firing [Q] or [F] hotkeys', () => {
    const { scene, instance, companions, getCustomActions, fireActiveTool } = mountD20();
    const initialActions = getCustomActions();
    const flashBtn = initialActions.find((a) => a.id === 'd20_toggle_flashlight');
    const cmdBtn = initialActions.find((a) => a.id === 'd20_command_companion');

    expect(flashBtn).toBeDefined();
    expect(flashBtn?.active).toBe(false);
    expect(flashBtn?.hotkey).toBeUndefined();
    expect(cmdBtn?.hotkey).toBeUndefined();

    // Pressing [Q] via runtime hook fires once and flips active -> true
    fireActiveTool();
    const updatedBtn = getCustomActions().find((a) => a.id === 'd20_toggle_flashlight');
    expect(updatedBtn?.active).toBe(true);
    expect((instance.getStateSnapshot?.() as any).activeToolFireCount).toBe(1);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('completes all 4 co-op beats including cone occlusion, pendulum relay, waterfall freeze, and prism split-beam finale', () => {
    const { scene, instance, companions } = mountD20();
    const result = instance.runHeadlessSelfTest();
    expect(result.details).toBeDefined();
    expect(result.passed, `D20 self-test failed: ${JSON.stringify(result)}`).toBe(true);

    const snap = instance.getStateSnapshot?.() as any;
    expect(snap.gate1Locked).toBe(true);
    expect(snap.ropeBridgeLowered).toBe(true);
    expect(snap.counterweightUnlocked).toBe(true);
    expect(snap.companionAtPrism).toBe(true);
    expect(snap.finaleAwakened).toBe(true);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('triggers safe companion retreat when Beat 1 gate unfreezes prematurely mid-crossing', () => {
    const { scene, instance, companions } = mountD20();
    const snap0 = instance.getStateSnapshot?.() as { _debug: D20DebugHandle };
    const dbg = snap0._debug;

    // Wait for gate1 to open, freeze it, and send companion into the gate gap
    for (let i = 0; i < 60; i++) {
      dbg.stepSimulation(1 / 30);
      if ((instance.getStateSnapshot?.() as any).gate1Frozen === false) {
        dbg.setAimOverride(new THREE.Vector3(0, 1.8, 18), new THREE.Vector3(0, 0, -1));
      }
    }
    dbg.setFlashlightLatched(true);
    dbg.stepSimulation(1 / 30);
    dbg.triggerCompanionCommand();

    // Advance until companion enters the gate gap (z between 10.5 and 13.5), then unfreeze!
    for (let i = 0; i < 80; i++) {
      dbg.stepSimulation(1 / 30);
      const cz = companions[0].root.position.z;
      if (cz < 13.2 && cz > 10.8) {
        dbg.setFlashlightLatched(false);
        break;
      }
    }

    // Step until gate drops below 0.45 and triggers safe retreat
    for (let i = 0; i < 120; i++) {
      dbg.stepSimulation(1 / 30);
    }

    const finalSnap = instance.getStateSnapshot?.() as any;
    expect(finalSnap.retreatCount).toBeGreaterThanOrEqual(1);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });
});
