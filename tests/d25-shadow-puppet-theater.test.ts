import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import d25ShadowPuppetTheater, { type D25DebugHandle } from '../src/dioramas/d25_shadow_puppet_theater';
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
import {
  LOFI_SUMMER_PALETTE,
  applyAtmospherePreset,
  createMaterialToolkit,
  disposeObjectTree
} from '../src/engine/palette';
import type {
  CommandTargetSpec,
  CustomActionButton,
  DioramaContext,
  InteractableSpec
} from '../src/engine/types';

function mountD25() {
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

  const audio = {
    playChime: vi.fn(),
    playInteract: vi.fn(),
    playAwakenChord: vi.fn(),
    playShutter: vi.fn(),
    playFootstep: vi.fn(),
    playCommandDispatch: vi.fn(),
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
    registerCommandTarget: (spec) => {
      commandTargets.set(spec.id, spec);
    },
    unregisterCommandTarget: (id) => {
      commandTargets.delete(id);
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
    applyAtmosphere: (mood, options) => applyAtmospherePreset(scene, mood, undefined, options),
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

  const instance = d25ShadowPuppetTheater.create(ctx);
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
    fireActiveTool: (origin?: THREE.Vector3, direction?: THREE.Vector3) =>
      activeToolHandler?.({
        source: 'key',
        origin: origin ?? new THREE.Vector3(0, 1.65, 8),
        direction: direction ?? new THREE.Vector3(0, 0, -1),
        cameraMode: 'first-person',
        locked: false
      }),
    fireCompanionCmd: (targetId?: string) =>
      companionCmdHandler?.({
        origin: new THREE.Vector3(0, 1.65, 6),
        direction: new THREE.Vector3(0, 0, -1),
        hit: null,
        hits: [],
        hitPoint: null,
        hitObject: null,
        cameraMode: 'first-person',
        targetId
      })
  };
}

describe('D25 Shadow Puppet Theater Co-op', () => {
  it('auto-discovers in registry with required tags and prototype status', () => {
    const registered = getRegisteredDioramas();
    const entry = registered.find((d) => d.module.meta.id === 'd25_shadow_puppet_theater');
    expect(entry).toBeDefined();
    expect(entry?.module.meta.status).toBe('prototype');
    expect(entry?.module.meta.tags).toEqual([
      '3D',
      'interior',
      'co-op',
      'theater',
      'shadow-puzzle',
      'expansion-assets'
    ]);
  });

  it('aligns props to verified expansion assets and passes blueprint audit', () => {
    const { scene, instance, companions, getBlueprint, getTerrainHeight } = mountD25();
    const bp = getBlueprint();
    const expansionIds = new Set(getAllGodotExpansionFootprints().map((f) => f.id));

    const usedIds = new Set(bp.placements.map((p) => p.semanticId));
    for (const requiredId of [
      'exp_int_hanging_pendant_lamps',
      'bookcafe_iron_spiral_stair',
      'obs_curved_balcony_rail_4m',
      'puz_bell_rope_pulley_post',
      'ward_folding_lace_privacy_screen',
      'mus_cozy_acoustic_wall_panels'
    ]) {
      expect(expansionIds.has(requiredId)).toBe(true);
      expect(usedIds.has(requiredId)).toBe(true);
    }

    const audit = auditBlueprint(bp, getTerrainHeight());
    expect(audit.passed).toBe(true);
    expect(audit.duplicateIds).toEqual([]);
    expect(audit.undocumentedCustomIds).toEqual([]);
    expect(audit.unintendedFloatingIds).toEqual([]);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('completes headless self-test across spotlight aim, occlusion clearing, bridge collision, and finale', () => {
    const { scene, instance, companions, audio } = mountD25();
    const result = instance.runHeadlessSelfTest();
    expect(result.passed, `D25 self-test failed: ${JSON.stringify(result)}`).toBe(true);
    expect(result.steps.length).toBeGreaterThanOrEqual(4);

    const snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.spot1Aligned).toBe(true);
    expect(snap.puppetStep).toBe(2);
    expect(snap.shadowBridgeSolidified).toBe(true);
    expect(snap.blockingFlatLifted).toBe(true);
    expect(snap.lastSpot2Occluded).toBe(false);
    expect(snap.gelScreenShifted).toBe(true);
    expect(snap.finaleUnlocked).toBe(true);
    expect(audio.playChime).toHaveBeenCalled();
    expect(audio.playAwakenChord).toHaveBeenCalledTimes(1);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('verifies mesh occlusion blocking, companion [F] targets, dynamic bridge collision, and clean disposal', () => {
    const {
      scene,
      instance,
      collision,
      companions,
      interactables,
      commandTargets,
      getTerrainHeight,
      fireActiveTool,
      fireCompanionCmd
    } = mountD25();

    // Command targets for puppet stand and gel screen registered for [F]
    expect(commandTargets.has('d25_cmd_puppet_stand')).toBe(true);
    expect(commandTargets.has('d25_cmd_gel_screen')).toBe(true);

    // Initial state: Spot #2 is occluded by scenic flat and shadow bridge is disabled in collision
    const snap0 = instance.getStateSnapshot?.() as {
      lastSpot2Occluded: boolean;
      shadowBridgeSolidified: boolean;
      _debug: D25DebugHandle;
    };
    expect(snap0.lastSpot2Occluded).toBe(true);
    expect(snap0.shadowBridgeSolidified).toBe(false);
    expect(collision.sampleSupportHeight(0, -1.5, 0.2, 0.5, getTerrainHeight()).height).toBeLessThan(-0.5);

    // Aim spotlight via [Q] and rotate puppet stand twice via [F] -> bridge solidifies
    fireActiveTool();
    fireCompanionCmd('d25_cmd_puppet_stand');
    fireCompanionCmd('d25_cmd_puppet_stand');
    for (let i = 0; i < 30; i++) {
      snap0._debug.stepSimulation(1 / 30);
    }

    const snap1 = instance.getStateSnapshot?.() as { shadowBridgeSolidified: boolean; lastSpot2Occluded: boolean };
    expect(snap1.shadowBridgeSolidified).toBe(true);
    expect(collision.sampleSupportHeight(0, -1.5, 0.2, 0.5, getTerrainHeight()).height).toBeGreaterThanOrEqual(-0.05);
    expect(snap1.lastSpot2Occluded).toBe(true);

    // Lift blocking flat via counterweight rope -> mesh occlusion clears
    snap0._debug.pullCounterweightRope();
    for (let i = 0; i < 45; i++) {
      snap0._debug.stepSimulation(1 / 30);
    }
    const snap2 = instance.getStateSnapshot?.() as { blockingFlatLifted: boolean; lastSpot2Occluded: boolean };
    expect(snap2.blockingFlatLifted).toBe(true);
    expect(snap2.lastSpot2Occluded).toBe(false);

    // Disposal cleanly unregisters interactables, command targets, and removes root group
    instance.dispose();
    expect(interactables.size).toBe(0);
    expect(commandTargets.size).toBe(0);
    expect(scene.getObjectByName('d25_shadow_puppet_theater_root')).toBeUndefined();

    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });
});
