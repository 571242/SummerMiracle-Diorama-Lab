import * as THREE from 'three';
import footprintRaw from '../../public/assets/godot-kit-footprint.json';
import expansionFootprintRaw from '../../public/assets/godot-expansion-footprint.json';
import type { CollisionWorld, WalkableKind } from './collision';
import { LOFI_SUMMER_PALETTE } from './palette';
import type { AssetToolkit, MaterialToolkit } from './types';

export type SpatialArchetype =
  | 'spiral_climb'
  | 'radial_mirror'
  | 'dual_tier_peninsula'
  | 'sunken_arcade'
  | 'floating_aqueduct'
  | 'custom';

export interface GodotKitFootprint {
  id: string;
  kit: string;
  size: [number, number, number];
  delivery: string;
  kind?: string;
  renderMode?: string;
  resPath?: string;
  walkable?: boolean;
  anim?: string;
  snap?: string[];
  tags?: string[];
}

export interface LocalFootprintQuery {
  tags?: string[];
  /** When true (default), item must contain every requested tag. When false, matching any tag suffices. */
  matchAll?: boolean;
  /** When true, matches if item contains at least one requested tag (takes precedence over matchAll). */
  matchAny?: boolean;
  kit?: string;
  kind?: string;
  renderMode?: string;
  walkable?: boolean;
}

export interface BlueprintPlacement {
  id: string;
  semanticId: string;
  position: [number, number, number];
  rotationYDeg?: number;
  scale?: [number, number, number];
  groundSnap?: boolean;
  floating?: boolean;
  colorHex?: number;
  sizeOverride?: [number, number, number];
  role?: 'landmark' | 'walkable' | 'interactable' | 'prop' | 'foliage' | 'effect';
  notes?: string;
}

export interface RequestedAssetEntry {
  semanticId: string;
  name: string;
  category: 'landmark' | 'arch' | 'prop' | 'interactable' | 'foliage' | 'effect' | 'other';
  approxSizeM: [number, number, number];
  purpose: string;
  styleNotes: string;
  godotPipelineHint: 'blender_glb' | 'tripo_3d' | 'godot_shader_vfx' | 'procedural' | 'vroid_prop';
  priority: 'high' | 'medium' | 'low';
}

export interface DioramaBlueprint {
  schemaVersion: '1.0';
  dioramaId: string;
  title: string;
  archetype?: SpatialArchetype;
  gridM?: number;
  minPassageClearanceM?: number;
  boundsRadiusM?: number;
  placements: BlueprintPlacement[];
  requestedAssets?: RequestedAssetEntry[];
}

export interface BlueprintAuditReport {
  totalPlacements: number;
  matchedGodotKitCount: number;
  customAssetIds: string[];
  undocumentedCustomIds: string[];
  duplicateIds: string[];
  invalidPlacementIds: string[];
  offGridIds: string[];
  unintendedFloatingIds: string[];
  narrowPassageWarnings: Array<{ a: string; b: string; clearanceM: number }>;
  passed: boolean;
}

export interface BuiltBlueprintResult {
  group: THREE.Group;
  objectsById: Map<string, THREE.Object3D>;
  blueprint: DioramaBlueprint;
  audit: BlueprintAuditReport;
}

export interface BlueprintColliderOptions {
  autoCollide?: boolean;
  excludeCollisionIds?: Iterable<string>;
}

export interface BlueprintColliderRegistrationResult {
  walkableIds: string[];
  blockerIds: string[];
}

const FOOTPRINT_ITEMS = footprintRaw.items as GodotKitFootprint[];
const EXPANSION_FOOTPRINT_ITEMS = expansionFootprintRaw.items as GodotKitFootprint[];
const ALL_LOCAL_FOOTPRINT_ITEMS: GodotKitFootprint[] = [
  ...FOOTPRINT_ITEMS,
  ...EXPANSION_FOOTPRINT_ITEMS
];
const FOOTPRINT_MAP = new Map<string, GodotKitFootprint>(
  ALL_LOCAL_FOOTPRINT_ITEMS.map((item) => [item.id, item])
);

export const SPATIAL_RULES = {
  primaryGridM: footprintRaw.rules.primaryGridM,
  secondaryGridM: footprintRaw.rules.secondaryGridM,
  floorHeightM: footprintRaw.rules.floorHeightM,
  stairStepM: footprintRaw.rules.stairStepM,
  minPassageClearanceM: footprintRaw.rules.minPassageClearanceM,
  railingHeightM: footprintRaw.rules.railingHeightM,
  characterHeightM: footprintRaw.rules.characterHeightM,
  characterRadiusM: footprintRaw.rules.characterRadiusM
} as const;

export function getGodotKitFootprint(semanticId: string): GodotKitFootprint | undefined {
  return FOOTPRINT_MAP.get(semanticId);
}

export function getAllGodotKitFootprints(): GodotKitFootprint[] {
  return FOOTPRINT_ITEMS;
}

export function getAllGodotExpansionFootprints(): GodotKitFootprint[] {
  return EXPANSION_FOOTPRINT_ITEMS;
}

