import * as THREE from 'three';

export type WalkableKind = 'box' | 'ramp' | 'stairs' | 'platform';
export type RampAxis = '+x' | '-x' | '+z' | '-z';

export interface WalkableVolume {
  id: string;
  kind?: WalkableKind;
  /** Bottom-center world position when static (ignored if `object` is provided). */
  center: [number, number, number];
  /** Full bounding dimensions [width, height, depth] in meters. */
  size: [number, number, number];
  /** Y-axis rotation in radians when static (ignored if `object` is provided). */
  rotationY?: number;
  /** Optional dynamic Three.js object whose world transform drives this volume. */
  object?: THREE.Object3D;
  /** Optional local offset from `object` to the volume's bottom-center. */
  localOffset?: [number, number, number];
  /** Direction along which a ramp/stair slopes upward (default '-z'). */
  rampAxis?: RampAxis;
  /** Whether a moving dynamic platform carries actors standing on it (default true). */
  attachable?: boolean;
  enabled?: boolean;
  tag?: string;
}

export interface BlockingVolume {
  id: string;
  /** Bottom-center world position when static. */
  center: [number, number, number];
  /** Full bounding dimensions [width, height, depth] in meters. */
  size: [number, number, number];
  rotationY?: number;
  object?: THREE.Object3D;
  localOffset?: [number, number, number];
  enabled?: boolean;
}

export interface ClimbableVolume {
  id: string;
  /** Bottom-center world position when static. */
  center: [number, number, number];
  /** Full bounding dimensions [width, height, depth] in meters. */
  size: [number, number, number];
  rotationY?: number;
  object?: THREE.Object3D;
  localOffset?: [number, number, number];
  /** Climb speed in m/s (default 3.4). */
  climbSpeed?: number;
  enabled?: boolean;
}

export interface UpdraftVolume {
  id: string;
  /** Bottom-center world position when static. */
  center: [number, number, number];
  /** Full bounding dimensions [width, height, depth] in meters. */
  size: [number, number, number];
  rotationY?: number;
  object?: THREE.Object3D;
  localOffset?: [number, number, number];
  /** Target upward glide velocity in m/s (default 4.8). */
  liftSpeed?: number;
  /** Optional world-space top ceiling for lift; defaults to bottomY + size[1]. */
  maxHeight?: number;
  enabled?: boolean;
}

export interface SupportSample {
  height: number;
  supportId: string | null;
  delta: THREE.Vector3;
  walkable: WalkableVolume | null;
}

export interface BlockerResolution {
  x: number;
  z: number;
  collided: boolean;
  hitIds: string[];
}

export interface UpdraftSample {
  active: boolean;
  liftSpeed: number;
  maxY: number;
  volumeId: string | null;
}

interface ResolvedTransform {
  cx: number;
  cy: number;
  cz: number;
  rotY: number;
}

const _tmpVec = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

function resolveVolumeTransform(vol: {
  center: [number, number, number];
  rotationY?: number;
  object?: THREE.Object3D;
  localOffset?: [number, number, number];
}): ResolvedTransform {
  if (vol.object) {
    vol.object.updateWorldMatrix(true, false);
    if (vol.localOffset) {
      _tmpVec.set(vol.localOffset[0], vol.localOffset[1], vol.localOffset[2]);
      vol.object.localToWorld(_tmpVec);
    } else {
      vol.object.getWorldPosition(_tmpVec);
    }
    vol.object.getWorldQuaternion(_tmpQuat);
    _tmpEuler.setFromQuaternion(_tmpQuat, 'YXZ');
    return {
      cx: _tmpVec.x,
      cy: _tmpVec.y,
      cz: _tmpVec.z,
      rotY: _tmpEuler.y
    };
  }
  return {
    cx: vol.center[0],
    cy: vol.center[1],
    cz: vol.center[2],
    rotY: vol.rotationY ?? 0
  };
}

