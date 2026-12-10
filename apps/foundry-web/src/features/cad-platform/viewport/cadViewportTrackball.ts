import * as THREE from 'three';
import type {CadViewportCamera} from './cadViewportCamera';

const radius = 1.1;
type Point = Readonly<{x: number; y: number}>;
type Size = Readonly<{width: number; height: number}>;

function trackVector(point: Point, size: Size): THREE.Vector3 {
  const halfMinimum = Math.min(size.width, size.height) / 2;
  const x = (point.x - size.width / 2) / halfMinimum;
  const y = (size.height / 2 - point.y) / halfMinimum;
  const distance = Math.hypot(x, y);
  const z = distance < radius / Math.SQRT2
    ? Math.sqrt(radius * radius - distance * distance)
    : radius * radius / (2 * distance);
  return new THREE.Vector3(x, y, z);
}

/** Absolute Blender trackball rotation from the captured camera and press point. */
export function cadRotateViewportTrackball(
  camera: CadViewportCamera,
  initialCamera: CadViewportCamera,
  target: THREE.Vector3,
  start: Point,
  current: Point,
  size: Size,
): boolean {
  if (![start.x, start.y, current.x, current.y, size.width, size.height,
    ...target.toArray(), ...initialCamera.position.toArray(), ...initialCamera.quaternion.toArray(), ...initialCamera.up.toArray(),
    ...camera.position.toArray(), ...camera.quaternion.toArray(), ...camera.up.toArray()].every(Number.isFinite)
    || size.width <= 0 || size.height <= 0) return false;
  const initialQuaternion = initialCamera.quaternion.clone();
  const quaternionLength = initialQuaternion.lengthSq();
  if (!Number.isFinite(quaternionLength) || quaternionLength === 0) return false;
  initialQuaternion.normalize();
  const offset = initialCamera.position.clone().sub(target);
  const distanceSquared = offset.lengthSq();
  if (!Number.isFinite(distanceSquared) || distanceSquared === 0) return false;
  if (start.x === current.x && start.y === current.y) {
    if (camera.position.equals(initialCamera.position) && camera.quaternion.equals(initialCamera.quaternion) && camera.up.equals(initialCamera.up)) return false;
    camera.position.copy(initialCamera.position);
    camera.quaternion.copy(initialCamera.quaternion);
    camera.up.copy(initialCamera.up);
    camera.updateMatrixWorld(true);
    return true;
  }
  const first = trackVector(start, size);
  const last = trackVector(current, size);
  const length = last.clone().sub(first).length();
  const axis = first.clone().cross(last);
  if (![...first.toArray(), ...last.toArray(), length, axis.lengthSq()].every(Number.isFinite)) return false;
  // Source angle_wrap_rad uses [-pi, pi], with the factory sensitivity of one.
  const rawAngle = length / (2 * radius) * Math.PI;
  const angle = (rawAngle + Math.PI) % (2 * Math.PI) - Math.PI;
  const localDelta = new THREE.Quaternion();
  if (axis.lengthSq() > 0) localDelta.setFromAxisAngle(axis.normalize(), -angle);
  const nextQuaternion = initialQuaternion.clone().multiply(localDelta).normalize();
  const worldDelta = nextQuaternion.clone().multiply(initialQuaternion.clone().invert()).normalize();
  const nextPosition = offset.applyQuaternion(worldDelta).add(target);
  const nextUp = new THREE.Vector3(0, 1, 0).applyQuaternion(nextQuaternion).normalize();
  if (![...nextPosition.toArray(), ...nextQuaternion.toArray(), ...nextUp.toArray()].every(Number.isFinite)) return false;
  if (camera.position.equals(nextPosition) && camera.quaternion.equals(nextQuaternion) && camera.up.equals(nextUp)) return false;
  camera.position.copy(nextPosition);
  camera.quaternion.copy(nextQuaternion);
  camera.up.copy(nextUp);
  camera.updateMatrixWorld(true);
  return true;
}
