import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import d23TetherGust, { type D23DebugHandle } from '../src/dioramas/d23_tether_gust';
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
  ActiveToolUseInfo,
  CompanionCommandInfo,
  DioramaContext,
  InteractableSpec
} from '../src/engine/types';

const REQUIRED_HERO_EXPANSION_ASSETS = [
  'summer_beach_parasol_loungers',
  'camp_coastal_kite_reel_rack',
  'exp_cableway_gondola_cabin',
  'exp_cableway_pylon_tower'
] as const;

const REQUIRED_EXPANSION_KITS = [
  'kit_g2_beach_station_summer',
  'kit_g2_stargazing_camp',
  'kit_exp_mechanisms_world'
] as const;

function mountD23() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
  const materials = createMaterialToolkit();
  const assets = createAssetToolkit(materials);
  const collision = new CollisionWorld();
  const interactables = new Map<string, InteractableSpec>();
  const companions: ReturnType<typeof createCompanionActor>[] = [];
  let terrainHeight: (x: number, z: number) => number = () => 0;
  let activeBlueprint: DioramaBlueprint | null = null;
  let toolHandler: ((info: ActiveToolUseInfo) => void) | null = null;
  let companionCmdHandler: ((info: CompanionCommandInfo) => void) | null = null;
  const attachToVehicle = vi.fn();
  const detachFromVehicle = vi.fn();

  const hud = {
    setHint: vi.fn(),
    showToast: vi.fn(),
    setObjectives: vi.fn(),
    setCustomActions: vi.fn(),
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
    attachToVehicle,
    detachFromVehicle,
    onActiveToolUse: (h) => {
      toolHandler = h;
      return () => {
        toolHandler = null;
      };
    },
    onCompanionCommand: (h) => {
      companionCmdHandler = h;
      return () => {
        companionCmdHandler = null;
      };
    }
  };

  const instance = d23TetherGust.create(ctx);
  return {
    scene,
    instance,
    collision,
    companions,
    interactables,
    hud,
    attachToVehicle,
    detachFromVehicle,
    getBlueprint: () => activeBlueprint!,
    getTerrainHeight: () => terrainHeight,
    fireTool: (origin: THREE.Vector3, direction: THREE.Vector3) =>
      toolHandler?.({
        source: 'key',
        origin,
        direction: direction.clone().normalize(),
        cameraMode: 'first-person',
        locked: false
      }),
    fireCompanionCommand: () =>
      companionCmdHandler?.({
        origin: new THREE.Vector3(0, 1.65, 16),
        direction: new THREE.Vector3(0, 0, -1),
        hit: null,
        hits: [],
        hitPoint: null,
        hitObject: null,
        cameraMode: 'first-person'
      })
  };
}

