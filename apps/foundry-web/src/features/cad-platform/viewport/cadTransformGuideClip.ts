import {WebGPUCoordinateSystem} from 'three';
import type {CadViewportCamera} from './cadViewportCamera';

type XYZ = readonly [number, number, number];
type Vector4 = [number, number, number, number];
export type CadTransformGuideSegment = {start: [number, number, number]; end: [number, number, number]};

function denseFinite(value: readonly number[], length: number) {
  return value.length === length && Array.from({length}, (_, i) => Object.hasOwn(value, i) && Number.isFinite(value[i])).every(Boolean);
}
function project(matrix: readonly number[], point: XYZ, w: number): Vector4 {
  return [0, 1, 2, 3].map(row => matrix[row]!*point[0]+matrix[row+4]!*point[1]+matrix[row+8]!*point[2]+matrix[row+12]!*w) as Vector4;
}

/** Clips an infinite line against the actual camera frustum. Endpoints are WORLD coordinates. */
export function cadClipTransformGuideLine(origin: XYZ, direction: XYZ, camera: CadViewportCamera): CadTransformGuideSegment | null {
  if (!denseFinite(origin, 3) || !denseFinite(direction, 3)
      || !camera || !(('isPerspectiveCamera' in camera && camera.isPerspectiveCamera)
        || ('isOrthographicCamera' in camera && camera.isOrthographicCamera))) return null;
  const world = camera.matrixWorld.elements, view = camera.matrixWorldInverse.elements, projection = camera.projectionMatrix.elements;
  if (![world, view, projection].every(matrix => denseFinite(matrix, 16))) return null;
  const magnitude = Math.max(...direction.map(Math.abs));
  if (magnitude === 0) return null;
  const scaled = direction.map(value => value/magnitude), length = Math.hypot(...scaled);
  const unit = scaled.map(value => value/length) as [number, number, number];
  const position = [world[12]!, world[13]!, world[14]!] as XYZ;
  const relative = origin.map((value, i) => value-position[i]!) as [number, number, number];
  // Rebase close to the camera before intersecting, avoiding enormous cancelling endpoints.
  const offset = relative.reduce((sum, value, i) => sum+value*unit[i]!, 0);
  const base = relative.map((value, i) => value-offset*unit[i]!) as [number, number, number];
  if (![offset, ...base].every(Number.isFinite)) return null;
  const cameraOrigin = project(view, base, 0).slice(0, 3) as [number, number, number];
  const cameraDirection = project(view, unit, 0).slice(0, 3) as [number, number, number];
  const startClip = project(projection, cameraOrigin, 1), deltaClip = project(projection, cameraDirection, 0);
  if (![...startClip, ...deltaClip].every(Number.isFinite)) return null;
  let low = -Infinity, high = Infinity;
  const planes = [[1,0,0,1],[-1,0,0,1],[0,1,0,1],[0,-1,0,1],
    camera.coordinateSystem === WebGPUCoordinateSystem || camera.reversedDepth ? [0,0,1,0] : [0,0,1,1],[0,0,-1,1]];
  for (const plane of planes) {
    const a = plane.reduce((sum, value, i) => sum+value*startClip[i]!, 0);
    const b = plane.reduce((sum, value, i) => sum+value*deltaClip[i]!, 0);
    if (b === 0) { if (a < 0) return null; continue; }
    const bound = -a/b;
    if (b > 0) low = Math.max(low, bound); else high = Math.min(high, bound);
    if (low >= high) return null;
  }
  if (![low, high].every(Number.isFinite)) return null;
  const ndc = (t: number) => {
    const clip = startClip.map((value, i) => value+t*deltaClip[i]!);
    return [clip[0]!/clip[3]!, clip[1]!/clip[3]!];
  };
  const first = ndc(low), last = ndc(high);
  if (![...first, ...last].every(Number.isFinite) || Math.hypot(first[0]!-last[0]!, first[1]!-last[1]!) <= 128*Number.EPSILON) return null;
  const endpoint = (t: number) => base.map((value, i) => position[i]!+value+t*unit[i]!) as [number, number, number];
  const start = endpoint(low), end = endpoint(high);
  return [...start, ...end].every(Number.isFinite) ? {start, end} : null;
}
