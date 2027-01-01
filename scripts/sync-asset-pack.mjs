#!/usr/bin/env node
/**
 * Deterministic Local Godot Asset Pack Sync CLI
 *
 * Syncs public/assets/godot-expansion-footprint.json, regenerates
 * docs/LOCAL_GODOT_EXPANSION_INDEX.md, reconciles realized kit_weblabs_custom
 * entries in docs/ASSET_PRODUCTION_WISHLIST.md, and optionally creates an
 * annotated asset-pack-v* git tag when explicitly requested with --tag.
 *
 * Uses built-in Node 22 ESM modules only (zero external dependencies).
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

export const DEFAULT_PATHS = {
  baseline: path.join(REPO_ROOT, 'public/assets/godot-kit-footprint.json'),
  footprint: path.join(REPO_ROOT, 'public/assets/godot-expansion-footprint.json'),
  index: path.join(REPO_ROOT, 'docs/LOCAL_GODOT_EXPANSION_INDEX.md'),
  wishlist: path.join(REPO_ROOT, 'docs/ASSET_PRODUCTION_WISHLIST.md')
};

export const TAG_PATTERN = /^[a-z][a-z0-9-]*$/;
export const RELEASE_TAG_PATTERN = /^asset-pack-v\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/;

export const ASSET_REGISTRY_COLUMNS = [
  'semantic_id',
  'name',
  'category',
  'params',
  'scale',
  'materials',
  'usage',
  'scene',
  'pipeline',
  'priority',
  'status'
];

export const CONTROLLED_TAG_VOCABULARY = Object.freeze({
  biome: [
    'beach',
    'campus',
    'coastal',
    'garden',
    'harbor',
    'indoor',
    'nature',
    'outdoor',
    'rural',
    'sky',
    'street'
  ],
  theme: [
    'atelier',
    'bakery',
    'bookcafe',
    'botanical',
    'camp',
    'cozy',
    'date',
    'dream',
    'engawa',
    'fantasy',
    'festival',
    'lighthouse',
    'marina',
    'memories',
    'minigame',
    'music',
    'observatory',
    'photo',
    'retro',
    'ruins',
    'summer',
    'treats',
    'village',
    'wardrobe',
    'weblabs'
  ],
  role: [
    'accessory',
    'arch',
    'architecture',
    'bridge',
    'character',
    'clutter',
    'effect',
    'fauna',
    'foliage',
    'furniture',
    'landmark',
    'lighting',
    'mechanism',
    'prop',
    'puzzle',
    'seating',
    'stairs',
    'terrain',
    'vessel',
    'vista',
    'walkable',
    'water'
  ],
  delivery: [
    'diorama-kit',
    'glb-tscn',
    'pastel-pbr',
    'procedural-effect'
  ],
  origin: [
    'baseline',
    'custom',
    'expansion'
  ]
});

export const CONTROLLED_TAG_SET = new Set(
  Object.values(CONTROLLED_TAG_VOCABULARY).flat()
);

/** Deterministic ASCII/codepoint sort (locale-independent). */
function compareAscii(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

const KIT_TAG_RULES = {
  kit_arch_seaside_villages: ['architecture', 'coastal', 'outdoor', 'village'],
  kit_character_acc_hair_audio_p2: ['accessory', 'character', 'music'],
  kit_character_acc_hair_face_mega: ['accessory', 'character'],
  kit_character_acc_handheld_treats_p2: ['accessory', 'character', 'treats'],
  kit_character_acc_leg_waist_p2: ['accessory', 'character'],
  kit_character_acc_outfit_extras_mega: ['accessory', 'character', 'wardrobe'],
  kit_character_acc_summer_p3: ['accessory', 'character', 'summer'],
  kit_character_acc_ten_outfits_p4: ['accessory', 'character', 'wardrobe'],
  kit_character_accessories_body: ['accessory', 'character', 'summer'],
  kit_character_accessories_fantasy: ['accessory', 'character', 'fantasy'],
  kit_character_accessories_head: ['accessory', 'character', 'summer'],
  kit_character_accessories_jewelry: ['accessory', 'character'],
  kit_character_accessories_seasonal: ['accessory', 'character', 'summer'],
  kit_clutter_daily_life: ['clutter', 'cozy', 'prop', 'street'],
  kit_clutter_indoor_livedin_p2: ['clutter', 'cozy', 'indoor', 'prop'],
  kit_clutter_nature_scatter: ['clutter', 'nature', 'outdoor', 'prop'],
  kit_clutter_street_grime_p2: ['clutter', 'outdoor', 'prop', 'street'],
  kit_diorama_lighting_foliage_hero: ['botanical', 'outdoor'],
  kit_exp_cozy_props: ['cozy', 'prop', 'summer'],
  kit_exp_desktop_micro: ['cozy', 'indoor', 'prop', 'retro'],
  kit_exp_dream_landmarks: ['dream', 'landmark', 'sky'],
  kit_exp_festival_retro: ['festival', 'outdoor', 'retro', 'street'],
  kit_exp_interior_living: ['cozy', 'furniture', 'indoor'],
  kit_exp_mechanisms_world: ['mechanism', 'outdoor', 'puzzle'],
  kit_exp_memory_campus: ['campus', 'memories', 'retro'],
  kit_exp_music_harbor: ['coastal', 'harbor', 'music', 'outdoor'],
  kit_exp_nature_botanical: ['botanical', 'foliage', 'nature', 'outdoor'],
  kit_exp_seaside_town: ['coastal', 'outdoor', 'summer', 'village'],
  kit_fauna_aquatic_insects: ['fauna', 'nature', 'outdoor', 'water'],
  kit_fauna_pets_birds: ['cozy', 'fauna', 'nature'],
  kit_g2_artisan_atelier_props: ['atelier', 'indoor', 'prop'],
  kit_g2_bakery_cafe_treats: ['bakery', 'bookcafe', 'indoor', 'prop', 'treats'],
  kit_g2_basecamp_cozy_decor: ['cozy', 'indoor', 'prop'],
  kit_g2_beach_station_summer: ['beach', 'coastal', 'outdoor', 'summer'],
  kit_g2_cozy_minigames_props: ['cozy', 'indoor', 'minigame', 'prop'],
  kit_g2_engawa_summer_villa: ['architecture', 'engawa', 'outdoor', 'summer'],
  kit_g2_festival_night_market: ['festival', 'outdoor', 'summer'],
  kit_g2_firstperson_date_props: ['cozy', 'date', 'prop', 'summer'],
  kit_g2_garden_courtyard_arch: ['architecture', 'botanical', 'garden', 'outdoor'],
  kit_g2_glasshouse_botanical: ['architecture', 'botanical', 'garden', 'indoor'],
  kit_g2_marina_floating_pier: ['coastal', 'harbor', 'marina', 'outdoor', 'water'],
  kit_g2_music_instruments_room: ['indoor', 'music', 'prop'],
  kit_g2_observatory_planetarium: ['indoor', 'observatory'],
  kit_g2_photo_mode_studio: ['indoor', 'photo', 'prop'],
  kit_g2_puzzle_relics_p2: ['mechanism', 'puzzle', 'ruins'],
  kit_g2_seaside_bookcafe_arch: ['architecture', 'bookcafe', 'coastal', 'indoor'],
  kit_g2_seaside_lighthouse_interior: ['coastal', 'indoor', 'lighthouse'],
  kit_g2_sky_island_ruins: ['architecture', 'landmark', 'ruins', 'sky'],
  kit_g2_stargazing_camp: ['camp', 'nature', 'observatory', 'outdoor'],
  kit_g2_summer_memories_keepsakes: ['cozy', 'memories', 'prop', 'summer'],
  kit_g2_summer_wardrobe_display: ['indoor', 'prop', 'summer', 'wardrobe'],
  kit_terrain_coastal_macro: ['coastal', 'outdoor', 'terrain'],
  kit_vista_islands_vessels: ['coastal', 'outdoor', 'vista'],
  kit_weblabs_custom: ['custom', 'weblabs']
};

const KIND_TAG_RULES = {
  scene_expansion: ['expansion'],
  character_accessory: ['accessory', 'character', 'expansion'],
  clutter: ['clutter', 'expansion', 'prop'],
  fauna_pastel_pbr: ['expansion', 'fauna', 'pastel-pbr'],
  pastel_pbr_props: ['expansion', 'pastel-pbr', 'prop'],
  terrain_macro: ['expansion', 'terrain'],
  vista_distant: ['expansion', 'vista'],
  weblabs_custom: ['custom', 'expansion', 'weblabs']
};

const RENDER_MODE_TAG_RULES = {
  diorama_kit: ['diorama-kit'],
  accessory: ['accessory']
};

const DELIVERY_TAG_RULES = {
  'glb+tscn': ['glb-tscn'],
  procedural_effect: ['effect', 'procedural-effect']
};

const ID_KEYWORD_RULES = [
  { pattern: /(^|_)(lamp|lamps|lantern|light|festoon|bollard|beacon|fresnel|toro|firefly|sparkler|projector|neon|candle)(_|$)/, tags: ['lighting'] },
  { pattern: /(^|_)(archway|arched|gate|torii|doorway|portal|colonnade|pergola)(_|$)|_arch(_|$)/, tags: ['arch'] },
  { pattern: /(^|_)(bridge|overbridge|gangway|starbridge|boardwalk|aqueduct|causeway)(_|$)/, tags: ['bridge'] },
  { pattern: /(^|_)(stair|stairs|staircase|stairway|steps|ladder|ramp)(_|$)/, tags: ['stairs'] },
  { pattern: /(^|_)(bench|chair|sofa|loveseat|stool|lounger|loungers|cushion|cushions|zabuton|hammock|daybed|swing)(_|$)/, tags: ['seating'] },
  { pattern: /(^|_)(desk|table|shelf|bookshelf|cabinet|counter|bar|wardrobe|armoire|mirror|console|chest|stand|rack|dresser)(_|$)/, tags: ['furniture'] },
  { pattern: /(^|_)(tree|cherry|cypress|pampas|fern|moss|lavender|lemon|wisteria|bamboo|hydrangea|ivy|lotus|olive|sunflower|willow|monstera|bougainvillea|flower|blossom|bloom|shrub|bush|vine|vines|herb|herbs|bonsai|terrarium|planter|citrus|clover)(_|$)/, tags: ['foliage', 'botanical'] },
  { pattern: /(^|_)(skiff|yacht|ferry|freighter|dinghy|kayak|ship|sail|vessel|buoy)(_|$)|(?<!takoyaki_)boat(_|$)/, tags: ['vessel', 'coastal'] },
  { pattern: /(^|_)(water|pond|pool|tide|tidepool|canal|fountain|basin|well|cistern|rainwater|sea|ocean|harbor|marina|pier|dock|pontoon|coastal|beach|seaside|lighthouse|driftwood|seashell|seashells|starfish)(_|$)/, tags: ['coastal'] },
  { pattern: /(^|_)(water|pond|pool|tide|tidepool|canal|fountain|basin|well|cistern|rainwater|puddle|swim|aqua|koi|goldfish|ducklings|frog|turtle)(_|$)/, tags: ['water'] },
  { pattern: /(^|_)(tower|belltower|chapel|dome|lighthouse|monument|orrery|gazebo|stage|pavilion|tram|sundial|observatory|clocktower)(_|$)/, tags: ['landmark'] },
  { pattern: /(^|_)(gear|pulley|lever|wheel|sluice|cableway|gondola|turntable|pendulum|clock|dial|crank|prism|mirror|keystone|anemometer|console|kiosk)(_|$)|_(align|clock|lift|sight|ripple)_ring(_|$)/, tags: ['mechanism'], skipKinds: ['character_accessory'] },
  { pattern: /(^|_)(puzzle|puz|prism|keystone|constellation|astrolabe|sundial|relic|align)(_|$)/, tags: ['puzzle'] },
  { pattern: /(^|_)(beam|ripple|flock|glow|steam|mist)(_|$)|wind_ribbon|ribbon_stream/, tags: ['effect'], skipKinds: ['character_accessory'] },
  { pattern: /(^|_)(house|cottage|villa|shed|storefront|wall|roof|window|balcony|veranda|fireplace|shoji|booth|stall|hut|shelter|tent|bay)(_|$)|^arch_/, tags: ['architecture'] },
  { pattern: /(^|_)(music|violin|guitar|cello|piano|keyboard|flute|ukulele|taiko|drum|kalimba|gramophone|vinyl|cassette|synth|metronome|mic|harp|melodica|tambourine|bandstand)(_|$)/, tags: ['music'] },
  { pattern: /(^|_)(festival|fest|yatai|tanzaku|omikuji|ema|shrine|torii|bon|firework|takoyaki|dango|ramune)(_|$)|festival_mask/, tags: ['festival'] },
  { pattern: /(^|_)(obs|observatory|telescope|planetarium|starlight|celestial|zodiac|astrolabe|astronomical|stargazing)(_|$)/, tags: ['observatory'] },
  { pattern: /(^|_)(bookcafe|bookshelf|cafe|coffee|espresso|bakery|pastry|tea|gelato|latte|cake|tart|pancake|croissant|macaron|donut|crepe|shortcake|bento|soda)(_|$)/, tags: ['bookcafe'] },
  { pattern: /(^|_)(cliff|rock|stone|island|terrain|debris|gravel|pebble)(_|$)/, tags: ['terrain'] }
];

export function normalizeTags(tags) {
  if (!Array.isArray(tags)) return [];
  const valid = new Set();
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const normalized = raw.trim().toLowerCase();
    if (TAG_PATTERN.test(normalized)) {
      valid.add(normalized);
    }
  }
  return Array.from(valid).sort(compareAscii);
}

