import * as THREE from 'three';
import type { CollisionWorld } from './collision';
import { LOFI_SUMMER_PALETTE, disposeObjectTree } from './palette';
import type { CompanionController, CompanionState, DioramaHudBridge, MaterialToolkit } from './types';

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
  /** Optional companion movement state for this waypoint (defaults to 'hold'). */
  companionState?: CompanionState;
  /** Optional callback fired once when the companion reaches this waypoint. */
  onArrive?: () => void;
  /** Optional parent frame to attach the companion to before navigating to this waypoint. */
  frame?: THREE.Object3D;
  /** Interpret `position` in the active/target parent frame's local space (default false = world space). */
  localSpace?: boolean;
  /** Optional frame-local floor Y height when attaching to `frame`. */
  localFloorY?: number;
}

export interface WaypointRouteOptions {
  /** Keep companion in 'hold' state on the final waypoint (default true). */
  holdAtEnd?: boolean;
  /** Callback fired once when the entire waypoint sequence completes. */
  onComplete?: () => void;
}

/**
 * Coordinates multi-waypoint AI companion navigation on top of `CompanionController.commandHold()`,
 * supporting sequential platform relays, moving parent frames, and immediate zero-frustration safe retreat.
 */
export class CompanionWaypointRouter {
  private readonly companion: CompanionController;
  private waypoints: CompanionWaypoint[] = [];
  private currentIndex = -1;
  private holdAtEnd = true;
  private onComplete?: () => void;
  private active = false;
  private retreating = false;
  private readonly _worldPos = new THREE.Vector3();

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
        companionState: 'retreat',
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
    const pos =
      current.localSpace || !this.companion.getWorldPosition
        ? this.companion.root.position
        : this.companion.getWorldPosition(this._worldPos);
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
    if (wp.frame && this.companion.attachToFrame) {
      if (this.companion.getAttachedFrame?.() !== wp.frame) {
        this.companion.attachToFrame(wp.frame, {
          preserveWorldPose: true,
          localFloorY: wp.localFloorY,
          ignoreWorldObstacles: true
        });
      }
    }
    const space = wp.localSpace ? 'local' : 'world';
    if (wp.companionState && this.companion.commandState) {
      this.companion.commandState(wp.companionState, wp.position, wp.speech, space);
    } else if (this.companion.commandHold) {
      this.companion.commandHold(wp.position, wp.speech, space);
    } else {
      this.companion.setState(wp.companionState ?? 'hold');
      this.companion.setTarget(wp.position, space);
      if (wp.speech) this.companion.say(wp.speech);
    }
  }
}

// ============================================================================
// 4. Shared Crosshair Point-and-Command Controller ([F] Target Ring & Prompt)
// ============================================================================

export interface CrosshairCommandTarget {
  id: string;
  /** World-space position of the commandable target. */
  position: THREE.Vector3;
  /** Optional explicit ground ring position (defaults to `position`). */
  ringPosition?: THREE.Vector3;
  /** Semantic action verb shown in the `[F]` prompt (e.g., "hold switch", "lock bridge"). */
  actionVerb: string;
  /** Optional target display label paired with the verb when not already included. */
  label?: string;
  /** Optional Three.js object used for direct camera raycast matching before cone fallback. */
  object?: THREE.Object3D;
  /** Forgiving angular selection radius in meters (default 1.4m). */
  radius?: number;
  /** Optional ground ring scale radius in meters (default 0.68m). */
  ringRadius?: number;
  /** Optional enabled flag (default true). */
  enabled?: boolean;
  /** Optional companion speech line when dispatched via router/companion. */
  speech?: string;
  /** Optional waypoint sequence dispatched when using CompanionWaypointRouter. */
  waypoints?: readonly CompanionWaypoint[];
  /** Optional waypoint routing options. */
  routeOptions?: WaypointRouteOptions;
  /** Optional custom dispatch handler (overrides default router/companion dispatch). */
  onDispatch?: () => void;
}

export interface CrosshairCommandControllerOptions {
  /** Parent scene or group where the 3D aim-time ground target ring is mounted. */
  parent: THREE.Object3D;
  /** Material toolkit for lightweight shared toon/glow ring materials. */
  materials: MaterialToolkit;
  /** Optional HUD bridge for automatic semantic `[F]` hint updates. */
  hud?: DioramaHudBridge;
  /** Base HUD hint restored when no target is aimed (defaults to empty string). */
  defaultHint?: string;
  /** Custom semantic `[F]` prompt formatter. Defaults to `formatCrosshairCommandPrompt`. */
  formatPrompt?: (target: CrosshairCommandTarget) => string;
  /** Maximum targeting range in meters (default 28m). */
  maxRange?: number;
  /** Half-angle of angular cone fallback in radians (default 16°). */
  coneHalfAngleRad?: number;
  /** Optional raycast function (e.g. `ctx.raycast`) for direct camera raycast selection. */
  raycast?: (
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    targets?: THREE.Object3D | THREE.Object3D[],
    maxDist?: number
  ) => THREE.Intersection[];
  /** Ring accent color (default 0x7ef2c8 mint-cyan, distinct from companion holdRing). */
  ringColor?: number;
  /** Optional CompanionWaypointRouter used for default dispatch. */
  router?: CompanionWaypointRouter;
  /** Optional CompanionController used for default dispatch when no router is supplied. */
  companion?: CompanionController;
}

/**
 * Formats a concise semantic `[F]` action prompt for the currently aimed commandable target.
 */
export function formatCrosshairCommandPrompt(
  target: Pick<CrosshairCommandTarget, 'actionVerb' | 'label'>
): string {
  const verb = target.actionVerb.trim();
  const label = target.label?.trim();
  if (label && !verb.includes(label)) {
    return `[F] ${verb} · ${label}`;
  }
  return `[F] ${verb}`;
}

