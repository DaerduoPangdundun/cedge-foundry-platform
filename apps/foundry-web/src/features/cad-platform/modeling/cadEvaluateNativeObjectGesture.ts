import * as THREE from 'three';
import {cadValid3dCursorRotation} from './cad3dCursor';
import {cadApplyNativeTransformMatrix} from './cadNativeTransformMatrix';
import {
  cadCopyTransform, cadEvaluateTransform, cadTransformConstraintOrientation, cadValidTransformScaleFactors, cadIdentityTransform, cadTransformDelta, cadValidTransform,
  type CadObjectTransform, type CadTransformKind, type CadTransformMotion,
} from './cadObjectTransform';

export type CadNativeObjectGestureResult = {
  transform: CadObjectTransform;
  valid: boolean;
  matrix?: THREE.Matrix4;
  changed?: boolean;
  reason?: 'shear' | 'invalid';
};

/** Native positive-TRS authority for single-object gestures. Basic channel math
 * remains independent; world anisotropic scale is accepted only if exact TRS
 * decomposition succeeds under the same gates used by groups. */
export function cadEvaluateNativeObjectGesture(
  kind: CadTransformKind,
  original: CadObjectTransform | undefined,
  motion: CadTransformMotion,
): CadNativeObjectGestureResult {
  const value = original ?? cadIdentityTransform();
  const vectors = [value?.location, value?.rotation, value?.scale];
  if (!vectors.every(v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)) || !cadValidTransform(value)) {
    return {transform:cadIdentityTransform(),valid:false,changed:false,reason:'invalid'};
  }
  const base = cadCopyTransform(value);
  const invalid = (reason:'shear'|'invalid'='invalid'):CadNativeObjectGestureResult => ({transform:base,valid:false,changed:false,reason});
  const vector = (v:unknown):v is readonly [number,number,number] => Array.isArray(v) && v.length===3 && v.every(Number.isFinite);
  if (!motion || !['translate','rotate','scale'].includes(kind)
    || ![motion.horizontal,motion.vertical,motion.unitsPerPixel].every(Number.isFinite)
    || !vector(motion.right) || !vector(motion.up) || !vector(motion.normal)
    || motion.numeric!==undefined&&!Number.isFinite(motion.numeric)
    || motion.numericTranslation!==undefined&&!vector(motion.numericTranslation)
    || motion.numericScale!==undefined&&(kind!=='scale'||!cadValidTransformScaleFactors(motion.numericScale))
    || motion.componentSpace!==undefined&&!['global','local','cursor'].includes(motion.componentSpace)) return invalid();
  const constraint = motion.constraint;
  if (constraint!==null && (!constraint || !['x','y','z'].includes(constraint.axis)
    || typeof constraint.local!=='boolean' || typeof constraint.plane!=='boolean'
    || constraint.orientation!==undefined&&!['global','local','cursor'].includes(constraint.orientation))) return invalid();
  const orientation = constraint ? cadTransformConstraintOrientation(constraint) : motion.componentSpace ?? 'global';
  if (orientation==='cursor' && !cadValid3dCursorRotation(motion.cursorRotation)) return invalid();
  const marker = cadEvaluateTransform(kind,base,motion);
  if (kind!=='scale') {
    if (!cadValidTransform(marker)) return invalid();
    const changed = JSON.stringify(marker)!==JSON.stringify(base);
    return {transform:marker,valid:true,changed,matrix:changed?cadTransformDelta(base,marker):new THREE.Matrix4()};
  }
  const factors = marker.scale.map((value,index)=>value/base.scale[index]);
  if (!factors.every(v=>Number.isFinite(v)&&v>0)) return invalid();
  if (factors.every(v=>v===1)) return {transform:base,valid:true,changed:false,matrix:new THREE.Matrix4()};
  const uniform = factors.every(v=>v===factors[0]);
  const axes = new THREE.Matrix4();
  if ((constraint || motion.numericScale!==undefined) && orientation!=='global' && !uniform) {
    const rotation = orientation==='cursor' ? motion.cursorRotation! : base.rotation;
    axes.makeRotationFromEuler(new THREE.Euler(...rotation.map(THREE.MathUtils.degToRad) as [number,number,number],'ZYX'));
  }
  const p = base.location;
  const matrix = new THREE.Matrix4().makeTranslation(...p).multiply(axes)
    .multiply(new THREE.Matrix4().makeScale(...factors as [number,number,number]))
    .multiply(axes.clone().transpose()).multiply(new THREE.Matrix4().makeTranslation(-p[0],-p[1],-p[2]));
  const result = cadApplyNativeTransformMatrix(base,matrix);
  if (!result.valid) return invalid(result.reason);
  result.nextTransform.location = [...base.location];
  return {transform:result.nextTransform,valid:true,changed:true,matrix};
}
