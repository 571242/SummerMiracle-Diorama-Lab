import * as THREE from 'three';
import type { BlueprintPlacement, GodotKitFootprint } from './blueprint';
import { LOFI_SUMMER_PALETTE, createContactShadowDecal } from './palette';
import type { MaterialToolkit, SurfaceOverlayKind } from './types';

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
  | 'atelier'
  | 'cozy'
  | 'festival'
  | 'lighting'
  | 'tabletop'
  | 'photo_studio'
  | 'wardrobe'
  | 'baseline';

export interface ProxyBuildArgs {
  semanticId?: string;
  kit?: string;
  tags?: readonly string[];
  w: number;
  h: number;
  d: number;
  color: number;
  isWalkable: boolean;
  materials: MaterialToolkit;
}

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

const EXPANSION_SUBPREFIX_CATEGORY: Record<string, ProxyCategory> = {
  exp_mh_: 'marina',
  exp_nat_: 'garden',
  exp_town_: 'bookcafe',
  exp_campus_: 'atelier',
  exp_desk_: 'tabletop',
  exp_int_: 'engawa',
  exp_dream_: 'obs',
  exp_cableway_: 'puz'
};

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
  atelier: 'atelier',
  cozy: 'cozy',
  decor: 'cozy',
  ward: 'wardrobe',
  mem: 'cozy',
  photo: 'photo_studio',
  treat: 'festival',
  fest: 'festival',
  date: 'tabletop',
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

const KIT_KEYWORD_CATEGORY: Array<[RegExp, ProxyCategory]> = [
  [/fauna/, 'fauna'],
  [/marina|harbor|pier/, 'marina'],
  [/lighthouse/, 'lh'],
  [/observatory|stargaz|dream_landmarks/, 'obs'],
  [/music|acoustic|instrument/, 'mus'],
  [/engawa|porch|tatami|interior_living/, 'engawa'],
  [/terrain|cliff|coastal_macro/, 'terrain'],
  [/puzzle|mechanism|relic/, 'puz'],
  [/bookcafe|bookstore|cafe|seaside_town/, 'bookcafe'],
  [/greenhouse|conservatory/, 'gh'],
  [/garden|botanical/, 'garden'],
  [/ruin/, 'ruin'],
  [/vista|island|distant/, 'vista'],
  [/date_props|desktop_micro/, 'tabletop'],
  [/photo_mode/, 'photo_studio'],
  [/wardrobe/, 'wardrobe'],
  [/atelier|studio|craft|memory_campus/, 'atelier'],
  [/festival|summer_fest|camp/, 'festival'],
  [/cozy_props/, 'cozy'],
  [/clutter/, 'clutter'],
  [/character_acc/, 'acc'],
  [/seaside_villages/, 'village_arch']
];

const TAG_CATEGORY_MAP: Record<string, ProxyCategory> = {
  fauna: 'fauna',
  animal: 'fauna',
  marina: 'marina',
  lighthouse: 'lh',
  observatory: 'obs',
  music: 'mus',
  instrument: 'mus',
  engawa: 'engawa',
  bridge: 'engawa',
  puzzle: 'puz',
  mechanism: 'puz',
  atelier: 'atelier',
  festival: 'festival',
  greenhouse: 'gh',
  botanical: 'garden',
  bookcafe: 'bookcafe',
  furniture: 'bookcafe',
  landmark: 'ruin',
  lighting: 'lighting',
  clutter: 'clutter',
  accessory: 'acc'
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
  atelier: 0xd69668,
  cozy: 0xd29d7a,
  festival: LOFI_SUMMER_PALETTE.coralSoft,
  lighting: LOFI_SUMMER_PALETTE.lampWarm,
  tabletop: 0xe6b89c,
  photo_studio: 0x7ca6c4,
  wardrobe: 0xd8a1b4,
  baseline: LOFI_SUMMER_PALETTE.wallCream
};

export const CATEGORY_SURFACE_MAP: Record<ProxyCategory, SurfaceOverlayKind> = {
  fauna: 'plaster',
  marina: 'timber',
  lh: 'stone',
  obs: 'stone',
  mus: 'timber',
  engawa: 'timber',
  terrain: 'stone',
  puz: 'stone',
  bookcafe: 'timber',
  garden: 'plaster',
  gh: 'plaster',
  ruin: 'stone',
  vista: 'stone',
  clutter: 'timber',
  acc: 'plaster',
  exp: 'plaster',
  village_arch: 'plaster',
  atelier: 'timber',
  cozy: 'timber',
  festival: 'timber',
  lighting: 'timber',
  tabletop: 'plaster',
  photo_studio: 'plaster',
  wardrobe: 'timber',
  baseline: 'plaster'
};

