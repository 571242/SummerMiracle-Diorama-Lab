import { describe, expect, it } from 'vitest';
import {
  auditBlueprint,
  getAllGodotExpansionFootprints,
  getAllGodotKitFootprints,
  getAllLocalGodotFootprints,
  getGodotKitFootprint,
  type DioramaBlueprint
} from '../src/engine/blueprint';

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
});
