import * as THREE from 'three';
import type {
  PitchBand,
  SonarHitEvent,
  SonarPulseState,
  SonarTargetSpec,
  SonarWaveEmitter
} from './coop-mechanics';

// ============================================================================
// Autonomous Fauna Herding, Treat Coaxing & Perch-Flush Engine (D33+)
// ============================================================================

export type FaunaAgentState = 'idle' | 'alert' | 'attracted' | 'coaxed' | 'startled' | 'settled';

export type FaunaSpecies = 'cat' | 'dog' | 'bunny' | 'squirrel' | 'bird';

export type FaunaBehaviorKind = 'herd' | 'perch_flush';

export interface FaunaWalkBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface FaunaGateBarrier {
  id: string;
  center: THREE.Vector3;
  /** Half-extent along world X in meters. */
  halfWidth: number;
  /** Half-extent along world Z in meters. */
  halfDepth: number;
  /** Whether the gate is currently open and passable. */
  isOpen: boolean;
}

export interface FaunaTreatLure {
  id: string;
  position: THREE.Vector3;
  /** Horizontal radius within which matching fauna notice and enter `coaxed`. */
  radius: number;
  /** Whether the companion is actively presenting treats at this lure. */
  active: boolean;
  /** Optional allowlist of agent IDs that respond to this treat lure. */
  targetAgentIds?: string[];
  /** Optional cosmetic asset semanticId held/presented by the companion. */
  treatAssetId?: string;
}

export interface FaunaAgentSpec {
  id: string;
  label?: string;
  species: FaunaSpecies;
  /** `'herd'` ground fauna steer toward chimes/sanctuaries; `'perch_flush'` birds swoop & drop keepsakes. */
  behavior?: FaunaBehaviorKind;
  /** Pitch band that attracts (`herd`) or flushes (`perch_flush`) this agent. */
  preferredPitch: PitchBand;
  /** Optional pitch band that startles a ground agent (defaults to `'high'` for `'perch_flush'`). */
  startlePitch?: PitchBand;
  /** Initial spawn / perch position in world space. */
  homePosition: THREE.Vector3;
  /** Destination where a herding agent settles once reached (or coaxed). */
  sanctuaryPosition: THREE.Vector3;
  /** Arrival radius in meters for settling at `sanctuaryPosition` (default 1.5m). */
  sanctuaryRadius?: number;
  /** Target perch position for `'perch_flush'` birds after being startled. */
  perchTargetPosition?: THREE.Vector3;
  /** Optional keepsake ID dropped once when a `'perch_flush'` bird is flushed. */
  keepsakeDropId?: string;
  /** Optional world-space drop point for the keepsake (defaults to homePosition grounded). */
  keepsakeDropPosition?: THREE.Vector3;
  /** If true, agent pauses near the sanctuary/lure and requires an active treat lure to settle. */
  requiresCoaxToSettle?: boolean;
  /** Horizontal movement speed in m/s (default 2.6 for ground fauna, 6.0 for birds). */
  speed?: number;
  /** Collision radius for gate barrier checks in meters (default 0.35m). */
  collisionRadius?: number;
  /** Sonar detection target radius in meters (default 1.2m). */
  sonarRadius?: number;
  /** How long an `attracted` state persists after a matching chime before decaying to `alert`/`idle` (default 7.0s). */
  lureMemorySec?: number;
  /** Optional Three.js object synced automatically on every `step()`. */
  object?: THREE.Object3D;
  /** Optional vertical offset above terrain/perch for the bound object (default 0). */
  visualYOffset?: number;
}

export interface FaunaAgentSnapshot {
  id: string;
  species: FaunaSpecies;
  behavior: FaunaBehaviorKind;
  preferredPitch: PitchBand;
  state: FaunaAgentState;
  position: [number, number, number];
  yawRad: number;
  keepsakeDropped: boolean;
  blockedByGateId: string | null;
}

export interface FaunaKeepsakeDropEvent {
  agentId: string;
  keepsakeId: string;
  dropPosition: THREE.Vector3;
}

export interface FaunaStateChangeEvent {
  agentId: string;
  previousState: FaunaAgentState;
  nextState: FaunaAgentState;
}

