import * as THREE from 'three';
import footprintRaw from '../../public/assets/godot-kit-footprint.json';
import expansionFootprintRaw from '../../public/assets/godot-expansion-footprint.json';
import type { CollisionWorld, WalkableKind } from './collision';
import { LOFI_SUMMER_PALETTE } from './palette';
import {
  buildCategoryProxy,
  isSolidVillageBuilding,
  isWalkthroughArchway,
  resolveProxyCategory,
  resolveProxyColor,
  type ProxyCategory
} from './proxy-builders';
import type { AssetToolkit, MaterialToolkit } from './types';

export {
  isSolidVillageBuilding,
  isWalkthroughArchway,
  resolveProxyCategory,
  resolveProxyColor,
  type ProxyCategory
};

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

export interface BlueprintScaleDistortionIssue {
  id: string;
  semanticId: string;
  ratios: [number, number, number];
  maxDistortion: number;
}

export const MAX_ALLOWED_SCALE_DISTORTION = 2.5;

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
  scaleDistortionIssues: BlueprintScaleDistortionIssue[];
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

function defaultColorForPlacement(placement: BlueprintPlacement, known?: GodotKitFootprint): number {
  const tags = known ? FOOTPRINT_TAGS_MAP.get(known.id) : undefined;
  return resolveProxyColor(placement, known, tags);
}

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

  // Walkable stone quay decks, plaza tiles, pavers, and timber piers
  if ((sid === 'stepped_plaza_tile' || sid === 'paver_2m') && assets.createQuayDeck) {
    return assets.createQuayDeck({
      width: w,
      height: h,
      depth: d,
      color: placement.colorHex ?? color,
      style: sid === 'paver_2m' ? 'paver' : 'plaza'
    });
  }
  if (sid === 'wooden_pier_entry' && assets.createTimberPier) {
    return assets.createTimberPier({
      width: w,
      height: h,
      depth: d,
      plankColor: placement.colorHex
    });
  }

  // Promoted custom_* mechanism & hero prop builders (D14, D17, D20, D21, D23)
  switch (sid) {
    case 'custom_miter_lock_gate':
      return assets.createMiterLockGate({ halfWidth: w * 0.5, leafHeight: h, leafThickness: Math.min(0.32, d * 0.25) }).group;
    case 'custom_sluice_paddle_wheel':
      return assets.createSluicePaddleWheel().group;
    case 'custom_wooden_canal_skiff':
      return assets.createWoodenCanalSkiff().group;
    case 'custom_canal_rain_sheet':
      return assets.createCanalRainSheet({ width: w, height: h, depth: d }).group;
    case 'custom_hinged_facade_panel':
      return assets.createHingedFacadePanel({ width: w, height: h, depth: d, centered: true, hasLatch: true }).group;
    case 'custom_sliding_floor_drawer':
      return assets.createSlidingFloorDrawer({ width: w, height: Math.min(0.32, h), depth: d, topAligned: false });
    case 'custom_dumbwaiter_hoist':
      return assets.createDumbwaiterHoist().group;
    case 'custom_masonry_chase_track':
      return assets.createMasonryChaseTrack({ height: h }).group;
    case 'custom_chrono_pendulum_bridge':
      return assets.createChronoPendulumBridge({ deckWidth: w, deckDepth: d, armLength: Math.max(3.5, h), grounded: true }).group;
    case 'custom_chrono_waterfall_stair':
      return assets.createChronoWaterfallStair({ width: w, height: h, depth: d }).group;
    case 'custom_chrono_prism_stand':
      return assets.createChronoPrismStand().group;
    case 'custom_chrono_dual_gate':
      return assets.createChronoDualGate({ width: w, height: h, depth: d, hasLintel: w >= 5.0 }).group;
    case 'custom_sonar_phase_bridge':
      return assets.createSonarPhaseBridge({ width: w, height: Math.max(0.4, h), depth: d, isStairs: h >= 1.5 }).group;
    case 'custom_harmonic_anchor_pad':
      return assets.createHarmonicAnchorPad({ radius: Math.max(0.8, w * 0.5) }).group;
    case 'custom_resonance_bronze_bell':
      return assets.createResonanceBronzeBell({ height: h }).group;
    case 'custom_tether_pulley_anchor':
      return assets.createTetherPulleyAnchor().group;
    case 'custom_wind_deflector_vane':
      return assets.createWindDeflectorVane().group;
    case 'custom_updraft_ribbon_column':
      return assets.createUpdraftRibbonColumn({ height: h, radius: Math.max(1.0, w * 0.5), initiallyVisible: true }).group;
    default:
      break;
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

  const solidVillageBuilding = isSolidVillageBuilding(sid, known);

  // Sloped roofs (exclude full village buildings such as arch_tiled_roof_gazebo_round)
  if (!solidVillageBuilding && sid.includes('roof') && assets.createRoofSection) {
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

  // Modular category proxy registry for the 653 expansion assets
  const tags = known ? FOOTPRINT_TAGS_MAP.get(known.id) : undefined;
  const category = resolveProxyCategory(placement, known, tags);
  const isWalkable = placement.role === 'walkable' || (!solidVillageBuilding && known?.walkable === true);
  const builtCategory = buildCategoryProxy(category, {
    semanticId: sid,
    kit: known?.kit,
    tags,
    w,
    h,
    d,
    color,
    isWalkable,
    materials
  });
  if (builtCategory) {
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
  const scaleDistortionIssues: BlueprintScaleDistortionIssue[] = [];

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

      // Check raw effective dimensions against local Godot footprint without the 0.05m proxy clamp
      const base = p.sizeOverride ?? known.size;
      const sc = p.scale ?? [1, 1, 1];
      const axisRatios: [number, number, number] = [1, 1, 1];
      const activeRatios: number[] = [];
      let maxAxisDistortion = 1;

      for (let axis = 0; axis < 3; axis++) {
        const knownAxis = known.size[axis];
        if (knownAxis <= 0) {
          continue;
        }
        const effectiveAxis = base[axis] * sc[axis];
        const ratio = effectiveAxis / knownAxis;
        axisRatios[axis] = Number(ratio.toFixed(3));
        activeRatios.push(ratio);
        const axisDistortion = ratio > 0 ? Math.max(ratio, 1 / ratio) : Number.POSITIVE_INFINITY;
        if (axisDistortion > maxAxisDistortion) {
          maxAxisDistortion = axisDistortion;
        }
      }

      const nonUniformSpread =
        activeRatios.length > 1
          ? Math.max(...activeRatios) / Math.min(...activeRatios)
          : 1;
      const maxDistortion = Math.max(maxAxisDistortion, nonUniformSpread);

      if (maxDistortion >= MAX_ALLOWED_SCALE_DISTORTION) {
        scaleDistortionIssues.push({
          id: p.id,
          semanticId: p.semanticId,
          ratios: axisRatios,
          maxDistortion: Number.isFinite(maxDistortion) ? Number(maxDistortion.toFixed(3)) : Number.POSITIVE_INFINITY
        });
      }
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
    unintendedFloatingIds.length === 0 &&
    scaleDistortionIssues.length === 0;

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
    scaleDistortionIssues,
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