function worldToLocalXZ(
  wx: number,
  wz: number,
  cx: number,
  cz: number,
  rotY: number
): [number, number] {
  const dx = wx - cx;
  const dz = wz - cz;
  if (Math.abs(rotY) < 1e-6) {
    return [dx, dz];
  }
  const cos = Math.cos(-rotY);
  const sin = Math.sin(-rotY);
  return [dx * cos - dz * sin, dx * sin + dz * cos];
}

function localToWorldXZ(
  lx: number,
  lz: number,
  cx: number,
  cz: number,
  rotY: number
): [number, number] {
  if (Math.abs(rotY) < 1e-6) {
    return [cx + lx, cz + lz];
  }
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  return [cx + lx * cos - lz * sin, cz + lx * sin + lz * cos];
}

/**
 * Modular 3D collision & traversal volume registry supporting stacked walkable decks,
 * ramps/stairs, moving platforms, blocking walls, climbable ladders/ledges, and glide updrafts.
 */
export class CollisionWorld {
  private walkables = new Map<string, WalkableVolume>();
  private blockers = new Map<string, BlockingVolume>();
  private climbables = new Map<string, ClimbableVolume>();
  private updrafts = new Map<string, UpdraftVolume>();

  private prevDynamicPositions = new Map<string, THREE.Vector3>();
  private dynamicDeltas = new Map<string, THREE.Vector3>();

  public addWalkable(vol: WalkableVolume): void {
    const entry: WalkableVolume = {
      ...vol,
      kind: vol.kind ?? 'box',
      rampAxis: vol.rampAxis ?? '-z',
      attachable: vol.attachable ?? true,
      enabled: vol.enabled ?? true
    };
    this.walkables.set(entry.id, entry);
    if (entry.object) {
      const tr = resolveVolumeTransform(entry);
      this.prevDynamicPositions.set(entry.id, new THREE.Vector3(tr.cx, tr.cy, tr.cz));
      this.dynamicDeltas.set(entry.id, new THREE.Vector3());
    }
  }

  public removeWalkable(id: string): void {
    this.walkables.delete(id);
    this.prevDynamicPositions.delete(id);
    this.dynamicDeltas.delete(id);
  }

  public setWalkableEnabled(id: string, enabled: boolean): void {
    const vol = this.walkables.get(id);
    if (vol) vol.enabled = enabled;
  }

  public addBlocker(vol: BlockingVolume): void {
    this.blockers.set(vol.id, { ...vol, enabled: vol.enabled ?? true });
  }

  public removeBlocker(id: string): void {
    this.blockers.delete(id);
  }

  public setBlockerEnabled(id: string, enabled: boolean): void {
    const vol = this.blockers.get(id);
    if (vol) vol.enabled = enabled;
  }

  public addClimbable(vol: ClimbableVolume): void {
    this.climbables.set(vol.id, {
      ...vol,
      climbSpeed: vol.climbSpeed ?? 3.4,
      enabled: vol.enabled ?? true
    });
  }

  public removeClimbable(id: string): void {
    this.climbables.delete(id);
  }

  public setClimbableEnabled(id: string, enabled: boolean): void {
    const vol = this.climbables.get(id);
    if (vol) vol.enabled = enabled;
  }

  public addUpdraft(vol: UpdraftVolume): void {
    this.updrafts.set(vol.id, {
      ...vol,
      liftSpeed: vol.liftSpeed ?? 4.8,
      enabled: vol.enabled ?? true
    });
  }

  public removeUpdraft(id: string): void {
    this.updrafts.delete(id);
  }

  public setUpdraftEnabled(id: string, enabled: boolean): void {
    const vol = this.updrafts.get(id);
    if (vol) vol.enabled = enabled;
  }