/**
 * Resolves the semantic proxy category for any placement by inspecting:
 * 1. Two-segment expansion sub-prefix (e.g. `exp_mh_`, `exp_nat_`, `exp_town_`, `exp_desk_`)
 * 2. Specific single-segment expansion ID prefix (e.g. `fauna_*`, `date_*`, `photo_*`, `ward_*`),
 *    deferring the generic `exp_*` prefix until after kit and tag checks
 * 3. Kit identifier (`known.kit`)
 * 4. Footprint `tags` from `godot-expansion-footprint.json`
 * 5. Deferred generic `exp` prefix or footprint `kind`
 */
export function resolveProxyCategory(
  placement: Pick<BlueprintPlacement, 'semanticId'>,
  known?: GodotKitFootprint,
  tags?: readonly string[]
): ProxyCategory {
  const id = placement.semanticId.toLowerCase();
  const sep = id.indexOf('_');
  let deferredPrefixCategory: ProxyCategory | null = null;

  if (sep > 0) {
    const secondSep = id.indexOf('_', sep + 1);
    if (secondSep > sep + 1) {
      const subPrefix = id.slice(0, secondSep + 1);
      const subMapped = EXPANSION_SUBPREFIX_CATEGORY[subPrefix];
      if (subMapped) {
        return subMapped;
      }
    }

    const prefix = id.slice(0, sep);
    const mapped = EXPANSION_PREFIX_CATEGORY[prefix];
    if (mapped) {
      if (mapped === 'exp') {
        deferredPrefixCategory = mapped;
      } else {
        if (mapped === 'village_arch' && isWalkthroughArchway(id, known)) {
          return 'baseline';
        }
        return mapped;
      }
    }
  }

  if (known?.kit) {
    const kit = known.kit.toLowerCase();
    for (const [pattern, category] of KIT_KEYWORD_CATEGORY) {
      if (pattern.test(kit)) {
        if (category === 'village_arch' && isWalkthroughArchway(id, known)) {
          return 'baseline';
        }
        return category;
      }
    }
  }

  const effectiveTags = tags ?? known?.tags;
  if (Array.isArray(effectiveTags)) {
    for (const rawTag of effectiveTags) {
      const cat = TAG_CATEGORY_MAP[rawTag.toLowerCase()];
      if (cat) return cat;
    }
  }

  if (deferredPrefixCategory) {
    return deferredPrefixCategory;
  }

  if (known?.kind && EXPANSION_KIND_CATEGORY[known.kind]) {
    return EXPANSION_KIND_CATEGORY[known.kind];
  }

  return 'baseline';
}

