import * as THREE from 'three';
import type {CadViewportCamera} from './cadViewportCamera';

const minimumDistance = .001;
const distancePerOrthographicSpan = 1 / (2 * Math.tan(38 * Math.PI / 360));

export interface CadViewportZoomLimits {
  readonly distance: number;
  readonly minimum: number;
  readonly maximum: number;
}

function validPose(camera: CadViewportCamera, target: THREE.Vector3): boolean {
  if (!(camera instanceof THREE.PerspectiveCamera || camera instanceof THREE.OrthographicCamera)
    || !(target instanceof THREE.Vector3) || camera.parent !== null || !camera.matrixAutoUpdate) return false;
  const lens = camera instanceof THREE.PerspectiveCamera
    ? [camera.fov, camera.aspect, camera.filmGauge, camera.filmOffset]
    : [camera.left, camera.right, camera.top, camera.bottom];
  const validLens = camera instanceof THREE.PerspectiveCamera
    ? camera.fov > 0 && camera.fov < 180 && camera.aspect > 0 && camera.filmGauge > 0
    : camera.right > camera.left && camera.top > camera.bottom;
  return validLens && [...camera.position.toArray(), ...camera.quaternion.toArray(), ...camera.up.toArray(),
    ...camera.scale.toArray(), ...target.toArray(), camera.zoom, camera.near, camera.far, ...lens].every(Number.isFinite)
    && Math.hypot(...camera.quaternion.toArray()) > 0
    && camera.scale.x !== 0 && camera.scale.y !== 0 && camera.scale.z !== 0
    && camera.zoom > 0 && camera.near >= 0 && camera.far > camera.near;
}

/** Maximum distance belongs to the accepted display scope, independent of dynamic clip updates. */
export function cadViewportZoomLimits(camera: CadViewportCamera, target: THREE.Vector3, maximumDistance: number): CadViewportZoomLimits | null {
  if (!validPose(camera, target) || !Number.isFinite(maximumDistance) || maximumDistance < minimumDistance) return null;
  const distance = camera instanceof THREE.OrthographicCamera
    ? ((camera.top - camera.bottom) / camera.zoom) * distancePerOrthographicSpan
    : Math.hypot(camera.position.x - target.x, camera.position.y - target.y, camera.position.z - target.z);
  if (!Number.isFinite(distance) || distance < 0 || camera instanceof THREE.OrthographicCamera && distance === 0) return null;
  return {distance, minimum: minimumDistance, maximum: maximumDistance};
}

/** Apply an absolute distance from a captured camera, preserving its exact return point. */
export function cadApplyViewportZoomDistance(
  camera: CadViewportCamera,
  target: THREE.Vector3,
  original: CadViewportCamera,
  requestedDistance: number,
  maximumDistance: number,
): boolean {
  const limits = cadViewportZoomLimits(original, target, maximumDistance);
  if (!limits || !validPose(camera, target) || !Number.isFinite(requestedDistance)
    || (camera instanceof THREE.OrthographicCamera) !== (original instanceof THREE.OrthographicCamera)) return false;
  const candidate = camera.clone() as CadViewportCamera;
  const {distance, minimum, maximum} = limits;
  if (requestedDistance === distance) {
    if (candidate instanceof THREE.OrthographicCamera) candidate.zoom = original.zoom;
    else candidate.position.copy(original.position);
  } else {
    // Legacy out-of-range views recover progressively without moving farther out of range.
    let nextDistance = THREE.MathUtils.clamp(requestedDistance, Math.min(distance, minimum), Math.max(distance, maximum));
    if (distance === 0) {
      if (requestedDistance <= 0) return false;
      const orientation = original.quaternion.clone().normalize();
      nextDistance = minimum;
      candidate.position.copy(target).addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(orientation), nextDistance);
    } else if (candidate instanceof THREE.OrthographicCamera) {
      candidate.zoom = original.zoom * (distance / nextDistance);
    } else {
      candidate.position.set(
        (original.position.x - target.x) / distance,
        (original.position.y - target.y) / distance,
        (original.position.z - target.z) / distance,
      ).multiplyScalar(nextDistance).add(target);
    }
  }
  if (candidate.position.equals(camera.position) && candidate.zoom === camera.zoom) return false;
  if (!validPose(candidate, target)) return false;
  if (candidate instanceof THREE.PerspectiveCamera && candidate.position.equals(target)) return false;
  candidate.updateProjectionMatrix();
  candidate.updateMatrixWorld(true);
  if (![...candidate.projectionMatrix.elements, ...candidate.projectionMatrixInverse.elements,
    ...candidate.matrix.elements, ...candidate.matrixWorld.elements, ...candidate.matrixWorldInverse.elements].every(Number.isFinite)) return false;
  camera.position.copy(candidate.position);
  camera.zoom = candidate.zoom;
  camera.projectionMatrix.copy(candidate.projectionMatrix);
  camera.projectionMatrixInverse.copy(candidate.projectionMatrixInverse);
  camera.matrix.copy(candidate.matrix);
  camera.matrixWorld.copy(candidate.matrixWorld);
  camera.matrixWorldInverse.copy(candidate.matrixWorldInverse);
  camera.matrixWorldNeedsUpdate = candidate.matrixWorldNeedsUpdate;
  return true;
}

/** Positive zoom factors move inward. Factor one preserves the complete current pose. */
export function cadZoomViewportByFactor(camera: CadViewportCamera, target: THREE.Vector3, factor: number, maximumDistance: number): boolean {
  if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return false;
  const limits = cadViewportZoomLimits(camera, target, maximumDistance);
  if (!limits) return false;
  if (limits.distance === 0) {
    return factor < 1 && cadApplyViewportZoomDistance(camera, target, camera, minimumDistance, maximumDistance);
  }
  const requested = limits.distance / factor;
  const changed = cadApplyViewportZoomDistance(camera, target, camera,
    Number.isFinite(requested) ? requested : Math.max(limits.distance, limits.maximum), maximumDistance);
  if (changed) return true;
  // A sub-ULP request can stall an old translated view outside the legal interval.
  // Enlarge only its recovery step. Ordinary in-range and absolute gestures retain their precision.
  if (limits.distance < limits.minimum && factor < 1) {
    return cadApplyViewportZoomDistance(camera, target, camera,
      Math.min(limits.minimum, limits.distance * 2), maximumDistance);
  }
  if (limits.distance > limits.maximum && factor > 1) {
    return cadApplyViewportZoomDistance(camera, target, camera,
      Math.max(limits.maximum, limits.distance / 2), maximumDistance);
  }
  return false;
}