function isObjectDescendantOf(obj: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  let curr: THREE.Object3D | null = obj;
  while (curr) {
    if (curr === ancestor) return true;
    curr = curr.parent;
  }
  return false;
}

const _crosshairDir = new THREE.Vector3();
const _crosshairToTarget = new THREE.Vector3();

/**
 * Reusable aim-time `[F]` crosshair command controller:
 * - Selects the best commandable target via camera raycast with angular-cone fallback.
 * - Positions and animates a dedicated 3D ground target ring separate from `companion.ts`'s `holdRing`.
 * - Updates `DioramaHudBridge.setHint` with semantic `[F]` prompts and restores `defaultHint` cleanly.
 * - Dispatches cleanly to `target.onDispatch`, `CompanionWaypointRouter`, or `CompanionController.commandHold`.
 */
export class CrosshairCommandController {
  private readonly parent: THREE.Object3D;
  private readonly hud?: DioramaHudBridge;
  private defaultHint: string;
  private readonly formatPrompt: (target: CrosshairCommandTarget) => string;
  private readonly maxRange: number;
  private readonly coneHalfAngleRad: number;
  private readonly raycastFn?: CrosshairCommandControllerOptions['raycast'];
  private readonly router?: CompanionWaypointRouter;
  private readonly companion?: CompanionController;

  private readonly ringGroup: THREE.Group;
  private readonly outerRing: THREE.Mesh;
  private readonly innerRing: THREE.Mesh;

  private hoveredTarget: CrosshairCommandTarget | null = null;
  private activeHintText: string | null = null;
  private animTime = 0;
  private dispatchPulseTimer = 0;
  private disposed = false;

  constructor(options: CrosshairCommandControllerOptions) {
    this.parent = options.parent;
    this.hud = options.hud;
    this.defaultHint = options.defaultHint ?? '';
    this.formatPrompt = options.formatPrompt ?? formatCrosshairCommandPrompt;
    this.maxRange = Math.max(1, options.maxRange ?? 28);
    this.coneHalfAngleRad = THREE.MathUtils.clamp(
      options.coneHalfAngleRad ?? THREE.MathUtils.degToRad(16),
      0.03,
      Math.PI / 2
    );
    this.raycastFn = options.raycast;
    this.router = options.router;
    this.companion = options.companion;

    const ringColor = options.ringColor ?? 0x7ef2c8;
    const outerMat = options.materials.glow(ringColor, 1.25);
    outerMat.side = THREE.DoubleSide;
    const innerMat = options.materials.toon(LOFI_SUMMER_PALETTE.sunGold, {
      transparent: true,
      opacity: 0.72
    });
    innerMat.side = THREE.DoubleSide;

    this.ringGroup = new THREE.Group();
    this.ringGroup.name = 'coop_crosshair_target_ring';
    this.ringGroup.visible = false;

    this.outerRing = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.68, 24), outerMat);
    this.outerRing.rotation.x = -Math.PI / 2;
    this.outerRing.name = 'coop_crosshair_target_ring_outer';
    this.ringGroup.add(this.outerRing);

    this.innerRing = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.34, 20), innerMat);
    this.innerRing.rotation.x = -Math.PI / 2;
    this.innerRing.position.y = 0.01;
    this.innerRing.name = 'coop_crosshair_target_ring_inner';
    this.ringGroup.add(this.innerRing);

    this.parent.add(this.ringGroup);
  }

  public setDefaultHint(hint: string): void {
    this.defaultHint = hint;
    if (!this.hoveredTarget && this.hud && this.activeHintText !== null && this.activeHintText !== hint) {
      this.activeHintText = hint;
      this.hud.setHint(hint);
    }
  }

  public selectTarget(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    targets: readonly CrosshairCommandTarget[]
  ): CrosshairCommandTarget | null {
    const enabledTargets = targets.filter((t) => t.enabled !== false);
    if (enabledTargets.length === 0) return null;

    _crosshairDir.copy(direction);
    if (_crosshairDir.lengthSq() <= 1e-12) return null;
    _crosshairDir.normalize();

    // 1. Direct camera raycast matching against target objects
    if (this.raycastFn) {
      const rayTargets = enabledTargets.filter((t) => t.object !== undefined);
      if (rayTargets.length > 0) {
        const objects = rayTargets.map((t) => t.object!);
        const hits = this.raycastFn(origin, _crosshairDir, objects, this.maxRange);
        for (const hit of hits) {
          if (!hit.object.visible) continue;
          const matched = rayTargets.find((t) => t.object && isObjectDescendantOf(hit.object, t.object));
          if (matched) {
            return matched;
          }
        }
      }
    }

    // 2. Angular cone fallback scored by crosshair alignment with distance tie-breaker
    let bestTarget: CrosshairCommandTarget | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (const target of enabledTargets) {
      _crosshairToTarget.subVectors(target.position, origin);
      const dist = _crosshairToTarget.length();
      const radius = Math.max(0.2, target.radius ?? 1.4);
      if (dist - radius > this.maxRange) continue;

      let angleRad = 0;
      if (dist > 1e-5) {
        const invDist = 1 / dist;
        const dot = THREE.MathUtils.clamp(
          (_crosshairToTarget.x * _crosshairDir.x +
            _crosshairToTarget.y * _crosshairDir.y +
            _crosshairToTarget.z * _crosshairDir.z) *
            invDist,
          -1,
          1
        );
        angleRad = Math.acos(dot);
        const angularAllowance = Math.atan2(radius, Math.max(0.5, dist));
        if (angleRad > this.coneHalfAngleRad + angularAllowance) {
          continue;
        }
      }

      const score = angleRad + dist * 0.006;
      if (score < bestScore) {
        bestScore = score;
        bestTarget = target;
      }
    }

    return bestTarget;
  }

  public update(
    dt: number,
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    targets: readonly CrosshairCommandTarget[]
  ): CrosshairCommandTarget | null {
    if (this.disposed) return null;
    const safeDt = Math.max(0, dt);
    this.animTime += safeDt;
    if (this.dispatchPulseTimer > 0) {
      this.dispatchPulseTimer = Math.max(0, this.dispatchPulseTimer - safeDt);
    }

    const selected = this.selectTarget(origin, direction, targets);
    this.hoveredTarget = selected;

    if (selected) {
      const ringPos = selected.ringPosition ?? selected.position;
      this.ringGroup.visible = true;
      this.ringGroup.position.set(ringPos.x, ringPos.y + 0.06, ringPos.z);

      const baseScale = (selected.ringRadius ?? 0.68) / 0.68;
      const idlePulse = 1 + Math.sin(this.animTime * 4.5) * 0.08;
      const dispatchBoost = this.dispatchPulseTimer > 0 ? 1 + (this.dispatchPulseTimer / 0.35) * 0.35 : 1;
      const s = baseScale * idlePulse * dispatchBoost;
      this.ringGroup.scale.set(s, 1, s);
      this.outerRing.rotation.z = this.animTime * 0.9;
      this.innerRing.rotation.z = -this.animTime * 1.4;

      const prompt = this.formatPrompt(selected);
      if (this.hud && this.activeHintText !== prompt) {
        this.activeHintText = prompt;
        this.hud.setHint(prompt);
      }
    } else {
      this.ringGroup.visible = false;
      if (this.hud && this.activeHintText !== null && this.activeHintText !== this.defaultHint) {
        this.activeHintText = this.defaultHint;
        this.hud.setHint(this.defaultHint);
      }
    }

    return selected;
  }

  public clearHover(): void {
    this.hoveredTarget = null;
    this.ringGroup.visible = false;
    if (this.hud && this.activeHintText !== null && this.activeHintText !== this.defaultHint) {
      this.activeHintText = this.defaultHint;
      this.hud.setHint(this.defaultHint);
    }
  }

  public getHoveredTarget(): CrosshairCommandTarget | null {
    return this.hoveredTarget;
  }

  public getTargetRing(): THREE.Group {
    return this.ringGroup;
  }

  public dispatch(explicitTarget?: CrosshairCommandTarget | null): boolean {
    const target = explicitTarget ?? this.hoveredTarget;
    if (!target) return false;

    this.dispatchPulseTimer = 0.35;

    if (target.onDispatch) {
      target.onDispatch();
      return true;
    }

    if (this.router) {
      if (target.waypoints && target.waypoints.length > 0) {
        return this.router.setRoute(target.waypoints, target.routeOptions);
      }
      return this.router.setRoute(
        [
          {
            id: target.id,
            position: target.position.clone(),
            speech: target.speech
          }
        ],
        target.routeOptions ?? { holdAtEnd: true }
      );
    }

    if (this.companion) {
      if (this.companion.commandHold) {
        this.companion.commandHold(target.position, target.speech);
      } else {
        this.companion.setState('hold');
        this.companion.setTarget(target.position);
        if (target.speech) this.companion.say(target.speech);
      }
      return true;
    }

    return false;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearHover();
    if (this.ringGroup.parent) {
      this.ringGroup.parent.remove(this.ringGroup);
    }
    disposeObjectTree(this.ringGroup);
  }
}