export interface FaunaStepResult {
  stateChanges: FaunaStateChangeEvent[];
  keepsakeDrops: FaunaKeepsakeDropEvent[];
  blockedByGateIds: string[];
  settledCount: number;
  totalCount: number;
}

export interface FaunaAgentControllerOptions {
  /** Terrain height sampler used to clamp ground fauna Y coordinates. */
  terrainHeight?: (x: number, z: number) => number;
  /** Rectangular horizontal walk bounds for ground fauna. */
  walkBounds?: FaunaWalkBounds;
  /** Optional radial clamp around world origin if `walkBounds` is omitted. */
  boundsRadius?: number;
}

interface InternalFaunaAgent {
  id: string;
  label: string;
  species: FaunaSpecies;
  behavior: FaunaBehaviorKind;
  preferredPitch: PitchBand;
  startlePitch?: PitchBand;
  homePosition: THREE.Vector3;
  position: THREE.Vector3;
  sanctuaryPosition: THREE.Vector3;
  sanctuaryRadius: number;
  perchTargetPosition: THREE.Vector3;
  keepsakeDropId?: string;
  keepsakeDropPosition: THREE.Vector3;
  keepsakeDropped: boolean;
  requiresCoaxToSettle: boolean;
  speed: number;
  collisionRadius: number;
  sonarRadius: number;
  lureMemorySec: number;
  state: FaunaAgentState;
  stateTimer: number;
  attractedTarget: THREE.Vector3 | null;
  activeLureId: string | null;
  swoopOrigin: THREE.Vector3;
  swoopProgress: number;
  yawRad: number;
  bobPhase: number;
  blockedByGateId: string | null;
  object?: THREE.Object3D;
  visualYOffset: number;
}

const _moveVec = new THREE.Vector3();

/**
 * Deterministic autonomous fauna steering controller supporting:
 * - Acoustic pitch-band attraction & bird perch flushing via `SonarWaveEmitter`
 * - Closed/open gate barrier collision checks without clipping
 * - Companion treat-lure coaxing for skittish animals
 * - Terrain height clamping & walk bounds clamping
 * - Optional Three.js object transform synchronization
 */
export class FaunaAgentController {
  private readonly terrainHeight: (x: number, z: number) => number;
  private readonly walkBounds?: FaunaWalkBounds;
  private readonly boundsRadius?: number;

  private readonly agents = new Map<string, InternalFaunaAgent>();
  private readonly agentOrder: string[] = [];
  private readonly gates = new Map<string, FaunaGateBarrier>();
  private readonly lures = new Map<string, FaunaTreatLure>();
  private readonly droppedKeepsakes = new Map<string, FaunaKeepsakeDropEvent>();
  private readonly pendingDrops: FaunaKeepsakeDropEvent[] = [];
  private readonly pendingStateChanges: FaunaStateChangeEvent[] = [];
  private elapsedSec = 0;

  constructor(options: FaunaAgentControllerOptions = {}) {
    this.terrainHeight = options.terrainHeight ?? (() => 0);
    this.walkBounds = options.walkBounds ? { ...options.walkBounds } : undefined;
    this.boundsRadius = options.boundsRadius;
  }

