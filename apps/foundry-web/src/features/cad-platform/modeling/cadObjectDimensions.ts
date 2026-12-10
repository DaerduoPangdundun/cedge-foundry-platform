import type {CadModelComponent, CadModelMesh, CadModelResult, CadObjectTransform} from './cadModelingContracts';
import {cadCopyTransform, cadTransformMatrix, cadValidTransform} from './cadObjectTransform';

type XYZ = readonly [number, number, number];
const AXES = [0, 1, 2] as const;
const NATIVE_SCALE_MINIMUM = .000001;
const NATIVE_SCALE_MAXIMUM = 10000;
export interface CadObjectDimensions {
  readonly basis: 'component-mesh';
  readonly spans: XYZ;
  readonly dimensions: XYZ;
  readonly editable: readonly [boolean, boolean, boolean];
}

function sameValue(left: unknown, right: unknown): boolean {
  if (typeof left === 'number' || typeof right === 'number') {
    return typeof left === 'number' && typeof right === 'number'
      && Number.isFinite(left) && Number.isFinite(right) && left === right;
  }
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  if (Array.isArray(left) && Array.isArray(right) && left.length !== right.length) return false;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every(key => Object.hasOwn(right, key)
    && sameValue((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]));
}

/** Translation cancels in differences from the first accepted world vertex.
 * Inverse rotation and scale recover a translated local bbox with identical spans. */
function localSpans(mesh: CadModelMesh, transform: CadObjectTransform): XYZ | null {
  if (!Array.isArray(mesh.vertices) || !mesh.vertices.length) return null;
  const rotation = cadTransformMatrix({location: [0,0,0], rotation: transform.rotation, scale: [1,1,1]}).elements;
  const minimum = [Infinity, Infinity, Infinity];
  const maximum = [-Infinity, -Infinity, -Infinity];
  let origin: XYZ | undefined;
  for (const point of mesh.vertices) {
    if (!Array.isArray(point) || point.length !== 3
      || !AXES.every(axis => Object.hasOwn(point, axis) && Number.isFinite(point[axis]))) return null;
    origin ??= point;
    const dx = point[0] - origin[0];
    const dy = point[1] - origin[1];
    const dz = point[2] - origin[2];
    for (const axis of AXES) {
      const offset = axis * 4;
      const value = (rotation[offset]! * dx + rotation[offset + 1]! * dy + rotation[offset + 2]! * dz) / transform.scale[axis];
      if (!Number.isFinite(value)) return null;
      minimum[axis] = Math.min(minimum[axis]!, value);
      maximum[axis] = Math.max(maximum[axis]!, value);
    }
  }
  const spans: [number, number, number] = [maximum[0]! - minimum[0]!, maximum[1]! - minimum[1]!, maximum[2]! - minimum[2]!];
  if (!spans.every(value => Number.isFinite(value) && value >= 0)) return null;
  return Object.freeze(spans);
}

/** Evaluated component-mesh local spans, projected through current positive scale.
 * Shape edits invalidate the accepted basis until geometry is generated again. */
export function cadObjectDimensions(
  result: CadModelResult | null | undefined,
  current: CadModelComponent | undefined,
): CadObjectDimensions | null {
  try {
    if (!result || result.ok !== true || result.geometry?.valid !== true
      || result.parameters?.units !== 'm' || !Array.isArray(result.parameters.components)
      || !Array.isArray(result.componentMeshes) || !current || typeof current.id !== 'string' || !current.id) return null;
    const accepted = result.parameters.components.filter(component => component?.id === current.id);
    const meshes = result.componentMeshes.filter(mesh => mesh?.id === `${current.id}_0`);
    if (accepted.length !== 1 || meshes.length !== 1) return null;
    const {transform: acceptedTransform, ...acceptedShape} = accepted[0]!;
    const {transform: currentTransform, ...currentShape} = current;
    if (!sameValue(acceptedShape, currentShape)) return null;
    const original = cadCopyTransform(acceptedTransform);
    const next = cadCopyTransform(currentTransform);
    if (!cadValidTransform(original) || !cadValidTransform(next)) return null;
    const spans = localSpans(meshes[0]!, original);
    if (!spans) return null;
    const dimensions: [number, number, number] = [spans[0] * next.scale[0], spans[1] * next.scale[1], spans[2] * next.scale[2]];
    if (!dimensions.every(Number.isFinite)) return null;
    const editable: [boolean, boolean, boolean] = [false, false, false];
    for (const axis of AXES) {
      const minimum = spans[axis] * NATIVE_SCALE_MINIMUM;
      const maximum = spans[axis] * NATIVE_SCALE_MAXIMUM;
      editable[axis] = dimensions[axis] > 0 && minimum > 0 && Number.isFinite(maximum);
    }
    return Object.freeze({
      basis: 'component-mesh' as const,
      spans,
      dimensions: Object.freeze(dimensions),
      editable: Object.freeze(editable),
    });
  } catch {
    return null;
  }
}

/** Plan one absolute dimension edit through the corresponding native scale axis. */
export function cadPlanObjectDimension(
  result: CadModelResult | null | undefined,
  current: CadModelComponent,
  axis: 0 | 1 | 2,
  desiredMetres: number,
): CadModelComponent | null {
  try {
    if (!AXES.includes(axis) || !Number.isFinite(desiredMetres) || desiredMetres <= 0) return null;
    const basis = cadObjectDimensions(result, current);
    if (!basis || !basis.editable[axis]) return null;
    if (desiredMetres === basis.dimensions[axis]) return current;
    const transform = cadCopyTransform(current.transform);
    const span = basis.spans[axis];
    // Preserve exact legal endpoint requests despite multiply/divide rounding.
    if (desiredMetres === span * NATIVE_SCALE_MINIMUM) transform.scale[axis] = NATIVE_SCALE_MINIMUM;
    else if (desiredMetres === span * NATIVE_SCALE_MAXIMUM) transform.scale[axis] = NATIVE_SCALE_MAXIMUM;
    else transform.scale[axis] = desiredMetres / span;
    if (!cadValidTransform(transform)) return null;
    return {...current, transform};
  } catch {
    return null;
  }
}
