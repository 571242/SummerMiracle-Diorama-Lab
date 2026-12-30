import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getRegisteredDioramas } from '../src/dioramas/registry';
import { createAssetToolkit } from '../src/engine/assets';
import {
  auditBlueprint,
  buildFromBlueprint,
  exportBlueprintJson,
  getAllGodotKitFootprints,
  type DioramaBlueprint
} from '../src/engine/blueprint';
import { createCompanionActor } from '../src/engine/companion';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type { DioramaContext, DioramaHudBridge, InteractableSpec, RuntimeState } from '../src/engine/types';

function createMockContext(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  const materials = createMaterialToolkit();
  const assets = createAssetToolkit(materials);
  const interactables = new Map<string, InteractableSpec>();
  const companions: ReturnType<typeof createCompanionActor>[] = [];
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
    requestCustomAsset: (entry) => {
      if (!activeBlueprint) return;
      const list = (activeBlueprint.requestedAssets ??= []);
      if (!list.some((item) => item.semanticId === entry.semanticId)) {
        list.push(entry);
      }
    }
  };

  return {
    ctx,
    interactables,
    companions,
    getTerrainHeight: () => terrainHeight,
    getBlueprint: () => activeBlueprint
  };
}

const WISHLIST_PATH = fileURLToPath(new URL('../docs/ASSET_PRODUCTION_WISHLIST.md', import.meta.url));

