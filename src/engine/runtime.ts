import * as THREE from 'three';
import { createAssetToolkit } from './assets';
import { SynthAudio } from './audio';
import {
  auditBlueprint,
  buildFromBlueprint,
  downloadBlueprintFile,
  exportBlueprintJson,
  registerBlueprintColliders,
  type BlueprintAuditReport,
  type DioramaBlueprint
} from './blueprint';
import { CollisionWorld } from './collision';
import { CommandTargetRegistry, createCompanionActor } from './companion';
import { CrosshairCommandController, type CrosshairCommandTarget } from './coop-mechanics';
import {
  ORBIT_RADIUS_MAX,
  applyCameraLook,
  applyOrbitZoom,
  hasOpenModalDialog,
  isSingleCharacterShortcutCode,
  shouldIgnoreShortcutEvent
} from './controls';
import { ACTIVE_TOOL_CLICK_THRESHOLD_PX, ContinuousInputState, RaycastHelper } from './input-hooks';
import {
  LOFI_SUMMER_PALETTE,
  applyAtmospherePreset,
  createMaterialToolkit,
  createSkyEnvironmentMap,
  disposeCachedSurfaceTextures,
  disposeObjectTree
} from './palette';
import { detectQualityTierFromWebGLContext } from './quality';

export { shouldIgnoreShortcutEvent };
import type {
  ActiveToolSource,
  ActiveToolUseInfo,
  AtmosphereHandle,
  CameraMode,
  CommandTargetSpec,
  CompanionCommandInfo,
  CompanionController,
  DioramaContext,
  DioramaHudBridge,
  DioramaInstance,
  DioramaModule,
  GlideConfig,
  InteractableSpec,
  MaterialToolkit,
  PlayerMovementMode,
  PointerDragInfo,
  QualityTier,
  RuntimeState,
  VehicleAttachment
} from './types';

const DEFAULT_GLIDE_CONFIG: GlideConfig = {
  enabled: true,
  maxFallSpeed: 2.1,
  horizontalSpeed: 8.2,
  updraftBoost: 1.0
};

export const DEFAULT_HUD_HINT = 'WASD 移动 · 拖拽/IJKL/视角按钮转视角 · [E] 交互';

export interface RuntimePoseSnapshot {
  playerPos: [number, number, number];
  yaw: number;
  pitch: number;
  orbitTarget: [number, number, number];
  orbitYaw: number;
  orbitPitch: number;
  orbitRadius: number;
  cameraMode: CameraMode;
}

export interface RuntimeDiagnostics {
  fps: number;
  triangles: number;
  calls: number;
  cameraMode: CameraMode;
  playerPosition: [number, number, number];
  interactableCount: number;
  activeDioramaId: string | null;
  qualityTier: QualityTier;
}

export interface RuntimeCallbacks {
  onInteractableFocus: (spec: InteractableSpec | null) => void;
  onCommandTargetFocus?: (spec: CommandTargetSpec | null) => void;
  onCameraModeChange: (mode: CameraMode) => void;
  onDiagnostics: (diag: RuntimeDiagnostics) => void;
  onPhotoFlash: () => void;
}

export class DioramaRuntime {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private audio: SynthAudio;
  private hud: DioramaHudBridge;
  private callbacks: RuntimeCallbacks;

  private activeModule: DioramaModule | null = null;
  private activeInstance: DioramaInstance | null = null;
  private activeBlueprint: DioramaBlueprint | null = null;
  private qualityTier: QualityTier = 'standard';
  private activeAtmosphereHandle: AtmosphereHandle | null = null;
  private activeEnvRT: THREE.WebGLRenderTarget | null = null;
  private interactables = new Map<string, InteractableSpec>();
  private commandTargets = new CommandTargetRegistry();
  private commandCrosshair: CrosshairCommandController | null = null;
  private hoveredCommandTarget: CommandTargetSpec | null = null;
  private commandFocusOrigin = new THREE.Vector3();
  private commandFocusDir = new THREE.Vector3();
  private activeMaterials: MaterialToolkit | null = null;
  private baseHudHint = DEFAULT_HUD_HINT;
  private companions: CompanionController[] = [];
  private photoHandlers = new Set<(info: { cameraPos: THREE.Vector3; cameraDir: THREE.Vector3 }) => void>();
  private terrainHeightSampler: (x: number, z: number) => number = () => 0;
  private collision = new CollisionWorld();

  private cameraMode: CameraMode = 'first-person';
  private yaw = 0;
  private pitch = -0.05;
  private orbitYaw = 0.7;
  private orbitPitch = 0.55;
  private orbitRadius = 30;
  private orbitTarget = new THREE.Vector3(0, 1.5, 0);

  private playerPos = new THREE.Vector3(0, 1.65, 16);
  private playerForward = new THREE.Vector3(0, 0, -1);
  private velocityY = 0;
  private isGrounded = true;
  private movementMode: PlayerMovementMode = 'grounded';
  private glideConfig: GlideConfig = { ...DEFAULT_GLIDE_CONFIG };
  private vehicleAttachment: VehicleAttachment | null = null;
  private idleSeconds = 0;
  private footstepTimer = 0;
  private boundsRadius = 26;

  private keys = new Set<string>();
  private shortcutsEnabled = true;
  private isDragging = false;
  private pointerDownActive = false;
  private pointerDownTravel = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private raycastHelper = new RaycastHelper();
  private continuousInput = new ContinuousInputState();

  private focusedInteractable: InteractableSpec | null = null;
  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private frameCounter = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private disposed = false;

  constructor(container: HTMLElement, hud: DioramaHudBridge, callbacks: RuntimeCallbacks) {
    this.container = container;
    this.hud = hud;
    this.callbacks = callbacks;
    this.audio = new SynthAudio();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(LOFI_SUMMER_PALETTE.summerSky);

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 240);
    this.camera = new THREE.PerspectiveCamera(62, width / height, 0.1, 600);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'default',
      preserveDrawingBuffer: true
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.localClippingEnabled = true;

    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.bindEvents();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  public getAudio(): SynthAudio {
    return this.audio;
  }

  public getActiveId(): string | null {
    return this.activeModule?.meta.id ?? null;
  }

  public getQualityTier(): QualityTier {
    return this.qualityTier;
  }

  public detectRecommendedQualityTier(): QualityTier {
    return detectQualityTierFromWebGLContext(this.renderer.getContext());
  }

