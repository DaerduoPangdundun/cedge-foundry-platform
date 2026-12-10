import * as THREE from 'three';
import {cadValid3dCursorRotation, type Cad3dCursorPosition, type Cad3dCursorRotation} from './cad3dCursor';
import {
  cadCopyTransform, cadIdentityTransform, cadSnapTranslationComponent, cadSnapTransformIncrement, type CadTransformConstraint, type CadTransformKind, type CadTransformMotion,
} from './cadObjectTransform';
import {cadObjectGroupPivot, type CadObjectGroupMember, type CadObjectGroupPivotMode} from './cadObjectGroupTransform';
import {cadEvaluateObjectGroupGesture, type CadObjectGroupGestureResult} from './cadObjectGroupGesture';
import type {CadTransformOrientation} from './cadTransformOrientation';
import {cadResolveTransformReferences,type CadTransformReferences} from './cadTransformReferences';

type XYZ = readonly [number, number, number];
type XYZW = readonly [number, number, number, number];
export type CadTransformGizmoAxis = 'X' | 'Y' | 'Z' | 'XY' | 'YZ' | 'XZ' | 'XYZ' | 'E' | 'XYZE';
export type CadTransformGizmoPose = Readonly<{position: XYZ; quaternion: XYZW; scale: XYZ}>;
export type CadTransformGizmoFrameInput = {
  members: readonly CadObjectGroupMember[];
  activeId: string;
  pivotMode: CadObjectGroupPivotMode;
  orientation: CadTransformOrientation;
  cursorPosition?: Cad3dCursorPosition;
  cursorRotation?: Cad3dCursorRotation;
  references?: CadTransformReferences;
};
export type CadTransformGizmoGestureInput = CadTransformGizmoFrameInput & {
  kind: CadTransformKind;
  axis: CadTransformGizmoAxis;
  original: CadTransformGizmoPose;
  current: CadTransformGizmoPose;
  snap?: boolean;
  translationSnapStep?: number;
};
export type CadTransformGizmoGestureResult = CadObjectGroupGestureResult & {
  constraint: CadTransformConstraint;
  proxyPose: CadTransformGizmoPose;
};

// These bounds cover quaternion normalization/composition roundoff. Native TRS
// acceptance continues to use its own unchanged orthogonality/reconstruction gates.
const quaternionError = 128 * Number.EPSILON;
const kinds = ['translate', 'rotate', 'scale'] as const;
const frameAxes = ['X', 'Y', 'Z'] as const;
const planeAxes = ['XY', 'YZ', 'XZ'] as const;

function tuple(value: unknown, length: number): value is readonly number[] {
  return Array.isArray(value) && value.length === length
    && Array.from({length}, (_, index) => index).every(index => Object.hasOwn(value, index)
      && typeof value[index] === 'number' && Number.isFinite(value[index]));
}

function validPose(value: CadTransformGizmoPose | undefined): value is CadTransformGizmoPose {
  return !!value && tuple(value.position, 3) && tuple(value.quaternion, 4) && tuple(value.scale, 3)
    && Math.abs(value.quaternion.reduce((sum, component) => sum + component * component, 0) - 1) <= quaternionError;
}

function quaternion(values: XYZW): THREE.Quaternion {
  return new THREE.Quaternion(...values).normalize();
}

function sameQuaternion(a: THREE.Quaternion, b: THREE.Quaternion, tolerance = 0): boolean {
  const first = a.toArray(), second = b.toArray();
  return first.every((value, index) => Math.abs(value - second[index]!) <= tolerance)
    || first.every((value, index) => Math.abs(value + second[index]!) <= tolerance);
}

function copyPose(value: CadTransformGizmoPose): CadTransformGizmoPose {
  return {position: [...value.position], quaternion: [...value.quaternion], scale: [...value.scale]};
}

/** The visible frame uses the active object's orientation for Local. Actual
 * constrained Local motion remains delegated to each member's native basis. */
export function cadTransformGizmoFrame(input: CadTransformGizmoFrameInput): CadTransformGizmoPose | null {
  if (!input || !['global', 'local', 'cursor'].includes(input.orientation)) return null;
  const anchor = cadObjectGroupPivot(input.members, input.activeId, input.pivotMode, input.cursorPosition,input.references);
  if (!anchor || input.orientation === 'cursor' && !cadValid3dCursorRotation(input.cursorRotation)) return null;
  if (input.members.some((member, index) => !Object.hasOwn(input.members, index)
    || member.transform && ![member.transform.location, member.transform.rotation, member.transform.scale].every(value => tuple(value, 3)))) return null;
  const resolved = cadResolveTransformReferences(input.members,input.activeId,input.references);
  if(!resolved)return null;
  const rotation = input.orientation === 'cursor' ? input.cursorRotation!
    : input.orientation === 'local' ? cadCopyTransform(resolved.orientation?.transform).rotation : [0, 0, 0];
  const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    ...rotation.map(THREE.MathUtils.degToRad) as [number, number, number], 'ZYX',
  )).normalize();
  return {position: [...anchor], quaternion: orientation.toArray() as [number, number, number, number], scale: [1, 1, 1]};
}

function constraintFor(axis: CadTransformGizmoAxis, orientation: CadTransformOrientation): CadTransformConstraint {
  if (axis === 'XYZ' || axis === 'E' || axis === 'XYZE') return null;
  const plane = axis.length === 2;
  const excluded = plane ? frameAxes.find(value => !axis.includes(value))! : axis;
  return {
    axis: excluded.toLowerCase() as 'x' | 'y' | 'z', plane, local: orientation === 'local',
    ...(orientation === 'cursor' ? {orientation: 'cursor' as const} : {}),
  };
}

