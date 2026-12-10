import type {CadTransformMotion} from './cadObjectTransform';
import {CAD_GROUP_ORTHOGONAL_EPSILON} from './cadNativeTransformMatrix';

type XYZ = readonly [number, number, number];
export type CadObjectTrackballMotionResult = Readonly<{
  motion: CadTransformMotion;
  anglesRadians: readonly [number, number];
  displayDegrees: readonly [number, number];
}>;

function unit(value: unknown): XYZ | null {
  if (!Array.isArray(value) || value.length !== 3
    || ![0,1,2].every(axis => Object.hasOwn(value, axis) && Number.isFinite(value[axis]))) return null;
  const maximum = Math.max(Math.abs(value[0]), Math.abs(value[1]), Math.abs(value[2]));
  if (maximum === 0) return null;
  const x = value[0] / maximum, y = value[1] / maximum, z = value[2] / maximum;
  const length = Math.hypot(x, y, z);
  return Object.freeze([x / length, y / length, z / length] as const);
}

/** The caller supplies final precision/snap/numeric-resolved screen-axis radians.
 * Blender's object Trackball exponentiates their combined rotation vector once. */
export function cadObjectTrackballMotion(
  motion: CadTransformMotion,
  anglesRadians: readonly [number, number],
): CadObjectTrackballMotionResult | null {
  if (!motion || ![motion.horizontal, motion.vertical, motion.unitsPerPixel].every(Number.isFinite)
    || !Array.isArray(anglesRadians) || anglesRadians.length !== 2
    || ![0,1].every(axis => Object.hasOwn(anglesRadians, axis) && Number.isFinite(anglesRadians[axis]))) return null;
  const right = unit(motion.right), up = unit(motion.up);
  if (!right || !up || Math.abs(right[0] * up[0] + right[1] * up[1] + right[2] * up[2]) > CAD_GROUP_ORTHOGONAL_EPSILON) return null;
  const displayDegrees: [number, number] = [anglesRadians[0] * (180 / Math.PI), anglesRadians[1] * (180 / Math.PI)];
  if (!displayDegrees.every(Number.isFinite)) return null;
  const maximum = Math.max(Math.abs(anglesRadians[0]), Math.abs(anglesRadians[1]));
  let normal: XYZ = right;
  let angle = 0;
  if (maximum !== 0) {
    const first = anglesRadians[0] / maximum, second = anglesRadians[1] / maximum;
    const x = right[0] * first + up[0] * second;
    const y = right[1] * first + up[1] * second;
    const z = right[2] * first + up[2] * second;
    const length = Math.hypot(x, y, z);
    // In an orthonormal screen frame, this norm is independent of camera basis roundoff.
    const combined = Math.hypot(anglesRadians[0], anglesRadians[1]);
    if (!Number.isFinite(combined) || length === 0) return null;
    normal = Object.freeze([x / length, y / length, z / length] as const);
    // HUD retains both original values. Matrix evaluation needs only one turn.
    angle = (combined % (2 * Math.PI)) * (180 / Math.PI);
  }
  return Object.freeze({
    anglesRadians: Object.freeze([...anglesRadians] as [number, number]),
    displayDegrees: Object.freeze(displayDegrees),
    motion: {
      ...motion,
      right, up, normal,
      constraint: null,
      componentSpace: 'global',
      numeric: angle,
      numericTranslation: undefined,
      numericScale: undefined,
      cursorRotation: undefined,
      precise: false,
      snap: false,
    },
  });
}
