import {cadDrawingAppendAffineDxf} from './cadDrawingAffineDxf';
import type {CadDrawingAffineDxfPlan, CadDrawingAffineDxfWriter} from './cadDrawingAffineDxf';
import {cadDrawingValidateSplineGeometry} from './cadDrawingSpline';
import type {CadDrawingSplineGeometry} from './cadDrawingSpline';
import type {CadDxfPair} from '#shared/cad-text-dxf-writer';

const pair = (code: number, value: number | string): CadDxfPair => [code, String(Object.is(value, -0) ? 0 : value)];

/** The source control polygon and original knot values remain in the affine
 * definition block. INSERT placement carries document edits and metre units. */
export function cadDrawingAppendSplineDxf(
  input: CadDrawingSplineGeometry & {closed: boolean; periodic: boolean},
  layer: string,
  writer: CadDrawingAffineDxfWriter,
): CadDrawingAffineDxfPlan {
  const geometry = cadDrawingValidateSplineGeometry(input);
  if (typeof input.closed !== 'boolean' || typeof input.periodic !== 'boolean') {
    throw Error('Spline DXF requires explicit closure and periodicity');
  }
  const flags = 8 | (input.closed ? 1 : 0) | (input.periodic ? 2 : 0) | (geometry.weights?.length ? 4 : 0);
  return cadDrawingAppendAffineDxf(geometry.frame, layer, writer, 'SPLINE', header => [
    ...header, pair(100, 'AcDbSpline'), pair(210, 0), pair(220, 0), pair(230, 1),
    pair(70, flags), pair(71, geometry.degree), pair(72, geometry.knots.length),
    pair(73, geometry.controlPoints.length), pair(74, 0),
    ...geometry.knots.map(value => pair(40, value)),
    ...(geometry.weights ?? []).map(value => pair(41, value)),
    ...geometry.controlPoints.flatMap(point => [pair(10, point[0]), pair(20, point[1]), pair(30, 0)]),
  ], {blockPrefix: 'CEDGE_SPLINE_', label: 'Spline'});
}