export function deriveFootprintTags(item, preservedTags = []) {
  const tags = new Set();

  // Preserve valid owner-curated tags
  for (const t of normalizeTags(preservedTags)) {
    tags.add(t);
  }
  if (Array.isArray(item.tags)) {
    for (const t of normalizeTags(item.tags)) {
      tags.add(t);
    }
  }

  // Kit-level rules
  const kitTags = KIT_TAG_RULES[item.kit];
  if (kitTags) {
    for (const t of kitTags) tags.add(t);
  }

  // Kind, renderMode, delivery, walkable
  const kindTags = KIND_TAG_RULES[item.kind];
  if (kindTags) {
    for (const t of kindTags) tags.add(t);
  }
  const modeTags = RENDER_MODE_TAG_RULES[item.renderMode];
  if (modeTags) {
    for (const t of modeTags) tags.add(t);
  }
  const deliveryTags = DELIVERY_TAG_RULES[item.delivery];
  if (deliveryTags) {
    for (const t of deliveryTags) tags.add(t);
  }
  if (item.walkable === true) {
    tags.add('walkable');
  }

  // ID keyword rules
  const idLower = String(item.id || '').toLowerCase();
  for (const rule of ID_KEYWORD_RULES) {
    if (rule.skipKinds && rule.skipKinds.includes(item.kind)) continue;
    if (rule.pattern.test(idLower)) {
      for (const t of rule.tags) tags.add(t);
    }
  }

  // Ensure every item has at least one role tag
  const hasRoleTag = CONTROLLED_TAG_VOCABULARY.role.some((role) => tags.has(role));
  if (!hasRoleTag) {
    tags.add('prop');
  }

  return Array.from(tags).sort(compareAscii);
}