// ============================================================================
// 5. Macro-Micro Puzzle-Box Articulated Frame Graph & Portal Handoffs (D22+)
// ============================================================================

export type PuzzleFrameKind = 'ring' | 'drawer' | 'louver' | 'chute' | 'static';

export interface LocalWalkBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface PuzzleFrameSpec {
  id: string;
  kind: PuzzleFrameKind;
  object: THREE.Object3D;
  /** Local Y floor elevation inside this frame (default 0). */
  localFloorY?: number;
  /** Safe standing point in frame-local space used as default handoff destination. */
  safeLocalPoint?: THREE.Vector3;
  /** Optional local rectangular bounds to keep the companion inside the room without clipping. */
  localBounds?: LocalWalkBounds;
  /** Initial angle in radians (for 'ring', 'louver', or 'chute'). */
  initialAngleRad?: number;
  /** Angular interpolation speed in rad/s (default Math.PI * 1.6). */
  angularSpeedRad?: number;
  /** Min/max angle clamp in radians (for 'louver' or 'chute'). */
  minAngleRad?: number;
  maxAngleRad?: number;
  /** Local tilt axis for 'louver' or 'chute' (default 'x'). */
  tiltAxis?: 'x' | 'z';
  /** Slide axis in parent space for 'drawer' (default (1, 0, 0)). */
  slideAxis?: THREE.Vector3;
  /** Initial slide offset in meters for 'drawer' (default 0). */
  initialSlideOffset?: number;
  /** Min/max slide clamp in meters for 'drawer' (default [0, 2.0]). */
  minSlideOffset?: number;
  maxSlideOffset?: number;
  /** Linear slide speed in m/s for 'drawer' (default 2.4). */
  slideSpeed?: number;
}

export interface FramePortalSpec {
  id: string;
  frameId: string;
  /** Doorway center in the parent frame's local space. */
  localPosition: THREE.Vector3;
  /** Outward-pointing doorway normal in the parent frame's local space. */
  localNormal: THREE.Vector3;
}

export interface PortalAlignmentOptions {
  /** Maximum world-space distance between portal centers to count as aligned (default 1.25m). */
  maxDistanceM?: number;
  /** Minimum opposing-normal dot magnitude: -dot(nA, nB) >= minFacingDot (default 0.65). */
  minFacingDot?: number;
}

export interface PortalAlignmentResult {
  aligned: boolean;
  distanceM: number;
  facingDot: number;
  worldPosA: THREE.Vector3;
  worldPosB: THREE.Vector3;
}

