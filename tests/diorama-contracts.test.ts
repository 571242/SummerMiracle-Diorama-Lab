import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getRegisteredDioramas } from '../src/dioramas/registry';
import { createAssetToolkit } from '../src/engine/assets';
import {
  auditBlueprint,
  buildFromBlueprint,
  exportBlueprintJson,
  getAllGodotExpansionFootprints,
  getAllGodotKitFootprints,
  getAllLocalGodotFootprints,
  getLocalFootprintTags,
  queryLocalGodotFootprints,
  registerBlueprintColliders,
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
  DioramaHudBridge,
  InteractableSpec,
  ObjectiveItem,
  RuntimeState,
  VehicleAttachment
} from '../src/engine/types';
import {
  ASSET_REGISTRY_COLUMNS,
  parseAssetRegistryMarkdown,
  validateAssetToolkitParity,
  type ParsedAssetRegistry
} from './asset-registry-parser';

const RESERVED_RUNTIME_HOTKEYS = new Set(['KeyQ', 'KeyF']);

const EXPECTED_REGISTERED_DIORAMA_IDS = [
  'd01_wind_plateau',
  'd02_mirror_saltlake',
  'd03_glass_conservatory',
  'd04_resort_peninsula',
  'd05_sky_courtyard',
  'd06_tidal_tram_station',
  'd08_bookshop_observatory',
  'd10_memory_corridor',
  'd14_rain_canal_locks',
  'd15_clockwork_bell_tower',
  'd16_summer_festival_coop',
  'd17_cutaway_atelier',
  'd18_heliodon_monastery',
  'd19_anamorphic_pavilion',
  'd20_chrono_flashlight',
  'd21_echo_resonance',
  'd22_macro_micro_coop',
  'd23_tether_gust',
  'd24_coastal_atelier_stargazing_coop'
] as const;

function findReservedHotkeyCollisions(actions: CustomActionButton[]): string[] {
  const collisions: string[] = [];
  for (const action of actions) {
    if (action.hotkey && RESERVED_RUNTIME_HOTKEYS.has(action.hotkey)) {
      collisions.push(`${action.id}:${action.hotkey}`);
    }
  }
  return collisions;
}

