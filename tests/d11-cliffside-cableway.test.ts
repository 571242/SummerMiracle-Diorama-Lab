import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import d11CliffsideCableway, { type D11DebugHandle } from '../src/dioramas/d11_cliffside_cableway';
import { createAssetToolkit } from '../src/engine/assets';
import { auditBlueprint, buildFromBlueprint, type DioramaBlueprint } from '../src/engine/blueprint';
import { CollisionWorld } from '../src/engine/collision';
import { createCompanionActor } from '../src/engine/companion';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type { DioramaContext, InteractableSpec, ObjectiveItem } from '../src/engine/types';

function mountD11() {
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

  const attachToVehicle = vi.fn();
  const detachFromVehicle = vi.fn();

  const ctx: DioramaContext = {
    scene,
    camera,
    palette: { ...LOFI_SUMMER_PALETTE },
    materials,
    assets,
    audio,
    hud,
    attachToVehicle,
    detachFromVehicle,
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

  const instance = d11CliffsideCableway.create(ctx);
  return {
    scene,
    instance,
    audio,
    hud,
    interactables,
    companions,
    attachToVehicle,
    detachFromVehicle,
    getBlueprint: () => activeBlueprint!,
    getTerrainHeight: () => terrainHeight,
    getLatestObjectives: () => latestObjectives
  };
}

describe('D11 Cliffside Cableway', () => {
  it('starts wind ambience on mount, stops on dispose, and passes blueprint audit', () => {
    const { scene, instance, audio, companions, getBlueprint, getTerrainHeight } = mountD11();

    expect(audio.startAmbience).toHaveBeenCalledWith('wind');
    const audit = auditBlueprint(getBlueprint(), getTerrainHeight());
    expect(audit.passed).toBe(true);

    instance.dispose();
    expect(audio.stopAmbience).toHaveBeenCalledTimes(1);
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('prevents [E] interactables from powering cable segments without [F]+[Q], while keeping gondola boarding functional after powering', () => {
    const { scene, instance, hud, interactables, companions, attachToVehicle, getLatestObjectives } = mountD11();

    // Trigger all [E] station interactables before powering
    for (const spec of interactables.values()) {
      spec.onInteract();
    }

    let snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.seg1Powered).toBe(false);
    expect(snap.seg2Powered).toBe(false);
    expect(snap.seg3Powered).toBe(false);
    expect(snap.winchFireCount).toBe(0);
    expect(attachToVehicle).not.toHaveBeenCalled();
    expect(getLatestObjectives().every((o) => !o.done)).toBe(true);
    expect(hud.showToast).toHaveBeenCalled();

    // Power Segment 1 properly via [F] + [Q]
    const dbg = snap._debug as D11DebugHandle;
    dbg.commandCompanion();
    for (let i = 0; i < 260; i++) {
      dbg.stepSimulation(1 / 30, new THREE.Vector3(0, 1.65, 28));
    }

    // Even after companion releases the brake, [E] must not bypass [Q]
    interactables.get('d11_station_seg1_lower')?.onInteract();
    expect((instance.getStateSnapshot?.() as Record<string, unknown>).seg1Powered).toBe(false);

    dbg.fireTensionWinch();
    for (let i = 0; i < 45; i++) {
      dbg.stepSimulation(1 / 30, new THREE.Vector3(0, 1.65, 28));
    }

    snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.seg1Powered).toBe(true);
    expect(snap.seg2Powered).toBe(false);
    expect(snap.seg3Powered).toBe(false);

    // Now [E] on Segment 1 lower station boards the powered gondola
    interactables.get('d11_station_seg1_lower')?.onInteract();
    expect(attachToVehicle).toHaveBeenCalledTimes(1);
    expect((instance.getStateSnapshot?.() as Record<string, unknown>).ridingSegIndex).toBe(0);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('passes runHeadlessSelfTest with positive winchFireCount', () => {
    const { scene, instance, companions } = mountD11();
    const res = instance.runHeadlessSelfTest();
    expect(res.passed).toBe(true);
    const snap = instance.getStateSnapshot?.() as Record<string, unknown>;
    expect(snap.winchFireCount as number).toBeGreaterThan(0);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });
});
