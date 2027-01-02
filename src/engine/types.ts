import type * as THREE from 'three';
import type {
  BlueprintColliderOptions,
  BlueprintColliderRegistrationResult,
  BlueprintPlacement,
  BuiltBlueprintResult,
  DioramaBlueprint,
  RequestedAssetEntry
} from './blueprint';
import type { CollisionWorld } from './collision';

export type CameraMode = 'first-person' | 'orbit' | 'photo';

export type PlayerMovementMode = 'grounded' | 'airborne' | 'climbing' | 'gliding' | 'riding';

export type CompanionState =
  | 'follow'
  | 'lead'
  | 'curious'
  | 'celebrate'
  | 'wait'
  | 'hold'
  | 'sprint'
  | 'cross_hazard'
  | 'hold_mirror'
  | 'retreat';

export type AtmosphereMood = 'daytime' | 'sunset' | 'twilight' | 'coastal';

export type QualityTier = 'standard' | 'high';

export type SurfaceOverlayKind = 'stone' | 'plaster' | 'timber' | 'water';

export interface MaterialToolkitOptions {
  qualityTier?: QualityTier;
}

export interface MaterialOverlayOptions {
  surface?: SurfaceOverlayKind;
  overlayStrength?: number;
}

export interface PracticalLightBackingPlane {
  width: number;
  height: number;
  offset?: [number, number, number];
  rotationY?: number;
  color?: number;
}

export interface PracticalLightSpec {
  position: [number, number, number];
  color?: number;
  intensity?: number;
  /** Maximum light reach in meters (bounded to prevent warm interior bleed). */
  distance?: number;
  /** Physically motivated decay exponent (default 2). */
  decay?: number;
  /** Optional opaque backing plane placed behind the practical pool to block wall bleed. */
  backingPlane?: PracticalLightBackingPlane;
}

export interface AtmosphereOptions {
  qualityTier?: QualityTier;
  /** Half-extent of the directional sun shadow frustum in meters (default tightened from 64m). */
  shadowFrustumExtent?: number;
  /** Enable PMREMGenerator sky IBL environment map (default: true in 'high' tier, false in 'standard'). */
  enableEnvironmentIBL?: boolean;
  /** Optional warm practical light pools with bounded decay and optional opaque backing planes. */
  practicalLights?: PracticalLightSpec[];
}

export interface AtmospherePreset {
  mood: AtmosphereMood;
  skyZenith: number;
  skyHorizon: number;
  skyGround: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  sunPosition: [number, number, number];
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  exposure: number;
}

export interface AtmosphereHandle {
  group: THREE.Group;
  skyDome: THREE.Mesh;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  envMap?: THREE.Texture | null;
  practicalLights?: THREE.PointLight[];
  dispose: () => void;
}

export interface GlideConfig {
  enabled: boolean;
  /** Maximum downward speed while gliding (m/s). */
  maxFallSpeed: number;
  /** Horizontal movement speed while gliding (m/s). */
  horizontalSpeed: number;
  /** Multiplier applied to updraft lift speeds. */
  updraftBoost: number;
}

export interface VehicleAttachment {
  id: string;
  object: THREE.Object3D;
  /** Local offset from the vehicle object to the player's feet/seat position. */
  localOffset?: [number, number, number];
  /** Eye height above seat/feet position (default 1.65m). */
  eyeHeight?: number;
  /** Allow free camera look while riding (default true). */
  allowLook?: boolean;
  /** Optional callback fired when the player dismounts (e.g. pressing Space). */
  onDismount?: () => void;
}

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

export interface PointerDragInfo {
  dx: number;
  dy: number;
  clientX: number;
  clientY: number;
  locked: boolean;
}

