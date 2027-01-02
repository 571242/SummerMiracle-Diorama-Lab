import type { AssetToolkit } from '../src/engine/types';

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
] as const;

export type AssetRegistryColumn = (typeof ASSET_REGISTRY_COLUMNS)[number];

export type AssetRegistryKind = 'procedural' | 'custom' | 'proxy';

export interface AssetRegistryRow {
  kind: AssetRegistryKind;
  lineNumber: number;
  semantic_id: string;
  name: string;
  category: string;
  params: string;
  scale: string;
  materials: string;
  usage: string;
  scene: string;
  pipeline: string;
  priority: string;
  status: string;
}

export interface AssetRegistryValidationError {
  lineNumber: number;
  semanticId?: string;
  column?: AssetRegistryColumn | 'table';
  message: string;
}

export interface ParsedAssetRegistry {
  proceduralRows: AssetRegistryRow[];
  customRows: AssetRegistryRow[];
  proxyRows: AssetRegistryRow[];
  allRows: AssetRegistryRow[];
  proceduralIds: Set<string>;
  customIds: Set<string>;
  proxyIds: Set<string>;
  allIds: Set<string>;
  errors: AssetRegistryValidationError[];
}

export interface AssetToolkitParityResult {
  runtimeBuilders: string[];
  documentedBuilders: string[];
  missingInRegistry: string[];
  extraInRegistry: string[];
}

export interface ProxyBuilderParityResult {
  runtimeBuilders: string[];
  documentedBuilders: string[];
  missingInRegistry: string[];
  extraInRegistry: string[];
}

const VALID_CATEGORIES = new Set(['arch', 'effect', 'foliage', 'interactable', 'landmark', 'prop']);
const VALID_PIPELINES = new Set(['procedural_ts', 'blender_glb', 'godot_shader_vfx', 'tripo_glb']);
const VALID_PRIORITIES = new Set(['high', 'medium', 'low']);
const VALID_STATUSES = new Set(['implemented', 'pending', 'in_progress', '待制作', '制作中', '已实现']);
const PLACEHOLDER_VALUES = new Set(['-', '--', 'tbd', 'n/a', 'na', 'none', 'null', 'todo', '待定']);

const PROCEDURAL_ID_RE = /^create[A-Z][a-zA-Z0-9]*$/;
const CUSTOM_ID_RE = /^custom_[a-z0-9_]+$/;
const PROXY_ID_RE = /^proxy_[a-z0-9_]+$/;
const PARAM_PAIR_RE = /^[a-zA-Z_][a-zA-Z0-9_]*\??:[a-zA-Z_][a-zA-Z0-9_./()-]*$/;
const SCALE_DIMENSIONS_RE = /^\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?$/;
const MATERIAL_TOKEN_RE = /^[a-zA-Z][a-zA-Z0-9_:-]*$/;
const DIORAMA_ID_RE = /^d\d+_[a-z0-9_]+$/;