export interface FrameHandoffOptions {
  /** Optional portal pair [fromPortalId, toPortalId] that must be aligned before handoff. */
  viaPortals?: [string, string];
  portalOptions?: PortalAlignmentOptions;
  /** Target point in the destination frame's local space after handoff. */
  targetLocalPos?: THREE.Vector3;
  /** Optional speech line spoken by the companion during handoff. */
  speech?: string;
  /** Preserve world pose via Object3D.attach (default true). */
  preserveWorldPose?: boolean;
  /** Explicit local position override on attach (only when preserveWorldPose is false). */
  localPosition?: THREE.Vector3;
}

export interface FrameHandoffResult {
  ok: boolean;
  frameId: string | null;
  reason?: 'frame_not_found' | 'portals_misaligned' | 'unsupported_companion';
  alignment?: PortalAlignmentResult;
}

interface InternalFrameNode {
  id: string;
  kind: PuzzleFrameKind;
  object: THREE.Object3D;
  localFloorY: number;
  safeLocalPoint: THREE.Vector3;
  localBounds?: LocalWalkBounds;
  angleRad: number;
  targetAngleRad: number;
  angularSpeedRad: number;
  minAngleRad: number;
  maxAngleRad: number;
  tiltAxis: 'x' | 'z';
  basePosition: THREE.Vector3;
  slideAxis: THREE.Vector3;
  slideOffset: number;
  targetSlideOffset: number;
  minSlideOffset: number;
  maxSlideOffset: number;
  slideSpeed: number;
}

function moveToward(current: number, target: number, maxDelta: number): number {
  const diff = target - current;
  if (Math.abs(diff) <= maxDelta) return target;
  return current + Math.sign(diff) * maxDelta;
}

/**
 * Reusable scene-graph frame manager for Macro-Micro puzzle-box co-op dioramas.
 * Drives articulated ring rotations, drawer slides, skylight louver angles, and gravity chute tilts,
 * evaluates world-space doorway portal alignment, and performs zero-drift companion handoffs.
 */
export class MacroMicroFrameGraph {
  private readonly frames = new Map<string, InternalFrameNode>();
  private readonly portals = new Map<string, FramePortalSpec>();
  private companionFrameId: string | null = null;

  public addFrame(spec: PuzzleFrameSpec): void {
    const slideAxis = (spec.slideAxis ?? new THREE.Vector3(1, 0, 0)).clone();
    if (slideAxis.lengthSq() > 1e-8) {
      slideAxis.normalize();
    } else {
      slideAxis.set(1, 0, 0);
    }

    const initialAngle = spec.initialAngleRad ?? 0;
    const initialSlide = spec.initialSlideOffset ?? 0;
    const node: InternalFrameNode = {
      id: spec.id,
      kind: spec.kind,
      object: spec.object,
      localFloorY: spec.localFloorY ?? 0,
      safeLocalPoint: (spec.safeLocalPoint ?? new THREE.Vector3(0, spec.localFloorY ?? 0, 0)).clone(),
      localBounds: spec.localBounds ? { ...spec.localBounds } : undefined,
      angleRad: initialAngle,
      targetAngleRad: initialAngle,
      angularSpeedRad: Math.max(0.1, spec.angularSpeedRad ?? Math.PI * 1.6),
      minAngleRad: spec.minAngleRad ?? -Math.PI,
      maxAngleRad: spec.maxAngleRad ?? Math.PI,
      tiltAxis: spec.tiltAxis ?? 'x',
      basePosition: spec.object.position.clone(),
      slideAxis,
      slideOffset: initialSlide,
      targetSlideOffset: initialSlide,
      minSlideOffset: spec.minSlideOffset ?? 0,
      maxSlideOffset: spec.maxSlideOffset ?? 2.0,
      slideSpeed: Math.max(0.1, spec.slideSpeed ?? 2.4)
    };

    this.frames.set(spec.id, node);
    this.applyNodeTransform(node);
  }

  public addPortal(spec: FramePortalSpec): void {
    const normal = spec.localNormal.clone();
    if (normal.lengthSq() > 1e-8) {
      normal.normalize();
    } else {
      normal.set(0, 0, -1);
    }
    this.portals.set(spec.id, {
      id: spec.id,
      frameId: spec.frameId,
      localPosition: spec.localPosition.clone(),
      localNormal: normal
    });
  }

  public getFrameObject(frameId: string): THREE.Object3D | null {
    return this.frames.get(frameId)?.object ?? null;
  }

  public getCompanionFrameId(): string | null {
    return this.companionFrameId;
  }

  public setRingTargetAngle(frameId: string, angleRad: number): boolean {
    const node = this.frames.get(frameId);
    if (!node || node.kind !== 'ring') return false;
    node.targetAngleRad = angleRad;
    return true;
  }

  public rotateRingBy(frameId: string, deltaRad: number): boolean {
    const node = this.frames.get(frameId);
    if (!node || node.kind !== 'ring') return false;
    node.targetAngleRad += deltaRad;
    return true;
  }

  public getRingAngle(frameId: string): number {
    return this.frames.get(frameId)?.angleRad ?? 0;
  }

  public getRingTargetAngle(frameId: string): number {
    return this.frames.get(frameId)?.targetAngleRad ?? 0;
  }

  public setDrawerTargetOffset(frameId: string, offsetM: number): boolean {
    const node = this.frames.get(frameId);
    if (!node || node.kind !== 'drawer') return false;
    node.targetSlideOffset = THREE.MathUtils.clamp(offsetM, node.minSlideOffset, node.maxSlideOffset);
    return true;
  }

  public getDrawerOffset(frameId: string): number {
    return this.frames.get(frameId)?.slideOffset ?? 0;
  }

  public setLouverTargetAngle(frameId: string, angleRad: number): boolean {
    const node = this.frames.get(frameId);
    if (!node || node.kind !== 'louver') return false;
    node.targetAngleRad = THREE.MathUtils.clamp(angleRad, node.minAngleRad, node.maxAngleRad);
    return true;
  }

