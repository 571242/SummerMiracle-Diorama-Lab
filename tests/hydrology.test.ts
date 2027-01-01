import { describe, expect, it } from 'vitest';
import {
  canOpenMiterGate,
  computeHeadDifference,
  createBuoyantBodyState,
  createHydrologyChamber,
  isMiterGatePressureLocked,
  stepBuoyantBody
} from '../src/engine/hydrology';

describe('Hydrology Engine Helper (src/engine/hydrology.ts)', () => {
  describe('Head difference & miter-gate hydrostatic lock checks', () => {
    it('computes head difference and enforces miter-gate pressure lock tolerance', () => {
      expect(computeHeadDifference(0.2, 3.0)).toBeCloseTo(2.8, 6);
      expect(computeHeadDifference(3.0, 2.94)).toBeCloseTo(0.06, 6);

      // Large head difference locks the V-shaped miter gate in compression
      expect(canOpenMiterGate(0.2, 3.0, 0.08)).toBe(false);
      expect(isMiterGatePressureLocked(0.2, 3.0, 0.08)).toBe(true);

      // Within tolerance unlocks the miter gate
      expect(canOpenMiterGate(2.95, 3.0, 0.08)).toBe(true);
      expect(isMiterGatePressureLocked(2.95, 3.0, 0.08)).toBe(false);

      // Exact boundary check
      expect(canOpenMiterGate(2.92, 3.0, 0.08 + 1e-9)).toBe(true);
      expect(canOpenMiterGate(2.91, 3.0, 0.08)).toBe(false);
    });
  });

  describe('Single-chamber lock equalization cycle', () => {
    it('prevents filling while downstream gate is open, then equalizes and unlocks upstream miter gate once sealed', () => {
      const chamber = createHydrologyChamber({
        lowerHeadM: 0.2,
        upperHeadM: 3.0,
        equalizationToleranceM: 0.08,
        fillRateMPerSec: 1.0
      });

      const initial = chamber.getState();
      expect(initial.waterHeadM).toBeCloseTo(0.2, 5);
      expect(initial.downstreamGateOpen).toBe(true);
      expect(initial.upstreamGateOpen).toBe(false);
      expect(initial.upstreamGateLocked).toBe(true);

      // Attempting to open upstream miter gate under 2.8m head pressure must fail
      const earlyAttempt = chamber.trySetUpstreamGate(true);
      expect(earlyAttempt.ok).toBe(false);
      expect(earlyAttempt.reason).toBe('pressure_locked');
      expect(earlyAttempt.headDifferenceM).toBeCloseTo(2.8, 4);

      // Opening upstream sluice while downstream gate is still open cannot raise chamber head
      chamber.setUpstreamSluice(true);
      for (let i = 0; i < 60; i++) {
        chamber.step(1 / 60);
      }
      expect(chamber.getState().waterHeadM).toBeCloseTo(0.2, 4);
      expect(chamber.getState().turbulence).toBeGreaterThan(0);

      // Seal downstream miter gate -> water now fills chamber deterministically to upperHeadM
      const closeDown = chamber.trySetDownstreamGate(false);
      expect(closeDown.ok).toBe(true);
      expect(closeDown.open).toBe(false);

      let prevHead = chamber.getState().waterHeadM;
      for (let i = 0; i < 360; i++) {
        const s = chamber.step(1 / 60);
        expect(s.waterHeadM).toBeGreaterThanOrEqual(prevHead - 1e-6);
        prevHead = s.waterHeadM;
      }

      const filled = chamber.getState();
      expect(filled.waterHeadM).toBeCloseTo(3.0, 3);
      expect(filled.equalizedToUpper).toBe(true);
      expect(filled.upstreamGateLocked).toBe(false);
      expect(filled.downstreamGateLocked).toBe(true);

      // Downstream miter gate is now pressure-locked while chamber is full
      const badDownAttempt = chamber.trySetDownstreamGate(true);
      expect(badDownAttempt.ok).toBe(false);
      expect(badDownAttempt.reason).toBe('pressure_locked');

      // Upstream miter gate now swings open cleanly
      const openUp = chamber.trySetUpstreamGate(true);
      expect(openUp.ok).toBe(true);
      expect(openUp.open).toBe(true);
      expect(chamber.getState().upstreamGateOpen).toBe(true);
    });

    it('drains back to lowerHeadM when sealed and downstream sluice opens', () => {
      const chamber = createHydrologyChamber({
        lowerHeadM: 0.0,
        upperHeadM: 2.5,
        initialHeadM: 2.5,
        initialDownstreamOpen: false,
        initialUpstreamOpen: false,
        drainRateMPerSec: 1.1
      });

      expect(chamber.getState().downstreamGateLocked).toBe(true);
      chamber.setDownstreamSluice(true);
      for (let i = 0; i < 300; i++) {
        chamber.step(1 / 60);
      }

      const drained = chamber.getState();
      expect(drained.waterHeadM).toBeCloseTo(0.0, 3);
      expect(drained.equalizedToLower).toBe(true);
      expect(drained.downstreamGateLocked).toBe(false);
      expect(chamber.trySetDownstreamGate(true).ok).toBe(true);
    });
  });

  describe('Spring-damped boat buoyancy (stepBuoyantBody)', () => {
    it('converges smoothly to calm water surface minus draft and stays bounded under surge turbulence', () => {
      let body = createBuoyantBodyState(0.5);
      const draft = 0.08;

      // Calm water at Y = 0.2 -> should settle near 0.12
      for (let i = 0; i < 240; i++) {
        body = stepBuoyantBody(
          body,
          { waterHeightM: 0.2, turbulence: 0, timeSec: i / 60 },
          1 / 60,
          { draftOffsetM: draft }
        );
      }
      expect(Math.abs(body.y - (0.2 - draft))).toBeLessThan(0.05);
      expect(Number.isFinite(body.pitch)).toBe(true);
      expect(Number.isFinite(body.roll)).toBe(true);

      // Rising lock water with heavy turbulence -> stays bounded and lifts with water
      let maxPitchObserved = 0;
      let maxRollObserved = 0;
      for (let i = 0; i < 300; i++) {
        const waterY = 0.2 + (2.8 * i) / 299;
        body = stepBuoyantBody(
          body,
          {
            waterHeightM: waterY,
            turbulence: 0.9,
            waveSlopeX: 0.04,
            waveSlopeZ: -0.03,
            forwardSpeed: 2.2,
            turnRate: 0.5,
            timeSec: i / 60
          },
          1 / 60,
          { draftOffsetM: draft, maxPitchRad: 0.24, maxRollRad: 0.26 }
        );
        maxPitchObserved = Math.max(maxPitchObserved, Math.abs(body.pitch));
        maxRollObserved = Math.max(maxRollObserved, Math.abs(body.roll));
        expect(Number.isFinite(body.y)).toBe(true);
        expect(Math.abs(body.y - (waterY - draft))).toBeLessThanOrEqual(0.66);
      }

      expect(body.y).toBeGreaterThan(2.5);
      expect(maxPitchObserved).toBeGreaterThan(0.01);
      expect(maxPitchObserved).toBeLessThanOrEqual(0.24);
      expect(maxRollObserved).toBeGreaterThan(0.01);
      expect(maxRollObserved).toBeLessThanOrEqual(0.26);
    });

    it('is deterministic and resists NaN on extreme dt values', () => {
      const start = createBuoyantBodyState(0.12);
      const sample = { waterHeightM: 1.5, turbulence: 0.6, timeSec: 1.25, forwardSpeed: 1.8 };
      const a = stepBuoyantBody(start, sample, 0.25);
      const b = stepBuoyantBody(start, sample, 0.25);
      expect(a).toEqual(b);
      expect(Number.isFinite(a.y)).toBe(true);
      expect(Number.isFinite(a.vy)).toBe(true);
      expect(Number.isFinite(a.pitch)).toBe(true);
      expect(Number.isFinite(a.roll)).toBe(true);
    });
  });
});
