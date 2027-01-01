import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { CollisionWorld } from '../src/engine/collision';
import {
  TetherGrappleSolver,
  UpdraftGlideController,
  createMeshOcclusionChecker
} from '../src/engine/coop-mechanics';
import { RaycastHelper } from '../src/engine/input-hooks';

describe('TetherGrappleSolver & UpdraftGlideController (exported via coop-mechanics.ts)', () => {
  it('targets in-cone anchors, respects range, and rejects anchors occluded behind solid walls', () => {
    const raycastHelper = new RaycastHelper();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(6, 5, 0.5), new THREE.MeshBasicMaterial());
    wall.position.set(0, 2, -6);

    const isOccluded = createMeshOcclusionChecker(
      (origin, dir, targets, maxDist) => raycastHelper.raycast(origin, dir, targets ?? [], maxDist),
      [wall]
    );

    const solver = new TetherGrappleSolver();
    solver.addAnchor({
      id: 'occluded_reel',
      kind: 'kite_reel',
      position: new THREE.Vector3(0, 2, -10),
      radius: 1.0
    });
    solver.addAnchor({
      id: 'clear_reel',
      kind: 'kite_reel',
      position: new THREE.Vector3(1.2, 2, -3.5),
      radius: 1.0
    });

    const match = solver.findBestAnchor(new THREE.Vector3(0, 1.65, 0), new THREE.Vector3(0, 0, -1), {
      maxRange: 20,
      halfAngleRad: THREE.MathUtils.degToRad(30),
      isOccluded
    });

    expect(match.occludedIds).toContain('occluded_reel');
    expect(match.anchorId).toBe('clear_reel');
  });

  it('auto-releases an attached tether if line of sight is broken mid-pull', () => {
    const raycastHelper = new RaycastHelper();
    const shutter = new THREE.Mesh(new THREE.BoxGeometry(5, 5, 0.5), new THREE.MeshBasicMaterial());
    shutter.position.set(0, 2, -5);
    shutter.visible = false;

    const isOccluded = createMeshOcclusionChecker(
      (origin, dir, targets, maxDist) => raycastHelper.raycast(origin, dir, targets ?? [], maxDist),
      [shutter]
    );

    const solver = new TetherGrappleSolver();
    solver.addAnchor({
      id: 'cw_1',
      kind: 'counterweight',
      position: new THREE.Vector3(0, 2, -10),
      latchDurationSec: 0
    });

    expect(solver.attach('cw_1')).toBe(true);
    const snap1 = solver.step(0.5, new THREE.Vector3(0, 2, 0), isOccluded);
    expect(snap1.attachedAnchorId).toBe('cw_1');
    expect(snap1.lineOfSightBroken).toBe(false);

    // Close shutter between player and anchor
    shutter.visible = true;
    const snap2 = solver.step(0.1, new THREE.Vector3(0, 2, 0), isOccluded);
    expect(snap2.attachedAnchorId).toBeNull();
    expect(snap2.lineOfSightBroken).toBe(true);
  });

  it('supports counterweight tension decay vs permanent kite-reel latching and wind-deflector angle stepping', () => {
    const solver = new TetherGrappleSolver();
    solver.addAnchor({
      id: 'reel_latch',
      kind: 'kite_reel',
      position: new THREE.Vector3(0, 1, -4),
      latchThreshold: 0.7,
      latchDurationSec: Infinity,
      tensionRate: 2.0
    });
    solver.addAnchor({
      id: 'cw_hold',
      kind: 'counterweight',
      position: new THREE.Vector3(3, 1, -4),
      latchThreshold: 0.7,
      latchDurationSec: 0,
      tensionRate: 2.0,
      decayRate: 2.0
    });
    solver.addAnchor({
      id: 'vane_a',
      kind: 'wind_deflector',
      position: new THREE.Vector3(-3, 1, -4),
      deflectorAnglesDeg: [0, 45, 90, -45],
      initialAngleIndex: 0
    });

    // Pull kite reel to latch threshold -> stays latched after release
    solver.attach('reel_latch');
    solver.step(0.5);
    expect(solver.isAnchorActive('reel_latch')).toBe(true);
    solver.release();
    solver.step(1.0);
    expect(solver.isAnchorActive('reel_latch')).toBe(true);

    // Pull counterweight -> active while held, decays after release
    solver.attach('cw_hold');
    solver.step(0.5);
    expect(solver.isAnchorActive('cw_hold')).toBe(true);
    solver.release();
    solver.step(0.5);
    expect(solver.isAnchorActive('cw_hold')).toBe(false);

    // Step wind deflector angles
    expect(solver.getDeflectorAngleDeg('vane_a')).toBe(0);
    expect(solver.stepDeflector('vane_a')).toBe(45);
    expect(solver.stepDeflector('vane_a')).toBe(90);
    expect(solver.stepDeflector('vane_a')).toBe(-45);
  });

  it('syncs CollisionWorld updrafts, chains paired wind deflectors, and triggers safe-ledge retreat when an updraft stops early', () => {
    const collision = new CollisionWorld();
    const solver = new TetherGrappleSolver();
    solver.addAnchor({
      id: 'cw',
      kind: 'counterweight',
      position: new THREE.Vector3(0, 1, 0),
      latchThreshold: 0.6,
      latchDurationSec: 0,
      tensionRate: 3.0,
      decayRate: 3.0
    });
    solver.addAnchor({
      id: 'vane_w',
      kind: 'wind_deflector',
      position: new THREE.Vector3(-4, 1, -6),
      deflectorAnglesDeg: [0, 45],
      initialAngleIndex: 0
    });
    solver.addAnchor({
      id: 'vane_e',
      kind: 'wind_deflector',
      position: new THREE.Vector3(4, 1, -6),
      deflectorAnglesDeg: [0, -45],
      initialAngleIndex: 0
    });

    const controller = new UpdraftGlideController({ collision });
    controller.addColumn({
      id: 'col_cw',
      position: new THREE.Vector3(0, 0, -4),
      size: [3, 6, 3],
      requiredAnchorIds: ['cw'],
      minTension: 0.6
    });
    controller.addColumn({
      id: 'col_relay',
      position: new THREE.Vector3(0, 2, -10),
      size: [3, 6, 3],
      requiredDeflectorAngles: [
        { anchorId: 'vane_w', targetAngleDeg: 45 },
        { anchorId: 'vane_e', targetAngleDeg: -45 }
      ]
    });

    // Initially inactive in CollisionWorld
    controller.step(0.1, solver);
    expect(controller.isColumnActive('col_cw')).toBe(false);
    expect(collision.sampleUpdraft(0, 2, -4).active).toBe(false);

    // Pull counterweight -> activates col_cw in CollisionWorld
    solver.attach('cw');
    solver.step(0.4);
    controller.step(0.05, solver);
    expect(controller.isColumnActive('col_cw')).toBe(true);
    expect(collision.sampleUpdraft(0, 2, -4).active).toBe(true);

    // Start companion glide across chasm, then release counterweight early -> safe retreat
    const onRetreat = vi.fn();
    const onRetreatLanded = vi.fn();
    const onComplete = vi.fn();
    const safeLedge = new THREE.Vector3(-4, 3, -4);

    const started = controller.startGlide(
      {
        id: 'test_glide',
        requiredColumnIds: ['col_cw'],
        waypoints: [
          new THREE.Vector3(-2, 3, -4),
          new THREE.Vector3(0, 5.5, -4),
          new THREE.Vector3(6, 3, -4)
        ],
        safeLedgePosition: safeLedge,
        speedMps: 4.0,
        onComplete,
        onRetreat,
        onRetreatLanded
      },
      new THREE.Vector3(-3, 3, -4)
    );
    expect(started).toBe(true);

    // Advance mid-flight
    for (let i = 0; i < 6; i++) {
      solver.step(0.1);
      controller.step(0.1, solver);
    }
    expect(controller.getGlideState()).toBe('gliding');

    // Release counterweight early -> updraft drops -> retreat triggers and lands safely
    solver.release();
    for (let i = 0; i < 25; i++) {
      solver.step(0.1);
      controller.step(0.1, solver);
    }
    expect(onRetreat).toHaveBeenCalledTimes(1);
    expect(onRetreatLanded).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
    expect(controller.getGlideState()).toBe('idle');
    expect(controller.getCompanionPosition().distanceTo(safeLedge)).toBeLessThan(0.1);

    // Align paired wind deflectors -> activates chained thermal relay column
    solver.stepDeflector('vane_w');
    controller.step(0.05, solver);
    expect(controller.isColumnActive('col_relay')).toBe(false);
    solver.stepDeflector('vane_e');
    controller.step(0.05, solver);
    expect(controller.isColumnActive('col_relay')).toBe(true);
    expect(collision.sampleUpdraft(0, 4, -10).active).toBe(true);

    controller.dispose();
  });
});