export function validateFootprintItem(item, index, baselineIds) {
  const errors = [];
  if (!item || typeof item !== 'object') {
    return [`Item #${index}: must be an object`];
  }
  if (typeof item.id !== 'string' || item.id.trim().length < 3) {
    errors.push(`Item #${index}: invalid or missing id`);
  } else if (baselineIds.has(item.id)) {
    errors.push(`Item "${item.id}": collides with baseline 72-kit footprint ID`);
  }
  if (typeof item.kit !== 'string' || !item.kit.startsWith('kit_')) {
    errors.push(`Item "${item.id ?? index}": kit must start with "kit_" (got "${item.kit}")`);
  }
  if (
    !Array.isArray(item.size) ||
    item.size.length !== 3 ||
    !item.size.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)
  ) {
    errors.push(`Item "${item.id ?? index}": size must be [w, h, d] of 3 positive finite numbers`);
  }
  if (typeof item.delivery !== 'string' || item.delivery.trim().length === 0) {
    errors.push(`Item "${item.id ?? index}": delivery must be a non-empty string`);
  }
  if (item.tags !== undefined) {
    if (!Array.isArray(item.tags)) {
      errors.push(`Item "${item.id ?? index}": tags must be an array when present`);
    } else {
      for (const t of item.tags) {
        if (typeof t !== 'string' || !TAG_PATTERN.test(t)) {
          errors.push(`Item "${item.id ?? index}": invalid tag "${t}" (must match ${TAG_PATTERN})`);
        }
      }
    }
  }
  return errors;
}