function parseWishlistSemanticIds(markdown: string): Set<string> {
  const ids = new Set<string>();
  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('|')) continue;
    const cells = line.split('|');
    if (cells.length < 3) continue;
    const firstCell = cells[1].trim();
    if (!firstCell || /^:?-{3,}:?$/.test(firstCell)) continue;
    const match = firstCell.match(/^`\s*([^`]+?)\s*`$/);
    if (!match) continue;
    const semanticId = match[1].trim();
    if (semanticId && semanticId !== 'semantic_id') {
      ids.add(semanticId);
    }
  }
  return ids;
}

function loadAssetProductionWishlist(): Set<string> {
  const markdown = readFileSync(WISHLIST_PATH, 'utf8');
  return parseWishlistSemanticIds(markdown);
}

function findMissingWishlistAssetIds(blueprint: DioramaBlueprint, wishlistIds: ReadonlySet<string>): string[] {
  const missing: string[] = [];
  for (const entry of blueprint.requestedAssets ?? []) {
    if (!wishlistIds.has(entry.semanticId)) {
      missing.push(entry.semanticId);
    }
  }
  return missing;
}

describe('Godot 72-Kit Footprint & Blueprint Parser', () => {
  it('preserves all 72 real local Godot kit footprints and key spatial anchors untouched', () => {
    const footprints = getAllGodotKitFootprints();
    expect(footprints.length).toBe(72);
    const byId = new Map(footprints.map((f) => [f.id, f]));
    expect(byId.size).toBe(72);
    for (const item of footprints) {
      expect(item.id.length).toBeGreaterThan(2);
      expect(item.size.length).toBe(3);
      expect(item.size.every((n) => Number.isFinite(n) && n >= 0)).toBe(true);
    }
    // Anchor real dimensions from local Godot 4.8 kit manifest so refactors cannot silently drift scale
    expect(byId.get('stair_2m_1m')?.size).toEqual([2, 1, 2]);
    expect(byId.get('ramp_2m_05m')?.size).toEqual([2, 0.5, 2]);
    expect(byId.get('bench_cozy')?.size).toEqual([1.5, 0.93, 0.67]);
  });

  it('rejects empty blueprints, self-supporting floating slabs, duplicate IDs, and undocumented custom assets', () => {
    const emptyReport = auditBlueprint(
      { schemaVersion: '1.0', dioramaId: 'empty', title: 'Empty', placements: [], requestedAssets: [] },
      () => 0
    );
    expect(emptyReport.passed).toBe(false);

    const badBlueprint: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'test_audit',
      title: 'Audit Test',
      placements: [
        { id: 'float_bench', semanticId: 'bench_cozy', position: [0, 3.0, 0] },
        { id: 'self_float_slab', semanticId: 'ramp_2m_05m', role: 'walkable', position: [6, 2.0, 0], sizeOverride: [2, 0.2, 2] },
        { id: 'dup_id', semanticId: 'bench_cozy', position: [2, 0, 0] },
        { id: 'dup_id', semanticId: 'bench_cozy', position: [4, 0, 0] },
        { id: 'mystery_prop', semanticId: 'custom_unlisted_toy', position: [8, 0, 0], sizeOverride: [1, 1, 1] }
      ],
      requestedAssets: []
    };
    const report = auditBlueprint(badBlueprint, () => 0);
    expect(report.passed).toBe(false);
    expect(report.unintendedFloatingIds).toContain('float_bench');
    expect(report.unintendedFloatingIds).toContain('self_float_slab');
    expect(report.duplicateIds).toContain('dup_id');
    expect(report.undocumentedCustomIds).toContain('custom_unlisted_toy');
  });

  it('parses docs/ASSET_PRODUCTION_WISHLIST.md and detects missing requestedAssets IDs', () => {
    const wishlistIds = loadAssetProductionWishlist();
    expect(wishlistIds.has('custom_wind_ribbon_stream')).toBe(true);
    expect(wishlistIds.has('custom_vinyl_sundial')).toBe(true);
    expect(wishlistIds.has('custom_sky_lantern_flock')).toBe(true);

    // Tolerates formatting whitespace and ignores header/separator rows
    const parsed = parseWishlistSemanticIds([
      '# Wishlist',
      '| semantic_id | Diorama |',
      '| :--- | :--- |',
      '|   ` custom_padded_prop `   | `d99_test` |',
      '| plain_non_backticked_row | `d99_test` |'
    ].join('\n'));
    expect(Array.from(parsed)).toEqual(['custom_padded_prop']);

    // Fails when a requestedAssets entry is absent from the wishlist table
    const missingBlueprint: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'test_wishlist',
      title: 'Wishlist Test',
      placements: [],
      requestedAssets: [
        {
          semanticId: 'custom_wind_ribbon_stream',
          name: 'Wind Ribbon',
          category: 'effect',
          approxSizeM: [2.6, 0.06, 0.14],
          purpose: 'Listed asset',
          styleNotes: 'Soft ribbon',
          godotPipelineHint: 'godot_shader_vfx',
          priority: 'high'
        },
        {
          semanticId: 'custom_unregistered_prop',
          name: 'Unregistered Prop',
          category: 'prop',
          approxSizeM: [1, 1, 1],
          purpose: 'Missing from root wishlist',
          styleNotes: 'Test only',
          godotPipelineHint: 'blender_glb',
          priority: 'low'
        }
      ]
    };
    expect(findMissingWishlistAssetIds(missingBlueprint, wishlistIds)).toEqual(['custom_unregistered_prop']);

    // Allows empty or omitted requestedAssets for dioramas using only the 72 standard Godot kit assets
    const standardOnlyBlueprint: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'test_standard_only',
      title: 'Standard Only',
      placements: []
    };
    expect(findMissingWishlistAssetIds(standardOnlyBlueprint, wishlistIds)).toEqual([]);
  });
});

describe('Diorama Lab Registry & Automated Contract Self-Tests', () => {
  const registered = getRegisteredDioramas();
  const wishlistIds = loadAssetProductionWishlist();

  it('auto-discovers at least 2 playable dioramas with unique IDs and retains baseline seeds', () => {
    expect(registered.length).toBeGreaterThanOrEqual(2);
    const ids = registered.map((r) => r.module.meta.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('d01_wind_plateau');
    expect(ids).toContain('d02_mirror_saltlake');
  });

  for (const entry of registered) {
    const { meta } = entry.module;

    describe(`Diorama: ${meta.id} (${meta.title})`, () => {
      it('has valid metadata, gameplay mechanics tags, and a non-empty notes.md design diary', () => {
        expect(meta.id).toMatch(/^d\d+_[a-z0-9_]+$/);
        expect(meta.title.trim().length).toBeGreaterThan(2);
        expect(meta.subtitle.trim().length).toBeGreaterThan(4);
        expect(meta.mechanics.length).toBeGreaterThanOrEqual(1);
        expect(entry.notesMarkdown.trim().length).toBeGreaterThanOrEqual(60);
      });

      it('mounts cleanly, validates blueprint portability and wishlist sync, simulates 90 frames, and passes self-test', () => {
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
        const { ctx, interactables, companions, getTerrainHeight, getBlueprint } = createMockContext(scene, camera);

        const instance = entry.module.create(ctx);

        // Must add actual 3D content to the scene
        let meshCount = 0;
        scene.traverse((o) => {
          if (o instanceof THREE.Mesh) meshCount++;
        });
        expect(meshCount).toBeGreaterThan(3);

        // Mandatory blueprint portability & wishlist sync check (no empty/hollow scenes allowed)
        const bp = getBlueprint() ?? entry.blueprint;
        expect(bp, `Diorama "${meta.id}" must provide a Godot-portable blueprint.json`).toBeDefined();
        const blueprint = bp!;
        expect(blueprint.dioramaId).toBe(meta.id);
        expect(blueprint.placements.length).toBeGreaterThanOrEqual(3);

        const audit = auditBlueprint(blueprint, getTerrainHeight());
        expect(audit.undocumentedCustomIds).toEqual([]);
        expect(audit.unintendedFloatingIds).toEqual([]);
        expect(audit.duplicateIds).toEqual([]);
        expect(audit.invalidPlacementIds).toEqual([]);
        expect(audit.passed).toBe(true);

        const missingWishlistIds = findMissingWishlistAssetIds(blueprint, wishlistIds);
        expect(
          missingWishlistIds,
          `Diorama "${meta.id}" has requestedAssets missing from docs/ASSET_PRODUCTION_WISHLIST.md: ${missingWishlistIds.join(', ')}`
        ).toEqual([]);

        const roundTrip = JSON.parse(exportBlueprintJson(blueprint)) as DioramaBlueprint;
        expect(roundTrip.dioramaId).toBe(meta.id);
        expect(roundTrip.placements.length).toBe(blueprint.placements.length);

        // Simulate 90 frames of runtime updates
        for (let frame = 0; frame < 90; frame++) {
          const dt = 1 / 60;
          const state: RuntimeState = {
            elapsed: frame * dt,
            cameraMode: 'first-person',
            playerPosition: new THREE.Vector3(Math.sin(frame * 0.05) * 4, 1.65, 10 - frame * 0.04),
            playerForward: new THREE.Vector3(0, 0, -1),
            playerSpeed: 3.5,
            idleSeconds: 0
          };
          instance.update(dt, state);
          for (const c of companions) {
            c.update(dt, state);
          }
        }

        // Assert no NaN coordinates leaked into the scene graph
        scene.traverse((o) => {
          expect(Number.isFinite(o.position.x)).toBe(true);
          expect(Number.isFinite(o.position.y)).toBe(true);
          expect(Number.isFinite(o.position.z)).toBe(true);
        });

        // Must expose interactables and mandatory headless gameplay self-test
        expect(interactables.size).toBeGreaterThanOrEqual(1);
        expect(
          typeof instance.runHeadlessSelfTest,
          `Diorama "${meta.id}" must implement runHeadlessSelfTest()`
        ).toBe('function');
        const result = instance.runHeadlessSelfTest();
        expect(result.passed).toBe(true);
        expect(result.steps.length).toBeGreaterThanOrEqual(1);

        instance.dispose();
        for (const c of companions) c.dispose();
        disposeObjectTree(scene);
      });
    });
  }
});
