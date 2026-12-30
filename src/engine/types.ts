import type * as THREE from 'three';
import type {
  BlueprintPlacement,
  BuiltBlueprintResult,
  DioramaBlueprint,
  RequestedAssetEntry
} from './blueprint';

export type CameraMode = 'first-person' | 'orbit' | 'photo';

export type DioramaStatus = 'seed' | 'prototype' | 'polished' | 'experimental';

export interface DioramaMeta {
  id: string;
  title: string;
  subtitle: string;
  theme: string;
  mechanics: string[];
  tags: string[];
  inspirations?: string[];
  status: DioramaStatus;
  defaultCameraMode?: CameraMode;
  spawnPosition?: [number, number, number];
  spawnLookAt?: [number, number, number];
  boundsRadius?: number;
}

export interface InteractableSpec {
  id: string;
  label: string;
  object: THREE.Object3D;
  radius?: number;
  hint?: string;
  enabled?: boolean;
  onInteract: () => void;
}

export interface ObjectiveItem {
  id: string;
  label: string;
  done: boolean;
}

export interface CustomActionButton {
  id: string;
  label: string;
  hotkey?: string;
  active?: boolean;
  onClick: () => void;
}

export interface RuntimeState {
  elapsed: number;
  cameraMode: CameraMode;
  playerPosition: THREE.Vector3;
  playerForward: THREE.Vector3;
  playerSpeed: number;
  idleSeconds: number;
}

export interface DioramaHudBridge {
  setHint: (text: string) => void;
  showToast: (text: string, durationMs?: number) => void;
  setObjectives: (items: ObjectiveItem[]) => void;
  setCustomActions: (actions: CustomActionButton[]) => void;
  setStatusBadge: (text: string) => void;
  setCompanionSpeech: (text: string | null) => void;
}

export interface AudioBridge {
  playChime: (step?: number) => void;
  playInteract: () => void;
  playAwakenChord: () => void;
  playShutter: () => void;
  playFootstep: () => void;
  startAmbience: (kind: 'wind' | 'waves' | 'cicadas' | 'bells') => void;
  stopAmbience: () => void;
}

export interface CompanionController {
  root: THREE.Group;
  setState: (state: 'follow' | 'lead' | 'curious' | 'celebrate') => void;
  setTarget: (target: THREE.Vector3 | null) => void;
  say: (line: string, durationSec?: number) => void;
  update: (dt: number, runtime: RuntimeState) => void;
  getState: () => string;
  dispose: () => void;
}

export interface AssetCatalogEntry {
  id: string;
  name: string;
  category: string;
  license: string;
  source: string;
  glbPath?: string;
  proceduralFallback: string;
  approxHeightMeters: number;
  tags: string[];
}

export interface AssetToolkit {
  loadOrFallback: (assetId: string) => Promise<THREE.Object3D>;
  createTree: (opts?: { scale?: number; foliageColor?: number; trunkColor?: number }) => THREE.Group;
  createFlowerCluster: (opts?: { color?: number; count?: number; bloomed?: boolean }) => THREE.Group;
  createWindmill: (opts?: { height?: number }) => { group: THREE.Group; blades: THREE.Group };
  createStoneLantern: (opts?: { lit?: boolean }) => { group: THREE.Group; glow: THREE.Mesh };
  createWoodenBench: () => THREE.Group;
  createCloudCluster: (scale?: number) => THREE.Group;
  createBellTower: () => { group: THREE.Group; bell: THREE.Mesh };
  createVinylSundial: () => { group: THREE.Group; disc: THREE.Mesh };
}

export interface MaterialToolkit {
  toon: (color: number, opts?: { emissive?: number; emissiveIntensity?: number; transparent?: boolean; opacity?: number }) => THREE.MeshToonMaterial;
  matte: (color: number) => THREE.MeshStandardMaterial;
  glass: (color: number, opacity?: number) => THREE.MeshPhysicalMaterial;
  water: (color: number, opacity?: number) => THREE.MeshStandardMaterial;
  glow: (color: number, intensity?: number) => THREE.MeshStandardMaterial;
}

export interface DioramaContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  palette: Record<string, number>;
  materials: MaterialToolkit;
  assets: AssetToolkit;
  audio: AudioBridge;
  hud: DioramaHudBridge;
  registerInteractable: (spec: InteractableSpec) => void;
  unregisterInteractable: (id: string) => void;
  setInteractableEnabled: (id: string, enabled: boolean) => void;
  setInteractableLabel: (id: string, label: string) => void;
  createCompanion: (startPos?: [number, number, number]) => CompanionController;
  onPhotoTaken: (handler: (info: { cameraPos: THREE.Vector3; cameraDir: THREE.Vector3 }) => void) => () => void;
  getHeightAt?: (x: number, z: number) => number;
  setTerrainHeightSampler: (fn: (x: number, z: number) => number) => void;
  applyBlueprint: (blueprint: DioramaBlueprint, skipIds?: string[]) => BuiltBlueprintResult;
  setBlueprint: (blueprint: DioramaBlueprint) => void;
  recordPlacement: (placement: BlueprintPlacement) => void;
  requestCustomAsset: (entry: RequestedAssetEntry) => void;
}

export interface SelfTestResult {
  passed: boolean;
  steps: string[];
  details?: Record<string, unknown>;
}

export interface DioramaInstance {
  update: (dt: number, state: RuntimeState) => void;
  dispose: () => void;
  getStateSnapshot?: () => Record<string, unknown>;
  runHeadlessSelfTest?: () => SelfTestResult;
}

export interface DioramaModule {
  meta: DioramaMeta;
  create: (ctx: DioramaContext) => DioramaInstance;
}
