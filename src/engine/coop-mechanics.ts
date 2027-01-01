import * as THREE from 'three';
import type { CompanionController } from './types';

// ============================================================================
// 1. Occluded Directional Cone Targeting (Chrono-Flashlight & Split-Beam Prism)
// ============================================================================

export interface ConeTargetSpec {
  id: string;
  position: THREE.Vector3;
  /** Bounding radius in meters for forgiving angular & distance inclusion (default 0.75m). */
  radius?: number;
  /** Optional enabled flag (default true). */
  enabled?: boolean;
}

/**
 * Callback returning the distance to the nearest solid occluder along the ray
 * `(origin -> dir)` up to `maxDist`, or `null` if the line of sight is clear.
 */
export type ConeOcclusionChecker = (
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  maxDistance: number,
  targetId: string
) => number | null;

export interface DirectionalConeQuery {
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  /** Half-angle of the cone in radians (e.g. Math.PI / 7 ≈ 25.7°). */
  halfAngleRad: number;
  maxRange: number;
  isOccluded?: ConeOcclusionChecker;
  /** Clearance margin before target center so the target's own front face doesn't self-occlude (default 0.35m). */
  occlusionMarginM?: number;
}

export interface ConeHitDetail {
  id: string;
  distance: number;
  angleRad: number;
  occluded: boolean;
}

export interface ConeEvaluationResult {
  hits: ConeHitDetail[];
  hitIds: Set<string>;
  occludedIds: Set<string>;
}

const _coneDir = new THREE.Vector3();
const _toTarget = new THREE.Vector3();

/**
 * Evaluates which candidate targets fall inside a directional cone and are not
 * blocked by solid occluders between the cone origin and the target.
 */
export function evaluateDirectionalCone(
  query: DirectionalConeQuery,
  targets: readonly ConeTargetSpec[]
): ConeEvaluationResult {
  const hits: ConeHitDetail[] = [];
  const hitIds = new Set<string>();
  const occludedIds = new Set<string>();

  if (query.maxRange <= 0 || query.halfAngleRad <= 0) {
    return { hits, hitIds, occludedIds };
  }

  _coneDir.copy(query.direction);
  if (_coneDir.lengthSq() <= 1e-12) {
    return { hits, hitIds, occludedIds };
  }
  _coneDir.normalize();

  const margin = query.occlusionMarginM ?? 0.35;

  for (const target of targets) {
    if (target.enabled === false) continue;

    _toTarget.subVectors(target.position, query.origin);
    const dist = _toTarget.length();
    const radius = Math.max(0, target.radius ?? 0.75);

    if (dist - radius > query.maxRange) continue;

    let angleRad = 0;
    if (dist > 1e-5) {
      const dirToTarget = _toTarget.clone().multiplyScalar(1 / dist);
      const cosAngle = THREE.MathUtils.clamp(_coneDir.dot(dirToTarget), -1, 1);
      angleRad = Math.acos(cosAngle);
      const angularAllowance = Math.atan2(radius, Math.max(0.25, dist));
      if (angleRad > query.halfAngleRad + angularAllowance) {
        continue;
      }

      if (query.isOccluded) {
        const checkDist = Math.max(0, dist - Math.max(margin, radius * 0.5));
        if (checkDist > 0.05) {
          const hitDist = query.isOccluded(query.origin, dirToTarget, checkDist, target.id);
          if (hitDist !== null && hitDist < checkDist) {
            occludedIds.add(target.id);
            hits.push({ id: target.id, distance: dist, angleRad, occluded: true });
            continue;
          }
        }
      }
    }

    hitIds.add(target.id);
    hits.push({ id: target.id, distance: dist, angleRad, occluded: false });
  }

  hits.sort((a, b) => a.distance - b.distance);
  return { hits, hitIds, occludedIds };
}

/**
 * Evaluates multiple directional cones (e.g., a primary beam plus two prism-split beams)
 * and merges all unoccluded hits into a single result.
 */
