import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { findDioramaById } from '../src/dioramas/registry';
import type { D31DebugHandle } from '../src/dioramas/d31_mirror_threshold_coop';
import { createAssetToolkit } from '../src/engine/assets';
import {
  auditBlueprint,
  buildFromBlueprint,
  getAllGodotExpansionFootprints,
  getGodotKitFootprint,
  isWalkthroughArchway,
  registerBlueprintColliders
} from '../src/engine/blueprint';
import { CollisionWorld } from '../src/engine/collision';
import { createCompanionActor } from '../src/engine/companion';
import { DirectionalMirrorPortal } from '../src/engine/coop-mechanics';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type { DioramaContext, DioramaHudBridge, InteractableSpec } from '../src/engine/types';

function createTestContext(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  const materials = createMaterialToolkit();
  const assets = createAssetToolkit(materials);
  const collision = new CollisionWorld();
  const interactables = new Map<string, InteractableSpec>();
  const companions: ReturnType<typeof createCompanionActor>[] = [];
  let terrainHeight: (x: number, z: number) => number = () => 0;

  const hud: DioramaHudBridge = {
    setHint: () => {},
    showToast: () => {},
    setObjectives: () => {},
    setCustomActions: () => {},
    setStatusBadge: () => {},
    setCompanionSpeech: () => {}
  };

  const ctx: DioramaContext = {
    scene,
    camera,
    palette: { ...LOFI_SUMMER_PALETTE },
    materials,
    assets,
    audio: {
      playChime: () => {},
      playInteract: () => {},
      playAwakenChord: () => {},
      playShutter: () => {},
      playFootstep: () => {},
      startAmbience: () => {},
      stopAmbience: () => {}
    },
    hud,
    registerInteractable: (spec) => interactables.set(spec.id, spec),
    unregisterInteractable: (id) => interactables.delete(id),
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
    applyBlueprint: (bp, skipIds = [], options) => {
      const built = buildFromBlueprint(
        bp,
        materials,
        assets,
        terrainHeight,
        new Set(skipIds),
        options ? { ...options, collision } : undefined
      );
      scene.add(built.group);
      return built;
    },
    registerBlueprintColliders: (bp, exclude = []) =>
      registerBlueprintColliders(bp, collision, terrainHeight, new Set(exclude)),
    setBlueprint: () => {},
    recordPlacement: () => {},
    requestCustomAsset: () => {},
    collision
  };

  return { ctx, collision, companions, getTerrainHeight: () => terrainHeight };
}