  public getLouverAngle(frameId: string): number {
    return this.frames.get(frameId)?.angleRad ?? 0;
  }

  public setChuteTargetTilt(frameId: string, tiltRad: number): boolean {
    const node = this.frames.get(frameId);
    if (!node || node.kind !== 'chute') return false;
    node.targetAngleRad = THREE.MathUtils.clamp(tiltRad, node.minAngleRad, node.maxAngleRad);
    return true;
  }

  public getChuteTilt(frameId: string): number {
    return this.frames.get(frameId)?.angleRad ?? 0;
  }

  public isSettled(frameId: string, epsilon = 0.01): boolean {
    const node = this.frames.get(frameId);
    if (!node) return true;
    if (node.kind === 'drawer') {
      return Math.abs(node.slideOffset - node.targetSlideOffset) <= epsilon;
    }
    if (node.kind === 'ring' || node.kind === 'louver' || node.kind === 'chute') {
      return Math.abs(node.angleRad - node.targetAngleRad) <= epsilon;
    }
    return true;
  }

  public step(dt: number): void {
    const safeDt = Math.max(0, dt);
    for (const node of this.frames.values()) {
      if (node.kind === 'ring' || node.kind === 'louver' || node.kind === 'chute') {
        node.angleRad = moveToward(node.angleRad, node.targetAngleRad, node.angularSpeedRad * safeDt);
      } else if (node.kind === 'drawer') {
        node.slideOffset = moveToward(node.slideOffset, node.targetSlideOffset, node.slideSpeed * safeDt);
      }
      this.applyNodeTransform(node);
    }
  }

  public arePortalsAligned(
    portalAId: string,
    portalBId: string,
    options: PortalAlignmentOptions = {}
  ): PortalAlignmentResult {
    const pA = this.portals.get(portalAId);
    const pB = this.portals.get(portalBId);
    const worldPosA = new THREE.Vector3();
    const worldPosB = new THREE.Vector3();

    if (!pA || !pB) {
      return { aligned: false, distanceM: Infinity, facingDot: 0, worldPosA, worldPosB };
    }
    const fA = this.frames.get(pA.frameId);
    const fB = this.frames.get(pB.frameId);
    if (!fA || !fB) {
      return { aligned: false, distanceM: Infinity, facingDot: 0, worldPosA, worldPosB };
    }

    fA.object.updateMatrixWorld(true);
    fB.object.updateMatrixWorld(true);

    worldPosA.copy(pA.localPosition).applyMatrix4(fA.object.matrixWorld);
    worldPosB.copy(pB.localPosition).applyMatrix4(fB.object.matrixWorld);

    const quatA = new THREE.Quaternion();
    const quatB = new THREE.Quaternion();
    fA.object.getWorldQuaternion(quatA);
    fB.object.getWorldQuaternion(quatB);

    const worldNormA = pA.localNormal.clone().applyQuaternion(quatA).normalize();
    const worldNormB = pB.localNormal.clone().applyQuaternion(quatB).normalize();

    const distanceM = worldPosA.distanceTo(worldPosB);
    const facingDot = worldNormA.dot(worldNormB);
    const maxDistanceM = options.maxDistanceM ?? 1.25;
    const minFacingDot = options.minFacingDot ?? 0.65;

    const aligned = distanceM <= maxDistanceM && -facingDot >= minFacingDot;
    return { aligned, distanceM, facingDot, worldPosA, worldPosB };
  }

  public handoffCompanion(
    companion: CompanionController,
    targetFrameId: string,
    options: FrameHandoffOptions = {}
  ): FrameHandoffResult {
    const targetNode = this.frames.get(targetFrameId);
    if (!targetNode) {
      return { ok: false, frameId: this.companionFrameId, reason: 'frame_not_found' };
    }
    if (!companion.attachToFrame) {
      return { ok: false, frameId: this.companionFrameId, reason: 'unsupported_companion' };
    }

    let alignment: PortalAlignmentResult | undefined;
    if (options.viaPortals) {
      alignment = this.arePortalsAligned(options.viaPortals[0], options.viaPortals[1], options.portalOptions);
      if (!alignment.aligned) {
        return { ok: false, frameId: this.companionFrameId, reason: 'portals_misaligned', alignment };
      }
    }

    const bounds = targetNode.localBounds;
    const resolveLocalObstacle = bounds
      ? (_px: number, _pz: number, nx: number, nz: number) => {
          const cx = THREE.MathUtils.clamp(nx, bounds.minX, bounds.maxX);
          const cz = THREE.MathUtils.clamp(nz, bounds.minZ, bounds.maxZ);
          return { x: cx, z: cz, collided: cx !== nx || cz !== nz };
        }
      : undefined;

    companion.attachToFrame(targetNode.object, {
      preserveWorldPose: options.preserveWorldPose ?? true,
      localPosition: options.localPosition,
      localFloorY: targetNode.localFloorY,
      resolveLocalObstacle,
      ignoreWorldObstacles: true
    });

    this.companionFrameId = targetFrameId;

    const dest = options.targetLocalPos ?? targetNode.safeLocalPoint;
    if (companion.commandHold) {
      companion.commandHold(dest, options.speech, 'local');
    } else {
      companion.setState('hold');
      companion.setTarget(dest, 'local');
      if (options.speech) companion.say(options.speech);
    }

    return { ok: true, frameId: targetFrameId, alignment };
  }

  private applyNodeTransform(node: InternalFrameNode): void {
    if (node.kind === 'ring') {
      node.object.rotation.y = node.angleRad;
    } else if (node.kind === 'louver' || node.kind === 'chute') {
      if (node.tiltAxis === 'z') {
        node.object.rotation.z = node.angleRad;
      } else {
        node.object.rotation.x = node.angleRad;
      }
    } else if (node.kind === 'drawer') {
      node.object.position
        .copy(node.basePosition)
        .addScaledVector(node.slideAxis, node.slideOffset);
    }
    node.object.updateMatrixWorld(true);
  }
}

