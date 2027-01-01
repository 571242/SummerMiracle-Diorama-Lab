import * as THREE from 'three';
import type { CollisionWorld } from './collision';
import type { ConeOcclusionChecker } from './coop-mechanics';

// ============================================================================
// Tether Grapple & Updraft Glide Co-op Primitives (D23+)
// ============================================================================

export type TetherAnchorKind = 'kite_reel' | 'counterweight' | 'wind_deflector';

export interface TetherAnchorSpec {
  id: string;
  kind: TetherAnchorKind;
  /** World-space anchor point where the tether hook attaches. */
  position: THREE.Vector3;
  /** Forgiving angular/distance selection radius in meters (default 1.5m). */
  radius?: number;
  /** Optional enabled flag (default true). */
  enabled?: boolean;
  /** Tension threshold [0..1] required for this anchor to count as active/latched (default 0.75). */
  latchThreshold?: number;
  /**
   * Optional latch hold duration in seconds once tension reaches `latchThreshold`.
   * - `0` (default for counterweight): stays active only while tethered and above threshold.
   * - `> 0`: stays latched for N seconds after release.
   * - `Infinity`: latches permanently once pulled to threshold (useful for kite-reel ratchet).
   */
  latchDurationSec?: number;
  /** Rate at which tension increases per second while pulled (default 1.6/s). */
  tensionRate?: number;
  /** Rate at which tension decays per second after release (default 1.4/s). */
  decayRate?: number;
  /** Discrete yaw angles in degrees for `wind_deflector` anchors (default [0, 45, 90, -45]). */
  deflectorAnglesDeg?: number[];
  /** Initial angle index for `wind_deflector` anchors (default 0). */
  initialAngleIndex?: number;
}

export interface TetherQueryOptions {
  /** Maximum tether targeting range in meters (default 28m). */
  maxRange?: number;
  /** Cone half-angle in radians for anchor selection (default 22 deg). */
  halfAngleRad?: number;
  /** Optional line-of-sight occlusion checker (compatible with `createMeshOcclusionChecker`). */
  isOccluded?: ConeOcclusionChecker;
  /** Clearance margin before anchor center so anchor geometry does not self-occlude (default 0.45m). */
  occlusionMarginM?: number;
}

export interface TetherTargetMatch {
  anchorId: string | null;
  distanceM: number;
  angleRad: number;
  occludedIds: string[];
}

export interface TetherAnchorState {
  id: string;
  kind: TetherAnchorKind;
  position: THREE.Vector3;
  enabled: boolean;
  tension: number;
  latched: boolean;
  latchRemainingSec: number;
  active: boolean;
  deflectorAngleDeg: number;
  deflectorAngleIndex: number;
}

export interface TetherSolverSnapshot {
  attachedAnchorId: string | null;
  lineOfSightBroken: boolean;
  anchors: Record<string, TetherAnchorState>;
}

interface InternalAnchor {
  id: string;
  kind: TetherAnchorKind;
  position: THREE.Vector3;
  radius: number;
  enabled: boolean;
  latchThreshold: number;
  latchDurationSec: number;
  tensionRate: number;
  decayRate: number;
  deflectorAnglesDeg: number[];
  deflectorAngleIndex: number;
  tension: number;
  latched: boolean;
  latchRemainingSec: number;
}

const _tetherDir = new THREE.Vector3();
const _tetherToAnchor = new THREE.Vector3();

/**
 * Shared solver for Tether & Gust co-op mechanics:
 * - Evaluates forgiving cone targeting with line-of-sight occlusion checks.
 * - Drives pulley tension, counterweight latching, and discrete wind-deflector yaw angles.
 * - Auto-releases when line of sight is broken during a pull.
 */
export class TetherGrappleSolver {
  private readonly anchors = new Map<string, InternalAnchor>();
  private attachedAnchorId: string | null = null;
  private lastLineOfSightBroken = false;

  public addAnchor(spec: TetherAnchorSpec): void {
    const angles =
      spec.deflectorAnglesDeg && spec.deflectorAnglesDeg.length > 0
        ? [...spec.deflectorAnglesDeg]
        : [0, 45, 90, -45];
    const initialIdx = THREE.MathUtils.clamp(spec.initialAngleIndex ?? 0, 0, angles.length - 1);
    const defaultLatchDuration = spec.kind === 'kite_reel' ? Infinity : 0;

    this.anchors.set(spec.id, {
      id: spec.id,
      kind: spec.kind,
      position: spec.position.clone(),
      radius: Math.max(0.25, spec.radius ?? 1.5),
      enabled: spec.enabled ?? true,
      latchThreshold: THREE.MathUtils.clamp(spec.latchThreshold ?? 0.75, 0.05, 1.0),
      latchDurationSec: spec.latchDurationSec ?? defaultLatchDuration,
      tensionRate: Math.max(0.1, spec.tensionRate ?? 1.6),
      decayRate: Math.max(0.1, spec.decayRate ?? 1.4),
      deflectorAnglesDeg: angles,
      deflectorAngleIndex: initialIdx,
      tension: 0,
      latched: false,
      latchRemainingSec: 0
    });
  }