describe('DirectionalMirrorPortal & Portal Archway Classification', () => {
  it('allows explicit dream portal frame IDs as walkthrough archways while keeping ward_arched_full_length_mirror solid', () => {
    expect(isWalkthroughArchway('exp_dream_mirror_frame_portal', getGodotKitFootprint('exp_dream_mirror_frame_portal'))).toBe(true);
    expect(isWalkthroughArchway('exp_dream_floating_doorway', getGodotKitFootprint('exp_dream_floating_doorway'))).toBe(true);
    expect(isWalkthroughArchway('ward_arched_full_length_mirror', getGodotKitFootprint('ward_arched_full_length_mirror'))).toBe(false);
  });

  it('tracks front/back crossings with hysteresis, ignores outside walk-arounds, and syncs rotated pillar blockers', () => {
    const frame = new THREE.Group();
    frame.position.set(0, 0, 4);
    const collision = new CollisionWorld();

    const portal = new DirectionalMirrorPortal({
      id: 'unit_test',
      frameObject: frame,
      frontRealmId: 'summer',
      backRealmId: 'dream',
      frameWidth: 2.4,
      apertureWidth: 1.8,
      apertureHeight: 2.8,
      frameDepth: 0.6,
      hysteresisM: 0.2,
      cooldownSec: 0.2,
      angularSpeedRad: Math.PI * 2
    });
    portal.attachColliders(collision);

    // Center opening is passable; left & right pillars block
    expect(collision.resolveHorizontalBlockers(0, 5, 0, 4, 0).collided).toBe(false);
    expect(collision.resolveHorizontalBlockers(-1.05, 5, -1.05, 4, 0).collided).toBe(true);
    expect(collision.resolveHorizontalBlockers(1.05, 5, 1.05, 4, 0).collided).toBe(true);

    // 1. Front-face crossing (+Z -> -Z) triggers 'front' -> 'summer'
    expect(portal.evaluateActor('player', new THREE.Vector3(0, 1.6, 5.5), 0.05).crossing).toBeNull();
    // Jitter near plane inside hysteresis band does not flicker
    expect(portal.evaluateActor('player', new THREE.Vector3(0, 1.6, 4.08), 0.05).crossing).toBeNull();
    expect(portal.evaluateActor('player', new THREE.Vector3(0, 1.6, 3.92), 0.05).crossing).toBeNull();
    expect(portal.evaluateActor('player', new THREE.Vector3(0, 1.6, 4.05), 0.05).crossing).toBeNull();
    // Decisive step past -hysteresisM triggers front crossing
    const frontEv = portal.evaluateActor('player', new THREE.Vector3(0, 1.6, 3.6), 0.05).crossing;
    expect(frontEv).not.toBeNull();
    expect(frontEv?.face).toBe('front');
    expect(frontEv?.targetRealmId).toBe('summer');

    // 2. Walk around outside aperture to +Z side: must NOT fire a crossing event
    expect(portal.evaluateActor('player', new THREE.Vector3(3.0, 1.6, 3.5), 0.3).crossing).toBeNull();
    expect(portal.evaluateActor('player', new THREE.Vector3(3.0, 1.6, 4.5), 0.1).crossing).toBeNull();
    expect(portal.evaluateActor('player', new THREE.Vector3(0, 1.6, 5.5), 0.1).crossing).toBeNull();

    // 3. Walk around back to -Z outside, then step through back face (-Z -> +Z) -> 'back' -> 'dream'
    expect(portal.evaluateActor('player', new THREE.Vector3(3.0, 1.6, 4.5), 0.3).crossing).toBeNull();
    expect(portal.evaluateActor('player', new THREE.Vector3(3.0, 1.6, 3.2), 0.1).crossing).toBeNull();
    expect(portal.evaluateActor('player', new THREE.Vector3(0, 1.6, 3.2), 0.1).crossing).toBeNull();
    const backEv = portal.evaluateActor('player', new THREE.Vector3(0, 1.6, 4.4), 0.1).crossing;
    expect(backEv).not.toBeNull();
    expect(backEv?.face).toBe('back');
    expect(backEv?.targetRealmId).toBe('dream');

    // 4. Rotate frame 90 degrees while player stands near threshold: no phantom crossing & pillars rotate
    portal.rotateBy(Math.PI / 2);
    for (let i = 0; i < 20; i++) {
      portal.step(0.05);
      expect(portal.evaluateActor('player', new THREE.Vector3(0.1, 1.6, 4.1), 0.05).crossing).toBeNull();
    }
    const normal = portal.getWorldFrontNormal();
    expect(normal.x).toBeCloseTo(1, 2);
    expect(normal.z).toBeCloseTo(0, 2);

    // Rotated pillars now sit at (0, 0, 4 ± 1.05), while center (0, 0, 4) stays passable
    expect(collision.resolveHorizontalBlockers(0, 4, 0, 4, 0).collided).toBe(false);
    expect(collision.resolveHorizontalBlockers(0, 5.05, 0, 5.05, 0).collided).toBe(true);
    expect(collision.resolveHorizontalBlockers(0, 2.95, 0, 2.95, 0).collided).toBe(true);

    // Clipping planes point cleanly into each target side
    const frontPlane = portal.updateClippingPlane('front');
    const backPlane = portal.updateClippingPlane('back');
    expect(frontPlane.normal.x).toBeCloseTo(-1, 2);
    expect(backPlane.normal.x).toBeCloseTo(1, 2);

    portal.detachColliders(collision);
    expect(collision.getCounts().blockers).toBe(0);
  });
});