function canonicalizeItem(item, tags) {
  const ordered = {
    id: item.id,
    kit: item.kit
  };
  if (item.kind !== undefined) ordered.kind = item.kind;
  if (item.renderMode !== undefined) ordered.renderMode = item.renderMode;
  ordered.size = item.size.map((n) => Number(n));
  ordered.delivery = item.delivery;
  if (item.resPath !== undefined) ordered.resPath = item.resPath;
  if (item.walkable === true) ordered.walkable = true;
  if (item.anim !== undefined) ordered.anim = item.anim;
  if (Array.isArray(item.snap) && item.snap.length > 0) ordered.snap = [...item.snap];
  ordered.tags = tags;
  return ordered;
}

export function syncAssetPackData({ existingManifest, baselineManifest, inputManifest = null }) {
  const baselineItems = Array.isArray(baselineManifest?.items) ? baselineManifest.items : [];
  const baselineIds = new Set(baselineItems.map((i) => i.id));

  const existingItems = Array.isArray(existingManifest?.items) ? existingManifest.items : [];
  const mergedById = new Map();
  const preservedTagsById = new Map();

  for (let i = 0; i < existingItems.length; i++) {
    const item = existingItems[i];
    const errs = validateFootprintItem(item, i, baselineIds);
    if (errs.length > 0) {
      throw new Error(`Existing footprint validation failed:\n${errs.join('\n')}`);
    }
    if (mergedById.has(item.id)) {
      throw new Error(`Duplicate ID in existing footprint manifest: "${item.id}"`);
    }
    mergedById.set(item.id, item);
    if (Array.isArray(item.tags)) {
      preservedTagsById.set(item.id, item.tags);
    }
  }

  let addedCount = 0;
  let updatedCount = 0;

  if (inputManifest !== null) {
    const incomingItems = Array.isArray(inputManifest)
      ? inputManifest
      : Array.isArray(inputManifest?.items)
        ? inputManifest.items
        : null;
    if (!incomingItems) {
      throw new Error('Input manifest must be a JSON array or an object with an "items" array');
    }

    const seenIncoming = new Set();
    for (let i = 0; i < incomingItems.length; i++) {
      const incoming = incomingItems[i];
      const errs = validateFootprintItem(incoming, i, baselineIds);
      if (errs.length > 0) {
        throw new Error(`Input manifest validation failed:\n${errs.join('\n')}`);
      }
      if (seenIncoming.has(incoming.id)) {
        throw new Error(`Duplicate ID in input manifest: "${incoming.id}"`);
      }
      seenIncoming.add(incoming.id);

      const prior = mergedById.get(incoming.id);
      if (!prior) {
        addedCount++;
        mergedById.set(incoming.id, incoming);
      } else {
        updatedCount++;
        // Merge incoming fields onto prior while preserving prior owner-curated tags
        mergedById.set(incoming.id, {
          ...prior,
          ...incoming,
          tags: Array.isArray(incoming.tags) ? incoming.tags : prior.tags
        });
      }
    }
  }

  const sortedItems = Array.from(mergedById.values())
    .sort((a, b) => compareAscii(a.kit, b.kit) || compareAscii(a.id, b.id))
    .map((item) => {
      const preserved = preservedTagsById.get(item.id) ?? [];
      const tags = deriveFootprintTags(item, preserved);
      return canonicalizeItem(item, tags);
    });

  const updatedAt =
    (inputManifest && !Array.isArray(inputManifest) && typeof inputManifest.updatedAt === 'string' && inputManifest.updatedAt.trim()) ||
    existingManifest.updatedAt ||
    '2027-01-01';

  const nextManifest = {
    version: existingManifest.version ?? '1.0',
    updatedAt,
    source: existingManifest.source ?? 'Game02_SummerMiracle/game/.scratch/expansion_library_qa/expansion_qa_report.json + kit_weblabs_manifest.json',
    legacyBaselineCount: baselineItems.length,
    expansionCount: sortedItems.length,
    totalLocalGodotAssets: baselineItems.length + sortedItems.length,
    coordinateSystem: existingManifest.coordinateSystem ?? 'Y-up, North=-Z, 1 unit = 1 meter, pivot bottom-center (0, 0, 0)',
    usagePolicy: existingManifest.usagePolicy ?? '',
    items: sortedItems
  };

  return {
    manifest: nextManifest,
    stats: {
      baselineCount: baselineItems.length,
      expansionCount: sortedItems.length,
      totalCount: baselineItems.length + sortedItems.length,
      addedCount,
      updatedCount
    }
  };
}

