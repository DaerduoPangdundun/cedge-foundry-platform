import {CadRegionCurveError, cadRegionLocalPoint, cadRegionWorldPoint} from './cad_region.js';
import type {CadRegionFrame, CadRegionPoint} from './cad_region.js';

export type CadDrawingSplineGeometry = {
  readonly frame: CadRegionFrame;
  readonly degree: number;
  readonly knots: readonly number[];
  readonly controlPoints: readonly CadRegionPoint[];
  readonly weights?: readonly number[];
};

export type CadDrawingSplineSpan = {index: number; start: number; end: number};
type Homogeneous = {value: [number, number, number]; derivative: [number, number, number]};
type Prepared = {
  geometry: CadDrawingSplineGeometry;
  coordinateScale: number;
  halfCoordinates: boolean;
  coordinateScaleY?: number;
  halfCoordinatesY?: boolean;
  worldScale: number;
  worldOrigin: CadRegionPoint;
  xAxis: CadRegionPoint;
  yAxis: CadRegionPoint;
  spansByIndex: ReadonlyMap<number, CadDrawingSplineSpan>;
};
const preparedCache = new WeakMap<CadDrawingSplineGeometry, Prepared>();

function invalid(message: string): never {
  throw new CadRegionCurveError('invalid_geometry', message);
}

function numeric(message: string): never {
  throw new CadRegionCurveError('numeric_range', message);
}

function point(value: unknown): CadRegionPoint {
  if (!Array.isArray(value) || value.length !== 2 || !Object.hasOwn(value, 0) || !Object.hasOwn(value, 1)
      || !value.every(component => typeof component === 'number' && Number.isFinite(component))) {
    return invalid('Spline coordinates require dense finite XY tuples');
  }
  return Object.freeze([value[0], value[1]]);
}

/** Knot and control-point admission follows the native control-spline domain.
 * Flags describing source closure are carried by the document, independently
 * of this parameterized curve. No closing chord is introduced here. */
export function cadDrawingValidateSplineGeometry(value: unknown): CadDrawingSplineGeometry {
  if (!value || typeof value !== 'object') return invalid('Spline geometry is required');
  const input = value as Record<string, unknown>;
  if (!input.frame || typeof input.frame !== 'object') return invalid('Spline frame is required');
  const rawFrame = input.frame as Record<string, unknown>;
  const fields = ['origin', 'anchor', 'xAxis', 'yAxis'];
  if (Reflect.ownKeys(rawFrame).some(key => typeof key !== 'string' || !fields.includes(key))) {
    return invalid('Spline frame contains unknown fields');
  }
  const frame: CadRegionFrame = Object.freeze({
    origin: point(rawFrame.origin), anchor: point(rawFrame.anchor),
    xAxis: point(rawFrame.xAxis), yAxis: point(rawFrame.yAxis),
  });
  cadRegionLocalPoint(frame, frame.anchor);
  const degree = input.degree;
  if (typeof degree !== 'number' || !Number.isInteger(degree) || degree < 1 || degree > 16) {
    return invalid('Spline degree must lie between 1 and 16');
  }
  if (!Array.isArray(input.controlPoints) || input.controlPoints.length <= degree) {
    return invalid('Spline requires more control points than its degree');
  }
  const controlPoints = Object.freeze(Array.from(input.controlPoints, point));
  if (!Array.isArray(input.knots) || input.knots.length !== controlPoints.length + degree + 1) {
    return invalid('Spline knot count must equal control count plus degree plus 1');
  }
  const knots = Object.freeze(Array.from(input.knots, (knot, index) => {
    if (typeof knot !== 'number' || !Number.isFinite(knot)
        || index > 0 && knot < (input.knots as number[])[index - 1]!) {
      return invalid('Spline knots must be finite and nondecreasing');
    }
    return knot;
  }));
  if (!(knots[controlPoints.length]! > knots[degree]!)) return invalid('Spline parameter domain is empty');
  let weights: readonly number[] | undefined;
  if (input.weights !== undefined) {
    if (!Array.isArray(input.weights) || input.weights.length !== 0 && input.weights.length !== controlPoints.length) {
      return invalid('Spline weights must be empty or match the control count');
    }
    weights = Object.freeze(Array.from(input.weights, weight => {
      if (typeof weight !== 'number' || !Number.isFinite(weight) || weight <= 0) {
        return invalid('Spline weights must be finite and positive');
      }
      return weight;
    }));
  }
  return Object.freeze({frame, degree, knots, controlPoints, ...(weights ? {weights} : {})});
}