describe('D23 Tether and Gust Co-op Diorama', () => {
  it('activates >= 20 verified expansion placements across all 3 target kits and passes auditBlueprint cleanly', () => {
    const { scene, instance, companions, getBlueprint, getTerrainHeight } = mountD23();
    const bp = getBlueprint();
    const expansionById = new Map(getAllGodotExpansionFootprints().map((f) => [f.id, f]));

    let verifiedExpansionCount = 0;
    const kitsUsed = new Set<string>();
    const placedIds = new Set<string>();

    for (const p of bp.placements) {
      placedIds.add(p.semanticId);
      const fp = expansionById.get(p.semanticId);
      if (fp) {
        verifiedExpansionCount++;
        if (fp.kit) kitsUsed.add(fp.kit);
      }
    }

    expect(verifiedExpansionCount).toBeGreaterThanOrEqual(20);
    for (const kit of REQUIRED_EXPANSION_KITS) {
      expect(kitsUsed.has(kit), `D23 must activate expansion kit ${kit}`).toBe(true);
    }
    for (const heroAsset of REQUIRED_HERO_EXPANSION_ASSETS) {
      expect(placedIds.has(heroAsset), `D23 must place hero asset ${heroAsset}`).toBe(true);
    }

    const audit = auditBlueprint(bp, getTerrainHeight());
    expect(audit.passed, `auditBlueprint failed: ${JSON.stringify(audit)}`).toBe(true);
    expect(audit.unintendedFloatingIds).toEqual([]);
    expect(audit.undocumentedCustomIds).toEqual([]);
    expect(audit.duplicateIds).toEqual([]);
    expect(audit.narrowPassageWarnings).toEqual([]);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('supports aimed [Q] tether hook, [F] companion glide, early counterweight release safe-retreat, and cableway attachToVehicle', () => {
    const { scene, instance, companions, attachToVehicle, fireTool, fireCompanionCommand } = mountD23();
    const dbg = (instance.getStateSnapshot?.() as { _debug: D23DebugHandle })._debug;

    // Beat 1 via aimed [Q] tether hook toward Beat 1 kite reel anchor at [-6, 1.45, 10.2]
    const playerOrigin = new THREE.Vector3(-4, 1.65, 15);
    const dirToReel = new THREE.Vector3(-6, 1.45, 10.2).sub(playerOrigin).normalize();
    fireTool(playerOrigin, dirToReel);
    for (let i = 0; i < 16; i++) dbg.stepSimulation(1 / 20, playerOrigin);
    expect((instance.getStateSnapshot?.() as any).activeUpdraftIds).toContain('d23_updraft_1');

    fireCompanionCommand();
    for (let i = 0; i < 75; i++) dbg.stepSimulation(1 / 20, playerOrigin);
    expect((instance.getStateSnapshot?.() as any).beat1Complete).toBe(true);

    // Beat 2 early release -> safe retreat without soft-lock
    dbg.pullAnchor('beat2_counterweight');
    for (let i = 0; i < 15; i++) dbg.stepSimulation(1 / 20, new THREE.Vector3(-5, 4.65, -3));
    fireCompanionCommand();
    for (let i = 0; i < 10; i++) dbg.stepSimulation(1 / 20, new THREE.Vector3(-5, 4.65, -3));
    dbg.releaseTether();
    for (let i = 0; i < 40; i++) dbg.stepSimulation(1 / 20, new THREE.Vector3(-5, 4.65, -3));
    const snapAfterRetreat = instance.getStateSnapshot?.() as any;
    expect(snapAfterRetreat.retreatCount).toBeGreaterThanOrEqual(1);
    expect(snapAfterRetreat.beat2Complete).toBe(false);
    expect(snapAfterRetreat.glideState).toBe('idle');

    // Beat 2 full hold -> completes and enables Beat 3
    dbg.pullAnchor('beat2_counterweight');
    for (let i = 0; i < 16; i++) dbg.stepSimulation(1 / 20, new THREE.Vector3(-5, 4.65, -3));
    fireCompanionCommand();
    for (let i = 0; i < 80; i++) dbg.stepSimulation(1 / 20, new THREE.Vector3(-5, 4.65, -3));
    expect((instance.getStateSnapshot?.() as any).beat2Complete).toBe(true);

    // Beat 3 paired deflectors (West -> 45, East -> -45)
    dbg.stepDeflector('beat3_vane_west'); // 0 -> 45
    dbg.stepDeflector('beat3_vane_east'); // 0 -> 45
    dbg.stepDeflector('beat3_vane_east'); // 45 -> 90
    dbg.stepDeflector('beat3_vane_east'); // 90 -> -45
    for (let i = 0; i < 5; i++) dbg.stepSimulation(1 / 20, new THREE.Vector3(4, 4.65, -6));
    fireCompanionCommand();
    for (let i = 0; i < 95; i++) dbg.stepSimulation(1 / 20, new THREE.Vector3(4, 4.65, -6));
    expect((instance.getStateSnapshot?.() as any).beat3Complete).toBe(true);

    // Beat 4 cableway gondola ride invokes attachToVehicle & summit beacon awakens celebration
    expect(dbg.boardGondola(true)).toBe(true);
    expect(attachToVehicle).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 70; i++) dbg.stepSimulation(1 / 20, new THREE.Vector3(9, 4.65, -8.5));
    expect(dbg.triggerSummitBeacon()).toBe(true);
    expect((instance.getStateSnapshot?.() as any).beat4Complete).toBe(true);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('completes all 4 co-op beats cleanly in runHeadlessSelfTest()', () => {
    const { scene, instance, companions } = mountD23();
    const res = instance.runHeadlessSelfTest();
    expect(res.passed, `D23 self-test failed: ${JSON.stringify(res)}`).toBe(true);
    expect((instance.getStateSnapshot?.() as any).beat1Complete).toBe(true);
    expect((instance.getStateSnapshot?.() as any).beat2Complete).toBe(true);
    expect((instance.getStateSnapshot?.() as any).beat3Complete).toBe(true);
    expect((instance.getStateSnapshot?.() as any).beat4Complete).toBe(true);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });
});