export function getAllLocalGodotFootprints(): GodotKitFootprint[] {
  return ALL_LOCAL_FOOTPRINT_ITEMS;
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function resolveFootprintTags(item: GodotKitFootprint): string[] {
  if (Array.isArray(item.tags) && item.tags.length > 0) {
    return Array.from(
      new Set(
        item.tags
          .map((t) => t.trim().toLowerCase())
          .filter((t) => t.length > 0)
      )
    ).sort(compareAscii);
  }

  // Deterministic fallback tags for the 72 immutable baseline items in godot-kit-footprint.json
  const tags = new Set<string>(['baseline', 'diorama-kit']);
  if (item.delivery === 'glb+tscn') tags.add('glb-tscn');
  if (item.delivery === 'procedural_effect') {
    tags.add('procedural-effect');
    tags.add('effect');
  }
  if (item.walkable) tags.add('walkable');

  if (item.kit === 'kit_d01_windmill') {
    tags.add('outdoor');
    tags.add('rural');
  } else if (item.kit === 'kit_d02_bay_expo') {
    tags.add('coastal');
    tags.add('botanical');
    tags.add('outdoor');
  } else if (item.kit === 'kit_d03_salt_lake') {
    tags.add('coastal');
    tags.add('water');
    tags.add('outdoor');
  } else if (item.kit === 'kit_d04_resort_peninsula') {
    tags.add('coastal');
    tags.add('summer');
    tags.add('outdoor');
  } else if (item.kit === 'kit_d05_sky_courtyard') {
    tags.add('sky');
    tags.add('ruins');
    tags.add('outdoor');
  }

  const id = item.id.toLowerCase();
  if (/(^|_)(lamp|lantern|projector)(_|$)/.test(id)) tags.add('lighting');
  if (/(^|_)(arch|archway)(_|$)/.test(id)) tags.add('arch');
  if (/(^|_)(stair|ramp|step)(_|$)/.test(id)) tags.add('stairs');
  if (/(^|_)(boardwalk|aqueduct|causeway|pier)(_|$)/.test(id)) tags.add('bridge');
  if (/(^|_)(bench|lounger)(_|$)/.test(id)) tags.add('seating');
  if (/(^|_)(grass|flower|wildflower|shrub|palm|vine|bougainvillea)(_|$)/.test(id)) {
    tags.add('foliage');
    tags.add('botanical');
  }
  if (/(^|_)(water|pool|lake|fountain|waterfall|shore|pier)(_|$)/.test(id)) {
    tags.add('water');
    tags.add('coastal');
  }
  if (/(^|_)(tower|chapel|dome|altar|hero|pavilion|station|hut)(_|$)/.test(id)) {
    tags.add('landmark');
    tags.add('architecture');
  }
  if (/(^|_)(cliff|rock|island|terrace|paver|plaza|stone)(_|$)/.test(id)) tags.add('terrain');
  if (/(^|_)(puzzle|pendulum|rotor|anemometer|funicular|skylight)(_|$)/.test(id)) tags.add('mechanism');
  if (/(^|_)(cloud|dandelion|beam|caustics|jet|ribbon)(_|$)/.test(id)) tags.add('effect');
  if (tags.size <= 3) tags.add('prop');

  return Array.from(tags).sort(compareAscii);
}

const FOOTPRINT_TAGS_MAP = new Map<string, readonly string[]>(
  ALL_LOCAL_FOOTPRINT_ITEMS.map((item) => [item.id, resolveFootprintTags(item)])
);

const ALL_LOCAL_FOOTPRINT_TAGS: readonly string[] = Array.from(
  new Set(Array.from(FOOTPRINT_TAGS_MAP.values()).flat())
).sort(compareAscii);

export function getLocalFootprintTags(footprintOrId?: string | GodotKitFootprint): string[] {
  if (footprintOrId === undefined) {
    return [...ALL_LOCAL_FOOTPRINT_TAGS];
  }
  if (typeof footprintOrId === 'string') {
    return [...(FOOTPRINT_TAGS_MAP.get(footprintOrId) ?? [])];
  }
  return [...(FOOTPRINT_TAGS_MAP.get(footprintOrId.id) ?? resolveFootprintTags(footprintOrId))];
}

export function queryLocalGodotFootprints(query: LocalFootprintQuery = {}): GodotKitFootprint[] {
  const requestedTags = Array.isArray(query.tags)
    ? Array.from(
        new Set(
          query.tags
            .map((t) => t.trim().toLowerCase())
            .filter((t) => t.length > 0)
        )
      )
    : [];
  const requireAll = query.matchAny === true ? false : query.matchAll ?? true;

  return ALL_LOCAL_FOOTPRINT_ITEMS.filter((item) => {
    if (query.kit !== undefined && item.kit !== query.kit) return false;
    if (query.kind !== undefined && item.kind !== query.kind) return false;
    if (query.renderMode !== undefined && item.renderMode !== query.renderMode) return false;
    if (query.walkable !== undefined && Boolean(item.walkable) !== query.walkable) return false;

    if (requestedTags.length > 0) {
      const itemTags = FOOTPRINT_TAGS_MAP.get(item.id) ?? [];
      if (requireAll) {
        if (!requestedTags.every((tag) => itemTags.includes(tag))) return false;
      } else {
        if (!requestedTags.some((tag) => itemTags.includes(tag))) return false;
      }
    }

    return true;
  });
}

export function resolvePlacementSize(placement: BlueprintPlacement): [number, number, number] {
  const known = FOOTPRINT_MAP.get(placement.semanticId);
  const base = placement.sizeOverride ?? known?.size ?? [1.5, 1.5, 1.5];
  const sc = placement.scale ?? [1, 1, 1];
  return [
    Math.max(0.05, base[0] * sc[0]),
    Math.max(0.05, base[1] * sc[1]),
    Math.max(0.05, base[2] * sc[2])
  ];
}

export type ProxyCategory =
  | 'fauna'
  | 'marina'
  | 'lh'
  | 'obs'
  | 'mus'
  | 'engawa'
  | 'terrain'
  | 'puz'
  | 'bookcafe'
  | 'garden'
  | 'gh'
  | 'ruin'
  | 'vista'
  | 'clutter'
  | 'acc'
  | 'exp'
  | 'village_arch'
  | 'cozy'
  | 'festival'
  | 'lighting'
  | 'baseline';

/**
 * Shared predicate matching genuine walkthrough archways (gates, portals, frame arches)
 * while excluding solid `arch_*` seaside village buildings, mirrors, windows, storefronts,
 * benches, and coastal archipelago vistas.
 */
export function isWalkthroughArchway(semanticId: string, _known?: GodotKitFootprint): boolean {
  const id = semanticId.toLowerCase();
  if (/(archipelago|mirror|window|storefront|bench)/.test(id)) {
    return false;
  }
  if (id.startsWith('arch_')) {
    return /(archway|arch_frame|gate|portal|entrance|span|door_arch)/.test(id);
  }
  return /(^|_)(arch|archway|arched)(_|$)/.test(id);
}

/**
 * Identifies solid non-archway buildings from `kit_arch_seaside_villages` so they render
 * as compound building facades and register solid box blockers rather than hollow archways.
 */
export function isSolidVillageBuilding(semanticId: string, known?: GodotKitFootprint): boolean {
  if (isWalkthroughArchway(semanticId, known)) return false;
  const id = semanticId.toLowerCase();
  if (id.includes('stair') || id.includes('overbridge')) return false;
  return known?.kit === 'kit_arch_seaside_villages' || (id.startsWith('arch_') && !id.includes('frame'));
}

const EXPANSION_PREFIX_CATEGORY: Record<string, ProxyCategory> = {
  fauna: 'fauna',
  marina: 'marina',
  lh: 'lh',
  obs: 'obs',
  mus: 'mus',
  engawa: 'engawa',
  terrain: 'terrain',
  puz: 'puz',
  bookcafe: 'bookcafe',
  garden: 'garden',
  bot: 'garden',
  gh: 'gh',
  ruin: 'ruin',
  vista: 'vista',
  clutter: 'clutter',
  acc: 'acc',
  exp: 'exp',
  arch: 'village_arch',
  atelier: 'cozy',
  cozy: 'cozy',
  decor: 'cozy',
  ward: 'cozy',
  mem: 'cozy',
  photo: 'cozy',
  treat: 'festival',
  fest: 'festival',
  date: 'festival',
  summer: 'festival',
  camp: 'festival',
  light: 'lighting'
};

const EXPANSION_KIND_CATEGORY: Record<string, ProxyCategory> = {
  fauna_pastel_pbr: 'fauna',
  terrain_macro: 'terrain',
  vista_distant: 'vista',
  clutter: 'clutter',
  character_accessory: 'acc',
  pastel_pbr_props: 'cozy',
  scene_expansion: 'exp',
  weblabs_custom: 'exp'
};

const CATEGORY_DEFAULT_COLORS: Record<ProxyCategory, number> = {
  fauna: 0xe8a87c,
  marina: 0x5a9cc7,
  lh: 0xe9b95a,
  obs: 0x6b82b8,
  mus: 0xc97b63,
  engawa: 0xc89d6c,
  terrain: 0x7d8a7e,
  puz: 0xd49b4b,
  bookcafe: 0xb87d56,
  garden: LOFI_SUMMER_PALETTE.leafGreen,
  gh: 0x7ec4b6,
  ruin: 0x8c86a8,
  vista: 0x6fa8c7,
  clutter: 0xd9a77e,
  acc: 0xe08f9f,
  exp: 0x9bb7d4,
  village_arch: 0xf0e1c8,
  cozy: 0xd29d7a,
  festival: LOFI_SUMMER_PALETTE.coralSoft,
  lighting: LOFI_SUMMER_PALETTE.lampWarm,
  baseline: LOFI_SUMMER_PALETTE.wallCream
};

export function resolveProxyCategory(
  placement: Pick<BlueprintPlacement, 'semanticId'>,
  known?: GodotKitFootprint
): ProxyCategory {
  const id = placement.semanticId.toLowerCase();
  const sep = id.indexOf('_');
  if (sep > 0) {
    const prefix = id.slice(0, sep);
    const mapped = EXPANSION_PREFIX_CATEGORY[prefix];
    if (mapped) {
      if (mapped === 'village_arch' && isWalkthroughArchway(id, known)) {
        return 'baseline';
      }
      return mapped;
    }
  }
  if (known?.kind && EXPANSION_KIND_CATEGORY[known.kind]) {
    return EXPANSION_KIND_CATEGORY[known.kind];
  }
  return 'baseline';
}

export function resolveProxyColor(
  placement: Pick<BlueprintPlacement, 'semanticId' | 'colorHex' | 'role'>,
  known?: GodotKitFootprint
): number {
  if (placement.colorHex !== undefined) return placement.colorHex;
  const id = placement.semanticId;
  const solidVillage = isSolidVillageBuilding(id, known);
  const category = resolveProxyCategory(placement, known);

  if (category !== 'baseline') {
    return CATEGORY_DEFAULT_COLORS[category];
  }

  if (!solidVillage && (known?.walkable || placement.role === 'walkable')) {
    return LOFI_SUMMER_PALETTE.linenWhite;
  }
  if (id.includes('wood') || id.includes('pier') || id.includes('boardwalk') || id.includes('bench')) {
    return LOFI_SUMMER_PALETTE.oakWarm;
  }
  if (id.includes('cliff') || id.includes('rock') || id.includes('ruin')) {
    return LOFI_SUMMER_PALETTE.shadowSoft;
  }
  if (id.includes('grass') || id.includes('shrub') || id.includes('vine') || id.includes('palm')) {
    return LOFI_SUMMER_PALETTE.leafGreen;
  }
  if (id.includes('flower') || id.includes('awning') || id.includes('roof')) {
    return LOFI_SUMMER_PALETTE.coralSoft;
  }
  if (id.includes('lantern') || id.includes('lamp') || id.includes('pedestal') || id.includes('altar')) {
    return LOFI_SUMMER_PALETTE.butterYellow;
  }
  if (id.includes('water') || id.includes('pool') || id.includes('lake') || id.includes('glass')) {
    return LOFI_SUMMER_PALETTE.oceanBlue;
  }
  return LOFI_SUMMER_PALETTE.wallCream;
}

function defaultColorForPlacement(placement: BlueprintPlacement, known?: GodotKitFootprint): number {
  return resolveProxyColor(placement, known);
}

interface ProxyBuildArgs {
  w: number;
  h: number;
  d: number;
  color: number;
  isWalkable: boolean;
  materials: MaterialToolkit;
}

function addProxyPart(
  group: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  castShadow: boolean,
  scale?: [number, number, number]
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  if (scale) mesh.scale.set(scale[0], scale[1], scale[2]);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

type CategoryProxyBuilder = (args: ProxyBuildArgs) => THREE.Group;

const CATEGORY_PROXY_BUILDERS: Partial<Record<ProxyCategory, CategoryProxyBuilder>> = {
  fauna: ({ w, h, d, color, materials }) => {
    const g = new THREE.Group();
    const bodyMat = materials.toon(color);
    const accentMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite);
    // Rounded organic body + head silhouette within exact [w, h, d] envelope
    const bodyH = h * 0.62;
    addProxyPart(
      g,
      new THREE.SphereGeometry(0.5, 10, 8),
      bodyMat,
      0,
      bodyH * 0.5,
      -d * 0.06,
      true,
      [w * 0.86, bodyH, d * 0.78]
    );
    const headR = Math.min(w, h, d) * 0.28;
    addProxyPart(
      g,
      new THREE.SphereGeometry(headR, 10, 8),
      bodyMat,
      0,
      Math.min(h - headR, bodyH * 0.85 + headR * 0.55),
      d * 0.28,
      true
    );
    addProxyPart(
      g,
      new THREE.ConeGeometry(headR * 0.45, headR * 0.9, 6),
      accentMat,
      0,
      Math.min(h - headR * 0.45, bodyH * 0.85 + headR * 1.1),
      d * 0.22,
      true
    );
    return g;
  },

  marina: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const mainMat = materials.toon(color);
    const timberMat = materials.toon(LOFI_SUMMER_PALETTE.oakWarm);
    if (isWalkable) {
      const deckH = Math.max(0.08, h * 0.45);
      const floatH = Math.max(0.05, h - deckH);
      addProxyPart(g, new THREE.BoxGeometry(w, deckH, d), timberMat, 0, h - deckH * 0.5, 0, false);
      const floatR = Math.min(w * 0.16, floatH * 0.5);
      for (const side of [-1, 1]) {
        const cyl = addProxyPart(
          g,
          new THREE.CylinderGeometry(floatR, floatR, d * 0.94, 8),
          mainMat,
          side * (w * 0.36),
          floatR,
          0,
          false
        );
        cyl.rotation.x = Math.PI / 2;
      }
    } else {
      const baseH = h * 0.55;
      addProxyPart(
        g,
        new THREE.CylinderGeometry(Math.min(w, d) * 0.36, Math.min(w, d) * 0.48, baseH, 10),
        mainMat,
        0,
        baseH * 0.5,
        0,
        true
      );
      addProxyPart(
        g,
        new THREE.CylinderGeometry(Math.min(w, d) * 0.14, Math.min(w, d) * 0.22, h - baseH, 8),
        timberMat,
        0,
        baseH + (h - baseH) * 0.5,
        0,
        true
      );
    }
    return g;
  },

  lh: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const brassMat = materials.toon(color);
    const glowMat = materials.glow(LOFI_SUMMER_PALETTE.lampWarm, 1.0);
    const r = Math.min(w, d) * 0.46;
    const baseH = h * 0.52;
    const coreH = h * 0.32;
    const capH = h - baseH - coreH;
    addProxyPart(g, new THREE.CylinderGeometry(r * 0.85, r, baseH, 10), brassMat, 0, baseH * 0.5, 0, !isWalkable);
    addProxyPart(
      g,
      new THREE.CylinderGeometry(r * 0.65, r * 0.65, coreH, 10),
      glowMat,
      0,
      baseH + coreH * 0.5,
      0,
      false
    );
    addProxyPart(
      g,
      new THREE.ConeGeometry(r * 0.82, Math.max(0.08, capH), 10),
      brassMat,
      0,
      baseH + coreH + capH * 0.5,
      0,
      !isWalkable
    );
    return g;
  },

  obs: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const slateMat = materials.toon(color);
    const brassMat = materials.toon(LOFI_SUMMER_PALETTE.butterYellow);
    const r = Math.min(w, d) * 0.46;
    const baseH = h * 0.48;
    addProxyPart(g, new THREE.CylinderGeometry(r * 0.82, r, baseH, 12), slateMat, 0, baseH * 0.5, 0, !isWalkable);
    const tube = addProxyPart(
      g,
      new THREE.CylinderGeometry(r * 0.24, r * 0.34, Math.max(0.15, h * 0.56), 10),
      brassMat,
      0,
      baseH + (h - baseH) * 0.45,
      0,
      !isWalkable
    );
    tube.rotation.z = -0.35;
    return g;
  },

  mus: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const woodMat = materials.toon(color);
    const trimMat = materials.toon(LOFI_SUMMER_PALETTE.butterYellow);
    const bodyH = h * 0.64;
    addProxyPart(g, new THREE.BoxGeometry(w * 0.88, bodyH, d * 0.78), woodMat, 0, bodyH * 0.5, 0, !isWalkable);
    addProxyPart(
      g,
      new THREE.CylinderGeometry(Math.min(w, d) * 0.14, Math.min(w, d) * 0.18, h - bodyH, 8),
      trimMat,
      0,
      bodyH + (h - bodyH) * 0.5,
      0,
      !isWalkable
    );
    return g;
  },

  engawa: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const timberMat = materials.toon(color);
    const paperMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite);
    if (isWalkable) {
      const deckH = Math.max(0.08, h * 0.38);
      addProxyPart(g, new THREE.BoxGeometry(w, deckH, d), timberMat, 0, h - deckH * 0.5, 0, false);
      const postH = Math.max(0.05, h - deckH);
      const postW = Math.min(0.22, w * 0.12, d * 0.12);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addProxyPart(
            g,
            new THREE.BoxGeometry(postW, postH, postW),
            timberMat,
            sx * (w * 0.42),
            postH * 0.5,
            sz * (d * 0.42),
            false
          );
        }
      }
    } else {
      const plinthH = Math.min(0.28, h * 0.2);
      addProxyPart(g, new THREE.BoxGeometry(w, plinthH, d), timberMat, 0, plinthH * 0.5, 0, true);
      addProxyPart(
        g,
        new THREE.BoxGeometry(w * 0.86, h - plinthH, d * 0.72),
        paperMat,
        0,
        plinthH + (h - plinthH) * 0.5,
        0,
        true
      );
      addProxyPart(
        g,
        new THREE.BoxGeometry(w, Math.min(0.16, h * 0.12), d * 0.92),
        timberMat,
        0,
        h - Math.min(0.08, h * 0.06),
        0,
        true
      );
    }
    return g;
  },

  terrain: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const rockMat = materials.toon(color);
    const mossMat = materials.toon(LOFI_SUMMER_PALETTE.leafGreen);
    const lowerH = h * 0.68;
    const upperH = h - lowerH;
    addProxyPart(
      g,
      new THREE.CylinderGeometry(0.45, 0.5, lowerH, 7),
      rockMat,
      0,
      lowerH * 0.5,
      0,
      !isWalkable,
      [w, 1, d]
    );
    addProxyPart(
      g,
      new THREE.CylinderGeometry(0.42, 0.46, Math.max(0.08, upperH), 7),
      mossMat,
      0,
      lowerH + upperH * 0.5,
      0,
      !isWalkable,
      [w * 0.94, 1, d * 0.94]
    );
    return g;
  },

  puz: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const bronzeMat = materials.toon(color);
    const glowMat = materials.glow(LOFI_SUMMER_PALETTE.lampWarm, 0.95);
    const r = Math.min(w, d) * 0.45;
    const baseH = h * 0.62;
    addProxyPart(g, new THREE.CylinderGeometry(r * 0.78, r, baseH, 8), bronzeMat, 0, baseH * 0.5, 0, !isWalkable);
    const orbR = Math.max(0.08, Math.min(r * 0.52, (h - baseH) * 0.5));
    addProxyPart(g, new THREE.OctahedronGeometry(orbR, 0), glowMat, 0, h - orbR, 0, false);
    return g;
  },

  bookcafe: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const woodMat = materials.toon(color);
    const creamMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite);
    const baseH = h * 0.35;
    addProxyPart(g, new THREE.BoxGeometry(w, baseH, d), woodMat, 0, baseH * 0.5, 0, !isWalkable);
    addProxyPart(
      g,
      new THREE.BoxGeometry(w * 0.92, h - baseH, d * 0.82),
      creamMat,
      0,
      baseH + (h - baseH) * 0.5,
      0,
      !isWalkable
    );
    return g;
  },

  garden: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const leafMat = materials.toon(color);
    const potMat = materials.toon(LOFI_SUMMER_PALETTE.oakWarm);
    const stemH = h * 0.36;
    const r = Math.min(w, d) * 0.42;
    addProxyPart(g, new THREE.CylinderGeometry(r * 0.55, r * 0.7, stemH, 8), potMat, 0, stemH * 0.5, 0, !isWalkable);
    const crownH = h - stemH;
    addProxyPart(
      g,
      new THREE.DodecahedronGeometry(0.5, 0),
      leafMat,
      0,
      stemH + crownH * 0.5,
      0,
      !isWalkable,
      [w * 0.92, crownH, d * 0.92]
    );
    return g;
  },

  gh: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const frameMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite);
    const glassMat = materials.toon(color, { transparent: true, opacity: 0.72 });
    const plinthH = h * 0.25;
    addProxyPart(g, new THREE.BoxGeometry(w, plinthH, d), frameMat, 0, plinthH * 0.5, 0, !isWalkable);
    addProxyPart(
      g,
      new THREE.CylinderGeometry(Math.min(w, d) * 0.42, Math.min(w, d) * 0.48, h - plinthH, 8),
      glassMat,
      0,
      plinthH + (h - plinthH) * 0.5,
      0,
      false
    );
    return g;
  },

  ruin: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const stoneMat = materials.toon(color);
    const capMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite);
    const plinthH = h * 0.2;
    const capH = h * 0.18;
    const shaftH = Math.max(0.1, h - plinthH - capH);
    addProxyPart(g, new THREE.BoxGeometry(w, plinthH, d), stoneMat, 0, plinthH * 0.5, 0, !isWalkable);
    addProxyPart(
      g,
      new THREE.CylinderGeometry(Math.min(w, d) * 0.36, Math.min(w, d) * 0.42, shaftH, 8),
      stoneMat,
      0,
      plinthH + shaftH * 0.5,
      0,
      !isWalkable
    );
    addProxyPart(g, new THREE.BoxGeometry(w * 0.96, capH, d * 0.96), capMat, 0, h - capH * 0.5, 0, !isWalkable);
    return g;
  },

  vista: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const seaStoneMat = materials.toon(color);
    const peakMat = materials.toon(LOFI_SUMMER_PALETTE.leafGreen);
    const baseH = h * 0.35;
    addProxyPart(
      g,
      new THREE.CylinderGeometry(0.46, 0.5, baseH, 8),
      seaStoneMat,
      0,
      baseH * 0.5,
      0,
      !isWalkable,
      [w, 1, d]
    );
    addProxyPart(
      g,
      new THREE.ConeGeometry(0.45, h - baseH, 7),
      peakMat,
      -w * 0.16,
      baseH + (h - baseH) * 0.5,
      0,
      !isWalkable,
      [w * 0.52, 1, d * 0.72]
    );
    addProxyPart(
      g,
      new THREE.ConeGeometry(0.4, (h - baseH) * 0.72, 6),
      seaStoneMat,
      w * 0.22,
      baseH + (h - baseH) * 0.36,
      d * 0.08,
      !isWalkable,
      [w * 0.38, 1, d * 0.56]
    );
    return g;
  },

  clutter: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const mainMat = materials.toon(color);
    const accentMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite);
    const r = Math.min(w, d) * 0.34;
    addProxyPart(g, new THREE.CylinderGeometry(r * 0.8, r, h, 8), mainMat, -w * 0.12, h * 0.5, 0, !isWalkable);
    addProxyPart(
      g,
      new THREE.BoxGeometry(w * 0.42, h * 0.58, d * 0.48),
      accentMat,
      w * 0.2,
      h * 0.29,
      0,
      !isWalkable
    );
    return g;
  },

  acc: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const accentMat = materials.toon(color);
    const standMat = materials.toon(LOFI_SUMMER_PALETTE.oakWarm);
    const baseH = h * 0.26;
    const r = Math.min(w, d) * 0.4;
    addProxyPart(g, new THREE.CylinderGeometry(r * 0.7, r, baseH, 8), standMat, 0, baseH * 0.5, 0, !isWalkable);
    addProxyPart(
      g,
      new THREE.SphereGeometry(0.5, 10, 8),
      accentMat,
      0,
      baseH + (h - baseH) * 0.5,
      0,
      !isWalkable,
      [w * 0.82, h - baseH, d * 0.82]
    );
    return g;
  },

  exp: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const mainMat = materials.toon(color);
    const trimMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite);
    const plinthH = h * 0.3;
    addProxyPart(g, new THREE.BoxGeometry(w, plinthH, d), trimMat, 0, plinthH * 0.5, 0, !isWalkable);
    addProxyPart(
      g,
      new THREE.CylinderGeometry(Math.min(w, d) * 0.38, Math.min(w, d) * 0.46, h - plinthH, 8),
      mainMat,
      0,
      plinthH + (h - plinthH) * 0.5,
      0,
      !isWalkable
    );
    return g;
  },

  cozy: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const mainMat = materials.toon(color);
    const trimMat = materials.toon(LOFI_SUMMER_PALETTE.wallCream);
    const baseH = h * 0.45;
    addProxyPart(g, new THREE.BoxGeometry(w, baseH, d), mainMat, 0, baseH * 0.5, 0, !isWalkable);
    addProxyPart(
      g,
      new THREE.BoxGeometry(w * 0.84, h - baseH, d * 0.84),
      trimMat,
      0,
      baseH + (h - baseH) * 0.5,
      0,
      !isWalkable
    );
    return g;
  },

  festival: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const coralMat = materials.toon(color);
    const warmMat = materials.toon(LOFI_SUMMER_PALETTE.butterYellow);
    const baseH = h * 0.58;
    addProxyPart(g, new THREE.BoxGeometry(w * 0.86, baseH, d * 0.86), warmMat, 0, baseH * 0.5, 0, !isWalkable);
    addProxyPart(
      g,
      new THREE.ConeGeometry(Math.min(w, d) * 0.54, h - baseH, 4),
      coralMat,
      0,
      baseH + (h - baseH) * 0.5,
      0,
      !isWalkable
    );
    return g;
  },

  lighting: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const postMat = materials.toon(LOFI_SUMMER_PALETTE.woodAccent);
    const bulbMat = materials.glow(color, 1.05);
    const postH = h * 0.72;
    const r = Math.min(w, d) * 0.18;
    addProxyPart(g, new THREE.CylinderGeometry(r * 0.75, r, postH, 8), postMat, 0, postH * 0.5, 0, !isWalkable);
    const bulbR = Math.max(0.08, Math.min(w, d) * 0.32, (h - postH) * 0.5);
    addProxyPart(g, new THREE.SphereGeometry(bulbR, 10, 8), bulbMat, 0, h - bulbR, 0, false);
    return g;
  }
};

