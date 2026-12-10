import {cadDrawingProducerScalarMath} from './cadDrawingProducerPrecision';
import {cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
import {CadRegionCurveError} from '#shared/cad-region';
import type {CadDrawingSourceEllipseAnalyticGeometry} from './cadDrawingSourceEllipseEligibility';

type XYZ = [number, number, number];
export type CadDrawingSourceEllipseFrame = {
  frame: {origin: XYZ; xAxis: XYZ; yAxis: XYZ};
  startAngle: number;
  sweepAngle: number;
};

/** Reproduce the native WCS ellipse axes before applying instance placement.
 * The native producer divides each cross component before multiplying by the
 * minor length. Keeping this order avoids changing the recovered support. */
export function cadDrawingSourceEllipseFrame(
  geometry: CadDrawingSourceEllipseAnalyticGeometry,
): CadDrawingSourceEllipseFrame {
  const {center, majorAxis: major, extrusion: normal, ratio} = geometry.analyticSupport;
  const majorLength = Math.sqrt(major[0] * major[0] + major[1] * major[1] + major[2] * major[2]);
  const cross: XYZ = [
    normal[1] * major[2] - normal[2] * major[1],
    normal[2] * major[0] - normal[0] * major[2],
    normal[0] * major[1] - normal[1] * major[0],
  ];
  const crossLength = Math.sqrt(cross[0] * cross[0] + cross[1] * cross[1] + cross[2] * cross[2]);
  const minorLength = majorLength * ratio;
  const minor: XYZ = [
    cross[0] / crossLength * minorLength,
    cross[1] / crossLength * minorLength,
    cross[2] / crossLength * minorLength,
  ];
  const start = geometry.sourceEllipse.startParam;
  const sweepAngle = geometry.sourceEllipse.sweepRadians;
  if (!geometry.sourceEllipse.closed && sweepAngle === Math.PI * 2) {
    throw new CadRegionCurveError('numeric_range', 'Original open ELLIPSE gap is smaller than the intrinsic interval representation');
  }
  if (![...center, ...major, ...minor, start, sweepAngle].every(Number.isFinite)) {
    throw new CadRegionCurveError('numeric_range', 'Original ELLIPSE frame exceeds numeric range');
  }
  if (start >= 0 && start < Math.PI * 2) {
    return {frame: {origin: [...center], xAxis: [...major], yAxis: minor}, startAngle: start, sweepAngle};
  }
  if (geometry.sourceEllipse.closed) {
    return {frame: {origin: [...center], xAxis: [...major], yAxis: minor}, startAngle: 0, sweepAngle};
  }
  if (start > -Math.PI * 2 && start < 0) {
    // Reflect the intrinsic sine coordinate instead of rounding a tiny
    // negative phase up to a full turn. Negation retains the original axis bits.
    return {
      frame: {origin: [...center], xAxis: [...major], yAxis: [-minor[0], -minor[1], -minor[2]]},
      startAngle: -start,
      sweepAngle: -sweepAngle,
    };
  }
  // Reducing a large source phase with remainder loses its actual direction.
  // Put that phase into the local axes and retain a small intrinsic interval.
  const cosine = Math.cos(start), sine = Math.sin(start);
  const xAxis: XYZ = [0, 0, 0], yAxis: XYZ = [0, 0, 0];
  const math = cadDrawingProducerScalarMath;
  const feature = Math.min(majorLength, minorLength);
  const allowance = 64 * cadDrawingCoordinateUlp(feature);
  for (const axis of [0, 1, 2] as const) {
    const x = math.add(math.mul(math.base(major[axis]), math.base(cosine)), math.mul(math.base(minor[axis]), math.base(sine)));
    const y = math.sub(math.mul(math.base(minor[axis]), math.base(cosine)), math.mul(math.base(major[axis]), math.base(sine)));
    // Phase expansion must retain the smaller source axis. A nonzero final
    // determinant alone can conceal substantial loss of a thin support.
    if (!math.good(x) || !math.good(y) || x.error > allowance || y.error > allowance) {
      throw new CadRegionCurveError('numeric_range', 'Original ELLIPSE phase cannot retain the smaller source axis');
    }
    xAxis[axis] = x.value;
    yAxis[axis] = y.value;
  }
  if (![...xAxis, ...yAxis].every(Number.isFinite)
    || xAxis.every(value => value === 0) || yAxis.every(value => value === 0)) {
    throw new CadRegionCurveError('numeric_range', 'Original ELLIPSE phase exceeds frame precision');
  }
  return {frame: {origin: [...center], xAxis, yAxis}, startAngle: 0, sweepAngle};
}