  public addAgent(spec: FaunaAgentSpec): void {
    const behavior: FaunaBehaviorKind = spec.behavior ?? (spec.species === 'bird' ? 'perch_flush' : 'herd');
    const home = spec.homePosition.clone();
    if (behavior === 'herd') {
      home.y = this.terrainHeight(home.x, home.z);
    }

    const sanctuary = spec.sanctuaryPosition.clone();
    if (behavior === 'herd') {
      sanctuary.y = this.terrainHeight(sanctuary.x, sanctuary.z);
    }

    const perchTarget = (spec.perchTargetPosition ?? spec.sanctuaryPosition).clone();
    const dropPos = (spec.keepsakeDropPosition ?? spec.homePosition).clone();
    dropPos.y = this.terrainHeight(dropPos.x, dropPos.z);

    const agent: InternalFaunaAgent = {
      id: spec.id,
      label: spec.label ?? spec.id,
      species: spec.species,
      behavior,
      preferredPitch: spec.preferredPitch,
      startlePitch: spec.startlePitch,
      homePosition: home.clone(),
      position: home.clone(),
      sanctuaryPosition: sanctuary,
      sanctuaryRadius: Math.max(0.35, spec.sanctuaryRadius ?? 1.5),
      perchTargetPosition: perchTarget,
      keepsakeDropId: spec.keepsakeDropId,
      keepsakeDropPosition: dropPos,
      keepsakeDropped: false,
      requiresCoaxToSettle: Boolean(spec.requiresCoaxToSettle),
      speed: Math.max(0.4, spec.speed ?? (behavior === 'perch_flush' ? 6.0 : 2.6)),
      collisionRadius: Math.max(0.15, spec.collisionRadius ?? 0.35),
      sonarRadius: Math.max(0.4, spec.sonarRadius ?? 1.3),
      lureMemorySec: Math.max(0.5, spec.lureMemorySec ?? 7.5),
      state: 'idle',
      stateTimer: 0,
      attractedTarget: null,
      activeLureId: null,
      swoopOrigin: home.clone(),
      swoopProgress: 0,
      yawRad: 0,
      bobPhase: this.agentOrder.length * 1.17,
      blockedByGateId: null,
      object: spec.object,
      visualYOffset: spec.visualYOffset ?? 0
    };

    if (!this.agents.has(spec.id)) {
      this.agentOrder.push(spec.id);
    }
    this.agents.set(spec.id, agent);
    this.syncObjectTransform(agent);
  }

  public addGate(gate: FaunaGateBarrier): void {
    this.gates.set(gate.id, {
      ...gate,
      center: gate.center.clone()
    });
  }

  public setGateOpen(gateId: string, isOpen: boolean): boolean {
    const gate = this.gates.get(gateId);
    if (!gate) return false;
    gate.isOpen = isOpen;
    return true;
  }

  public isGateOpen(gateId: string): boolean {
    return this.gates.get(gateId)?.isOpen ?? true;
  }

  public addTreatLure(lure: FaunaTreatLure): void {
    this.lures.set(lure.id, {
      ...lure,
      position: lure.position.clone(),
      targetAgentIds: lure.targetAgentIds ? [...lure.targetAgentIds] : undefined
    });
  }

  public setTreatLureActive(lureId: string, active: boolean, position?: THREE.Vector3): boolean {
    const lure = this.lures.get(lureId);
    if (!lure) return false;
    lure.active = active;
    if (position) {
      lure.position.copy(position);
    }
    return true;
  }

  public isTreatLureActive(lureId: string): boolean {
    return this.lures.get(lureId)?.active ?? false;
  }

  /**
   * Builds `SonarTargetSpec` entries for every unsettled fauna agent so they can be
   * passed directly into `SonarWaveEmitter.step(dt, targets)`.
   */
  public getSonarTargets(): SonarTargetSpec[] {
    const targets: SonarTargetSpec[] = [];
    for (const id of this.agentOrder) {
      const agent = this.agents.get(id);
      if (!agent) continue;
      targets.push({
        id: agent.id,
        position: agent.position.clone(),
        radius: agent.sonarRadius,
        enabled: agent.state !== 'settled'
      });
    }
    return targets;
  }