function buildSemanticProxy(
  placement: BlueprintPlacement,
  materials: MaterialToolkit,
  assets: AssetToolkit
): THREE.Object3D {
  const known = FOOTPRINT_MAP.get(placement.semanticId);
  const [w, h, d] = resolvePlacementSize(placement);
  const color = defaultColorForPlacement(placement, known);
  const sid = placement.semanticId;

  // Use rich stylized builders when semanticId matches known hero/prop shapes
  if (sid === 'bench_cozy') {
    return assets.createWoodenBench();
  }
  if (sid === 'stone_lantern_ruin' || sid === 'lamp_post' || sid === 'puzzle_pedestal') {
    const lantern = assets.createStoneLantern({ lit: false });
    const scaleY = h / 2.15;
    lantern.group.scale.setScalar(THREE.MathUtils.clamp(scaleY, 0.7, 1.55));
    return lantern.group;
  }
  if (sid === 'wildflower_cluster') {
    return assets.createFlowerCluster({ color: placement.colorHex ?? LOFI_SUMMER_PALETTE.coralSoft, count: 4 });
  }
  if (sid === 'custom_vinyl_sundial') {
    return assets.createVinylSundial().group;
  }
  if (sid === 'windmill_tower_hero') {
    return assets.createWindmill({ height: h }).group;
  }
  if (sid === 'bell_tower_hero') {
    return assets.createBellTower().group;
  }

  // Railings and fences (posts + rails + balusters instead of solid box)
  if ((sid.includes('railing') || sid.includes('fence')) && assets.createRailing) {
    const style = sid.includes('iron') ? 'iron' : sid.includes('fence') ? 'fence' : 'wood';
    return assets.createRailing({
      width: w,
      height: h,
      depth: d,
      color: placement.colorHex,
      style
    });
  }

  // Cafe / shop awnings
  if (sid.includes('awning') && assets.createAwning) {
    return assets.createAwning({
      width: w,
      height: h,
      depth: d,
      color: placement.colorHex ?? LOFI_SUMMER_PALETTE.coralSoft
    });
  }

  // Sloped roofs
  if (sid.includes('roof') && assets.createRoofSection) {
    return assets.createRoofSection({
      width: w,
      height: h,
      depth: d,
      roofColor: placement.colorHex ?? LOFI_SUMMER_PALETTE.coralSoft,
      eavesOverhang: 0.24
    });
  }

  // Vintage signposts / directional signboards
  if ((sid.includes('signpost') || sid.includes('signboard')) && assets.createSignpost) {
    return assets.createSignpost({
      width: w,
      height: h,
      depth: d,
      boardColor: placement.colorHex
    });
  }

  // Compound architectural facades for multi-story buildings, huts, pavilions, stations, chapels, booths,
  // and solid `arch_*` village buildings from `kit_arch_seaside_villages`
  const solidVillageBuilding = isSolidVillageBuilding(sid, known);
  const isArchitecturalBuilding =
    placement.role !== 'walkable' &&
    placement.role !== 'effect' &&
    known?.delivery !== 'procedural_effect' &&
    h >= 2.2 &&
    w >= 2.0 &&
    d >= 2.0 &&
    (solidVillageBuilding ||
      (!known?.walkable &&
        /(building|facade|house|shop|cafe|pavilion|hut|station|booth|chapel|tower|observatory|bookshop|inn|kiosk|hall|cottage|bakery|boathouse|shed|villa|office|gazebo)/.test(
          sid
        )));

  if (isArchitecturalBuilding && assets.createBuildingFacade) {
    const roofColor = sid.includes('chapel') || sid.includes('observatory') || sid.includes('boathouse')
      ? LOFI_SUMMER_PALETTE.hydrangeaBlue
      : sid.includes('station') || sid.includes('booth') || sid.includes('shed')
        ? LOFI_SUMMER_PALETTE.woodAccent
        : LOFI_SUMMER_PALETTE.coralSoft;
    return assets.createBuildingFacade({
      width: w,
      height: h,
      depth: d,
      wallColor: color,
      roofColor,
      hasAwning:
        sid.includes('cafe') ||
        sid.includes('shop') ||
        sid.includes('pavilion') ||
        sid.includes('bookshop') ||
        sid.includes('bakery') ||
        sid.includes('office'),
      hasSignboard:
        sid.includes('shop') ||
        sid.includes('cafe') ||
        sid.includes('station') ||
        sid.includes('bookshop') ||
        sid.includes('bakery') ||
        sid.includes('office'),
      roofStyle: sid.includes('booth') || sid.includes('observatory') ? 'flat' : 'hip',
      recessedOpenings: true,
      steppedPlinth: true,
      eavesOverhang: 0.24
    });
  }

  const group = new THREE.Group();

  // Stair / Ramp stepped visual proxy matching exact 2m x 1m / 2m x 0.5m envelope
  if (sid.includes('stair') || sid.includes('curb_step')) {
    const steps = sid.includes('curb') ? 2 : 5;
    const stepH = h / steps;
    const stepD = d / steps;
    for (let i = 0; i < steps; i++) {
      const boxH = stepH * (i + 1);
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w, boxH, stepD),
        materials.toon(color)
      );
      mesh.position.set(0, boxH * 0.5, d * 0.5 - stepD * (i + 0.5));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }

  // Genuine walkthrough archway proxy (two side pillars + top lintel so players can walk through)
  if (isWalkthroughArchway(sid, known)) {
    const pillarW = Math.min(0.45, w * 0.16);
    const lintelH = Math.min(0.55, h * 0.18);
    const left = new THREE.Mesh(new THREE.BoxGeometry(pillarW, h, d), materials.toon(color));
    left.position.set(-w * 0.5 + pillarW * 0.5, h * 0.5, 0);
    const right = new THREE.Mesh(new THREE.BoxGeometry(pillarW, h, d), materials.toon(color));
    right.position.set(w * 0.5 - pillarW * 0.5, h * 0.5, 0);
    const top = new THREE.Mesh(
      new THREE.BoxGeometry(w, lintelH, d * 1.05),
      materials.toon(LOFI_SUMMER_PALETTE.hydrangeaBlue)
    );
    top.position.set(0, h - lintelH * 0.5, 0);
    left.castShadow = right.castShadow = top.castShadow = true;
    group.add(left, right, top);
    return group;
  }

  // Round dome / fountain / shrub / stepping stone / island proxy
  if (sid.includes('dome') || sid.includes('fountain') || sid.includes('shrub') || sid.includes('altar')) {
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(w * 0.46, w * 0.5, h, 14),
      materials.toon(color)
    );
    cyl.position.y = h * 0.5;
    cyl.castShadow = true;
    cyl.receiveShadow = true;
    group.add(cyl);
    return group;
  }

  // Deterministic category proxy registry for the 653 expansion assets
  const category = resolveProxyCategory(placement, known);
  const categoryBuilder = CATEGORY_PROXY_BUILDERS[category];
  if (categoryBuilder) {
    const isWalkable = placement.role === 'walkable' || (!solidVillageBuilding && known?.walkable === true);
    const builtCategory = categoryBuilder({ w, h, d, color, isWalkable, materials });
    builtCategory.userData.proxyCategory = category;
    return builtCategory;
  }

  // Default: bottom-center pivoted semantic box at exact Godot footprint dimensions
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    materials.toon(color)
  );
  box.position.y = h * 0.5;
  box.castShadow = placement.role !== 'walkable' && !known?.walkable;
  box.receiveShadow = true;
  group.add(box);
  return group;
}

