import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import d03GlassConservatory from '../src/dioramas/d03_glass_conservatory';
import { createAssetToolkit } from '../src/engine/assets';
import { buildFromBlueprint, type DioramaBlueprint } from '../src/engine/blueprint';
import { CollisionWorld } from '../src/engine/collision';
import { createCompanionActor } from '../src/engine/companion';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type { DioramaContext, DioramaHudBridge, InteractableSpec } from '../src/engine/types';

function mountConservatory(withCollision = true) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
  const materials = createMaterialToolkit();
  const assets = createAssetToolkit(materials);
  const interactables = new Map<string, InteractableSpec>();
  const companions: ReturnType<typeof createCompanionActor>[] = [];
  const collision = withCollision ? new CollisionWorld() : undefined;
  let terrainHeight: (x: number, z: number) => number = () => 0;
  let activeBlueprint: DioramaBlueprint | null = null;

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
    applyBlueprint: (blueprint, skipIds = []) => {
      activeBlueprint = blueprint;
      const built = buildFromBlueprint(blueprint, materials, assets, terrainHeight, new Set(skipIds));
      scene.add(built.group);
      return built;
    },
    setBlueprint: (blueprint) => {
      activeBlueprint = blueprint;
    },
    recordPlacement: (placement) => {
      activeBlueprint?.placements.push(placement);
    },
    requestCustomAsset: () => {},
    collision
  };

  const instance = d03GlassConservatory.create(ctx);

  const cleanup = () => {
    instance.dispose();
    for (const c of companions) c.dispose();
    disposeObjectTree(scene);
  };

  return { scene, instance, interactables, collision, cleanup };
}