  /**
   * Applies sonar hits emitted by `SonarWaveEmitter` to matching fauna agents.
   * Returns any newly dropped keepsakes triggered by bird flushes.
   */
  public applySonarHits(
    hits: readonly SonarHitEvent[],
    pulses: readonly SonarPulseState[] = []
  ): FaunaKeepsakeDropEvent[] {
    const pulseById = new Map<number, SonarPulseState>();
    for (const pulse of pulses) {
      pulseById.set(pulse.id, pulse);
    }

    const newlyDropped: FaunaKeepsakeDropEvent[] = [];

    for (const hit of hits) {
      const agent = this.agents.get(hit.targetId);
      if (!agent || agent.state === 'settled') continue;

      const pulse = pulseById.get(hit.pulseId);

      if (agent.behavior === 'perch_flush') {
        if (hit.pitchBand === agent.preferredPitch) {
          this.flushBird(agent, newlyDropped);
        } else if (agent.state === 'idle') {
          this.transitionState(agent, 'alert');
          agent.stateTimer = 1.6;
        }
        continue;
      }

      // Ground herding fauna
      if (hit.pitchBand === agent.preferredPitch) {
        this.transitionState(agent, 'attracted');
        agent.stateTimer = agent.lureMemorySec;

        // Steer toward sanctuary if chime originates near sanctuary or forward along path;
        // otherwise move toward the chime origin (clamped to bounds).
        if (pulse) {
          const distPulseToSanctuary = Math.hypot(
            pulse.origin.x - agent.sanctuaryPosition.x,
            pulse.origin.z - agent.sanctuaryPosition.z
          );
          if (distPulseToSanctuary <= 12.0) {
            agent.attractedTarget = agent.sanctuaryPosition.clone();
          } else {
            agent.attractedTarget = new THREE.Vector3(
              pulse.origin.x,
              this.terrainHeight(pulse.origin.x, pulse.origin.z),
              pulse.origin.z
            );
          }
        } else {
          agent.attractedTarget = agent.sanctuaryPosition.clone();
        }
      } else if (agent.startlePitch && hit.pitchBand === agent.startlePitch) {
        this.transitionState(agent, 'startled');
        agent.stateTimer = 1.4;
        agent.attractedTarget = agent.homePosition.clone();
      } else if (agent.state === 'idle') {
        this.transitionState(agent, 'alert');
        agent.stateTimer = 1.5;
      }
    }

    return newlyDropped;
  }

  /**
   * Convenience helper that steps a `SonarWaveEmitter` against all fauna targets
   * (plus any optional extra diorama targets), applies resulting hits, and advances
   * all fauna agents by `dt` seconds.
   */
  public stepWithSonar(
    dt: number,
    emitter: SonarWaveEmitter,
    extraTargets: readonly SonarTargetSpec[] = []
  ): { sonarHits: SonarHitEvent[]; faunaResult: FaunaStepResult } {
    const activePulsesBefore = [...emitter.getActivePulses()];
    const targets = [...this.getSonarTargets(), ...extraTargets];
    const sonarHits = emitter.step(dt, targets);
    if (sonarHits.length > 0) {
      this.applySonarHits(sonarHits, activePulsesBefore);
    }
    const faunaResult = this.step(dt);
    return { sonarHits, faunaResult };
  }

  /**
   * Advances all fauna agents deterministically by `dt` seconds.
   */
  public step(dt: number): FaunaStepResult {
    const safeDt = Math.max(0, Math.min(dt, 0.25));
    this.elapsedSec += safeDt;

    const blockedByGateSet = new Set<string>();
    const stateChanges = this.pendingStateChanges.splice(0, this.pendingStateChanges.length);
    const keepsakeDrops = this.pendingDrops.splice(0, this.pendingDrops.length);

    for (const id of this.agentOrder) {
      const agent = this.agents.get(id);
      if (!agent) continue;

      agent.blockedByGateId = null;

      if (agent.behavior === 'perch_flush') {
        this.stepBirdAgent(agent, safeDt, stateChanges);
      } else {
        this.stepGroundAgent(agent, safeDt, stateChanges, blockedByGateSet);
      }

      this.syncObjectTransform(agent);
    }

    let settledCount = 0;
    for (const agent of this.agents.values()) {
      if (agent.state === 'settled') settledCount++;
    }

    return {
      stateChanges,
      keepsakeDrops,
      blockedByGateIds: Array.from(blockedByGateSet),
      settledCount,
      totalCount: this.agents.size
    };
  }

  public getAgentState(id: string): FaunaAgentState | null {
    return this.agents.get(id)?.state ?? null;
  }

  public getAgentPosition(id: string, out = new THREE.Vector3()): THREE.Vector3 | null {
    const agent = this.agents.get(id);
    if (!agent) return null;
    return out.copy(agent.position);
  }

