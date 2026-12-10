import {CadRegionCurveError} from './cad_region.js';
import type {CadRegionLength} from './cad_region.js';

export type CadDrawingSplineIntegralOptions = {
  /** One shared count across every nonempty knot span. Default262144. */
  maxEvaluations?: number;
  /** Subdivision depth after the16 initial panels per span. Default24. */
  maxDepth?: number;
  /** Global relative quadrature tolerance. Default1e-11. */
  relativeTolerance?: number;
  /** Global absolute tolerance in scaled result units. Default0. */
  absoluteTolerance?: number;
};

type Interval = {
  a: number;
  b: number;
  fa: number;
  fm: number;
  fb: number;
  fl: number;
  fr: number;
  value: number;
  error: number;
  depth: number;
  integrand: (t: number) => number;
};

export type CadDrawingSplineIntegralSpan = {scale: number; value: (t: number) => number};

class IntegrationFailure extends Error {
  constructor(readonly reason: string) { super(reason); }
}

/** Neumaier accumulation also handles replacing a parent interval by children. */
class Sum {
  private value = 0;
  private correction = 0;
  add(value: number) {
    const next = this.value + value;
    this.correction += Math.abs(this.value) >= Math.abs(value)
      ? (this.value - next) + value : (value - next) + this.value;
    this.value = next;
  }
  total() { return this.value + this.correction; }
}

/** Largest-discrepancy refinement applies one error budget to the whole curve,
 * including stationary points and disconnected parameter spans. */
class PendingIntervals {
  private readonly values: Interval[] = [];
  push(value: Interval) {
    const values = this.values;
    let index = values.length;
    values.push(value);
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (values[parent]!.error >= value.error) break;
      values[index] = values[parent]!;
      index = parent;
    }
    values[index] = value;
  }
  pop(): Interval {
    const values = this.values, first = values[0]!, last = values.pop()!;
    if (values.length === 0) return first;
    let index = 0;
    while (index * 2 + 1 < values.length) {
      let child = index * 2 + 1;
      if (child + 1 < values.length && values[child + 1]!.error > values[child]!.error) child += 1;
      if (values[child]!.error <= last.error) break;
      values[index] = values[child]!;
      index = child;
    }
    values[index] = last;
    return first;
  }
}

function simpson(width: number, first: number, middle: number, last: number): number {
  // Center the weighted mean before multiplying by width. Constant integrands stay
  // exact, and finite positive samples cannot overflow through4*fm.
  return width * (middle + (first - middle) / 6 + (last - middle) / 6);
}

/** Rational derivative quadrature. errorEstimate is the summed coarse/fine
 * discrepancy, without a smooth-function /15 factor at stationary cusps.
 * It excludes source accuracy and floating-point evaluator error and is not a
 * rigorous bound. No chord bridges are added between disconnected spans. */
