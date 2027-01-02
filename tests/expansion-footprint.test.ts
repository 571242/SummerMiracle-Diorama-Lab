import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createAssetToolkit } from '../src/engine/assets';
import {
  auditBlueprint,
  buildFromBlueprint,
  getAllGodotExpansionFootprints,
  getAllGodotKitFootprints,
  getAllLocalGodotFootprints,
  getGodotKitFootprint,
  isSolidVillageBuilding,
  isWalkthroughArchway,
  registerBlueprintColliders,
  resolveProxyCategory,
  resolveProxyColor,
  type DioramaBlueprint
} from '../src/engine/blueprint';
import { CollisionWorld } from '../src/engine/collision';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import { getRegisteredProxyCategories } from '../src/engine/proxy-builders';
import { parseAssetRegistryMarkdown } from './asset-registry-parser';

describe('Local Godot 725-Asset Expansion Footprint Alignment', () => {
  it('exposes all 653 verified local expansion footprints alongside the 72 legacy footprints with zero ID collisions', () => {
    const legacy = getAllGodotKitFootprints();
    const expansion = getAllGodotExpansionFootprints();
    const all = getAllLocalGodotFootprints();

    expect(legacy.length).toBe(72);
    expect(expansion.length).toBe(653);
    expect(all.length).toBe(725);

    const uniqueIds = new Set(all.map((item) => item.id));
    expect(uniqueIds.size).toBe(725);

    for (const item of expansion) {
      expect(item.id.length).toBeGreaterThan(2);
      expect(item.kit.startsWith('kit_')).toBe(true);
      expect(item.size.length).toBe(3);
      expect(item.size.every((n) => Number.isFinite(n) && n > 0)).toBe(true);
    }

    // Spot-check real measured Godot 4.8 assets across recent kits
    expect(getGodotKitFootprint('arch_villa_stucco_balcony')?.kit).toBe('kit_arch_seaside_villages');
    expect(getGodotKitFootprint('marina_pontoon_straight_6m')?.walkable).toBe(true);
    expect(getGodotKitFootprint('lh_fresnel_beacon_turret')?.kit).toBe('kit_g2_seaside_lighthouse_interior');
    expect(getGodotKitFootprint('acc_kai_mini_taxi_plush')?.kit).toBe('kit_character_acc_ten_outfits_p4');
  });

  it('allows dioramas to place real local expansion semanticIds without flagging them as undocumented custom assets', () => {
    const bp: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'test_expansion_alignment',
      title: 'Expansion Alignment Smoke',
      placements: [
        { id: 'pier_1', semanticId: 'marina_pontoon_straight_6m', position: [0, 0, 0], role: 'walkable' },
        { id: 'villa_1', semanticId: 'arch_villa_stucco_balcony', position: [10, 0, 0], role: 'landmark' },
        { id: 'lens_1', semanticId: 'lh_fresnel_beacon_turret', position: [-6, 0, 0], role: 'interactable' }
      ],
      requestedAssets: []
    };
    const report = auditBlueprint(bp, () => 0);
    expect(report.matchedGodotKitCount).toBe(3);
    expect(report.undocumentedCustomIds).toEqual([]);
    expect(report.passed).toBe(true);
  });

  it('distinguishes solid arch_* village buildings and vistas from genuine walkthrough archways in both meshes and colliders', () => {
    const mats = createMaterialToolkit();
    const assets = createAssetToolkit(mats);
    const collision = new CollisionWorld();

    const solidBuildingIds = [
      'arch_clock_post_office_small',
      'arch_harbor_boathouse_shed',
      'arch_seaside_bakery_corner'
    ];
    const vistaId = 'vista_island_archipelago_chain';
    const walkthroughIds = ['arch_frame_2m', 'arch_whitewashed_archway_gate'];
    const nonArchPropIds = [
      'ward_arched_full_length_mirror',
      'obs_arched_observatory_window',
      'bookcafe_arched_storefront_6m'
    ];

    for (const sid of [...solidBuildingIds, vistaId, ...nonArchPropIds]) {
      expect(isWalkthroughArchway(sid, getGodotKitFootprint(sid)), `${sid} must not be a walkthrough arch`).toBe(false);
    }
    for (const sid of walkthroughIds) {
      expect(isWalkthroughArchway(sid, getGodotKitFootprint(sid)), `${sid} must be a walkthrough arch`).toBe(true);
    }
    for (const sid of solidBuildingIds) {
      expect(isSolidVillageBuilding(sid, getGodotKitFootprint(sid)), `${sid} must be a solid village building`).toBe(true);
    }

    const bp: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'test_arch_classification',
      title: 'Arch Classification Test',
      placements: [
        { id: 'post_office', semanticId: 'arch_clock_post_office_small', position: [0, 0, 0], role: 'landmark' },
        { id: 'boathouse', semanticId: 'arch_harbor_boathouse_shed', position: [10, 0, 0], role: 'landmark' },
        { id: 'bakery', semanticId: 'arch_seaside_bakery_corner', position: [20, 0, 0], role: 'landmark' },
        { id: 'archipelago', semanticId: 'vista_island_archipelago_chain', position: [0, 0, -30], role: 'landmark' },
        { id: 'frame_gate', semanticId: 'arch_frame_2m', position: [-10, 0, 0], role: 'landmark' },
        { id: 'village_gate', semanticId: 'arch_whitewashed_archway_gate', position: [-18, 0, 0], role: 'landmark' }
      ],
      requestedAssets: []
    };

    const built = buildFromBlueprint(bp, mats, assets, () => 0);
    const colliders = registerBlueprintColliders(bp, collision, () => 0);

    // Solid buildings and archipelago vista produce single solid box blockers (not split pillars or walkables)
    for (const id of ['post_office', 'boathouse', 'bakery', 'archipelago']) {
      expect(colliders.blockerIds).toContain(`bp_block_${id}`);
      expect(colliders.blockerIds).not.toContain(`bp_block_${id}_pillar_l`);
      expect(colliders.blockerIds).not.toContain(`bp_block_${id}_pillar_r`);
      expect(colliders.walkableIds).not.toContain(`bp_walk_${id}`);
    }

    // Solid village buildings render as compound building facades (with plinth & cornice, not 3-box hollow arch)
    for (const id of ['post_office', 'boathouse', 'bakery']) {
      const obj = built.objectsById.get(id)!;
      const names = new Set<string>();
      obj.traverse((child) => {
        if (child.name) names.add(child.name);
      });
      expect(names.has('facade_plinth_lower'), `${id} should render compound facade plinth`).toBe(true);
      expect(names.has('facade_eaves_cornice'), `${id} should render compound facade cornice`).toBe(true);
    }

    // Vista archipelago renders a multi-peak vista silhouette (cones/cylinders), not an archway
    const vistaObj = built.objectsById.get('archipelago')!;
    const vistaGeos: string[] = [];
    vistaObj.traverse((child) => {
      if (child instanceof THREE.Mesh) vistaGeos.push(child.geometry.type);
    });
    expect(vistaGeos.some((t) => t === 'ConeGeometry' || t === 'CylinderGeometry')).toBe(true);

    // Genuine walkthrough archways still produce 3-mesh archways and two-pillar blockers
    for (const id of ['frame_gate', 'village_gate']) {
      expect(colliders.blockerIds).toContain(`bp_block_${id}_pillar_l`);
      expect(colliders.blockerIds).toContain(`bp_block_${id}_pillar_r`);
      expect(colliders.blockerIds).not.toContain(`bp_block_${id}`);

      const archObj = built.objectsById.get(id)!;
      const meshes: THREE.Mesh[] = [];
      archObj.traverse((child) => {
        if (child instanceof THREE.Mesh) meshes.push(child);
      });
      expect(meshes.length).toBe(3);
    }

    disposeObjectTree(built.group);
  });

  it('resolves every Issue #47 expansion prefix to a category-specific color and multi-part or non-box proxy silhouette', () => {
    const mats = createMaterialToolkit();
    const assets = createAssetToolkit(mats);
    const expansion = getAllGodotExpansionFootprints();

    const issue47Prefixes = [
      'fauna',
      'marina',
      'lh',
      'obs',
      'mus',
      'engawa',
      'terrain',
      'puz',
      'bookcafe',
      'garden',
      'gh',
      'ruin',
      'vista',
      'clutter',
      'acc',
      'exp'
    ];

    const placements: DioramaBlueprint['placements'] = [];
    let xOffset = 0;

    for (const prefix of issue47Prefixes) {
      const sample = expansion.find(
        (item) => item.id.startsWith(`${prefix}_`) && !isWalkthroughArchway(item.id, item)
      );
      expect(sample, `Missing sample asset for prefix ${prefix}_`).toBeDefined();
      const cat = resolveProxyCategory({ semanticId: sample!.id }, sample);
      const color = resolveProxyColor({ semanticId: sample!.id }, sample);
      expect(cat, `${sample!.id} should not resolve to baseline`).not.toBe('baseline');
      expect(color, `${sample!.id} should not fall back to wallCream`).not.toBe(LOFI_SUMMER_PALETTE.wallCream);

      placements.push({
        id: `sample_${prefix}`,
        semanticId: sample!.id,
        position: [xOffset, 0, 0],
        role: 'prop'
      });
      xOffset += 12;
    }

    const bp: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'test_expansion_proxies',
      title: 'Expansion Proxy Registry Test',
      placements,
      requestedAssets: []
    };

    const built = buildFromBlueprint(bp, mats, assets, () => 0);
    for (const prefix of issue47Prefixes) {
      const obj = built.objectsById.get(`sample_${prefix}`)!;
      const meshes: THREE.Mesh[] = [];
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh) meshes.push(child);
      });
      const hasMultiPartOrNonBox =
        meshes.length > 1 || meshes.some((m) => m.geometry.type !== 'BoxGeometry');
      expect(
        hasMultiPartOrNonBox,
        `Prefix ${prefix}_ (${obj.userData.semanticId}) should render multi-part or non-box silhouette`
      ).toBe(true);
    }

    // Verify all 653 expansion items resolve to a non-baseline category (except walkthrough gates)
    const uncovered = expansion.filter(
      (item) => !isWalkthroughArchway(item.id, item) && resolveProxyCategory({ semanticId: item.id }, item) === 'baseline'
    );
    expect(uncovered).toEqual([]);

    // Verify every non-baseline category resolved for the 653 expansion assets that is backed by
    // CATEGORY_PROXY_BUILDERS maps to a documented proxy_<category> row in docs/ASSET_PRODUCTION_WISHLIST.md
    const wishlistPath = fileURLToPath(new URL('../docs/ASSET_PRODUCTION_WISHLIST.md', import.meta.url));
    const registry = parseAssetRegistryMarkdown(readFileSync(wishlistPath, 'utf8'));
    expect(registry.errors).toEqual([]);

    const registeredProxyCategories = new Set(getRegisteredProxyCategories());
    const resolvedBackedCategories = new Set<string>();
    const undocumentedBackedCategories: string[] = [];

    for (const item of expansion) {
      const category = resolveProxyCategory({ semanticId: item.id }, item);
      if (category === 'baseline' || !registeredProxyCategories.has(category)) {
        continue;
      }
      if (!resolvedBackedCategories.has(category)) {
        resolvedBackedCategories.add(category);
        if (!registry.proxyIds.has(`proxy_${category}`)) {
          undocumentedBackedCategories.push(`proxy_${category}`);
        }
      }
    }

    expect(resolvedBackedCategories.size).toBeGreaterThan(0);
    expect(undocumentedBackedCategories).toEqual([]);

    disposeObjectTree(built.group);
  });

  it('resolves all kit_exp_* sub-prefixes and kits to dedicated non-exp categories while keeping generic exp fallback intact', () => {
    const expansion = getAllGodotExpansionFootprints();
    const kitExpItems = expansion.filter((item) => item.kit.startsWith('kit_exp_'));
    expect(kitExpItems.length).toBe(100);

    // Zero kit_exp_* assets may collapse to the generic 'exp' plinth category
    const collapsedToExp = kitExpItems.filter(
      (item) => resolveProxyCategory({ semanticId: item.id }, item) === 'exp'
    );
    expect(collapsedToExp).toEqual([]);

    // Two-segment sub-prefixes resolve deterministically even without footprint metadata
    const expectedSubPrefixes: Array<[string, string]> = [
      ['exp_mh_cello_music_stand', 'marina'],
      ['exp_nat_hydrangea_bush', 'garden'],
      ['exp_town_bakery_rack', 'bookcafe'],
      ['exp_campus_bus_stop_shelter', 'atelier'],
      ['exp_desk_ceramic_tea_tray', 'tabletop'],
      ['exp_int_cafe_espresso_bar', 'engawa'],
      ['exp_dream_celestial_orrery', 'obs'],
      ['exp_cableway_gondola_cabin', 'puz']
    ];
    for (const [semanticId, expectedCat] of expectedSubPrefixes) {
      expect(resolveProxyCategory({ semanticId }), `${semanticId} sub-prefix resolution`).toBe(expectedCat);
    }

    // Generic unmatched exp_* IDs still fall back to 'exp'
    expect(resolveProxyCategory({ semanticId: 'exp_unmatched_custom_plinth' })).toBe('exp');

    // Tagged kit_weblabs_custom items resolve via TAG_CATEGORY_MAP instead of collapsing to 'exp'
    const taggedWeblabs = [
      'custom_prism_bloom_bed',
      'custom_reef_causeway_slab',
      'custom_rooftop_starbridge',
      'custom_seaside_tram_car',
      'custom_ticket_punch_kiosk',
      'custom_station_sound_console'
    ];
    for (const id of taggedWeblabs) {
      const fp = getGodotKitFootprint(id);
      expect(fp).toBeDefined();
      expect(resolveProxyCategory({ semanticId: id }, fp), `${id} should resolve via tags`).not.toBe('exp');
    }
  });

  it('maps date_*, photo_*, and ward_* props to dedicated tabletop, photo_studio, and wardrobe builders inside exact footprints', () => {
    const mats = createMaterialToolkit();
    const assets = createAssetToolkit(mats);
    const expansion = getAllGodotExpansionFootprints();

    const kitExpectations: Array<{ kit: string; expectedCategory: 'tabletop' | 'photo_studio' | 'wardrobe' }> = [
      { kit: 'kit_g2_firstperson_date_props', expectedCategory: 'tabletop' },
      { kit: 'kit_g2_photo_mode_studio', expectedCategory: 'photo_studio' },
      { kit: 'kit_g2_summer_wardrobe_display', expectedCategory: 'wardrobe' }
    ];

    const placements: DioramaBlueprint['placements'] = [];
    const expectedById = new Map<string, { category: string; size: [number, number, number] }>();
    let xOffset = 0;

    for (const { kit, expectedCategory } of kitExpectations) {
      const kitItems = expansion.filter((item) => item.kit === kit);
      expect(kitItems.length, `Expected 12 items in ${kit}`).toBe(12);

      for (const item of kitItems) {
        expect(resolveProxyCategory({ semanticId: item.id }, item), `${item.id} category`).toBe(expectedCategory);
        expect(resolveProxyColor({ semanticId: item.id }, item)).not.toBe(LOFI_SUMMER_PALETTE.wallCream);
      }

      const sample = kitItems[0]!;
      const placementId = `sample_${expectedCategory}`;
      placements.push({
        id: placementId,
        semanticId: sample.id,
        position: [xOffset, 0, 0],
        role: 'prop'
      });
      expectedById.set(placementId, { category: expectedCategory, size: sample.size });
      xOffset += 4;
    }

    const bp: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'test_split_prop_categories',
      title: 'Split Prop Categories Test',
      placements,
      requestedAssets: []
    };

    const built = buildFromBlueprint(bp, mats, assets, () => 0);
    expect(built.audit.passed).toBe(true);

    for (const [placementId, { category, size }] of expectedById.entries()) {
      const obj = built.objectsById.get(placementId)!;
      expect(obj.userData.proxyCategory, `${placementId} proxyCategory`).toBe(category);

      const meshes: THREE.Mesh[] = [];
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh) meshes.push(child);
      });
      expect(meshes.length, `${placementId} should render multi-part silhouette`).toBeGreaterThan(1);

      obj.updateMatrixWorld(true);
      const localBox = new THREE.Box3().setFromObject(obj);
      const [w, h, d] = size;
      const boxSize = new THREE.Vector3();
      localBox.getSize(boxSize);
      expect(boxSize.x).toBeLessThanOrEqual(w + 0.02);
      expect(boxSize.y).toBeLessThanOrEqual(h + 0.02);
      expect(boxSize.z).toBeLessThanOrEqual(d + 0.02);
      expect(localBox.min.y).toBeGreaterThanOrEqual(-0.02);
    }

    disposeObjectTree(built.group);
  });

  it('renders all 6 walkable non-stair kit_arch_seaside_villages structures as multi-part village_arch pavilions', () => {
    const mats = createMaterialToolkit();
    const assets = createAssetToolkit(mats);
    const collision = new CollisionWorld();
    const expansion = getAllGodotExpansionFootprints();

    const walkableVillageBuildings = expansion.filter(
      (item) =>
        item.kit === 'kit_arch_seaside_villages' &&
        item.walkable === true &&
        !item.id.includes('stair') &&
        !isWalkthroughArchway(item.id, item)
    );
    expect(walkableVillageBuildings.length).toBe(6);

    const placements: DioramaBlueprint['placements'] = walkableVillageBuildings.map((item, idx) => ({
      id: `walk_village_${idx}`,
      semanticId: item.id,
      position: [idx * 10, 0, 0],
      role: 'walkable'
    }));

    const bp: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'test_walkable_village_arch',
      title: 'Walkable Village Arch Pavilions Test',
      placements,
      requestedAssets: []
    };

    const built = buildFromBlueprint(bp, mats, assets, () => 0);
    expect(built.audit.passed).toBe(true);
    expect(auditBlueprint(bp, () => 0).passed).toBe(true);

    const colliders = registerBlueprintColliders(bp, collision, () => 0);

    for (let i = 0; i < walkableVillageBuildings.length; i++) {
      const item = walkableVillageBuildings[i]!;
      const placementId = `walk_village_${i}`;
      const obj = built.objectsById.get(placementId)!;

      expect(obj).toBeInstanceOf(THREE.Group);
      expect(obj.userData.proxyCategory, `${item.id} should use village_arch builder`).toBe('village_arch');

      const meshes: THREE.Mesh[] = [];
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh) meshes.push(child);
      });
      expect(meshes.length, `${item.id} should render multi-part pavilion, not bare BoxGeometry`).toBeGreaterThan(1);

      obj.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(obj);
      const boxSize = new THREE.Vector3();
      box.getSize(boxSize);
      const [w, h, d] = item.size;
      expect(boxSize.x).toBeLessThanOrEqual(w + 0.02);
      expect(boxSize.y).toBeLessThanOrEqual(h + 0.02);
      expect(boxSize.z).toBeLessThanOrEqual(d + 0.02);
      expect(box.min.y).toBeGreaterThanOrEqual(-0.02);

      // Walkable role still registers walkable collider cleanly
      expect(colliders.walkableIds).toContain(`bp_walk_${placementId}`);
    }

    disposeObjectTree(built.group);
  });
});