describe('D03 Glass Conservatory beam occlusion, arched dome ribs, and collision blockers', () => {
  it('clips prism beams at fountain and dome column surfaces and awakens when all three are aligned and clear', () => {
    const { scene, instance, interactables, cleanup } = mountConservatory(true);

    try {
      const initialSnap = instance.getStateSnapshot?.() as {
        awakened: boolean;
        prisms: Array<{
          id: string;
          step: number;
          aligned: boolean;
          occluded: boolean;
          occludedBy: string | null;
          effectiveBeamLength: number;
        }>;
      };

      // prism_coral starts at step 3 aiming straight at the central fountain (0, -2)
      const coralInit = initialSnap.prisms.find((p) => p.id === 'prism_coral')!;
      expect(coralInit.occluded).toBe(true);
      expect(coralInit.occludedBy).toBe('center_fountain');
      expect(coralInit.aligned).toBe(false);
      expect(coralInit.effectiveBeamLength).toBeCloseTo(Math.hypot(4, 4) - 2.55, 2);

      const coralBeam = scene.getObjectByName('beam_prism_coral') as THREE.Mesh;
      expect(coralBeam).toBeDefined();
      expect(coralBeam.scale.y).toBeCloseTo(coralInit.effectiveBeamLength, 2);
      expect(coralBeam.position.z).toBeCloseTo(coralInit.effectiveBeamLength * 0.5, 2);

      // prism_azure starts at step 2 aiming into dome_column_5 at (+3.05, -7.28)
      const azureInit = initialSnap.prisms.find((p) => p.id === 'prism_azure')!;
      expect(azureInit.occluded).toBe(true);
      expect(azureInit.occludedBy).toBe('dome_column_5');
      expect(azureInit.aligned).toBe(false);
      expect(azureInit.effectiveBeamLength).toBeLessThan(3.5);

      // Rotate prism_amber to step 5 (pointing at fountain) and step 7 (pointing at dome_column_1)
      const rotateAmber = interactables.get('prism_amber')!.onInteract;
      for (let i = 0; i < 5; i++) rotateAmber();
      const amberAtFountain = (instance.getStateSnapshot?.() as typeof initialSnap).prisms.find(
        (p) => p.id === 'prism_amber'
      )!;
      expect(amberAtFountain.step).toBe(5);
      expect(amberAtFountain.occluded).toBe(true);
      expect(amberAtFountain.occludedBy).toBe('center_fountain');
      expect(amberAtFountain.aligned).toBe(false);

      rotateAmber(); // step 6
      rotateAmber(); // step 7 -> hits dome_column_1
      const amberAtColumn = (instance.getStateSnapshot?.() as typeof initialSnap).prisms.find(
        (p) => p.id === 'prism_amber'
      )!;
      expect(amberAtColumn.step).toBe(7);
      expect(amberAtColumn.occluded).toBe(true);
      expect(amberAtColumn.occludedBy).toBe('dome_column_1');
      expect(amberAtColumn.aligned).toBe(false);

      // Reset via headless self-test on a fresh instance and verify full awakening
      const fresh = mountConservatory(false);
      try {
        const selfTest = fresh.instance.runHeadlessSelfTest();
        expect(selfTest.passed).toBe(true);
        expect(selfTest.details?.fountainOcclusionVerified).toBe(true);
        expect(selfTest.details?.columnOcclusionVerified).toBe(true);
        expect(selfTest.details?.allUnoccludedFullLength).toBe(true);
        expect(selfTest.details?.awakened).toBe(true);
      } finally {
        fresh.cleanup();
      }
    } finally {
      cleanup();
    }
  });

  it('builds curved arched iron ribs and segmented arched glazing panels instead of a truncated cone shell', () => {
    const { scene, cleanup } = mountConservatory(true);

    try {
      const archedRibs: THREE.Mesh[] = [];
      const glazingPanels: THREE.Mesh[] = [];
      let truncatedConeFound = false;

      scene.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (obj.name.startsWith('dome_arched_rib_')) {
          archedRibs.push(obj);
        } else if (obj.name.startsWith('dome_glazing_panel_')) {
          glazingPanels.push(obj);
        }
        if (obj.geometry instanceof THREE.CylinderGeometry) {
          const p = obj.geometry.parameters;
          if (Math.abs(p.radiusTop - 2.55) < 0.05 && Math.abs(p.radiusBottom - 6.1) < 0.05) {
            truncatedConeFound = true;
          }
        }
      });

      expect(truncatedConeFound).toBe(false);
      expect(archedRibs.length).toBe(6);
      for (const rib of archedRibs) {
        expect(rib.geometry).toBeInstanceOf(THREE.TubeGeometry);
      }
      expect(glazingPanels.length).toBe(6);
      for (const panel of glazingPanels) {
        expect(panel.geometry.getAttribute('position').count).toBeGreaterThan(20);
      }
    } finally {
      cleanup();
    }
  });

  it('registers CollisionWorld blockers for dome columns, central fountain, and prism pedestals', () => {
    const { collision, cleanup } = mountConservatory(true);

    try {
      expect(collision).toBeDefined();
      const counts = collision!.getCounts();
      // 6 dome columns + 1 central fountain + 3 prism pedestals = 10 blockers
      expect(counts.blockers).toBe(10);

      // Walking into central fountain at (0, -2) must collide and push player out
      const fountainHit = collision!.resolveHorizontalBlockers(0, 1.5, 0, -0.2, 0);
      expect(fountainHit.collided).toBe(true);
      expect(fountainHit.hitIds).toContain('d03_center_fountain');

      // Walking into dome column 0 at (+6.1, -2) must collide
      const columnHit = collision!.resolveHorizontalBlockers(5.0, -2, 6.0, -2, 0);
      expect(columnHit.collided).toBe(true);
      expect(columnHit.hitIds).toContain('d03_dome_col_0');

      // Walking into prism_coral pedestal at (-4, 2) must collide
      const pedestalHit = collision!.resolveHorizontalBlockers(-4, 3.2, -4, 2.2, 0);
      expect(pedestalHit.collided).toBe(true);
      expect(pedestalHit.hitIds).toContain('d03_pedestal_prism_coral');

      // South cardinal entrance at (0, 4.1) remains completely clear to walk through
      const entranceClear = collision!.resolveHorizontalBlockers(0, 5.0, 0, 4.1, 0);
      expect(entranceClear.collided).toBe(false);
    } finally {
      cleanup();
    }
  });
});