  /**
   * Computes per-frame world displacement for dynamic walkable volumes attached to THREE.Object3D.
   */
  public updateMovingPlatforms(): void {
    for (const vol of this.walkables.values()) {
      if (!vol.object) continue;
      const tr = resolveVolumeTransform(vol);
      const prev = this.prevDynamicPositions.get(vol.id);
      let delta = this.dynamicDeltas.get(vol.id);
      if (!delta) {
        delta = new THREE.Vector3();
        this.dynamicDeltas.set(vol.id, delta);
      }
      if (prev) {
        delta.set(tr.cx - prev.x, tr.cy - prev.y, tr.cz - prev.z);
        prev.set(tr.cx, tr.cy, tr.cz);
      } else {
        delta.set(0, 0, 0);
        this.prevDynamicPositions.set(vol.id, new THREE.Vector3(tr.cx, tr.cy, tr.cz));
      }
    }
  }

  /**
   * Samples the highest walkable surface at (x, z) reachable from `feetY` within `maxStepUp`,
   * comparing all enabled walkable volumes against the optional base terrain height sampler.
   */
  public sampleSupportHeight(
    x: number,
    z: number,
    feetY: number,
    maxStepUp = 0.85,
    baseTerrainHeight?: (x: number, z: number) => number,
    actorRadius = 0.22
  ): SupportSample {
    let bestY = baseTerrainHeight ? baseTerrainHeight(x, z) : -Infinity;
    let supportId: string | null = null;
    let bestWalkable: WalkableVolume | null = null;
    const bestDelta = new THREE.Vector3();

    for (const vol of this.walkables.values()) {
      if (vol.enabled === false) continue;
      const tr = resolveVolumeTransform(vol);
      const [w, h, d] = vol.size;
      const halfW = w * 0.5 + actorRadius;
      const halfD = d * 0.5 + actorRadius;

      const [lx, lz] = worldToLocalXZ(x, z, tr.cx, tr.cz, tr.rotY);
      if (Math.abs(lx) > halfW || Math.abs(lz) > halfD) continue;

      let surfaceY = tr.cy + h;
      if (vol.kind === 'ramp' || vol.kind === 'stairs') {
        const axis = vol.rampAxis ?? '-z';
        let t = 0;
        if (axis === '-z') {
          t = d > 1e-4 ? (d * 0.5 - lz) / d : 1;
        } else if (axis === '+z') {
          t = d > 1e-4 ? (lz + d * 0.5) / d : 1;
        } else if (axis === '+x') {
          t = w > 1e-4 ? (lx + w * 0.5) / w : 1;
        } else {
          t = w > 1e-4 ? (w * 0.5 - lx) / w : 1;
        }
        const clampedT = THREE.MathUtils.clamp(t, 0, 1);
        surfaceY = tr.cy + clampedT * h;
      }

      // Only snap to surfaces at or below feetY + maxStepUp so ceilings above the player are ignored.
      // Prefer an explicit WalkableVolume when it matches baseTerrainHeight so supportId & moving deltas apply.
      if (
        surfaceY <= feetY + maxStepUp &&
        (surfaceY > bestY || (supportId === null && surfaceY >= bestY - 1e-4))
      ) {
        bestY = surfaceY;
        supportId = vol.id;
        bestWalkable = vol;
        const delta = vol.attachable !== false ? this.dynamicDeltas.get(vol.id) : undefined;
        if (delta) {
          bestDelta.copy(delta);
        } else {
          bestDelta.set(0, 0, 0);
        }
      }
    }

    if (!Number.isFinite(bestY)) {
      bestY = 0;
    }

    return {
      height: bestY,
      supportId,
      delta: bestDelta,
      walkable: bestWalkable
    };
  }

