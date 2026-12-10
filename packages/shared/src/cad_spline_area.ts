import {cadDrawingSplineExactClosure,CadDrawingSplineClosureError} from './cad_spline_closure.js';
import {CadRegionCurveError, cadRegionExactScalarMath as exact} from './cad_region.js';
import type {CadRegionExactScalar} from './cad_region.js';
import {cadDrawingSplineBounds, cadDrawingSplineLocalIntegralEvaluator} from './cad_spline_geometry.js';
import type {CadDrawingSplineGeometry} from './cad_spline_geometry.js';
import {cadDrawingSplineIntegral} from './cad_spline_integral.js';
import type {CadDrawingSplineIntegralOptions} from './cad_spline_integral.js';

export type CadDrawingSplineAreaOptions = CadDrawingSplineIntegralOptions & {
  /** Relative tolerance uses accumulated absolute signed-panel contributions,
   * so exact/near cancellation does not request an unattainable zero error. */
  relativeTolerance?: number;
  /** Global absolute quadrature tolerance in world square metres. Default0. */
  absoluteTolerance?: number;
  /** Exact source-endpoint and continuity operations. Default1000000. */
  maxProofOperations?: number;
};
export type CadDrawingSplineArea = {
  value: number | null;
  signedValue: number | null;
  method: string;
  errorEstimate?: number;
  evaluations: number;
  reason?: string;
};
type Rational = CadRegionExactScalar;
const METHOD = 'rational-spline-green-adaptive-simpson-v1';

class AreaFailure extends Error {
  constructor(readonly reason: string) { super(reason); }
}

/** Winding-weighted algebraic area, in square metres. Source closure is proved
 * before Green integration. No closing chord or filled-region union is added.
 * errorEstimate is quadrature discrepancy only, excluding evaluator roundoff,
 * input accuracy and final conversion. It is not a rigorous error certificate. */
export function cadDrawingSplineWorldArea(
  input: CadDrawingSplineGeometry & {readonly closed: boolean},
  options: CadDrawingSplineAreaOptions = {},
): CadDrawingSplineArea {
  let evaluations = 0;
  const unavailable = (reason: string): CadDrawingSplineArea => ({value: null, signedValue: null, method: METHOD, evaluations, reason});
  if (input.closed !== true) return unavailable('open_curve');
  const maximumProof = options.maxProofOperations ?? 1000000;
  const maximum = options.maxEvaluations ?? 262144, depth = options.maxDepth ?? 24;
  const relative = options.relativeTolerance ?? 1e-11, absolute = options.absoluteTolerance ?? 0;
  if (!Number.isSafeInteger(maximumProof) || maximumProof < 0 || !Number.isSafeInteger(maximum) || maximum < 0
      || !Number.isSafeInteger(depth) || depth < 0 || !Number.isFinite(relative) || relative < 0
      || !Number.isFinite(absolute) || absolute < 0 || relative === 0 && absolute === 0) return unavailable('invalid_options');
  let proofOperations = 0;
  const checked = (value: Rational): Rational => {
    if (++proofOperations > maximumProof) throw new AreaFailure('work_budget');
    if (value.n.toString(2).length > 65536 || value.d.toString(2).length > 65536) throw new AreaFailure('numeric_range');
    return value;
  };
  const source = (value: number) => checked(exact.source(value));
  const add = (a: Rational, b: Rational) => checked(exact.add(a, b));
  const subtract = (a: Rational, b: Rational) => checked(exact.subtract(a, b));
  const multiply = (a: Rational, b: Rational) => checked(exact.multiply(a, b));
  const divide = (a: Rational, b: Rational) => checked(exact.divide(a, b));
  try {
    const {geometry,spans,first,endpoint,zero}=cadDrawingSplineExactClosure(input,checked);
    const bounds=cadDrawingSplineBounds(geometry);
    if(![...bounds.min,...bounds.max].every(Number.isFinite))return unavailable('numeric_range');
    const two=source(2);
    const frame = geometry.frame;
    const determinant = subtract(multiply(source(frame.xAxis[0]), source(frame.yAxis[1])), multiply(source(frame.xAxis[1]), source(frame.yAxis[0])));
    const finish = (signed: Rational, error: Rational, method = METHOD): CadDrawingSplineArea => {
      const signedValue = exact.number(signed), value = Math.abs(signedValue), estimated = Math.abs(exact.number(error));
      if (!Number.isFinite(value) || !Number.isFinite(estimated) || signed.n !== 0n && value === 0) return unavailable('numeric_range');
      return {value, signedValue: signedValue === 0 ? 0 : signedValue, method,
        errorEstimate: error.n !== 0n && estimated === 0 ? Number.MIN_VALUE : estimated, evaluations};
    };
    // Degree-one rational spans traverse straight segments. Their Green
    // integral is exact in source parameters and can prove true cancellation.
    if (geometry.degree === 1) {
      let signed = zero;
      for (const span of spans) {
        const a = endpoint(span, false), b = endpoint(span, true);
        const ax = subtract(a[0], first[0]), ay = subtract(a[1], first[1]);
        const bx = subtract(b[0], first[0]), by = subtract(b[1], first[1]);
        signed = add(signed, subtract(multiply(ax, by), multiply(ay, bx)));
      }
      return finish(divide(multiply(signed, determinant), two), zero, 'rational-spline-green-line-v1');
    }
    const normalized = cadDrawingSplineLocalIntegralEvaluator(geometry);
    const factor = multiply(multiply(multiply(source(normalized.scaleX), source(normalized.scaleY)), source(2 ** normalized.powerOfTwo)), determinant);
    if (factor.n === 0n) return finish(zero, zero);
    const absoluteFactor = factor.n < 0n ? subtract(zero, factor) : factor;
    const normalizedAbsolute = Math.min(Number.MAX_VALUE, exact.number(divide(source(absolute), absoluteFactor)));
    function* integrands() {
      for (const span of normalized.spans) {
        const evaluate = normalized.span(span.index);
        yield {scale: 1, value: (t: number) => {
          const {point, derivative} = evaluate(t);
          return .5 * (point[0] * derivative[1] - point[1] * derivative[0]);
        }};
      }
    }
    const result = cadDrawingSplineIntegral(integrands, {...options, absoluteTolerance: normalizedAbsolute}, METHOD, true);
    evaluations = result.evaluations ?? 0;
    if (result.value === null) return unavailable(result.reason ?? 'numeric_range');
    return finish(multiply(source(result.value), factor), multiply(source(result.errorEstimate ?? 0), absoluteFactor));
  } catch (error) {
    if (error instanceof AreaFailure || error instanceof CadDrawingSplineClosureError || error instanceof CadRegionCurveError) return unavailable(error.reason);
    throw error;
  }
}
