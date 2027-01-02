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
});