/**
 * Audits a blueprint for Godot portability:
 * - 2.0m grid alignment (advisory for structural/walkable blocks)
 * - Ground support (flags non-floating blocks suspended > 0.35m in mid-air)
 * - 2.0m passage clearance check between adjacent blocking solids
 * - Missing-asset wishlist completeness (every custom_* ID must be listed in requestedAssets)
 */
export function auditBlueprint(
  blueprint: DioramaBlueprint,
  terrainHeightSampler: (x: number, z: number) => number = () => 0
): BlueprintAuditReport {
  const gridM = blueprint.gridM ?? SPATIAL_RULES.primaryGridM;
  const minClearance = blueprint.minPassageClearanceM ?? SPATIAL_RULES.minPassageClearanceM;

  let matchedGodotKitCount = 0;
  const customSet = new Set<string>();
  const seenIds = new Set<string>();
  const duplicateIds: string[] = [];
  const invalidPlacementIds: string[] = [];
  const offGridIds: string[] = [];
  const unintendedFloatingIds: string[] = [];
  const narrowPassageWarnings: Array<{ a: string; b: string; clearanceM: number }> = [];

  const requestedIds = new Set((blueprint.requestedAssets ?? []).map((r) => r.semanticId));

  // Precompute walkable support footprints for stacked/elevated checking (tracking id to forbid self-support)
  const supportBoxes = blueprint.placements
    .filter((p) => p.role === 'walkable' || FOOTPRINT_MAP.get(p.semanticId)?.walkable)
    .map((p) => {
      const [w, h, d] = resolvePlacementSize(p);
      const baseY = p.groundSnap !== false ? terrainHeightSampler(p.position[0], p.position[2]) + p.position[1] : p.position[1];
      return {
        id: p.id,
        x: p.position[0],
        z: p.position[2],
        halfW: w * 0.55,
        halfD: d * 0.55,
        topY: baseY + h
      };
    });

  const blockingSolids: Array<{ id: string; x: number; z: number; radius: number }> = [];

  for (const p of blueprint.placements) {
    if (!p.id || seenIds.has(p.id)) {
      duplicateIds.push(p.id || '<empty>');
    } else {
      seenIds.add(p.id);
    }

    const posValid = Array.isArray(p.position) && p.position.length === 3 && p.position.every((n) => Number.isFinite(n));
    const scaleValid = !p.scale || (p.scale.length === 3 && p.scale.every((n) => Number.isFinite(n) && n > 0));
    if (!posValid || !scaleValid) {
      invalidPlacementIds.push(p.id || '<invalid>');
      continue;
    }

    const known = FOOTPRINT_MAP.get(p.semanticId);
    if (known) {
      matchedGodotKitCount++;
    } else {
      customSet.add(p.semanticId);
    }

    // Advisory 2.0m / 0.5m grid check for architectural/walkable pieces
    if (p.role === 'walkable' || known?.walkable || p.semanticId.includes('fence') || p.semanticId.includes('railing')) {
      const modX = Math.abs(p.position[0] % (gridM * 0.25));
      const modZ = Math.abs(p.position[2] % (gridM * 0.25));
      if (modX > 0.05 && Math.abs(modX - gridM * 0.25) > 0.05) {
        offGridIds.push(p.id);
      } else if (modZ > 0.05 && Math.abs(modZ - gridM * 0.25) > 0.05) {
        offGridIds.push(p.id);
      }
    }

    // Ground support check: non-floating, non-effect objects must rest on terrain or ANOTHER support slab
    if (!p.floating && p.role !== 'effect' && known?.delivery !== 'procedural_effect') {
      const terrainY = terrainHeightSampler(p.position[0], p.position[2]);
      const actualY = p.groundSnap !== false ? terrainY + p.position[1] : p.position[1];
      const gapAboveTerrain = actualY - terrainY;
      if (gapAboveTerrain > 0.35) {
        const hasSupport = supportBoxes.some(
          (s) =>
            s.id !== p.id &&
            Math.abs(p.position[0] - s.x) <= s.halfW &&
            Math.abs(p.position[2] - s.z) <= s.halfD &&
            Math.abs(actualY - s.topY) <= 0.45
        );
        if (!hasSupport) {
          unintendedFloatingIds.push(p.id);
        }
      }
    }

    // Track blocking props/landmarks for passage clearance advisory
    const [w, h, d] = resolvePlacementSize(p);
    if (
      !p.floating &&
      p.role !== 'walkable' &&
      p.role !== 'foliage' &&
      p.role !== 'effect' &&
      !known?.walkable &&
      known?.delivery !== 'procedural_effect' &&
      h >= 0.8 &&
      !isWalkthroughArchway(p.semanticId, known) &&
      !p.semanticId.includes('fence') &&
      !p.semanticId.includes('railing')
    ) {
      blockingSolids.push({
        id: p.id,
        x: p.position[0],
        z: p.position[2],
        radius: Math.max(w, d) * 0.45
      });
    }
  }

  for (let i = 0; i < blockingSolids.length; i++) {
    for (let j = i + 1; j < blockingSolids.length; j++) {
      const a = blockingSolids[i];
      const b = blockingSolids[j];
      const centerDist = Math.hypot(a.x - b.x, a.z - b.z);
      const edgeGap = centerDist - a.radius - b.radius;
      // Flag tight choke points that look like an intended gap (0.15m < gap < minClearance)
      if (edgeGap > 0.15 && edgeGap < minClearance) {
        narrowPassageWarnings.push({ a: a.id, b: b.id, clearanceM: Number(edgeGap.toFixed(2)) });
      }
    }
  }

  const customAssetIds = Array.from(customSet).sort();
  const undocumentedCustomIds = customAssetIds.filter((id) => !requestedIds.has(id));

  const passed =
    blueprint.placements.length > 0 &&
    duplicateIds.length === 0 &&
    invalidPlacementIds.length === 0 &&
    undocumentedCustomIds.length === 0 &&
    unintendedFloatingIds.length === 0;

  return {
    totalPlacements: blueprint.placements.length,
    matchedGodotKitCount,
    customAssetIds,
    undocumentedCustomIds,
    duplicateIds,
    invalidPlacementIds,
    offGridIds,
    unintendedFloatingIds,
    narrowPassageWarnings,
    passed
  };
}

