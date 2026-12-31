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
import {
  ASSET_REGISTRY_COLUMNS,
  parseAssetRegistryMarkdown,
  validateAssetToolkitParity,
  type ParsedAssetRegistry
} from './asset-registry-parser';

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

function loadAssetRegistry(): ParsedAssetRegistry {
  const markdown = readFileSync(WISHLIST_PATH, 'utf8');
  return parseAssetRegistryMarkdown(markdown);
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

  it('validates docs/ASSET_PRODUCTION_WISHLIST.md schema, procedural builder parity, and detects missing requestedAssets IDs', () => {
    const registry = loadAssetRegistry();
    expect(
      registry.errors,
      `docs/ASSET_PRODUCTION_WISHLIST.md has schema errors:\n${registry.errors
        .map((e) => `L${e.lineNumber} [${e.column ?? 'row'}] (${e.semanticId ?? 'unknown'}): ${e.message}`)
        .join('\n')}`
    ).toEqual([]);

    expect(registry.proceduralRows.length).toBe(13);
    expect(registry.customRows.length).toBeGreaterThanOrEqual(38);
    expect(registry.customIds.has('custom_wind_ribbon_stream')).toBe(true);
    expect(registry.customIds.has('custom_vinyl_sundial')).toBe(true);
    expect(registry.customIds.has('custom_sky_lantern_flock')).toBe(true);

    // Every runtime create* builder on createAssetToolkit(materials) must have a valid markdown registry row
    const toolkit = createAssetToolkit(createMaterialToolkit());
    const parity = validateAssetToolkitParity(registry, toolkit);
    expect(
      parity.missingInRegistry,
      `Undocumented AssetToolkit builders missing from docs/ASSET_PRODUCTION_WISHLIST.md: ${parity.missingInRegistry.join(', ')}`
    ).toEqual([]);
    expect(
      parity.extraInRegistry,
      `Registry lists procedural builders not exported by createAssetToolkit: ${parity.extraInRegistry.join(', ')}`
    ).toEqual([]);

    // Rejects rows missing required fields or violating cell format rules
    const header = `| ${ASSET_REGISTRY_COLUMNS.join(' | ')} |`;
    const sep = `| ${ASSET_REGISTRY_COLUMNS.map(() => ':---').join(' | ')} |`;
    const validRow =
      '| `custom_valid_prop` | 测试道具 | `prop` | `scale?:number` | `1.0 x 1.0 x 1.0` | `toon:wallCream, metal:brass` | 测试用途说明 | `d01_wind_plateau` | `blender_glb` | `low` | `待制作` |';
    const invalidMarkdown = [
      '# Invalid Registry Samples',
      header,
      sep,
      validRow,
      // Missing name
      '| `custom_missing_name` |  | `prop` | `none` | `1.0 x 1.0 x 1.0` | `toon:wallCream` | 测试用途说明 | `d01_wind_plateau` | `blender_glb` | `low` | `待制作` |',
      // Malformed params (prose instead of key:type or none)
      '| `custom_bad_params` | 错误参数 | `prop` | `some free text` | `1.0 x 1.0 x 1.0` | `toon:wallCream` | 测试用途说明 | `d01_wind_plateau` | `blender_glb` | `low` | `待制作` |',
      // Malformed scale (missing depth)
      '| `custom_bad_scale` | 错误尺寸 | `prop` | `none` | `1.0 x 1.0` | `toon:wallCream` | 测试用途说明 | `d01_wind_plateau` | `blender_glb` | `low` | `待制作` |',
      // Malformed materials (prose with spaces)
      '| `custom_bad_materials` | 错误材质 | `prop` | `none` | `parametric` | `cream stone with brass` | 测试用途说明 | `shared` | `blender_glb` | `low` | `待制作` |',
      // Empty usage
      '| `custom_empty_usage` | 缺用途 | `prop` | `none` | `parametric` | `toon:wallCream` | - | `shared` | `blender_glb` | `low` | `待制作` |',
      // Invalid scene ID
      '| `custom_bad_scene` | 错误场景 | `prop` | `none` | `parametric` | `toon:wallCream` | 测试用途说明 | `not_a_diorama` | `blender_glb` | `low` | `待制作` |',
      // Duplicate semantic_id
      '| `custom_valid_prop` | 重复道具 | `prop` | `none` | `1.0 x 1.0 x 1.0` | `toon:wallCream` | 测试用途说明 | `shared` | `blender_glb` | `low` | `待制作` |'
    ].join('\n');

    const badParsed = parseAssetRegistryMarkdown(invalidMarkdown);
    expect(badParsed.errors.some((e) => e.semanticId === 'custom_missing_name' && e.column === 'name')).toBe(true);
    expect(badParsed.errors.some((e) => e.semanticId === 'custom_bad_params' && e.column === 'params')).toBe(true);
    expect(badParsed.errors.some((e) => e.semanticId === 'custom_bad_scale' && e.column === 'scale')).toBe(true);
    expect(badParsed.errors.some((e) => e.semanticId === 'custom_bad_materials' && e.column === 'materials')).toBe(true);
    expect(badParsed.errors.some((e) => e.semanticId === 'custom_empty_usage' && e.column === 'usage')).toBe(true);
    expect(badParsed.errors.some((e) => e.semanticId === 'custom_bad_scene' && e.column === 'scene')).toBe(true);
    expect(badParsed.errors.some((e) => e.semanticId === 'custom_valid_prop' && e.column === 'semantic_id')).toBe(true);

    // Detects undocumented AssetToolkit builder when procedural table omits a runtime method
    const partialRegistry = parseAssetRegistryMarkdown([header, sep, validRow].join('\n'));
    const partialParity = validateAssetToolkitParity(partialRegistry, toolkit);
    expect(partialParity.missingInRegistry).toContain('createTree');
    expect(partialParity.missingInRegistry.length).toBe(13);

    // Fails when a requestedAssets entry is absent from the custom wishlist table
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
    expect(findMissingWishlistAssetIds(missingBlueprint, registry.customIds)).toEqual(['custom_unregistered_prop']);

    // Allows empty or omitted requestedAssets for dioramas using only the 72 standard Godot kit assets
    const standardOnlyBlueprint: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'test_standard_only',
      title: 'Standard Only',
      placements: []
    };
    expect(findMissingWishlistAssetIds(standardOnlyBlueprint, registry.customIds)).toEqual([]);
  });
});

describe('Diorama Lab Registry & Automated Contract Self-Tests', () => {
  const registered = getRegisteredDioramas();
  const assetRegistry = loadAssetRegistry();
  const wishlistIds = assetRegistry.customIds;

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
