import * as THREE from 'three';
import {cadValid3dCursorRotation} from './cad3dCursor';
import {cadEvaluateTransform, cadRotationGestureDegrees, cadTransformConstraintOrientation, type CadObjectTransform,
  type CadTransformKind, type CadTransformMotion} from './cadObjectTransform';

const format = (value: number) => Number(value.toPrecision(12)).toString();

/** Operation feedback uses the captured reference and the evaluator's exact input motion. */
export function cadTransformGestureFeedback(kind: CadTransformKind, original: CadObjectTransform, motion: CadTransformMotion): string {
  const constraint = motion.constraint;
  const orientation = constraint ? cadTransformConstraintOrientation(constraint) : motion.componentSpace ?? 'global';
  if (orientation === 'cursor' && !cadValid3dCursorRotation(motion.cursorRotation)) return '';
  if (kind === 'rotate') {
    const amount = cadRotationGestureDegrees(motion);
    return Number.isFinite(amount) ? format(amount) : '';
  }
  const marker = cadEvaluateTransform(kind, {...original, location: [0,0,0], scale: [1,1,1]}, motion);
  let values: readonly number[] = kind === 'translate' ? marker.location : marker.scale;
  if (kind === 'translate') {
    const numeric = motion.numericTranslation !== undefined || motion.numeric !== undefined;
    const freeNumericLocal = !constraint && orientation === 'local' && numeric;
    if (freeNumericLocal) values = motion.numericTranslation ?? [motion.numeric ?? 0,0,0];
    else if (constraint && orientation === 'local' || orientation === 'cursor' && (constraint || numeric)) {
      const rotation = orientation === 'cursor' ? motion.cursorRotation! : original.rotation;
      const basis = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(
        ...rotation.map(THREE.MathUtils.degToRad) as [number,number,number], 'ZYX'));
      const world = new THREE.Vector3(...marker.location);
      values = [0,1,2].map(axis => {
        if (constraint && (constraint.plane ? axis === 'xyz'.indexOf(constraint.axis) : axis !== 'xyz'.indexOf(constraint.axis))) return 0;
        return world.dot(new THREE.Vector3().setFromMatrixColumn(basis, axis));
      });
    }
  }
  return values.every(Number.isFinite) ? values.map(format).join(' / ') : '';
}