// ============================================================================
// 6. Directional Two-Faced Mirror Portal & Hinged Pillar Colliders (Atom 10)
// ============================================================================

export type PortalCrossingFace = 'front' | 'back';

export interface DirectionalMirrorPortalSpec {
  id: string;
  /** Three.js Object3D representing the standing mirror frame (bottom-center pivot). */
  frameObject: THREE.Object3D;
  /** Realm entered when crossing through the warm front face (+normal -> -normal). */
  frontRealmId: string;
  /** Realm entered when crossing through the cool back face (-normal -> +normal). */
  backRealmId: string;
  /** Total outer width of the portal frame in meters (default 2.4m). */
  frameWidth?: number;
  /** Clear passable inner aperture width in meters (default 1.8m). */
  apertureWidth?: number;
  /** Clear passable inner aperture height in meters (default 2.8m). */
  apertureHeight?: number;
  /** Frame depth along its local normal in meters (default 0.65m). */
  frameDepth?: number;
  /** Width of each left/right side pillar blocker in meters (default derived from frame/aperture width). */
  pillarWidth?: number;
  /** Local front-face normal pointing outward from the front side (default (0, 0, 1)). */
  localFrontNormal?: THREE.Vector3;
  /** Signed-distance hysteresis threshold in meters to prevent plane-edge flickering (default 0.18m). */
  hysteresisM?: number;
  /** Per-actor crossing cooldown in seconds (default 0.25s). */
  cooldownSec?: number;
  /** Initial Y-axis hinge angle in radians (defaults to frameObject.rotation.y). */
  initialAngleRad?: number;
  /** Smooth hinge rotation speed in rad/s (default Math.PI * 1.8). */
  angularSpeedRad?: number;
}

export interface PortalCrossingEvent {
  portalId: string;
  actorId: string;
  face: PortalCrossingFace;
  targetRealmId: string;
  signedDistance: number;
  localX: number;
  localY: number;
}

export interface PortalActorEvaluation {
  signedDistance: number;
  localX: number;
  localY: number;
  withinAperture: boolean;
  armedSide: -1 | 0 | 1;
  crossing: PortalCrossingEvent | null;
}

export interface PortalPillarColliderIds {
  leftId: string;
  rightId: string;
}

interface PortalActorTracker {
  prevWorldPos: THREE.Vector3;
  prevSignedDist: number;
  prevLocalX: number;
  prevLocalY: number;
  armedSide: -1 | 0 | 1;
  crossedThroughAperture: boolean;
  cooldownRemaining: number;
}

const _portalOrigin = new THREE.Vector3();
const _portalQuat = new THREE.Quaternion();
const _portalFront = new THREE.Vector3();
const _portalRight = new THREE.Vector3();
const _portalUp = new THREE.Vector3();
const _portalDelta = new THREE.Vector3();

/**
 * Reusable non-Euclidean two-faced mirror doorway helper (Atom 10):
 * - Tracks signed plane distance, aperture bounds, and crossing direction per actor (player & AI companion)
 *   with hysteresis and cooldown to prevent rapid back-and-forth flickering.
 * - Supports smooth Y-axis hinge rotation (`[Q]`) that keeps left/right pillar blockers in `CollisionWorld`
 *   synchronized while leaving the center opening passable and preventing phantom crossings during rotation.
 * - Computes live per-face `THREE.Plane` local clipping planes for folded wing previews.
 */
export class DirectionalMirrorPortal {
  public readonly id: string;
  public readonly frameObject: THREE.Object3D;
  public readonly frontRealmId: string;
  public readonly backRealmId: string;

  public readonly frameWidth: number;
  public readonly apertureWidth: number;
  public readonly apertureHeight: number;
  public readonly frameDepth: number;
  public readonly pillarWidth: number;
  public readonly hysteresisM: number;
  public readonly cooldownSec: number;

  private readonly localFrontNormal: THREE.Vector3;
  private readonly localRightAxis: THREE.Vector3;
  private readonly localUpAxis = new THREE.Vector3(0, 1, 0);

  private angleRad: number;
  private targetAngleRad: number;
  private readonly angularSpeedRad: number;
  private rotating = false;
  private collidersAttached = false;
  private enabled = true;

  private readonly actors = new Map<string, PortalActorTracker>();

  constructor(spec: DirectionalMirrorPortalSpec) {
    this.id = spec.id;
    this.frameObject = spec.frameObject;
    this.frontRealmId = spec.frontRealmId;
    this.backRealmId = spec.backRealmId;

    this.frameWidth = Math.max(1.4, spec.frameWidth ?? 2.4);
    this.apertureWidth = THREE.MathUtils.clamp(spec.apertureWidth ?? this.frameWidth - 0.6, 0.8, this.frameWidth - 0.2);
    this.apertureHeight = Math.max(1.8, spec.apertureHeight ?? 2.8);
    this.frameDepth = Math.max(0.2, spec.frameDepth ?? 0.65);
    const derivedPillarW = Math.max(0.22, (this.frameWidth - this.apertureWidth) * 0.5);
    this.pillarWidth = THREE.MathUtils.clamp(spec.pillarWidth ?? derivedPillarW, 0.2, 0.65);
    this.hysteresisM = Math.max(0.05, spec.hysteresisM ?? 0.18);
    this.cooldownSec = Math.max(0, spec.cooldownSec ?? 0.25);

    this.localFrontNormal = (spec.localFrontNormal ?? new THREE.Vector3(0, 0, 1)).clone();
    if (this.localFrontNormal.lengthSq() <= 1e-8) {
      this.localFrontNormal.set(0, 0, 1);
    } else {
      this.localFrontNormal.normalize();
    }
    this.localRightAxis = new THREE.Vector3().crossVectors(this.localUpAxis, this.localFrontNormal);
    if (this.localRightAxis.lengthSq() <= 1e-8) {
      this.localRightAxis.set(1, 0, 0);
    } else {
      this.localRightAxis.normalize();
    }

    this.angleRad = spec.initialAngleRad ?? this.frameObject.rotation.y;
    this.targetAngleRad = this.angleRad;
    this.angularSpeedRad = Math.max(0.2, spec.angularSpeedRad ?? Math.PI * 1.8);

    this.frameObject.rotation.y = this.angleRad;
    this.frameObject.updateMatrixWorld(true);
  }