  public setAnchorEnabled(id: string, enabled: boolean): void {
    const a = this.anchors.get(id);
    if (!a) return;
    a.enabled = enabled;
    if (!enabled && this.attachedAnchorId === id) {
      this.attachedAnchorId = null;
    }
  }

  public setAnchorPosition(id: string, position: THREE.Vector3): void {
    const a = this.anchors.get(id);
    if (a) a.position.copy(position);
  }

  public findBestAnchor(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    options: TetherQueryOptions = {}
  ): TetherTargetMatch {
    const maxRange = Math.max(0.5, options.maxRange ?? 28);
    const halfAngleRad = THREE.MathUtils.clamp(
      options.halfAngleRad ?? THREE.MathUtils.degToRad(22),
      0.04,
      Math.PI / 2
    );
    const occlusionMarginM = Math.max(0, options.occlusionMarginM ?? 0.45);
    const occludedIds: string[] = [];

    _tetherDir.copy(direction);
    if (_tetherDir.lengthSq() <= 1e-12) {
      return { anchorId: null, distanceM: Infinity, angleRad: Math.PI, occludedIds };
    }
    _tetherDir.normalize();

    let bestId: string | null = null;
    let bestScore = Infinity;
    let bestDist = Infinity;
    let bestAngle = Math.PI;

    for (const anchor of this.anchors.values()) {
      if (!anchor.enabled) continue;
      _tetherToAnchor.subVectors(anchor.position, origin);
      const dist = _tetherToAnchor.length();
      if (dist - anchor.radius > maxRange) continue;

      let angleRad = 0;
      if (dist > 1e-5) {
        const invDist = 1 / dist;
        const rayDirX = _tetherToAnchor.x * invDist;
        const rayDirY = _tetherToAnchor.y * invDist;
        const rayDirZ = _tetherToAnchor.z * invDist;
        const dot = THREE.MathUtils.clamp(
          rayDirX * _tetherDir.x + rayDirY * _tetherDir.y + rayDirZ * _tetherDir.z,
          -1,
          1
        );
        angleRad = Math.acos(dot);
        const angularAllowance = Math.atan2(anchor.radius, Math.max(0.5, dist));
        if (angleRad > halfAngleRad + angularAllowance) continue;

        if (options.isOccluded) {
          const checkDist = Math.max(0, dist - occlusionMarginM);
          if (checkDist > 0.05) {
            const rayDir = new THREE.Vector3(rayDirX, rayDirY, rayDirZ);
            const hitDist = options.isOccluded(origin, rayDir, checkDist, anchor.id);
            if (hitDist !== null && hitDist < checkDist) {
              occludedIds.push(anchor.id);
              continue;
            }
          }
        }
      }

      const score = angleRad + dist * 0.008;
      if (score < bestScore) {
        bestScore = score;
        bestId = anchor.id;
        bestDist = dist;
        bestAngle = angleRad;
      }
    }

    return {
      anchorId: bestId,
      distanceM: bestDist,
      angleRad: bestAngle,
      occludedIds
    };
  }

  public attach(anchorId: string): boolean {
    const anchor = this.anchors.get(anchorId);
    if (!anchor || !anchor.enabled) return false;
    this.attachedAnchorId = anchorId;
    this.lastLineOfSightBroken = false;
    if (anchor.kind === 'wind_deflector') {
      anchor.deflectorAngleIndex = (anchor.deflectorAngleIndex + 1) % anchor.deflectorAnglesDeg.length;
      anchor.tension = 1.0;
    }
    return true;
  }

  public attachBest(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    options: TetherQueryOptions = {}
  ): TetherTargetMatch {
    const match = this.findBestAnchor(origin, direction, options);
    if (match.anchorId) {
      this.attach(match.anchorId);
    }
    return match;
  }

  public release(): void {
    this.attachedAnchorId = null;
  }

  public stepDeflector(anchorId: string): number | null {
    const anchor = this.anchors.get(anchorId);
    if (!anchor || anchor.kind !== 'wind_deflector') return null;
    anchor.deflectorAngleIndex = (anchor.deflectorAngleIndex + 1) % anchor.deflectorAnglesDeg.length;
    return anchor.deflectorAnglesDeg[anchor.deflectorAngleIndex];
  }