export function evaluateMultiCone(
  queries: readonly DirectionalConeQuery[],
  targets: readonly ConeTargetSpec[]
): ConeEvaluationResult {
  const bestHitById = new Map<string, ConeHitDetail>();
  const hitIds = new Set<string>();
  const occludedIds = new Set<string>();

  for (const query of queries) {
    const res = evaluateDirectionalCone(query, targets);
    for (const h of res.hits) {
      if (!h.occluded) {
        hitIds.add(h.id);
        occludedIds.delete(h.id);
        const prev = bestHitById.get(h.id);
        if (!prev || prev.occluded || h.distance < prev.distance) {
          bestHitById.set(h.id, h);
        }
      } else if (!hitIds.has(h.id)) {
        occludedIds.add(h.id);
        if (!bestHitById.has(h.id)) {
          bestHitById.set(h.id, h);
        }
      }
    }
  }

  const hits = Array.from(bestHitById.values()).sort((a, b) => a.distance - b.distance);
  return { hits, hitIds, occludedIds };
}

/**
 * Convenience adapter that builds a `ConeOcclusionChecker` backed by a Three.js
 * raycast function (such as `ctx.raycast`) and a list of solid occluder objects.
 */
export function createMeshOcclusionChecker(
  raycastFn: (
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    targets?: THREE.Object3D | THREE.Object3D[],
    maxDist?: number
  ) => THREE.Intersection[],
  occluders: readonly THREE.Object3D[]
): ConeOcclusionChecker {
  const occluderList = [...occluders];
  return (origin, direction, maxDistance) => {
    if (occluderList.length === 0 || maxDistance <= 0) return null;
    const hits = raycastFn(origin, direction, occluderList, maxDistance);
    for (const hit of hits) {
      if (!hit.object.visible) continue;
      if (hit.distance > 0.05 && hit.distance < maxDistance) {
        return hit.distance;
      }
    }
    return null;
  };
}

// ============================================================================
// 2. Expanding Directional Sonar-Wave Detection (Echo-Resonance)
// ============================================================================

export type PitchBand = 'low' | 'mid' | 'high';

export interface SonarTargetSpec {
  id: string;
  position: THREE.Vector3;
  /** Bounding radius in meters (default 1.0m). */
  radius?: number;
  /** Optional enabled flag (default true). */
  enabled?: boolean;
  /** Optional pitch band required to resonate with this target. If omitted, resonates with any pitch. */
  requiredPitch?: PitchBand;
}

export interface SonarPulseEmitOptions {
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  /** Half-angle of the directional arc in radians (default Math.PI / 3 = 60°, Math.PI for omnidirectional). */
  halfAngleRad?: number;
  /** Expansion speed in meters/second (default 14 m/s). */
  speed?: number;
  /** Maximum travel radius in meters (default 28 m). */
  maxRadius?: number;
  /** Thickness of the active wavefront shell in meters (default 1.6 m). */
  ringThickness?: number;
  /** Pitch tier carried by this sonar pulse (default 'mid'). */
  pitchBand?: PitchBand;
}

export interface SonarPulseState {
  readonly id: number;
  readonly origin: THREE.Vector3;
  readonly direction: THREE.Vector3;
  readonly halfAngleRad: number;
  readonly speed: number;
  readonly maxRadius: number;
  readonly ringThickness: number;
  readonly pitchBand: PitchBand;
  currentRadius: number;
  elapsed: number;
  readonly hitIds: Set<string>;
}

export interface SonarHitEvent {
  pulseId: number;
  targetId: string;
  distance: number;
  pitchBand: PitchBand;
  elapsed: number;
}

/**
 * Manages expanding directional sonar pulses and detects newly swept acoustic
 * targets (bridges, phase stairs, bronze bells, harmonic nodes) once per pulse.
 */
export class SonarWaveEmitter {
  private nextId = 1;
  private pulses: SonarPulseState[] = [];
  private readonly maxActivePulses: number;

  constructor(maxActivePulses = 6) {
    this.maxActivePulses = Math.max(1, maxActivePulses);
  }

