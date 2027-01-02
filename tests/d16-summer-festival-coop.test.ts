import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import d16SummerFestivalCoop, { type D16DebugHandle } from '../src/dioramas/d16_summer_festival_coop';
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

function mountD16() {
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

  const instance = d16SummerFestivalCoop.create(ctx);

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
    fireActiveTool: (origin = new THREE.Vector3(0, 1.65, 22), direction = new THREE.Vector3(0, 0, -1)) =>
      activeToolHandler?.({
        source: 'key',
        origin,
        direction,
        cameraMode: 'first-person',
        locked: false
      }),
    fireCompanionCmd: () =>
      companionCmdHandler?.({
        origin: new THREE.Vector3(0, 1.65, 24),
        direction: new THREE.Vector3(0, 0, -1),
        hit: null,
        hits: [],
        hitPoint: null,
        hitObject: null,
        cameraMode: 'first-person'
      })
  };
}

describe('D16 Summer Festival Co-op', () => {
  it('maintains 100% local Godot footprint parity across all 36 placements and passes blueprint audit', () => {
    const { cleanup, getBlueprint, getTerrainHeight } = mountD16();
    try {
      const bp = getBlueprint();
      const localFootprintIds = new Set(getAllLocalGodotFootprints().map((f) => f.id));

      expect(bp.dioramaId).toBe('d16_summer_festival_coop');
      expect(bp.placements.length).toBe(36);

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

  it('samples 3-tier festival terrain heights accurately and blocks tiered gates before beats complete', () => {
    const { collision, cleanup, getTerrainHeight } = mountD16();
    try {
      const h = getTerrainHeight();

      // Tier 1 (Y = 0), Slope 1->2, Tier 2 (Y = 3), Slope 2->3, Tier 3 (Y = 6), and outside flank
      expect(h(0, 22)).toBeCloseTo(0.0, 2);
      expect(h(0, 10)).toBeCloseTo(1.5, 2);
      expect(h(0, -4)).toBeCloseTo(3.0, 2);
      expect(h(0, -18)).toBeCloseTo(4.5, 2);
      expect(h(0, -29)).toBeCloseTo(6.0, 2);
      expect(h(20, -4)).toBeCloseTo(0.0, 2);

      // Gate blockers at z = 14 (Tier 1 -> 2) and z = -14 (Tier 2 -> 3) start enabled
      const gate1Hit = collision.resolveHorizontalBlockers(0, 15.0, 0, 14.0, 0.0);
      expect(gate1Hit.collided).toBe(true);
      expect(gate1Hit.hitIds).toContain('d16_beat1_gate_blocker');

      const gate3Hit = collision.resolveHorizontalBlockers(0, -13.0, 0, -14.0, 3.0);
      expect(gate3Hit.collided).toBe(true);
      expect(gate3Hit.hitIds).toContain('d16_beat3_gate_blocker');
    } finally {
      cleanup();
    }
  });

  it('enforces co-op prerequisite gating and completes all 4 festival beats through D16DebugHandle', () => {
    const { instance, collision, cleanup } = mountD16();
    try {
      const dbg = (instance.getStateSnapshot?.() as { _debug: D16DebugHandle })._debug;
      const stepFrames = (count: number, pos: THREE.Vector3) => {
        for (let i = 0; i < count; i++) {
          dbg.stepSimulation(1 / 30, pos, new THREE.Vector3(0, 0, -1));
        }
      };

      // Firing spark baton at Taiko BEFORE companion arrives must not complete Beat 1
      dbg.setAimOverride(
        new THREE.Vector3(0, 1.65, 22),
        new THREE.Vector3(4, 1.2, 18).sub(new THREE.Vector3(0, 1.65, 22)).normalize()
      );
      dbg.fireSparkBaton();
      stepFrames(4, new THREE.Vector3(0, 1.65, 22));

      let snap = instance.getStateSnapshot?.() as any;
      expect(snap.lastHitIds).toContain('taiko');
      expect(snap.companionAtTaikoLever).toBe(false);
      expect(snap.beat1Complete).toBe(false);

      // Beat 1: Companion rallies to Taiko lever, then spark baton ignites Taiko and opens Gate 1
      dbg.triggerCompanionCommand();
      stepFrames(140, new THREE.Vector3(0, 1.65, 24));
      dbg.fireSparkBaton();
      stepFrames(4, new THREE.Vector3(0, 1.65, 22));

      snap = instance.getStateSnapshot?.() as any;
      expect(snap.companionAtTaikoLever).toBe(true);
      expect(snap.beat1Complete).toBe(true);
      expect(collision.resolveHorizontalBlockers(0, 15.0, 0, 14.0, 0.0).collided).toBe(false);

      // Beat 2: Goldfish pond reflector + spark baton awakens firefly trail
      dbg.triggerCompanionCommand();
      stepFrames(280, new THREE.Vector3(0, 4.65, 2));
      dbg.setAimOverride(
        new THREE.Vector3(0, 4.65, 2),
        new THREE.Vector3(-4.5, 3.8, -2).sub(new THREE.Vector3(0, 4.65, 2)).normalize()
      );
      dbg.fireSparkBaton();
      stepFrames(4, new THREE.Vector3(0, 4.65, 2));

      snap = instance.getStateSnapshot?.() as any;
      expect(snap.companionAtPondMirror).toBe(true);
      expect(snap.beat2Complete).toBe(true);

      // Beat 3: Yatai wind lever + spark baton releases sky lanterns and opens Gate 3
      dbg.triggerCompanionCommand();
      stepFrames(180, new THREE.Vector3(0, 4.65, -4));
      dbg.setAimOverride(
        new THREE.Vector3(0, 4.65, -4),
        new THREE.Vector3(5.5, 4.2, -8).sub(new THREE.Vector3(0, 4.65, -4)).normalize()
      );
      dbg.fireSparkBaton();
      stepFrames(4, new THREE.Vector3(0, 4.65, -4));

      snap = instance.getStateSnapshot?.() as any;
      expect(snap.companionAtYataiLever).toBe(true);
      expect(snap.beat3Complete).toBe(true);
      expect(collision.resolveHorizontalBlockers(0, -13.0, 0, -14.0, 3.0).collided).toBe(false);

      // Beat 4: Bon-dance stage crown + summer fireworks finale
      dbg.triggerCompanionCommand();
      stepFrames(300, new THREE.Vector3(0, 7.65, -22));
      dbg.setAimOverride(
        new THREE.Vector3(0, 7.65, -22),
        new THREE.Vector3(0, 7.8, -28).sub(new THREE.Vector3(0, 7.65, -22)).normalize()
      );
      dbg.fireSparkBaton();
      stepFrames(4, new THREE.Vector3(0, 7.65, -22));
      dbg.clearAimOverride();

      snap = instance.getStateSnapshot?.() as any;
      expect(snap.companionAtBonStage).toBe(true);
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
    } = mountD16();

    expect(hasActiveToolHandler()).toBe(true);
    expect(hasCompanionCmdHandler()).toBe(true);
    expect(getCustomActions().map((a) => a.id)).toEqual(['d16_spark_baton', 'd16_companion_rally']);

    fireActiveTool();
    fireCompanionCmd();
    const afterHooks = instance.getStateSnapshot?.() as any;
    expect(afterHooks.activeToolFireCount).toBe(1);
    expect(afterHooks.companionCmdCount).toBe(1);

    const selfTest = instance.runHeadlessSelfTest();
    expect(selfTest.passed, `D16 self-test failed: ${JSON.stringify(selfTest)}`).toBe(true);
    expect(selfTest.steps.length).toBeGreaterThanOrEqual(4);

    cleanup();
    expect(hasActiveToolHandler()).toBe(false);
    expect(hasCompanionCmdHandler()).toBe(false);
  });
});
