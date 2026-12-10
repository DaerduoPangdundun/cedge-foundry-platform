import * as THREE from 'three';
import type {CadModelView} from './cadViewportCamera';
import {cadViewportAxisViewQuaternion, type CadViewportAxisRoll} from './cadViewportAxisSnap';

export type CadViewportRelativeDirection = 'north' | 'south' | 'east' | 'west';
export type CadViewportRelativeAxisResult = Readonly<{
  quaternion: THREE.Quaternion;
  designation: Exclude<CadModelView, 'isometric'>;
  axisRoll: CadViewportAxisRoll;
}>;

const designations = ['front', 'back', 'left', 'right', 'top', 'bottom'] as const;
const frames: CadViewportRelativeAxisResult[] = [];
for (const designation of designations) {
  for (const axisRoll of [0, 1, 2, 3] as const) {
    frames.push({designation, axisRoll, quaternion: cadViewportAxisViewQuaternion(designation, axisRoll)});
  }
}

/** Blender relative axis command, evaluated from the current camera frame. */
export function cadViewportRelativeAxis(
  quaternion: THREE.Quaternion,
  direction: CadViewportRelativeDirection,
  orbitStyle: 'turntable' | 'trackball' = 'turntable',
): CadViewportRelativeAxisResult | null {
  if (!quaternion.toArray().every(Number.isFinite)
    || !['turntable', 'trackball'].includes(orbitStyle)
    || !['north', 'south', 'east', 'west'].includes(direction)) return null;
  const magnitude = Math.max(...quaternion.toArray().map(Math.abs));
  if (magnitude === 0) return null;
  const current = new THREE.Quaternion(
    quaternion.x / magnitude, quaternion.y / magnitude,
    quaternion.z / magnitude, quaternion.w / magnitude,
  ).normalize();
  const horizontal = direction === 'east' || direction === 'west';
  const axis = new THREE.Vector3(horizontal ? 0 : 1, horizontal ? 1 : 0, 0).applyQuaternion(current);
  // Source uses world-to-view q * rotation. Camera-to-world takes its inverse.
  const angle = direction === 'north' || direction === 'west' ? Math.PI / 2 : -Math.PI / 2;
  const tested = current.clone().premultiply(new THREE.Quaternion().setFromAxisAngle(axis, angle)).normalize();
  let nearest = frames[0];
  let bestAngle = Infinity;
  for (const frame of frames) {
    const angle = tested.angleTo(frame.quaternion);
    // Preserve source table order when candidate angles are exactly equal.
    if (angle < bestAngle) {
      nearest = frame;
      bestAngle = angle;
    }
  }
  const axisRoll = orbitStyle === 'trackball' || nearest.designation === 'top' || nearest.designation === 'bottom' ? nearest.axisRoll : 0;
  return {
    designation: nearest.designation,
    axisRoll,
    quaternion: cadViewportAxisViewQuaternion(nearest.designation, axisRoll),
  };
}
