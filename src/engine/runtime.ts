import * as THREE from 'three';
import { createAssetToolkit } from './assets';
import { SynthAudio } from './audio';
import {
  auditBlueprint,
  buildFromBlueprint,
  downloadBlueprintFile,
  exportBlueprintJson,
  type BlueprintAuditReport,
  type DioramaBlueprint
} from './blueprint';
import { createCompanionActor } from './companion';
import {
  applyCameraLook,
  applyOrbitZoom,
  hasOpenModalDialog,
  isSingleCharacterShortcutCode,
  shouldIgnoreShortcutEvent
} from './controls';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from './palette';

export { shouldIgnoreShortcutEvent };
import type {
  CameraMode,
  CompanionController,
  DioramaContext,
  DioramaHudBridge,
  DioramaInstance,
  DioramaModule,
  InteractableSpec,
  RuntimeState
} from './types';

export interface RuntimeDiagnostics {
  fps: number;
  triangles: number;
  calls: number;
  cameraMode: CameraMode;
  playerPosition: [number, number, number];
  interactableCount: number;
  activeDioramaId: string | null;
}

export interface RuntimeCallbacks {
  onInteractableFocus: (spec: InteractableSpec | null) => void;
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
  private interactables = new Map<string, InteractableSpec>();
  private companions: CompanionController[] = [];
  private photoHandlers = new Set<(info: { cameraPos: THREE.Vector3; cameraDir: THREE.Vector3 }) => void>();
  private terrainHeightSampler: (x: number, z: number) => number = () => 0;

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
  private idleSeconds = 0;
  private footstepTimer = 0;
  private boundsRadius = 26;

  private keys = new Set<string>();
  private shortcutsEnabled = true;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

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
    this.camera = new THREE.PerspectiveCamera(62, width / height, 0.1, 260);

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