export interface CommandTargetSpec {
  id: string;
  /** Short display label for the commandable target. */
  label: string;
  /** Semantic action verb shown in the `[F]` HUD prompt before pressing `[F]`. */
  actionVerb?: string;
  /** Optional Three.js object used for direct camera raycast matching. */
  object?: THREE.Object3D;
  /** World-space position of the target for cone fallback and default ring placement. */
  position: THREE.Vector3;
  /** Optional explicit ground ring position (defaults to `position`). */
  ringPosition?: THREE.Vector3;
  /** Optional arrival point where the companion navigates when commanded (defaults to `position`). */
  arrivalPoint?: THREE.Vector3;
  /** Optional safe retreat anchor registered for support-loss recovery during this target action. */
  safeRetreatAnchor?: THREE.Vector3;
  /** Optional companion movement state to use when dispatched to this target. */
  companionState?: CompanionState;
  /** Forgiving angular selection radius in meters (default 1.5m). */
  radius?: number;
  /** Optional ground ring scale radius in meters (default 0.68m). */
  ringRadius?: number;
  /** Optional enabled flag (default true). */
  enabled?: boolean;
  /** Optional speech line spoken by the companion when dispatched. */
  speech?: string;
  /** Optional support predicate monitored while the companion executes this command. */
  supportPredicate?: () => boolean;
  /** Optional direct callback fired when `[F]` is pressed while aiming at this target. */
  onCommand?: (info: CompanionCommandInfo) => void;
}

export interface CompanionCommandInfo {
  /** World-space camera origin when [F] was pressed. */
  origin: THREE.Vector3;
  /** Normalized world-space camera forward direction. */
  direction: THREE.Vector3;
  /** Nearest raycast intersection from the camera, or null if nothing was hit. */
  hit: THREE.Intersection | null;
  /** Full nearest-first raycast intersection list from RaycastHelper.raycastFromCamera. */
  hits: THREE.Intersection[];
  /** Convenience world-space target point (cloned hit.point if hit, otherwise null). */
  hitPoint: THREE.Vector3 | null;
  /** Convenience reference to hit.object if hit, otherwise null. */
  hitObject: THREE.Object3D | null;
  /** Active camera mode when the companion command was issued. */
  cameraMode: CameraMode;
  /** Resolved ID of the aimed registered command target, or null if none was aimed. */
  targetId?: string | null;
  /** Resolved registered command target spec, or null if none was aimed. */
  target?: CommandTargetSpec | null;
}

export type ActiveToolSource = 'key' | 'pointer-lock' | 'pointer-click';

export interface ActiveToolUseInfo {
  /** Input source that triggered the active tool. */
  source: ActiveToolSource;
  /** World-space camera origin when the tool was triggered. */
  origin: THREE.Vector3;
  /** Normalized world-space camera forward direction. */
  direction: THREE.Vector3;
  /** Active camera mode when the tool was triggered. */
  cameraMode: CameraMode;
  /** Whether pointer lock was active when the tool was triggered. */
  locked: boolean;
}

export interface RuntimeState {
  elapsed: number;
  cameraMode: CameraMode;
  playerPosition: THREE.Vector3;
  playerForward: THREE.Vector3;
  playerSpeed: number;
  idleSeconds: number;
  movementMode?: PlayerMovementMode;
  isGrounded?: boolean;
  readonly isInteractHeld?: boolean;
  readonly interactHoldSeconds?: number;
  readonly pointerDragDelta?: [number, number];
  readonly isActiveToolHeld?: boolean;
  readonly activeToolHoldSeconds?: number;
  readonly activeToolTriggered?: boolean;
  readonly companionCommandTriggered?: boolean;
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
  playTargetLock?: () => void;
  playCommandDispatch?: () => void;
  playRetreatCue?: () => void;
  startAmbience: (kind: 'wind' | 'waves' | 'cicadas' | 'bells') => void;
  stopAmbience: () => void;
}

export interface CompanionFrameAttachOptions {
  /** Preserve current world-space position & yaw during handoff via Object3D.attach (default true). */
  preserveWorldPose?: boolean;
  /** Optional explicit frame-local spawn/handoff position (overrides preserveWorldPose position). */
  localPosition?: THREE.Vector3;
  /** Optional frame-local floor Y height (constant or sampler) for zero-drift riding on moving frames. */
  localFloorY?: number | ((localX: number, localZ: number, currentLocalY: number) => number);
  /** Optional frame-local obstacle resolver so the companion steers cleanly inside moving rooms. */
  resolveLocalObstacle?: (
    prevLocalX: number,
    prevLocalZ: number,
    nextLocalX: number,
    nextLocalZ: number,
    localFeetY: number
  ) => { x: number; z: number; collided: boolean };
  /** Skip static world-space obstacle checks while attached to an interior moving frame (default false). */
  ignoreWorldObstacles?: boolean;
}

