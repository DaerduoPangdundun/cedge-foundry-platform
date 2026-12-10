import * as THREE from 'three';
import type {CadViewportCamera} from './cadViewportCamera';

type XY = readonly [number, number];
type XYZ = readonly [number, number, number];
export interface CadTransformNavigationView {
  readonly center: XY;
  readonly zoom: number;
}
export interface CadTransformNavigationInput {
  readonly launch: XY;
  readonly center: XY;
  readonly factor: number;
  readonly virtualPrevious?: XY;
  readonly virtualAccumulated?: XY;
  readonly anglePrevious?: XY;
}
function tuple(value: unknown, size: number): value is readonly number[] {
  return Array.isArray(value) && value.length === size
    && Array.from({length: size}, (_, index) => index).every(index => Object.hasOwn(value, index)
      && typeof value[index] === 'number' && Number.isFinite(value[index]));
}

/** Read current cached camera matrices. Center uses Blender's absolute clip W
 * projection, while the view-update zoom measure includes inverse projection
 * scale only for orthographic views. No camera state is updated here. */
export function cadTransformNavigationView(camera: CadViewportCamera, pivot: XYZ, width: number, height: number): CadTransformNavigationView | null {
  if (!camera || !tuple(pivot, 3) || !Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0
    || ![camera.matrixWorld, camera.matrixWorldInverse, camera.projectionMatrix, camera.projectionMatrixInverse]
      .every(matrix => matrix && tuple(matrix.elements, 16))) return null;
  const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const clip = new THREE.Vector4(...pivot, 1).applyMatrix4(projection);
  if (![clip.x, clip.y, clip.w].every(Number.isFinite)) return null;
  const reciprocal = clip.w === 0 ? 0 : 1 / Math.abs(clip.w);
  const center: XY = [(clip.x * reciprocal + 1) * width / 2, (1 - clip.y * reciprocal) * height / 2];
  let zoom = Math.abs(clip.w > -1e-6 && clip.w < 1e-6 ? 1 : clip.w);
  if (camera instanceof THREE.OrthographicCamera) {
    const inverse = new THREE.Matrix4().multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse).elements;
    zoom *= Math.hypot(inverse[0]!, inverse[1]!, inverse[2]!);
  } else if (!(camera instanceof THREE.PerspectiveCamera)) return null;
  return tuple(center, 2) && Number.isFinite(zoom) && zoom > 0 ? {center, zoom} : null;
}

/** Mechanical transform_input_update mapping. This reprojects mouse state,
 * then the caller re-evaluates the original transform in the new view basis.
 * It intentionally does not preserve an old world-space rotation. */
export function cadRebaseTransformNavigationInput(input: CadTransformNavigationInput, next: {center: XY; zoomRatio: number}): CadTransformNavigationInput | null {
  if (!input || !next || !tuple(input.launch, 2) || !tuple(input.center, 2) || !tuple(next.center, 2)
    || !Number.isFinite(input.factor) || !Number.isFinite(next.zoomRatio) || next.zoomRatio <= 0
    || (input.virtualPrevious === undefined) !== (input.virtualAccumulated === undefined)
    || input.virtualPrevious !== undefined && !tuple(input.virtualPrevious, 2)
    || input.virtualAccumulated !== undefined && !tuple(input.virtualAccumulated, 2)
    || input.anglePrevious !== undefined && !tuple(input.anglePrevious, 2)) return null;
  const factor = input.factor * next.zoomRatio;
  const launch = input.launch.map((value, index) => next.center[index]! + next.zoomRatio * (value - input.center[index]!)) as [number, number];
  const virtualAccumulated = input.virtualAccumulated?.map((value, index) => input.virtualPrevious![index]!
    + next.zoomRatio * (value - input.virtualPrevious![index]!)) as [number, number] | undefined;
  const anglePrevious = input.anglePrevious?.map((value, index) => value + next.center[index]! - input.center[index]!) as [number, number] | undefined;
  if (!Number.isFinite(factor) || !tuple(launch, 2) || virtualAccumulated && !tuple(virtualAccumulated, 2)
    || anglePrevious && !tuple(anglePrevious, 2)) return null;
  return {
    launch, center: [...next.center], factor,
    ...(virtualAccumulated ? {virtualPrevious: [...input.virtualPrevious!] as [number, number], virtualAccumulated} : {}),
    ...(anglePrevious ? {anglePrevious} : {}),
  };
}
