import * as THREE from 'three';
import { LOFI_SUMMER_PALETTE, createContactShadowDecal, disposeObjectTree } from './palette';
import type {
  CommandTargetSpec,
  CompanionController,
  CompanionFrameAttachOptions,
  CompanionState,
  DioramaHudBridge,
  MaterialToolkit,
  RuntimeState
} from './types';

function isDescendantOf(obj: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  let curr: THREE.Object3D | null = obj;
  while (curr) {
    if (curr === ancestor) return true;
    curr = curr.parent;
  }
  return false;
}

/**
 * Lightweight registry of commandable 3D co-op targets (`[F]` Point-and-Command).
 * Dioramas register `THREE.Object3D` targets with action labels, arrival points,
 * and safe retreat anchors so `DioramaRuntime` can highlight and resolve aimed targets.
 */
export class CommandTargetRegistry {
  private readonly targets = new Map<string, CommandTargetSpec>();

  public register(spec: CommandTargetSpec): void {
    this.targets.set(spec.id, {
      ...spec,
      position: spec.position.clone(),
      ringPosition: spec.ringPosition ? spec.ringPosition.clone() : undefined,
      arrivalPoint: spec.arrivalPoint ? spec.arrivalPoint.clone() : undefined,
      safeRetreatAnchor: spec.safeRetreatAnchor ? spec.safeRetreatAnchor.clone() : undefined,
      enabled: spec.enabled ?? true
    });
  }

  public unregister(id: string): boolean {
    return this.targets.delete(id);
  }

  public setEnabled(id: string, enabled: boolean): void {
    const existing = this.targets.get(id);
    if (existing) {
      existing.enabled = enabled;
    }
  }

  public get(id: string): CommandTargetSpec | undefined {
    return this.targets.get(id);
  }

  public list(): CommandTargetSpec[] {
    return Array.from(this.targets.values());
  }

  public get size(): number {
    return this.targets.size;
  }

  public clear(): void {
    this.targets.clear();
  }

  public findByObject(hitObject: THREE.Object3D | null): CommandTargetSpec | null {
    if (!hitObject) return null;
    for (const spec of this.targets.values()) {
      if (spec.enabled === false || !spec.object) continue;
      if (isDescendantOf(hitObject, spec.object)) {
        return spec;
      }
    }
    return null;
  }
}

export interface CompanionNavigationOptions {
  /** Multi-tier surface height sampler (returns walkable surface Y reachable from currentY). */
  sampleSurfaceHeight?: (x: number, z: number, currentY: number) => number;
  /** Optional obstacle collision resolver for basic steering around walls/props. */
  resolveObstacle?: (
    prevX: number,
    prevZ: number,
    nextX: number,
    nextZ: number,
    feetY: number
  ) => { x: number; z: number; collided: boolean };
}

/**
 * Stylized 1.58m white-haired AI companion placeholder.
 * Supports follow, lead-to-target, idle-curious, celebrate, wait, and hold (co-op switch) states,
 * multi-tier surface height sampling, basic obstacle steering, and subtle gaze tracking.
 */