  public capturePoseSnapshot(): RuntimePoseSnapshot {
    return {
      playerPos: [this.playerPos.x, this.playerPos.y, this.playerPos.z],
      yaw: this.yaw,
      pitch: this.pitch,
      orbitTarget: [this.orbitTarget.x, this.orbitTarget.y, this.orbitTarget.z],
      orbitYaw: this.orbitYaw,
      orbitPitch: this.orbitPitch,
      orbitRadius: this.orbitRadius,
      cameraMode: this.cameraMode
    };
  }

  public restorePoseSnapshot(snapshot: RuntimePoseSnapshot): void {
    this.playerPos.set(snapshot.playerPos[0], snapshot.playerPos[1], snapshot.playerPos[2]);
    this.yaw = snapshot.yaw;
    this.pitch = snapshot.pitch;
    this.orbitTarget.set(snapshot.orbitTarget[0], snapshot.orbitTarget[1], snapshot.orbitTarget[2]);
    this.orbitYaw = snapshot.orbitYaw;
    this.orbitPitch = snapshot.orbitPitch;
    this.orbitRadius = snapshot.orbitRadius;
    this.velocityY = 0;
    this.setCameraMode(snapshot.cameraMode);
    if (this.camera) {
      this.updateCamera(0);
    }
  }

  public setQualityTier(tier: QualityTier): void {
    if (tier !== 'standard' && tier !== 'high') return;
    if (this.qualityTier === tier) return;
    this.qualityTier = tier;
    if (this.activeModule) {
      const pose = this.capturePoseSnapshot();
      this.loadDiorama(this.activeModule);
      this.restorePoseSnapshot(pose);
    }
  }

  public getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  public setCameraMode(mode: CameraMode): void {
    const prevMode = this.cameraMode;
    this.cameraMode = mode;
    if (mode === 'photo') {
      this.resetPointerClickState();
      this.continuousInput.resetActiveToolHold();
    }
    if ((mode !== 'first-person' || prevMode === 'photo') && this.isPointerLocked()) {
      document.exitPointerLock();
    }
    if (mode !== 'first-person') {
      this.commandCrosshair?.clearHover();
      this.setHoveredCommandTarget(null);
    }
    this.callbacks.onCameraModeChange(mode);
  }

  public setShortcutsEnabled(enabled: boolean): void {
    this.shortcutsEnabled = enabled;
    if (!enabled) {
      this.clearHeldKeys();
      this.resetPointerClickState();
      this.continuousInput.resetDragDelta();
    }
  }

  public isShortcutsEnabled(): boolean {
    return this.shortcutsEnabled;
  }

  public clearHeldKeys(): void {
    this.keys.clear();
    this.continuousInput.resetHold();
  }

  public isKeyHeld(code: string): boolean {
    const modalOpen = hasOpenModalDialog();
    if (modalOpen) {
      this.clearHeldKeys();
      return false;
    }
    return this.continuousInput.isKeyHeld(code, this.keys, this.shortcutsEnabled, false);
  }

  public onPointerDrag(handler: (info: PointerDragInfo) => void): () => void {
    return this.continuousInput.onPointerDrag(handler);
  }

  public onCompanionCommand(handler: (info: CompanionCommandInfo) => void): () => void {
    return this.continuousInput.onCompanionCommand(handler);
  }

  public onActiveToolUse(handler: (info: ActiveToolUseInfo) => void): () => void {
    return this.continuousInput.onActiveToolUse(handler);
  }

  public raycast(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    targets?: THREE.Object3D | THREE.Object3D[],
    maxDist?: number
  ): THREE.Intersection[] {
    const resolvedTargets = targets ?? this.scene.children;
    return this.raycastHelper.raycast(origin, dir, resolvedTargets, maxDist, this.camera);
  }

  public raycastFromCamera(
    targets?: THREE.Object3D | THREE.Object3D[],
    maxDist?: number
  ): THREE.Intersection[] {
    const resolvedTargets = targets ?? this.scene.children;
    return this.raycastHelper.raycastFromCamera(this.camera, resolvedTargets, maxDist);
  }

  public setGlobalClippingPlanes(planes: THREE.Plane[]): void {
    this.renderer.clippingPlanes = planes.length > 0 ? [...planes] : [];
  }

  public adjustCameraLook(deltaYaw: number, deltaPitch: number): void {
    const next = applyCameraLook(
      {
        yaw: this.yaw,
        pitch: this.pitch,
        orbitYaw: this.orbitYaw,
        orbitPitch: this.orbitPitch
      },
      this.cameraMode,
      deltaYaw,
      deltaPitch
    );
    this.yaw = next.yaw;
    this.pitch = next.pitch;
    this.orbitYaw = next.orbitYaw;
    this.orbitPitch = next.orbitPitch;
  }

  public adjustOrbitZoom(deltaRadius: number): void {
    const maxRadius =
      typeof this.boundsRadius === 'number' && this.boundsRadius > 0
        ? Math.max(ORBIT_RADIUS_MAX, this.boundsRadius * 2.0)
        : ORBIT_RADIUS_MAX;
    this.orbitRadius = applyOrbitZoom(this.orbitRadius, deltaRadius, maxRadius);
  }

  public getMovementMode(): PlayerMovementMode {
    return this.movementMode;
  }

  public setGlideConfig(config: Partial<GlideConfig>): void {
    this.glideConfig = { ...this.glideConfig, ...config };
  }

  public attachToVehicle(attachment: VehicleAttachment): void {
    this.vehicleAttachment = attachment;
    this.movementMode = 'riding';
    this.isGrounded = false;
    this.velocityY = 0;
  }

  public detachFromVehicle(): void {
    const prev = this.vehicleAttachment;
    this.vehicleAttachment = null;
    if (prev) {
      this.movementMode = 'airborne';
      this.velocityY = 3.2;
      prev.onDismount?.();
    }
  }

  public toggleCameraMode(): void {
    const next: CameraMode = this.cameraMode === 'first-person' ? 'orbit' : 'first-person';
    this.setCameraMode(next);
  }

  public togglePhotoMode(): void {
    const next: CameraMode = this.cameraMode === 'photo' ? 'first-person' : 'photo';
    this.setCameraMode(next);
  }

  public takePhoto(): void {
    this.audio.playShutter();
    this.callbacks.onPhotoFlash();
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    for (const handler of this.photoHandlers) {
      handler({ cameraPos: this.camera.position.clone(), cameraDir: dir.clone() });
    }
  }

