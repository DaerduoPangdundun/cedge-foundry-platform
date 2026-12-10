import type * as THREE from 'three';
import {cadValid3dCursorPosition, type Cad3dCursorPosition} from '../modeling/cad3dCursor';
import {cadResolveViewportDepthPoint} from './cadViewportPointNavigation';

/** Cursor placement retains the native domain for both prior and resolved coordinates. */
export function cadResolveViewportCursorPlacement(
  ray: THREE.Ray,
  previousCursor: Cad3dCursorPosition,
  viewNormal: THREE.Vector3,
  surfaceDistance?: number,
): Cad3dCursorPosition | null {
  if (!cadValid3dCursorPosition(previousCursor)) return null;
  const point = cadResolveViewportDepthPoint(ray, previousCursor, viewNormal, surfaceDistance);
  return cadValid3dCursorPosition(point) ? point : null;
}
