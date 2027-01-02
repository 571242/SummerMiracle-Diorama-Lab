import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  FaunaAgentController,
  FaunaHerdingEngine,
  SonarWaveEmitter
} from '../src/engine/coop-mechanics';
import { FaunaAgentController as DirectFaunaController } from '../src/engine/fauna-herding';

describe('FaunaAgentController (src/engine/fauna-herding.ts)', () => {
  it('is re-exported from src/engine/coop-mechanics.ts alongside FaunaHerdingEngine alias', () => {
    expect(FaunaAgentController).toBe(DirectFaunaController);
    expect(FaunaHerdingEngine).toBe(DirectFaunaController);
  });

  it('attracts matching pitch-band fauna via SonarWaveEmitter while ignoring mismatched pitches', () => {
    const sonar = new SonarWaveEmitter();
    const ctrl = new FaunaAgentController({
      terrainHeight: (_x, z) => (z < 0 ? 1.5 : 0),
      walkBounds: { minX: -12, maxX: 12, minZ: -12, maxZ: 12 }
    });

    ctrl.addAgent({
      id: 'orange_cat',
      species: 'cat',
      preferredPitch: 'low',
      homePosition: new THREE.Vector3(0, 0, 8),
      sanctuaryPosition: new THREE.Vector3(0, 0, 2),
      sanctuaryRadius: 1.2,
      speed: 3.0
    });

    // Wrong pitch ('high') should only alert briefly, not attract or settle
    sonar.emit({
      origin: new THREE.Vector3(0, 1.5, 2),
      direction: new THREE.Vector3(0, 0, 1),
      halfAngleRad: Math.PI,
      speed: 20,
      maxRadius: 15,
      pitchBand: 'high'
    });
    for (let i = 0; i < 30; i++) {
      ctrl.stepWithSonar(1 / 30, sonar);
    }
    expect(ctrl.getAgentState('orange_cat')).toBe('alert');

    // Matching pitch ('low') attracts cat into sanctuary and settles it
    sonar.emit({
      origin: new THREE.Vector3(0, 1.5, 2),
      direction: new THREE.Vector3(0, 0, 1),
      halfAngleRad: Math.PI,
      speed: 20,
      maxRadius: 15,
      pitchBand: 'low'
    });
    for (let i = 0; i < 90; i++) {
      ctrl.stepWithSonar(1 / 30, sonar);
    }
    expect(ctrl.getAgentState('orange_cat')).toBe('settled');
    const pos = ctrl.getAgentPosition('orange_cat')!;
    expect(pos.z).toBeCloseTo(2, 1);
  });

  it('blocks ground fauna at closed gates without clipping and lets them pass once opened', () => {
    const sonar = new SonarWaveEmitter();
    const ctrl = new FaunaAgentController({
      terrainHeight: () => 0,
      walkBounds: { minX: -10, maxX: 10, minZ: -10, maxZ: 15 }
    });

    ctrl.addGate({
      id: 'trellis_gate',
      center: new THREE.Vector3(0, 0, 5),
      halfWidth: 6,
      halfDepth: 0.4,
      isOpen: false
    });

    ctrl.addAgent({
      id: 'tuxedo_cat',
      species: 'cat',
      preferredPitch: 'low',
      homePosition: new THREE.Vector3(0, 0, 9),
      sanctuaryPosition: new THREE.Vector3(0, 0, 1),
      sanctuaryRadius: 1.2,
      speed: 3.5
    });

    sonar.emit({
      origin: new THREE.Vector3(0, 1.5, 1),
      direction: new THREE.Vector3(0, 0, 1),
      halfAngleRad: Math.PI,
      speed: 24,
      maxRadius: 20,
      pitchBand: 'low'
    });

    let blockedFrames = 0;
    for (let i = 0; i < 90; i++) {
      const { faunaResult } = ctrl.stepWithSonar(1 / 30, sonar);
      if (faunaResult.blockedByGateIds.includes('trellis_gate')) {
        blockedFrames++;
      }
    }

    expect(blockedFrames).toBeGreaterThan(0);
    expect(ctrl.getAgentPosition('tuxedo_cat')!.z).toBeGreaterThan(5.3);
    expect(ctrl.getAgentState('tuxedo_cat')).not.toBe('settled');

    // Open gate and chime again -> cat crosses cleanly and settles
    ctrl.setGateOpen('trellis_gate', true);
    sonar.emit({
      origin: new THREE.Vector3(0, 1.5, 1),
      direction: new THREE.Vector3(0, 0, 1),
      halfAngleRad: Math.PI,
      speed: 24,
      maxRadius: 20,
      pitchBand: 'low'
    });
    for (let i = 0; i < 120; i++) {
      ctrl.stepWithSonar(1 / 30, sonar);
    }

    expect(ctrl.getAgentState('tuxedo_cat')).toBe('settled');
    expect(ctrl.getAgentPosition('tuxedo_cat')!.z).toBeCloseTo(1, 1);
  });

  it('requires active companion treat lure to coax and settle skittish fauna', () => {
    const sonar = new SonarWaveEmitter();
    const ctrl = new FaunaAgentController({
      terrainHeight: (_x, z) => Math.max(0, -z * 0.1),
      walkBounds: { minX: -10, maxX: 10, minZ: -10, maxZ: 10 }
    });

    ctrl.addTreatLure({
      id: 'treat_pad',
      position: new THREE.Vector3(0, 0, 0),
      radius: 8,
      active: false,
      targetAgentIds: ['lop_bunny']
    });

    ctrl.addAgent({
      id: 'lop_bunny',
      species: 'bunny',
      preferredPitch: 'mid',
      homePosition: new THREE.Vector3(-4, 0, -2),
      sanctuaryPosition: new THREE.Vector3(0, 0, 0),
      sanctuaryRadius: 1.2,
      requiresCoaxToSettle: true,
      speed: 3.0
    });

    // Chime without active treat lure brings bunny near sanctuary but does not settle it
    sonar.emit({
      origin: new THREE.Vector3(0, 1.5, 0),
      direction: new THREE.Vector3(-1, 0, 0),
      halfAngleRad: Math.PI,
      speed: 20,
      maxRadius: 15,
      pitchBand: 'mid'
    });
    for (let i = 0; i < 90; i++) {
      ctrl.stepWithSonar(1 / 30, sonar);
    }
    expect(ctrl.getAgentState('lop_bunny')).not.toBe('settled');

    // Companion activates treat lure -> bunny enters coaxed and settles
    ctrl.setTreatLureActive('treat_pad', true);
    let sawCoaxed = false;
    for (let i = 0; i < 60; i++) {
      const res = ctrl.step(1 / 30);
      if (res.stateChanges.some((c) => c.nextState === 'coaxed') || ctrl.getAgentState('lop_bunny') === 'coaxed') {
        sawCoaxed = true;
      }
    }
    expect(sawCoaxed).toBe(true);
    expect(ctrl.getAgentState('lop_bunny')).toBe('settled');
  });

  it('flushes perched birds on high pitch, drops keepsake once, and swoops to new perch', () => {
    const sonar = new SonarWaveEmitter();
    const ctrl = new FaunaAgentController({ terrainHeight: () => 2.0 });

    ctrl.addAgent({
      id: 'seagull_1',
      species: 'bird',
      behavior: 'perch_flush',
      preferredPitch: 'high',
      homePosition: new THREE.Vector3(-4, 2, -14),
      sanctuaryPosition: new THREE.Vector3(-8, 4, -20),
      perchTargetPosition: new THREE.Vector3(-8, 4, -20),
      keepsakeDropId: 'ks_bell',
      keepsakeDropPosition: new THREE.Vector3(-3.8, 2, -13.5),
      speed: 6.5
    });

    sonar.emit({
      origin: new THREE.Vector3(0, 3.5, -12),
      direction: new THREE.Vector3(-1, 0, -1),
      halfAngleRad: Math.PI,
      speed: 22,
      maxRadius: 20,
      pitchBand: 'high'
    });

    let totalDrops = 0;
    let sawStartled = false;
    for (let i = 0; i < 90; i++) {
      const { faunaResult } = ctrl.stepWithSonar(1 / 30, sonar);
      totalDrops += faunaResult.keepsakeDrops.length;
      if (ctrl.getAgentState('seagull_1') === 'startled') {
        sawStartled = true;
      }
    }

    expect(sawStartled).toBe(true);
    expect(totalDrops).toBe(1);
    expect(ctrl.getDroppedKeepsakes()).toHaveLength(1);
    expect(ctrl.getDroppedKeepsakes()[0].keepsakeId).toBe('ks_bell');
    expect(ctrl.getAgentState('seagull_1')).toBe('settled');
    const pos = ctrl.getAgentPosition('seagull_1')!;
    expect(pos.x).toBeCloseTo(-8, 1);
    expect(pos.y).toBeCloseTo(4, 1);
    expect(pos.z).toBeCloseTo(-20, 1);
  });

  it('produces bit-for-bit identical results across deterministic fixed-dt runs', () => {
    const runOnce = () => {
      const sonar = new SonarWaveEmitter();
      const ctrl = new FaunaAgentController({
        terrainHeight: (_x, z) => (z < -2 ? 1.0 : 0.0),
        walkBounds: { minX: -12, maxX: 12, minZ: -12, maxZ: 12 }
      });
      ctrl.addAgent({
        id: 'cat_a',
        species: 'cat',
        preferredPitch: 'low',
        homePosition: new THREE.Vector3(-3, 0, 7),
        sanctuaryPosition: new THREE.Vector3(1, 0, -4),
        speed: 2.7
      });
      sonar.emit({
        origin: new THREE.Vector3(1, 1.5, -4),
        direction: new THREE.Vector3(0, 0, 1),
        halfAngleRad: Math.PI,
        speed: 16,
        maxRadius: 20,
        pitchBand: 'low'
      });
      for (let i = 0; i < 45; i++) {
        ctrl.stepWithSonar(1 / 60, sonar);
      }
      return ctrl.getAgentSnapshot('cat_a');
    };

    expect(runOnce()).toEqual(runOnce());
  });
});