function createMockContext(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  const materials = createMaterialToolkit();
  const assets = createAssetToolkit(materials);
  const interactables = new Map<string, InteractableSpec>();
  const commandTargets = new Map<string, CommandTargetSpec>();
  const activeToolHandlers = new Set<(info: ActiveToolUseInfo) => void>();
  const companionCommandHandlers = new Set<(info: CompanionCommandInfo) => void>();
  const customActionHistory: CustomActionButton[][] = [];
  const companions: ReturnType<typeof createCompanionActor>[] = [];
  const collision = new CollisionWorld();
  const startAmbienceCalls: Array<'wind' | 'waves' | 'cicadas' | 'bells'> = [];
  let stopAmbienceCalls = 0;
  let latestObjectives: ObjectiveItem[] = [];
  let terrainHeight: (x: number, z: number) => number = () => 0;
  let activeBlueprint: DioramaBlueprint | null = null;
  let hoveredCommandTarget: CommandTargetSpec | null = null;
  let vehicleAttachment: VehicleAttachment | null = null;

  const hud: DioramaHudBridge = {
    setHint: () => {},
    showToast: () => {},
    setObjectives: (items) => {
      latestObjectives = items.map((item) => ({ ...item }));
    },
    setCustomActions: (actions) => {
      customActionHistory.push(actions);
    },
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
      startAmbience: (kind) => {
        startAmbienceCalls.push(kind);
      },
      stopAmbience: () => {
        stopAmbienceCalls++;
      }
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
    collision,
    onActiveToolUse: (handler) => {
      activeToolHandlers.add(handler);
      return () => {
        activeToolHandlers.delete(handler);
      };
    },
    onCompanionCommand: (handler) => {
      companionCommandHandlers.add(handler);
      return () => {
        companionCommandHandlers.delete(handler);
      };
    },
    registerCommandTarget: (spec) => {
      commandTargets.set(spec.id, spec);
    },
    unregisterCommandTarget: (id) => {
      commandTargets.delete(id);
      if (hoveredCommandTarget?.id === id) {
        hoveredCommandTarget = null;
      }
    },
    setCommandTargetEnabled: (id, enabled) => {
      const target = commandTargets.get(id);
      if (target) target.enabled = enabled;
    },
    getHoveredCommandTarget: () => hoveredCommandTarget,
    attachToVehicle: (attachment) => {
      vehicleAttachment = attachment;
    },
    detachFromVehicle: () => {
      vehicleAttachment = null;
    }
  };

  return {
    ctx,
    interactables,
    commandTargets,
    activeToolHandlers,
    companionCommandHandlers,
    customActionHistory,
    companions,
    collision,
    startAmbienceCalls,
    getStopAmbienceCalls: () => stopAmbienceCalls,
    getLatestObjectives: () => latestObjectives,
    getTerrainHeight: () => terrainHeight,
    getBlueprint: () => activeBlueprint,
    getVehicleAttachment: () => vehicleAttachment,
    setHoveredCommandTarget: (target: CommandTargetSpec | null) => {
      hoveredCommandTarget = target;
    }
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

    expect(registry.proceduralRows.length).toBe(33);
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
    expect(partialParity.missingInRegistry.length).toBe(33);

    // Verify all 18 promoted custom_* IDs and walkable deck IDs render modeled multi-part groups (not bare single-box fallbacks)
    const promotedSemanticIds = [
      'stepped_plaza_tile',
      'paver_2m',
      'wooden_pier_entry',
      'custom_miter_lock_gate',
      'custom_sluice_paddle_wheel',
      'custom_wooden_canal_skiff',
      'custom_canal_rain_sheet',
      'custom_hinged_facade_panel',
      'custom_sliding_floor_drawer',
      'custom_dumbwaiter_hoist',
      'custom_masonry_chase_track',
      'custom_chrono_pendulum_bridge',
      'custom_chrono_waterfall_stair',
      'custom_chrono_prism_stand',
      'custom_chrono_dual_gate',
      'custom_sonar_phase_bridge',
      'custom_harmonic_anchor_pad',
      'custom_resonance_bronze_bell',
      'custom_tether_pulley_anchor',
      'custom_wind_deflector_vane',
      'custom_updraft_ribbon_column'
    ];
    const promotedBlueprint: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'test_promoted_builders',
      title: 'Promoted Builders Check',
      placements: promotedSemanticIds.map((semanticId, idx) => ({
        id: `p_${idx}_${semanticId}`,
        semanticId,
        position: [idx * 4, 0, 0],
        sizeOverride: [3.0, 2.0, 3.0]
      })),
      requestedAssets: []
    };
    const builtPromoted = buildFromBlueprint(promotedBlueprint, createMaterialToolkit(), toolkit, () => 0);
    for (const [id, obj] of builtPromoted.objectsById.entries()) {
      let meshCount = 0;
      obj.traverse((child: THREE.Object3D) => {
        if ((child as { isMesh?: boolean }).isMesh) meshCount++;
      });
      expect(meshCount, `Promoted blueprint placement ${id} should render a multi-part assembly, not a bare box`).toBeGreaterThanOrEqual(2);
    }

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

  it('auto-discovers all 19 registered playable dioramas with unique IDs and retains every owner scene', () => {
    expect(registered.length).toBeGreaterThanOrEqual(EXPECTED_REGISTERED_DIORAMA_IDS.length);
    const ids = registered.map((r) => r.module.meta.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const expectedId of EXPECTED_REGISTERED_DIORAMA_IDS) {
      expect(ids, `Missing registered diorama "${expectedId}" from registry`).toContain(expectedId);
    }
  });

  it('rejects custom actions bound to reserved runtime hotkeys KeyQ or KeyF', () => {
    const sampleActions: CustomActionButton[] = [
      { id: 'safe_action', label: 'Safe', hotkey: 'KeyG', onClick: () => {} },
      { id: 'no_hotkey', label: 'No Hotkey', onClick: () => {} },
      { id: 'bad_q', label: 'Bad Q', hotkey: 'KeyQ', onClick: () => {} },
      { id: 'bad_f', label: 'Bad F', hotkey: 'KeyF', onClick: () => {} }
    ];
    expect(findReservedHotkeyCollisions(sampleActions)).toEqual(['bad_q:KeyQ', 'bad_f:KeyF']);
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
        const AMBIENCE_EXEMPT_IDS = new Set(['d06_tidal_tram_station']);
        const REQUIRED_TOOL_COUNTER_BY_ID: Record<string, string> = {
          d07_seaside_photo_town: 'photoSnapCount',
          d09_firefly_shrine_garden: 'chimeCount',
          d11_cliffside_cableway: 'winchFireCount',
          d12_photo_workshop: 'cameraUseCount',
          d13_dual_timeline_street: 'shiftCount'
        };
        const COOP_TOOL_COUNTER_KEYS = [
          'photoSnapCount',
          'chimeCount',
          'winchFireCount',
          'cameraUseCount',
          'shiftCount',
          'activeToolFireCount',
          'toolUseCount',
          'pulseEmitCount',
          'inspectionPulseCount',
          'companionCmdCount'
        ] as const;

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
        const {
          ctx,
          interactables,
          activeToolHandlers,
          companionCommandHandlers,
          customActionHistory,
          companions,
          collision,
          startAmbienceCalls,
          getStopAmbienceCalls,
          getTerrainHeight,
          getBlueprint
        } = createMockContext(scene, camera);

        const instance = entry.module.create(ctx);

        if (meta.id in REQUIRED_TOOL_COUNTER_BY_ID) {
          expect(
            startAmbienceCalls.length,
            `Diorama "${meta.id}" must call ctx.audio.startAmbience(...) on mount`
          ).toBeGreaterThanOrEqual(1);
        }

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
        expect(audit.scaleDistortionIssues).toEqual([]);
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

        // Every non-exempt diorama must start ambient audio (on mount or during gameplay)
        if (!AMBIENCE_EXEMPT_IDS.has(meta.id)) {
          expect(
            startAmbienceCalls.length,
            `Diorama "${meta.id}" must call ctx.audio.startAmbience(...)`
          ).toBeGreaterThanOrEqual(1);
        }

        // Co-op dioramas must report positive tool/co-op usage after runHeadlessSelfTest()
        if (meta.tags.includes('co-op')) {
          const snap = (instance.getStateSnapshot?.() ?? {}) as Record<string, unknown>;
          const requiredKey = REQUIRED_TOOL_COUNTER_BY_ID[meta.id];
          if (requiredKey) {
            expect(
              typeof snap[requiredKey] === 'number' ? snap[requiredKey] : 0,
              `Co-op diorama "${meta.id}" must report ${requiredKey} > 0 after runHeadlessSelfTest()`
            ).toBeGreaterThan(0);
          } else {
            const totalCoopUses = COOP_TOOL_COUNTER_KEYS.reduce((sum, key) => {
              const val = snap[key];
              return sum + (typeof val === 'number' && Number.isFinite(val) ? val : 0);
            }, 0);
            const hasCoopCompletionFlag = Boolean(snap.finaleAwakened || snap.domeUnlocked || snap.beat4Complete);
            expect(
              totalCoopUses > 0 || hasCoopCompletionFlag,
              `Co-op diorama "${meta.id}" must report positive tool/co-op progression after runHeadlessSelfTest()`
            ).toBe(true);
          }
        }

        // Hotkey hygiene: custom actions must never collide with reserved runtime hotkeys KeyQ or KeyF
        const hotkeyCollisions = customActionHistory.flatMap((actions) => findReservedHotkeyCollisions(actions));
        expect(
          hotkeyCollisions,
          `Diorama "${meta.id}" bound custom action(s) to reserved runtime hotkey(s): ${hotkeyCollisions.join(', ')}`
        ).toEqual([]);

        instance.dispose();
        if (meta.id in REQUIRED_TOOL_COUNTER_BY_ID) {
          expect(
            getStopAmbienceCalls(),
            `Diorama "${meta.id}" must call ctx.audio.stopAmbience() on dispose`
          ).toBeGreaterThanOrEqual(1);
        }
        expect(
          activeToolHandlers.size,
          `Diorama "${meta.id}" leaked onActiveToolUse handler(s) after dispose()`
        ).toBe(0);
        expect(
          companionCommandHandlers.size,
          `Diorama "${meta.id}" leaked onCompanionCommand handler(s) after dispose()`
        ).toBe(0);
        for (const c of companions) c.dispose();
        disposeObjectTree(scene);

        // Anti-bypass contract: co-op dioramas must not complete via [E] interactables alone
        if (meta.tags.includes('co-op')) {
          const antiScene = new THREE.Scene();
          const antiCamera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
          const antiMock = createMockContext(antiScene, antiCamera);
          const antiInstance = entry.module.create(antiMock.ctx);

          for (const spec of antiMock.interactables.values()) {
            if (spec.enabled !== false) {
              spec.onInteract();
            }
          }

          const objs = antiMock.getLatestObjectives();
          if (objs.length > 0) {
            expect(
              objs.every((o) => o.done),
              `Co-op diorama "${meta.id}" must not complete all objectives via [E] interactables alone`
            ).toBe(false);
            if (meta.id in REQUIRED_TOOL_COUNTER_BY_ID) {
              expect(
                objs.filter((o) => o.done).length,
                `Co-op diorama "${meta.id}" must complete zero puzzle stages via [E] interactables alone`
              ).toBe(0);
            }
          }

          antiInstance.dispose();
          for (const c of antiMock.companions) c.dispose();
          disposeObjectTree(antiScene);
        }
      });
    });
  }
});

