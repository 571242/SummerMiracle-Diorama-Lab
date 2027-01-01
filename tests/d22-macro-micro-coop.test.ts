import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import d22MacroMicroCoop, { type D22DebugHandle } from '../src/dioramas/d22_macro_micro_coop';
import { createAssetToolkit } from '../src/engine/assets';
import {
  auditBlueprint,
  buildFromBlueprint,
  getAllGodotExpansionFootprints,
  type DioramaBlueprint
} from '../src/engine/blueprint';
import { CollisionWorld } from '../src/engine/collision';
import { createCompanionActor } from '../src/engine/companion';
import { CompanionWaypointRouter } from '../src/engine/coop-mechanics';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type {
  CompanionCommandInfo,
  CustomActionButton,
  DioramaContext,
  InteractableSpec,
  RuntimeState
} from '../src/engine/types';

const REQUIRED_ISSUE_46_ASSETS = [
  'cozy_miniature_dollhouse_box',
  'obs_slotted_dome_shell_6m',
  'obs_mechanical_star_projector',
  'obs_giant_brass_refractor',
  'engawa_veranda_bay_4m',
  'engawa_shoji_sliding_wall',
  'atelier_watchmaker_desk_set',
  'atelier_pottery_wheel_clay',
  'puz_constellation_align_ring',
  'puz_windmill_brake_lever'
] as const;

function mountD22() {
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
  let companionCmdHandler: ((info: CompanionCommandInfo) => void) | null = null;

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
    onCompanionCommand: (h) => {
      companionCmdHandler = h;
      return () => {
        companionCmdHandler = null;
      };
    }
  };

  const instance = d22MacroMicroCoop.create(ctx);
  return {
    scene,
    instance,
    collision,
    companions,
    interactables,
    hud,
    getBlueprint: () => activeBlueprint!,
    getTerrainHeight: () => terrainHeight,
    getCustomActions: () => lastCustomActions,
    fireCompanionCommand: () =>
      companionCmdHandler?.({
        origin: new THREE.Vector3(0, 1.65, 10),
        direction: new THREE.Vector3(0, 0, -1),
        hit: null,
        hits: [],
        hitPoint: null,
        hitObject: null,
        cameraMode: 'first-person'
      })
  };
}

