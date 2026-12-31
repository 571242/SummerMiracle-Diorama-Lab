/**
 * Deterministic, WebGL-free hydrology helper for canal locks, miter gates,
 * and spring-damped buoyant watercraft.
 *
 * Physics references:
 * - Miter gates point upstream in a V so hydrostatic head difference presses
 *   the leaves tightly together in compression; a gate cannot swing open until
 *   the head difference across it is within `equalizationToleranceM`.
 * - Chamber equalization integrates water height via Torricelli-like sqrt head
 *   flow when both miter gates are sealed and a sluice valve is open.
 */

export type MiterGateId = 'downstream' | 'upstream';

export interface HydrologyChamberConfig {
  /** Downstream basin water elevation (meters). */
  lowerHeadM: number;
  /** Upstream basin water elevation (meters). */
  upperHeadM: number;
  /** Starting chamber water elevation (defaults to lowerHeadM). */
  initialHeadM?: number;
  /** Maximum allowable head difference to unlock a miter gate (meters, default 0.08). */
  equalizationToleranceM?: number;
  /** Peak vertical fill speed when upstream sluice is fully open (m/s, default 0.95). */
  fillRateMPerSec?: number;
  /** Peak vertical drain speed when downstream sluice is fully open (m/s, default fillRateMPerSec). */
  drainRateMPerSec?: number;
  /** Initial downstream miter gate open state (default true if starting equalized to lower). */
  initialDownstreamOpen?: boolean;
  /** Initial upstream miter gate open state (default false). */
  initialUpstreamOpen?: boolean;
}

export interface HydrologyChamberState {
  waterHeadM: number;
  lowerHeadM: number;
  upperHeadM: number;
  equalizationToleranceM: number;
  downstreamGateOpen: boolean;
  upstreamGateOpen: boolean;
  downstreamGateLocked: boolean;
  upstreamGateLocked: boolean;
  upstreamSluiceOpen: boolean;
  downstreamSluiceOpen: boolean;
  /** Signed vertical water velocity (m/s): >0 filling, <0 draining. */
  flowRateMPerSec: number;
  /** Normalized surge turbulence in [0, 1] for boat agitation and foam VFX. */
  turbulence: number;
  equalizedToUpper: boolean;
  equalizedToLower: boolean;
}

export interface HydrologyChamberStepInput {
  upstreamSluiceOpen?: boolean;
  downstreamSluiceOpen?: boolean;
}

export interface MiterGateAttemptResult {
  ok: boolean;
  gate: MiterGateId;
  open: boolean;
  reason?: 'pressure_locked';
  headDifferenceM: number;
}

export interface HydrologyChamberController {
  getState: () => HydrologyChamberState;
  step: (dt: number, input?: HydrologyChamberStepInput) => HydrologyChamberState;
  setUpstreamSluice: (open: boolean) => void;
  setDownstreamSluice: (open: boolean) => void;
  trySetDownstreamGate: (open: boolean) => MiterGateAttemptResult;
  trySetUpstreamGate: (open: boolean) => MiterGateAttemptResult;
  reset: () => void;
}

export interface BuoyantBodyConfig {
  /** Vertical restoring spring stiffness (1/s^2, default 16.0). */
  buoyancyStiffness?: number;
  /** Vertical velocity damping coefficient (1/s, default 5.8). */
  verticalDamping?: number;
  /** Pitch restoring spring stiffness (1/s^2, default 10.0). */
  pitchStiffness?: number;
  /** Pitch angular damping (1/s, default 4.2). */
  pitchDamping?: number;
  /** Roll restoring spring stiffness (1/s^2, default 12.0). */
  rollStiffness?: number;
  /** Roll angular damping (1/s, default 4.6). */
  rollDamping?: number;
  /** Hull draft below water surface in meters (default 0.08). */
  draftOffsetM?: number;
  /** Maximum heave offset from water surface to bound impulses (default 0.65). */
  maxHeaveOffsetM?: number;
  /** Maximum pitch magnitude in radians (default 0.24). */
  maxPitchRad?: number;
  /** Maximum roll magnitude in radians (default 0.26). */
  maxRollRad?: number;
}