  public getAgentSnapshot(id: string): FaunaAgentSnapshot | null {
    const agent = this.agents.get(id);
    if (!agent) return null;
    return {
      id: agent.id,
      species: agent.species,
      behavior: agent.behavior,
      preferredPitch: agent.preferredPitch,
      state: agent.state,
      position: [
        Number(agent.position.x.toFixed(3)),
        Number(agent.position.y.toFixed(3)),
        Number(agent.position.z.toFixed(3))
      ],
      yawRad: Number(agent.yawRad.toFixed(3)),
      keepsakeDropped: agent.keepsakeDropped,
      blockedByGateId: agent.blockedByGateId
    };
  }

  public getAllAgents(): FaunaAgentSnapshot[] {
    const list: FaunaAgentSnapshot[] = [];
    for (const id of this.agentOrder) {
      const snap = this.getAgentSnapshot(id);
      if (snap) list.push(snap);
    }
    return list;
  }

  public getDroppedKeepsakes(): FaunaKeepsakeDropEvent[] {
    return Array.from(this.droppedKeepsakes.values()).map((ev) => ({
      agentId: ev.agentId,
      keepsakeId: ev.keepsakeId,
      dropPosition: ev.dropPosition.clone()
    }));
  }

  public areAgentsSettled(ids?: readonly string[]): boolean {
    const targetIds = ids ?? this.agentOrder;
    if (targetIds.length === 0) return false;
    return targetIds.every((id) => this.agents.get(id)?.state === 'settled');
  }

  public reset(): void {
    this.elapsedSec = 0;
    this.droppedKeepsakes.clear();
    this.pendingDrops.length = 0;
    this.pendingStateChanges.length = 0;

    for (const agent of this.agents.values()) {
      agent.position.copy(agent.homePosition);
      agent.state = 'idle';
      agent.stateTimer = 0;
      agent.attractedTarget = null;
      agent.activeLureId = null;
      agent.keepsakeDropped = false;
      agent.swoopProgress = 0;
      agent.blockedByGateId = null;
      this.syncObjectTransform(agent);
    }
  }

  // --------------------------------------------------------------------------
  // Internal State Machine & Collision Helpers
  // --------------------------------------------------------------------------

  private transitionState(
    agent: InternalFaunaAgent,
    nextState: FaunaAgentState,
    sink?: FaunaStateChangeEvent[]
  ): void {
    if (agent.state === nextState) return;
    const ev: FaunaStateChangeEvent = {
      agentId: agent.id,
      previousState: agent.state,
      nextState
    };
    agent.state = nextState;
    if (sink) {
      sink.push(ev);
    } else {
      this.pendingStateChanges.push(ev);
    }
  }

  private flushBird(agent: InternalFaunaAgent, sink: FaunaKeepsakeDropEvent[]): void {
    if (agent.state === 'startled' || agent.state === 'settled') return;
    agent.swoopOrigin.copy(agent.position);
    agent.swoopProgress = 0;
    this.transitionState(agent, 'startled');

    if (agent.keepsakeDropId && !agent.keepsakeDropped) {
      agent.keepsakeDropped = true;
      const dropEvent: FaunaKeepsakeDropEvent = {
        agentId: agent.id,
        keepsakeId: agent.keepsakeDropId,
        dropPosition: agent.keepsakeDropPosition.clone()
      };
      this.droppedKeepsakes.set(agent.keepsakeDropId, dropEvent);
      this.pendingDrops.push(dropEvent);
      sink.push(dropEvent);
    }
  }

  private stepBirdAgent(
    agent: InternalFaunaAgent,
    dt: number,
    stateChanges: FaunaStateChangeEvent[]
  ): void {
    if (agent.state === 'alert') {
      agent.stateTimer -= dt;
      if (agent.stateTimer <= 0) {
        this.transitionState(agent, 'idle', stateChanges);
      }
      return;
    }

    if (agent.state === 'startled') {
      const dist = Math.max(1.0, agent.swoopOrigin.distanceTo(agent.perchTargetPosition));
      const swoopDuration = Math.max(0.65, dist / agent.speed);
      agent.swoopProgress = Math.min(1, agent.swoopProgress + dt / swoopDuration);

      const t = agent.swoopProgress;
      // Smooth cubic ease with parabolic arc lift
      const smoothT = t * t * (3 - 2 * t);
      agent.position.lerpVectors(agent.swoopOrigin, agent.perchTargetPosition, smoothT);
      const arcLift = Math.sin(t * Math.PI) * 2.2;
      agent.position.y += arcLift;

      const dx = agent.perchTargetPosition.x - agent.swoopOrigin.x;
      const dz = agent.perchTargetPosition.z - agent.swoopOrigin.z;
      if (Math.hypot(dx, dz) > 1e-4) {
        agent.yawRad = Math.atan2(dx, dz);
      }

      if (agent.swoopProgress >= 1) {
        agent.position.copy(agent.perchTargetPosition);
        this.transitionState(agent, 'settled', stateChanges);
      }
    }
  }