  public teleport(x: number, y: number | null, z: number): void {
    this.vehicleAttachment = null;
    const support = this.collision.sampleSupportHeight(
      x,
      z,
      y !== null ? y - 1.65 : 1000,
      0.85,
      this.terrainHeightSampler
    );
    this.playerPos.set(x, y !== null ? y : support.height + 1.65, z);
    this.velocityY = 0;
    this.isGrounded = true;
    this.movementMode = 'grounded';
  }

  public listInteractables(): Array<{ id: string; label: string; enabled: boolean; position: [number, number, number] }> {
    const worldPos = new THREE.Vector3();
    return Array.from(this.interactables.values()).map((item) => {
      item.object.getWorldPosition(worldPos);
      return {
        id: item.id,
        label: item.label,
        enabled: item.enabled !== false,
        position: [Number(worldPos.x.toFixed(2)), Number(worldPos.y.toFixed(2)), Number(worldPos.z.toFixed(2))]
      };
    });
  }

  public triggerInteractableById(id: string): boolean {
    const spec = this.interactables.get(id);
    if (!spec || spec.enabled === false) return false;
    spec.onInteract();
    return true;
  }

  public triggerFocusedInteractable(): boolean {
    if (!this.focusedInteractable || this.focusedInteractable.enabled === false) return false;
    this.focusedInteractable.onInteract();
    return true;
  }

  public getStateSnapshot(): Record<string, unknown> {
    return {
      activeDioramaId: this.getActiveId(),
      qualityTier: this.qualityTier,
      cameraMode: this.cameraMode,
      shortcutsEnabled: this.shortcutsEnabled,
      cameraLook: {
        yaw: Number(this.yaw.toFixed(4)),
        pitch: Number(this.pitch.toFixed(4)),
        orbitYaw: Number(this.orbitYaw.toFixed(4)),
        orbitPitch: Number(this.orbitPitch.toFixed(4)),
        orbitRadius: Number(this.orbitRadius.toFixed(2))
      },
      playerPosition: [
        Number(this.playerPos.x.toFixed(2)),
        Number(this.playerPos.y.toFixed(2)),
        Number(this.playerPos.z.toFixed(2))
      ],
      movementMode: this.movementMode,
      interactables: this.listInteractables(),
      dioramaState: this.activeInstance?.getStateSnapshot?.() ?? {}
    };
  }

  public getBlueprint(): DioramaBlueprint | null {
    return this.activeBlueprint;
  }

  public exportBlueprint(): string | null {
    if (!this.activeBlueprint) return null;
    return exportBlueprintJson(this.activeBlueprint, true);
  }

  public downloadBlueprint(): boolean {
    if (!this.activeBlueprint) return false;
    downloadBlueprintFile(this.activeBlueprint);
    return true;
  }

  public auditActiveBlueprint(): BlueprintAuditReport | null {
    if (!this.activeBlueprint) return null;
    return auditBlueprint(this.activeBlueprint, this.terrainHeightSampler);
  }

  public getDiagnostics(): RuntimeDiagnostics {
    return {
      fps: Math.round(this.currentFps),
      triangles: this.renderer.info.render.triangles,
      calls: this.renderer.info.render.calls,
      cameraMode: this.cameraMode,
      playerPosition: [
        Number(this.playerPos.x.toFixed(1)),
        Number(this.playerPos.y.toFixed(1)),
        Number(this.playerPos.z.toFixed(1))
      ],
      interactableCount: this.interactables.size,
      activeDioramaId: this.getActiveId(),
      qualityTier: this.qualityTier
    };
  }

