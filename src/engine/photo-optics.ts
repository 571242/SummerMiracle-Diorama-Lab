import * as THREE from 'three';
import type { DioramaContext } from './types';

export interface ViewfinderNDC {
  ndcX: number;
  ndcY: number;
  depth: number;
  inFront: boolean;
}

export interface LineOfSightResult {
  clear: boolean;
  blockedBy?: THREE.Object3D;
  hitDistance?: number;
}

export type ForcedPerspectiveReason =
  | 'ok'
  | 'companion_not_ready'
  | 'off_angle'
  | 'companion_out_of_frame'
  | 'landmark_out_of_frame'
  | 'occluded'
  | 'misaligned';

export interface ForcedPerspectiveValidationResult {
  ok: boolean;
  reason: ForcedPerspectiveReason;
  /** 0..1 visual lock score where 1 is dead-center aligned and unoccluded. */
  lockScore: number;
  alignmentError: number;
  companionNdc: ViewfinderNDC;
  landmarkNdc: ViewfinderNDC;
}

export interface ForcedPerspectiveParams {
  camPos: THREE.Vector3;
  camDir: THREE.Vector3;
  companionPos: THREE.Vector3;
  landmarkPos: THREE.Vector3;
  companionReady: boolean;
  occluders: THREE.Object3D[];
  ctx?: Pick<DioramaContext, 'camera' | 'raycast'>;
  ignoreRoots?: THREE.Object3D[];
  reticleHalfX?: number;
  reticleHalfY?: number;
  maxAlignmentNdc?: number;
  maxDistance?: number;
  fovDeg?: number;
  aspect?: number;
}

export type SubjectCaptureReason = 'ok' | 'companion_not_ready' | 'off_angle' | 'out_of_range' | 'occluded';

export interface SubjectCaptureResult {
  ok: boolean;
  reason: SubjectCaptureReason;
  lockScore: number;
  subjectNdc: ViewfinderNDC;
  distance: number;
}

export interface SubjectCaptureParams {
  camPos: THREE.Vector3;
  camDir: THREE.Vector3;
  subjectPos: THREE.Vector3;
  companionReady: boolean;
  occluders: THREE.Object3D[];
  ctx?: Pick<DioramaContext, 'camera' | 'raycast' | 'raycastFromCamera'>;
  useLiveCameraRaycast?: boolean;
  ignoreRoots?: THREE.Object3D[];
  reticleHalfX?: number;
  reticleHalfY?: number;
  maxDistance?: number;
  fovDeg?: number;
  aspect?: number;
}

export interface PlacementZoneBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  planeY: number;
  minDist?: number;
  maxDist?: number;
  /** Optional preferred yaw in radians; when maxYawDeltaRad is set, clamps yaw around it. */
  preferredYaw?: number;
  maxYawDeltaRad?: number;
}

export interface PlacementRayResult {
  valid: boolean;
  point: THREE.Vector3;
  rotationY: number;
  distance: number;
}

const _upWorld = new THREE.Vector3(0, 1, 0);
const _upFallback = new THREE.Vector3(1, 0, 0);
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _toPoint = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _fallbackRaycaster = new THREE.Raycaster();

function isDescendantOfAny(obj: THREE.Object3D, roots?: THREE.Object3D[]): boolean {
  if (!roots || roots.length === 0) return false;
  let curr: THREE.Object3D | null = obj;
  while (curr) {
    if (roots.includes(curr)) return true;
    curr = curr.parent;
  }
  return false;
}

/**
 * Projects a world-space point into normalized viewfinder coordinates [-1, 1]
 * using explicit camera pose arguments (100% headless-safe, no WebGL context required).
 */