  private findMatchingActiveLure(agent: InternalFaunaAgent): FaunaTreatLure | null {
    let best: FaunaTreatLure | null = null;
    let bestDist = Number.POSITIVE_INFINITY;

    for (const lure of this.lures.values()) {
      if (!lure.active) continue;
      if (lure.targetAgentIds && !lure.targetAgentIds.includes(agent.id)) continue;
      const dist = Math.hypot(
        lure.position.x - agent.position.x,
        lure.position.z - agent.position.z
      );
      if (dist <= lure.radius && dist < bestDist) {
        best = lure;
        bestDist = dist;
      }
    }

    return best;
  }

  private stepGroundAgent(
    agent: InternalFaunaAgent,
    dt: number,
    stateChanges: FaunaStateChangeEvent[],
    blockedByGateSet: Set<string>
  ): void {
    if (agent.state === 'settled') {
      agent.position.y = this.terrainHeight(agent.position.x, agent.position.z);
      return;
    }

    // Check active companion treat lures first (can coax idle, alert, or attracted fauna)
    const activeLure = this.findMatchingActiveLure(agent);
    if (activeLure && agent.state !== 'startled') {
      agent.activeLureId = activeLure.id;
      this.transitionState(agent, 'coaxed', stateChanges);
    } else if (agent.state === 'coaxed' && !activeLure) {
      agent.activeLureId = null;
      this.transitionState(agent, 'alert', stateChanges);
      agent.stateTimer = 1.5;
    }

    if (agent.state === 'alert') {
      agent.stateTimer -= dt;
      if (agent.stateTimer <= 0) {
        this.transitionState(agent, 'idle', stateChanges);
      }
      agent.position.y = this.terrainHeight(agent.position.x, agent.position.z);
      return;
    }

    if (agent.state === 'startled') {
      agent.stateTimer -= dt;
      this.moveGroundToward(agent, agent.homePosition, agent.speed * 1.25, dt, blockedByGateSet);
      if (agent.stateTimer <= 0) {
        this.transitionState(agent, 'idle', stateChanges);
      }
      return;
    }

    if (agent.state === 'coaxed') {
      const target = agent.sanctuaryPosition;
      this.moveGroundToward(agent, target, agent.speed * 1.05, dt, blockedByGateSet);
      const distToSanctuary = Math.hypot(
        agent.position.x - agent.sanctuaryPosition.x,
        agent.position.z - agent.sanctuaryPosition.z
      );
      if (distToSanctuary <= agent.sanctuaryRadius) {
        agent.position.x = agent.sanctuaryPosition.x;
        agent.position.z = agent.sanctuaryPosition.z;
        agent.position.y = this.terrainHeight(agent.position.x, agent.position.z);
        this.transitionState(agent, 'settled', stateChanges);
      }
      return;
    }

    if (agent.state === 'attracted') {
      agent.stateTimer -= dt;
      const target = agent.attractedTarget ?? agent.sanctuaryPosition;
      this.moveGroundToward(agent, target, agent.speed, dt, blockedByGateSet);

      const distToSanctuary = Math.hypot(
        agent.position.x - agent.sanctuaryPosition.x,
        agent.position.z - agent.sanctuaryPosition.z
      );

      if (distToSanctuary <= agent.sanctuaryRadius) {
        if (!agent.requiresCoaxToSettle) {
          agent.position.x = agent.sanctuaryPosition.x;
          agent.position.z = agent.sanctuaryPosition.z;
          agent.position.y = this.terrainHeight(agent.position.x, agent.position.z);
          this.transitionState(agent, 'settled', stateChanges);
          return;
        }
        // Skittish agent waits in alert near sanctuary until companion presents treats
        this.transitionState(agent, 'alert', stateChanges);
        agent.stateTimer = 2.0;
        return;
      }

      if (agent.stateTimer <= 0) {
        this.transitionState(agent, 'alert', stateChanges);
        agent.stateTimer = 1.2;
      }
      return;
    }

    // Idle state: keep grounded
    agent.position.y = this.terrainHeight(agent.position.x, agent.position.z);
  }

