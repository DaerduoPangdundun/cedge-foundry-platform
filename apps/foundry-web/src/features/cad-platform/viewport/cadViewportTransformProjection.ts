import * as THREE from 'three';
import type {CadViewportCamera} from './cadViewportCamera';
import type {CadTransformAxis, CadTransformConstraint} from '../modeling/cadObjectTransform';

type XYZ = readonly [number, number, number];
type XY = readonly [number, number];
export type CadTransformProjectionAxes = readonly [XYZ, XYZ, XYZ];
interface Frame {
  readonly camera: CadViewportCamera;
  readonly pivot: XYZ;
  readonly axes: CadTransformProjectionAxes;
}
export interface CadNearestTransformConstraintInput extends Frame {
  readonly width: number;
  readonly height: number;
  readonly launch: XY;
  readonly current: XY;
}
export interface CadTransformPointerWorldDeltaInput {
  readonly camera: CadViewportCamera;
  readonly pivot: XYZ;
  readonly width: number;
  readonly height: number;
  readonly deltaCSS: XY;
}
export interface CadTransformTranslationProjectionInput extends Frame {
  readonly constraint: CadTransformConstraint;
  /** Free world-space pointer displacement, already precision weighted. */
  readonly delta: XYZ;
}
const FLOAT_MIN = 1.1754943508222875e-38;
function finiteTuple(value: unknown, length: number): value is readonly number[] {
  return Array.isArray(value) && value.length === length
    && Array.from({length}, (_, index) => index).every(index => Object.hasOwn(value, index)
      && typeof value[index] === 'number' && Number.isFinite(value[index]));
}
function normalizeSource(vector: THREE.Vector3): THREE.Vector3 {
  const square = vector.lengthSq();
  return square > 1e-35 ? vector.multiplyScalar(1 / Math.sqrt(square)) : vector.set(0, 0, 0);
}
function view(camera: CadViewportCamera) {
  if (!camera || !finiteTuple(camera.matrixWorld?.elements, 16)) return null;
  const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const up = normalizeSource(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1));
  const backward = normalizeSource(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2));
  if (up.lengthSq() === 0 || backward.lengthSq() === 0) return null;
  return {eye, up, backward, orthographic: 'isOrthographicCamera' in camera && camera.isOrthographicCamera === true};
}
function basis(axes: CadTransformProjectionAxes): THREE.Matrix3 | null {
  if (!Array.isArray(axes) || axes.length !== 3
    || ![0, 1, 2].every(index => Object.hasOwn(axes, index) && finiteTuple(axes[index], 3))) return null;
  const [x, y, z] = axes;
  const matrix = new THREE.Matrix3().set(x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]);
  const determinant = matrix.determinant();
  return Number.isFinite(determinant) && determinant !== 0 ? matrix : null;
}
function projection(camera: CadViewportCamera) {
  if (!finiteTuple(camera.projectionMatrix?.elements, 16)
    || !finiteTuple(camera.projectionMatrixInverse?.elements, 16)
    || !finiteTuple(camera.matrixWorldInverse?.elements, 16)) return null;
  const matrix = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const determinant = matrix.determinant();
  if (!Number.isFinite(determinant) || determinant === 0) return null;
  // Inverse(P * View) = World * Inverse(P); avoid cancellation from view translation.
  const inverse = new THREE.Matrix4().multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
  return inverse.elements.every(Number.isFinite) ? {matrix, inverse} : null;
}

