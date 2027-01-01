import * as THREE from 'three';
import { isSingleCharacterShortcutCode } from './controls';
import type { ActiveToolUseInfo, CompanionCommandInfo, PointerDragInfo } from './types';

/** Maximum pointer travel in pixels for an unlocked left click to count as an active-tool trigger rather than a camera drag. */
export const ACTIVE_TOOL_CLICK_THRESHOLD_PX = 5;

export interface FrameInputSnapshot {
  readonly isInteractHeld: boolean;
  readonly interactHoldSeconds: number;
  readonly pointerDragDelta: [number, number];
  readonly isActiveToolHeld: boolean;
  readonly activeToolHoldSeconds: number;
  readonly activeToolTriggered: boolean;
  readonly companionCommandTriggered: boolean;
}

/**
 * Reusable 3D raycast helper backed by a single THREE.Raycaster and scratch vectors
 * to avoid per-frame allocations.
 */
export class RaycastHelper {
  private readonly raycaster = new THREE.Raycaster();
  private readonly originTmp = new THREE.Vector3();
  private readonly dirTmp = new THREE.Vector3();

  public getRaycaster(): THREE.Raycaster {
    return this.raycaster;
  }

  public raycast(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    targets: THREE.Object3D | THREE.Object3D[],
    maxDist?: number,
    camera?: THREE.Camera
  ): THREE.Intersection[] {
    if (maxDist !== undefined && (!Number.isFinite(maxDist) || maxDist <= 0)) {
      if (maxDist !== Infinity) {
        return [];
      }
    }

    this.dirTmp.copy(dir);
    if (this.dirTmp.lengthSq() <= 1e-12) {
      return [];
    }
    this.dirTmp.normalize();
    this.originTmp.copy(origin);

    this.raycaster.near = 0;
    this.raycaster.far = maxDist !== undefined ? maxDist : Infinity;
    this.raycaster.set(this.originTmp, this.dirTmp);
    if (camera) {
      this.raycaster.camera = camera;
    }

    if (Array.isArray(targets)) {
      if (targets.length === 0) return [];
      for (const target of targets) {
        target.updateWorldMatrix(true, true);
      }
      return this.raycaster.intersectObjects(targets, true);
    }

    targets.updateWorldMatrix(true, true);
    return this.raycaster.intersectObject(targets, true);
  }

  public raycastFromCamera(
    camera: THREE.Camera,
    targets: THREE.Object3D | THREE.Object3D[],
    maxDist?: number
  ): THREE.Intersection[] {
    camera.updateMatrixWorld();
    camera.getWorldPosition(this.originTmp);
    camera.getWorldDirection(this.dirTmp);
    return this.raycast(this.originTmp, this.dirTmp, targets, maxDist, camera);
  }
}

/**
 * Tracks continuous keyboard hold duration, active-tool hold/trigger state,
 * companion command triggers, per-frame pointer drag deltas, and input subscriptions
 * while honoring modal dialog, shortcut, and photo-mode guards.
 */
export class ContinuousInputState {
  private interactHoldSeconds = 0;
  private activeToolHoldSeconds = 0;
  private pointerToolHeld = false;
  private pendingActiveToolTriggered = false;
  private pendingCompanionCommandTriggered = false;
  private pendingDragX = 0;
  private pendingDragY = 0;
  private readonly dragHandlers = new Set<(info: PointerDragInfo) => void>();
  private readonly companionCommandHandlers = new Set<(info: CompanionCommandInfo) => void>();
  private readonly activeToolHandlers = new Set<(info: ActiveToolUseInfo) => void>();

  public isKeyHeld(
    code: string,
    keys: ReadonlySet<string>,
    shortcutsEnabled: boolean,
    modalOpen: boolean
  ): boolean {
    if (modalOpen) return false;
    if (!shortcutsEnabled && isSingleCharacterShortcutCode(code)) {
      return false;
    }
    return keys.has(code);
  }

  public onPointerDrag(handler: (info: PointerDragInfo) => void): () => void {
    this.dragHandlers.add(handler);
    return () => {
      this.dragHandlers.delete(handler);
    };
  }

  public getDragHandlerCount(): number {
    return this.dragHandlers.size;
  }

  public onCompanionCommand(handler: (info: CompanionCommandInfo) => void): () => void {
    this.companionCommandHandlers.add(handler);
    return () => {
      this.companionCommandHandlers.delete(handler);
    };
  }

  public getCompanionCommandHandlerCount(): number {
    return this.companionCommandHandlers.size;
  }

  public onActiveToolUse(handler: (info: ActiveToolUseInfo) => void): () => void {
    this.activeToolHandlers.add(handler);
    return () => {
      this.activeToolHandlers.delete(handler);
    };
  }

  public getActiveToolHandlerCount(): number {
    return this.activeToolHandlers.size;
  }

