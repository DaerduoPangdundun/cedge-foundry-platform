import type {CadTransformOrientation} from './cadTransformOrientation';
import {cadValid3dCursorRotation,type Cad3dCursorRotation} from './cad3dCursor';
import {cadNativeEulerFromBasis} from './cadNativeRotation';
import * as THREE from "three";
import type { CadObjectTransform } from "./cadModelingContracts";
export type { CadObjectTransform } from "./cadModelingContracts";

/** Native rotation fields are X/Y/Z degrees, applied X then Y then Z: matrix Rz * Ry * Rx. */
const NATIVE_EULER_ORDER = "ZYX" as const;
export type CadTransformKind = "translate" | "rotate" | "scale";
export type CadTransformRequest = { sequence: number; kind: CadTransformKind; rotationMode?: 'trackball' };
export type CadTransformAxis = "x" | "y" | "z";
export type CadTransformConstraint = {
  axis: CadTransformAxis;
  plane: boolean;
  local: boolean;
  orientation?: CadTransformOrientation;
} | null;

export const cadIdentityTransform = (): CadObjectTransform => ({ location: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] });
export function cadCopyTransform(value?: CadObjectTransform): CadObjectTransform {
  const source = value ?? cadIdentityTransform();
  return { location: [...source.location], rotation: [...source.rotation], scale: [...source.scale] };
}
export function cadValidTransform(value: CadObjectTransform) {
  return [value.location, value.rotation, value.scale].every(vector => vector.length === 3 && vector.every(Number.isFinite))
    && value.scale.every(scale => scale >= .000001 && scale <= 10000)
    && [...value.location,...value.rotation].every(coordinate => Math.abs(coordinate) <= 100000);
}
export function cadTransformMatrix(value?: CadObjectTransform) {
  const transform = cadCopyTransform(value);
  // Three's intrinsic ZYX is the native service's extrinsic X -> Y -> Z sequence.
  const euler = new THREE.Euler(...transform.rotation.map(THREE.MathUtils.degToRad) as [number, number, number], NATIVE_EULER_ORDER);
  return new THREE.Matrix4().compose(new THREE.Vector3(...transform.location), new THREE.Quaternion().setFromEuler(euler), new THREE.Vector3(...transform.scale));
}
/** Accepted meshes already contain their original transform. Only the difference is previewed. */
export function cadTransformDelta(original: CadObjectTransform | undefined, next: CadObjectTransform) {
  return cadTransformMatrix(next).multiply(cadTransformMatrix(original).invert());
}
/** An explicit orientation takes precedence over the legacy local flag. */
export function cadTransformConstraintOrientation(constraint: NonNullable<CadTransformConstraint>): CadTransformOrientation {
  return constraint.orientation ?? (constraint.local ? 'local' : 'global');
}
export function cadCycleTransformConstraint(previous: CadTransformConstraint, axis: CadTransformAxis, plane = false, orientation: CadTransformOrientation = 'global'): CadTransformConstraint {
  if (orientation === 'cursor') {
    if (!previous || previous.axis !== axis || previous.plane !== plane) {
      return {axis, plane, local:false, orientation:'cursor'};
    }
    return cadTransformConstraintOrientation(previous) === 'cursor' ? {axis, plane, local:false} : null;
  }
  const selectedLocal = orientation === 'local';
  if (!previous || previous.axis !== axis || previous.plane !== plane) return {axis, plane, local:selectedLocal};
  return cadTransformConstraintOrientation(previous) === orientation ? {axis, plane, local:!selectedLocal} : null;
}
function axisVector(axis: CadTransformAxis, transform: CadObjectTransform, orientation: CadTransformOrientation, cursorRotation?: Cad3dCursorRotation) {
  const vector = new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
  if (orientation !== 'global') {
    const rotation = orientation === 'cursor' ? cursorRotation! : transform.rotation;
    vector.applyEuler(new THREE.Euler(...rotation.map(THREE.MathUtils.degToRad) as [number, number, number], NATIVE_EULER_ORDER));
  }
  return vector;
}
/** Explicit per-axis scale factors share the native positive-scale contract. */
export function cadValidTransformScaleFactors(value: unknown): value is readonly [number, number, number] {
  return Array.isArray(value) && value.length === 3
    && [0, 1, 2].every(index => Object.hasOwn(value, index)
      && typeof value[index] === 'number' && Number.isFinite(value[index]) && value[index] > 0);
}
export type CadTransformMotion = {
  horizontal: number; vertical: number; unitsPerPixel: number;
  right: readonly [number, number, number]; up: readonly [number, number, number]; normal: readonly [number, number, number];
  constraint: CadTransformConstraint; componentSpace?:CadTransformOrientation; cursorRotation?:Cad3dCursorRotation; precise?: boolean; snap?: boolean; numeric?: number; numericTranslation?:readonly [number,number,number]; numericScale?:readonly [number,number,number];
  /** Effective world-unit G increment; precision-weighted callers provide their final step. */
  translationSnapStep?: number;
  /** View-corrected, already constrained world pointer delta before increment snapping. */
  translationDelta?: readonly [number, number, number];
};
/** Unformatted ordinary rotation degrees, before native turn wrapping or HUD formatting. */
export function cadRotationGestureDegrees(motion: CadTransformMotion, pointerSign: 1 | -1 = 1): number {
  const fine = motion.precise ? .1 : 1, numeric = motion.numeric;
  const degrees = numeric ?? (motion.horizontal - motion.vertical) * .5 * fine * pointerSign;
  return motion.snap && numeric === undefined && Number.isFinite(degrees)
    ? cadSnapTransformIncrement(degrees, 15) : degrees;
}