describe('D22 Macro-Micro Co-op Puzzle Box (Issue #46)', () => {
  it('places all 10 verified Issue #46 expansion assets in blueprint.json and passes auditBlueprint', () => {
    const { scene, instance, companions, getBlueprint, getTerrainHeight } = mountD22();
    const bp = getBlueprint();
    const expansionIds = new Set(getAllGodotExpansionFootprints().map((f) => f.id));
    const placedIds = new Set(bp.placements.map((p) => p.semanticId));

    for (const requiredId of REQUIRED_ISSUE_46_ASSETS) {
      expect(expansionIds.has(requiredId), `${requiredId} must exist in godot-expansion-footprint.json`).toBe(true);
      expect(placedIds.has(requiredId), `${requiredId} must appear in D22 blueprint.json`).toBe(true);
    }

    const audit = auditBlueprint(bp, getTerrainHeight());
    expect(audit.passed).toBe(true);
    expect(audit.unintendedFloatingIds).toEqual([]);
    expect(audit.undocumentedCustomIds).toEqual([]);
    expect(audit.duplicateIds).toEqual([]);
    expect(audit.narrowPassageWarnings).toEqual([]);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('keeps attached companion aligned to room floor with <0.02m local drift across 90° and 360° ring rotations', () => {
    const { scene, instance, companions } = mountD22();
    const dbg = (instance.getStateSnapshot?.() as { _debug: D22DebugHandle })._debug;

    // Settle initial frame
    for (let i = 0; i < 10; i++) dbg.stepSimulation(1 / 30);
    const localStart = dbg.getCompanionLocalPosition();
    const worldStart = dbg.getCompanionWorldPosition();

    // Rotate 90 degrees (-90 deg from 90 -> 0)
    dbg.rotateOuterRingByDeg(-90);
    for (let i = 0; i < 60; i++) dbg.stepSimulation(1 / 30);

    const localAfter90 = dbg.getCompanionLocalPosition();
    const worldAfter90 = dbg.getCompanionWorldPosition();
    const drift90 = Math.hypot(localAfter90.x - localStart.x, localAfter90.z - localStart.z);
    expect(drift90).toBeLessThan(0.02);
    expect(worldAfter90.distanceTo(worldStart)).toBeGreaterThan(2.0);
    expect(worldAfter90.y).toBeGreaterThanOrEqual(0.3);
    const rot90 = dbg.getCompanionRotation();
    expect(Math.abs(rot90.x)).toBeLessThan(1e-4);
    expect(Math.abs(rot90.z)).toBeLessThan(1e-4);

    // Rotate a full 360 degrees and verify local drift stays < 0.02m and world position returns
    dbg.rotateOuterRingByDeg(360);
    for (let i = 0; i < 150; i++) dbg.stepSimulation(1 / 30);

    const localAfter360 = dbg.getCompanionLocalPosition();
    const worldAfter360 = dbg.getCompanionWorldPosition();
    const drift360 = Math.hypot(localAfter360.x - localAfter90.x, localAfter360.z - localAfter90.z);
    expect(drift360).toBeLessThan(0.02);
    expect(Math.hypot(worldAfter360.x - worldAfter90.x, worldAfter360.z - worldAfter90.z)).toBeLessThan(0.05);
    expect(worldAfter360.y).toBeGreaterThanOrEqual(0.3);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('slides drawer by 2.0m with <0.02m companion local drift, gates portal handoff, and enforces internal-latch interlock', () => {
    const { scene, instance, companions, fireCompanionCommand } = mountD22();
    const dbg = (instance.getStateSnapshot?.() as { _debug: D22DebugHandle })._debug;

    // 1. Misaligned handoff attempt via [F] must be rejected
    expect(dbg.getOuterDrawerAlignment().aligned).toBe(false);
    fireCompanionCommand();
    expect(dbg.getLastHandoff()?.ok).toBe(false);
    expect(dbg.getLastHandoff()?.reason).toBe('portals_misaligned');
    expect(dbg.getAttachedFrameId()).toBe('ring_outer');

    // 2. Align outer ring (0 deg) and extend drawer (2.0m) -> [F] handoff succeeds
    dbg.rotateOuterRingByDeg(-90);
    dbg.setDrawerOffset(2.0);
    for (let i = 0; i < 60; i++) dbg.stepSimulation(1 / 30);
    expect(dbg.getOuterDrawerAlignment().aligned).toBe(true);

    fireCompanionCommand();
    for (let i = 0; i < 60; i++) dbg.stepSimulation(1 / 30);
    expect(dbg.getAttachedFrameId()).toBe('drawer_atelier');

    // 3. Slide drawer back 2.0m and out 2.0m while companion rides inside -> < 0.02m local drift
    const localBeforeSlide = dbg.getCompanionLocalPosition();
    const worldBeforeSlide = dbg.getCompanionWorldPosition();
    dbg.setDrawerOffset(0.0);
    for (let i = 0; i < 45; i++) dbg.stepSimulation(1 / 30);
    const localClosed = dbg.getCompanionLocalPosition();
    const worldClosed = dbg.getCompanionWorldPosition();
    expect(Math.hypot(localClosed.x - localBeforeSlide.x, localClosed.z - localBeforeSlide.z)).toBeLessThan(0.02);
    expect(Math.abs(worldBeforeSlide.x - worldClosed.x - 2.0)).toBeLessThan(0.05);
    expect(worldClosed.y).toBeGreaterThanOrEqual(0.3);

    dbg.setDrawerOffset(2.0);
    for (let i = 0; i < 45; i++) dbg.stepSimulation(1 / 30);

    // 4. Inner ring rotation is locked until louver is open AND companion holds internal latch
    dbg.rotateInnerRingByDeg(180);
    for (let i = 0; i < 30; i++) dbg.stepSimulation(1 / 30);
    expect((instance.getStateSnapshot?.() as any).innerRingAngleDeg).toBe(0);

    dbg.toggleLouver(true);
    fireCompanionCommand(); // Send companion to hold internal latch
    for (let i = 0; i < 50; i++) dbg.stepSimulation(1 / 30);
    expect((instance.getStateSnapshot?.() as any).internalLatchHeld).toBe(true);

    dbg.rotateInnerRingByDeg(180);
    for (let i = 0; i < 60; i++) dbg.stepSimulation(1 / 30);
    expect((instance.getStateSnapshot?.() as any).innerRingAligned).toBe(true);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('completes all 4 Macro-Micro co-op beats via runHeadlessSelfTest', () => {
    const { scene, instance, companions } = mountD22();
    const result = instance.runHeadlessSelfTest();
    expect(result.passed, `D22 self-test failed: ${JSON.stringify(result)}`).toBe(true);

    const snap = instance.getStateSnapshot?.() as any;
    expect(snap.outerAligned).toBe(true);
    expect(snap.drawerExtended).toBe(true);
    expect(snap.companionInDrawer).toBe(true);
    expect(snap.louverOpen).toBe(true);
    expect(snap.innerRingAligned).toBe(true);
    expect(snap.starCoreDelivered).toBe(true);
    expect(snap.companionInInnerRing).toBe(true);
    expect(snap.domeUnlocked).toBe(true);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('preserves world pose on CompanionController attachToFrame/detachFromFrame and supports frame-aware waypoint routing', () => {
    const scene = new THREE.Scene();
    const frameA = new THREE.Group();
    frameA.position.set(4, 1, -2);
    frameA.rotation.y = Math.PI / 2;
    scene.add(frameA);

    const hud = {
      setHint: vi.fn(),
      showToast: vi.fn(),
      setObjectives: vi.fn(),
      setCustomActions: vi.fn(),
      setStatusBadge: vi.fn(),
      setCompanionSpeech: vi.fn()
    };

    const companion = createCompanionActor(createMaterialToolkit(), hud, () => 0, [5, 1, -2]);
    scene.add(companion.root);

    const worldBefore = companion.getWorldPosition!();
    companion.attachToFrame!(frameA, { preserveWorldPose: true, localFloorY: 0, ignoreWorldObstacles: true });
    expect(companion.getAttachedFrame!()).toBe(frameA);

    const worldAfterAttach = companion.getWorldPosition!();
    expect(worldAfterAttach.distanceTo(worldBefore)).toBeLessThan(1e-3);

    // Frame-aware waypoint route in frameA local space
    const router = new CompanionWaypointRouter(companion);
    let arrived = false;
    router.setRoute([
      {
        id: 'local_wp',
        frame: frameA,
        localSpace: true,
        localFloorY: 0,
        position: new THREE.Vector3(0, 0, 1.5),
        onArrive: () => {
          arrived = true;
        }
      }
    ]);

    const runtimeState: RuntimeState = {
      elapsed: 0,
      cameraMode: 'first-person',
      playerPosition: new THREE.Vector3(0, 1.65, 6),
      playerForward: new THREE.Vector3(0, 0, -1),
      playerSpeed: 0,
      idleSeconds: 0
    };
    for (let i = 0; i < 90; i++) {
      runtimeState.elapsed = i / 30;
      companion.update(1 / 30, runtimeState);
      router.update();
    }
    expect(arrived).toBe(true);

    // Detach preserves world pose cleanly
    const worldBeforeDetach = companion.getWorldPosition!();
    companion.detachFromFrame!(scene);
    expect(companion.getAttachedFrame!()).toBeNull();
    expect(companion.root.parent).toBe(scene);
    expect(companion.getWorldPosition!().distanceTo(worldBeforeDetach)).toBeLessThan(1e-3);

    companion.dispose();
    disposeObjectTree(scene);
  });
});