/** Projection uses source NOP rules: abs(clipW), no viewport/near/far clipping. */
function project(point: THREE.Vector3, matrix: THREE.Matrix4, width: number, height: number): XY {
  const clip = new THREE.Vector4(point.x, point.y, point.z, 1).applyMatrix4(matrix);
  const magnitude = Math.abs(clip.w), factor = magnitude !== 0 ? 1 / magnitude : 0;
  const x = width / 2 * (1 + clip.x * factor), y = height / 2 * (1 + clip.y * factor);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : [width / 2, height / 2];
}
/** Selects an unoriented projected axis line using the original transform launch point. */
export function cadNearestTransformConstraintAxis(input: CadNearestTransformConstraintInput): CadTransformAxis | null {
  if (!input || !view(input.camera) || !basis(input.axes) || !finiteTuple(input.pivot, 3)
    || !finiteTuple(input.launch, 2) || !finiteTuple(input.current, 2)
    || !Number.isFinite(input.width) || input.width <= 0 || !Number.isFinite(input.height) || input.height <= 0) return null;
  const matrices = projection(input.camera);
  if (!matrices) return null;
  const {matrix, inverse} = matrices, pivot = new THREE.Vector3(...input.pivot);
  const clipW = new THREE.Vector4(...input.pivot, 1).applyMatrix4(matrix).w;
  const scale = new THREE.Vector3().setFromMatrixColumn(inverse, 0).length() * 2 / input.width * clipW * 30;
  if (!Number.isFinite(scale)) return null;
  const center = project(pivot, matrix, input.width, input.height);
  const mouse = new THREE.Vector2(input.current[0] - input.launch[0], input.launch[1] - input.current[1]);
  if (![mouse.x, mouse.y].every(Number.isFinite)) return null;
  const distances = input.axes.map(axis => {
    const endpoint = pivot.clone().addScaledVector(new THREE.Vector3(...axis), scale);
    const screen = project(endpoint, matrix, input.width, input.height);
    const direction = new THREE.Vector2(screen[0] - center[0], screen[1] - center[1]);
    const length = direction.length();
    if (length <= .001) return 1e10;
    direction.divideScalar(length);
    return mouse.clone().addScaledVector(direction, -mouse.dot(direction)).length();
  });
  if (!distances.every(Number.isFinite)) return null;
  if (distances[0]! <= distances[1]! && distances[0]! <= distances[2]!) return 'x';
  return distances[1]! <= distances[0]! && distances[1]! <= distances[2]! ? 'y' : 'z';
}
/** Source pivot-depth gain, using accumulated CSS pointer movement once. */
export function cadTransformPointerWorldDelta(input: CadTransformPointerWorldDeltaInput): [number, number, number] | null {
  if (!input || !view(input.camera) || !finiteTuple(input.pivot, 3) || !finiteTuple(input.deltaCSS, 2)
    || !Number.isFinite(input.width) || input.width <= 0 || !Number.isFinite(input.height) || input.height <= 0) return null;
  const matrices = projection(input.camera);
  if (!matrices) return null;
  const {matrix, inverse} = matrices;
  let depth = new THREE.Vector4(...input.pivot, 1).applyMatrix4(matrix).w;
  if (depth < 1e-6 && depth > -1e-6) depth = 1;
  if (depth < 0) depth = -depth;
  const dx = 2 * input.deltaCSS[0] * depth / input.width;
  const dy = -2 * input.deltaCSS[1] * depth / input.height;
  const delta = new THREE.Vector3().setFromMatrixColumn(inverse, 0).multiplyScalar(dx)
    .addScaledVector(new THREE.Vector3().setFromMatrixColumn(inverse, 1), dy);
  return delta.toArray().every(Number.isFinite) ? delta.toArray() : null;
}