/**
 * Registers CollisionWorld WalkableVolume and BlockingVolume entries derived from blueprint placements.
 * - Walkable placements register WalkableVolume ('stairs' / 'ramp' / 'box').
 * - Archway placements split into left & right pillar BlockingVolumes so the center opening stays passable.
 * - Solid non-floating, non-foliage, non-effect placements with height >= 0.6m register BlockingVolumes.
 */
export function registerBlueprintColliders(
  blueprint: DioramaBlueprint,
  collision: CollisionWorld,
  terrainHeightSampler: (x: number, z: number) => number = () => 0,
  excludeIds: ReadonlySet<string> = new Set()
): BlueprintColliderRegistrationResult {
  const walkableIds: string[] = [];
  const blockerIds: string[] = [];

  for (const p of blueprint.placements) {
    if (excludeIds.has(p.id)) continue;

    const known = FOOTPRINT_MAP.get(p.semanticId);
    const [w, h, d] = resolvePlacementSize(p);
    const groundY = p.groundSnap !== false ? terrainHeightSampler(p.position[0], p.position[2]) : 0;
    const worldY = groundY + p.position[1];
    const rotationY = p.rotationYDeg ? THREE.MathUtils.degToRad(p.rotationYDeg) : 0;
    const sid = p.semanticId;

    const solidVillageBuilding = isSolidVillageBuilding(sid, known);
    const isWalkable = p.role === 'walkable' || (!solidVillageBuilding && known?.walkable === true);
    if (isWalkable) {
      let kind: WalkableKind = 'box';
      if ((sid.includes('stair') || sid.includes('curb_step')) && !sid.includes('island')) {
        kind = 'stairs';
      } else if (sid.includes('ramp')) {
        kind = 'ramp';
      }
      const id = `bp_walk_${p.id}`;
      collision.addWalkable({
        id,
        kind,
        center: [p.position[0], worldY, p.position[2]],
        size: [w, h, d],
        rotationY,
        rampAxis: '-z'
      });
      walkableIds.push(id);
      continue;
    }

    if (
      p.floating ||
      p.role === 'foliage' ||
      p.role === 'effect' ||
      known?.delivery === 'procedural_effect' ||
      h < 0.6
    ) {
      continue;
    }

    if (isWalkthroughArchway(sid, known)) {
      const pillarW = Math.min(0.45, w * 0.16);
      const offset = w * 0.5 - pillarW * 0.5;
      const cos = Math.cos(rotationY);
      const sin = Math.sin(rotationY);

      const leftId = `bp_block_${p.id}_pillar_l`;
      const rightId = `bp_block_${p.id}_pillar_r`;
      collision.addBlocker({
        id: leftId,
        center: [p.position[0] - offset * cos, worldY, p.position[2] + offset * sin],
        size: [pillarW, h, d],
        rotationY
      });
      collision.addBlocker({
        id: rightId,
        center: [p.position[0] + offset * cos, worldY, p.position[2] - offset * sin],
        size: [pillarW, h, d],
        rotationY
      });
      blockerIds.push(leftId, rightId);
      continue;
    }

    const id = `bp_block_${p.id}`;
    collision.addBlocker({
      id,
      center: [p.position[0], worldY, p.position[2]],
      size: [w, h, d],
      rotationY
    });
    blockerIds.push(id);
  }

  return { walkableIds, blockerIds };
}