  private moveGroundToward(
    agent: InternalFaunaAgent,
    target: THREE.Vector3,
    speed: number,
    dt: number,
    blockedByGateSet: Set<string>
  ): void {
    const dx = target.x - agent.position.x;
    const dz = target.z - agent.position.z;
    const horizDist = Math.hypot(dx, dz);
    if (horizDist <= 1e-4) {
      agent.position.y = this.terrainHeight(agent.position.x, agent.position.z);
      return;
    }

    agent.yawRad = Math.atan2(dx, dz);

    const maxStep = Math.min(horizDist, speed * dt);
    const inv = 1 / horizDist;
    let nextX = agent.position.x + dx * inv * maxStep;
    let nextZ = agent.position.z + dz * inv * maxStep;

    // Clamp against walk bounds
    if (this.walkBounds) {
      nextX = THREE.MathUtils.clamp(nextX, this.walkBounds.minX, this.walkBounds.maxX);
      nextZ = THREE.MathUtils.clamp(nextZ, this.walkBounds.minZ, this.walkBounds.maxZ);
    } else if (this.boundsRadius !== undefined) {
      const r = Math.hypot(nextX, nextZ);
      if (r > this.boundsRadius && r > 1e-5) {
        const s = this.boundsRadius / r;
        nextX *= s;
        nextZ *= s;
      }
    }

    // Gate barrier collision check (prevents clipping through closed gates)
    for (const gate of this.gates.values()) {
      if (gate.isOpen) continue;

      const minX = gate.center.x - gate.halfWidth - agent.collisionRadius;
      const maxX = gate.center.x + gate.halfWidth + agent.collisionRadius;
      const minZ = gate.center.z - gate.halfDepth - agent.collisionRadius;
      const maxZ = gate.center.z + gate.halfDepth + agent.collisionRadius;

      const crossesGateZ =
        (agent.position.z >= maxZ && nextZ < maxZ) ||
        (agent.position.z <= minZ && nextZ > minZ);
      const insideX = nextX >= minX && nextX <= maxX;
      const insideZ = nextZ >= minZ && nextZ <= maxZ;

      if ((insideX && insideZ) || (insideX && crossesGateZ)) {
        // Resolve along minimum penetration axis (preferring keeping agent on its original side of Z)
        if (agent.position.z >= gate.center.z) {
          nextZ = Math.max(nextZ, maxZ + 0.02);
        } else {
          nextZ = Math.min(nextZ, minZ - 0.02);
        }
        agent.blockedByGateId = gate.id;
        blockedByGateSet.add(gate.id);
      }
    }

    agent.position.set(nextX, this.terrainHeight(nextX, nextZ), nextZ);
  }

  private syncObjectTransform(agent: InternalFaunaAgent): void {
    if (!agent.object) return;
    _moveVec.copy(agent.position);

    let bobY = 0;
    if (agent.state === 'attracted' || agent.state === 'coaxed') {
      bobY = Math.abs(Math.sin(this.elapsedSec * 9.5 + agent.bobPhase)) * 0.08;
    } else if (agent.state === 'alert') {
      bobY = Math.abs(Math.sin(this.elapsedSec * 6.0 + agent.bobPhase)) * 0.05;
    } else if (agent.state === 'settled' && agent.behavior === 'herd') {
      bobY = Math.sin(this.elapsedSec * 2.2 + agent.bobPhase) * 0.015;
    }

    agent.object.position.set(_moveVec.x, _moveVec.y + agent.visualYOffset + bobY, _moveVec.z);
    agent.object.rotation.y = agent.yawRad;
  }
}

export { FaunaAgentController as FaunaHerdingEngine };