function selectedAxes(axis: CadTransformGizmoAxis): readonly number[] {
  return frameAxes.flatMap((value, index) => axis.includes(value) ? [index] : []);
}

function allowedAxis(kind: CadTransformKind, axis: CadTransformGizmoAxis): boolean {
  return frameAxes.some(value => value === axis)
    || (kind === 'rotate' ? axis === 'E' || axis === 'XYZE'
      : axis === 'XYZ' || planeAxes.some(value => value === axis));
}

const quantize = (value: number, step: number, snap: boolean | undefined) => snap ? Math.round(value / step) * step : value;

/** Converts a public TransformControls proxy pose into one strict native batch.
 * Proxy pose is presentation data and never becomes a native model component. */
export function cadEvaluateTransformGizmoGesture(input: CadTransformGizmoGestureInput): CadTransformGizmoGestureResult {
  const frame = cadTransformGizmoFrame(input);
  const safePose = frame ?? {position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1]} as const;
  let constraint: CadTransformConstraint = null;
  const invalid = (): CadTransformGizmoGestureResult => ({
    valid: false, reason: 'invalid', virtual: cadIdentityTransform(), anchor: frame ? [...frame.position] : null,
    changed: false, displayValue: '', constraint, proxyPose: copyPose(safePose),
  });
  if (!frame || !input || !kinds.some(kind => kind === input.kind) || !allowedAxis(input.kind, input.axis)
    || !validPose(input.original) || !validPose(input.current)) return invalid();
  constraint = constraintFor(input.axis, input.orientation);
  const original = input.original, current = input.current;
  const originalQuaternion = quaternion(original.quaternion);
  const currentQuaternion = quaternion(current.quaternion);
  if (!original.position.every((value, index) => value === frame.position[index])
    || !original.scale.every(value => value === 1)
    || !sameQuaternion(originalQuaternion, quaternion(frame.quaternion), quaternionError)) return invalid();
  if (input.kind !== 'translate' && !current.position.every((value, index) => value === original.position[index])) return invalid();
  if (input.kind !== 'scale' && !current.scale.every((value, index) => value === original.scale[index])) return invalid();
  if (input.kind !== 'rotate' && !sameQuaternion(originalQuaternion, currentQuaternion, quaternionError)) return invalid();

  const motion: CadTransformMotion = {
    horizontal: 0, vertical: 0, unitsPerPixel: 1,
    right: [1, 0, 0], up: [0, 1, 0], normal: [0, 0, 1],
    constraint, componentSpace: input.orientation, cursorRotation: input.cursorRotation,
  };
  let proxyPose = copyPose(frame);
  if (input.kind === 'translate') {
    const translationStep = input.translationSnapStep === undefined ? .1 : input.translationSnapStep;
    const delta = new THREE.Vector3(...current.position).sub(new THREE.Vector3(...original.position));
    const components = delta.applyQuaternion(originalQuaternion.clone().conjugate()).toArray();
    const selected = selectedAxes(input.axis);
    const values = components.map((value, index) => selected.includes(index) ? (input.snap ? cadSnapTranslationComponent(value, translationStep) : value) : 0) as [number, number, number];
    const world = new THREE.Vector3(...values).applyQuaternion(originalQuaternion);
    // The center handle is a common screen-plane translation even when the
    // visible frame is Local. Axis/plane handles retain native Local semantics.
    motion.numericTranslation = constraint ? values : world.toArray() as [number, number, number];
    if (!constraint) motion.componentSpace = 'global';
    proxyPose = {...proxyPose, position: original.position.map((value, index) => value + world.getComponent(index)) as [number, number, number]};
  } else if (input.kind === 'rotate') {
    const delta = currentQuaternion.clone().multiply(originalQuaternion.clone().conjugate()).normalize();
    if (delta.w < 0) delta.set(-delta.x, -delta.y, -delta.z, -delta.w);
    let axis = new THREE.Vector3(0, 0, 1), angle = 0;
    if (!sameQuaternion(originalQuaternion, currentQuaternion)) {
      if (constraint) {
        axis.set(input.axis === 'X' ? 1 : 0, input.axis === 'Y' ? 1 : 0, input.axis === 'Z' ? 1 : 0).applyQuaternion(originalQuaternion);
        const vector = new THREE.Vector3(delta.x, delta.y, delta.z);
        const signed = vector.dot(axis);
        if (vector.clone().addScaledVector(axis, -signed).length() > quaternionError) return invalid();
        angle = 2 * Math.atan2(signed, delta.w);
      } else {
        axis.set(delta.x, delta.y, delta.z);
        const length = axis.length();
        if (length > 0) {axis.divideScalar(length); angle = 2 * Math.atan2(length, delta.w);}
      }
    }
    const rawDegrees = THREE.MathUtils.radToDeg(angle);
    const degrees = input.snap ? cadSnapTransformIncrement(rawDegrees, 15) : rawDegrees;
    motion.numeric = degrees;
    motion.normal = axis.toArray() as [number, number, number];
    const resultQuaternion = new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(degrees)).multiply(originalQuaternion).normalize();
    proxyPose = {...proxyPose, quaternion: resultQuaternion.toArray() as [number, number, number, number]};
  } else {
    const selected = selectedAxes(input.axis);
    const values = current.scale.map((value, index) => selected.includes(index)
      ? quantize(value / original.scale[index]!, .1, input.snap) : 1) as [number, number, number];
    motion.numericScale = values;
    proxyPose = {...proxyPose, scale: values};
  }
  const result = cadEvaluateObjectGroupGesture(
    input.members, input.activeId, input.pivotMode, input.kind, motion, input.cursorPosition,input.references,
  );
  return {...result, constraint, proxyPose: result.valid ? proxyPose : copyPose(frame)};
}