export function createCompanionActor(
  materials: MaterialToolkit,
  hud: DioramaHudBridge,
  getTerrainHeight: (x: number, z: number) => number,
  startPos: [number, number, number] = [1.8, 0, -2.2],
  options: CompanionNavigationOptions = {}
): CompanionController {
  const root = new THREE.Group();
  root.position.set(startPos[0], startPos[1], startPos[2]);

  // Grounding contact shadow at companion's feet
  const contactShadow = createContactShadowDecal(0.82, 0.82, { yOffset: 0.015, opacity: 0.34 });
  root.add(contactShadow);

  // Body (stylized 1.58m silhouette)
  const dress = new THREE.Mesh(
    new THREE.ConeGeometry(0.32, 0.92, 10),
    materials.toon(LOFI_SUMMER_PALETTE.wallCream)
  );
  dress.position.y = 0.62;
  dress.castShadow = true;
  root.add(dress);

  const cardigan = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.24, 0.42, 8),
    materials.toon(LOFI_SUMMER_PALETTE.hydrangeaBlue)
  );
  cardigan.position.y = 0.94;
  root.add(cardigan);

  const headGroup = new THREE.Group();
  headGroup.position.y = 1.36;
  root.add(headGroup);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 14, 14),
    materials.toon(0xffe8dc)
  );
  head.castShadow = true;
  headGroup.add(head);

  // Flowing white hair dome + back hair silhouette
  const hairTop = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 14, 12),
    materials.toon(0xfaf8ff)
  );
  hairTop.position.set(0, 0.04, -0.02);
  headGroup.add(hairTop);

  const hairBack = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.24, 0.62, 10),
    materials.toon(0xf5f3fc)
  );
  hairBack.position.set(0, 1.06, -0.14);
  hairBack.rotation.x = 0.08;
  root.add(hairBack);

  // Coral ribbon accent
  const ribbon = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.07, 0.08),
    materials.toon(LOFI_SUMMER_PALETTE.coralSoft)
  );
  ribbon.position.set(0.15, 0.16, -0.06);
  ribbon.rotation.z = -0.3;
  headGroup.add(ribbon);

  // Soft gaze eyes (on +Z local face)
  for (const x of [-0.07, 0.07]) {
    const eye = new THREE.Mesh(
      new THREE.SphereGeometry(0.026, 8, 8),
      materials.toon(LOFI_SUMMER_PALETTE.pencilOutline)
    );
    eye.position.set(x, -0.01, 0.185);
    headGroup.add(eye);
  }

  // Subtle glowing hold-indicator ring at companion's feet when holding a co-op switch/plate
  const holdRing = new THREE.Mesh(
    new THREE.RingGeometry(0.36, 0.48, 20),
    materials.glow(LOFI_SUMMER_PALETTE.lampWarm, 1.1)
  );
  holdRing.rotation.x = -Math.PI / 2;
  holdRing.position.y = 0.04;
  holdRing.visible = false;
  root.add(holdRing);

  let state: CompanionState = 'follow';
  let leadTarget: THREE.Vector3 | null = null;
  let speechTimer = 0;
  let curiousAngle = 0;
  let currentBaseY = startPos[1];
  let attachedFrame: THREE.Object3D | null = null;
  let defaultParent: THREE.Object3D | null = null;
  let frameOptions: CompanionFrameAttachOptions | null = null;
  const lastSafePosition = new THREE.Vector3(startPos[0], startPos[1], startPos[2]);
  let explicitSafeAnchor: THREE.Vector3 | null = null;
  let supportPredicate: (() => boolean) | null = null;
  let supportRetreatSpeech = '呀！脚下支撑消失了，我先退回安全区！';
  const SUPPORT_LOSS_DROP_THRESHOLD_M = 1.2;

  const _tmpVecA = new THREE.Vector3();
  const _tmpVecB = new THREE.Vector3();
  const _tmpVecC = new THREE.Vector3();
  const _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _localPlayerPos = new THREE.Vector3();
  const _localPlayerForward = new THREE.Vector3();

  const sampleHeight = (x: number, z: number, fromY: number): number => {
    if (options.sampleSurfaceHeight) {
      return options.sampleSurfaceHeight(x, z, fromY);
    }
    return getTerrainHeight(x, z);
  };

  const sampleActiveFloorY = (x: number, z: number, fromY: number): number => {
    if (!attachedFrame) {
      return sampleHeight(x, z, fromY);
    }
    if (typeof frameOptions?.localFloorY === 'number') {
      return frameOptions.localFloorY;
    }
    if (typeof frameOptions?.localFloorY === 'function') {
      return frameOptions.localFloorY(x, z, fromY);
    }
    _tmpVecA.set(x, fromY, z);
    attachedFrame.localToWorld(_tmpVecA);
    const worldY = sampleHeight(_tmpVecA.x, _tmpVecA.z, _tmpVecA.y);
    _tmpVecA.y = worldY;
    attachedFrame.worldToLocal(_tmpVecA);
    return _tmpVecA.y;
  };

  const resolveActiveObstacle = (
    prevX: number,
    prevZ: number,
    nextX: number,
    nextZ: number,
    feetY: number
  ): { x: number; z: number; collided: boolean } | null => {
    if (attachedFrame) {
      if (frameOptions?.resolveLocalObstacle) {
        return frameOptions.resolveLocalObstacle(prevX, prevZ, nextX, nextZ, feetY);
      }
      if (frameOptions?.ignoreWorldObstacles || !options.resolveObstacle) {
        return null;
      }
      _tmpVecA.set(prevX, feetY, prevZ);
      attachedFrame.localToWorld(_tmpVecA);
      _tmpVecB.set(nextX, feetY, nextZ);
      attachedFrame.localToWorld(_tmpVecB);
      const worldRes = options.resolveObstacle(_tmpVecA.x, _tmpVecA.z, _tmpVecB.x, _tmpVecB.z, _tmpVecA.y);
      _tmpVecC.set(worldRes.x, _tmpVecA.y, worldRes.z);
      attachedFrame.worldToLocal(_tmpVecC);
      return { x: _tmpVecC.x, z: _tmpVecC.z, collided: worldRes.collided };
    }
    if (!options.resolveObstacle) return null;
    return options.resolveObstacle(prevX, prevZ, nextX, nextZ, feetY);
  };

  const say = (line: string, durationSec = 4.2) => {
    hud.setCompanionSpeech(line);
    speechTimer = durationSec;
  };

  const isAtTarget = (toleranceM = 0.75): boolean => {
    if (!leadTarget) return false;
    const horiz = Math.hypot(leadTarget.x - root.position.x, leadTarget.z - root.position.z);
    const vert = Math.abs(leadTarget.y - currentBaseY);
    return horiz <= toleranceM && vert <= 1.35;
  };

  const setTarget = (target: THREE.Vector3 | null, space: 'world' | 'local' = 'world') => {
    if (!target) {
      leadTarget = null;
      return;
    }
    const next = target.clone();
    if (attachedFrame && space === 'world') {
      attachedFrame.updateMatrixWorld(true);
      attachedFrame.worldToLocal(next);
    }
    leadTarget = next;
  };

  const getWorldPosition = (target?: THREE.Vector3): THREE.Vector3 => {
    const out = target ?? new THREE.Vector3();
    root.parent?.updateMatrixWorld(true);
    root.updateMatrixWorld(true);
    return root.getWorldPosition(out);
  };

  const attachToFrame = (frame: THREE.Object3D, attachOpts: CompanionFrameAttachOptions = {}) => {
    if (!attachedFrame && root.parent) {
      defaultParent = root.parent;
    }

    let worldTarget: THREE.Vector3 | null = null;
    if (leadTarget) {
      if (attachedFrame) {
        attachedFrame.updateMatrixWorld(true);
        worldTarget = attachedFrame.localToWorld(leadTarget.clone());
      } else {
        worldTarget = leadTarget.clone();
      }
    }

    root.parent?.updateMatrixWorld(true);
    root.updateMatrixWorld(true);
    frame.updateMatrixWorld(true);

    if (attachOpts.preserveWorldPose !== false) {
      frame.attach(root);
    } else {
      frame.add(root);
    }

    // Keep companion upright in the parent frame while preserving local yaw
    _tmpEuler.setFromQuaternion(root.quaternion, 'YXZ');
    root.rotation.set(0, _tmpEuler.y, 0);
    root.scale.set(1, 1, 1);

    if (attachOpts.localPosition) {
      root.position.copy(attachOpts.localPosition);
    }

    if (typeof attachOpts.localFloorY === 'number') {
      currentBaseY = attachOpts.localFloorY;
      root.position.y = currentBaseY;
    } else if (typeof attachOpts.localFloorY === 'function') {
      currentBaseY = attachOpts.localFloorY(root.position.x, root.position.z, root.position.y);
      root.position.y = currentBaseY;
    } else {
      currentBaseY = root.position.y;
    }

    attachedFrame = frame;
    frameOptions = attachOpts;

    if (worldTarget) {
      frame.worldToLocal(worldTarget);
      leadTarget = worldTarget;
    }

    root.updateMatrixWorld(true);
  };

  const detachFromFrame = (worldParent?: THREE.Object3D) => {
    if (!attachedFrame) return;

    attachedFrame.updateMatrixWorld(true);
    root.updateMatrixWorld(true);

    if (leadTarget) {
      attachedFrame.localToWorld(leadTarget);
    }

    const targetParent = worldParent ?? defaultParent;
    if (targetParent) {
      targetParent.updateMatrixWorld(true);
      targetParent.attach(root);
    }

    _tmpEuler.setFromQuaternion(root.quaternion, 'YXZ');
    root.rotation.set(0, _tmpEuler.y, 0);
    root.scale.set(1, 1, 1);

    currentBaseY = root.position.y;
    attachedFrame = null;
    frameOptions = null;
    root.updateMatrixWorld(true);
  };

  const triggerRetreat = (safeTarget?: THREE.Vector3, speechLine?: string) => {
    const dest = (safeTarget ?? explicitSafeAnchor ?? lastSafePosition).clone();
    setTarget(dest, 'world');
    state = 'retreat';
    holdRing.visible = false;
    supportPredicate = null;
    say(speechLine ?? supportRetreatSpeech);
  };

  return {
    root,
    setState(next) {
      state = next;
      if (next !== 'hold' && next !== 'hold_mirror') {
        holdRing.visible = false;
      }
    },
    setTarget,
    commandHold(target, speechLine, space = 'world') {
      setTarget(target, space);
      state = 'hold';
      if (speechLine) say(speechLine);
    },
    commandWait(speechLine) {
      state = 'wait';
      holdRing.visible = false;
      if (speechLine) say(speechLine);
    },
    commandState(nextState, target, speechLine, space = 'world') {
      if (target !== undefined) {
        setTarget(target, space);
      }
      state = nextState;
      if (nextState !== 'hold' && nextState !== 'hold_mirror') {
        holdRing.visible = false;
      }
      if (speechLine) say(speechLine);
    },
    setSafeAnchor(anchor) {
      explicitSafeAnchor = anchor ? anchor.clone() : null;
    },
    getLastSafePosition() {
      return lastSafePosition.clone();
    },
    setSupportPredicate(predicate, retreatSpeech) {
      supportPredicate = predicate;
      if (retreatSpeech) {
        supportRetreatSpeech = retreatSpeech;
      }
    },
    triggerRetreat,
    release(nextState = 'follow', speechLine) {
      leadTarget = null;
      state = nextState;
      holdRing.visible = false;
      supportPredicate = null;
      if (speechLine) say(speechLine);
    },
    isAtTarget,
    getTarget() {
      if (!leadTarget) return null;
      if (attachedFrame) {
        attachedFrame.updateMatrixWorld(true);
        return attachedFrame.localToWorld(leadTarget.clone());
      }
      return leadTarget.clone();
    },
    attachToFrame,
    detachFromFrame,
    getAttachedFrame() {
      return attachedFrame;
    },
    getWorldPosition,
    say,
    getState() {
      return state;
    },
    update(dt: number, runtime: RuntimeState) {
      if (speechTimer > 0) {
        speechTimer -= dt;
        if (speechTimer <= 0) {
          hud.setCompanionSpeech(null);
        }
      }

      const pos = root.position;
      let player = runtime.playerPosition;
      let playerForward = runtime.playerForward;

      if (attachedFrame) {
        attachedFrame.updateMatrixWorld(true);
        _localPlayerPos.copy(runtime.playerPosition);
        attachedFrame.worldToLocal(_localPlayerPos);
        _tmpVecA.copy(runtime.playerPosition).add(runtime.playerForward);
        attachedFrame.worldToLocal(_tmpVecA);
        _localPlayerForward.subVectors(_tmpVecA, _localPlayerPos);
        if (_localPlayerForward.lengthSq() > 1e-8) {
          _localPlayerForward.normalize();
        } else {
          _localPlayerForward.set(0, 0, -1);
        }
        player = _localPlayerPos;
        playerForward = _localPlayerForward;
      }

      const distToPlayer = Math.hypot(player.x - pos.x, player.z - pos.z);

      let desiredX = pos.x;
      let desiredZ = pos.z;
      let moveSpeed = 2.6;

      if ((state === 'hold' || state === 'hold_mirror') && leadTarget) {
        // Navigate directly to the co-op puzzle/mirror target regardless of distance from player
        desiredX = leadTarget.x;
        desiredZ = leadTarget.z;
        moveSpeed = 3.6;
      } else if (state === 'sprint' && leadTarget) {
        desiredX = leadTarget.x;
        desiredZ = leadTarget.z;
        moveSpeed = 5.0;
      } else if (state === 'cross_hazard' && leadTarget) {
        desiredX = leadTarget.x;
        desiredZ = leadTarget.z;
        moveSpeed = 4.6;
      } else if (state === 'retreat' && leadTarget) {
        desiredX = leadTarget.x;
        desiredZ = leadTarget.z;
        moveSpeed = 5.4;
      } else if (state === 'wait') {
        // Stay at current position
        desiredX = pos.x;
        desiredZ = pos.z;
      } else if (state === 'lead' && leadTarget) {
        // Walk toward interest point, but pause and look back if player falls > 7.5m behind
        if (distToPlayer < 7.5) {
          desiredX = leadTarget.x;
          desiredZ = leadTarget.z;
          moveSpeed = 3.1;
        }
      } else if (state === 'curious' || (state === 'follow' && runtime.idleSeconds > 3.5)) {
        curiousAngle += dt * 0.45;
        desiredX = player.x + Math.cos(curiousAngle) * 2.5;
        desiredZ = player.z + Math.sin(curiousAngle) * 2.5;
        moveSpeed = 1.4;
      } else if (state === 'follow') {
        if (distToPlayer > 3.2) {
          desiredX = player.x - playerForward.x * 1.4;
          desiredZ = player.z - playerForward.z * 1.4;
          moveSpeed = Math.min(4.2, 2.2 + distToPlayer * 0.25);
        }
      }

      const dx = desiredX - pos.x;
      const dz = desiredZ - pos.z;
      const moveDist = Math.hypot(dx, dz);
      const stopThreshold =
        state === 'hold' || state === 'hold_mirror'
          ? 0.12
          : state === 'cross_hazard' || state === 'sprint' || state === 'retreat'
            ? 0.15
            : 0.2;
      let actuallyMoved = false;

      if (moveDist > stopThreshold) {
        const step = Math.min(moveDist, moveSpeed * dt);
        const dirX = dx / moveDist;
        const dirZ = dz / moveDist;
        let nextX = pos.x + dirX * step;
        let nextZ = pos.z + dirZ * step;

        const direct = resolveActiveObstacle(pos.x, pos.z, nextX, nextZ, currentBaseY);
        if (direct) {
          if (direct.collided) {
            // Try tangential steering at +45°, -45°, +90°, -90° around the obstacle
            const baseAngle = Math.atan2(dirZ, dirX);
            let steeredX = direct.x;
            let steeredZ = direct.z;
            let bestProgress = Math.hypot(direct.x - pos.x, direct.z - pos.z);
            for (const offset of [Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2]) {
              const ang = baseAngle + offset;
              const cand = resolveActiveObstacle(
                pos.x,
                pos.z,
                pos.x + Math.cos(ang) * step,
                pos.z + Math.sin(ang) * step,
                currentBaseY
              );
              if (!cand) continue;
              const progress = Math.hypot(cand.x - pos.x, cand.z - pos.z);
              if (!cand.collided || progress > bestProgress + 0.01) {
                steeredX = cand.x;
                steeredZ = cand.z;
                bestProgress = progress;
                if (!cand.collided) break;
              }
            }
            nextX = steeredX;
            nextZ = steeredZ;
          } else {
            nextX = direct.x;
            nextZ = direct.z;
          }
        }

        const steppedDist = Math.hypot(nextX - pos.x, nextZ - pos.z);
        if (steppedDist > 1e-4) {
          const moveYaw = Math.atan2(nextX - pos.x, nextZ - pos.z);
          pos.x = nextX;
          pos.z = nextZ;
          let yawDiff = moveYaw - root.rotation.y;
          while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
          while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
          root.rotation.y += yawDiff * Math.min(1, dt * 6);
          actuallyMoved = true;
        }
      } else {
        // Face player gently when idle or holding a co-op switch
        const faceYaw = Math.atan2(player.x - pos.x, player.z - pos.z);
        let yawDiff = faceYaw - root.rotation.y;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        root.rotation.y += yawDiff * Math.min(1, dt * 4);
      }

      // Multi-tier surface height resolution (when navigating to a target on another tier, guide toward its floor)
      const isDirectedState =
        state === 'hold' ||
        state === 'hold_mirror' ||
        state === 'sprint' ||
        state === 'cross_hazard' ||
        state === 'retreat';
      const referenceY =
        isDirectedState && leadTarget && moveDist < 1.2
          ? Math.max(currentBaseY, leadTarget.y)
          : currentBaseY;
      const targetGroundY = sampleActiveFloorY(pos.x, pos.z, referenceY);

      // Automatic support-loss detection & safe retreat when temporary floor disappears
      let justTriggeredRetreat = false;
      if (!attachedFrame && state !== 'retreat' && state !== 'celebrate') {
        const supportDrop = currentBaseY - targetGroundY;
        const predicateFailed = supportPredicate !== null && !supportPredicate();
        if (supportDrop > SUPPORT_LOSS_DROP_THRESHOLD_M || predicateFailed) {
          triggerRetreat();
          justTriggeredRetreat = true;
        } else if (state !== 'cross_hazard') {
          lastSafePosition.set(pos.x, targetGroundY, pos.z);
        }
      }

      if (state === 'retreat' && leadTarget) {
        // Keep companion above voids while running back to safe ledge, then settle cleanly on arrival
        const safeY = Math.max(targetGroundY, leadTarget.y);
        currentBaseY = THREE.MathUtils.lerp(currentBaseY, safeY, Math.min(1, dt * 10));
        if (!justTriggeredRetreat && isAtTarget(0.85)) {
          currentBaseY = targetGroundY;
          lastSafePosition.set(pos.x, targetGroundY, pos.z);
          state = 'wait';
          leadTarget = null;
        }
      } else {
        currentBaseY = THREE.MathUtils.lerp(currentBaseY, targetGroundY, Math.min(1, dt * 10));
      }

      const holdingOnTarget = (state === 'hold' || state === 'hold_mirror') && isAtTarget(0.75);
      holdRing.visible = holdingOnTarget;
      if (holdingOnTarget) {
        const pulse = 1 + Math.sin(runtime.elapsed * (state === 'hold_mirror' ? 5.6 : 4.2)) * 0.08;
        holdRing.scale.set(pulse, pulse, 1);
      }

      const bobFreq = state === 'sprint' || state === 'cross_hazard' || state === 'retreat' ? 10.5 : 7.5;
      const bobAmp = state === 'sprint' || state === 'cross_hazard' || state === 'retreat' ? 0.08 : 0.06;
      const bob = actuallyMoved
        ? Math.abs(Math.sin(runtime.elapsed * bobFreq)) * bobAmp
        : Math.sin(runtime.elapsed * 2.2) * 0.02;
      const hop = state === 'celebrate' ? Math.abs(Math.sin(runtime.elapsed * 6.5)) * 0.22 : 0;
      pos.y = currentBaseY + bob + hop;

      // Subtle local head gaze toward player's camera without lookAt Z-flip
      const toPlayerYaw = Math.atan2(player.x - pos.x, player.z - pos.z);
      let relYaw = toPlayerYaw - root.rotation.y;
      while (relYaw > Math.PI) relYaw -= Math.PI * 2;
      while (relYaw < -Math.PI) relYaw += Math.PI * 2;
      const horizDist = Math.max(0.5, Math.hypot(player.x - pos.x, player.z - pos.z));
      const relPitch = -Math.atan2(player.y - (pos.y + 1.36), horizDist);
      headGroup.rotation.set(
        THREE.MathUtils.clamp(relPitch, -0.35, 0.35),
        THREE.MathUtils.clamp(relYaw, -0.65, 0.65),
        0
      );
    },
    dispose() {
      disposeObjectTree(root);
    }
  };
}
