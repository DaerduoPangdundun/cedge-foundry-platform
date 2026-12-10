import type * as THREE from 'three';
import {cadValid3dCursorPosition, type Cad3dCursorPosition} from '../modeling/cad3dCursor';
import type {CadViewportCamera} from './cadViewportCamera';
import {cadCenterViewportAtWorldPoint} from './cadViewportPointNavigation';

/** Cursor commands retain the native authored-coordinate domain. */
export function cadCenterViewportOnPoint(
  camera: CadViewportCamera,
  target: THREE.Vector3,
  point: Cad3dCursorPosition,
): boolean {
  return cadValid3dCursorPosition(point) && cadCenterViewportAtWorldPoint(camera, target, point);
}
