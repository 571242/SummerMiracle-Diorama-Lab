import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import d24CoastalAtelierStargazingCoop, {
  type D24DebugHandle
} from '../src/dioramas/d24_coastal_atelier_stargazing_coop';
import { createAssetToolkit } from '../src/engine/assets';
import {
  auditBlueprint,
  buildFromBlueprint,
  getAllLocalGodotFootprints,
  type DioramaBlueprint
} from '../src/engine/blueprint';
import { CollisionWorld } from '../src/engine/collision';
import { createCompanionActor } from '../src/engine/companion';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type {
  ActiveToolUseInfo,
  CommandTargetSpec,
  CompanionCommandInfo,
  CustomActionButton,
  DioramaContext,
  InteractableSpec,
  VehicleAttachment
} from '../src/engine/types';

function mountD24() {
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
  let activeToolHandler: ((info: ActiveToolUseInfo) => void) | null = null;
  let companionCmdHandler: ((info: CompanionCommandInfo) => void) | null = null;
  let vehicleAttachment: VehicleAttachment | null = null;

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
    },
    registerCommandTarget: (spec) => {
      commandTargets.set(spec.id, spec);
    },
    unregisterCommandTarget: (id) => {
      commandTargets.delete(id);
    },
    setCommandTargetEnabled: (id, enabled) => {
      const s = commandTargets.get(id);
      if (s) s.enabled = enabled;
    },
    getHoveredCommandTarget: () => null,
    attachToVehicle: (attachment) => {
      vehicleAttachment = attachment;
    },
    detachFromVehicle: () => {
      vehicleAttachment = null;
    }
  };

  const instance = d24CoastalAtelierStargazingCoop.create(ctx);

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
    hud,
    cleanup,
    getBlueprint: () => activeBlueprint!,
    getTerrainHeight: () => terrainHeight,
    getCustomActions: () => lastCustomActions,
    getVehicleAttachment: () => vehicleAttachment,
    hasActiveToolHandler: () => activeToolHandler !== null,
    hasCompanionCmdHandler: () => companionCmdHandler !== null,
    fireActiveTool: (origin = new THREE.Vector3(0, 1.45, 19), direction = new THREE.Vector3(0, 0, -1)) =>
      activeToolHandler?.({
        source: 'key',
        origin,
        direction,
        cameraMode: 'first-person',
        locked: false
      }),
    fireCompanionCmd: () =>
      companionCmdHandler?.({
        origin: new THREE.Vector3(0, 1.65, 22),
        direction: new THREE.Vector3(0, 0, -1),
        hit: null,
        hits: [],
        hitPoint: null,
        hitObject: null,
        cameraMode: 'first-person'
      })
  };
}