export interface BuoyantBodyState {
  y: number;
  vy: number;
  pitch: number;
  pitchVel: number;
  roll: number;
  rollVel: number;
}

export interface BuoyantSampleInput {
  /** Local water surface elevation in meters. */
  waterHeightM: number;
  /** Optional lateral water slope influencing roll (radians). */
  waveSlopeX?: number;
  /** Optional longitudinal water slope influencing pitch (radians). */
  waveSlopeZ?: number;
  /** Normalized water agitation / sluice surge in [0, 1]. */
  turbulence?: number;
  /** Elapsed time in seconds for deterministic gentle wave excitation. */
  timeSec?: number;
  /** Forward speed in m/s (adds subtle bow rise). */
  forwardSpeed?: number;
  /** Turn rate in rad/s (adds subtle banking roll). */
  turnRate?: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function finiteOr(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

/**
 * Returns the absolute hydrostatic head difference (in meters) between two water levels.
 */
export function computeHeadDifference(headA: number, headB: number): number {
  if (!Number.isFinite(headA) || !Number.isFinite(headB)) {
    return Infinity;
  }
  return Math.abs(headA - headB);
}

/**
 * Returns true if a miter gate can swing open because the head difference across its
 * leaves is within `toleranceM`.
 */
export function canOpenMiterGate(headA: number, headB: number, toleranceM = 0.08): boolean {
  const safeTol = Math.max(0, finiteOr(toleranceM, 0.08));
  return computeHeadDifference(headA, headB) <= safeTol;
}

/**
 * Returns true when water pressure locks a miter gate closed due to unequal water heads.
 */
export function isMiterGatePressureLocked(headA: number, headB: number, toleranceM = 0.08): boolean {
  return !canOpenMiterGate(headA, headB, toleranceM);
}

/**
 * Creates a deterministic single-chamber canal lock hydrology controller.
 */
export function createHydrologyChamber(config: HydrologyChamberConfig): HydrologyChamberController {
  const lowerHeadM = finiteOr(config.lowerHeadM, 0);
  const upperHeadM = Math.max(lowerHeadM + 0.05, finiteOr(config.upperHeadM, lowerHeadM + 3.0));
  const spanM = upperHeadM - lowerHeadM;
  const toleranceM = Math.max(0.005, finiteOr(config.equalizationToleranceM, 0.08));
  const fillRate = Math.max(0.05, finiteOr(config.fillRateMPerSec, 0.95));
  const drainRate = Math.max(0.05, finiteOr(config.drainRateMPerSec, fillRate));

  const startHead = clamp(finiteOr(config.initialHeadM, lowerHeadM), lowerHeadM, upperHeadM);
  const defaultDownOpen =
    config.initialDownstreamOpen ?? canOpenMiterGate(lowerHeadM, startHead, toleranceM);
  const defaultUpOpen =
    config.initialUpstreamOpen ??
    (!defaultDownOpen && canOpenMiterGate(startHead, upperHeadM, toleranceM));

  let waterHeadM = startHead;
  let downstreamGateOpen = defaultDownOpen && canOpenMiterGate(lowerHeadM, startHead, toleranceM);
  let upstreamGateOpen =
    !downstreamGateOpen && defaultUpOpen && canOpenMiterGate(startHead, upperHeadM, toleranceM);
  let upstreamSluiceOpen = false;
  let downstreamSluiceOpen = false;
  let flowRateMPerSec = 0;
  let turbulence = 0;

  const snapshot = (): HydrologyChamberState => {
    const equalizedToLower = canOpenMiterGate(lowerHeadM, waterHeadM, toleranceM);
    const equalizedToUpper = canOpenMiterGate(waterHeadM, upperHeadM, toleranceM);
    return {
      waterHeadM,
      lowerHeadM,
      upperHeadM,
      equalizationToleranceM: toleranceM,
      downstreamGateOpen,
      upstreamGateOpen,
      downstreamGateLocked: !equalizedToLower,
      upstreamGateLocked: !equalizedToUpper,
      upstreamSluiceOpen,
      downstreamSluiceOpen,
      flowRateMPerSec,
      turbulence,
      equalizedToUpper,
      equalizedToLower
    };
  };

  const trySetDownstreamGate = (open: boolean): MiterGateAttemptResult => {
    const diff = computeHeadDifference(lowerHeadM, waterHeadM);
    if (!open) {
      downstreamGateOpen = false;
      return { ok: true, gate: 'downstream', open: false, headDifferenceM: diff };
    }
    if (!canOpenMiterGate(lowerHeadM, waterHeadM, toleranceM)) {
      return {
        ok: false,
        gate: 'downstream',
        open: downstreamGateOpen,
        reason: 'pressure_locked',
        headDifferenceM: diff
      };
    }
    downstreamGateOpen = true;
    return { ok: true, gate: 'downstream', open: true, headDifferenceM: diff };
  };

  const trySetUpstreamGate = (open: boolean): MiterGateAttemptResult => {
    const diff = computeHeadDifference(waterHeadM, upperHeadM);
    if (!open) {
      upstreamGateOpen = false;
      return { ok: true, gate: 'upstream', open: false, headDifferenceM: diff };
    }
    if (!canOpenMiterGate(waterHeadM, upperHeadM, toleranceM)) {
      return {
        ok: false,
        gate: 'upstream',
        open: upstreamGateOpen,
        reason: 'pressure_locked',
        headDifferenceM: diff
      };
    }
    upstreamGateOpen = true;
    return { ok: true, gate: 'upstream', open: true, headDifferenceM: diff };
  };

  const step = (dt: number, input?: HydrologyChamberStepInput): HydrologyChamberState => {
    if (input?.upstreamSluiceOpen !== undefined) {
      upstreamSluiceOpen = input.upstreamSluiceOpen;
    }
    if (input?.downstreamSluiceOpen !== undefined) {
      downstreamSluiceOpen = input.downstreamSluiceOpen;
    }

    const safeDt = clamp(dt, 0, 0.25);
    if (safeDt <= 0) {
      return snapshot();
    }

    // Sub-step integration for deterministic convergence regardless of frame rate
    const subSteps = Math.max(1, Math.ceil(safeDt / (1 / 60)));
    const subDt = safeDt / subSteps;

    let lastFlow = 0;
    let lastTurb = 0;

    for (let i = 0; i < subSteps; i++) {
      if (downstreamGateOpen && !upstreamGateOpen) {
        // Hydraulically coupled to the lower basin: chamber cannot hold elevated water
        const diff = lowerHeadM - waterHeadM;
        if (Math.abs(diff) <= 1e-4) {
          waterHeadM = lowerHeadM;
          lastFlow = 0;
        } else {
          const stepDelta = Math.sign(diff) * Math.min(Math.abs(diff), drainRate * 1.4 * subDt);
          waterHeadM += stepDelta;
          lastFlow = stepDelta / subDt;
        }
        // If upstream sluice is opened while downstream gate is open, water rushes straight through
        lastTurb = upstreamSluiceOpen ? 0.55 : Math.min(0.35, Math.abs(lastFlow) / drainRate);
      } else if (upstreamGateOpen && !downstreamGateOpen) {
        // Hydraulically coupled to the upper basin
        const diff = upperHeadM - waterHeadM;
        if (Math.abs(diff) <= 1e-4) {
          waterHeadM = upperHeadM;
          lastFlow = 0;
        } else {
          const stepDelta = Math.sign(diff) * Math.min(Math.abs(diff), fillRate * 1.4 * subDt);
          waterHeadM += stepDelta;
          lastFlow = stepDelta / subDt;
        }
        lastTurb = downstreamSluiceOpen ? 0.55 : Math.min(0.35, Math.abs(lastFlow) / fillRate);
      } else if (!downstreamGateOpen && !upstreamGateOpen) {
        // Sealed chamber: sluices drive Torricelli-like head equalization
        let inflow = 0;
        let outflow = 0;

        if (upstreamSluiceOpen) {
          const upperDiff = Math.max(0, upperHeadM - waterHeadM);
          if (upperDiff > 1e-5) {
            const norm = clamp(upperDiff / spanM, 0, 1);
            // Smooth sqrt head curve with minimum floor so convergence completes cleanly
            inflow = fillRate * (0.22 + 0.78 * Math.sqrt(norm));
          }
        }

        if (downstreamSluiceOpen) {
          const lowerDiff = Math.max(0, waterHeadM - lowerHeadM);
          if (lowerDiff > 1e-5) {
            const norm = clamp(lowerDiff / spanM, 0, 1);
            outflow = drainRate * (0.22 + 0.78 * Math.sqrt(norm));
          }
        }

        const netRate = inflow - outflow;
        const nextHead = clamp(waterHeadM + netRate * subDt, lowerHeadM, upperHeadM);
        lastFlow = (nextHead - waterHeadM) / subDt;
        waterHeadM = nextHead;

        // Snap cleanly once within negligible numerical residual
        if (upstreamSluiceOpen && !downstreamSluiceOpen && upperHeadM - waterHeadM < 1e-4) {
          waterHeadM = upperHeadM;
          lastFlow = 0;
        }
        if (downstreamSluiceOpen && !upstreamSluiceOpen && waterHeadM - lowerHeadM < 1e-4) {
          waterHeadM = lowerHeadM;
          lastFlow = 0;
        }

        const maxRate = Math.max(fillRate, drainRate);
        lastTurb = clamp((inflow + outflow) / maxRate, 0, 1);
      }
    }

    flowRateMPerSec = lastFlow;
    turbulence = lastTurb;
    return snapshot();
  };

  return {
    getState: snapshot,
    step,
    setUpstreamSluice(open: boolean) {
      upstreamSluiceOpen = open;
    },
    setDownstreamSluice(open: boolean) {
      downstreamSluiceOpen = open;
    },
    trySetDownstreamGate,
    trySetUpstreamGate,
    reset() {
      waterHeadM = startHead;
      downstreamGateOpen = defaultDownOpen && canOpenMiterGate(lowerHeadM, startHead, toleranceM);
      upstreamGateOpen =
        !downstreamGateOpen && defaultUpOpen && canOpenMiterGate(startHead, upperHeadM, toleranceM);
      upstreamSluiceOpen = false;
      downstreamSluiceOpen = false;
      flowRateMPerSec = 0;
      turbulence = 0;
    }
  };
}

/**
 * Creates an initial calm BuoyantBodyState resting at `initialY`.
 */
export function createBuoyantBodyState(initialY = 0): BuoyantBodyState {
  const safeY = finiteOr(initialY, 0);
  return {
    y: safeY,
    vy: 0,
    pitch: 0,
    pitchVel: 0,
    roll: 0,
    rollVel: 0
  };
}

/**
 * Pure, deterministic spring-damper buoyancy integrator for boats and floating props.
 * Internally sub-steps so heave, pitch, and roll remain unconditionally stable and bounded.
 */
export function stepBuoyantBody(
  state: BuoyantBodyState,
  sample: BuoyantSampleInput,
  dt: number,
  config: BuoyantBodyConfig = {}
): BuoyantBodyState {
  const safeDt = clamp(dt, 0, 0.25);
  const kY = Math.max(1, finiteOr(config.buoyancyStiffness, 16.0));
  const cY = Math.max(0.5, finiteOr(config.verticalDamping, 5.8));
  const kPitch = Math.max(1, finiteOr(config.pitchStiffness, 10.0));
  const cPitch = Math.max(0.5, finiteOr(config.pitchDamping, 4.2));
  const kRoll = Math.max(1, finiteOr(config.rollStiffness, 12.0));
  const cRoll = Math.max(0.5, finiteOr(config.rollDamping, 4.6));
  const draft = finiteOr(config.draftOffsetM, 0.08);
  const maxHeave = Math.max(0.1, finiteOr(config.maxHeaveOffsetM, 0.65));
  const maxPitch = Math.max(0.05, finiteOr(config.maxPitchRad, 0.24));
  const maxRoll = Math.max(0.05, finiteOr(config.maxRollRad, 0.26));

  let y = finiteOr(state.y, finiteOr(sample.waterHeightM, 0) - draft);
  let vy = finiteOr(state.vy, 0);
  let pitch = finiteOr(state.pitch, 0);
  let pitchVel = finiteOr(state.pitchVel, 0);
  let roll = finiteOr(state.roll, 0);
  let rollVel = finiteOr(state.rollVel, 0);

  if (safeDt <= 0) {
    return { y, vy, pitch, pitchVel, roll, rollVel };
  }

  const waterHeightM = finiteOr(sample.waterHeightM, 0);
  const waveSlopeX = finiteOr(sample.waveSlopeX, 0);
  const waveSlopeZ = finiteOr(sample.waveSlopeZ, 0);
  const turb = clamp(finiteOr(sample.turbulence, 0), 0, 1);
  const baseTime = finiteOr(sample.timeSec, 0);
  const forwardSpeed = finiteOr(sample.forwardSpeed, 0);
  const turnRate = finiteOr(sample.turnRate, 0);

  const subSteps = Math.max(1, Math.ceil(safeDt / (1 / 60)));
  const subDt = safeDt / subSteps;

  for (let i = 0; i < subSteps; i++) {
    const t = baseTime + i * subDt;
    const waveAmp = 0.025 + turb * 0.075;
    const waveHeave = Math.sin(t * 2.4) * waveAmp + Math.cos(t * 4.7) * turb * 0.03;
    const targetY = waterHeightM - draft + waveHeave;

    // Heave spring-damper (semi-implicit Euler)
    const ay = kY * (targetY - y) - cY * vy;
    vy = clamp(vy + ay * subDt, -6.0, 6.0);
    y += vy * subDt;
    y = clamp(y, waterHeightM - draft - maxHeave, waterHeightM - draft + maxHeave);

    // Pitch spring-damper (wave slope + turbulence + bow rise with speed)
    const targetPitch = clamp(
      waveSlopeZ +
        Math.sin(t * 2.9 + 0.6) * (0.018 + turb * 0.075) +
        clamp(forwardSpeed * 0.016, -0.06, 0.08),
      -maxPitch,
      maxPitch
    );
    const aPitch = kPitch * (targetPitch - pitch) - cPitch * pitchVel;
    pitchVel = clamp(pitchVel + aPitch * subDt, -3.5, 3.5);
    pitch = clamp(pitch + pitchVel * subDt, -maxPitch, maxPitch);

    // Roll spring-damper (wave slope + turbulence + gentle turn bank)
    const targetRoll = clamp(
      waveSlopeX +
        Math.cos(t * 2.2 + 1.1) * (0.022 + turb * 0.085) -
        clamp(turnRate * 0.06, -0.1, 0.1),
      -maxRoll,
      maxRoll
    );
    const aRoll = kRoll * (targetRoll - roll) - cRoll * rollVel;
    rollVel = clamp(rollVel + aRoll * subDt, -3.5, 3.5);
    roll = clamp(roll + rollVel * subDt, -maxRoll, maxRoll);
  }

  return { y, vy, pitch, pitchVel, roll, rollVel };
}
