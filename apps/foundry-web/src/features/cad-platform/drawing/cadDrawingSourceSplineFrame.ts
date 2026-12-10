import {CadRegionCurveError} from '#shared/cad-region';
import {cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
import {cadDrawingProducerScalarMath as math} from './cadDrawingProducerPrecision';
import type {CadDrawingSourceControlSplineGeometry} from './cadDrawingSourceSplineEvidence';

type XYZ = [number, number, number];
export type CadDrawingSourceSplineFrame = {
  frame: {origin: XYZ; xAxis: XYZ; yAxis: XYZ};
  originUV: [number, number];
  controlPoints: [number, number][];
};

/** Original controls are WCS coordinates. Two received components remain
 * intrinsic coordinates; a certified affine plane carries the third. A
 * constant-coordinate source plane retains its original controls exactly. */
export function cadDrawingSourceSplineFrame(geometry: CadDrawingSourceControlSplineGeometry): CadDrawingSourceSplineFrame {
  const source = geometry.sourceSpline, first = source.controlPoints[0]!;
  let dropped = [2, 1, 0].find(axis => source.controlPoints.every(point => point[axis] === first[axis]));
  const exactAxisPlane = dropped !== undefined;
  if (dropped === undefined) {
    dropped = [0, 1, 2].reduce((best, axis) => Math.abs(source.extrusion[axis]!) > Math.abs(source.extrusion[best]!) ? axis : best, 0);
    if (source.extrusion[dropped] === 0) throw new CadRegionCurveError('invalid_geometry', 'Spline source plane normal is zero');
  }
  const kept = [0, 1, 2].filter(axis => axis !== dropped);
  const xAxis: XYZ = [0, 0, 0], yAxis: XYZ = [0, 0, 0];
  xAxis[kept[0]!] = 1;
  yAxis[kept[1]!] = 1;
  if (!exactAxisPlane) {
    xAxis[dropped] = -source.extrusion[kept[0]!]! / source.extrusion[dropped]!;
    yAxis[dropped] = -source.extrusion[kept[1]!]! / source.extrusion[dropped]!;
    let feature = Infinity;
    for (const axis of [0, 1, 2] as const) {
      let extent = 0;
      for (const point of source.controlPoints) extent = Math.max(extent, Math.abs(point[axis] - first[axis]));
      if (extent > 0) feature = Math.min(feature, extent);
    }
    const allowance = 64 * cadDrawingCoordinateUlp(feature);
    for (const point of source.controlPoints) {
      const u = math.sub(math.base(point[kept[0]!]!), math.base(first[kept[0]!]!));
      const v = math.sub(math.base(point[kept[1]!]!), math.base(first[kept[1]!]!));
      const expected = math.sub(math.base(point[dropped]!), math.base(first[dropped]!));
      const represented = math.add(math.mul(math.base(xAxis[dropped]), u), math.mul(math.base(yAxis[dropped]), v));
      const residual = math.sub(represented, expected);
      if (!math.good(residual) || math.upperSum(Math.abs(residual.value), residual.error) > allowance) {
        throw new CadRegionCurveError('numeric_range', 'Spline source controls cannot retain their original affine plane at this precision');
      }
    }
  }
  return {
    frame: {origin: [...first], xAxis, yAxis},
    originUV: [first[kept[0]!]!, first[kept[1]!]!],
    controlPoints: source.controlPoints.map(point => [point[kept[0]!]!, point[kept[1]!]!]),
  };
}