describe('D24 Coastal Atelier & Stargazing Co-op', () => {
  it('maintains 100% local Godot footprint parity across all 54 placements and passes blueprint audit', () => {
    const { cleanup, getBlueprint, getTerrainHeight } = mountD24();
    try {
      const bp = getBlueprint();
      const localFootprintIds = new Set(getAllLocalGodotFootprints().map((f) => f.id));

      expect(bp.dioramaId).toBe('d24_coastal_atelier_stargazing_coop');
      expect(bp.placements.length).toBe(54);

      const unknownPlacements = bp.placements
        .filter((p) => !localFootprintIds.has(p.semanticId))
        .map((p) => `${p.id}:${p.semanticId}`);
      expect(unknownPlacements).toEqual([]);

      const audit = auditBlueprint(bp, getTerrainHeight());
      expect(audit.passed).toBe(true);
      expect(audit.unintendedFloatingIds).toEqual([]);
      expect(audit.duplicateIds).toEqual([]);
      expect(audit.undocumentedCustomIds).toEqual([]);
      expect(audit.invalidPlacementIds).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it('samples 3-tier coastal villa terrain heights accurately and blocks shoji and Tier 2 gates initially', () => {
    const { collision, cleanup, getTerrainHeight } = mountD24();
    try {
      const h = getTerrainHeight();

      // Tier 1 (Y = 0), Slope 1->2, Tier 2 (Y = 3), Slope 2->3, Tier 3 (Y = 6), and coastal sea (-0.5)
      expect(h(0, 18)).toBeCloseTo(0.0, 2);
      expect(h(0, 6)).toBeCloseTo(1.5, 2);
      expect(h(0, -6)).toBeCloseTo(3.0, 2);
      expect(h(0, -18)).toBeCloseTo(4.5, 2);
      expect(h(0, -29)).toBeCloseTo(6.0, 2);
      expect(h(20, 0)).toBeCloseTo(-0.5, 2);

      // Shoji blocker at z = 14 and Tier 2 gate blocker at z = -14 start enabled
      const shojiHit = collision.resolveHorizontalBlockers(0, 15.0, 0, 14.0, 0.0);
      expect(shojiHit.collided).toBe(true);
      expect(shojiHit.hitIds).toContain('d24_shoji_blocker');

      const tier2GateHit = collision.resolveHorizontalBlockers(0, -13.0, 0, -14.0, 3.0);
      expect(tier2GateHit.collided).toBe(true);
      expect(tier2GateHit.hitIds).toContain('d24_tier2_gate_blocker');
    } finally {
      cleanup();
    }
  });

  it('enforces shoji mesh occlusion and completes all 4 stargazing co-op beats through D24DebugHandle', () => {
    const { instance, collision, cleanup } = mountD24();
    try {
      const dbg = (instance.getStateSnapshot?.() as { _debug: D24DebugHandle })._debug;
      const stepFrames = (count: number, pos: THREE.Vector3) => {
        for (let i = 0; i < count; i++) {
          dbg.stepSimulation(1 / 30, pos, new THREE.Vector3(0, 0, -1));
        }
      };

      // Closed shoji screen must physically occlude the star-lens beam aimed at veranda_prism
      dbg.setAimOverride(new THREE.Vector3(0, 1.45, 19.0), new THREE.Vector3(0, 0, -1));
      dbg.fireStarLens();
      stepFrames(2, new THREE.Vector3(0, 1.65, 19.0));

      let snap = instance.getStateSnapshot?.() as any;
      expect(snap.shojiSlidOpen).toBe(false);
      expect(snap.lastOccludedIds).toContain('veranda_prism');
      expect(snap.beat1Complete).toBe(false);

      // Beat 1: Companion slides shoji open & balances shishi-odoshi, unblocking beam and passage
      dbg.triggerCompanionCommand();
      stepFrames(140, new THREE.Vector3(0, 1.65, 19.0));
      dbg.fireStarLens();
      stepFrames(4, new THREE.Vector3(0, 1.65, 19.0));

      snap = instance.getStateSnapshot?.() as any;
      expect(snap.shojiSlidOpen).toBe(true);
      expect(snap.beat1Complete).toBe(true);
      expect(collision.resolveHorizontalBlockers(0, 15.0, 0, 14.0, 0.0).collided).toBe(false);

      // Beat 2: Companion holds stained-glass easel reflector -> star lens unlocks Tier 2 gate
      dbg.triggerCompanionCommand();
      stepFrames(280, new THREE.Vector3(0, 4.65, 0));
      dbg.setAimOverride(
        new THREE.Vector3(0, 4.65, 0),
        new THREE.Vector3(-4, 3.8, -4).sub(new THREE.Vector3(0, 4.65, 0)).normalize()
      );
      dbg.fireStarLens();
      stepFrames(4, new THREE.Vector3(0, 4.65, 0));

      snap = instance.getStateSnapshot?.() as any;
      expect(snap.companionAtEasel).toBe(true);
      expect(snap.beat2Complete).toBe(true);
      expect(collision.resolveHorizontalBlockers(0, -13.0, 0, -14.0, 3.0).collided).toBe(false);

      // Beat 3: Companion raises stargazing camp pier mirror -> star lens calibrates observatory dome
      dbg.triggerCompanionCommand();
      stepFrames(320, new THREE.Vector3(0, 7.65, -22));
      dbg.setAimOverride(
        new THREE.Vector3(0, 7.65, -22),
        new THREE.Vector3(6, 7.8, -24).sub(new THREE.Vector3(0, 7.65, -22)).normalize()
      );
      dbg.fireStarLens();
      stepFrames(4, new THREE.Vector3(0, 7.65, -22));

      snap = instance.getStateSnapshot?.() as any;
      expect(snap.companionAtCampMirror).toBe(true);
      expect(snap.beat3Complete).toBe(true);

      // Beat 4: Companion aligns bronze globe -> star lens awakens mechanical star projector finale
      dbg.triggerCompanionCommand();
      stepFrames(160, new THREE.Vector3(0, 7.65, -23));
      dbg.setAimOverride(
        new THREE.Vector3(0, 7.65, -23),
        new THREE.Vector3(0, 7.6, -30).sub(new THREE.Vector3(0, 7.65, -23)).normalize()
      );
      dbg.fireStarLens();
      stepFrames(4, new THREE.Vector3(0, 7.65, -23));
      dbg.clearAimOverride();

      snap = instance.getStateSnapshot?.() as any;
      expect(snap.companionAtGlobe).toBe(true);
      expect(snap.finaleAwakened).toBe(true);
      expect(snap.companionState).toBe('celebrate');
    } finally {
      cleanup();
    }
  });

  it('wires native co-op runtime hooks, passes runHeadlessSelfTest(), and unsubscribes on dispose()', () => {
    const {
      instance,
      cleanup,
      fireActiveTool,
      fireCompanionCmd,
      getCustomActions,
      hasActiveToolHandler,
      hasCompanionCmdHandler
    } = mountD24();

    expect(hasActiveToolHandler()).toBe(true);
    expect(hasCompanionCmdHandler()).toBe(true);
    expect(getCustomActions().map((a) => a.id)).toEqual(['d24_star_lens', 'd24_companion_cmd']);

    fireActiveTool();
    fireCompanionCmd();
    const afterHooks = instance.getStateSnapshot?.() as any;
    expect(afterHooks.activeToolFireCount).toBe(1);
    expect(afterHooks.companionCmdCount).toBe(1);

    const selfTest = instance.runHeadlessSelfTest();
    expect(selfTest.passed, `D24 self-test failed: ${JSON.stringify(selfTest)}`).toBe(true);
    expect(selfTest.steps.length).toBeGreaterThanOrEqual(5);

    cleanup();
    expect(hasActiveToolHandler()).toBe(false);
    expect(hasCompanionCmdHandler()).toBe(false);
  });
});
