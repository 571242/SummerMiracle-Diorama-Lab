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
  registerBlueprintColliders,
  type DioramaBlueprint
} from '../src/engine/blueprint';
import { CollisionWorld } from '../src/engine/collision';
import { createCompanionActor } from '../src/engine/companion';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type { DioramaContext, DioramaHudBridge, InteractableSpec, RuntimeState } from '../src/engine/types';

function createMockContext(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  const materials = createMaterialToolkit();
  const assets = createAssetToolkit(materials);
  const interactables = new Map<string, InteractableSpec>();
  const companions: ReturnType<typeof createCompanionActor>[] = [];
  const collision = new CollisionWorld();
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
    applyBlueprint: (blueprint, skipIds = [], options) => {
      activeBlueprint = blueprint;
      const built = buildFromBlueprint(
        blueprint,
        materials,
        assets,
        terrainHeight,
        new Set(skipIds),
        options ? { ...options, collision } : undefined
      );
      scene.add(built.group);
      return built;
    },
    registerBlueprintColliders: (blueprint, excludeCollisionIds = []) =>
      registerBlueprintColliders(blueprint, collision, terrainHeight, new Set(excludeCollisionIds)),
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
    },
    collision
  };

  return {
    ctx,
    interactables,
    companions,
    collision,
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
        const { ctx, interactables, companions, collision, getTerrainHeight, getBlueprint } = createMockContext(scene, camera);

        const instance = entry.module.create(ctx);

        // Must register blueprint-derived collision volumes and keep spawnPosition unblocked
        const counts = collision.getCounts();
        expect(
          counts.walkables + counts.blockers,
          `Diorama "${meta.id}" must register collision volumes with ctx.collision`
        ).toBeGreaterThan(0);

        const spawn = meta.spawnPosition ?? [0, 0, 15];
        const spawnSupport = collision.sampleSupportHeight(spawn[0], spawn[2], spawn[1], 0.85, getTerrainHeight());
        const spawnFeetY = Math.max(spawn[1], spawnSupport.height);
        const spawnRes = collision.resolveHorizontalBlockers(
          spawn[0],
          spawn[2],
          spawn[0],
          spawn[2],
          spawnFeetY
        );
        expect(
          spawnRes.collided,
          `Diorama "${meta.id}" spawnPosition ${JSON.stringify(spawn)} is blocked by: ${spawnRes.hitIds.join(', ')}`
        ).toBe(false);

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

describe('Blueprint Auto-Colliders & Structural Overrides (D08 / D15)', () => {
  it('keeps buildFromBlueprint opt-in by default and maps walkables, blockers, exclusions, and archways when autoCollide is enabled', () => {
    const materials = createMaterialToolkit();
    const assets = createAssetToolkit(materials);
    const bp: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'test_colliders',
      title: 'Collider Test',
      placements: [
        { id: 'slab_1', semanticId: 'paver_2m', position: [0, 0, 0], role: 'walkable' },
        { id: 'stair_1', semanticId: 'stair_2m_1m', position: [0, 0, -4], role: 'walkable' },
        { id: 'ramp_1', semanticId: 'ramp_2m_05m', position: [4, 0, -4], role: 'walkable' },
        { id: 'solid_bench', semanticId: 'bench_cozy', position: [6, 0, 0], role: 'prop' },
        { id: 'excluded_wall', semanticId: 'white_fence_2m', position: [-6, 0, 0], role: 'prop' },
        { id: 'pass_foliage', semanticId: 'wildflower_cluster', position: [2, 0, 4], role: 'foliage' },
        { id: 'pass_effect', semanticId: 'custom_fx', position: [-2, 0, 4], role: 'effect', sizeOverride: [2, 2, 2] },
        { id: 'pass_floating', semanticId: 'bench_cozy', position: [0, 4, 4], floating: true },
        { id: 'pass_low', semanticId: 'custom_mat', position: [4, 0, 4], role: 'prop', sizeOverride: [2, 0.3, 2] },
        { id: 'gate_arch', semanticId: 'arch_frame_2m', position: [0, 0, 8], role: 'prop' }
      ],
      requestedAssets: []
    };

    // Omitting autoCollide registers zero volumes (backward compatible)
    const defaultCollision = new CollisionWorld();
    buildFromBlueprint(bp, materials, assets, () => 0, new Set());
    expect(defaultCollision.getCounts()).toEqual({ walkables: 0, blockers: 0, climbables: 0, updrafts: 0 });

    // Enabling autoCollide registers walkables, solid blockers, and archway side pillars
    const collision = new CollisionWorld();
    buildFromBlueprint(bp, materials, assets, () => 0, new Set(), {
      autoCollide: true,
      excludeCollisionIds: ['excluded_wall'],
      collision
    });

    // Walkables: slab_1 (box), stair_1 (stairs), ramp_1 (ramp)
    expect(collision.getCounts().walkables).toBe(3);
    // Blockers: solid_bench + 2 pillars for gate_arch = 3 (excluded_wall, foliage, effect, floating, low are skipped)
    expect(collision.getCounts().blockers).toBe(3);

    // Stair slopes up along -z from 0 to 1m
    const stairLow = collision.sampleSupportHeight(0, -3.1, 0.1);
    const stairHigh = collision.sampleSupportHeight(0, -4.9, 0.9);
    expect(stairLow.walkable?.kind).toBe('stairs');
    expect(stairHigh.height).toBeGreaterThan(stairLow.height);

    // Solid bench blocks at [6, 0, 0]; excluded_wall does not block at [-6, 0, 0]
    expect(collision.resolveHorizontalBlockers(6, 1, 6, 0, 0).collided).toBe(true);
    expect(collision.resolveHorizontalBlockers(-6, 1, -6, 0, 0).collided).toBe(false);

    // Archway center at [0, 0, 8] is pass-through, while left/right pillars at x ≈ ±0.84 block
    const archCenter = collision.resolveHorizontalBlockers(0, 9, 0, 8, 0);
    expect(archCenter.collided).toBe(false);
    const archLeft = collision.resolveHorizontalBlockers(-0.84, 9, -0.84, 8, 0);
    const archRight = collision.resolveHorizontalBlockers(0.84, 9, 0.84, 8, 0);
    expect(archLeft.collided).toBe(true);
    expect(archRight.collided).toBe(true);
  });

  it('blocks bay window and misaligned bridges in d08_bookshop_observatory until dials align', () => {
    const d08 = getRegisteredDioramas().find((r) => r.module.meta.id === 'd08_bookshop_observatory');
    expect(d08).toBeDefined();

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
    const { ctx, collision, companions } = createMockContext(scene, camera);
    const instance = d08!.module.create(ctx);

    // Bay window glass at x=-1.2, z=2.0 blocks player clipping
    const windowHit = collision.resolveHorizontalBlockers(-1.2, 3.0, -1.2, 2.0, 0);
    expect(windowHit.collided).toBe(true);
    expect(windowHit.hitIds).toContain('d08_bay_window_glass');

    // West wall at x=-5.0, z=6.0 blocks player clipping
    const wallHit = collision.resolveHorizontalBlockers(-4.2, 6.0, -5.0, 6.0, 0);
    expect(wallHit.collided).toBe(true);
    expect(wallHit.hitIds).toContain('d08_wall_west');

    // Balcony doorway center at x=3.0, z=2.0 stays passable
    const doorPass = collision.resolveHorizontalBlockers(3.0, 3.0, 3.0, 2.0, 0);
    expect(doorPass.collided).toBe(false);

    // Before alignment, starbridge gate blocks crossing and starbridge walkable is disabled
    const bridgeBlockedBefore = collision.resolveHorizontalBlockers(0, 0.6, 0, -0.15, 0);
    expect(bridgeBlockedBefore.collided).toBe(true);
    expect(bridgeBlockedBefore.hitIds).toContain('d08_starbridge_gate');
    expect(collision.sampleSupportHeight(0, -3, 0.1).supportId).toBeNull();

    // Run headless self-test to align all 3 dials
    const selfTest = instance.runHeadlessSelfTest();
    expect(selfTest.passed).toBe(true);

    // After alignment, starbridge gate opens and starbridge/astrolabe walkables support the player
    const bridgeBlockedAfter = collision.resolveHorizontalBlockers(0, 0.6, 0, -0.15, 0);
    expect(bridgeBlockedAfter.collided).toBe(false);
    expect(collision.sampleSupportHeight(0, -3, 0.1).supportId).toBe('d08_starbridge_deck');
    expect(collision.sampleSupportHeight(0, -8, 0.1).supportId).toBe('d08_astrolabe_deck');

    instance.dispose();
    for (const c of companions) c.dispose();
    disposeObjectTree(scene);
  });

  it('registers stacked decks, belfry guardrails, and alignment-gated catwalks in d15_clockwork_bell_tower', () => {
    const d15 = getRegisteredDioramas().find((r) => r.module.meta.id === 'd15_clockwork_bell_tower');
    expect(d15).toBeDefined();

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
    const { ctx, collision, companions } = createMockContext(scene, camera);
    const instance = d15!.module.create(ctx);

    // Belfry deck at Y=12m is backed by WalkableVolume entries and protected by edge guardrails
    const belfrySupport = collision.sampleSupportHeight(0, 0, 12.0);
    expect(belfrySupport.height).toBeCloseTo(12.0, 2);
    expect(belfrySupport.supportId).toBeTruthy();
    expect(belfrySupport.walkable).not.toBeNull();

    const belfryEastGuard = collision.resolveHorizontalBlockers(2.4, 0, 3.05, 0, 12.0);
    expect(belfryEastGuard.collided).toBe(true);

    // Before alignment, rotating gear catwalks are disabled and gated
    expect(collision.sampleSupportHeight(8, -3.5, 3.0).supportId).toBeNull();
    expect(collision.resolveHorizontalBlockers(8, 0.8, 8, 0.05, 3.0).collided).toBe(true);

    // Align all 3 gear chambers via headless self-test
    const selfTest = instance.runHeadlessSelfTest();
    expect(selfTest.passed).toBe(true);

    // After alignment, all 3 gear catwalks provide WalkableVolume support at Y=3m, 6m, 9m and gates open
    const catwalk1 = collision.sampleSupportHeight(8, -3.5, 3.0);
    const catwalk2 = collision.sampleSupportHeight(-6, -1.0, 6.0);
    const catwalk3 = collision.sampleSupportHeight(4, 0.5, 9.0);
    expect(catwalk1.supportId).toBe('d15_gear_catwalk_1');
    expect(catwalk1.height).toBeCloseTo(3.0, 2);
    expect(catwalk2.supportId).toBe('d15_gear_catwalk_2');
    expect(catwalk2.height).toBeCloseTo(6.0, 2);
    expect(catwalk3.supportId).toBe('d15_gear_catwalk_3');
    expect(catwalk3.height).toBeCloseTo(9.0, 2);
    expect(collision.resolveHorizontalBlockers(8, 0.8, 8, 0.05, 3.0).collided).toBe(false);

    instance.dispose();
    for (const c of companions) c.dispose();
    disposeObjectTree(scene);
  });
});