  public getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  public setCameraMode(mode: CameraMode): void {
    const prevMode = this.cameraMode;
    this.cameraMode = mode;
    if ((mode !== 'first-person' || prevMode === 'photo') && document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    this.callbacks.onCameraModeChange(mode);
  }

  public setShortcutsEnabled(enabled: boolean): void {
    this.shortcutsEnabled = enabled;
    if (!enabled) {
      this.clearHeldKeys();
    }
  }

  public isShortcutsEnabled(): boolean {
    return this.shortcutsEnabled;
  }

  public clearHeldKeys(): void {
    this.keys.clear();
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
    this.orbitRadius = applyOrbitZoom(this.orbitRadius, deltaRadius);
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
    const groundY = this.terrainHeightSampler(x, z);
    this.playerPos.set(x, y !== null ? y : groundY + 1.65, z);
    this.velocityY = 0;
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
      activeDioramaId: this.getActiveId()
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

    // Fresh scene baseline
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(LOFI_SUMMER_PALETTE.summerSky);
    this.scene.fog = new THREE.FogExp2(LOFI_SUMMER_PALETTE.skyZenith, 0.0085);

    const materials = createMaterialToolkit();
    const assets = createAssetToolkit(materials);

    const ctx: DioramaContext = {
      scene: this.scene,
      camera: this.camera,
      palette: { ...LOFI_SUMMER_PALETTE },
      materials,
      assets,
      audio: this.audio,
      hud: this.hud,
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
          startPos
        );
        this.scene.add(actor.root);
        this.companions.push(actor);
        return actor;
      },
      onPhotoTaken: (handler) => {
        this.photoHandlers.add(handler);
        return () => this.photoHandlers.delete(handler);
      },
      setTerrainHeightSampler: (fn) => {
        this.terrainHeightSampler = fn;
      },
      applyBlueprint: (blueprint, skipIds = []) => {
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
          new Set(skipIds)
        );
        this.scene.add(built.group);
        return built;
      },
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
      }
    };

    // Reset HUD
    this.hud.setCustomActions([]);
    this.hud.setObjectives([]);
    this.hud.setCompanionSpeech(null);
    this.hud.setStatusBadge(mod.meta.theme);

    this.activeInstance = mod.create(ctx);

    // Position player at spawn
    const spawn = mod.meta.spawnPosition ?? [0, 0, 15];
    const groundY = this.terrainHeightSampler(spawn[0], spawn[2]);
    this.playerPos.set(spawn[0], Math.max(spawn[1], groundY) + 1.65, spawn[2]);
    this.velocityY = 0;
    this.idleSeconds = 0;

    const lookAt = mod.meta.spawnLookAt ?? [0, 3, 0];
    const dx = lookAt[0] - this.playerPos.x;
    const dy = lookAt[1] - this.playerPos.y;
    const dz = lookAt[2] - this.playerPos.z;
    this.yaw = Math.atan2(-dx, -dz);
    this.pitch = THREE.MathUtils.clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.1, 1.1);

    this.orbitTarget.set(0, 2, 0);
    this.orbitYaw = 0.72;
    this.orbitPitch = 0.56;
    this.orbitRadius = Math.max(24, this.boundsRadius * 1.15);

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
    this.photoHandlers.clear();
    this.focusedInteractable = null;
    this.callbacks.onInteractableFocus(null);
    disposeObjectTree(this.scene);
    this.activeModule = null;
    this.activeBlueprint = null;
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('wheel', this.handleWheel, { passive: true });
    canvas.addEventListener('dblclick', this.handleDoubleClick);
  }

  private handleWindowBlur = (): void => {
    this.clearHeldKeys();
    this.isDragging = false;
  };

  private handleResize = (): void => {
    const width = Math.max(this.container.clientWidth, 320);
    const height = Math.max(this.container.clientHeight, 240);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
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
      this.triggerFocusedInteractable();
    } else if (code === 'KeyV') {
      this.toggleCameraMode();
    } else if (code === 'KeyP') {
      this.togglePhotoMode();
    } else if (code === 'KeyF' && this.cameraMode === 'photo') {
      this.takePhoto();
    } else if (code === 'Space' && this.isGrounded && this.cameraMode !== 'orbit') {
      this.velocityY = 5.4;
      this.isGrounded = false;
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
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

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
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (!locked && !this.isDragging) return;

    const dx = locked ? e.movementX : e.clientX - this.lastPointerX;
    const dy = locked ? e.movementY : e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    if (this.cameraMode === 'orbit') {
      this.adjustCameraLook(-dx * 0.006, dy * 0.005);
    } else {
      const sens = locked ? 0.0022 : 0.0042;
      this.adjustCameraLook(-dx * sens, -dy * sens);
    }
  };

  private handlePointerUp = (): void => {
    this.isDragging = false;
  };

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
    let moveZ = 0;
    let moveX = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveZ += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveZ -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;

    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 1.55 : 1.0;
    const speed = 5.4 * sprint;

    this.playerForward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();

    let movedSpeed = 0;
    if (moveX !== 0 || moveZ !== 0) {
      const dir = new THREE.Vector3()
        .addScaledVector(this.playerForward, moveZ)
        .addScaledVector(right, moveX)
        .normalize();
      this.playerPos.x += dir.x * speed * dt;
      this.playerPos.z += dir.z * speed * dt;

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

    // Gravity & terrain grounding (eye height = 1.65m)
    const groundEyeY = this.terrainHeightSampler(this.playerPos.x, this.playerPos.z) + 1.65;
    if (!this.isGrounded || this.playerPos.y > groundEyeY + 0.02) {
      this.velocityY -= 14.5 * dt;
      this.playerPos.y += this.velocityY * dt;
      if (this.playerPos.y <= groundEyeY) {
        this.playerPos.y = groundEyeY;
        this.velocityY = 0;
        this.isGrounded = true;
      }
    } else {
      this.playerPos.y = THREE.MathUtils.lerp(this.playerPos.y, groundEyeY, Math.min(1, dt * 12));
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

    const movedSpeed = this.updateMovement(dt);
    this.updateKeyboardCamera(dt);
    this.updateCamera(movedSpeed);

    const state: RuntimeState = {
      elapsed: this.elapsed,
      cameraMode: this.cameraMode,
      playerPosition: this.playerPos.clone(),
      playerForward: this.playerForward.clone(),
      playerSpeed: movedSpeed,
      idleSeconds: this.idleSeconds
    };

    if (this.activeInstance) {
      this.activeInstance.update(dt, state);
    }
    for (const c of this.companions) {
      c.update(dt, state);
    }
    this.updateInteractableFocus();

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
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.dispose();
  }
}
