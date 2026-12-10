import {cadViewportAxisViewQuaternion} from './cadViewportAxisSnap';
import type {CadViewportRelativeAxisResult} from './cadViewportRelativeAxis';

export type CadViewportAbsoluteDirection = 'north' | 'south' | 'east' | 'west'
  | 'north-west' | 'north-east' | 'south-west' | 'south-east';

const views = {
  north: 'top', south: 'bottom', east: 'right', west: 'left',
  'north-west': 'front', 'north-east': 'back',
} as const;

/** Factory absolute initial Alt-middle bindings. The lower diagonals are unbound. */
export function cadViewportAbsoluteAxis(direction: CadViewportAbsoluteDirection): CadViewportRelativeAxisResult | null {
  if (!Object.hasOwn(views, direction)) return null;
  const designation = views[direction as keyof typeof views];
  return {designation, axisRoll: 0, quaternion: cadViewportAxisViewQuaternion(designation, 0)};
}