/** Relative transform increment rounding follows roundf's symmetric half-away rule. */
export function cadSnapTransformIncrement(value: number, step: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) return NaN;
  return Math.sign(value) * Math.round(Math.abs(value) / step) * step;
}

export {cadSnapTransformIncrement as cadSnapTranslationComponent};

export function cadEvaluateTransform(kind: CadTransformKind, original: CadObjectTransform | undefined, motion: CadTransformMotion): CadObjectTransform {
  const base = cadCopyTransform(original), next = cadCopyTransform(base);
  const fine = motion.precise ? .1 : 1, numeric = motion.numeric;
  const round = (value: number, interval: number) => motion.snap && numeric === undefined ? Math.round(value / interval) * interval : value;
  const constraint = motion.constraint;
  const orientation = constraint ? cadTransformConstraintOrientation(constraint) : motion.componentSpace ?? 'global';
  if (orientation === 'cursor' && !cadValid3dCursorRotation(motion.cursorRotation)) {
    const channel = kind === 'translate' ? 'location' : kind === 'rotate' ? 'rotation' : 'scale';
    next[channel] = [NaN, NaN, NaN];
    return next;
  }
  if (motion.numericScale !== undefined && (kind !== 'scale' || !cadValidTransformScaleFactors(motion.numericScale))) {
    next[kind === 'translate' ? 'location' : kind === 'rotate' ? 'rotation' : 'scale'] = [NaN, NaN, NaN];
    return next;
  }
  const axisInFrame = (axis: CadTransformAxis) => axisVector(axis, base, orientation, motion.cursorRotation);
  if (kind === "translate") {
    if(motion.numericTranslation!==undefined||numeric!==undefined){
      const axes=(["x","y","z"] as const).filter(axis=>!constraint||(constraint.plane?axis!==constraint.axis:axis===constraint.axis));
      const values:readonly number[]=motion.numericTranslation??axes.map((_,index)=>index===0?numeric!:0);
      const delta=new THREE.Vector3();
      axes.forEach((axis,index)=>delta.addScaledVector(axisInFrame(axis),motion.numericTranslation?values["xyz".indexOf(axis)]!:values[index]!));
      next.location=next.location.map((value,index)=>value+delta.getComponent(index)) as [number,number,number];
      return next;
    }

    const translationStep = motion.translationSnapStep === undefined ? (motion.precise ? .01 : .1) : motion.translationSnapStep;
    const roundTranslation = (value: number) => motion.snap
      ? cadSnapTransformIncrement(value, translationStep) : value;
    const resolvedDelta = motion.translationDelta;
    if (resolvedDelta !== undefined && (!Array.isArray(resolvedDelta) || resolvedDelta.length !== 3
      || ![0, 1, 2].every(axis => Object.hasOwn(resolvedDelta, axis)
        && typeof resolvedDelta[axis] === 'number' && Number.isFinite(resolvedDelta[axis])))) {
      next.location = [NaN, NaN, NaN];
      return next;
    }
    const delta = resolvedDelta !== undefined ? new THREE.Vector3(...resolvedDelta)
      : new THREE.Vector3(...motion.right).multiplyScalar(motion.horizontal * motion.unitsPerPixel * fine)
        .addScaledVector(new THREE.Vector3(...motion.up), -motion.vertical * motion.unitsPerPixel * fine);
    if (constraint && resolvedDelta === undefined) {
      const axis = axisInFrame(constraint.axis);
      if (constraint.plane) delta.addScaledVector(axis, -delta.dot(axis));
      else delta.copy(axis.multiplyScalar(numeric ?? delta.dot(axis)));
      if (numeric !== undefined && constraint.plane) delta.normalize().multiplyScalar(numeric);
    } else if (numeric !== undefined) delta.set(numeric, 0, 0);
    if (constraint && !constraint.plane) {
      const axis = axisInFrame(constraint.axis), length = roundTranslation(delta.dot(axis));
      delta.copy(axis.multiplyScalar(length));
    } else if (constraint?.plane && orientation !== 'global' && motion.snap && numeric === undefined) {
      // Snap in the constrained frame so rounding cannot leave its plane.
      const axes = (["x", "y", "z"] as const).map(axis => axisInFrame(axis));
      const distances = axes.map((axis, index) => "xyz"[index] === constraint.axis ? 0 : roundTranslation(delta.dot(axis)));
      delta.set(0, 0, 0);
      axes.forEach((axis, index) => delta.addScaledVector(axis, distances[index]));
    } else delta.set(roundTranslation(delta.x), roundTranslation(delta.y), roundTranslation(delta.z));
    next.location = next.location.map((value, index) => value + delta.getComponent(index)) as [number, number, number];
  } else if (kind === "rotate") {
    const degrees = cadRotationGestureDegrees(motion);
    if (degrees % 360 === 0) return next;
    const axis = constraint ? axisInFrame(constraint.axis) : new THREE.Vector3(...motion.normal).normalize();
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(...base.rotation.map(THREE.MathUtils.degToRad) as [number, number, number], NATIVE_EULER_ORDER));
    rotation.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(degrees)));
    const e = new THREE.Matrix4().makeRotationFromQuaternion(rotation).elements;
    next.rotation = cadNativeEulerFromBasis({x:e[0],y:e[1],z:e[2]}, {x:e[4],y:e[5],z:e[6]}, {x:e[8],y:e[9],z:e[10]});
  } else {
    const factor = round(numeric ?? 1 + (motion.horizontal - motion.vertical) * .01 * fine, .1);
    const index = constraint ? "xyz".indexOf(constraint.axis) : -1;
    next.scale = base.scale.map((value, axis) => {
      const selected = !constraint || (constraint.plane ? axis !== index : axis === index);
      return selected ? value * (motion.numericScale?.[axis] ?? factor) : value;
    }) as [number, number, number];
  }
  return next;
}

export function cadTransformNumber(input: string): number | undefined {
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(input)) return undefined;
  const value = Number(input);
  return Number.isFinite(value) ? value : undefined;
}