export function resolveProxyColor(
  placement: Pick<BlueprintPlacement, 'semanticId' | 'colorHex' | 'role'>,
  known?: GodotKitFootprint,
  tags?: readonly string[]
): number {
  if (placement.colorHex !== undefined) return placement.colorHex;
  const id = placement.semanticId;
  const solidVillage = isSolidVillageBuilding(id, known);
  const category = resolveProxyCategory(placement, known, tags);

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
    const bodyMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.fauna, overlayStrength: 0.65 });
    const accentMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite, { surface: 'plaster', overlayStrength: 0.55 });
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
    const mainMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.marina });
    const timberMat = materials.toon(LOFI_SUMMER_PALETTE.oakWarm, { surface: 'timber' });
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
    const brassMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.lh });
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
    const slateMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.obs });
    const brassMat = materials.toon(LOFI_SUMMER_PALETTE.butterYellow, { surface: 'stone', overlayStrength: 0.6 });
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
    const woodMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.mus });
    const trimMat = materials.toon(LOFI_SUMMER_PALETTE.butterYellow, { surface: 'timber', overlayStrength: 0.65 });
    const bodyH = h * 0.62;
    const bodyR = Math.min(w, d) * 0.42;
    addProxyPart(
      g,
      new THREE.CylinderGeometry(bodyR * 0.86, bodyR, bodyH, 10),
      woodMat,
      0,
      bodyH * 0.5,
      0,
      !isWalkable,
      [w / Math.max(0.05, bodyR * 2) * 0.88, 1, d / Math.max(0.05, bodyR * 2) * 0.78]
    );
    addProxyPart(
      g,
      new THREE.CylinderGeometry(Math.min(w, d) * 0.12, Math.min(w, d) * 0.16, h - bodyH, 8),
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
    const timberMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.engawa });
    const paperMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite, { surface: 'plaster', overlayStrength: 0.6 });
    if (isWalkable) {
      const deckH = Math.max(0.08, h * 0.38);
      addProxyPart(g, new THREE.BoxGeometry(w, deckH, d), timberMat, 0, h - deckH * 0.5, 0, false);
      const postH = Math.max(0.05, h - deckH);
      const postR = Math.min(0.11, w * 0.08, d * 0.08);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addProxyPart(
            g,
            new THREE.CylinderGeometry(postR, postR, postH, 8),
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
      const lintelH = Math.min(0.16, h * 0.12);
      const panelH = Math.max(0.06, h - plinthH - lintelH);
      addProxyPart(g, new THREE.BoxGeometry(w, plinthH, d), timberMat, 0, plinthH * 0.5, 0, true);
      addProxyPart(
        g,
        new THREE.BoxGeometry(w * 0.84, panelH, d * 0.64),
        paperMat,
        0,
        plinthH + panelH * 0.5,
        0,
        true
      );
      const postR = Math.min(0.1, w * 0.08, d * 0.14);
      for (const side of [-1, 1]) {
        addProxyPart(
          g,
          new THREE.CylinderGeometry(postR, postR, h, 8),
          timberMat,
          side * (w * 0.45),
          h * 0.5,
          0,
          true
        );
      }
      addProxyPart(g, new THREE.BoxGeometry(w, lintelH, d * 0.92), timberMat, 0, h - lintelH * 0.5, 0, true);
    }
    return g;
  },

  terrain: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const rockMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.terrain });
    const mossMat = materials.toon(LOFI_SUMMER_PALETTE.leafGreen, { surface: 'plaster', overlayStrength: 0.6 });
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
    const bronzeMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.puz });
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
    const woodMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.bookcafe });
    const creamMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite, { surface: 'plaster', overlayStrength: 0.7 });
    const baseH = h * 0.36;
    const topH = h - baseH;
    addProxyPart(g, new THREE.BoxGeometry(w, baseH, d), woodMat, 0, baseH * 0.5, 0, !isWalkable);
    addProxyPart(
      g,
      new THREE.BoxGeometry(w * 0.9, topH * 0.85, d * 0.78),
      creamMat,
      0,
      baseH + topH * 0.425,
      0,
      !isWalkable
    );
    const railR = Math.min(0.08, topH * 0.14, d * 0.12);
    const rail = addProxyPart(
      g,
      new THREE.CylinderGeometry(railR, railR, w * 0.94, 8),
      woodMat,
      0,
      h - railR,
      d * 0.32,
      !isWalkable
    );
    rail.rotation.z = Math.PI / 2;
    return g;
  },

  garden: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const leafMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.garden, overlayStrength: 0.6 });
    const potMat = materials.toon(LOFI_SUMMER_PALETTE.oakWarm, { surface: 'stone', overlayStrength: 0.8 });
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
    const frameMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite, { surface: CATEGORY_SURFACE_MAP.gh });
    const glassMat = materials.toon(color, { transparent: true, opacity: 0.72, surface: 'water', overlayStrength: 0.45 });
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
    const stoneMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.ruin });
    const capMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite, { surface: 'stone', overlayStrength: 0.75 });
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
    const seaStoneMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.vista });
    const peakMat = materials.toon(LOFI_SUMMER_PALETTE.leafGreen, { surface: 'plaster', overlayStrength: 0.6 });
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
    const mainMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.clutter });
    const accentMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite, { surface: 'plaster', overlayStrength: 0.65 });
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
    const accentMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.acc, overlayStrength: 0.65 });
    const standMat = materials.toon(LOFI_SUMMER_PALETTE.oakWarm, { surface: 'timber' });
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
    const mainMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.exp });
    const trimMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite, { surface: 'stone', overlayStrength: 0.7 });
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

  atelier: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const timberMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.atelier });
    const canvasMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite, { surface: 'plaster', overlayStrength: 0.65 });
    const accentMat = materials.toon(LOFI_SUMMER_PALETTE.hydrangeaBlue, { surface: 'plaster', overlayStrength: 0.65 });
    const standH = h * 0.42;
    const legR = Math.min(0.08, w * 0.08, d * 0.08);
    // Stylized atelier easel / craft stand with angled canvas board inside exact [w, h, d] envelope
    for (const side of [-1, 1]) {
      addProxyPart(
        g,
        new THREE.CylinderGeometry(legR * 0.85, legR, standH, 8),
        timberMat,
        side * (w * 0.34),
        standH * 0.5,
        d * 0.14,
        !isWalkable
      );
    }
    addProxyPart(
      g,
      new THREE.BoxGeometry(w * 0.88, Math.max(0.06, h * 0.12), d * 0.68),
      timberMat,
      0,
      standH,
      0,
      !isWalkable
    );
    const boardH = Math.max(0.08, h - standH);
    const board = addProxyPart(
      g,
      new THREE.BoxGeometry(w * 0.78, boardH * 0.9, Math.max(0.04, d * 0.18)),
      canvasMat,
      0,
      standH + boardH * 0.46,
      -d * 0.06,
      !isWalkable
    );
    board.rotation.x = -0.14;
    addProxyPart(
      g,
      new THREE.CylinderGeometry(Math.min(w, d) * 0.12, Math.min(w, d) * 0.14, Math.max(0.06, boardH * 0.35), 8),
      accentMat,
      w * 0.24,
      standH + boardH * 0.22,
      d * 0.2,
      !isWalkable
    );
    return g;
  },

  cozy: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const mainMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.cozy });
    const trimMat = materials.toon(LOFI_SUMMER_PALETTE.wallCream, { surface: 'plaster', overlayStrength: 0.7 });
    const baseH = h * 0.46;
    addProxyPart(g, new THREE.BoxGeometry(w, baseH, d), mainMat, 0, baseH * 0.5, 0, !isWalkable);
    const topH = h - baseH;
    addProxyPart(
      g,
      new THREE.CylinderGeometry(Math.min(w, d) * 0.34, Math.min(w, d) * 0.44, topH, 10),
      trimMat,
      0,
      baseH + topH * 0.5,
      0,
      !isWalkable
    );
    return g;
  },

  festival: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const coralMat = materials.toon(color, { surface: 'plaster', overlayStrength: 0.7 });
    const warmMat = materials.toon(LOFI_SUMMER_PALETTE.butterYellow, { surface: CATEGORY_SURFACE_MAP.festival });
    const glowMat = materials.glow(LOFI_SUMMER_PALETTE.lampWarm, 0.95);
    const baseH = h * 0.56;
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
    const lanternR = Math.max(0.05, Math.min(w, h, d) * 0.14);
    addProxyPart(
      g,
      new THREE.SphereGeometry(lanternR, 8, 6),
      glowMat,
      0,
      Math.max(lanternR, baseH - lanternR * 0.6),
      d * 0.44,
      false
    );
    return g;
  },

  lighting: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const postMat = materials.toon(LOFI_SUMMER_PALETTE.woodAccent, { surface: CATEGORY_SURFACE_MAP.lighting });
    const bulbMat = materials.glow(color, 1.05);
    const postH = h * 0.72;
    const r = Math.min(w, d) * 0.18;
    addProxyPart(g, new THREE.CylinderGeometry(r * 0.75, r, postH, 8), postMat, 0, postH * 0.5, 0, !isWalkable);
    const bulbR = Math.max(0.08, Math.min(w, d) * 0.32, (h - postH) * 0.5);
    addProxyPart(g, new THREE.SphereGeometry(bulbR, 10, 8), bulbMat, 0, h - bulbR, 0, false);
    return g;
  },

  tabletop: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const ceramicMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.tabletop, overlayStrength: 0.65 });
    const trayMat = materials.toon(LOFI_SUMMER_PALETTE.oakWarm, { surface: 'timber' });
    const linenMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite, { surface: 'plaster', overlayStrength: 0.65 });
    const trayH = h * 0.16;
    const remainH = h - trayH;
    // Compact tray base
    addProxyPart(g, new THREE.BoxGeometry(w * 0.92, trayH, d * 0.88), trayMat, 0, trayH * 0.5, 0, !isWalkable);
    // Primary tabletop dish / vessel
    const mainR = Math.min(w, d) * 0.24;
    const mainH = remainH * 0.84;
    addProxyPart(
      g,
      new THREE.CylinderGeometry(mainR * 0.82, mainR * 0.66, mainH, 10),
      ceramicMat,
      -w * 0.14,
      trayH + mainH * 0.5,
      0,
      !isWalkable
    );
    // Small lid / garnish accent on top of primary vessel
    const accentR = Math.min(mainR * 0.42, (remainH - mainH) * 0.48);
    addProxyPart(
      g,
      new THREE.SphereGeometry(accentR, 8, 6),
      linenMat,
      -w * 0.14,
      trayH + mainH + accentR,
      0,
      !isWalkable
    );
    // Secondary companion cup / saucer cluster item
    const secR = Math.min(w, d) * 0.16;
    const secH = remainH * 0.54;
    addProxyPart(
      g,
      new THREE.CylinderGeometry(secR, secR * 0.85, secH, 8),
      linenMat,
      w * 0.22,
      trayH + secH * 0.5,
      d * 0.12,
      !isWalkable
    );
    return g;
  },

  photo_studio: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const frameMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.photo_studio, overlayStrength: 0.7 });
    const backdropMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite, { surface: 'plaster', overlayStrength: 0.65 });
    const accentMat = materials.toon(LOFI_SUMMER_PALETTE.butterYellow, { surface: 'plaster', overlayStrength: 0.7 });
    const baseH = h * 0.12;
    const frameH = h - baseH;
    const frameT = Math.min(w * 0.1, 0.12);
    const frameD = Math.min(d * 0.32, 0.18);
    const topT = Math.min(frameH * 0.14, 0.12);
    // Base stand
    addProxyPart(g, new THREE.BoxGeometry(w * 0.86, baseH, d * 0.72), frameMat, 0, baseH * 0.5, 0, !isWalkable);
    // Left and right studio frame uprights
    for (const side of [-1, 1]) {
      addProxyPart(
        g,
        new THREE.BoxGeometry(frameT, frameH, frameD),
        frameMat,
        side * (w * 0.42 - frameT * 0.5),
        baseH + frameH * 0.5,
        0,
        !isWalkable
      );
    }
    // Top frame header bar
    addProxyPart(g, new THREE.BoxGeometry(w * 0.84, topT, frameD), frameMat, 0, h - topT * 0.5, 0, !isWalkable);
    // Inner matte photo backdrop panel
    const innerW = Math.max(0.01, w * 0.84 - frameT * 2);
    const innerH = Math.max(0.01, frameH - topT);
    addProxyPart(
      g,
      new THREE.BoxGeometry(innerW, innerH, frameD * 0.45),
      backdropMat,
      0,
      baseH + innerH * 0.5,
      -frameD * 0.1,
      !isWalkable
    );
    // Studio lens / reflector ring accent
    const lensR = Math.min(w * 0.14, innerH * 0.24);
    const lens = addProxyPart(
      g,
      new THREE.CylinderGeometry(lensR, lensR, frameD * 0.5, 10),
      accentMat,
      0,
      baseH + innerH * 0.56,
      frameD * 0.15,
      !isWalkable
    );
    lens.rotation.x = Math.PI / 2;
    return g;
  },

  wardrobe: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const rackMat = materials.toon(LOFI_SUMMER_PALETTE.oakWarm, { surface: CATEGORY_SURFACE_MAP.wardrobe });
    const fabricMat = materials.toon(color, { surface: 'plaster', overlayStrength: 0.65 });
    const mirrorMat = materials.toon(LOFI_SUMMER_PALETTE.linenWhite, { surface: 'plaster', overlayStrength: 0.6 });
    const baseH = h * 0.12;
    const barR = Math.min(w * 0.04, h * 0.05, d * 0.08, 0.05);
    const postH = Math.max(0.01, h - baseH - barR);
    // Stepped wardrobe base plinth
    addProxyPart(g, new THREE.BoxGeometry(w * 0.9, baseH, d * 0.78), rackMat, 0, baseH * 0.5, 0, !isWalkable);
    // Left and right rack uprights
    for (const side of [-1, 1]) {
      addProxyPart(
        g,
        new THREE.CylinderGeometry(barR, barR, postH, 8),
        rackMat,
        side * (w * 0.4 - barR),
        baseH + postH * 0.5,
        0,
        !isWalkable
      );
    }
    // Horizontal top hanging bar
    const rail = addProxyPart(
      g,
      new THREE.CylinderGeometry(barR, barR, w * 0.84, 8),
      rackMat,
      0,
      h - barR,
      0,
      !isWalkable
    );
    rail.rotation.z = Math.PI / 2;
    // Hanging garment / mirror center display panel
    addProxyPart(
      g,
      new THREE.BoxGeometry(w * 0.56, postH * 0.74, d * 0.34),
      fabricMat,
      0,
      baseH + postH * 0.46,
      0,
      !isWalkable
    );
    addProxyPart(
      g,
      new THREE.BoxGeometry(w * 0.34, postH * 0.56, d * 0.38),
      mirrorMat,
      0,
      baseH + postH * 0.48,
      0,
      !isWalkable
    );
    return g;
  },

  village_arch: ({ w, h, d, color, isWalkable, materials }) => {
    const g = new THREE.Group();
    const stuccoMat = materials.toon(color, { surface: CATEGORY_SURFACE_MAP.village_arch });
    const stoneMat = materials.toon(LOFI_SUMMER_PALETTE.shadowSoft, { surface: 'stone' });
    const timberMat = materials.toon(LOFI_SUMMER_PALETTE.oakWarm, { surface: 'timber' });
    const roofMat = materials.toon(LOFI_SUMMER_PALETTE.coralSoft, { surface: 'stone', overlayStrength: 0.75 });

    // 2-tier stepped pavilion base
    const lowerBaseH = Math.min(0.24, h * 0.08);
    const upperBaseH = Math.min(0.2, h * 0.07);
    const postBaseY = lowerBaseH + upperBaseH;
    addProxyPart(g, new THREE.BoxGeometry(w, lowerBaseH, d), stoneMat, 0, lowerBaseH * 0.5, 0, !isWalkable);
    addProxyPart(
      g,
      new THREE.BoxGeometry(w * 0.92, upperBaseH, d * 0.92),
      stuccoMat,
      0,
      lowerBaseH + upperBaseH * 0.5,
      0,
      !isWalkable
    );

    // Open pavilion corner posts
    const roofH = Math.min(1.1, h * 0.28);
    const eaveH = Math.min(0.22, roofH * 0.28);
    const postH = Math.max(0.05, h - postBaseY - roofH);
    const postW = Math.min(0.32, w * 0.1, d * 0.1);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addProxyPart(
          g,
          new THREE.BoxGeometry(postW, postH, postW),
          stuccoMat,
          sx * (w * 0.44 - postW * 0.5),
          postBaseY + postH * 0.5,
          sz * (d * 0.44 - postW * 0.5),
          !isWalkable
        );
      }
    }

    // Roof eaves fascia and pitched cap strictly inside [w, h, d]
    addProxyPart(
      g,
      new THREE.BoxGeometry(w, eaveH, d),
      timberMat,
      0,
      postBaseY + postH + eaveH * 0.5,
      0,
      !isWalkable
    );
    const capH = Math.max(0.06, roofH - eaveH);
    const roofGeo = new THREE.ConeGeometry(0.65, capH, 4);
    roofGeo.rotateY(Math.PI / 4);
    addProxyPart(
      g,
      roofGeo,
      roofMat,
      0,
      postBaseY + postH + eaveH + capH * 0.5,
      0,
      !isWalkable,
      [w, 1, d]
    );
    return g;
  }
};