function unwrapBackticks(raw: string): string | null {
  const trimmed = raw.trim();
  const match = trimmed.match(/^`([^`]+)`$/);
  if (!match) return null;
  const inner = match[1].trim();
  return inner.length > 0 ? inner : null;
}

function splitMarkdownRow(line: string): string[] {
  const trimmed = line.trim();
  const withoutOuterPipes = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  return withoutOuterPipes.split('|').map((cell) => cell.trim());
}

function isSeparatorRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function isValidParams(value: string): boolean {
  if (value === 'none') return true;
  const parts = value.split(',').map((part) => part.trim());
  return parts.length > 0 && parts.every((part) => PARAM_PAIR_RE.test(part));
}

function isValidScale(value: string): boolean {
  return value === 'parametric' || SCALE_DIMENSIONS_RE.test(value);
}

function isValidMaterials(value: string): boolean {
  const tokens = value.split(',').map((token) => token.trim());
  return tokens.length > 0 && tokens.every((token) => MATERIAL_TOKEN_RE.test(token));
}

function isValidScene(value: string): boolean {
  if (value === 'shared') return true;
  const scenes = value.split(',').map((scene) => scene.trim());
  return scenes.length > 0 && scenes.every((scene) => DIORAMA_ID_RE.test(scene));
}

export function parseAssetRegistryMarkdown(markdown: string): ParsedAssetRegistry {
  const proceduralRows: AssetRegistryRow[] = [];
  const customRows: AssetRegistryRow[] = [];
  const proxyRows: AssetRegistryRow[] = [];
  const allRows: AssetRegistryRow[] = [];
  const proceduralIds = new Set<string>();
  const customIds = new Set<string>();
  const proxyIds = new Set<string>();
  const allIds = new Set<string>();
  const errors: AssetRegistryValidationError[] = [];

  const lines = markdown.split(/\r?\n/);
  let inTable = false;
  let expectingSeparator = false;
  let headerValidated = false;
  let tableCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1;
    const trimmed = lines[i].trim();

    if (!trimmed.startsWith('|')) {
      inTable = false;
      expectingSeparator = false;
      headerValidated = false;
      continue;
    }

    const cells = splitMarkdownRow(trimmed);

    if (!inTable) {
      inTable = true;
      expectingSeparator = true;
      tableCount++;

      const expectedHeader = [...ASSET_REGISTRY_COLUMNS];
      const matchesHeader =
        cells.length === expectedHeader.length &&
        expectedHeader.every((col, idx) => cells[idx] === col);

      if (!matchesHeader) {
        headerValidated = false;
        errors.push({
          lineNumber,
          column: 'table',
          message: `Table #${tableCount} header must match exact columns [${expectedHeader.join(' | ')}], got [${cells.join(' | ')}]`
        });
      } else {
        headerValidated = true;
      }
      continue;
    }

    if (expectingSeparator) {
      expectingSeparator = false;
      if (!isSeparatorRow(cells) || cells.length !== ASSET_REGISTRY_COLUMNS.length) {
        errors.push({
          lineNumber,
          column: 'table',
          message: `Table #${tableCount} separator row must have ${ASSET_REGISTRY_COLUMNS.length} markdown alignment cells`
        });
      }
      continue;
    }

    if (!headerValidated) {
      continue;
    }

    if (cells.length !== ASSET_REGISTRY_COLUMNS.length) {
      errors.push({
        lineNumber,
        column: 'table',
        message: `Expected ${ASSET_REGISTRY_COLUMNS.length} columns, found ${cells.length}`
      });
      continue;
    }

    const [
      rawSemanticId,
      rawName,
      rawCategory,
      rawParams,
      rawScale,
      rawMaterials,
      rawUsage,
      rawScene,
      rawPipeline,
      rawPriority,
      rawStatus
    ] = cells;

    const semanticId = unwrapBackticks(rawSemanticId);
    if (!semanticId) {
      errors.push({
        lineNumber,
        column: 'semantic_id',
        message: `semantic_id must be backtick-wrapped and non-empty (got "${rawSemanticId}")`
      });
      continue;
    }

    let kind: AssetRegistryKind;
    if (PROCEDURAL_ID_RE.test(semanticId)) {
      kind = 'procedural';
    } else if (CUSTOM_ID_RE.test(semanticId)) {
      kind = 'custom';
    } else if (PROXY_ID_RE.test(semanticId)) {
      kind = 'proxy';
    } else {
      errors.push({
        lineNumber,
        semanticId,
        column: 'semantic_id',
        message: `semantic_id "${semanticId}" must match procedural builder (create*), custom asset (custom_*), or proxy builder (proxy_*)`
      });
      continue;
    }

    if (allIds.has(semanticId)) {
      errors.push({
        lineNumber,
        semanticId,
        column: 'semantic_id',
        message: `Duplicate semantic_id "${semanticId}"`
      });
    }

    const name = rawName.trim();
    if (name.length < 2 || PLACEHOLDER_VALUES.has(name.toLowerCase())) {
      errors.push({
        lineNumber,
        semanticId,
        column: 'name',
        message: `name must be a non-empty human-readable asset name (got "${rawName}")`
      });
    }

    const category = unwrapBackticks(rawCategory);
    if (!category || !VALID_CATEGORIES.has(category)) {
      errors.push({
        lineNumber,
        semanticId,
        column: 'category',
        message: `category must be a backtick-wrapped value in [${Array.from(VALID_CATEGORIES).join(', ')}] (got "${rawCategory}")`
      });
    }

    const params = unwrapBackticks(rawParams);
    if (!params || !isValidParams(params)) {
      errors.push({
        lineNumber,
        semanticId,
        column: 'params',
        message: `params must be backtick-wrapped "none" or comma-separated key:type pairs (got "${rawParams}")`
      });
    }

    const scale = unwrapBackticks(rawScale);
    if (!scale || !isValidScale(scale)) {
      errors.push({
        lineNumber,
        semanticId,
        column: 'scale',
        message: `scale must be backtick-wrapped "W x H x D" in meters or "parametric" (got "${rawScale}")`
      });
    }

    const materials = unwrapBackticks(rawMaterials);
    if (!materials || !isValidMaterials(materials)) {
      errors.push({
        lineNumber,
        semanticId,
        column: 'materials',
        message: `materials must be a backtick-wrapped comma-separated list of palette/surface tokens (got "${rawMaterials}")`
      });
    }

    const usage = rawUsage.trim();
    if (usage.length < 4 || PLACEHOLDER_VALUES.has(usage.toLowerCase())) {
      errors.push({
        lineNumber,
        semanticId,
        column: 'usage',
        message: `usage must be a non-empty gameplay/visual description (got "${rawUsage}")`
      });
    }

    const scene = unwrapBackticks(rawScene);
    if (!scene || !isValidScene(scene)) {
      errors.push({
        lineNumber,
        semanticId,
        column: 'scene',
        message: `scene must be backtick-wrapped "shared" or comma-separated diorama IDs (got "${rawScene}")`
      });
    }

    const pipeline = unwrapBackticks(rawPipeline);
    if (!pipeline || !VALID_PIPELINES.has(pipeline)) {
      errors.push({
        lineNumber,
        semanticId,
        column: 'pipeline',
        message: `pipeline must be a backtick-wrapped value in [${Array.from(VALID_PIPELINES).join(', ')}] (got "${rawPipeline}")`
      });
    }

    const priority = unwrapBackticks(rawPriority);
    if (!priority || !VALID_PRIORITIES.has(priority)) {
      errors.push({
        lineNumber,
        semanticId,
        column: 'priority',
        message: `priority must be a backtick-wrapped value in [${Array.from(VALID_PRIORITIES).join(', ')}] (got "${rawPriority}")`
      });
    }

    const status = unwrapBackticks(rawStatus);
    if (!status || !VALID_STATUSES.has(status)) {
      errors.push({
        lineNumber,
        semanticId,
        column: 'status',
        message: `status must be a backtick-wrapped value in [${Array.from(VALID_STATUSES).join(', ')}] (got "${rawStatus}")`
      });
    }

    const row: AssetRegistryRow = {
      kind,
      lineNumber,
      semantic_id: semanticId,
      name,
      category: category ?? '',
      params: params ?? '',
      scale: scale ?? '',
      materials: materials ?? '',
      usage,
      scene: scene ?? '',
      pipeline: pipeline ?? '',
      priority: priority ?? '',
      status: status ?? ''
    };

    allIds.add(semanticId);
    allRows.push(row);
    if (kind === 'procedural') {
      proceduralIds.add(semanticId);
      proceduralRows.push(row);
    } else if (kind === 'custom') {
      customIds.add(semanticId);
      customRows.push(row);
    } else {
      proxyIds.add(semanticId);
      proxyRows.push(row);
    }
  }

  return {
    proceduralRows,
    customRows,
    proxyRows,
    allRows,
    proceduralIds,
    customIds,
    proxyIds,
    allIds,
    errors
  };
}

