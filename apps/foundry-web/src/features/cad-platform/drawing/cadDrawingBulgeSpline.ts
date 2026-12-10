import {cadDrawingProducerScalarMath as math, type CadDrawingProducerScalar as Scalar} from './cadDrawingProducerPrecision';
import type {CadDrawingSplineGeometry} from './cadDrawingSpline';
import {cadDrawingLimits} from './cadDrawingDocument';

type UV = readonly [number, number];
type Point = readonly [Scalar, Scalar];
type Segment = {start: Point; control: Point; end: Point; weight: Scalar};
export type CadDrawingBulgeSplineResult = {
  geometry: CadDrawingSplineGeometry;
  closed: boolean;
  periodic: false;
  reconstruction: {
    method: 'rational-quadratic-source-bulges.v1';
    maxDeviationSourceUnits: number;
    sourceEdgeCount: number;
    bezierSpanCount: number;
  };
} | {reason: 'invalid_geometry' | 'numeric_range' | 'budget_exceeded'; message: string};

const LIMIT = cadDrawingLimits.vertices;
const base = math.base;
class ConversionFailure extends Error {
  constructor(readonly reason: 'invalid_geometry' | 'numeric_range' | 'budget_exceeded', message: string) {super(message);}
}
function numeric(message: string): never {throw new ConversionFailure('numeric_range', message);}
function goodPoint(point: Point): void {
  if (!point.every(math.good)) numeric('Source bulge control arithmetic exceeds the numeric range.');
}
function halfBulge(bulge: Scalar): Scalar {
  if (Math.abs(bulge.value) <= 1) return math.div(bulge, math.add(base(1), math.squareRoot(math.add(base(1), math.mul(bulge, bulge)))));
  const inverse = math.div(base(1), base(Math.abs(bulge.value), bulge.error));
  return math.div(base(Math.sign(bulge.value)), math.add(inverse, math.squareRoot(math.add(base(1), math.mul(inverse, inverse)))));
}

/** Convert authoritative intrinsic bulges to positive-weight quadratic spans.
 * Every reported error bounds the paired rational point for the same local
 * Bezier parameter. Placement and source identity remain the caller's work. */
export function cadDrawingBulgeSpline(points: readonly UV[], bulges: readonly number[], closed: boolean): CadDrawingBulgeSplineResult {
  try {
    if (Array.isArray(points) && points.length > LIMIT) throw new ConversionFailure('budget_exceeded', 'Source path exceeds the control-point allowance.');
    if (!Array.isArray(points) || points.length < 2 || typeof closed !== 'boolean' || !Array.isArray(bulges)
        || bulges.length !== points.length - (closed ? 0 : 1)
        || Array.from(points).some(point => !Array.isArray(point) || point.length !== 2
          || ![0, 1].every(axis => Object.hasOwn(point, axis) && Number.isFinite(point[axis])))
        || Array.from(bulges).some(bulge => typeof bulge !== 'number' || !Number.isFinite(bulge))) {
      throw new ConversionFailure('invalid_geometry', 'Source vertices and bulges require dense, finite, matching arrays.');
    }
    const segments: Segment[] = [];
    const append = (a: Point, b: Point, bulge: Scalar, depth = 0): void => {
      if (segments.length * 2 + 3 > LIMIT) throw new ConversionFailure('budget_exceeded', 'Source bulge spans exceed the control-point allowance.');
      goodPoint(a); goodPoint(b);
      if (!math.good(bulge)) numeric('Source subarc bulge cannot be represented.');
      const halfDx = math.sub(math.div(b[0], base(2)), math.div(a[0], base(2)));
      const halfDy = math.sub(math.div(b[1], base(2)), math.div(a[1], base(2)));
      const center: Point = [math.add(math.div(a[0], base(2)), math.div(b[0], base(2))),
        math.add(math.div(a[1], base(2)), math.div(b[1], base(2)))];
      if (Math.abs(bulge.value) + bulge.error > .5) {
        if (depth >= 16) numeric('Source subarc subdivision cannot retain its parameter interval.');
        const mid: Point = [math.add(center[0], math.mul(halfDy, bulge)),
          math.sub(center[1], math.mul(halfDx, bulge))];
        const half = halfBulge(bulge);
        append(a, mid, half, depth + 1);
        append(mid, b, half, depth + 1);
        return;
      }
      const square = math.mul(bulge, bulge), numerator = math.sub(base(1), square);
      const factor = math.div(bulge, numerator), weight = math.div(numerator, math.add(base(1), square));
      const control: Point = [math.add(center[0], math.mul(halfDy, math.mul(factor, base(2)))),
        math.sub(center[1], math.mul(halfDx, math.mul(factor, base(2))))];
      goodPoint(control);
      if (!math.good(weight) || weight.value <= weight.error) numeric('Source arc requires a certified positive rational weight.');
      segments.push({start: a, control, end: b, weight});
    };
    for (let index = 0; index < bulges.length; index += 1) {
      const a = points[index]!, b = points[(index + 1) % points.length]!;
      if (a[0] === b[0] && a[1] === b[1]) throw new ConversionFailure('invalid_geometry', 'Source edges require distinct endpoints.');
      append([base(a[0]), base(a[1])], [base(b[0]), base(b[1])], base(bulges[index]!));
    }
    let maximumDeviation = 0;
    for (const segment of segments) {
      const controls = [segment.start, segment.control, segment.end];
      // Positive Bernstein weights form a partition of unity. Control error
      // and relative weight perturbation therefore bound the whole span.
      const ratio = math.div(base(segment.weight.error), base(segment.weight.value));
      const multiplier = math.div(ratio, math.sub(base(1), ratio));
      const errors = ([0, 1] as const).map(axis => {
        const low = Math.min(...controls.map(point => point[axis].value));
        const high = Math.max(...controls.map(point => point[axis].value));
        const halfExtent = math.sub(math.div(base(high), base(2)), math.div(base(low), base(2)));
        const weightError = math.mul(math.mul(multiplier, halfExtent), base(2));
        return math.upperSum(Math.max(...controls.map(point => point[axis].error)), Math.abs(weightError.value), weightError.error);
      });
      // The L1 upper bound avoids squaring very large source-coordinate errors.
      const bound = math.upperSum(...errors);
      if (!Number.isFinite(bound)) numeric('The source span deviation bound cannot be represented.');
      maximumDeviation = Math.max(maximumDeviation, bound);
    }
    const first = segments[0]!.start;
    const controlPoints: [number, number][] = [[first[0].value, first[1].value]], weights = [1], knots = [0, 0, 0];
    for (const [index, segment] of segments.entries()) {
      controlPoints.push([segment.control[0].value, segment.control[1].value], [segment.end[0].value, segment.end[1].value]);
      weights.push(segment.weight.value, 1);
      if (index + 1 < segments.length) knots.push(index + 1, index + 1);
    }
    knots.push(segments.length, segments.length, segments.length);
    return {geometry: {degree: 2, controlPoints, knots, weights,
      frame: {origin: [0, 0], anchor: [0, 0], xAxis: [1, 0], yAxis: [0, 1]}}, closed, periodic: false,
      reconstruction: {method: 'rational-quadratic-source-bulges.v1', maxDeviationSourceUnits: maximumDeviation,
        sourceEdgeCount: bulges.length, bezierSpanCount: segments.length}};
  } catch (error) {
    if (!(error instanceof ConversionFailure)) throw error;
    return {reason: error.reason, message: error.message};
  }
}