  public loadDiorama(mod: DioramaModule): void {
    this.unloadCurrent();

    this.activeModule = mod;
    this.activeBlueprint = {
      schemaVersion: '1.0',
      dioramaId: mod.meta.id,
      title: mod.meta.title,
      gridM: 2.0,
      minPassageClearanceM: 2.0,
      boundsRadiusM: mod.meta.boundsRadius ?? 26,
      placements: [],
      requestedAssets: []
    };
    this.boundsRadius = mod.meta.boundsRadius ?? 26;
    this.terrainHeightSampler = () => 0;
    this.collision.clear();
    this.vehicleAttachment = null;
    this.movementMode = 'grounded';
    this.isGrounded = true;
    this.glideConfig = { ...DEFAULT_GLIDE_CONFIG };
    this.renderer.toneMappingExposure = 1.06;

    // Fresh scene baseline
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(LOFI_SUMMER_PALETTE.summerSky);
    this.scene.fog = new THREE.FogExp2(LOFI_SUMMER_PALETTE.skyZenith, 0.0085);

    const materials = createMaterialToolkit({ qualityTier: this.qualityTier });
    const assets = createAssetToolkit(materials);
    this.activeMaterials = materials;
    this.baseHudHint = DEFAULT_HUD_HINT;
    this.hoveredCommandTarget = null;
    this.ensureCommandTargets().clear();

    const dioramaHud: DioramaHudBridge = {
      setHint: (text: string) => {
        this.baseHudHint = text;
        this.commandCrosshair?.setDefaultHint(text);
        this.hud.setHint(text);
      },
      showToast: (text: string, durationMs?: number) => this.hud.showToast(text, durationMs),
      setObjectives: (items) => this.hud.setObjectives(items),
      setCustomActions: (actions) => this.hud.setCustomActions(actions),
      setStatusBadge: (text: string) => this.hud.setStatusBadge(text),
      setCompanionSpeech: (text: string | null) => this.hud.setCompanionSpeech(text)
    };

    const ctx: DioramaContext = {
      scene: this.scene,
      camera: this.camera,
      palette: { ...LOFI_SUMMER_PALETTE },
      materials,
      assets,
      audio: this.audio,
      hud: dioramaHud,
      registerInteractable: (spec) => {
        this.interactables.set(spec.id, { ...spec, enabled: spec.enabled ?? true });
      },
      unregisterInteractable: (id) => {
        this.interactables.delete(id);
      },
      setInteractableEnabled: (id, enabled) => {
        const spec = this.interactables.get(id);
        if (spec) spec.enabled = enabled;
      },
      setInteractableLabel: (id, label) => {
        const spec = this.interactables.get(id);
        if (spec) spec.label = label;
      },
      createCompanion: (startPos) => {
        const actor = createCompanionActor(
          materials,
          this.hud,
          (x, z) => this.terrainHeightSampler(x, z),
          startPos,
          {
            sampleSurfaceHeight: (x, z, currentY) =>
              this.collision.sampleSupportHeight(x, z, currentY, 1.05, this.terrainHeightSampler, 0.25).height,
            resolveObstacle: (px, pz, nx, nz, feetY) =>
              this.collision.resolveHorizontalBlockers(px, pz, nx, nz, feetY, 1.58, 0.26)
          }
        );
        this.scene.add(actor.root);
        this.companions.push(actor);
        return actor;
      },
      onPhotoTaken: (handler) => {
        this.photoHandlers.add(handler);
        return () => this.photoHandlers.delete(handler);
      },
      getHeightAt: (x, z, fromY) =>
        this.collision.sampleSupportHeight(
          x,
          z,
          fromY ?? this.playerPos.y - 1.65,
          0.85,
          this.terrainHeightSampler
        ).height,
      setTerrainHeightSampler: (fn) => {
        this.terrainHeightSampler = fn;
      },
      applyBlueprint: (blueprint, skipIds = [], options) => {
        this.activeBlueprint = {
          ...blueprint,
          placements: [...blueprint.placements],
          requestedAssets: [...(blueprint.requestedAssets ?? [])]
        };
        const built = buildFromBlueprint(
          this.activeBlueprint,
          materials,
          assets,
          this.terrainHeightSampler,
          new Set(skipIds),
          options ? { ...options, collision: this.collision } : undefined
        );
        this.scene.add(built.group);
        return built;
      },
      registerBlueprintColliders: (blueprint, excludeCollisionIds = []) =>
        registerBlueprintColliders(
          blueprint,
          this.collision,
          this.terrainHeightSampler,
          new Set(excludeCollisionIds)
        ),
      setBlueprint: (blueprint) => {
        this.activeBlueprint = {
          ...blueprint,
          placements: [...blueprint.placements],
          requestedAssets: [...(blueprint.requestedAssets ?? [])]
        };
      },
      recordPlacement: (placement) => {
        if (!this.activeBlueprint) return;
        this.activeBlueprint.placements.push(placement);
      },
      requestCustomAsset: (entry) => {
        if (!this.activeBlueprint) return;
        const list = (this.activeBlueprint.requestedAssets ??= []);
        if (!list.some((item) => item.semanticId === entry.semanticId)) {
          list.push(entry);
        }
      },
      collision: this.collision,
      setGlideConfig: (config) => this.setGlideConfig(config),
      attachToVehicle: (attachment) => this.attachToVehicle(attachment),
      detachFromVehicle: () => this.detachFromVehicle(),
      getMovementMode: () => this.getMovementMode(),
      qualityTier: this.qualityTier,
      applyAtmosphere: (mood, opts) => {
        const handle = applyAtmospherePreset(this.scene, mood, this.renderer, {
          qualityTier: this.qualityTier,
          ...opts
        });
        this.activeAtmosphereHandle = handle;
        return handle;
      },
      raycast: (origin, dir, targets, maxDist) => this.raycast(origin, dir, targets, maxDist),
      raycastFromCamera: (targets, maxDist) => this.raycastFromCamera(targets, maxDist),
      isKeyHeld: (code) => this.isKeyHeld(code),
      onPointerDrag: (handler) => this.onPointerDrag(handler),
      onCompanionCommand: (handler) => this.onCompanionCommand(handler),
      onActiveToolUse: (handler) => this.onActiveToolUse(handler),
      registerCommandTarget: (spec) => {
        this.ensureCommandTargets().register(spec);
      },
      unregisterCommandTarget: (id) => {
        this.ensureCommandTargets().unregister(id);
        if (this.hoveredCommandTarget?.id === id) {
          this.setHoveredCommandTarget(null);
        }
      },
      setCommandTargetEnabled: (id, enabled) => {
        this.ensureCommandTargets().setEnabled(id, enabled);
        if (!enabled && this.hoveredCommandTarget?.id === id) {
          this.setHoveredCommandTarget(null);
        }
      },
      getHoveredCommandTarget: () => this.hoveredCommandTarget,
      setGlobalClippingPlanes: (planes) => this.setGlobalClippingPlanes(planes)
    };

    // Reset HUD
    this.hud.setHint(DEFAULT_HUD_HINT);
    this.hud.setCustomActions([]);
    this.hud.setObjectives([]);
    this.hud.setCompanionSpeech(null);
    this.hud.setStatusBadge(mod.meta.theme);

    this.activeInstance = mod.create(ctx);

    // High-tier opt-in upgrades for scenes that did not invoke ctx.applyAtmosphere() directly
    if (this.qualityTier === 'high') {
      if (!this.scene.environment) {
        const bgHex =
          this.scene.background instanceof THREE.Color
            ? this.scene.background.getHex()
            : LOFI_SUMMER_PALETTE.summerSky;
        const envRT = createSkyEnvironmentMap(
          this.renderer,
          LOFI_SUMMER_PALETTE.skyZenith,
          bgHex,
          LOFI_SUMMER_PALETTE.shadowSoft
        );
        if (envRT) {
          this.activeEnvRT = envRT;
          this.scene.environment = envRT.texture;
        }
      }
      this.scene.traverse((obj) => {
        if (obj instanceof THREE.DirectionalLight && obj.castShadow) {
          if (obj.shadow.mapSize.x < 2048 || obj.shadow.mapSize.y < 2048) {
            obj.shadow.mapSize.set(2048, 2048);
            obj.shadow.normalBias = Math.max(obj.shadow.normalBias, 0.02);
            obj.shadow.map?.dispose();
            obj.shadow.map = null;
          }
        }
      });
    }

    // Position player at spawn
    const spawn = mod.meta.spawnPosition ?? [0, 0, 15];
    const spawnSupport = this.collision.sampleSupportHeight(
      spawn[0],
      spawn[2],
      spawn[1],
      0.85,
      this.terrainHeightSampler
    );
    const groundY = spawnSupport.height;
    this.playerPos.set(spawn[0], Math.max(spawn[1], groundY) + 1.65, spawn[2]);
    this.velocityY = 0;
    this.isGrounded = true;
    this.movementMode = 'grounded';
    this.idleSeconds = 0;

    const lookAt = mod.meta.spawnLookAt ?? [0, 3, 0];
    const dx = lookAt[0] - this.playerPos.x;
    const dy = lookAt[1] - this.playerPos.y;
    const dz = lookAt[2] - this.playerPos.z;
    this.yaw = Math.atan2(-dx, -dz);
    this.pitch = THREE.MathUtils.clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.1, 1.1);

    const maxOrbit = Math.max(ORBIT_RADIUS_MAX, this.boundsRadius * 2.0);
    this.orbitTarget.set(0, Math.min(10, 2 + Math.max(0, this.boundsRadius - 26) * 0.12), 0);
    this.orbitYaw = 0.72;
    this.orbitPitch = 0.56;
    this.orbitRadius = Math.min(maxOrbit, Math.max(24, this.boundsRadius * 1.25));