  public setDeflectorAngleIndex(anchorId: string, index: number): boolean {
    const anchor = this.anchors.get(anchorId);
    if (!anchor || anchor.kind !== 'wind_deflector') return false;
    anchor.deflectorAngleIndex =
      ((index % anchor.deflectorAnglesDeg.length) + anchor.deflectorAnglesDeg.length) %
      anchor.deflectorAnglesDeg.length;
    return true;
  }

  public getDeflectorAngleDeg(anchorId: string): number {
    const anchor = this.anchors.get(anchorId);
    if (!anchor) return 0;
    return anchor.deflectorAnglesDeg[anchor.deflectorAngleIndex] ?? 0;
  }

  public getAttachedAnchorId(): string | null {
    return this.attachedAnchorId;
  }

  public isAnchorActive(anchorId: string, minTension?: number): boolean {
    const anchor = this.anchors.get(anchorId);
    if (!anchor || !anchor.enabled) return false;
    const threshold = minTension ?? anchor.latchThreshold;
    return anchor.latched || anchor.tension >= threshold;
  }

  public getAnchorState(anchorId: string): TetherAnchorState | null {
    const a = this.anchors.get(anchorId);
    if (!a) return null;
    return {
      id: a.id,
      kind: a.kind,
      position: a.position.clone(),
      enabled: a.enabled,
      tension: a.tension,
      latched: a.latched,
      latchRemainingSec: a.latchRemainingSec,
      active: a.enabled && (a.latched || a.tension >= a.latchThreshold),
      deflectorAngleDeg: a.deflectorAnglesDeg[a.deflectorAngleIndex] ?? 0,
      deflectorAngleIndex: a.deflectorAngleIndex
    };
  }

  public step(
    dt: number,
    rayOrigin?: THREE.Vector3,
    isOccluded?: ConeOcclusionChecker,
    occlusionMarginM = 0.45
  ): TetherSolverSnapshot {
    const safeDt = Math.max(0, dt);
    this.lastLineOfSightBroken = false;

    // Auto-release if line of sight to the currently attached anchor is broken
    if (this.attachedAnchorId && rayOrigin && isOccluded) {
      const attached = this.anchors.get(this.attachedAnchorId);
      if (attached) {
        _tetherToAnchor.subVectors(attached.position, rayOrigin);
        const dist = _tetherToAnchor.length();
        const checkDist = Math.max(0, dist - occlusionMarginM);
        if (checkDist > 0.05) {
          const dir = _tetherToAnchor.clone().multiplyScalar(1 / dist);
          const hitDist = isOccluded(rayOrigin, dir, checkDist, attached.id);
          if (hitDist !== null && hitDist < checkDist) {
            this.attachedAnchorId = null;
            this.lastLineOfSightBroken = true;
          }
        }
      }
    }

    for (const anchor of this.anchors.values()) {
      const isAttached = this.attachedAnchorId === anchor.id && anchor.enabled;
      if (isAttached) {
        anchor.tension = Math.min(1, anchor.tension + anchor.tensionRate * safeDt);
        if (anchor.tension >= anchor.latchThreshold && anchor.latchDurationSec > 0) {
          anchor.latched = true;
          anchor.latchRemainingSec = anchor.latchDurationSec;
        }
      } else {
        if (anchor.latched) {
          if (Number.isFinite(anchor.latchRemainingSec)) {
            anchor.latchRemainingSec = Math.max(0, anchor.latchRemainingSec - safeDt);
            if (anchor.latchRemainingSec <= 0) {
              anchor.latched = false;
            }
          }
          anchor.tension = anchor.latched
            ? Math.max(anchor.tension, anchor.latchThreshold)
            : Math.max(0, anchor.tension - anchor.decayRate * safeDt);
        } else {
          anchor.tension = Math.max(0, anchor.tension - anchor.decayRate * safeDt);
        }
      }
    }

    return this.getSnapshot();
  }

  public getSnapshot(): TetherSolverSnapshot {
    const anchors: Record<string, TetherAnchorState> = {};
    for (const a of this.anchors.values()) {
      anchors[a.id] = {
        id: a.id,
        kind: a.kind,
        position: a.position.clone(),
        enabled: a.enabled,
        tension: a.tension,
        latched: a.latched,
        latchRemainingSec: a.latchRemainingSec,
        active: a.enabled && (a.latched || a.tension >= a.latchThreshold),
        deflectorAngleDeg: a.deflectorAnglesDeg[a.deflectorAngleIndex] ?? 0,
        deflectorAngleIndex: a.deflectorAngleIndex
      };
    }
    return {
      attachedAnchorId: this.attachedAnchorId,
      lineOfSightBroken: this.lastLineOfSightBroken,
      anchors
    };
  }
}