export function cadDrawingSplineSpans(geometry: CadDrawingSplineGeometry): CadDrawingSplineSpan[] {
  const spans: CadDrawingSplineSpan[] = [];
  for (let index = geometry.degree; index < geometry.controlPoints.length; index++) {
    const start = geometry.knots[index]!, end = geometry.knots[index + 1]!;
    if (end > start) spans.push({index, start, end});
  }
  return spans;
}

function prepare(geometry: CadDrawingSplineGeometry): Prepared {
  const cached = preparedCache.get(geometry), previous = cached?.geometry;
  if (previous && previous.frame === geometry.frame && previous.degree === geometry.degree
      && previous.knots === geometry.knots && previous.controlPoints === geometry.controlPoints
      && previous.weights === geometry.weights) return cached!;
  const origin = geometry.controlPoints[0]!;
  let coordinateScale = 0;
  for (const control of geometry.controlPoints) {
    coordinateScale = Math.max(coordinateScale, Math.abs(control[0] - origin[0]), Math.abs(control[1] - origin[1]));
  }
  const halfCoordinates = !Number.isFinite(coordinateScale);
  if (halfCoordinates) {
    // Finite received controls can have an unrepresentable full difference.
    // Normalize their half-differences and restore the factor in world scale.
    coordinateScale = 0;
    for (const control of geometry.controlPoints) {
      coordinateScale = Math.max(coordinateScale,
        Math.abs(control[0] * .5 - origin[0] * .5), Math.abs(control[1] * .5 - origin[1] * .5));
    }
  }
  const frameScale = Math.max(...geometry.frame.xAxis.map(Math.abs), ...geometry.frame.yAxis.map(Math.abs));
  const worldScale = halfCoordinates ? coordinateScale * frameScale * 2 : coordinateScale * frameScale;
  if (![coordinateScale, frameScale, worldScale].every(Number.isFinite) || frameScale <= 0
      || coordinateScale > 0 && worldScale === 0) {
    return numeric('Spline normalization exceeds the numeric range');
  }
  const spans = cadDrawingSplineSpans(geometry);
  const prepared: Prepared = {
    geometry: {...geometry}, coordinateScale, halfCoordinates, worldScale,
    worldOrigin: cadRegionWorldPoint(geometry.frame, origin),
    xAxis: [geometry.frame.xAxis[0] / frameScale, geometry.frame.xAxis[1] / frameScale],
    yAxis: [geometry.frame.yAxis[0] / frameScale, geometry.frame.yAxis[1] / frameScale],
    spansByIndex: new Map(spans.map(span => [span.index, span])),
  };
  const immutable = Object.isFrozen(geometry.frame)
    && Object.values(geometry.frame).every(Object.isFrozen)
    && Object.isFrozen(geometry.knots) && Object.isFrozen(geometry.controlPoints)
    && geometry.controlPoints.every(Object.isFrozen)
    && (geometry.weights === undefined || Object.isFrozen(geometry.weights));
  if (immutable) preparedCache.set(geometry, prepared);
  return prepared;
}

function initial(prepared: Prepared, span: CadDrawingSplineSpan): Homogeneous[] {
  const {geometry, coordinateScale, halfCoordinates} = prepared;
  const coordinateScaleY = prepared.coordinateScaleY ?? coordinateScale;
  const halfCoordinatesY = prepared.halfCoordinatesY ?? halfCoordinates;
  const origin = geometry.controlPoints[0]!;
  const weight = (index: number) => geometry.weights?.length ? geometry.weights[index]! : 1;
  let weightScale = 0;
  for (let index = span.index - geometry.degree; index <= span.index; index++) {
    weightScale = Math.max(weightScale, weight(index));
  }
  return Array.from({length: geometry.degree + 1}, (_, ordinal) => {
    const index = span.index - geometry.degree + ordinal;
    const control = geometry.controlPoints[index]!, normalizedWeight = weight(index) / weightScale;
    if (!(normalizedWeight > 0)) return numeric('Spline relative weight underflowed');
    const dx = halfCoordinates ? control[0] * .5 - origin[0] * .5 : control[0] - origin[0];
    const dy = halfCoordinatesY ? control[1] * .5 - origin[1] * .5 : control[1] - origin[1];
    return {value: [
      coordinateScale ? dx / coordinateScale * normalizedWeight : 0,
      coordinateScaleY ? dy / coordinateScaleY * normalizedWeight : 0,
      normalizedWeight,
    ], derivative: [0, 0, 0]};
  });
}

/** Native homogeneous de Boor recurrence, including its derivative with respect
 * to the local nonempty knot span. Half-scale knot subtraction retains finite
 * ratios when a received-double knot difference would overflow. */