    this.setCameraMode(mod.meta.defaultCameraMode ?? 'first-person');
  }

  public unloadCurrent(): void {
    this.audio.stopAmbience();
    if (this.activeInstance) {
      try {
        this.activeInstance.dispose();
      } catch {
        // Ignore cleanup errors from experimental modules
      }
      this.activeInstance = null;
    }
    for (const c of this.companions) {
      c.dispose();
    }
    this.companions = [];
    this.interactables.clear();
    if (this.commandCrosshair) {
      this.commandCrosshair.dispose();
      this.commandCrosshair = null;
    }
    this.commandTargets?.clear();
    this.setHoveredCommandTarget(null);
    this.activeMaterials = null;
    this.photoHandlers.clear();
    this.continuousInput.clearAll();
    this.clearHeldKeys();
    this.isDragging = false;
    this.resetPointerClickState();
    this.renderer.clippingPlanes = [];
    this.collision.clear();
    this.vehicleAttachment = null;
    this.movementMode = 'grounded';
    this.isGrounded = true;
    this.focusedInteractable = null;
    this.callbacks.onInteractableFocus(null);
    if (this.activeAtmosphereHandle) {
      this.activeAtmosphereHandle.dispose();
      this.activeAtmosphereHandle = null;
    }
    if (this.activeEnvRT) {
      if (this.scene.environment === this.activeEnvRT.texture) {
        this.scene.environment = null;
      }
      this.activeEnvRT.dispose();
      this.activeEnvRT = null;
    }
    this.scene.environment = null;
    disposeObjectTree(this.scene);
    disposeCachedSurfaceTextures();
    this.activeModule = null;
    this.activeBlueprint = null;
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener?.('pointerlockchange', this.handlePointerLockChange);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('wheel', this.handleWheel, { passive: true });
    canvas.addEventListener('dblclick', this.handleDoubleClick);
  }

  private isPointerLocked(): boolean {
    return typeof document !== 'undefined' && document.pointerLockElement === this.renderer.domElement;
  }

  private resetPointerClickState(): void {
    this.pointerDownActive = false;
    this.pointerDownTravel = 0;
  }

  private ensureCommandTargets(): CommandTargetRegistry {
    if (!this.commandTargets) {
      this.commandTargets = new CommandTargetRegistry();
    }
    return this.commandTargets;
  }

  private toCrosshairTargets(specs: readonly CommandTargetSpec[]): CrosshairCommandTarget[] {
    return specs.map((spec) => ({
      id: spec.id,
      position: spec.position,
      ringPosition: spec.ringPosition,
      actionVerb: spec.actionVerb ?? spec.label,
      label: spec.actionVerb ? spec.label : undefined,
      object: spec.object,
      radius: spec.radius,
      ringRadius: spec.ringRadius,
      enabled: spec.enabled,
      speech: spec.speech
    }));
  }

  private ensureCommandCrosshair(): CrosshairCommandController | null {
    if (this.commandCrosshair) return this.commandCrosshair;
    if (!this.activeMaterials) return null;
    this.commandCrosshair = new CrosshairCommandController({
      parent: this.scene,
      materials: this.activeMaterials,
      hud: this.hud,
      defaultHint: this.baseHudHint ?? DEFAULT_HUD_HINT,
      raycast: (origin, dir, targets, maxDist) => this.raycast(origin, dir, targets, maxDist),
      maxRange: 30,
      coneHalfAngleRad: THREE.MathUtils.degToRad(18)
    });
    return this.commandCrosshair;
  }

  private setHoveredCommandTarget(next: CommandTargetSpec | null): void {
    const prevId = this.hoveredCommandTarget?.id ?? null;
    const nextId = next?.id ?? null;
    this.hoveredCommandTarget = next;
    if (prevId !== nextId) {
      this.callbacks?.onCommandTargetFocus?.(next);
      if (next && this.cameraMode === 'first-person') {
        this.audio?.playTargetLock?.();
      }
    }
  }

  private updateCommandTargetFocus(dt: number): void {
    const registry = this.ensureCommandTargets();
    if (registry.size === 0) {
      if (this.commandCrosshair) {
        this.commandCrosshair.clearHover();
      }
      this.setHoveredCommandTarget(null);
      return;
    }

    const controller = this.ensureCommandCrosshair();
    if (!controller) return;

    if (this.cameraMode !== 'first-person') {
      controller.clearHover();
      this.setHoveredCommandTarget(null);
      return;
    }

    this.camera.updateMatrixWorld();
    const origin = (this.commandFocusOrigin ??= new THREE.Vector3());
    const direction = (this.commandFocusDir ??= new THREE.Vector3());
    this.camera.getWorldPosition(origin);
    this.camera.getWorldDirection(direction).normalize();

    const hovered = controller.update(dt, origin, direction, this.toCrosshairTargets(registry.list()));
    this.setHoveredCommandTarget(hovered ? (registry.get(hovered.id) ?? null) : null);
  }

  private dispatchCompanionCommand(): boolean {
    const modalOpen = hasOpenModalDialog();
    if (modalOpen || !this.shortcutsEnabled || this.cameraMode === 'photo') {
      return false;
    }

    this.camera.updateMatrixWorld();
    const origin = new THREE.Vector3();
    const direction = new THREE.Vector3();
    this.camera.getWorldPosition(origin);
    this.camera.getWorldDirection(direction).normalize();

    const hits = this.raycastFromCamera();
    const hit = hits.length > 0 ? hits[0] : null;

    const registry = this.ensureCommandTargets();
    let resolvedTarget: CommandTargetSpec | null =
      this.hoveredCommandTarget && this.hoveredCommandTarget.enabled !== false ? this.hoveredCommandTarget : null;

    if (!resolvedTarget && registry.size > 0) {
      resolvedTarget = registry.findByObject(hit ? hit.object : null);
      if (!resolvedTarget) {
        const controller = this.ensureCommandCrosshair();
        const selected = controller?.selectTarget(origin, direction, this.toCrosshairTargets(registry.list())) ?? null;
        if (selected) {
          resolvedTarget = registry.get(selected.id) ?? null;
        }
      }
    }

    const commandInfo: CompanionCommandInfo = {
      origin,
      direction,
      hit,
      hits,
      hitPoint: hit ? hit.point.clone() : null,
      hitObject: hit ? hit.object : null,
      cameraMode: this.cameraMode,
      targetId: resolvedTarget?.id ?? null,
      target: resolvedTarget ?? null
    };

    if (resolvedTarget) {
      if (this.commandCrosshair) {
        this.commandCrosshair.dispatch({
          id: resolvedTarget.id,
          position: resolvedTarget.position,
          actionVerb: resolvedTarget.actionVerb ?? resolvedTarget.label,
          onDispatch: () => {}
        });
      }
      resolvedTarget.onCommand?.(commandInfo);
    }

    return this.continuousInput.recordCompanionCommand(
      commandInfo,
      this.shortcutsEnabled,
      false,
      false
    );
  }

  private dispatchActiveToolUse(source: ActiveToolSource, locked: boolean): boolean {
    const modalOpen = hasOpenModalDialog();
    if (modalOpen || !this.shortcutsEnabled || this.cameraMode === 'photo') {
      return false;
    }

    this.camera.updateMatrixWorld();
    const origin = new THREE.Vector3();
    const direction = new THREE.Vector3();
    this.camera.getWorldPosition(origin);
    this.camera.getWorldDirection(direction).normalize();

    return this.continuousInput.recordActiveToolUse(
      {
        source,
        origin,
        direction,
        cameraMode: this.cameraMode,
        locked
      },
      this.shortcutsEnabled,
      false,
      false
    );
  }

  private handlePointerLockChange = (): void => {
    this.onPointerLockChange();
  };

  private onPointerLockChange(): void {
    if (!this.isPointerLocked()) {
      this.continuousInput.setPointerToolHeld(false);
    }
  }

  private handleWindowBlur = (): void => {
    this.onWindowBlur();
  };

  private onWindowBlur(): void {
    this.clearHeldKeys();
    this.isDragging = false;
    this.resetPointerClickState();
    this.continuousInput.resetTransient();
  }

  private handleResize = (): void => {
    const width = Math.max(this.container.clientWidth, 320);
    const height = Math.max(this.container.clientHeight, 240);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.onKeyDown(e);
  };

  private onKeyDown(e: KeyboardEvent): void {
    if (hasOpenModalDialog()) {
      this.clearHeldKeys();
      return;
    }

    const code = e.code;
    if (code === 'Escape' && this.cameraMode === 'photo' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.setCameraMode('first-person');
      return;
    }

    if (shouldIgnoreShortcutEvent(e)) return;

    if (!this.shortcutsEnabled && isSingleCharacterShortcutCode(code)) {
      return;
    }

    this.keys.add(code);

    if (code === 'KeyE') {
      if (!e.repeat) {
        this.triggerFocusedInteractable();
      }
    } else if (code === 'KeyV') {
      this.toggleCameraMode();
    } else if (code === 'KeyP') {
      this.togglePhotoMode();
    } else if (code === 'KeyF') {
      if (!e.repeat) {
        if (this.cameraMode === 'photo') {
          this.takePhoto();
        } else {
          this.dispatchCompanionCommand();
        }
      }
    } else if (code === 'KeyQ') {
      if (!e.repeat && this.cameraMode !== 'photo') {
        this.dispatchActiveToolUse('key', this.isPointerLocked());
      }
    } else if (code === 'Space' && this.cameraMode !== 'orbit') {
      if (this.vehicleAttachment) {
        this.detachFromVehicle();
      } else if (this.movementMode === 'climbing') {
        this.movementMode = 'airborne';
        this.velocityY = 4.6;
        this.isGrounded = false;
      } else if (this.isGrounded) {
        this.velocityY = 5.4;
        this.isGrounded = false;
        this.movementMode = 'airborne';
      }
    } else if (!e.repeat) {
      if (code === 'KeyJ') {
        this.adjustCameraLook(0.12, 0);
      } else if (code === 'KeyL') {
        this.adjustCameraLook(-0.12, 0);
      } else if (code === 'KeyI') {
        this.adjustCameraLook(0, 0.08);
      } else if (code === 'KeyK') {
        this.adjustCameraLook(0, -0.08);
      } else if (this.cameraMode === 'orbit' && (code === 'Equal' || code === 'NumpadAdd')) {
        this.adjustOrbitZoom(-2.5);
      } else if (this.cameraMode === 'orbit' && (code === 'Minus' || code === 'NumpadSubtract')) {
        this.adjustOrbitZoom(2.5);
      }
    }
  }

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.onKeyUp(e);
  };

  private onKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
    if (e.code === 'KeyE') {
      this.continuousInput.resetInteractHold();
    } else if (e.code === 'KeyQ' && !this.continuousInput.isPointerToolHeld()) {
      this.continuousInput.resetActiveToolHold();
    }
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.onPointerDown(e);
  };

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    if (hasOpenModalDialog()) return;

    const locked = this.isPointerLocked();
    if (locked) {
      if (this.shortcutsEnabled && this.cameraMode !== 'photo') {
        this.continuousInput.setPointerToolHeld(true);
        this.dispatchActiveToolUse('pointer-lock', true);
      }
      return;
    }

    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.pointerDownActive = true;
    this.pointerDownTravel = 0;
  }

  private handleDoubleClick = (): void => {
    if (this.cameraMode !== 'orbit' && this.renderer.domElement.requestPointerLock) {
      try {
        this.renderer.domElement.requestPointerLock();
      } catch {
        // Fallback drag look remains active
      }
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    this.onPointerMove(e);
  };

  private onPointerMove(e: PointerEvent): void {
    if (hasOpenModalDialog()) {
      this.isDragging = false;
      this.resetPointerClickState();
      this.continuousInput.resetDragDelta();
      this.continuousInput.setPointerToolHeld(false);
      return;
    }

    const locked = this.isPointerLocked();
    if (!locked && !this.isDragging) return;

    const dx = locked ? e.movementX : e.clientX - this.lastPointerX;
    const dy = locked ? e.movementY : e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    if (!locked && this.pointerDownActive) {
      this.pointerDownTravel += Math.hypot(dx, dy);
    }

    this.continuousInput.recordPointerDrag(
      { dx, dy, clientX: e.clientX, clientY: e.clientY, locked },
      this.shortcutsEnabled,
      false
    );

    if (this.cameraMode === 'orbit') {
      this.adjustCameraLook(-dx * 0.006, dy * 0.005);
    } else {
      const sens = locked ? 0.0022 : 0.0042;
      this.adjustCameraLook(-dx * sens, -dy * sens);
    }
  }

  private handlePointerUp = (e?: PointerEvent): void => {
    this.onPointerUp(e);
  };

  private onPointerUp(e?: PointerEvent): void {
    if (e && typeof e.button === 'number' && e.button !== 0) return;

    const wasPointerDown = this.pointerDownActive;
    const travel = this.pointerDownTravel;
    this.isDragging = false;
    this.resetPointerClickState();
    this.continuousInput.setPointerToolHeld(false);

    if (
      wasPointerDown &&
      travel <= ACTIVE_TOOL_CLICK_THRESHOLD_PX &&
      !hasOpenModalDialog() &&
      this.shortcutsEnabled &&
      this.cameraMode !== 'photo'
    ) {
      this.dispatchActiveToolUse('pointer-click', false);
    }
  }

  private handleWheel = (e: WheelEvent): void => {
    if (this.cameraMode === 'orbit') {
      this.adjustOrbitZoom(e.deltaY * 0.02);
    }
  };

  private updateKeyboardCamera(dt: number): void {
    if (!this.shortcutsEnabled) return;

    let deltaYaw = 0;
    let deltaPitch = 0;
    const yawSpeed = 1.65;
    const pitchSpeed = 1.25;
    if (this.keys.has('KeyJ')) deltaYaw += yawSpeed * dt;
    if (this.keys.has('KeyL')) deltaYaw -= yawSpeed * dt;
    if (this.keys.has('KeyI')) deltaPitch += pitchSpeed * dt;
    if (this.keys.has('KeyK')) deltaPitch -= pitchSpeed * dt;
    if (deltaYaw !== 0 || deltaPitch !== 0) {
      this.adjustCameraLook(deltaYaw, deltaPitch);
    }

    if (this.cameraMode === 'orbit') {
      let deltaRadius = 0;
      const zoomSpeed = 16;
      if (this.keys.has('Equal') || this.keys.has('NumpadAdd')) deltaRadius -= zoomSpeed * dt;
      if (this.keys.has('Minus') || this.keys.has('NumpadSubtract')) deltaRadius += zoomSpeed * dt;
      if (deltaRadius !== 0) {
        this.adjustOrbitZoom(deltaRadius);
      }
    }
  }

  private updateMovement(dt: number): number {
    this.playerForward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();

    // Vehicle / rideable platform attachment mode
    if (this.vehicleAttachment) {
      const att = this.vehicleAttachment;
      att.object.updateWorldMatrix(true, false);
      const localOff = att.localOffset ?? [0, 0, 0];
      const worldSeat = new THREE.Vector3(localOff[0], localOff[1], localOff[2]);
      att.object.localToWorld(worldSeat);
      this.playerPos.set(worldSeat.x, worldSeat.y + (att.eyeHeight ?? 1.65), worldSeat.z);
      this.movementMode = 'riding';
      this.isGrounded = false;
      this.velocityY = 0;
      this.idleSeconds = 0;
      return 0;
    }

    let moveZ = 0;
    let moveX = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveZ += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveZ -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;

    const feetY = this.playerPos.y - 1.65;

    // Check climbable ladders / ledges
    const climbHit = this.collision.findClimbable(this.playerPos.x, feetY, this.playerPos.z);
    if (
      this.movementMode !== 'climbing' &&
      climbHit &&
      this.cameraMode !== 'orbit' &&
      (moveZ > 0 || (!this.isGrounded && this.keys.has('Space')))
    ) {
      this.movementMode = 'climbing';
      this.isGrounded = false;
      this.velocityY = 0;
    }

    if (this.movementMode === 'climbing') {
      if (!climbHit) {
        this.movementMode = 'airborne';
      } else {
        const climbSpeed = climbHit.volume.climbSpeed ?? 3.4;
        const climbInput = moveZ !== 0 ? moveZ : this.keys.has('Space') ? 1 : 0;
        const nextFeetY = feetY + climbInput * climbSpeed * dt;

        // Gentle lateral strafing along climbable width
        if (moveX !== 0) {
          const strafeX = this.playerPos.x + right.x * moveX * 2.0 * dt;
          const strafeZ = this.playerPos.z + right.z * moveX * 2.0 * dt;
          const resolved = this.collision.resolveHorizontalBlockers(
            this.playerPos.x,
            this.playerPos.z,
            strafeX,
            strafeZ,
            feetY
          );
          this.playerPos.x = resolved.x;
          this.playerPos.z = resolved.z;
        }

        if (nextFeetY >= climbHit.topY - 0.12 && climbInput > 0) {
          // Step cleanly onto upper deck
          this.playerPos.y = climbHit.topY + 1.65;
          this.playerPos.x += this.playerForward.x * 0.45;
          this.playerPos.z += this.playerForward.z * 0.45;
          this.movementMode = 'grounded';
          this.isGrounded = true;
          this.velocityY = 0;
        } else if (nextFeetY <= climbHit.bottomY + 0.05 && climbInput < 0) {
          this.playerPos.y = climbHit.bottomY + 1.65;
          this.movementMode = 'grounded';
          this.isGrounded = true;
          this.velocityY = 0;
        } else {
          this.playerPos.y = THREE.MathUtils.clamp(nextFeetY, climbHit.bottomY, climbHit.topY) + 1.65;
        }

        this.idleSeconds = climbInput !== 0 || moveX !== 0 ? 0 : this.idleSeconds + dt;
        return Math.abs(climbInput) * climbSpeed;
      }
    }

    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 1.55 : 1.0;
    const speed = this.movementMode === 'gliding' ? this.glideConfig.horizontalSpeed : 5.4 * sprint;

    let movedSpeed = 0;
    if (moveX !== 0 || moveZ !== 0) {
      const dir = new THREE.Vector3()
        .addScaledVector(this.playerForward, moveZ)
        .addScaledVector(right, moveX)
        .normalize();
      const candX = this.playerPos.x + dir.x * speed * dt;
      const candZ = this.playerPos.z + dir.z * speed * dt;

      const resolved = this.collision.resolveHorizontalBlockers(
        this.playerPos.x,
        this.playerPos.z,
        candX,
        candZ,
        feetY
      );
      this.playerPos.x = resolved.x;
      this.playerPos.z = resolved.z;

      // Soft circular containment
      const radial = Math.hypot(this.playerPos.x, this.playerPos.z);
      if (radial > this.boundsRadius) {
        const clampRatio = this.boundsRadius / radial;
        this.playerPos.x *= clampRatio;
        this.playerPos.z *= clampRatio;
      }

      movedSpeed = speed;
      this.idleSeconds = 0;
      this.footstepTimer += dt * sprint;
      if (this.footstepTimer > 0.44 && this.isGrounded) {
        this.footstepTimer = 0;
        this.audio.playFootstep();
      }
    } else {
      this.idleSeconds += dt;
    }

    // Stacked walkable support & moving platform attachment
    const support = this.collision.sampleSupportHeight(
      this.playerPos.x,
      this.playerPos.z,
      feetY,
      0.85,
      this.terrainHeightSampler
    );
    if (this.isGrounded && support.delta.lengthSq() > 1e-10) {
      this.playerPos.add(support.delta);
      const radial = Math.hypot(this.playerPos.x, this.playerPos.z);
      if (radial > this.boundsRadius) {
        const clampRatio = this.boundsRadius / radial;
        this.playerPos.x *= clampRatio;
        this.playerPos.z *= clampRatio;
      }
    }

    // Gravity, gliding, updrafts, & stacked surface grounding (eye height = 1.65m)
    const groundEyeY = support.height + 1.65;
    if (!this.isGrounded || this.playerPos.y > groundEyeY + 0.02) {
      const updraft = this.collision.sampleUpdraft(this.playerPos.x, this.playerPos.y - 1.65, this.playerPos.z);
      const wantsGlide =
        this.glideConfig.enabled &&
        this.cameraMode !== 'orbit' &&
        this.keys.has('Space') &&
        (this.velocityY < -0.25 || updraft.active || this.movementMode === 'gliding');

      if (wantsGlide) {
        this.movementMode = 'gliding';
        if (updraft.active && this.playerPos.y - 1.65 < updraft.maxY) {
          const targetLift = updraft.liftSpeed * this.glideConfig.updraftBoost;
          this.velocityY = THREE.MathUtils.lerp(this.velocityY, targetLift, Math.min(1, dt * 6));
        } else {
          this.velocityY = Math.max(this.velocityY - 6.5 * dt, -this.glideConfig.maxFallSpeed);
        }
      } else {
        this.movementMode = 'airborne';
        this.velocityY -= 14.5 * dt;
      }

      this.playerPos.y += this.velocityY * dt;
      if (this.playerPos.y <= groundEyeY) {
        this.playerPos.y = groundEyeY;
        this.velocityY = 0;
        this.isGrounded = true;
        this.movementMode = 'grounded';
      }
    } else {
      this.playerPos.y = THREE.MathUtils.lerp(this.playerPos.y, groundEyeY, Math.min(1, dt * 12));
      this.isGrounded = true;
      this.movementMode = 'grounded';
    }

    return movedSpeed;
  }

  private updateCamera(movedSpeed: number): void {
    if (this.cameraMode === 'orbit') {
      const horiz = Math.cos(this.orbitPitch) * this.orbitRadius;
      const y = Math.sin(this.orbitPitch) * this.orbitRadius;
      this.camera.position.set(
        this.orbitTarget.x + Math.sin(this.orbitYaw) * horiz,
        this.orbitTarget.y + y,
        this.orbitTarget.z + Math.cos(this.orbitYaw) * horiz
      );
      this.camera.lookAt(this.orbitTarget);
    } else {
      const bob = movedSpeed > 0.1 && this.isGrounded ? Math.sin(this.elapsed * 9.5) * 0.035 : 0;
      this.camera.position.set(this.playerPos.x, this.playerPos.y + bob, this.playerPos.z);
      const euler = new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(euler);
    }
  }

  private updateInteractableFocus(): void {
    let best: InteractableSpec | null = null;
    let bestScore = Infinity;
    const objPos = new THREE.Vector3();
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);

    for (const spec of this.interactables.values()) {
      if (spec.enabled === false) continue;
      spec.object.getWorldPosition(objPos);
      const dist = this.playerPos.distanceTo(objPos);
      const maxRadius = spec.radius ?? 4.2;
      if (dist > maxRadius) continue;

      const toObj = objPos.clone().sub(this.camera.position).normalize();
      const align = camDir.dot(toObj);
      // Either reasonably in view or standing right next to it
      if (this.cameraMode === 'orbit' || align > 0.32 || dist < 2.3) {
        const score = dist - align * 1.4;
        if (score < bestScore) {
          bestScore = score;
          best = spec;
        }
      }
    }

    if (best !== this.focusedInteractable) {
      this.focusedInteractable = best;
      this.callbacks.onInteractableFocus(best);
    }
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;
    this.elapsed += dt;

    const modalOpen = hasOpenModalDialog();
    if (modalOpen) {
      this.clearHeldKeys();
      this.isDragging = false;
      this.resetPointerClickState();
    }

    this.collision.updateMovingPlatforms();
    const movedSpeed = this.updateMovement(dt);
    this.updateKeyboardCamera(dt);
    this.updateCamera(movedSpeed);

    const inputSnapshot = this.continuousInput.stepFrame(
      dt,
      this.keys,
      this.shortcutsEnabled,
      modalOpen,
      this.cameraMode === 'photo'
    );

    const state: RuntimeState = {
      elapsed: this.elapsed,
      cameraMode: this.cameraMode,
      playerPosition: this.playerPos.clone(),
      playerForward: this.playerForward.clone(),
      playerSpeed: movedSpeed,
      idleSeconds: this.idleSeconds,
      movementMode: this.movementMode,
      isGrounded: this.isGrounded,
      isInteractHeld: inputSnapshot.isInteractHeld,
      interactHoldSeconds: inputSnapshot.interactHoldSeconds,
      pointerDragDelta: inputSnapshot.pointerDragDelta,
      isActiveToolHeld: inputSnapshot.isActiveToolHeld,
      activeToolHoldSeconds: inputSnapshot.activeToolHoldSeconds,
      activeToolTriggered: inputSnapshot.activeToolTriggered,
      companionCommandTriggered: inputSnapshot.companionCommandTriggered
    };

    if (this.activeInstance) {
      this.activeInstance.update(dt, state);
    }
    for (const c of this.companions) {
      c.update(dt, state);
    }
    this.updateInteractableFocus();
    this.updateCommandTargetFocus(dt);

    this.renderer.render(this.scene, this.camera);

    this.frameCounter++;
    this.fpsAccum += dt;
    if (this.fpsAccum >= 0.45) {
      this.currentFps = this.frameCounter / this.fpsAccum;
      this.frameCounter = 0;
      this.fpsAccum = 0;
      this.callbacks.onDiagnostics(this.getDiagnostics());
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.unloadCurrent();
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener?.('pointerlockchange', this.handlePointerLockChange);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.dispose();
  }
}
