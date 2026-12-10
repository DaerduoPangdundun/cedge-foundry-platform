export type CadDrawingSourceEllipseAnalyticSupport = Readonly<{
  coordinateSpace: 'wcs_ellipse_parameters';
  center: readonly [number, number, number];
  majorAxis: readonly [number, number, number];
  extrusion: readonly [number, number, number];
  ratio: number;
}>;

export type CadDrawingSourceEllipseGeometry = {
  readonly sourceEllipse: Readonly<{
    startParam: number;
    endParam: number;
    sweepRadians: number;
    closed: boolean;
    spanStatus?: string;
  }>;
  /** Present only when complete original analytic parameters were validated.
   * An interval-only historical record cannot certify an ellipse support. */
  readonly analyticSupport?: CadDrawingSourceEllipseAnalyticSupport;
};

export type CadDrawingSourceEllipseAnalyticGeometry = CadDrawingSourceEllipseGeometry & {
  readonly analyticSupport: CadDrawingSourceEllipseAnalyticSupport;
};

export type CadDrawingSourceEllipseEvidence = CadDrawingSourceEllipseGeometry & {
  readonly handle: string;
  readonly entityId: string;
  readonly layer: string;
  readonly scaleToMetres: number;
  readonly unitSource: string;
  readonly quantityIds: readonly string[];
};

type Unsupported = {readonly reason: 'unsupported-geometry'; readonly message: string};
const PERIOD = 6.283185307179586476925286766559005768;

function vector3(value: unknown): value is [number, number, number] {
  return Array.isArray(value) && value.length === 3
    && [0, 1, 2].every(index => Object.hasOwn(value, index)
      && typeof value[index] === 'number' && Number.isFinite(value[index]));
}

function analyticSupport(geometry: Record<string, unknown>): CadDrawingSourceEllipseAnalyticSupport | Unsupported | undefined {
  const fields = ['center', 'majorAxis', 'extrusion', 'ratio'];
  if (!fields.some(field => Object.hasOwn(geometry, field))) return undefined;
  const {center, majorAxis, extrusion, ratio} = geometry;
  if (!vector3(center) || !vector3(majorAxis) || !vector3(extrusion)
    || typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio <= 0) {
    return unsupported('Complete finite original ELLIPSE center, major axis, extrusion and positive ratio are required.', geometry);
  }
  // Native ELLIPSE geometry is WCS even when ordinary DXF records omit the
  // recovery marker. An explicit different coordinate space cannot be inferred.
  if (geometry.sourceCoordinateSpace !== undefined && geometry.sourceCoordinateSpace !== 'wcs_ellipse_parameters') {
    return unsupported('Original ELLIPSE analytic parameters must use the native WCS coordinate space.', geometry);
  }
  const majorLength = Math.sqrt(majorAxis[0] * majorAxis[0] + majorAxis[1] * majorAxis[1] + majorAxis[2] * majorAxis[2]);
  const cross = [
    extrusion[1] * majorAxis[2] - extrusion[2] * majorAxis[1],
    extrusion[2] * majorAxis[0] - extrusion[0] * majorAxis[2],
    extrusion[0] * majorAxis[1] - extrusion[1] * majorAxis[0],
  ];
  const crossLength = Math.sqrt(cross[0]! * cross[0]! + cross[1]! * cross[1]! + cross[2]! * cross[2]!);
  // These are the producer's construction-domain checks, shared by ordinary
  // recovered DWG, dynamic DWG and DXF. Raw extrusion magnitude is preserved.
  if (!Number.isFinite(majorLength) || majorLength <= 1e-12
    || !Number.isFinite(crossLength) || crossLength <= 1e-12) {
    return unsupported('Original ELLIPSE axes do not provide a representable native analytic support.', geometry);
  }
  const minorLength = majorLength * ratio;
  const minorAxis = cross.map(value => value / crossLength * minorLength);
  if (!Number.isFinite(minorLength) || minorLength === 0
    || minorAxis.some(value => !Number.isFinite(value)) || minorAxis.every(value => value === 0)) {
    return unsupported('Original ELLIPSE minor axis exceeds the analytic numeric range.', geometry);
  }
  return Object.freeze({
    coordinateSpace: 'wcs_ellipse_parameters',
    center: Object.freeze([...center]) as readonly [number, number, number],
    majorAxis: Object.freeze([...majorAxis]) as readonly [number, number, number],
    extrusion: Object.freeze([...extrusion]) as readonly [number, number, number],
    ratio,
  });
}