function homogeneous(
  prepared: Prepared, span: CadDrawingSplineSpan, seed: readonly Homogeneous[], parameters: number | readonly number[],
) {
  const {degree, knots} = prepared.geometry;
  const values = seed.map(item => ({value: [...item.value], derivative: [...item.derivative]}));
  for (let level = 1; level <= degree; level++) {
    const t = typeof parameters === 'number' ? parameters : parameters[level - 1]!;
    for (let ordinal = degree; ordinal >= level; ordinal--) {
      const index = span.index - degree + ordinal;
      const left = knots[index]!, right = knots[index + degree - level + 1]!;
      const denominator = right - left;
      let alpha = 0, derivative = 0;
      if (denominator !== 0) {
        if (Number.isFinite(denominator)) {
          derivative = (span.end - span.start) / denominator;
          alpha = (span.start - left) / denominator + t * derivative;
        } else {
          const halfDifference = right * 0.5 - left * 0.5;
          derivative = (span.end * 0.5 - span.start * 0.5) / halfDifference;
          alpha = (span.start * 0.5 - left * 0.5) / halfDifference + t * derivative;
        }
      }
      const before = values[ordinal - 1]!, after = values[ordinal]!;
      for (const component of [0, 1, 2] as const) {
        const a = before.value[component]!, b = after.value[component]!;
        after.value[component] = (1 - alpha) * a + alpha * b;
        after.derivative[component] = (1 - alpha) * before.derivative[component]!
          + alpha * after.derivative[component]! + derivative * (b - a);
      }
    }
  }
  return values[degree]!;
}

function evaluate(prepared: Prepared, span: CadDrawingSplineSpan, seed: readonly Homogeneous[], t: number) {
  const result = homogeneous(prepared, span, seed, t), weight = result.value[2]!;
  if (!Number.isFinite(weight) || weight <= 0) return numeric('Spline rational denominator is unavailable');
  const local: [number, number] = [result.value[0]! / weight, result.value[1]! / weight];
  const derivative: [number, number] = [
    (result.derivative[0]! - local[0] * result.derivative[2]!) / weight,
    (result.derivative[1]! - local[1] * result.derivative[2]!) / weight,
  ];
  const worldVector = (value: readonly [number, number]): [number, number] => [
    prepared.xAxis[0] * value[0] + prepared.yAxis[0] * value[1],
    prepared.xAxis[1] * value[0] + prepared.yAxis[1] * value[1],
  ];
  const offset = worldVector(local), velocity = worldVector(derivative);
  if (![...offset, ...velocity].every(Number.isFinite)) return numeric('Spline evaluation exceeds the numeric range');
  return {offset, velocity};
}

/** Polar evaluation of the polynomial homogeneous span gives its rational
 * Bezier controls. End knots are repeated in the blossom, preserving the
 * original knot span even when neighbouring received knots are very close. */
export function cadDrawingSplineSpanBezier(
  geometry: CadDrawingSplineGeometry, spanIndex: number,
): {point: [number, number]; weight: number}[] {
  const prepared = prepare(geometry), span = prepared.spansByIndex.get(spanIndex);
  if (!span) return invalid('Spline requires a nonempty knot span');
  const seed = initial(prepared, span);
  return Array.from({length: geometry.degree + 1}, (_, ordinal) => {
    const parameters = Array.from({length: geometry.degree}, (_, level) => level < geometry.degree - ordinal ? 0 : 1);
    const value = homogeneous(prepared, span, seed, parameters).value;
    const weight = value[2]!;
    if (!Number.isFinite(weight) || weight <= 0) return numeric('Spline Bezier denominator is unavailable');
    const x = value[0]! / weight, y = value[1]! / weight;
    const point: [number, number] = [
      prepared.worldOrigin[0] + (prepared.xAxis[0] * x + prepared.yAxis[0] * y) * prepared.worldScale,
      prepared.worldOrigin[1] + (prepared.xAxis[1] * x + prepared.yAxis[1] * y) * prepared.worldScale,
    ];
    if (!point.every(Number.isFinite)) return numeric('Spline Bezier control exceeds the numeric range');
    return {point, weight};
  });
}