const REGISTERED_PROXY_CATEGORIES: readonly ProxyCategory[] = Object.freeze(
  (Object.keys(CATEGORY_PROXY_BUILDERS) as ProxyCategory[])
    .filter((category) => typeof CATEGORY_PROXY_BUILDERS[category] === 'function')
    .sort()
);

/**
 * Returns the sorted read-only list of active modular proxy builder categories
 * registered in `CATEGORY_PROXY_BUILDERS`.
 */
export function getRegisteredProxyCategories(): readonly ProxyCategory[] {
  return REGISTERED_PROXY_CATEGORIES;
}

/**
 * Builds a low-poly procedural silhouette for the given expansion `ProxyCategory`
 * within the exact `[w, h, d]` footprint envelope and bottom-center `(0, 0, 0)` pivot.
 */
export function buildCategoryProxy(category: ProxyCategory, args: ProxyBuildArgs): THREE.Group | null {
  const builder = CATEGORY_PROXY_BUILDERS[category];
  if (!builder) return null;
  const built = builder(args);
  built.userData.proxyCategory = category;
  if (!args.isWalkable) {
    const shadowW = Math.max(0.05, args.w * 0.92);
    const shadowD = Math.max(0.05, args.d * 0.92);
    const yOffset = Math.min(0.015, Math.max(0.002, args.h * 0.15));
    const shadow = createContactShadowDecal(shadowW, shadowD, { yOffset, opacity: 0.34 });
    built.add(shadow);
  }
  return built;
}
