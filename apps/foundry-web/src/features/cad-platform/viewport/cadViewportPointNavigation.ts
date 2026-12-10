import * as THREE from 'three';
import type {CadViewportCamera} from './cadViewportCamera';

type XYZ = [number, number, number];

function finitePoint(value: unknown): value is readonly [number, number, number] {
  if (!Array.isArray(value) || value.length !== 3) return false;
  for (let index = 0; index < 3; index++) {
    if (!Object.hasOwn(value, index) || typeof value[index] !== 'number' || !Number.isFinite(value[index])) return false;
  }
  return true;
}

/** Translate an owned unparented camera and its world target together.
 * Quaternion/up, projection, zoom and clip remain untouched.
 */
export function cadCenterViewportAtWorldPoint(
  camera: CadViewportCamera,
  target: THREE.Vector3,
  point: readonly [number, number, number],
): boolean {
  if (!(camera instanceof THREE.PerspectiveCamera || camera instanceof THREE.OrthographicCamera)
    || camera.parent !== null || !camera.matrixAutoUpdate || !(target instanceof THREE.Vector3)
    || !finitePoint(point)) return false;
  if (![...camera.position.toArray(), ...target.toArray(), ...camera.quaternion.toArray(), ...camera.up.toArray(), ...camera.scale.toArray()].every(Number.isFinite)
    || !Number.isFinite(camera.zoom) || camera.zoom <= 0
    || !camera.projectionMatrix.elements.every(Number.isFinite)) return false;
  if (point[0] === target.x && point[1] === target.y && point[2] === target.z) return true;
  const x = point[0] + (camera.position.x - target.x);
  const y = point[1] + (camera.position.y - target.y);
  const z = point[2] + (camera.position.z - target.z);
  if (![x, y, z].every(Number.isFinite)) return false;
  if (x === point[0] && y === point[1] && z === point[2]
    && (camera.position.x !== target.x || camera.position.y !== target.y || camera.position.z !== target.z)) return false;
  camera.position.set(x, y, z);
  target.set(point[0], point[1], point[2]);
  camera.updateMatrixWorld(true);
  return true;
}

function unit(x: number, y: number, z: number): XYZ | null {
  if (![x, y, z].every(Number.isFinite)) return null;
  const scale = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
  if (scale === 0) return null;
  // Scale first to handle subnormals and norms larger than MAX_VALUE.
  const a = x / scale;
  const b = y / scale;
  const c = z / scale;
  const length = Math.hypot(a, b, c);
  return [a / length, b / length, c / length];
}

/** Resolve a Euclidean surface distance or the prior point's view-depth plane.
 * Only undefined means miss. Invalid explicit hits retain their failure result.
 */
export function cadResolveViewportDepthPoint(
  ray: THREE.Ray,
  previousPoint: readonly [number, number, number],
  viewNormal: THREE.Vector3,
  surfaceDistance?: number,
): readonly [number, number, number] | null {
  if (!finitePoint(previousPoint)) return null;
  const origin: XYZ = [ray?.origin?.x, ray?.origin?.y, ray?.origin?.z];
  if (!origin.every(Number.isFinite)) return null;
  const direction = unit(ray?.direction?.x, ray?.direction?.y, ray?.direction?.z);
  const normal = unit(viewNormal?.x, viewNormal?.y, viewNormal?.z);
  if (!direction || !normal) return null;
  let distance: number;
  const miss = surfaceDistance === undefined;
  if (!miss) {
    if (!Number.isFinite(surfaceDistance) || surfaceDistance < 0) return null;
    distance = surfaceDistance;
  } else {
    const denominator = normal[0] * direction[0] + normal[1] * direction[1] + normal[2] * direction[2];
    // Coplanar parallel rays also have no unique depth-preserving intersection.
    if (denominator === 0) return null;
    const numerator = normal[0] * (previousPoint[0] - origin[0])
      + normal[1] * (previousPoint[1] - origin[1]) + normal[2] * (previousPoint[2] - origin[2]);
    distance = numerator / denominator;
    if (!Number.isFinite(distance) || distance < 0) return null;
  }
  const position: XYZ = [
    origin[0] + direction[0] * distance,
    origin[1] + direction[1] * distance,
    origin[2] + direction[2] * distance,
  ];
  if (!finitePoint(position)) return null;
  if (miss) {
    const dx = position[0] - previousPoint[0];
    const dy = position[1] - previousPoint[1];
    const dz = position[2] - previousPoint[2];
    const residual = normal[0] * dx + normal[1] * dy + normal[2] * dz;
    const scale = Math.max(1, ...position.map(Math.abs), ...previousPoint.map(Math.abs),
      Math.abs(normal[0] * dx) + Math.abs(normal[1] * dy) + Math.abs(normal[2] * dz));
    // Output-sized residual prevents catastrophic origin+t cancellation.
    if (!Number.isFinite(residual) || Math.abs(residual) > 128 * Number.EPSILON * scale) return null;
  }
  return Object.freeze(position);
}
