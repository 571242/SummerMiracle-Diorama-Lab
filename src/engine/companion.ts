import * as THREE from 'three';
import { LOFI_SUMMER_PALETTE, disposeObjectTree } from './palette';
import type { CompanionController, DioramaHudBridge, MaterialToolkit, RuntimeState } from './types';

/**
 * Stylized 1.58m white-haired AI companion placeholder.
 * Supports follow, lead-to-target, idle-curious, and celebrate states,
 * plus subtle gaze tracking toward the player's 1.65m camera.
 */
export function createCompanionActor(
  materials: MaterialToolkit,
  hud: DioramaHudBridge,
  getTerrainHeight: (x: number, z: number) => number,
  startPos: [number, number, number] = [1.8, 0, -2.2]
): CompanionController {
  const root = new THREE.Group();
  root.position.set(startPos[0], startPos[1], startPos[2]);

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

  let state: 'follow' | 'lead' | 'curious' | 'celebrate' = 'follow';
  let leadTarget: THREE.Vector3 | null = null;
  let speechTimer = 0;
  let curiousAngle = 0;

  const say = (line: string, durationSec = 4.2) => {
    hud.setCompanionSpeech(line);
    speechTimer = durationSec;
  };

  return {
    root,
    setState(next) {
      state = next;
    },
    setTarget(target) {
      leadTarget = target ? target.clone() : null;
    },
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
      const player = runtime.playerPosition;
      const distToPlayer = Math.hypot(player.x - pos.x, player.z - pos.z);

      let desiredX = pos.x;
      let desiredZ = pos.z;
      let moveSpeed = 2.6;

      if (state === 'lead' && leadTarget) {
        // Walk toward interest point, but pause and look back if player falls > 7m behind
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
          desiredX = player.x - runtime.playerForward.x * 1.4;
          desiredZ = player.z - runtime.playerForward.z * 1.4;
          moveSpeed = Math.min(4.2, 2.2 + distToPlayer * 0.25);
        }
      }

      const dx = desiredX - pos.x;
      const dz = desiredZ - pos.z;
      const moveDist = Math.hypot(dx, dz);
      if (moveDist > 0.2) {
        const step = Math.min(moveDist, moveSpeed * dt);
        pos.x += (dx / moveDist) * step;
        pos.z += (dz / moveDist) * step;
        const targetYaw = Math.atan2(dx, dz);
        root.rotation.y += (targetYaw - root.rotation.y) * Math.min(1, dt * 6);
      } else {
        // Face player gently when idle
        const faceYaw = Math.atan2(player.x - pos.x, player.z - pos.z);
        root.rotation.y += (faceYaw - root.rotation.y) * Math.min(1, dt * 4);
      }

      const groundY = getTerrainHeight(pos.x, pos.z);
      const bob = moveDist > 0.2 ? Math.abs(Math.sin(runtime.elapsed * 7.5)) * 0.06 : Math.sin(runtime.elapsed * 2.2) * 0.02;
      const hop = state === 'celebrate' ? Math.abs(Math.sin(runtime.elapsed * 6.5)) * 0.22 : 0;
      pos.y = groundY + bob + hop;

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