  /**
   * Resolves horizontal movement against all enabled blocking volumes overlapping the actor's
   * vertical capsule span [feetY + 0.15, feetY + actorHeight], allowing smooth wall sliding.
   */
  public resolveHorizontalBlockers(
    _prevX: number,
    _prevZ: number,
    nextX: number,
    nextZ: number,
    feetY: number,
    actorHeight = 1.62,
    actorRadius = 0.28
  ): BlockerResolution {
    let rx = nextX;
    let rz = nextZ;
    let collided = false;
    const hitIds: string[] = [];

    const actorBottom = feetY + 0.15;
    const actorTop = feetY + actorHeight;

    for (const vol of this.blockers.values()) {
      if (vol.enabled === false) continue;
      const tr = resolveVolumeTransform(vol);
      const [w, h, d] = vol.size;
      if (actorTop <= tr.cy || actorBottom >= tr.cy + h) continue;

      const halfW = w * 0.5;
      const halfD = d * 0.5;
      const [lx, lz] = worldToLocalXZ(rx, rz, tr.cx, tr.cz, tr.rotY);

      const closestX = THREE.MathUtils.clamp(lx, -halfW, halfW);
      const closestZ = THREE.MathUtils.clamp(lz, -halfD, halfD);
      const dx = lx - closestX;
      const dz = lz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < actorRadius * actorRadius) {
        collided = true;
        hitIds.push(vol.id);

        let pushedX = lx;
        let pushedZ = lz;

        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = actorRadius - dist;
          pushedX += (dx / dist) * push;
          pushedZ += (dz / dist) * push;
        } else {
          // Center is inside the box; push out along the shallowest axis
          const penX = halfW - Math.abs(lx);
          const penZ = halfD - Math.abs(lz);
          if (penX < penZ) {
            pushedX = lx >= 0 ? halfW + actorRadius : -halfW - actorRadius;
          } else {
            pushedZ = lz >= 0 ? halfD + actorRadius : -halfD - actorRadius;
          }
        }

        const [wx, wz] = localToWorldXZ(pushedX, pushedZ, tr.cx, tr.cz, tr.rotY);
        rx = wx;
        rz = wz;
      }
    }

    return { x: rx, z: rz, collided, hitIds };
  }

  /**
   * Finds the first enabled climbable volume overlapping the actor's grab envelope.
   */
  public findClimbable(
    x: number,
    feetY: number,
    z: number,
    grabMargin = 0.45
  ): { volume: ClimbableVolume; bottomY: number; topY: number; centerX: number; centerZ: number } | null {
    for (const vol of this.climbables.values()) {
      if (vol.enabled === false) continue;
      const tr = resolveVolumeTransform(vol);
      const [w, h, d] = vol.size;
      const bottomY = tr.cy;
      const topY = tr.cy + h;

      if (feetY > topY + 0.15 || feetY + 1.55 < bottomY) continue;

      const [lx, lz] = worldToLocalXZ(x, z, tr.cx, tr.cz, tr.rotY);
      if (Math.abs(lx) <= w * 0.5 + grabMargin && Math.abs(lz) <= d * 0.5 + grabMargin) {
        return {
          volume: vol,
          bottomY,
          topY,
          centerX: tr.cx,
          centerZ: tr.cz
        };
      }
    }
    return null;
  }

  /**
   * Samples updraft lift at (x, feetY, z).
   */
  public sampleUpdraft(x: number, feetY: number, z: number): UpdraftSample {
    for (const vol of this.updrafts.values()) {
      if (vol.enabled === false) continue;
      const tr = resolveVolumeTransform(vol);
      const [w, h, d] = vol.size;
      const maxY = vol.maxHeight ?? tr.cy + h;
      if (feetY < tr.cy - 0.5 || feetY > maxY) continue;

      const [lx, lz] = worldToLocalXZ(x, z, tr.cx, tr.cz, tr.rotY);
      if (Math.abs(lx) <= w * 0.5 && Math.abs(lz) <= d * 0.5) {
        return {
          active: true,
          liftSpeed: vol.liftSpeed ?? 4.8,
          maxY,
          volumeId: vol.id
        };
      }
    }
    return { active: false, liftSpeed: 0, maxY: 0, volumeId: null };
  }

  public getCounts(): { walkables: number; blockers: number; climbables: number; updrafts: number } {
    return {
      walkables: this.walkables.size,
      blockers: this.blockers.size,
      climbables: this.climbables.size,
      updrafts: this.updrafts.size
    };
  }

  public clear(): void {
    this.walkables.clear();
    this.blockers.clear();
    this.climbables.clear();
    this.updrafts.clear();
    this.prevDynamicPositions.clear();
    this.dynamicDeltas.clear();
  }
}