  public getPillarColliderIds(): PortalPillarColliderIds {
    return {
      leftId: `portal_${this.id}_pillar_l`,
      rightId: `portal_${this.id}_pillar_r`
    };
  }

  /**
   * Registers dynamic left & right pillar BlockingVolumes attached to `frameObject` in `CollisionWorld`,
   * keeping the center doorway aperture passable at any hinge angle.
   */
  public attachColliders(collision: CollisionWorld): PortalPillarColliderIds {
    const { leftId, rightId } = this.getPillarColliderIds();
    const pillarOffset = this.apertureWidth * 0.5 + this.pillarWidth * 0.5;
    const height = this.apertureHeight + 0.5;

    collision.addBlocker({
      id: leftId,
      center: [0, 0, 0],
      size: [this.pillarWidth, height, this.frameDepth],
      object: this.frameObject,
      localOffset: [-pillarOffset, 0, 0],
      enabled: this.enabled
    });
    collision.addBlocker({
      id: rightId,
      center: [0, 0, 0],
      size: [this.pillarWidth, height, this.frameDepth],
      object: this.frameObject,
      localOffset: [pillarOffset, 0, 0],
      enabled: this.enabled
    });
    this.collidersAttached = true;
    return { leftId, rightId };
  }

  public setCollidersEnabled(collision: CollisionWorld, enabled: boolean): void {
    this.enabled = enabled;
    const { leftId, rightId } = this.getPillarColliderIds();
    collision.setBlockerEnabled(leftId, enabled);
    collision.setBlockerEnabled(rightId, enabled);
  }

  public detachColliders(collision: CollisionWorld): void {
    if (!this.collidersAttached) return;
    const { leftId, rightId } = this.getPillarColliderIds();
    collision.removeBlocker(leftId);
    collision.removeBlocker(rightId);
    this.collidersAttached = false;
  }