export function projectWorldToViewfinderNDC(
  worldPos: THREE.Vector3,
  camPos: THREE.Vector3,
  camDir: THREE.Vector3,
  fovDeg = 60,
  aspect = 16 / 9
): ViewfinderNDC {
  _forward.copy(camDir);
  if (_forward.lengthSq() < 1e-8) {
    _forward.set(0, 0, -1);
  } else {
    _forward.normalize();
  }

  const refUp = Math.abs(_forward.dot(_upWorld)) > 0.985 ? _upFallback : _upWorld;
  _right.crossVectors(_forward, refUp).normalize();
  _camUp.crossVectors(_right, _forward).normalize();

  _toPoint.subVectors(worldPos, camPos);
  const depth = _toPoint.dot(_forward);
  if (depth <= 0.05) {
    return { ndcX: 99, ndcY: 99, depth, inFront: false };
  }

  const safeFov = THREE.MathUtils.clamp(fovDeg, 20, 110);
  const safeAspect = THREE.MathUtils.clamp(aspect, 0.5, 3.0);
  const halfH = Math.tan(THREE.MathUtils.degToRad(safeFov * 0.5));
  const halfW = halfH * safeAspect;

  const ndcX = _toPoint.dot(_right) / (depth * halfW);
  const ndcY = _toPoint.dot(_camUp) / (depth * halfH);
  return { ndcX, ndcY, depth, inFront: true };
}

/**
 * Verifies clear line of sight between origin and target against opaque occluder meshes.
 * Uses ctx.raycast when provided, falling back to THREE.Raycaster in headless environments.
 */
export function hasClearLineOfSight(
  origin: THREE.Vector3,
  target: THREE.Vector3,
  occluders: THREE.Object3D[],
  ctx?: Pick<DioramaContext, 'raycast'>,
  ignoreRoots?: THREE.Object3D[]
): LineOfSightResult {
  if (occluders.length === 0) return { clear: true };
  _rayDir.subVectors(target, origin);
  const dist = _rayDir.length();
  if (dist <= 0.25) return { clear: true };
  _rayDir.divideScalar(dist);

  for (const occ of occluders) {
    occ.updateMatrixWorld(true);
  }

  const hits = ctx?.raycast
    ? ctx.raycast(origin, _rayDir, occluders, dist)
    : (() => {
        _fallbackRaycaster.set(origin, _rayDir);
        _fallbackRaycaster.near = 0.15;
        _fallbackRaycaster.far = dist;
        return _fallbackRaycaster.intersectObjects(occluders, true);
      })();

  for (const hit of hits) {
    if (!hit.object.visible) continue;
    if (hit.distance < 0.15 || hit.distance >= dist - 0.35) continue;
    if (isDescendantOfAny(hit.object, ignoreRoots)) continue;
    return { clear: false, blockedBy: hit.object, hitDistance: hit.distance };
  }
  return { clear: true };
}

/**
 * Evaluates forced-perspective framing: companion + landmark both inside the tight reticle,
 * aligned in screen space, with clear line of sight past architectural occluders.
 */