export function buildFromBlueprint(
  blueprint: DioramaBlueprint,
  materials: MaterialToolkit,
  assets: AssetToolkit,
  terrainHeightSampler: (x: number, z: number) => number = () => 0,
  skipIds: Set<string> = new Set(),
  options?: BlueprintColliderOptions & { collision?: CollisionWorld }
): BuiltBlueprintResult {
  const group = new THREE.Group();
  group.name = `blueprint_${blueprint.dioramaId}`;
  const objectsById = new Map<string, THREE.Object3D>();

  for (const p of blueprint.placements) {
    if (skipIds.has(p.id)) continue;
    const obj = buildSemanticProxy(p, materials, assets);
    obj.name = p.id;
    const groundY = p.groundSnap !== false ? terrainHeightSampler(p.position[0], p.position[2]) : 0;
    obj.position.set(p.position[0], groundY + p.position[1], p.position[2]);
    if (p.rotationYDeg) {
      obj.rotation.y = THREE.MathUtils.degToRad(p.rotationYDeg);
    }
    obj.userData.semanticId = p.semanticId;
    obj.userData.blueprintId = p.id;
    group.add(obj);
    objectsById.set(p.id, obj);
  }

  if (options?.autoCollide && options.collision) {
    const excludeIds = new Set(options.excludeCollisionIds ?? []);
    registerBlueprintColliders(blueprint, options.collision, terrainHeightSampler, excludeIds);
  }

  const audit = auditBlueprint(blueprint, terrainHeightSampler);
  return { group, objectsById, blueprint, audit };
}

export function exportBlueprintJson(blueprint: DioramaBlueprint, pretty = true): string {
  return JSON.stringify(blueprint, null, pretty ? 2 : 0) + '\n';
}

export function downloadBlueprintFile(blueprint: DioramaBlueprint): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const json = exportBlueprintJson(blueprint, true);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${blueprint.dioramaId}.blueprint.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