function unsupported(message: string, geometry?: Record<string, unknown>): Unsupported {
  const details = [geometry?.ellipseSpanStatus, geometry?.sourceDiagnostic]
    .filter((value): value is string => typeof value === 'string' && value.length > 0);
  return Object.freeze({reason: 'unsupported-geometry', message: [message, ...details].join(' ')});
}

/** Eligibility follows native ellipse_parameter_span.hpp. Capped positive
 * overspans remain unavailable for editing because measurement capping cannot
 * certify the authored curve's extent or closedness. Original parameters stay
 * unchanged for eligible source geometry, including wrapped negative spans. */
export function cadReadDrawingSourceEllipseEligibility(
  geometryJson: unknown,
): CadDrawingSourceEllipseGeometry | Unsupported {
  let decoded: unknown;
  try { decoded = typeof geometryJson === 'string' ? JSON.parse(geometryJson) : undefined; }
  catch { return unsupported('Original ELLIPSE parameter evidence is malformed.'); }
  if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) return unsupported('Original ELLIPSE parameter evidence is unavailable.');
  const geometry = decoded as Record<string, unknown>;
  if (geometry.type !== 'ELLIPSE') return unsupported('Original geometry must identify an ELLIPSE.', geometry);
  const start = geometry.startParam, end = geometry.endParam;
  if (typeof start !== 'number' || !Number.isFinite(start) || typeof end !== 'number' || !Number.isFinite(end)) {
    return unsupported('Finite original ELLIPSE start and end parameters are required.', geometry);
  }
  const delta = end - start;
  if (!Number.isFinite(delta)) return unsupported('The original ELLIPSE parameter interval exceeds numeric range.', geometry);
  if (delta === 0) return unsupported('The original ELLIPSE parameter interval is empty.', geometry);
  if (delta > PERIOD) return unsupported('The original ELLIPSE parameter interval exceeds one positive period.', geometry);
  if (geometry.ellipseSpanStatus === 'positive_overspan_capped') return unsupported('The native ELLIPSE span certificate reports a capped positive overspan.', geometry);
  let sweepRadians = delta, closed = delta === PERIOD;
  if (delta < 0) {
    const remainder = delta % PERIOD;
    sweepRadians = remainder === 0 ? PERIOD : remainder + PERIOD;
    closed = remainder === 0;
  }
  const support = analyticSupport(geometry);
  if (support && 'reason' in support) return support;
  return Object.freeze({sourceEllipse: Object.freeze({
    startParam: start, endParam: end, sweepRadians, closed,
    ...(typeof geometry.ellipseSpanStatus === 'string' ? {spanStatus: geometry.ellipseSpanStatus} : {}),
  }), ...(support ? {analyticSupport: support} : {})});
}

/** Exact-source consumers require complete original parameters. Historical
 * interval-only eligibility remains usable by the existing sampled-copy path. */
export function cadReadDrawingSourceEllipseAnalyticGeometry(
  geometryJson: unknown,
): CadDrawingSourceEllipseAnalyticGeometry | Unsupported {
  const result = cadReadDrawingSourceEllipseEligibility(geometryJson);
  if ('reason' in result) return result;
  if (!result.analyticSupport) return unsupported('Original ELLIPSE analytic support evidence is unavailable.');
  return result as CadDrawingSourceEllipseAnalyticGeometry;
}