export function validateForcedPerspectiveShot(
  params: ForcedPerspectiveParams
): ForcedPerspectiveValidationResult {
  const fovDeg = params.fovDeg ?? params.ctx?.camera?.fov ?? 60;
  const aspect = params.aspect ?? params.ctx?.camera?.aspect ?? 16 / 9;
  const reticleHalfX = params.reticleHalfX ?? 0.62;
  const reticleHalfY = params.reticleHalfY ?? 0.62;
  const maxAlignmentNdc = params.maxAlignmentNdc ?? 0.62;
  const maxDistance = params.maxDistance ?? 65;

  const companionNdc = projectWorldToViewfinderNDC(
    params.companionPos,
    params.camPos,
    params.camDir,
    fovDeg,
    aspect
  );
  const landmarkNdc = projectWorldToViewfinderNDC(
    params.landmarkPos,
    params.camPos,
    params.camDir,
    fovDeg,
    aspect
  );

  const alignmentError =
    companionNdc.inFront && landmarkNdc.inFront
      ? Math.hypot(companionNdc.ndcX - landmarkNdc.ndcX, companionNdc.ndcY - landmarkNdc.ndcY)
      : 99;

  if (!params.companionReady) {
    return {
      ok: false,
      reason: 'companion_not_ready',
      lockScore: 0,
      alignmentError,
      companionNdc,
      landmarkNdc
    };
  }

  if (!companionNdc.inFront && !landmarkNdc.inFront) {
    return {
      ok: false,
      reason: 'off_angle',
      lockScore: 0,
      alignmentError,
      companionNdc,
      landmarkNdc
    };
  }

  const companionInReticle =
    companionNdc.inFront &&
    companionNdc.depth <= maxDistance &&
    Math.abs(companionNdc.ndcX) <= reticleHalfX &&
    Math.abs(companionNdc.ndcY) <= reticleHalfY;

  const landmarkInReticle =
    landmarkNdc.inFront &&
    landmarkNdc.depth <= maxDistance &&
    Math.abs(landmarkNdc.ndcX) <= reticleHalfX &&
    Math.abs(landmarkNdc.ndcY) <= reticleHalfY;

  if (!companionInReticle && !landmarkInReticle) {
    return {
      ok: false,
      reason: 'off_angle',
      lockScore: 0.1,
      alignmentError,
      companionNdc,
      landmarkNdc
    };
  }

  if (!companionInReticle) {
    return {
      ok: false,
      reason: 'companion_out_of_frame',
      lockScore: 0.25,
      alignmentError,
      companionNdc,
      landmarkNdc
    };
  }

  if (!landmarkInReticle) {
    return {
      ok: false,
      reason: 'landmark_out_of_frame',
      lockScore: 0.35,
      alignmentError,
      companionNdc,
      landmarkNdc
    };
  }

  const losComp = hasClearLineOfSight(
    params.camPos,
    params.companionPos,
    params.occluders,
    params.ctx,
    params.ignoreRoots
  );
  if (!losComp.clear) {
    return {
      ok: false,
      reason: 'occluded',
      lockScore: 0.2,
      alignmentError,
      companionNdc,
      landmarkNdc
    };
  }

  const losLandmark = hasClearLineOfSight(
    params.camPos,
    params.landmarkPos,
    params.occluders,
    params.ctx,
    params.ignoreRoots
  );
  if (!losLandmark.clear) {
    return {
      ok: false,
      reason: 'occluded',
      lockScore: 0.2,
      alignmentError,
      companionNdc,
      landmarkNdc
    };
  }

  if (alignmentError > maxAlignmentNdc) {
    const partialScore = THREE.MathUtils.clamp(1 - alignmentError / (maxAlignmentNdc * 1.8), 0.35, 0.78);
    return {
      ok: false,
      reason: 'misaligned',
      lockScore: partialScore,
      alignmentError,
      companionNdc,
      landmarkNdc
    };
  }

  const lockScore = THREE.MathUtils.clamp(1 - (alignmentError / maxAlignmentNdc) * 0.25, 0.75, 1);
  return {
    ok: true,
    reason: 'ok',
    lockScore,
    alignmentError,
    companionNdc,
    landmarkNdc
  };
}

/**
 * Validates directional subject capture inside the viewfinder reticle with raycast occlusion check.
 */
export function validateSubjectCapture(params: SubjectCaptureParams): SubjectCaptureResult {
  const fovDeg = params.fovDeg ?? params.ctx?.camera?.fov ?? 60;
  const aspect = params.aspect ?? params.ctx?.camera?.aspect ?? 16 / 9;
  const reticleHalfX = params.reticleHalfX ?? 0.48;
  const reticleHalfY = params.reticleHalfY ?? 0.48;
  const maxDistance = params.maxDistance ?? 22;

  const subjectNdc = projectWorldToViewfinderNDC(
    params.subjectPos,
    params.camPos,
    params.camDir,
    fovDeg,
    aspect
  );
  const distance = params.camPos.distanceTo(params.subjectPos);

  if (!params.companionReady) {
    return { ok: false, reason: 'companion_not_ready', lockScore: 0, subjectNdc, distance };
  }

  if (
    !subjectNdc.inFront ||
    Math.abs(subjectNdc.ndcX) > reticleHalfX ||
    Math.abs(subjectNdc.ndcY) > reticleHalfY
  ) {
    return { ok: false, reason: 'off_angle', lockScore: 0.1, subjectNdc, distance };
  }

  if (distance > maxDistance) {
    return { ok: false, reason: 'out_of_range', lockScore: 0.3, subjectNdc, distance };
  }

  // Check occlusion using ctx.raycastFromCamera when live camera is active, else explicit raycast
  if (params.useLiveCameraRaycast && params.ctx?.raycastFromCamera && params.occluders.length > 0) {
    for (const occ of params.occluders) occ.updateMatrixWorld(true);
    const hits = params.ctx.raycastFromCamera(params.occluders, distance);
    for (const hit of hits) {
      if (!hit.object.visible) continue;
      if (hit.distance < 0.15 || hit.distance >= distance - 0.35) continue;
      if (isDescendantOfAny(hit.object, params.ignoreRoots)) continue;
      return { ok: false, reason: 'occluded', lockScore: 0.2, subjectNdc, distance };
    }
  } else {
    const los = hasClearLineOfSight(
      params.camPos,
      params.subjectPos,
      params.occluders,
      params.ctx,
      params.ignoreRoots
    );
    if (!los.clear) {
      return { ok: false, reason: 'occluded', lockScore: 0.2, subjectNdc, distance };
    }
  }

  const centerErr = Math.hypot(subjectNdc.ndcX, subjectNdc.ndcY);
  const lockScore = THREE.MathUtils.clamp(1 - centerErr * 0.65, 0.72, 1);
  return { ok: true, reason: 'ok', lockScore, subjectNdc, distance };
}