  public setEnabled(enabled: boolean, collision?: CollisionWorld): void {
    this.enabled = enabled;
    if (collision && this.collidersAttached) {
      this.setCollidersEnabled(collision, enabled);
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public rotateBy(deltaRad: number): void {
    this.targetAngleRad += deltaRad;
    this.rotating = Math.abs(this.targetAngleRad - this.angleRad) > 1e-4;
  }

  public setTargetAngle(angleRad: number): void {
    this.targetAngleRad = angleRad;
    this.rotating = Math.abs(this.targetAngleRad - this.angleRad) > 1e-4;
  }

  public getAngleRad(): number {
    return this.angleRad;
  }

  public getTargetAngleRad(): number {
    return this.targetAngleRad;
  }

  public isRotating(): boolean {
    return this.rotating;
  }

  /**
   * Advances smooth hinge rotation toward `targetAngleRad` and updates the frame's world matrix
   * so dynamic pillar blockers, crossing normals, and clipping planes stay synchronized.
   */
  public step(dt: number): void {
    const safeDt = Math.max(0, dt);
    const prevAngle = this.angleRad;
    if (Math.abs(this.targetAngleRad - this.angleRad) > 1e-4) {
      this.angleRad = moveToward(this.angleRad, this.targetAngleRad, this.angularSpeedRad * safeDt);
      this.frameObject.rotation.y = this.angleRad;
      this.frameObject.updateMatrixWorld(true);
      this.rotating = Math.abs(this.targetAngleRad - this.angleRad) > 1e-4;
      // Clear pending aperture crossings while the frame sweeps so stationary actors never flicker
      if (Math.abs(this.angleRad - prevAngle) > 1e-5) {
        for (const tracker of this.actors.values()) {
          tracker.crossedThroughAperture = false;
        }
      }
    } else {
      this.rotating = false;
    }
  }

  public getWorldOrigin(target = new THREE.Vector3()): THREE.Vector3 {
    this.frameObject.updateMatrixWorld(true);
    return this.frameObject.getWorldPosition(target);
  }

  public getWorldFrontNormal(target = new THREE.Vector3()): THREE.Vector3 {
    this.frameObject.updateMatrixWorld(true);
    this.frameObject.getWorldQuaternion(_portalQuat);
    return target.copy(this.localFrontNormal).applyQuaternion(_portalQuat).normalize();
  }

  /**
   * Returns a world-space waypoint positioned `distanceM` meters in front of (`face === 'front'`)
   * or behind (`face === 'back'`) the portal aperture at floor height.
   */
  public getFaceWaypoint(face: PortalCrossingFace, distanceM = 2.2, target = new THREE.Vector3()): THREE.Vector3 {
    const origin = this.getWorldOrigin(_portalOrigin);
    const normal = this.getWorldFrontNormal(_portalFront);
    const sign = face === 'front' ? 1 : -1;
    return target.copy(origin).addScaledVector(normal, sign * distanceM);
  }

  /**
   * Updates a `THREE.Plane` for per-wing local clipping (`material.clippingPlanes`):
   * - `face === 'front'`: keeps geometry behind the front face (`-frontNormal` side) for front-face previews.
   * - `face === 'back'`: keeps geometry behind the back face (`+frontNormal` side) for back-face previews.
   */
  public updateClippingPlane(face: PortalCrossingFace, target = new THREE.Plane()): THREE.Plane {
    const origin = this.getWorldOrigin(_portalOrigin);
    const normal = this.getWorldFrontNormal(_portalFront);
    if (face === 'front') {
      normal.negate();
    }
    return target.setFromNormalAndCoplanarPoint(normal, origin);
  }

  public resetActor(actorId: string): void {
    this.actors.delete(actorId);
  }

  public clearActors(): void {
    this.actors.clear();
  }

  /**
   * Evaluates an actor's world position against the portal plane and aperture bounds.
   * Returns signed distance, local aperture coordinates, and a `PortalCrossingEvent` when the actor
   * decisively crosses either face through the doorway opening.
   */
  public evaluateActor(actorId: string, worldPos: THREE.Vector3, dt = 0): PortalActorEvaluation {
    this.frameObject.updateMatrixWorld(true);
    this.frameObject.getWorldPosition(_portalOrigin);
    this.frameObject.getWorldQuaternion(_portalQuat);
    _portalFront.copy(this.localFrontNormal).applyQuaternion(_portalQuat).normalize();
    _portalRight.copy(this.localRightAxis).applyQuaternion(_portalQuat).normalize();
    _portalUp.copy(this.localUpAxis).applyQuaternion(_portalQuat).normalize();

    _portalDelta.subVectors(worldPos, _portalOrigin);
    const signedDistance = _portalDelta.dot(_portalFront);
    const localX = _portalDelta.dot(_portalRight);
    const localY = _portalDelta.dot(_portalUp);

    const apertureHalfW = this.apertureWidth * 0.5;
    const withinAperture =
      Math.abs(localX) <= apertureHalfW && localY >= -0.25 && localY <= this.apertureHeight + 0.25;

    let tracker = this.actors.get(actorId);
    if (!tracker) {
      const initialSide: -1 | 0 | 1 =
        signedDistance >= this.hysteresisM ? 1 : signedDistance <= -this.hysteresisM ? -1 : 0;
      tracker = {
        prevWorldPos: worldPos.clone(),
        prevSignedDist: signedDistance,
        prevLocalX: localX,
        prevLocalY: localY,
        armedSide: initialSide,
        crossedThroughAperture: false,
        cooldownRemaining: 0
      };
      this.actors.set(actorId, tracker);
      return {
        signedDistance,
        localX,
        localY,
        withinAperture,
        armedSide: tracker.armedSide,
        crossing: null
      };
    }

    tracker.cooldownRemaining = Math.max(0, tracker.cooldownRemaining - Math.max(0, dt));

    const movedSq = tracker.prevWorldPos.distanceToSquared(worldPos);
    let crossing: PortalCrossingEvent | null = null;

    if (!this.enabled || this.rotating || movedSq < 1e-4) {
      // Safe re-arm when stationary or while the frame hinges around the actor
      if (!this.rotating) {
        if (signedDistance >= this.hysteresisM) {
          tracker.armedSide = 1;
          tracker.crossedThroughAperture = false;
        } else if (signedDistance <= -this.hysteresisM) {
          tracker.armedSide = -1;
          tracker.crossedThroughAperture = false;
        }
      }
      tracker.prevWorldPos.copy(worldPos);
      tracker.prevSignedDist = signedDistance;
      tracker.prevLocalX = localX;
      tracker.prevLocalY = localY;
      return {
        signedDistance,
        localX,
        localY,
        withinAperture,
        armedSide: tracker.armedSide,
        crossing: null
      };
    }

    // Detect segment crossing the portal plane (signedDistance == 0)
    const prevD = tracker.prevSignedDist;
    const crossedPlane =
      (prevD > 0 && signedDistance <= 0) ||
      (prevD < 0 && signedDistance >= 0) ||
      (prevD === 0 && Math.abs(signedDistance) > 0);

    if (crossedPlane) {
      const denom = prevD - signedDistance;
      const t = Math.abs(denom) > 1e-6 ? THREE.MathUtils.clamp(prevD / denom, 0, 1) : 0.5;
      const crossX = tracker.prevLocalX + t * (localX - tracker.prevLocalX);
      const crossY = tracker.prevLocalY + t * (localY - tracker.prevLocalY);
      const passedAperture =
        Math.abs(crossX) <= apertureHalfW && crossY >= -0.25 && crossY <= this.apertureHeight + 0.25;
      tracker.crossedThroughAperture = passedAperture;
    }

    if (tracker.armedSide === 0) {
      if (signedDistance >= this.hysteresisM) {
        tracker.armedSide = 1;
        tracker.crossedThroughAperture = false;
      } else if (signedDistance <= -this.hysteresisM) {
        tracker.armedSide = -1;
        tracker.crossedThroughAperture = false;
      }
    } else if (tracker.armedSide === 1 && signedDistance <= -this.hysteresisM) {
      if (tracker.crossedThroughAperture && tracker.cooldownRemaining <= 0) {
        crossing = {
          portalId: this.id,
          actorId,
          face: 'front',
          targetRealmId: this.frontRealmId,
          signedDistance,
          localX,
          localY
        };
        tracker.cooldownRemaining = this.cooldownSec;
      }
      tracker.armedSide = -1;
      tracker.crossedThroughAperture = false;
    } else if (tracker.armedSide === -1 && signedDistance >= this.hysteresisM) {
      if (tracker.crossedThroughAperture && tracker.cooldownRemaining <= 0) {
        crossing = {
          portalId: this.id,
          actorId,
          face: 'back',
          targetRealmId: this.backRealmId,
          signedDistance,
          localX,
          localY
        };
        tracker.cooldownRemaining = this.cooldownSec;
      }
      tracker.armedSide = 1;
      tracker.crossedThroughAperture = false;
    }

    tracker.prevWorldPos.copy(worldPos);
    tracker.prevSignedDist = signedDistance;
    tracker.prevLocalX = localX;
    tracker.prevLocalY = localY;

    return {
      signedDistance,
      localX,
      localY,
      withinAperture,
      armedSide: tracker.armedSide,
      crossing
    };
  }
}

export * from './tether-gust';
export * from './fauna-herding';