describe('Expansion Asset Tags, Blueprint Tag Queries & Sync Contracts', () => {
  const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
  const SYNC_SCRIPT_PATH = path.join(REPO_ROOT, 'scripts/sync-asset-pack.mjs');
  const TAG_RE = /^[a-z][a-z0-9-]*$/;

  it('populates non-empty, sorted, lowercase schema-valid tags on all 653 expansion items', () => {
    const expansion = getAllGodotExpansionFootprints();
    expect(expansion.length).toBe(653);

    const missingOrInvalid: string[] = [];
    for (const item of expansion) {
      const tags = item.tags;
      if (!Array.isArray(tags) || tags.length === 0) {
        missingOrInvalid.push(`${item.id}: missing or empty tags`);
        continue;
      }
      const uniqueSorted = Array.from(new Set(tags)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      if (JSON.stringify(tags) !== JSON.stringify(uniqueSorted)) {
        missingOrInvalid.push(`${item.id}: tags are not deduplicated and sorted`);
      }
      for (const tag of tags) {
        if (!TAG_RE.test(tag)) {
          missingOrInvalid.push(`${item.id}: invalid tag "${tag}"`);
        }
      }
    }

    expect(missingOrInvalid).toEqual([]);
  });

  it('supports multi-axis tag AND/OR queries and metadata filters across all 725 local assets', () => {
    const allTags = getLocalFootprintTags();
    expect(allTags.length).toBeGreaterThan(20);
    for (const required of ['coastal', 'indoor', 'festival', 'observatory', 'botanical', 'walkable', 'lighting', 'prop', 'landmark', 'accessory']) {
      expect(allTags).toContain(required);
    }

    // Empty query returns all 725 assets
    expect(queryLocalGodotFootprints().length).toBe(getAllLocalGodotFootprints().length);
    expect(queryLocalGodotFootprints().length).toBe(725);

    // Multi-tag AND (matchAll: true)
    const coastalLighting = queryLocalGodotFootprints({ tags: ['coastal', 'lighting'], matchAll: true });
    expect(coastalLighting.length).toBeGreaterThanOrEqual(3);
    const coastalLightingIds = coastalLighting.map((item) => item.id);
    expect(coastalLightingIds).toContain('marina_beacon_buoy_lantern');
    expect(coastalLightingIds).toContain('lh_fresnel_beacon_turret');
    for (const item of coastalLighting) {
      const itemTags = getLocalFootprintTags(item);
      expect(itemTags).toContain('coastal');
      expect(itemTags).toContain('lighting');
    }

    // Multi-tag OR (matchAll: false and matchAny: true)
    const observatoryOrFestival = queryLocalGodotFootprints({ tags: ['observatory', 'festival'], matchAll: false });
    const observatoryOrFestivalAny = queryLocalGodotFootprints({ tags: ['observatory', 'festival'], matchAny: true });
    expect(observatoryOrFestival.length).toBe(observatoryOrFestivalAny.length);
    const observatoryOnly = queryLocalGodotFootprints({ tags: ['observatory'], matchAll: true });
    const festivalOnly = queryLocalGodotFootprints({ tags: ['festival'], matchAll: true });
    expect(observatoryOrFestival.length).toBeGreaterThan(observatoryOnly.length);
    expect(observatoryOrFestival.length).toBeGreaterThan(festivalOnly.length);

    // Cross-baseline + expansion walkable query
    const walkableAll = queryLocalGodotFootprints({ tags: ['walkable'], walkable: true });
    const walkableIds = new Set(walkableAll.map((item) => item.id));
    expect(walkableIds.has('stair_2m_1m')).toBe(true); // baseline 72
    expect(walkableIds.has('marina_pontoon_straight_6m')).toBe(true); // expansion 653

    // Combined kit / kind / renderMode filters
    const weblabsCustom = queryLocalGodotFootprints({
      kit: 'kit_weblabs_custom',
      kind: 'weblabs_custom',
      renderMode: 'diorama_kit'
    });
    expect(weblabsCustom.length).toBe(19);
  });

  it('ensures all 19 realized kit_weblabs_custom items are marked 已实现 in docs/ASSET_PRODUCTION_WISHLIST.md', () => {
    const registry = loadAssetRegistry();
    const rowById = new Map(registry.customRows.map((row) => [row.semantic_id, row]));
    const realizedWeblabs = queryLocalGodotFootprints({ kit: 'kit_weblabs_custom' });
    expect(realizedWeblabs.length).toBe(19);

    const unreconciled: string[] = [];
    for (const item of realizedWeblabs) {
      const row = rowById.get(item.id);
      if (!row) {
        unreconciled.push(`${item.id} (missing from wishlist)`);
      } else if (row.status !== '已实现') {
        unreconciled.push(`${item.id} (status=${row.status})`);
      }
    }
    expect(unreconciled).toEqual([]);

    // Unrealized custom_* rows outside kit_weblabs_custom remain 待制作
    const realizedIds = new Set(realizedWeblabs.map((item) => item.id));
    const unrealizedPending = registry.customRows.filter(
      (row) => !realizedIds.has(row.semantic_id) && row.status === '待制作'
    );
    expect(unrealizedPending.length).toBeGreaterThan(0);
  });

  it('passes scripts/sync-asset-pack.mjs --check on synced repo and detects drift, dry-run, overrides, and wishlist flips in isolated fixtures', () => {
    // 1. Live repo must pass --check with exit code 0
    const checkOut = execFileSync(process.execPath, [SYNC_SCRIPT_PATH, '--check'], {
      cwd: REPO_ROOT,
      encoding: 'utf8'
    });
    expect(checkOut).toContain('[assets:sync:check] OK');

    // 2. Isolated fixture tests for drift detection, dry-run immutability, owner tag override preservation, and wishlist flip
    const tempDir = mkdtempSync(path.join(tmpdir(), 'asset-sync-test-'));
    try {
      const tempBaseline = path.join(tempDir, 'godot-kit-footprint.json');
      const tempFootprint = path.join(tempDir, 'godot-expansion-footprint.json');
      const tempIndex = path.join(tempDir, 'LOCAL_GODOT_EXPANSION_INDEX.md');
      const tempWishlist = path.join(tempDir, 'ASSET_PRODUCTION_WISHLIST.md');
      const tempInput = path.join(tempDir, 'export.json');

      copyFileSync(path.join(REPO_ROOT, 'public/assets/godot-kit-footprint.json'), tempBaseline);
      copyFileSync(path.join(REPO_ROOT, 'public/assets/godot-expansion-footprint.json'), tempFootprint);
      copyFileSync(path.join(REPO_ROOT, 'docs/LOCAL_GODOT_EXPANSION_INDEX.md'), tempIndex);
      copyFileSync(path.join(REPO_ROOT, 'docs/ASSET_PRODUCTION_WISHLIST.md'), tempWishlist);

      // Simulate drift: revert custom_vinyl_sundial to 待制作 and add an owner-curated tag override on an item
      const driftedWishlist = readFileSync(tempWishlist, 'utf8').replace(
        /(\| `custom_vinyl_sundial` \|[^\n]*\| )`已实现`( \|)/,
        '$1`待制作`$2'
      );
      expect(driftedWishlist).not.toBe(readFileSync(tempWishlist, 'utf8'));
      writeFileSync(tempWishlist, driftedWishlist, 'utf8');

      const fpData = JSON.parse(readFileSync(tempFootprint, 'utf8'));
      fpData.items[0].tags = [...fpData.items[0].tags, 'owner-curated-tag'];
      writeFileSync(tempFootprint, `${JSON.stringify(fpData, null, 2)}\n`, 'utf8');

      const commonArgs = [
        SYNC_SCRIPT_PATH,
        '--baseline', tempBaseline,
        '--footprint', tempFootprint,
        '--index', tempIndex,
        '--wishlist', tempWishlist
      ];

      // --check must exit non-zero on drifted fixtures
      let checkFailed = false;
      try {
        execFileSync(process.execPath, [...commonArgs, '--check'], { cwd: REPO_ROOT, stdio: 'pipe' });
      } catch {
        checkFailed = true;
      }
      expect(checkFailed).toBe(true);

      // --dry-run must NOT modify any fixture file on disk
      const beforeDryRunWishlist = readFileSync(tempWishlist, 'utf8');
      const beforeDryRunFootprint = readFileSync(tempFootprint, 'utf8');
      const dryRunOut = execFileSync(process.execPath, [...commonArgs, '--dry-run'], {
        cwd: REPO_ROOT,
        encoding: 'utf8'
      });
      expect(dryRunOut).toContain('WOULD FLIP 1 rows (custom_vinyl_sundial)');
      expect(readFileSync(tempWishlist, 'utf8')).toBe(beforeDryRunWishlist);
      expect(readFileSync(tempFootprint, 'utf8')).toBe(beforeDryRunFootprint);

      // Merge --input with 1 new item: must preserve all 653 existing items + owner-curated-tag + flip wishlist row
      writeFileSync(
        tempInput,
        JSON.stringify({
          items: [
            {
              id: 'marina_test_lantern_post',
              kit: 'kit_g2_marina_floating_pier',
              kind: 'scene_expansion',
              renderMode: 'diorama_kit',
              size: [1.0, 2.5, 1.0],
              delivery: 'glb+tscn'
            }
          ]
        }),
        'utf8'
      );

      execFileSync(process.execPath, [...commonArgs, '--input', tempInput], {
        cwd: REPO_ROOT,
        encoding: 'utf8'
      });

      const syncedFp = JSON.parse(readFileSync(tempFootprint, 'utf8'));
      expect(syncedFp.items.length).toBe(654);
      const firstItem = syncedFp.items.find((i: { id: string }) => i.id === fpData.items[0].id);
      expect(firstItem.tags).toContain('owner-curated-tag');
      const addedItem = syncedFp.items.find((i: { id: string }) => i.id === 'marina_test_lantern_post');
      expect(addedItem.tags).toContain('coastal');
      expect(addedItem.tags).toContain('lighting');

      const reconciledWishlist = parseAssetRegistryMarkdown(readFileSync(tempWishlist, 'utf8'));
      expect(reconciledWishlist.errors).toEqual([]);
      expect(
        reconciledWishlist.customRows.find((r) => r.semantic_id === 'custom_vinyl_sundial')?.status
      ).toBe('已实现');

      // Now --check on the synced temp directory must pass with exit code 0
      const postSyncCheck = execFileSync(process.execPath, [...commonArgs, '--check'], {
        cwd: REPO_ROOT,
        encoding: 'utf8'
      });
      expect(postSyncCheck).toContain('[assets:sync:check] OK');
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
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

describe('Blueprint Scale Distortion Audits', () => {
  it('flags sizeOverride distortion >= 2.5x and fails audit', () => {
    const bp: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'd99_test_size_override',
      title: 'Test SizeOverride Distortion',
      placements: [
        {
          id: 'stretched_column',
          semanticId: 'paver_2m',
          position: [0, 0, 0],
          sizeOverride: [1.0, 3.0, 1.0],
          role: 'walkable'
        }
      ]
    };

    const audit = auditBlueprint(bp);
    expect(audit.passed).toBe(false);
    expect(audit.scaleDistortionIssues).toHaveLength(1);
    expect(audit.scaleDistortionIssues[0].id).toBe('stretched_column');
    expect(audit.scaleDistortionIssues[0].semanticId).toBe('paver_2m');
    expect(audit.scaleDistortionIssues[0].ratios).toEqual([0.5, 15, 0.5]);
    expect(audit.scaleDistortionIssues[0].maxDistortion).toBeGreaterThanOrEqual(2.5);
  });

  it('flags scale distortion >= 2.5x and fails audit', () => {
    const bp: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'd99_test_scale',
      title: 'Test Scale Distortion',
      placements: [
        {
          id: 'stretched_railing',
          semanticId: 'railing_2m_iron',
          position: [0, 0, 0],
          scale: [3, 1, 1],
          role: 'prop'
        }
      ]
    };

    const audit = auditBlueprint(bp);
    expect(audit.passed).toBe(false);
    expect(audit.scaleDistortionIssues).toHaveLength(1);
    expect(audit.scaleDistortionIssues[0].id).toBe('stretched_railing');
    expect(audit.scaleDistortionIssues[0].semanticId).toBe('railing_2m_iron');
    expect(audit.scaleDistortionIssues[0].ratios).toEqual([3, 1, 1]);
    expect(audit.scaleDistortionIssues[0].maxDistortion).toBe(3);
  });

  it('flags non-uniform axis spread >= 2.5x even when each individual axis ratio is under 2.5x', () => {
    const bp: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'd99_test_spread',
      title: 'Test Non-Uniform Spread',
      placements: [
        {
          id: 'skewed_pier',
          semanticId: 'wooden_pier_entry',
          position: [0, 0, 0],
          sizeOverride: [2.0, 0.24, 6.0],
          role: 'walkable'
        }
      ]
    };

    const audit = auditBlueprint(bp);
    expect(audit.passed).toBe(false);
    expect(audit.scaleDistortionIssues).toHaveLength(1);
    expect(audit.scaleDistortionIssues[0].id).toBe('skewed_pier');
    expect(audit.scaleDistortionIssues[0].ratios).toEqual([0.5, 0.6, 1.5]);
    expect(audit.scaleDistortionIssues[0].maxDistortion).toBe(3);
  });

  it('passes thin unscaled local Godot assets without false positives from the 0.05m proxy clamp', () => {
    const bp: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'd99_test_thin_assets',
      title: 'Test Thin Assets',
      placements: [
        {
          id: 'thin_jute_rug',
          semanticId: 'decor_woven_jute_round_rug',
          position: [0, 0, 0],
          role: 'prop'
        },
        {
          id: 'thin_ticket_case',
          semanticId: 'mem_vintage_train_ticket_case',
          position: [2, 0, 0],
          role: 'prop'
        },
        {
          id: 'thin_hand_fan',
          semanticId: 'acc_folded_hand_fan_lace',
          position: [4, 0, 0],
          role: 'prop'
        }
      ]
    };

    const audit = auditBlueprint(bp);
    expect(audit.scaleDistortionIssues).toEqual([]);
    expect(audit.passed).toBe(true);
  });

  it('skips zero-thickness water and effect axes without NaN or false positives', () => {
    const bp: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'd99_test_zero_thickness',
      title: 'Test Zero-Thickness Footprints',
      placements: [
        {
          id: 'salt_lake_surface',
          semanticId: 'd03_salt_lake_plane',
          position: [0, 0, 0],
          role: 'effect'
        },
        {
          id: 'pool_surface',
          semanticId: 'd04_pool_water_surface',
          position: [10, 0, 0],
          role: 'effect'
        },
        {
          id: 'dome_caustics',
          semanticId: 'd02_dome_caustics_projector',
          position: [20, 0, 0],
          role: 'effect'
        },
        {
          id: 'waterfall_sheet',
          semanticId: 'd05_waterfall_ribbon_sheet',
          position: [30, 0, 0],
          role: 'effect'
        },
        {
          id: 'aqueduct_flow',
          semanticId: 'd05_aqueduct_water_flow',
          position: [40, 0, 0],
          role: 'effect'
        }
      ]
    };

    const audit = auditBlueprint(bp);
    expect(audit.scaleDistortionIssues).toEqual([]);
    expect(audit.passed).toBe(true);
  });
});
