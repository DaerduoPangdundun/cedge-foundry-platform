import type {CadDxfTextGeometry} from '#shared/cad-text-dxf';
export {
  CAD_DXF_TEXT_LENGTH_LIMIT as CAD_DRAWING_TEXT_LENGTH_LIMIT,
  cadValidateDxfTextGeometry as cadDrawingValidateTextGeometry,
  cadDxfTextWorldHeight as cadDrawingTextWorldHeight,
  cadDxfTextLocalHeight as cadDrawingTextLocalHeight
} from '#shared/cad-text-dxf';
import {cadTextBox,cadTextLayout} from '../../../shared/cad-preview/CadTextPresentation';
import type {CadDrawingEntity,CadDrawingPoint} from './cadDrawingDocument';

export type CadDrawingTextEntity = Extract<CadDrawingEntity, {kind:'text'}>;
export type CadDrawingTextGeometry = CadDxfTextGeometry;

/** The reusable caption layout operates in local metres. Raw source text is
 * decoded on import. Drawing text reaches this primitive as a plain literal. */
export function cadDrawingTextPrimitive(entity: CadDrawingTextGeometry): unknown[] {
  return ['T',0,0,entity.text,entity.height,0,entity.horizontalAlign??0,entity.verticalAlign??0,entity.widthFactor??1,entity.referenceWidth??0,entity.attachmentPoint??0];
}

/** One-em-per-codepoint width is the existing conservative caption estimate.
 * It supplies a deterministic layout envelope for fit and selection. */
export function cadDrawingTextLayout(entity: CadDrawingTextGeometry, measure?: (text:string)=>number) {
  return cadTextLayout(cadDrawingTextPrimitive(entity), measure??(text=>Array.from(text).length*entity.height), 'literal', measure===undefined);
}

export function cadDrawingTextLocalBox(entity: CadDrawingTextGeometry): [number,number,number,number] {
  return cadTextBox(cadDrawingTextPrimitive(entity),'literal');
}

export function cadDrawingTextPoint(entity: CadDrawingTextGeometry, point: CadDrawingPoint): CadDrawingPoint {
  return [entity.anchor[0]+entity.xAxis[0]*point[0]+entity.yAxis[0]*point[1],entity.anchor[1]+entity.xAxis[1]*point[0]+entity.yAxis[1]*point[1]];
}

export function cadDrawingTextQuad(entity: CadDrawingTextGeometry): [CadDrawingPoint,CadDrawingPoint,CadDrawingPoint,CadDrawingPoint] {
  const [left,bottom,right,top]=cadDrawingTextLocalBox(entity);
  return [[left,bottom],[right,bottom],[right,top],[left,top]].map(point=>cadDrawingTextPoint(entity,point as CadDrawingPoint)) as [CadDrawingPoint,CadDrawingPoint,CadDrawingPoint,CadDrawingPoint];
}