describe('D31 Mirror Threshold Co-op (d31_mirror_threshold_coop)', () => {
  it('places all 12 kit_g2_summer_wardrobe_display assets and at least 8 kit_exp_dream_landmarks assets with clean blueprint audit', () => {
    const entry = findDioramaById('d31_mirror_threshold_coop');
    expect(entry).toBeDefined();
    expect(entry?.blueprint).toBeDefined();

    const bp = entry!.blueprint!;
    const placedSemanticIds = new Set(bp.placements.map((p) => p.semanticId));

    const expansion = getAllGodotExpansionFootprints();
    const wardrobeAssets = expansion.filter((i) => i.kit === 'kit_g2_summer_wardrobe_display').map((i) => i.id);
    const dreamAssets = expansion.filter((i) => i.kit === 'kit_exp_dream_landmarks').map((i) => i.id);

    expect(wardrobeAssets.length).toBe(12);
    for (const id of wardrobeAssets) {
      expect(placedSemanticIds.has(id), `Missing wardrobe asset ${id}`).toBe(true);
    }

    const usedDreamCount = dreamAssets.filter((id) => placedSemanticIds.has(id)).length;
    expect(usedDreamCount).toBeGreaterThanOrEqual(8);

    const terrain = (x: number, z: number) => (Math.abs(x) > 18 ? -0.5 : z <= -14 && Math.abs(x) <= 14 ? 3.0 : 0.0);
    const report = auditBlueprint(bp, terrain);
    expect(report.passed).toBe(true);
    expect(report.duplicateIds).toEqual([]);
    expect(report.unintendedFloatingIds).toEqual([]);
    expect(report.narrowPassageWarnings).toEqual([]);
  });

  it('toggles CollisionWorld volumes per realm, completes headless self-test, and disposes portal colliders cleanly', () => {
    const entry = findDioramaById('d31_mirror_threshold_coop')!;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
    const { ctx, collision, companions } = createTestContext(scene, camera);

    const instance = entry.module.create(ctx);
    const snap0 = instance.getStateSnapshot?.() as { activeRealm: string; _debug: D31DebugHandle };
    expect(snap0.activeRealm).toBe('shared');

    const dbg = snap0._debug;
    const dt = 1 / 30;

    // Cross front face -> summer realm active: summer climbable & catwalk enabled, dream updraft disabled
    for (const z of [6.0, 4.5, 4.0, 3.5, 2.5]) {
      dbg.stepSimulation(dt, new THREE.Vector3(0, 1.65, z), new THREE.Vector3(0, 0, -1));
    }
    expect((instance.getStateSnapshot?.() as { activeRealm: string }).activeRealm).toBe('summer');
    expect(collision.findClimbable(-8.0, 0.5, -13.4)).not.toBeNull();
    expect(collision.sampleUpdraft(8.0, 0.5, -11.0).active).toBe(false);

    // Cross back face -> dream realm active: dream updraft enabled, summer climbable disabled
    for (let i = 0; i < 10; i++) {
      dbg.stepSimulation(dt, new THREE.Vector3(0, 1.65, 2.5), new THREE.Vector3(0, 0, 1));
    }
    for (const z of [2.8, 3.6, 4.0, 4.5, 5.5]) {
      dbg.stepSimulation(dt, new THREE.Vector3(0, 1.65, z), new THREE.Vector3(0, 0, 1));
    }
    expect((instance.getStateSnapshot?.() as { activeRealm: string }).activeRealm).toBe('dream');
    expect(collision.sampleUpdraft(8.0, 0.5, -11.0).active).toBe(true);
    expect(collision.findClimbable(-8.0, 0.5, -13.4)).toBeNull();

    // Run full headless self-test
    const selfTest = instance.runHeadlessSelfTest();
    expect(selfTest.passed, JSON.stringify(selfTest)).toBe(true);

    const beforeDisposeBlockers = collision.getCounts().blockers;
    instance.dispose();
    expect(collision.getCounts().blockers).toBeLessThan(beforeDisposeBlockers);

    for (const c of companions) c.dispose();
    disposeObjectTree(scene);
  });
});
