import * as THREE from 'three';
import { isSingleCharacterShortcutCode } from './controls';
import type { PointerDragInfo } from './types';

export interface FrameInputSnapshot {
  readonly isInteractHeld: boolean;
  readonly interactHoldSeconds: number;
  readonly pointerDragDelta: [number, number];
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
 * Tracks continuous keyboard hold duration, per-frame pointer drag deltas,
 * and pointer drag subscriptions while honoring modal dialog and shortcut guards.
 */
export class ContinuousInputState {
  private interactHoldSeconds = 0;
  private pendingDragX = 0;
  private pendingDragY = 0;
  private readonly dragHandlers = new Set<(info: PointerDragInfo) => void>();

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
    modalOpen: boolean
  ): FrameInputSnapshot {
    if (modalOpen) {
      this.interactHoldSeconds = 0;
      this.pendingDragX = 0;
      this.pendingDragY = 0;
      return {
        isInteractHeld: false,
        interactHoldSeconds: 0,
        pointerDragDelta: [0, 0]
      };
    }

    const isInteractHeld = this.isKeyHeld('KeyE', keys, shortcutsEnabled, false);
    if (isInteractHeld) {
      this.interactHoldSeconds += Math.max(0, dt);
    } else {
      this.interactHoldSeconds = 0;
    }

    const pointerDragDelta: [number, number] = shortcutsEnabled
      ? [this.pendingDragX, this.pendingDragY]
      : [0, 0];
    this.pendingDragX = 0;
    this.pendingDragY = 0;

    return {
      isInteractHeld,
      interactHoldSeconds: this.interactHoldSeconds,
      pointerDragDelta
    };
  }

  public resetHold(): void {
    this.interactHoldSeconds = 0;
  }

  public resetDragDelta(): void {
    this.pendingDragX = 0;
    this.pendingDragY = 0;
  }

  public resetTransient(): void {
    this.interactHoldSeconds = 0;
    this.pendingDragX = 0;
    this.pendingDragY = 0;
  }

  public clearAll(): void {
    this.resetTransient();
    this.dragHandlers.clear();
  }
}
