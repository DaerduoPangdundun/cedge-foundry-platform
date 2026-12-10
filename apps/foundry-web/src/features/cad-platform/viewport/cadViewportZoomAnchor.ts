import * as THREE from 'three';
import type {CadViewportCamera} from './cadViewportCamera';
import {cadResolveViewportDepthPoint} from './cadViewportPointNavigation';
import {cadApplyViewportZoomDistance, cadViewportZoomLimits, cadZoomViewportByFactor} from './cadViewportZoom';

export interface CadViewportZoomPointer {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Resolve canvas-local CSS coordinates on the target's optical view-depth plane. */
export function cadViewportZoomAnchor(camera: CadViewportCamera, target: THREE.Vector3, pointer: CadViewportZoomPointer): THREE.Vector3 | null {
  if (!pointer || ![pointer.x, pointer.y, pointer.width, pointer.height].every(Number.isFinite)
    || pointer.width <= 0 || pointer.height <= 0 || pointer.x < 0 || pointer.x > pointer.width
    || pointer.y < 0 || pointer.y > pointer.height || !cadViewportZoomLimits(camera, target, Number.MAX_VALUE)) return null;
  return resolvePlanePoint(camera, target, new THREE.Vector2(2 * pointer.x / pointer.width - 1, 1 - 2 * pointer.y / pointer.height));
}

function resolvePlanePoint(camera: CadViewportCamera, target: THREE.Vector3, ndc: THREE.Vector2): THREE.Vector3 | null {
  const frame = camera.clone() as CadViewportCamera;
  frame.updateProjectionMatrix();
  frame.updateMatrixWorld(true);
  if (![...frame.projectionMatrixInverse.elements, ...frame.matrixWorld.elements].every(Number.isFinite)) return null;
  const origin = frame.position.clone();
  let direction: THREE.Vector3;
  if (frame instanceof THREE.PerspectiveCamera) {
    // Keep the near-plane ray in camera coordinates until its translation-free rotation.
    direction = new THREE.Vector3(ndc.x, ndc.y, .5).applyMatrix4(frame.projectionMatrixInverse)
      .applyMatrix3(new THREE.Matrix3().setFromMatrix4(frame.matrixWorld));
    const length = Math.hypot(direction.x, direction.y, direction.z);
    if (!Number.isFinite(length) || length === 0) return null;
    direction.set(direction.x / length, direction.y / length, direction.z / length);
  } else {
    origin.set(ndc.x, ndc.y, (frame.near + frame.far) / (frame.near - frame.far))
      .applyMatrix4(frame.projectionMatrixInverse).applyMatrix4(frame.matrixWorld);
    direction = new THREE.Vector3(0, 0, -1).transformDirection(frame.matrixWorld);
  }
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(frame.quaternion.clone().normalize());
  const point = cadResolveViewportDepthPoint(new THREE.Ray(origin, direction), [target.x, target.y, target.z], normal);
  return point ? new THREE.Vector3(...point) : null;
}

function commitAnchor(
  camera: CadViewportCamera,
  target: THREE.Vector3,
  candidate: CadViewportCamera,
  original: CadViewportCamera,
  originalTarget: THREE.Vector3,
  maximumDistance: number,
  anchor?: THREE.Vector3 | null,
): boolean {
  const before = cadViewportZoomLimits(original, originalTarget, maximumDistance);
  const after = cadViewportZoomLimits(candidate, originalTarget, maximumDistance);
  if (!before || !after) return false;
  const nextTarget = originalTarget.clone();
  if (anchor instanceof THREE.Vector3 && anchor.toArray().every(Number.isFinite) && before.distance > 0) {
    const offset = anchor.clone().sub(originalTarget);
    if (!offset.toArray().every(Number.isFinite)) return false;
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(original.quaternion.clone().normalize());
    const residual = normal.dot(offset);
    const scale = Math.max(1, ...anchor.toArray().map(Math.abs), ...originalTarget.toArray().map(Math.abs),
      Math.abs(normal.x * offset.x) + Math.abs(normal.y * offset.y) + Math.abs(normal.z * offset.z));
    // An external surface point is usable only on the same target-depth plane.
    if (Number.isFinite(residual) && Math.abs(residual) <= 128 * Number.EPSILON * scale) {
      const ratio = after.distance / before.distance;
      if (!Number.isFinite(ratio)) return false;
      if (ratio !== 1) {
        const oldFrame = original.clone() as CadViewportCamera;
        oldFrame.updateProjectionMatrix();
        oldFrame.updateMatrixWorld(true);
        const clip = new THREE.Vector4(anchor.x, anchor.y, anchor.z, 1)
          .applyMatrix4(oldFrame.matrixWorldInverse).applyMatrix4(oldFrame.projectionMatrix);
        if (!clip.toArray().every(Number.isFinite)) return false;
        if (clip.w > 0) {
          const ndc = new THREE.Vector2(clip.x / clip.w, clip.y / clip.w);
          if (!ndc.toArray().every(Number.isFinite)) return false;
          const candidatePoint = resolvePlanePoint(candidate, originalTarget, ndc);
          if (!candidatePoint) return false;
          // A complete projection also accounts for off-axis/cropped orthographic centers.
          const translation = anchor.clone().sub(candidatePoint);
          nextTarget.add(translation);
          candidate.position.add(translation);
        }
      }
    }
  }
  if (![...nextTarget.toArray(), ...candidate.position.toArray()].every(Number.isFinite)
    || !cadViewportZoomLimits(candidate, nextTarget, maximumDistance)
    || candidate instanceof THREE.PerspectiveCamera && candidate.position.equals(nextTarget)) return false;
  candidate.updateProjectionMatrix();
  candidate.updateMatrixWorld(true);
  if (![...candidate.projectionMatrix.elements, ...candidate.projectionMatrixInverse.elements,
    ...candidate.matrix.elements, ...candidate.matrixWorld.elements, ...candidate.matrixWorldInverse.elements].every(Number.isFinite)) return false;
  if (camera.position.equals(candidate.position) && camera.zoom === candidate.zoom && target.equals(nextTarget)) return false;
  camera.position.copy(candidate.position);
  camera.zoom = candidate.zoom;
  camera.projectionMatrix.copy(candidate.projectionMatrix);
  camera.projectionMatrixInverse.copy(candidate.projectionMatrixInverse);
  camera.matrix.copy(candidate.matrix);
  camera.matrixWorld.copy(candidate.matrixWorld);
  camera.matrixWorldInverse.copy(candidate.matrixWorldInverse);
  camera.matrixWorldNeedsUpdate = candidate.matrixWorldNeedsUpdate;
  target.copy(nextTarget);
  return true;
}

/** Apply a bounded relative factor, using its actual accepted distance for anchoring. */
export function cadZoomViewportToAnchorByFactor(
  camera: CadViewportCamera,
  target: THREE.Vector3,
  factor: number,
  maximumDistance: number,
  anchor?: THREE.Vector3 | null,
): boolean {
  if (!cadViewportZoomLimits(camera, target, maximumDistance)) return false;
  const candidate = camera.clone() as CadViewportCamera;
  if (!cadZoomViewportByFactor(candidate, target, factor, maximumDistance)) return false;
  return commitAnchor(camera, target, candidate, camera, target, maximumDistance, anchor);
}

/** Absolute gestures retain their captured camera, target and anchor for every update. */
export function cadZoomViewportToAnchorDistance(
  camera: CadViewportCamera,
  target: THREE.Vector3,
  original: CadViewportCamera,
  originalTarget: THREE.Vector3,
  requestedDistance: number,
  maximumDistance: number,
  anchor?: THREE.Vector3 | null,
): boolean {
  const limits = cadViewportZoomLimits(original, originalTarget, maximumDistance);
  if (!limits || !Number.isFinite(requestedDistance) || !cadViewportZoomLimits(camera, target, maximumDistance)
    || (camera instanceof THREE.OrthographicCamera) !== (original instanceof THREE.OrthographicCamera)) return false;
  const candidate = camera.clone() as CadViewportCamera;
  candidate.position.copy(original.position);
  candidate.zoom = original.zoom;
  const changed = cadApplyViewportZoomDistance(candidate, originalTarget, original, requestedDistance, maximumDistance);
  const expected = requestedDistance === limits.distance ? limits.distance
    : THREE.MathUtils.clamp(requestedDistance, Math.min(limits.distance, limits.minimum), Math.max(limits.distance, limits.maximum));
  if (!changed && expected !== limits.distance) return false;
  return commitAnchor(camera, target, candidate, original, originalTarget, maximumDistance, anchor);
}