export function validateAssetToolkitParity(
  registry: ParsedAssetRegistry,
  toolkit: AssetToolkit
): AssetToolkitParityResult {
  const runtimeBuilders = Object.keys(toolkit)
    .filter((key) => key !== 'loadOrFallback' && typeof toolkit[key as keyof AssetToolkit] === 'function')
    .sort();
  const documentedBuilders = Array.from(registry.proceduralIds).sort();

  const missingInRegistry = runtimeBuilders.filter((builder) => !registry.proceduralIds.has(builder));
  const extraInRegistry = documentedBuilders.filter((builder) => !runtimeBuilders.includes(builder));

  return {
    runtimeBuilders,
    documentedBuilders,
    missingInRegistry,
    extraInRegistry
  };
}

export function validateProxyBuilderParity(
  registry: ParsedAssetRegistry,
  registeredCategories: readonly string[]
): ProxyBuilderParityResult {
  const runtimeBuilders = Array.from(
    new Set(
      registeredCategories.map((category) => (category.startsWith('proxy_') ? category : `proxy_${category}`))
    )
  ).sort();
  const runtimeSet = new Set(runtimeBuilders);
  const documentedBuilders = Array.from(registry.proxyIds).sort();

  const missingInRegistry = runtimeBuilders.filter((builder) => !registry.proxyIds.has(builder));
  const extraInRegistry = documentedBuilders.filter((builder) => !runtimeSet.has(builder));

  return {
    runtimeBuilders,
    documentedBuilders,
    missingInRegistry,
    extraInRegistry
  };
}
