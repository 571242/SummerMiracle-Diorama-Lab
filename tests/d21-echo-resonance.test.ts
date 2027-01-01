import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import d21EchoResonance, { type D21DebugHandle } from '../src/dioramas/d21_echo_resonance';
import { createAssetToolkit } from '../src/engine/assets';
import { auditBlueprint, buildFromBlueprint, getAllGodotExpansionFootprints, type DioramaBlueprint } from '../src/engine/blueprint';
import { CollisionWorld } from '../src/engine/collision';
import { createCompanionActor } from '../src/engine/companion';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type { CustomActionButton, DioramaContext, InteractableSpec } from '../src/engine/types';

function mountD21() {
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
    onCompanionCommand: () => () => {}
  };

  const instance = d21EchoResonance.create(ctx);
  return {
    scene,
    instance,
    collision,
    companions,
    hud,
    getBlueprint: () => activeBlueprint!,
    getTerrainHeight: () => terrainHeight,
    getCustomActions: () => lastCustomActions,
    fireActiveTool: () => activeToolHandler?.({ source: 'key', origin: new THREE.Vector3(0, 1.65, 16), direction: new THREE.Vector3(0, 0, -1), cameraMode: 'first-person', locked: false })
  };
}

describe('D21 Echo-Resonance Co-op (Issue #45)', () => {
  it('uses verified non-custom expansion assets for primary structures and passes blueprint audit', () => {
    const { scene, instance, companions, getBlueprint, getTerrainHeight } = mountD21();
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

  it('toggles Bridge 1 walkable collider on sonar hit, expires after 4.0s, and safely retreats companion if bridge fades mid-crossing', () => {
    const { scene, instance, collision, companions } = mountD21();
    const dbg = (instance.getStateSnapshot?.() as { _debug: D21DebugHandle })._debug;

    // Initially Bridge 1 collider is disabled
    expect(collision.sampleSupportHeight(0, 10, 0.1).supportId).toBeNull();

    // Emit sonar pulse toward Bridge 1
    dbg.setAimOverride(new THREE.Vector3(0, 1.65, 16), new THREE.Vector3(0, 0, -1));
    dbg.emitSonarPulse();
    for (let i = 0; i < 15; i++) dbg.stepSimulation(1 / 30);

    // Bridge 1 should now be materialized with walkable collider enabled
    expect(collision.sampleSupportHeight(0, 10, 0.1).supportId).toBe('d21_walk_bridge1');
    expect((instance.getStateSnapshot?.() as any).bridge1Timer).toBeGreaterThan(2.5);

    // Wait 1.6s before dispatching companion so she is mid-bridge when the 4.0s timer expires
    for (let i = 0; i < 48; i++) dbg.stepSimulation(1 / 30);
    dbg.triggerCompanionCommand();
    for (let i = 0; i < 120; i++) dbg.stepSimulation(1 / 30);

    // Bridge 1 collider should disable on expiry and trigger safe retreat
    const snap = instance.getStateSnapshot?.() as any;
    expect(snap.bridge1Locked).toBe(false);
    expect(collision.sampleSupportHeight(0, 10, 0.1).supportId).toBeNull();
    expect(snap.retreatCount).toBeGreaterThanOrEqual(1);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('completes all 4 co-op beats (sonar bridging, relay anchoring, pitch shift, dual-interval chord finale)', () => {
    const { scene, instance, companions } = mountD21();
    const result = instance.runHeadlessSelfTest();
    expect(result.passed, `D21 self-test failed: ${JSON.stringify(result)}`).toBe(true);

    const snap = instance.getStateSnapshot?.() as any;
    expect(snap.bridge1Locked).toBe(true);
    expect(snap.bridge2Locked).toBe(true);
    expect(snap.currentPitch).toBe('high');
    expect(snap.upperStairsLocked).toBe(true);
    expect(snap.companionAtHarp).toBe(true);
    expect(snap.finaleAwakened).toBe(true);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });

  it('exposes clickable co-op HUD actions without double-firing [Q] or [F]', () => {
    const { scene, instance, companions, getCustomActions, fireActiveTool } = mountD21();
    const sonarBtn = getCustomActions().find((a) => a.id === 'd21_emit_sonar');
    const cmdBtn = getCustomActions().find((a) => a.id === 'd21_command_harmony');
    expect(sonarBtn).toBeDefined();
    expect(sonarBtn?.hotkey).toBeUndefined();
    expect(cmdBtn?.hotkey).toBeUndefined();

    fireActiveTool();
    const snap = instance.getStateSnapshot?.() as any;
    expect(snap.activeToolFireCount).toBe(1);
    expect(snap.pulseEmitCount).toBe(1);

    instance.dispose();
    companions.forEach((c) => c.dispose());
    disposeObjectTree(scene);
  });
});