/** Returns the source view correction before increment snapping and per-object Local mapping. */
export function cadProjectTransformTranslation(input: CadTransformTranslationProjectionInput): [number, number, number] | null {
  if (!input || !finiteTuple(input.delta, 3) || !finiteTuple(input.pivot, 3)) return null;
  const camera = view(input.camera), frame = basis(input.axes);
  if (!camera || !frame) return null;
  const delta = new THREE.Vector3(...input.delta), constraint = input.constraint;
  if (constraint === null) return delta.toArray();
  if (!constraint || !['x', 'y', 'z'].includes(constraint.axis) || typeof constraint.plane !== 'boolean') return null;
  const index = 'xyz'.indexOf(constraint.axis);
  const components = delta.clone().applyMatrix3(frame.clone().invert());
  for (let axis = 0; axis < 3; axis++) {
    if (constraint.plane ? axis === index : axis !== index) components.setComponent(axis, 0);
  }
  const fallback = components.applyMatrix3(frame);
  const pivot = new THREE.Vector3(...input.pivot);
  const viewVector = (position: THREE.Vector3) => camera.orthographic
    ? camera.backward.clone() : normalizeSource(camera.eye.clone().sub(position));
  const selectedAxis = new THREE.Vector3(...input.axes[index]!);
  if (constraint.plane) {
    const selected = [0, 1, 2].filter(axis => axis !== index);
    const normal = normalizeSource(new THREE.Vector3(...input.axes[selected[0]!]!)
      .cross(new THREE.Vector3(...input.axes[selected[1]!]!)));
    if (fallback.x === 0 && fallback.y === 0 && fallback.z === 0
      || Math.abs(normal.dot(viewVector(pivot))) < .001) return fallback.toArray();
    const position = pivot.clone().add(delta), direction = viewVector(position);
    const denominator = normal.dot(direction);
    if (denominator === 0) return fallback.toArray();
    const factor = -normal.dot(position.clone().sub(pivot)) / denominator;
    const result = delta.clone().addScaledVector(direction, factor);
    return result.toArray().every(Number.isFinite) ? result.toArray() : null;
  }
  if (delta.x === 0 && delta.y === 0 && delta.z === 0) return fallback.toArray();
  // Fixed source keeps the view-depth magnitude at least one world unit here.
  const depth = Math.abs(pivot.clone().sub(camera.eye).dot(camera.backward));
  if (depth < 1) pivot.addScaledVector(camera.backward, -(1 - depth));
  const normalizedAxis = normalizeSource(selectedAxis.clone());
  const positive = normalizedAxis.dot(camera.backward) >= 0;
  const distance = positive ? normalizedAxis.distanceTo(camera.backward) : normalizedAxis.distanceTo(camera.backward.clone().negate());
  let angle = positive ? 2 * Math.asin(THREE.MathUtils.clamp(distance / 2, -1, 1))
    : Math.PI - 2 * Math.asin(THREE.MathUtils.clamp(distance / 2, -1, 1));
  if (angle > Math.PI / 2) angle = Math.PI - angle;
  if (angle < THREE.MathUtils.degToRad(5)) {
    const projected = camera.up.clone().multiplyScalar(delta.dot(camera.up));
    const factor = camera.up.dot(projected) * 2;
    const signedSquare = factor < 0 ? factor * -factor : factor * factor;
    const result = normalizedAxis.multiplyScalar(-signedSquare);
    return result.toArray().every(Number.isFinite) ? result.toArray() : null;
  }
  const plane = viewVector(pivot).cross(selectedAxis);
  const projected = plane.x === 0 && plane.y === 0 && plane.z === 0 ? new THREE.Vector3()
    : plane.clone().multiplyScalar(delta.dot(plane) / plane.lengthSq());
  const position = pivot.clone().add(delta.clone().sub(projected));
  const direction = viewVector(position), factor = selectedAxis.dot(direction);
  if (1 - Math.abs(factor) < .0002) return selectedAxis.multiplyScalar(factor > 0 ? 1e9 : -1e9).toArray();
  // BLI ray parameters are unrestricted; Three.Ray's positive-t intersection is different.
  const normal = direction.clone().cross(selectedAxis), square = normal.lengthSq();
  if (square < FLOAT_MIN) return fallback.toArray();
  const offset = position.clone().sub(pivot), difference = normal.clone().sub(offset);
  const numerator = difference.cross(direction).dot(normal);
  const result = selectedAxis.multiplyScalar(numerator / square);
  return result.toArray().map(value => Number.isFinite(value) ? value : 0) as [number, number, number];
}
/** The caller chooses the reference axis, or the first selected Local object's axis. */
export function cadTransformConstraintRotationSign(input: {camera: CadViewportCamera; pivot: XYZ; axis: XYZ}): 1 | -1 | null {
  if (!input || !finiteTuple(input.pivot, 3) || !finiteTuple(input.axis, 3)) return null;
  const camera = view(input.camera);
  if (!camera || new THREE.Vector3(...input.axis).lengthSq() === 0) return null;
  const direction = camera.orthographic ? camera.backward : normalizeSource(camera.eye.clone().sub(new THREE.Vector3(...input.pivot)));
  return new THREE.Vector3(...input.axis).dot(direction) > 0 ? -1 : 1;
}