function formatDims(size) {
  return `${size[0]}×${size[1]}×${size[2]}`;
}

export function renderExpansionIndexMarkdown(manifest) {
  const items = manifest.items;
  const legacyCount = manifest.legacyBaselineCount ?? 72;
  const expansionCount = items.length;
  const totalCount = legacyCount + expansionCount;
  const updatedAt = manifest.updatedAt ?? '2027-01-01';

  const byKit = new Map();
  const tagStats = new Map();

  for (const item of items) {
    if (!byKit.has(item.kit)) byKit.set(item.kit, []);
    byKit.get(item.kit).push(item);

    for (const tag of item.tags ?? []) {
      if (!tagStats.has(tag)) tagStats.set(tag, []);
      tagStats.get(tag).push(item.id);
    }
  }

  const kitNames = Array.from(byKit.keys()).sort(compareAscii);

  const lines = [];
  lines.push(`# 本地 Godot 4.8 扩充资产对齐索引（${expansionCount} 件扩充 + ${legacyCount} 件基线 = ${totalCount} 件实测可用）`);
  lines.push('');
  lines.push(`> **更新日期**：${updatedAt}  `);
  lines.push(`> **机器可读尺寸数据源**：[public/assets/godot-expansion-footprint.json](../public/assets/godot-expansion-footprint.json)（与 ${legacyCount} 件基准 [godot-kit-footprint.json](../public/assets/godot-kit-footprint.json) 合计 **${totalCount} 件**）  `);
  lines.push('> **自动生成说明**：本文件由 `npm run assets:sync`（`scripts/sync-asset-pack.mjs`）确定性生成，请勿手工漂移；CI 与本地可通过 `npm run assets:sync:check` 校验零漂移。  ');
  lines.push('> **核心使用原则**：下表所有 `semanticId` 均已在本地 Godot 4.8 Forward+ 工程中以 Blender 5.3 建好高精 `.glb` + `.tscn` 并通过 100% 实机验收。搭新箱庭时，**建筑、地形、海岛远景、花草灯光、家具、杂物、动物、露营/缘侧/码头/书店/花房/天文台/灯塔组件请直接选用下表真实 `semanticId`**，`src/engine/blueprint.ts` 会自动按真实米制尺寸占位且通过 `auditBlueprint()`，后期迁回 Godot 时即可 **1:1 零误差无损替换为真高精模型**。也可直接调用 `queryLocalGodotFootprints({ tags, matchAll })` 按标签多维检索！仅把 `custom_*` 留给真正独创的新机制机关。');
  lines.push('');
  lines.push(`## 套件总览（${kitNames.length} 个扩充套件 · ${expansionCount} 件）`);
  lines.push('');
  lines.push('| 套件 (kit) | 类别 (kind) | 材质模式 | 件数 | 代表标签 | 代表 semanticId（括号内为实测 W×H×D m） |');
  lines.push('| :--- | :--- | :--- | ---: | :--- | :--- |');

  for (const kit of kitNames) {
    const kitItems = byKit.get(kit);
    const kind = kitItems[0]?.kind ?? 'scene_expansion';
    const renderMode = kitItems[0]?.renderMode ?? 'diorama_kit';

    const kitTagCounts = new Map();
    for (const item of kitItems) {
      for (const tag of item.tags ?? []) {
        if (tag === 'expansion' || tag === 'glb-tscn' || tag === 'diorama-kit') continue;
        kitTagCounts.set(tag, (kitTagCounts.get(tag) ?? 0) + 1);
      }
    }
    const topTags = Array.from(kitTagCounts.entries())
      .sort((a, b) => b[1] - a[1] || compareAscii(a[0], b[0]))
      .slice(0, 4)
      .map(([tag]) => `\`${tag}\``)
      .join(', ');

    const samples = kitItems
      .slice(0, 4)
      .map((item) => `\`${item.id}\` (${formatDims(item.size)})`)
      .join(', ');
    const suffix = kitItems.length > 4 ? ` …（共 ${kitItems.length} 件）` : '';

    lines.push(`| ${kit} | ${kind} | ${renderMode} | ${kitItems.length} | ${topTags} | ${samples}${suffix} |`);
  }

  lines.push('');
  lines.push(`## 标签分面总览（Tag Facets · 共 ${tagStats.size} 个受控标签）`);
  lines.push('');
  lines.push('| 标签 (tag) | 覆盖件数 | 代表 semanticId |');
  lines.push('| :--- | ---: | :--- |');

  const sortedTags = Array.from(tagStats.entries()).sort((a, b) => b[1].length - a[1].length || compareAscii(a[0], b[0]));
  for (const [tag, ids] of sortedTags) {
    const sampleIds = ids
      .slice(0, 4)
      .map((id) => `\`${id}\``)
      .join(', ');
    lines.push(`| \`${tag}\` | ${ids.length} | ${sampleIds} |`);
  }

  lines.push('');
  lines.push(`## 全量 ${expansionCount} 件 semanticId 速查（按套件分组）`);
  lines.push('');

  for (const kit of kitNames) {
    const kitItems = byKit.get(kit);
    const kind = kitItems[0]?.kind ?? 'scene_expansion';
    lines.push(`### ${kit}（${kitItems.length} 件｜${kind}）`);
    const entryList = kitItems.map((item) => {
      const walkableSuffix = item.walkable ? ' [walkable]' : '';
      const displayTags = (item.tags ?? []).filter(
        (t) => t !== 'expansion' && t !== 'glb-tscn' && t !== 'diorama-kit'
      );
      const tagSuffix = displayTags.length > 0 ? ` {${displayTags.join(', ')}}` : '';
      return `${item.id} (${formatDims(item.size)}m${walkableSuffix})${tagSuffix}`;
    });
    lines.push(entryList.join(', '));
    lines.push('');
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

function splitMarkdownRow(line) {
  const trimmed = line.trim();
  const withoutOuterPipes = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  return withoutOuterPipes.split('|').map((cell) => cell.trim());
}

function unwrapBackticks(raw) {
  const match = raw.trim().match(/^`([^`]+)`$/);
  return match ? match[1].trim() : null;
}

function isSeparatorRow(cells) {
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

export function reconcileWishlistMarkdown(markdown, realizedWeblabsIds) {
  const realizedSet = new Set(realizedWeblabsIds);
  const lines = markdown.split(/\r?\n/);
  const updatedLines = [];
  const flippedIds = [];
  const foundRealizedIds = new Set();

  let inTable = false;
  let expectingSeparator = false;
  let headerValid = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed.startsWith('|')) {
      inTable = false;
      expectingSeparator = false;
      headerValid = false;
      updatedLines.push(line);
      continue;
    }

    const cells = splitMarkdownRow(trimmed);

    if (!inTable) {
      inTable = true;
      expectingSeparator = true;
      headerValid =
        cells.length === ASSET_REGISTRY_COLUMNS.length &&
        ASSET_REGISTRY_COLUMNS.every((col, idx) => cells[idx] === col);
      updatedLines.push(line);
      continue;
    }

    if (expectingSeparator) {
      expectingSeparator = false;
      if (!isSeparatorRow(cells) || cells.length !== ASSET_REGISTRY_COLUMNS.length) {
        headerValid = false;
      }
      updatedLines.push(line);
      continue;
    }

    if (!headerValid || cells.length !== ASSET_REGISTRY_COLUMNS.length) {
      updatedLines.push(line);
      continue;
    }

    const semanticId = unwrapBackticks(cells[0]);
    const status = unwrapBackticks(cells[10]);

    if (semanticId && realizedSet.has(semanticId)) {
      foundRealizedIds.add(semanticId);
      if (status === '待制作') {
        cells[10] = '`已实现`';
        flippedIds.push(semanticId);
        updatedLines.push(`| ${cells.join(' | ')} |`);
        continue;
      }
    }

    updatedLines.push(line);
  }

  return {
    markdown: updatedLines.join('\n'),
    flippedIds,
    foundRealizedIds: Array.from(foundRealizedIds).sort(compareAscii)
  };
}

export function parseCliArgs(argv) {
  const opts = {
    input: null,
    dryRun: false,
    check: false,
    tag: null,
    baseline: DEFAULT_PATHS.baseline,
    footprint: DEFAULT_PATHS.footprint,
    index: DEFAULT_PATHS.index,
    wishlist: DEFAULT_PATHS.wishlist
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--check') {
      opts.check = true;
    } else if (arg === '--input') {
      opts.input = argv[++i] ?? null;
      if (!opts.input) throw new Error('--input requires a file path');
    } else if (arg === '--tag') {
      opts.tag = argv[++i] ?? null;
      if (!opts.tag) throw new Error('--tag requires a release tag name (e.g. asset-pack-v1.0.0)');
    } else if (arg === '--footprint') {
      opts.footprint = path.resolve(argv[++i] ?? '');
    } else if (arg === '--baseline') {
      opts.baseline = path.resolve(argv[++i] ?? '');
    } else if (arg === '--index') {
      opts.index = path.resolve(argv[++i] ?? '');
    } else if (arg === '--wishlist') {
      opts.wishlist = path.resolve(argv[++i] ?? '');
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else {
      throw new Error(`Unknown CLI option: ${arg}`);
    }
  }

  if (opts.tag && !RELEASE_TAG_PATTERN.test(opts.tag)) {
    throw new Error(`Invalid --tag "${opts.tag}": must match ${RELEASE_TAG_PATTERN} (e.g. asset-pack-v1.0.0)`);
  }
  if (opts.check && opts.tag) {
    throw new Error('--tag cannot be combined with --check');
  }

  return opts;
}

export function runAssetSync(opts) {
  const baselineRaw = readFileSync(opts.baseline, 'utf8');
  const existingFootprintRaw = readFileSync(opts.footprint, 'utf8');
  const existingIndexRaw = readFileSync(opts.index, 'utf8');
  const existingWishlistRaw = readFileSync(opts.wishlist, 'utf8');

  const baselineManifest = JSON.parse(baselineRaw);
  const existingManifest = JSON.parse(existingFootprintRaw);
  const inputManifest = opts.input ? JSON.parse(readFileSync(path.resolve(opts.input), 'utf8')) : null;

  const { manifest, stats } = syncAssetPackData({
    existingManifest,
    baselineManifest,
    inputManifest
  });

  const nextFootprintRaw = `${JSON.stringify(manifest, null, 2)}\n`;
  const nextIndexRaw = renderExpansionIndexMarkdown(manifest);

  const realizedWeblabsIds = manifest.items
    .filter((item) => item.kit === 'kit_weblabs_custom')
    .map((item) => item.id);

  const wishlistResult = reconcileWishlistMarkdown(existingWishlistRaw, realizedWeblabsIds);
  const nextWishlistRaw = wishlistResult.markdown;

  const footprintChanged = existingFootprintRaw !== nextFootprintRaw;
  const indexChanged = existingIndexRaw !== nextIndexRaw;
  const wishlistChanged = existingWishlistRaw !== nextWishlistRaw;
  const hasAnyDrift = footprintChanged || indexChanged || wishlistChanged;

  const summary = {
    stats,
    footprintChanged,
    indexChanged,
    wishlistChanged,
    hasAnyDrift,
    flippedWishlistIds: wishlistResult.flippedIds,
    realizedWeblabsCount: realizedWeblabsIds.length
  };

  if (opts.check) {
    return summary;
  }

  if (opts.dryRun) {
    return summary;
  }

  if (footprintChanged) {
    writeFileSync(opts.footprint, nextFootprintRaw, 'utf8');
  }
  if (indexChanged) {
    writeFileSync(opts.index, nextIndexRaw, 'utf8');
  }
  if (wishlistChanged) {
    writeFileSync(opts.wishlist, nextWishlistRaw, 'utf8');
  }

  if (opts.tag) {
    const existingTag = execFileSync('git', ['tag', '-l', opts.tag], {
      cwd: REPO_ROOT,
      encoding: 'utf8'
    }).trim();
    if (existingTag === opts.tag) {
      throw new Error(`Git tag "${opts.tag}" already exists`);
    }
    const message = `Asset pack sync ${opts.tag} (${stats.expansionCount} expansion + ${stats.baselineCount} baseline = ${stats.totalCount} local Godot assets)`;
    execFileSync('git', ['tag', '-a', opts.tag, '-m', message], {
      cwd: REPO_ROOT,
      stdio: 'inherit'
    });
  }

  return summary;
}

function printHelp() {
  console.log(`Usage: node scripts/sync-asset-pack.mjs [options]

Options:
  --input <path>     Merge a Godot expansion export JSON into godot-expansion-footprint.json
  --dry-run          Print planned updates without writing files or creating git tags
  --check            Verify zero drift across footprint JSON, index markdown, and wishlist (exit non-zero on drift)
  --tag <v-tag>      Create an annotated git tag matching asset-pack-vX.Y.Z (opt-in only)
  --help, -h         Show this help message`);
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  const result = runAssetSync(opts);

  if (opts.check) {
    if (result.hasAnyDrift) {
      console.error('[assets:sync:check] Drift detected:');
      if (result.footprintChanged) console.error(`  - ${opts.footprint} is out of sync (tags/sorting/counts)`);
      if (result.indexChanged) console.error(`  - ${opts.index} is out of sync`);
      if (result.wishlistChanged) {
        console.error(
          `  - ${opts.wishlist} has unreconciled kit_weblabs_custom rows: ${result.flippedWishlistIds.join(', ')}`
        );
      }
      console.error('Run `npm run assets:sync` to regenerate.');
      process.exit(1);
    }
    console.log(
      `[assets:sync:check] OK — ${result.stats.expansionCount} expansion + ${result.stats.baselineCount} baseline = ${result.stats.totalCount} assets synced, ${result.realizedWeblabsCount} kit_weblabs_custom wishlist rows reconciled.`
    );
    process.exit(0);
  }

  const modeLabel = opts.dryRun ? '[assets:sync --dry-run]' : '[assets:sync]';
  console.log(
    `${modeLabel} Catalog: ${result.stats.expansionCount} expansion + ${result.stats.baselineCount} baseline = ${result.stats.totalCount} total (added=${result.stats.addedCount}, updated=${result.stats.updatedCount})`
  );
  console.log(`  - Footprint JSON: ${result.footprintChanged ? (opts.dryRun ? 'WOULD UPDATE' : 'UPDATED') : 'UNCHANGED'}`);
  console.log(`  - Expansion Index MD: ${result.indexChanged ? (opts.dryRun ? 'WOULD UPDATE' : 'UPDATED') : 'UNCHANGED'}`);
  console.log(
    `  - Wishlist MD: ${
      result.wishlistChanged
        ? `${opts.dryRun ? 'WOULD FLIP' : 'FLIPPED'} ${result.flippedWishlistIds.length} rows (${result.flippedWishlistIds.join(', ')})`
        : 'UNCHANGED'
    }`
  );
  if (opts.tag) {
    console.log(`  - Git Tag: ${opts.dryRun ? `WOULD CREATE ${opts.tag}` : `CREATED ${opts.tag}`}`);
  }
}

const isDirectExecution = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectExecution) {
  try {
    main();
  } catch (err) {
    console.error(`[sync-asset-pack] Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