// ============================================================================
// Updraft Glide Controller (Linked Wind Deflectors + Companion Parasol Glide)
// ============================================================================

export interface DeflectorAngleRequirement {
  anchorId: string;
  targetAngleDeg: number;
  /** Angular tolerance in degrees (default 5 deg). */
  toleranceDeg?: number;
}

export interface UpdraftColumnSpec {
  id: string;
  /** Bottom-center world position of the updraft column. */
  position: THREE.Vector3;
  /** Full bounding dimensions [width, height, depth] in meters. */
  size: [number, number, number];
  /** Target upward lift speed in m/s (default 5.2). */
  liftSpeed?: number;
  /** Optional world-space top ceiling; defaults to position.y + size[1]. */
  maxHeight?: number;
  /** Anchor IDs that must be active (latched or tension >= minTension). */
  requiredAnchorIds?: string[];
  /** Wind deflector angle requirements that must all be satisfied. */
  requiredDeflectorAngles?: DeflectorAngleRequirement[];
  /** Minimum anchor tension threshold when checking `requiredAnchorIds` (default 0.65). */
  minTension?: number;
}

export type CompanionGlideState = 'idle' | 'gliding' | 'retreating' | 'landed';

export interface CompanionGlideRoute {
  id: string;
  /** Updraft column IDs that must remain active until the companion lands. */
  requiredColumnIds: string[];
  /** 3D flight waypoints from takeoff to destination ledge. */
  waypoints: THREE.Vector3[];
  /** Safe ledge position where companion returns if an updraft stops early. */
  safeLedgePosition: THREE.Vector3;
  /** Flight speed in m/s (default 5.2). */
  speedMps?: number;
  /** Retreat glide speed in m/s (default 5.8). */
  retreatSpeedMps?: number;
  /** Called once when companion reaches the final destination waypoint. */
  onComplete?: () => void;
  /** Called once when an updraft drops early and retreat begins. */
  onRetreat?: () => void;
  /** Called once when retreat safely lands on `safeLedgePosition`. */
  onRetreatLanded?: () => void;
}

interface InternalColumn {
  spec: UpdraftColumnSpec;
  active: boolean;
}

function normalizeAngleDeltaDeg(a: number, b: number): number {
  let diff = ((a - b + 180) % 360 + 360) % 360 - 180;
  if (diff < -180) diff += 360;
  return Math.abs(diff);
}

/**
 * Shared controller linking `TetherGrappleSolver` anchors and wind deflectors to
 * `CollisionWorld` `UpdraftVolume`s and companion parasol glide trajectories with
 * automatic safe-ledge retreat when an updraft stops mid-flight.
 */
export class UpdraftGlideController {
  private readonly collision?: CollisionWorld;
  private readonly columns = new Map<string, InternalColumn>();
  private state: CompanionGlideState = 'idle';
  private activeRoute: CompanionGlideRoute | null = null;
  private waypointIndex = 0;
  private companionPos = new THREE.Vector3();
  private retreatTriggeredCount = 0;

  constructor(options: { collision?: CollisionWorld } = {}) {
    this.collision = options.collision;
  }

  public addColumn(spec: UpdraftColumnSpec): void {
    const normalized: UpdraftColumnSpec = {
      ...spec,
      position: spec.position.clone(),
      size: [...spec.size] as [number, number, number],
      liftSpeed: spec.liftSpeed ?? 5.2,
      maxHeight: spec.maxHeight ?? spec.position.y + spec.size[1],
      minTension: spec.minTension ?? 0.65
    };
    this.columns.set(spec.id, { spec: normalized, active: false });

    this.collision?.addUpdraft({
      id: normalized.id,
      center: [normalized.position.x, normalized.position.y, normalized.position.z],
      size: normalized.size,
      liftSpeed: normalized.liftSpeed,
      maxHeight: normalized.maxHeight,
      enabled: false
    });
  }

  public isColumnActive(columnId: string): boolean {
    return this.columns.get(columnId)?.active ?? false;
  }

  public getActiveColumnIds(): string[] {
    const ids: string[] = [];
    for (const [id, col] of this.columns.entries()) {
      if (col.active) ids.push(id);
    }
    return ids;
  }

  public getGlideState(): CompanionGlideState {
    return this.state;
  }

  public getActiveRouteId(): string | null {
    return this.activeRoute?.id ?? null;
  }

  public getCompanionPosition(): THREE.Vector3 {
    return this.companionPos.clone();
  }

