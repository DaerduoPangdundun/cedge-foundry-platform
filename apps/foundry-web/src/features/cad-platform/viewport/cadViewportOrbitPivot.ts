import * as THREE from 'three';
import type {CadViewportCamera} from './cadViewportCamera';
import {cadNormalizeViewportOrientation, type CadViewportOrientation} from './cadViewportOrientation';

/** Apply one displayed orientation about a pivot from the captured camera frame. */
export function cadApplyViewportOrbitPivot(
  camera: CadViewportCamera,
  target: THREE.Vector3,
  initialCamera: CadViewportCamera,
  initialTarget: THREE.Vector3,
  pivot: THREE.Vector3,
  orientation: CadViewportOrientation,
  orthographicCorrection: boolean,
): boolean {
  const normalized = cadNormalizeViewportOrientation(orientation);
  const initialOrientation = cadNormalizeViewportOrientation(initialCamera.quaternion.toArray());
  if (!normalized || !initialOrientation
    || typeof orthographicCorrection !== 'boolean'
    || ![...initialCamera.position.toArray(), ...initialCamera.up.toArray(), ...initialCamera.scale.toArray(),
      ...initialCamera.projectionMatrix.elements, ...initialTarget.toArray(), ...pivot.toArray(),
      ...camera.position.toArray(), ...camera.quaternion.toArray(), ...camera.up.toArray(), ...camera.scale.toArray(),
      ...camera.projectionMatrix.elements, ...target.toArray()].every(Number.isFinite)) return false;
  const firstQuaternion = new THREE.Quaternion().fromArray(initialOrientation);
  const nextQuaternion = new THREE.Quaternion().fromArray(normalized);
  const sameOrientation = normalized.every((component, index) => component === initialOrientation[index]);
  const delta = sameOrientation ? new THREE.Quaternion() : nextQuaternion.clone().multiply(firstQuaternion.clone().invert()).normalize();
  const nextTarget = sameOrientation ? initialTarget.clone() : initialTarget.clone().sub(pivot).applyQuaternion(delta).add(pivot);
  const offset = initialCamera.position.clone().sub(initialTarget);
  if (!offset.toArray().every(Number.isFinite) || !Number.isFinite(offset.lengthSq()) || offset.lengthSq() === 0) return false;
  const nextOffset = offset.applyQuaternion(delta);
  const nextBackward = new THREE.Vector3(0, 0, 1).applyQuaternion(nextQuaternion);
  if (orthographicCorrection && !sameOrientation) {
    const oldBackward = new THREE.Vector3(0, 0, 1).applyQuaternion(firstQuaternion);
    const cosine = oldBackward.dot(nextBackward);
    // atan2 is equivalent to acos for unit axes and stable near pure optical roll.
    const angle = Math.atan2(oldBackward.cross(nextBackward).length(), cosine);
    const factor = Math.min(Math.PI / 2, angle) / (Math.PI / 2);
    nextTarget.addScaledVector(nextBackward, nextBackward.dot(pivot.clone().sub(nextTarget)) * factor);
  }
  const nextPosition = sameOrientation ? initialCamera.position.clone() : nextTarget.clone().add(nextOffset);
  const nextUp = sameOrientation ? initialCamera.up.clone() : new THREE.Vector3(0, 1, 0).applyQuaternion(nextQuaternion).normalize();
  const displayedQuaternion = sameOrientation ? initialCamera.quaternion : nextQuaternion;
  if (![...nextPosition.toArray(), ...nextTarget.toArray(), ...nextUp.toArray()].every(Number.isFinite)) return false;
  if (camera.position.equals(nextPosition) && camera.quaternion.equals(displayedQuaternion) && camera.up.equals(nextUp) && target.equals(nextTarget)) return false;
  camera.position.copy(nextPosition);
  camera.quaternion.copy(displayedQuaternion);
  camera.up.copy(nextUp);
  target.copy(nextTarget);
  camera.updateMatrixWorld(true);
  return true;
}