function normalizeAngleDelta(delta: number): number {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Projects a continuous placement ray along the camera aim direction onto a horizontal plane
 * at `zone.planeY` and checks whether the projected anchor falls inside the valid gap zone.
 */
export function computePlacementRay(
  camPos: THREE.Vector3,
  camDir: THREE.Vector3,
  zone: PlacementZoneBounds
): PlacementRayResult {
  const dir = camDir.clone().normalize();
  const minDist = zone.minDist ?? 2.2;
  const maxDist = zone.maxDist ?? 18.0;

  let hitT: number;
  if (Math.abs(dir.y) > 0.04) {
    hitT = (zone.planeY - camPos.y) / dir.y;
    if (hitT < minDist || hitT > maxDist) {
      // If looking slightly up/level across the gap, project forward along horizontal aim at nominal distance
      hitT = THREE.MathUtils.clamp(
        camPos.distanceTo(
          new THREE.Vector3(
            (zone.minX + zone.maxX) * 0.5,
            zone.planeY,
            (zone.minZ + zone.maxZ) * 0.5
          )
        ),
        minDist,
        maxDist
      );
    }
  } else {
    hitT = THREE.MathUtils.clamp(
      camPos.distanceTo(
        new THREE.Vector3(
          (zone.minX + zone.maxX) * 0.5,
          zone.planeY,
          (zone.minZ + zone.maxZ) * 0.5
        )
      ),
      minDist,
      maxDist
    );
  }

  const point = new THREE.Vector3(
    camPos.x + dir.x * hitT,
    zone.planeY,
    camPos.z + dir.z * hitT
  );

  // Must be facing roughly toward the projected point (in front of camera)
  const horizLen = Math.hypot(dir.x, dir.z);
  let rotationY = horizLen > 1e-4 ? Math.atan2(dir.x, dir.z) : 0;
  if (typeof zone.preferredYaw === 'number' && typeof zone.maxYawDeltaRad === 'number') {
    const delta = normalizeAngleDelta(rotationY - zone.preferredYaw);
    rotationY = zone.preferredYaw + THREE.MathUtils.clamp(delta, -zone.maxYawDeltaRad, zone.maxYawDeltaRad);
  }

  const inZone =
    hitT >= minDist &&
    hitT <= maxDist &&
    point.x >= zone.minX &&
    point.x <= zone.maxX &&
    point.z >= zone.minZ &&
    point.z <= zone.maxZ;

  return {
    valid: inZone,
    point,
    rotationY,
    distance: hitT
  };
}

export interface ViewfinderHudState {
  visible?: boolean;
  locked: boolean;
  statusText: string;
  focalCue?: string;
  lockScore?: number;
  heldCardLabel?: string | null;
  heldCardAccent?: string;
}

export interface ViewfinderHudOverlay {
  update: (state: ViewfinderHudState) => void;
  flashThumbnail: (title: string, accentHex: string) => void;
  dispose: () => void;
}

/**
 * Creates a lightweight, headless-safe viewfinder HUD overlay mounted inside `.stage-shell`.
 * Falls back to a no-op controller when `document` or `.stage-shell` is unavailable (Vitest/Node).
 */
export function createViewfinderHudOverlay(dioramaId: string): ViewfinderHudOverlay {
  if (typeof document === 'undefined') {
    return { update: () => {}, flashThumbnail: () => {}, dispose: () => {} };
  }
  const stageShell = document.querySelector('.stage-shell');
  if (!stageShell) {
    return { update: () => {}, flashThumbnail: () => {}, dispose: () => {} };
  }

  const container = document.createElement('div');
  container.className = 'vf-overlay';
  container.dataset.diorama = dioramaId;
  container.innerHTML = `
    <div class="vf-reticle" data-locked="false">
      <span class="vf-corner vf-tl"></span>
      <span class="vf-corner vf-tr"></span>
      <span class="vf-corner vf-bl"></span>
      <span class="vf-corner vf-br"></span>
      <div class="vf-meta">
        <span class="vf-status">取景待机</span>
        <span class="vf-cue"></span>
      </div>
      <div class="vf-meter"><div class="vf-meter-fill"></div></div>
    </div>
    <div class="vf-card hidden">
      <div class="vf-card-swatch"></div>
      <div class="vf-card-label"></div>
    </div>
    <div class="vf-thumb hidden">
      <div class="vf-thumb-frame">
        <div class="vf-thumb-sky"></div>
        <div class="vf-thumb-caption"></div>
      </div>
    </div>
  `;
  stageShell.appendChild(container);

  const reticleEl = container.querySelector('.vf-reticle') as HTMLElement;
  const statusEl = container.querySelector('.vf-status') as HTMLElement;
  const cueEl = container.querySelector('.vf-cue') as HTMLElement;
  const meterFillEl = container.querySelector('.vf-meter-fill') as HTMLElement;
  const cardEl = container.querySelector('.vf-card') as HTMLElement;
  const cardSwatchEl = container.querySelector('.vf-card-swatch') as HTMLElement;
  const cardLabelEl = container.querySelector('.vf-card-label') as HTMLElement;
  const thumbEl = container.querySelector('.vf-thumb') as HTMLElement;
  const thumbSkyEl = container.querySelector('.vf-thumb-sky') as HTMLElement;
  const thumbCaptionEl = container.querySelector('.vf-thumb-caption') as HTMLElement;

  let thumbTimeout: ReturnType<typeof setTimeout> | null = null;
  let lastStatus = '';
  let lastCue = '';
  let lastLocked = false;
  let lastCard: string | null = null;

  return {
    update(state: ViewfinderHudState) {
      const show = state.visible !== false;
      container.classList.toggle('hidden', !show);
      if (!show) return;

      if (state.locked !== lastLocked) {
        lastLocked = state.locked;
        reticleEl.dataset.locked = state.locked ? 'true' : 'false';
      }
      if (state.statusText !== lastStatus) {
        lastStatus = state.statusText;
        statusEl.textContent = state.statusText;
      }
      const nextCue = state.focalCue ?? '';
      if (nextCue !== lastCue) {
        lastCue = nextCue;
        cueEl.textContent = nextCue;
      }
      const pct = Math.round(THREE.MathUtils.clamp(state.lockScore ?? 0, 0, 1) * 100);
      meterFillEl.style.width = `${pct}%`;

      const nextCard = state.heldCardLabel ?? null;
      if (nextCard !== lastCard) {
        lastCard = nextCard;
        if (nextCard) {
          cardLabelEl.textContent = nextCard;
          cardSwatchEl.style.background = state.heldCardAccent ?? '#8be4ff';
          cardEl.classList.remove('hidden');
        } else {
          cardEl.classList.add('hidden');
        }
      }
    },
    flashThumbnail(title: string, accentHex: string) {
      if (thumbTimeout !== null) clearTimeout(thumbTimeout);
      thumbSkyEl.style.background = `linear-gradient(135deg, ${accentHex}, #fff8ea)`;
      thumbCaptionEl.textContent = title;
      thumbEl.classList.remove('hidden');
      thumbTimeout = setTimeout(() => {
        thumbEl.classList.add('hidden');
        thumbTimeout = null;
      }, 2400);
    },
    dispose() {
      if (thumbTimeout !== null) {
        clearTimeout(thumbTimeout);
        thumbTimeout = null;
      }
      container.remove();
    }
  };
}