export interface CompanionController {
  root: THREE.Group;
  setState: (state: CompanionState) => void;
  setTarget: (target: THREE.Vector3 | null, space?: 'world' | 'local') => void;
  say: (line: string, durationSec?: number) => void;
  update: (dt: number, runtime: RuntimeState) => void;
  getState: () => string;
  dispose: () => void;
  commandHold?: (target: THREE.Vector3, speechLine?: string, space?: 'world' | 'local') => void;
  commandWait?: (speechLine?: string) => void;
  commandState?: (
    state: CompanionState,
    target?: THREE.Vector3 | null,
    speechLine?: string,
    space?: 'world' | 'local'
  ) => void;
  setSafeAnchor?: (anchor: THREE.Vector3 | null) => void;
  getLastSafePosition?: () => THREE.Vector3;
  setSupportPredicate?: (predicate: (() => boolean) | null, retreatSpeech?: string) => void;
  triggerRetreat?: (safeTarget?: THREE.Vector3, speechLine?: string) => void;
  release?: (nextState?: CompanionState, speechLine?: string) => void;
  isAtTarget?: (toleranceM?: number) => boolean;
  getTarget?: () => THREE.Vector3 | null;
  attachToFrame?: (frame: THREE.Object3D, options?: CompanionFrameAttachOptions) => void;
  detachFromFrame?: (worldParent?: THREE.Object3D) => void;
  getAttachedFrame?: () => THREE.Object3D | null;
  getWorldPosition?: (target?: THREE.Vector3) => THREE.Vector3;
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

export interface BuildingFacadeOptions {
  width: number;
  height: number;
  depth: number;
  wallColor?: number;
  roofColor?: number;
  trimColor?: number;
  awningColor?: number;
  floors?: number;
  hasAwning?: boolean;
  hasSignboard?: boolean;
  roofStyle?: 'gable' | 'hip' | 'flat';
  /** Render recessed window/door reveals instead of protruding flat boxes (default true). */
  recessedOpenings?: boolean;
  /** Render 2-tier stepped stone plinth and corner structural load-path piers (default true). */
  steppedPlinth?: boolean;
  /** Eaves overhang projection in meters (default 0.24). */
  eavesOverhang?: number;
}

export interface RoofSectionOptions {
  width: number;
  height: number;
  depth: number;
  roofColor?: number;
  trimColor?: number;
  /** Eaves overhang projection in meters (default 0.24). */
  eavesOverhang?: number;
}

export interface AwningOptions {
  width: number;
  height: number;
  depth: number;
  color?: number;
  stripeColor?: number;
}

export interface RailingOptions {
  width: number;
  height: number;
  depth: number;
  color?: number;
  style?: 'iron' | 'wood' | 'fence';
}

export interface SignpostOptions {
  width: number;
  height: number;
  depth: number;
  postColor?: number;
  boardColor?: number;
}

export interface QuayDeckOptions {
  width: number;
  height: number;
  depth: number;
  color?: number;
  copingColor?: number;
  wetBandColor?: number;
  style?: 'plaza' | 'paver' | 'quay';
}

export interface TimberPierOptions {
  width: number;
  height: number;
  depth: number;
  plankColor?: number;
  beamColor?: number;
  postColor?: number;
}

export interface MiterLockGateOptions {
  halfWidth?: number;
  leafHeight?: number;
  leafThickness?: number;
  initialOpen?: boolean;
  statusPostY?: number;
  oakColor?: number;
  ironColor?: number;
  beamColor?: number;
  statusColor?: number;
}

export interface MiterLockGateHandle {
  group: THREE.Group;
  leftPivot: THREE.Group;
  rightPivot: THREE.Group;
  statusMat: THREE.MeshStandardMaterial;
  currentAngle: number;
}

export interface SluicePaddleWheelOptions {
  plinthColor?: number;
  ironColor?: number;
  brassColor?: number;
  indicatorColor?: number;
}

export interface SluicePaddleWheelHandle {
  group: THREE.Group;
  wheel: THREE.Group;
  indicatorMat: THREE.MeshStandardMaterial;
}

export interface WoodenCanalSkiffOptions {
  hullColor?: number;
  trimColor?: number;
  ironColor?: number;
  lanternColor?: number;
}

export interface WoodenCanalSkiffHandle {
  group: THREE.Group;
  leftOar: THREE.Group;
  rightOar: THREE.Group;
  bowLanternMat: THREE.MeshStandardMaterial;
}

export interface CanalRainSheetOptions {
  width?: number;
  height?: number;
  depth?: number;
  count?: number;
  streakColor?: number;
  slantRad?: number;
}

export interface CanalRainSheetHandle {
  group: THREE.Group;
  streaks: Array<{ mesh: THREE.Mesh; speed: number; minY: number; maxY: number }>;
}

export interface HingedFacadePanelOptions {
  side?: -1 | 1;
  width?: number;
  height?: number;
  depth?: number;
  hasLatch?: boolean;
  centered?: boolean;
  wallColor?: number;
  trimColor?: number;
  timberColor?: number;
  ironColor?: number;
  brassColor?: number;
  glassColor?: number;
  alertColor?: number;
}

export interface HingedFacadePanelHandle {
  group: THREE.Group;
  latchGroup?: THREE.Group;
  latchLever?: THREE.Mesh;
  latchGlowMat?: THREE.MeshStandardMaterial;
}

export interface SlidingFloorDrawerOptions {
  width?: number;
  height?: number;
  depth?: number;
  floorColor?: number;
  joistColor?: number;
  fasciaColor?: number;
  brassColor?: number;
  topAligned?: boolean;
}

export interface DumbwaiterHoistOptions {
  timberColor?: number;
  brassColor?: number;
  ironColor?: number;
  alertColor?: number;
  initialChuteAngle?: number;
}

export interface DumbwaiterHoistHandle {
  group: THREE.Group;
  brassChute: THREE.Mesh;
  hoistGlowMat: THREE.MeshStandardMaterial;
}

export interface MasonryChaseTrackOptions {
  height?: number;
  stoneColor?: number;
  darkStoneColor?: number;
  brassColor?: number;
  ironColor?: number;
  glassColor?: number;
  alertColor?: number;
}

export interface MasonryChaseTrackHandle {
  group: THREE.Group;
  chaseBeacon: THREE.Mesh;
  chaseBeaconMat: THREE.MeshStandardMaterial;
}

export interface ChronoPendulumBridgeOptions {
  armLength?: number;
  deckWidth?: number;
  deckDepth?: number;
  grounded?: boolean;
  brassColor?: number;
  oakColor?: number;
  haloColor?: number;
}

export interface ChronoPendulumBridgeHandle {
  group: THREE.Group;
  pivot: THREE.Group;
  deck: THREE.Group;
  halo: THREE.Mesh;
}

export interface ChronoWaterfallStairOptions {
  width?: number;
  height?: number;
  depth?: number;
  stepCount?: number;
  waterColor?: number;
  emissiveColor?: number;
  haloColor?: number;
}

export interface ChronoWaterfallStairHandle {
  group: THREE.Group;
  steps: THREE.Mesh[];
  waterMat: THREE.MeshToonMaterial;
  halo: THREE.Mesh;
}

export interface ChronoPrismStandOptions {
  stoneColor?: number;
  crystalColor?: number;
  haloColor?: number;
}

export interface ChronoPrismStandHandle {
  group: THREE.Group;
  crystal: THREE.Mesh;
  halo: THREE.Mesh;
}

export interface ChronoDualGateOptions {
  width?: number;
  height?: number;
  depth?: number;
  hasLintel?: boolean;
  stoneColor?: number;
  ironColor?: number;
  sealColor?: number;
  haloColor?: number;
}

export interface ChronoDualGateHandle {
  group: THREE.Group;
  leaf: THREE.Mesh;
  seal: THREE.Mesh;
  sealMat: THREE.MeshStandardMaterial;
  halo: THREE.Mesh;
}

export interface SonarPhaseBridgeOptions {
  width?: number;
  height?: number;
  depth?: number;
  isStairs?: boolean;
  baseColor?: number;
  slatCount?: number;
}

export interface SonarPhaseBridgeHandle {
  group: THREE.Group;
  slatsMat: THREE.MeshStandardMaterial;
  timerBar: THREE.Mesh;
  timerBarMat: THREE.MeshStandardMaterial;
}

export interface HarmonicAnchorPadOptions {
  radius?: number;
  stoneColor?: number;
  ringColor?: number;
}

export interface HarmonicAnchorPadHandle {
  group: THREE.Group;
  ringMat: THREE.MeshStandardMaterial;
}

export interface ResonanceBronzeBellOptions {
  height?: number;
  stoneColor?: number;
  brassColor?: number;
  bronzeColor?: number;
  arcColor?: number;
}

export interface ResonanceBronzeBellHandle {
  group: THREE.Group;
  bellBody: THREE.Mesh;
  bellArc: THREE.Mesh;
  bellArcMat: THREE.MeshStandardMaterial;
}

export interface TetherPulleyAnchorOptions {
  accentColor?: number;
  stoneColor?: number;
  brassColor?: number;
  woodColor?: number;
}

export interface TetherPulleyAnchorHandle {
  group: THREE.Group;
  wheel: THREE.Mesh;
  halo: THREE.Mesh;
  haloMat: THREE.MeshStandardMaterial;
}

export interface WindDeflectorVaneOptions {
  stoneColor?: number;
  woodColor?: number;
  sailColor?: number;
  trimColor?: number;
  brassColor?: number;
  ringColor?: number;
}

export interface WindDeflectorVaneHandle {
  group: THREE.Group;
  pivot: THREE.Group;
  ringMat: THREE.MeshStandardMaterial;
}

export interface UpdraftRibbonColumnOptions {
  height?: number;
  radius?: number;
  glowColor?: number;
  cyanColor?: number;
  moteColor?: number;
  initiallyVisible?: boolean;
}

export interface UpdraftRibbonColumnHandle {
  group: THREE.Group;
  rings: THREE.Mesh[];
  motes: THREE.Mesh[];
  setActive: (active: boolean, elapsed: number) => void;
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
  createBuildingFacade?: (opts: BuildingFacadeOptions) => THREE.Group;
  createRoofSection?: (opts: RoofSectionOptions) => THREE.Group;
  createAwning?: (opts: AwningOptions) => THREE.Group;
  createRailing?: (opts: RailingOptions) => THREE.Group;
  createSignpost?: (opts: SignpostOptions) => THREE.Group;
  createQuayDeck: (opts: QuayDeckOptions) => THREE.Group;
  createTimberPier: (opts: TimberPierOptions) => THREE.Group;
  createMiterLockGate: (opts?: MiterLockGateOptions) => MiterLockGateHandle;
  createSluicePaddleWheel: (opts?: SluicePaddleWheelOptions) => SluicePaddleWheelHandle;
  createWoodenCanalSkiff: (opts?: WoodenCanalSkiffOptions) => WoodenCanalSkiffHandle;
  createCanalRainSheet: (opts?: CanalRainSheetOptions) => CanalRainSheetHandle;
  createHingedFacadePanel: (opts?: HingedFacadePanelOptions) => HingedFacadePanelHandle;
  createSlidingFloorDrawer: (opts?: SlidingFloorDrawerOptions) => THREE.Group;
  createDumbwaiterHoist: (opts?: DumbwaiterHoistOptions) => DumbwaiterHoistHandle;
  createMasonryChaseTrack: (opts?: MasonryChaseTrackOptions) => MasonryChaseTrackHandle;
  createChronoPendulumBridge: (opts?: ChronoPendulumBridgeOptions) => ChronoPendulumBridgeHandle;
  createChronoWaterfallStair: (opts?: ChronoWaterfallStairOptions) => ChronoWaterfallStairHandle;
  createChronoPrismStand: (opts?: ChronoPrismStandOptions) => ChronoPrismStandHandle;
  createChronoDualGate: (opts?: ChronoDualGateOptions) => ChronoDualGateHandle;
  createSonarPhaseBridge: (opts?: SonarPhaseBridgeOptions) => SonarPhaseBridgeHandle;
  createHarmonicAnchorPad: (opts?: HarmonicAnchorPadOptions) => HarmonicAnchorPadHandle;
  createResonanceBronzeBell: (opts?: ResonanceBronzeBellOptions) => ResonanceBronzeBellHandle;
  createTetherPulleyAnchor: (opts?: TetherPulleyAnchorOptions) => TetherPulleyAnchorHandle;
  createWindDeflectorVane: (opts?: WindDeflectorVaneOptions) => WindDeflectorVaneHandle;
  createUpdraftRibbonColumn: (opts?: UpdraftRibbonColumnOptions) => UpdraftRibbonColumnHandle;
}

export interface MaterialToolkit {
  readonly qualityTier?: QualityTier;
  toon: (
    color: number,
    opts?: {
      emissive?: number;
      emissiveIntensity?: number;
      transparent?: boolean;
      opacity?: number;
      surface?: SurfaceOverlayKind;
      overlayStrength?: number;
    }
  ) => THREE.MeshToonMaterial;
  matte: (color: number, opts?: MaterialOverlayOptions) => THREE.MeshStandardMaterial;
  glass: (color: number, opacity?: number, opts?: { envMapIntensity?: number }) => THREE.MeshPhysicalMaterial;
  water: (color: number, opacity?: number, opts?: MaterialOverlayOptions) => THREE.MeshStandardMaterial;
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
  getHeightAt?: (x: number, z: number, fromY?: number) => number;
  setTerrainHeightSampler: (fn: (x: number, z: number) => number) => void;
  applyBlueprint: (
    blueprint: DioramaBlueprint,
    skipIds?: string[],
    options?: BlueprintColliderOptions
  ) => BuiltBlueprintResult;
  registerBlueprintColliders?: (
    blueprint: DioramaBlueprint,
    excludeCollisionIds?: string[]
  ) => BlueprintColliderRegistrationResult;
  setBlueprint: (blueprint: DioramaBlueprint) => void;
  recordPlacement: (placement: BlueprintPlacement) => void;
  requestCustomAsset: (entry: RequestedAssetEntry) => void;
  collision?: CollisionWorld;
  setGlideConfig?: (config: Partial<GlideConfig>) => void;
  attachToVehicle?: (attachment: VehicleAttachment) => void;
  detachFromVehicle?: () => void;
  teleportPlayer?: (x: number, y: number | null, z: number) => void;
  getMovementMode?: () => PlayerMovementMode;
  qualityTier?: QualityTier;
  applyAtmosphere?: (
    mood: AtmosphereMood | Partial<AtmospherePreset>,
    options?: AtmosphereOptions
  ) => AtmosphereHandle;
  raycast?: (
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    targets?: THREE.Object3D | THREE.Object3D[],
    maxDist?: number
  ) => THREE.Intersection[];
  raycastFromCamera?: (
    targets?: THREE.Object3D | THREE.Object3D[],
    maxDist?: number
  ) => THREE.Intersection[];
  isKeyHeld?: (code: string) => boolean;
  onPointerDrag?: (handler: (info: PointerDragInfo) => void) => () => void;
  onCompanionCommand?: (handler: (info: CompanionCommandInfo) => void) => () => void;
  onActiveToolUse?: (handler: (info: ActiveToolUseInfo) => void) => () => void;
  registerCommandTarget?: (spec: CommandTargetSpec) => void;
  unregisterCommandTarget?: (id: string) => void;
  setCommandTargetEnabled?: (id: string, enabled: boolean) => void;
  getHoveredCommandTarget?: () => CommandTargetSpec | null;
  setGlobalClippingPlanes?: (planes: THREE.Plane[]) => void;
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
  runHeadlessSelfTest: () => SelfTestResult;
}

export interface DioramaModule {
  meta: DioramaMeta;
  create: (ctx: DioramaContext) => DioramaInstance;
}
