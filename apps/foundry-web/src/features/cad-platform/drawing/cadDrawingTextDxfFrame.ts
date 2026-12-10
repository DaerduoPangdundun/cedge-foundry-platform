import {cadDxfTextFrame} from '#shared/cad-text-dxf';
import type {CadDrawingTextEntity} from './cadDrawingText';
export type {CadDxfTextFrame as CadDrawingTextDxfFrame} from '#shared/cad-text-dxf';

export function cadDrawingTextDxfFrame(entity:CadDrawingTextEntity) {
  return cadDxfTextFrame(entity);
}