  public getRetreatCount(): number {
    return this.retreatTriggeredCount;
  }

  /**
   * Starts a companion parasol glide if all `requiredColumnIds` are currently active.
   */
  public startGlide(route: CompanionGlideRoute, startPosition?: THREE.Vector3): boolean {
    if (route.waypoints.length === 0) return false;
    for (const colId of route.requiredColumnIds) {
      if (!this.isColumnActive(colId)) {
        return false;
      }
    }
    this.activeRoute = {
      ...route,
      waypoints: route.waypoints.map((w) => w.clone()),
      safeLedgePosition: route.safeLedgePosition.clone()
    };
    this.companionPos.copy(startPosition ?? route.waypoints[0]);
    this.waypointIndex = startPosition ? 0 : Math.min(1, route.waypoints.length - 1);
    this.state = 'gliding';
    return true;
  }

  public cancelGlide(): void {
    this.activeRoute = null;
    this.waypointIndex = 0;
    this.state = 'idle';
  }

  public evaluateColumns(solver: TetherGrappleSolver): string[] {
    const activeIds: string[] = [];
    for (const [id, col] of this.columns.entries()) {
      const { requiredAnchorIds, requiredDeflectorAngles, minTension } = col.spec;
      let ok = true;

      if (requiredAnchorIds && requiredAnchorIds.length > 0) {
        for (const anchorId of requiredAnchorIds) {
          if (!solver.isAnchorActive(anchorId, minTension)) {
            ok = false;
            break;
          }
        }
      }

      if (ok && requiredDeflectorAngles && requiredDeflectorAngles.length > 0) {
        for (const req of requiredDeflectorAngles) {
          const currentDeg = solver.getDeflectorAngleDeg(req.anchorId);
          const tol = req.toleranceDeg ?? 5;
          if (normalizeAngleDeltaDeg(currentDeg, req.targetAngleDeg) > tol) {
            ok = false;
            break;
          }
        }
      }

      col.active = ok;
      this.collision?.setUpdraftEnabled(id, ok);
      if (ok) activeIds.push(id);
    }
    return activeIds;
  }

  public step(dt: number, solver: TetherGrappleSolver): {
    activeColumnIds: string[];
    glideState: CompanionGlideState;
    companionPosition: THREE.Vector3;
  } {
    const safeDt = Math.max(0, dt);
    const activeColumnIds = this.evaluateColumns(solver);

    if (this.state === 'gliding' && this.activeRoute) {
      // Check if any required updraft stopped while mid-flight
      const stillSupported = this.activeRoute.requiredColumnIds.every((id) => this.isColumnActive(id));
      if (!stillSupported) {
        this.state = 'retreating';
        this.retreatTriggeredCount++;
        this.activeRoute.onRetreat?.();
      } else {
        const speed = Math.max(0.5, this.activeRoute.speedMps ?? 5.2);
        let remaining = speed * safeDt;
        while (remaining > 0 && this.waypointIndex < this.activeRoute.waypoints.length) {
          const target = this.activeRoute.waypoints[this.waypointIndex];
          const dist = this.companionPos.distanceTo(target);
          if (dist <= remaining || dist <= 0.05) {
            this.companionPos.copy(target);
            remaining -= dist;
            this.waypointIndex++;
          } else {
            this.companionPos.lerp(target, remaining / dist);
            remaining = 0;
          }
        }

        if (this.waypointIndex >= this.activeRoute.waypoints.length) {
          const completedRoute = this.activeRoute;
          this.state = 'landed';
          this.activeRoute = null;
          completedRoute.onComplete?.();
        }
      }
    }

    if (this.state === 'retreating' && this.activeRoute) {
      const retreatSpeed = Math.max(0.5, this.activeRoute.retreatSpeedMps ?? 5.8);
      const safeLedge = this.activeRoute.safeLedgePosition;
      const dist = this.companionPos.distanceTo(safeLedge);
      const stepDist = retreatSpeed * safeDt;
      if (dist <= stepDist || dist <= 0.05) {
        this.companionPos.copy(safeLedge);
        const retreatedRoute = this.activeRoute;
        this.activeRoute = null;
        this.state = 'idle';
        retreatedRoute.onRetreatLanded?.();
      } else {
        this.companionPos.lerp(safeLedge, stepDist / dist);
      }
    }

    return {
      activeColumnIds,
      glideState: this.state,
      companionPosition: this.companionPos.clone()
    };
  }

  public dispose(): void {
    for (const id of this.columns.keys()) {
      this.collision?.removeUpdraft(id);
    }
    this.columns.clear();
    this.cancelGlide();
  }
}