  public setPointerToolHeld(held: boolean): void {
    this.pointerToolHeld = held;
    if (!held) {
      // Hold duration will also reset on next stepFrame if KeyQ is not held;
      // keeping activeToolHoldSeconds intact when KeyQ is simultaneously held.
    }
  }

  public isPointerToolHeld(): boolean {
    return this.pointerToolHeld;
  }

  public recordCompanionCommand(
    info: CompanionCommandInfo,
    shortcutsEnabled: boolean,
    modalOpen: boolean,
    photoMode = false
  ): boolean {
    if (modalOpen || !shortcutsEnabled || photoMode) {
      return false;
    }

    this.pendingCompanionCommandTriggered = true;
    for (const handler of Array.from(this.companionCommandHandlers)) {
      handler(info);
    }
    return true;
  }

  public recordActiveToolUse(
    info: ActiveToolUseInfo,
    shortcutsEnabled: boolean,
    modalOpen: boolean,
    photoMode = false
  ): boolean {
    if (modalOpen || !shortcutsEnabled || photoMode) {
      return false;
    }

    this.pendingActiveToolTriggered = true;
    for (const handler of Array.from(this.activeToolHandlers)) {
      handler(info);
    }
    return true;
  }

  public recordPointerDrag(
    info: PointerDragInfo,
    shortcutsEnabled: boolean,
    modalOpen: boolean
  ): void {
    if (modalOpen || !shortcutsEnabled) {
      this.pendingDragX = 0;
      this.pendingDragY = 0;
      return;
    }

    this.pendingDragX += info.dx;
    this.pendingDragY += info.dy;

    for (const handler of Array.from(this.dragHandlers)) {
      handler(info);
    }
  }

  public stepFrame(
    dt: number,
    keys: ReadonlySet<string>,
    shortcutsEnabled: boolean,
    modalOpen: boolean,
    photoMode = false
  ): FrameInputSnapshot {
    if (modalOpen) {
      this.resetTransient();
      return {
        isInteractHeld: false,
        interactHoldSeconds: 0,
        pointerDragDelta: [0, 0],
        isActiveToolHeld: false,
        activeToolHoldSeconds: 0,
        activeToolTriggered: false,
        companionCommandTriggered: false
      };
    }

    const safeDt = Math.max(0, dt);

    const isInteractHeld = this.isKeyHeld('KeyE', keys, shortcutsEnabled, false);
    if (isInteractHeld) {
      this.interactHoldSeconds += safeDt;
    } else {
      this.interactHoldSeconds = 0;
    }

    const pointerDragDelta: [number, number] = shortcutsEnabled
      ? [this.pendingDragX, this.pendingDragY]
      : [0, 0];
    this.pendingDragX = 0;
    this.pendingDragY = 0;

    let isActiveToolHeld = false;
    let activeToolTriggered = false;
    let companionCommandTriggered = false;

    if (!shortcutsEnabled || photoMode) {
      this.activeToolHoldSeconds = 0;
      this.pointerToolHeld = false;
      this.pendingActiveToolTriggered = false;
      this.pendingCompanionCommandTriggered = false;
    } else {
      isActiveToolHeld =
        this.isKeyHeld('KeyQ', keys, shortcutsEnabled, false) || this.pointerToolHeld;
      if (isActiveToolHeld) {
        this.activeToolHoldSeconds += safeDt;
      } else {
        this.activeToolHoldSeconds = 0;
      }

      activeToolTriggered = this.pendingActiveToolTriggered;
      companionCommandTriggered = this.pendingCompanionCommandTriggered;
      this.pendingActiveToolTriggered = false;
      this.pendingCompanionCommandTriggered = false;
    }

    return {
      isInteractHeld,
      interactHoldSeconds: this.interactHoldSeconds,
      pointerDragDelta,
      isActiveToolHeld,
      activeToolHoldSeconds: this.activeToolHoldSeconds,
      activeToolTriggered,
      companionCommandTriggered
    };
  }

  public resetInteractHold(): void {
    this.interactHoldSeconds = 0;
  }

  public resetActiveToolHold(): void {
    this.activeToolHoldSeconds = 0;
    this.pointerToolHeld = false;
  }

  public resetHold(): void {
    this.interactHoldSeconds = 0;
    this.activeToolHoldSeconds = 0;
    this.pointerToolHeld = false;
  }

  public resetDragDelta(): void {
    this.pendingDragX = 0;
    this.pendingDragY = 0;
  }

  public resetTransient(): void {
    this.interactHoldSeconds = 0;
    this.activeToolHoldSeconds = 0;
    this.pointerToolHeld = false;
    this.pendingActiveToolTriggered = false;
    this.pendingCompanionCommandTriggered = false;
    this.pendingDragX = 0;
    this.pendingDragY = 0;
  }

  public clearAll(): void {
    this.resetTransient();
    this.dragHandlers.clear();
    this.companionCommandHandlers.clear();
    this.activeToolHandlers.clear();
  }
}