  public emit(options: SonarPulseEmitOptions): SonarPulseState {
    const dir = options.direction.clone();
    if (dir.lengthSq() <= 1e-12) {
      dir.set(0, 0, -1);
    } else {
      dir.normalize();
    }

    const pulse: SonarPulseState = {
      id: this.nextId++,
      origin: options.origin.clone(),
      direction: dir,
      halfAngleRad: THREE.MathUtils.clamp(options.halfAngleRad ?? Math.PI / 3, 0.05, Math.PI),
      speed: Math.max(1, options.speed ?? 14),
      maxRadius: Math.max(1, options.maxRadius ?? 28),
      ringThickness: Math.max(0.25, options.ringThickness ?? 1.6),
      pitchBand: options.pitchBand ?? 'mid',
      currentRadius: 0,
      elapsed: 0,
      hitIds: new Set<string>()
    };

    if (this.pulses.length >= this.maxActivePulses) {
      this.pulses.shift();
    }
    this.pulses.push(pulse);
    return pulse;
  }

  public step(dt: number, targets: readonly SonarTargetSpec[]): SonarHitEvent[] {
    const safeDt = Math.max(0, dt);
    const events: SonarHitEvent[] = [];
    const surviving: SonarPulseState[] = [];

    for (const pulse of this.pulses) {
      const prevRadius = pulse.currentRadius;
      pulse.elapsed += safeDt;
      pulse.currentRadius += pulse.speed * safeDt;

      for (const target of targets) {
        if (target.enabled === false) continue;
        if (pulse.hitIds.has(target.id)) continue;
        if (target.requiredPitch && target.requiredPitch !== pulse.pitchBand) continue;

        const dx = target.position.x - pulse.origin.x;
        const dy = target.position.y - pulse.origin.y;
        const dz = target.position.z - pulse.origin.z;
        const dist = Math.hypot(dx, dy, dz);
        const radius = Math.max(0, target.radius ?? 1.0);

        // Swept wavefront check (from previous radius back-edge to new front-edge)
        const innerBound = Math.max(0, prevRadius - pulse.ringThickness - radius);
        const outerBound = pulse.currentRadius + radius;
        if (dist < innerBound || dist > outerBound) continue;

        // Directional arc check (horizontal + gentle vertical tolerance via 3D angle)
        if (pulse.halfAngleRad < Math.PI - 1e-3 && dist > Math.max(0.35, radius)) {
          const invDist = 1 / dist;
          const dot = THREE.MathUtils.clamp(
            dx * invDist * pulse.direction.x +
              dy * invDist * pulse.direction.y +
              dz * invDist * pulse.direction.z,
            -1,
            1
          );
          const angle = Math.acos(dot);
          const angularAllowance = Math.atan2(radius, Math.max(0.5, dist));
          if (angle > pulse.halfAngleRad + angularAllowance) {
            continue;
          }
        }

        pulse.hitIds.add(target.id);
        events.push({
          pulseId: pulse.id,
          targetId: target.id,
          distance: dist,
          pitchBand: pulse.pitchBand,
          elapsed: pulse.elapsed
        });
      }

      if (pulse.currentRadius <= pulse.maxRadius) {
        surviving.push(pulse);
      }
    }

    this.pulses = surviving;
    return events;
  }

  public getActivePulses(): readonly SonarPulseState[] {
    return this.pulses;
  }

  public clear(): void {
    this.pulses = [];
  }
}

// ============================================================================
// 3. Multi-Waypoint Companion Routing & Safe Retreat
// ============================================================================

export interface CompanionWaypoint {
  id?: string;
  position: THREE.Vector3;
  /** Arrival horizontal tolerance in meters (default 0.8m). */
  toleranceM?: number;
  /** Optional speech line spoken when heading toward this waypoint. */
  speech?: string;
  /** Optional callback fired once when the companion reaches this waypoint. */
  onArrive?: () => void;
}

export interface WaypointRouteOptions {
  /** Keep companion in 'hold' state on the final waypoint (default true). */
  holdAtEnd?: boolean;
  /** Callback fired once when the entire waypoint sequence completes. */
  onComplete?: () => void;
}