export function cadDrawingSplineIntegral(
  spans: () => Iterable<CadDrawingSplineIntegralSpan>,
  options: CadDrawingSplineIntegralOptions,
  method: string,
  signed = false,
): CadRegionLength {
  const maximum = options.maxEvaluations ?? 262144;
  const depth = options.maxDepth ?? 24;
  const relative = options.relativeTolerance ?? 1e-11;
  const absolute = options.absoluteTolerance ?? 0;
  if (!Number.isSafeInteger(maximum) || maximum < 0 || !Number.isSafeInteger(depth) || depth < 0
    || !Number.isFinite(relative) || relative < 0 || !Number.isFinite(absolute) || absolute < 0
    || relative === 0 && absolute === 0) {
    return {value: null, method, evaluations: 0, reason: 'invalid_options'};
  }
  let evaluations = 0;
  const unavailable = (reason: string): CadRegionLength => ({value: null, method, evaluations, reason});
  try {
    let spanCount = 0;
    const pending = new PendingIntervals(), integral = new Sum(), error = new Sum();
    const magnitude = signed ? new Sum() : undefined;
    let scale: number | undefined;
    const evaluate = (integrand: (t: number) => number, t: number): number => {
      if (evaluations >= maximum) throw new IntegrationFailure('work_budget');
      evaluations += 1;
      const value = integrand(t);
      if (!Number.isFinite(value) || !signed && value < 0) throw new IntegrationFailure('numeric_range');
      return value;
    };
    const estimate = (integrand: (t: number) => number, a: number, b: number,
      fa: number, fm: number, fb: number, coarse: number, remaining: number): Interval => {
      const middle = (a + b) / 2;
      if (middle === a || middle === b) throw new IntegrationFailure('numeric_range');
      const fl = evaluate(integrand, (a + middle) / 2), fr = evaluate(integrand, (middle + b) / 2);
      const value = simpson(middle - a, fa, fl, fm) + simpson(b - middle, fm, fr, fb);
      const discrepancy = Math.abs(value - coarse);
      if (!Number.isFinite(value) || !Number.isFinite(discrepancy)) throw new IntegrationFailure('numeric_range');
      return {a, b, fa, fm, fb, fl, fr, value, error: discrepancy, depth: remaining, integrand};
    };
    for (const normalized of spans()) {
      spanCount += 1;
      if (!Number.isFinite(normalized.scale) || normalized.scale < 0) return unavailable('numeric_range');
      if (scale !== undefined && normalized.scale !== scale) return unavailable('numeric_range');
      scale = normalized.scale;
      for (let piece = 0; piece < 16; piece += 1) {
        const a = piece / 16, b = (piece + 1) / 16;
        const fa = evaluate(normalized.value, a), fm = evaluate(normalized.value, (a + b) / 2), fb = evaluate(normalized.value, b);
        const part = estimate(normalized.value, a, b, fa, fm, fb, simpson(b - a, fa, fm, fb), depth);
        integral.add(part.value);
        magnitude?.add(Math.abs(part.value));
        error.add(part.error);
        pending.push(part);
      }
    }
    if (spanCount === 0) return unavailable('invalid_geometry');
    const worldScale = scale!;
    const absoluteNormalized = worldScale > 0 ? absolute / worldScale : 0;
    while (Math.max(0, error.total()) > absoluteNormalized + relative * (magnitude ? Math.max(0, magnitude.total()) : Math.abs(integral.total()))) {
      const part = pending.pop();
      if (part.depth === 0) return unavailable('max_depth');
      const middle = (part.a + part.b) / 2;
      const left = estimate(part.integrand, part.a, middle, part.fa, part.fl, part.fm,
        simpson(middle - part.a, part.fa, part.fl, part.fm), part.depth - 1);
      const right = estimate(part.integrand, middle, part.b, part.fm, part.fr, part.fb,
        simpson(part.b - middle, part.fm, part.fr, part.fb), part.depth - 1);
      integral.add(-part.value);
      integral.add(left.value);
      integral.add(right.value);
      magnitude?.add(-Math.abs(part.value));
      magnitude?.add(Math.abs(left.value));
      magnitude?.add(Math.abs(right.value));
      error.add(-part.error);
      error.add(left.error);
      error.add(right.error);
      pending.push(left);
      pending.push(right);
    }
    const normalizedValue = integral.total(), normalizedError = Math.max(0, error.total());
    const value = normalizedValue * worldScale;
    const errorEstimate = normalizedError * worldScale;
    if (!Number.isFinite(value) || !Number.isFinite(errorEstimate) || !signed && normalizedValue < 0
      || normalizedValue !== 0 && value === 0) return unavailable('numeric_range');
    return {value, method, errorEstimate: normalizedError > 0 && errorEstimate === 0 ? Number.MIN_VALUE : errorEstimate, evaluations};
  } catch (error) {
    if (error instanceof IntegrationFailure) return unavailable(error.reason);
    if (error instanceof CadRegionCurveError) return unavailable(error.reason);
    throw error;
  }
}
