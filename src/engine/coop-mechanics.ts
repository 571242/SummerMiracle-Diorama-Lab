import * as THREE from 'three';
import { LOFI_SUMMER_PALETTE, disposeObjectTree } from './palette';
import type { CompanionController, DioramaHudBridge, MaterialToolkit } from './types';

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