export function cadDrawingSplineSpanPoint(geometry: CadDrawingSplineGeometry, spanIndex: number, t: number): [number, number] {
  if (!Number.isFinite(t) || t < 0 || t > 1) return invalid('Spline span parameter must lie in [0,1]');
  const prepared = prepare(geometry), span = prepared.spansByIndex.get(spanIndex);
  if (!span) return invalid('Spline requires a nonempty knot span');
  const value = evaluate(prepared, span, initial(prepared, span), t);
  const result: [number, number] = [
    prepared.worldOrigin[0] + value.offset[0] * prepared.worldScale,
    prepared.worldOrigin[1] + value.offset[1] * prepared.worldScale,
  ];
  if (!result.every(Number.isFinite)) return numeric('Spline world point exceeds the numeric range');
  return result;
}

export function cadDrawingSplineSpanDerivative(geometry: CadDrawingSplineGeometry, spanIndex: number, t: number): [number, number] {
  if (!Number.isFinite(t) || t < 0 || t > 1) return invalid('Spline span parameter must lie in [0,1]');
  const prepared = prepare(geometry), span = prepared.spansByIndex.get(spanIndex);
  if (!span) return invalid('Spline requires a nonempty knot span');
  const {velocity} = evaluate(prepared, span, initial(prepared, span), t);
  const result: [number, number] = [velocity[0] * prepared.worldScale, velocity[1] * prepared.worldScale];
  if (!result.every(Number.isFinite)) return numeric('Spline derivative exceeds the numeric range');
  return result;
}

/** Positive rational weights keep the curve inside the affine control hull.
 * The conservative bounds also retain disconnected knot spans. */
export function cadDrawingSplineBounds(geometry: CadDrawingSplineGeometry): {min: [number, number]; max: [number, number]} {
  const min: [number, number] = [Infinity, Infinity], max: [number, number] = [-Infinity, -Infinity];
  for (const control of geometry.controlPoints) {
    const world = cadRegionWorldPoint(geometry.frame, control);
    for (const axis of [0, 1] as const) {
      min[axis] = Math.min(min[axis], world[axis]);
      max[axis] = Math.max(max[axis], world[axis]);
    }
  }
  return {min, max};
}

export function cadDrawingSplineSpanSpeedNormalized(
  geometry: CadDrawingSplineGeometry, spanIndex: number,
): {scale: number; speed: (t: number) => number} {
  const prepared = prepare(geometry), span = prepared.spansByIndex.get(spanIndex);
  if (!span) return invalid('Spline requires a nonempty knot span');
  const seed = initial(prepared, span);
  const speed = (t: number) => {
    if (!Number.isFinite(t) || t < 0 || t > 1) return invalid('Spline span parameter must lie in [0,1]');
    const {velocity} = evaluate(prepared, span, seed, t);
    return Math.hypot(...velocity);
  };
  return {scale: prepared.worldScale, speed};
}

/** Per-axis intrinsic normalization for translation-invariant line integrals.
 * The half-difference power stays separate so a finite world area need not
 * materialize an overflowing intrinsic extent or a squared world length. */
export function cadDrawingSplineLocalIntegralEvaluator(geometry: CadDrawingSplineGeometry) {
  const origin = geometry.controlPoints[0]!;
  const scales: number[] = [], halves: boolean[] = [];
  for (const axis of [0, 1] as const) {
    let scale = 0;
    for (const control of geometry.controlPoints) scale = Math.max(scale, Math.abs(control[axis] - origin[axis]));
    const half = !Number.isFinite(scale);
    if (half) {
      scale = 0;
      for (const control of geometry.controlPoints) scale = Math.max(scale, Math.abs(control[axis] * .5 - origin[axis] * .5));
    }
    if (!Number.isFinite(scale)) return numeric('Spline integral normalization exceeds the numeric range');
    scales.push(scale); halves.push(half);
  }
  const spans = cadDrawingSplineSpans(geometry);
  const prepared: Prepared = {
    geometry, coordinateScale: scales[0]!, coordinateScaleY: scales[1]!,
    halfCoordinates: halves[0]!, halfCoordinatesY: halves[1]!,
    worldScale: 1, worldOrigin: [0, 0], xAxis: [1, 0], yAxis: [0, 1],
    spansByIndex: new Map(spans.map(span => [span.index, span])),
  };
  return {
    scaleX: scales[0]!, scaleY: scales[1]!, powerOfTwo: Number(halves[0]) + Number(halves[1]), spans,
    span: (index: number) => {
      const span = prepared.spansByIndex.get(index);
      if (!span) return invalid('Spline requires a nonempty knot span');
      const seed = initial(prepared, span);
      return (t: number) => {
        if (!Number.isFinite(t) || t < 0 || t > 1) return invalid('Spline span parameter must lie in [0,1]');
        const value = evaluate(prepared, span, seed, t);
        return {point: value.offset, derivative: value.velocity};
      };
    },
  };
}