/**
 * Coordinates multi-waypoint AI companion navigation on top of `CompanionController.commandHold()`,
 * supporting sequential platform relays and immediate zero-frustration safe retreat.
 */
export class CompanionWaypointRouter {
  private readonly companion: CompanionController;
  private waypoints: CompanionWaypoint[] = [];
  private currentIndex = -1;
  private holdAtEnd = true;
  private onComplete?: () => void;
  private active = false;
  private retreating = false;

  constructor(companion: CompanionController) {
    this.companion = companion;
  }

  public setRoute(waypoints: readonly CompanionWaypoint[], options: WaypointRouteOptions = {}): boolean {
    if (waypoints.length === 0) {
      this.cancel();
      return false;
    }

    this.waypoints = waypoints.map((wp) => ({
      ...wp,
      position: wp.position.clone()
    }));
    this.currentIndex = 0;
    this.holdAtEnd = options.holdAtEnd ?? true;
    this.onComplete = options.onComplete;
    this.active = true;
    this.retreating = false;

    this.dispatchWaypoint(this.waypoints[0]);
    return true;
  }

  /**
   * Immediately aborts the active route and guides the companion back to a safe ledge,
   * e.g., when a frozen platform or temporary sonar bridge expires prematurely.
   */
  public retreatTo(safePosition: THREE.Vector3, speechLine?: string, onSafeArrive?: () => void): void {
    this.waypoints = [
      {
        id: 'safe_retreat',
        position: safePosition.clone(),
        toleranceM: 0.9,
        speech: speechLine,
        onArrive: onSafeArrive
      }
    ];
    this.currentIndex = 0;
    this.holdAtEnd = true;
    this.onComplete = undefined;
    this.active = true;
    this.retreating = true;
    this.dispatchWaypoint(this.waypoints[0]);
  }

  public update(): void {
    if (!this.active || this.currentIndex < 0 || this.currentIndex >= this.waypoints.length) {
      return;
    }

    const current = this.waypoints[this.currentIndex];
    const tol = current.toleranceM ?? 0.8;
    const pos = this.companion.root.position;
    const horizDist = Math.hypot(current.position.x - pos.x, current.position.z - pos.z);
    const vertDist = Math.abs(current.position.y - pos.y);
    const reached =
      (this.companion.isAtTarget ? this.companion.isAtTarget(tol) : false) ||
      (horizDist <= tol && vertDist <= 1.5);

    if (!reached) return;

    current.onArrive?.();

    const nextIndex = this.currentIndex + 1;
    if (nextIndex < this.waypoints.length) {
      this.currentIndex = nextIndex;
      this.dispatchWaypoint(this.waypoints[nextIndex]);
      return;
    }

    // Route finished
    const completeCb = this.onComplete;
    this.active = false;
    this.retreating = false;
    this.onComplete = undefined;

    if (!this.holdAtEnd) {
      this.companion.release?.('follow');
    }
    completeCb?.();
  }

  public cancel(): void {
    this.waypoints = [];
    this.currentIndex = -1;
    this.active = false;
    this.retreating = false;
    this.onComplete = undefined;
  }

  public isRouting(): boolean {
    return this.active;
  }

  public isRetreating(): boolean {
    return this.retreating;
  }

  public getCurrentWaypointIndex(): number {
    return this.currentIndex;
  }

  public getActiveRouteLength(): number {
    return this.waypoints.length;
  }

  public getCurrentTarget(): THREE.Vector3 | null {
    if (!this.active || this.currentIndex < 0 || this.currentIndex >= this.waypoints.length) {
      return null;
    }
    return this.waypoints[this.currentIndex].position.clone();
  }

  private dispatchWaypoint(wp: CompanionWaypoint): void {
    if (this.companion.commandHold) {
      this.companion.commandHold(wp.position, wp.speech);
    } else {
      this.companion.setState('hold');
      this.companion.setTarget(wp.position);
      if (wp.speech) this.companion.say(wp.speech);
    }
  }
}
