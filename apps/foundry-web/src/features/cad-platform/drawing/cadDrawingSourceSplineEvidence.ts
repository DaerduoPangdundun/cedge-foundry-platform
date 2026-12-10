export type CadDrawingSourceSplinePoint = readonly [number, number, number];

export type CadDrawingSourceSplineMetadata = Readonly<{
  controlPointTolerance?: number;
  knotTolerance?: number;
  fitTolerance?: number | null;
  scenario?: number;
  weighted?: boolean;
  fitPointOnly?: boolean;
  recoveredFromOriginalDwg?: boolean;
  sourceRecoveryScope?: string;
  sourceCoordinateSpace?: string;
  sourceCurveRecovery?: string;
  sourceCurveEntityType?: string;
  sourceInvisible?: boolean;
  sourceLayerHandle?: string;
  sourceOwnerHandle?: string;
  disconnectedComponentCount?: number;
  lengthMethod?: string;
  lengthStatus?: string;
  sourceLengthEstimatedIntegrationError?: number;
  sourceLengthIntegrationEvaluations?: number;
  fitReconstructionMethod?: string;
  sourceLengthLowerBound?: number;
  sourceLengthUpperBound?: number;
  sourceLengthRelativeTolerance?: number;
  sourceLengthSubdivisionLeaves?: number;
  sourceLengthBoundBasis?: string;
  areaMethod?: string;
  areaStatus?: string;
}>;

type SplineParameters = CadDrawingSourceSplineMetadata & Readonly<{
  degree: number;
  flags: number;
  closed: boolean;
  periodic: boolean;
  rational: boolean;
  planar: boolean;
  linear: boolean;
  /** Native geometry coordinates are WCS, or definition-local WCS inside INSERT.
   * Extrusion is retained as metadata and never applied again to these points. */
  extrusion: CadDrawingSourceSplinePoint;
  fitPoints?: readonly CadDrawingSourceSplinePoint[];
  /** A zero native tangent means unspecified. Preserve it without normalization. */
  startTangent?: CadDrawingSourceSplinePoint | null;
  endTangent?: CadDrawingSourceSplinePoint | null;
}>;

export type CadDrawingSourceControlSpline = SplineParameters & Readonly<{
  basis: 'control-points';
  controlPoints: readonly CadDrawingSourceSplinePoint[];
  knots: readonly number[];
  /** Missing or empty weights retain the native implicit unit-weight convention. */
  weights?: readonly number[];
  domain: readonly [number, number];
}>;

export type CadDrawingSourceControlSplineGeometry = Readonly<{
  sourceSpline: CadDrawingSourceControlSpline;
}>;

export type CadDrawingSourceFitSplineGeometry = Readonly<{sourceFitSpline: CadDrawingSourceFitSpline}>;
export type CadDrawingSourceSplineGeometry = CadDrawingSourceControlSplineGeometry | CadDrawingSourceFitSplineGeometry;

export type CadDrawingSourceFitSpline = SplineParameters & Readonly<{
  basis: 'fit-points';
  fitPoints: readonly CadDrawingSourceSplinePoint[];
}>;

export type CadDrawingSourceSplineReconstructionRequired = Readonly<{
  reason: 'reconstruction-required';
  message: string;
  sourceFitSpline: CadDrawingSourceFitSpline;
}>;

export type CadDrawingSourceSplineUnsupported = Readonly<{
  reason: 'unsupported-geometry';
  message: string;
}>;

export type CadDrawingSourceSplineReadResult = CadDrawingSourceControlSplineGeometry
  | CadDrawingSourceSplineReconstructionRequired | CadDrawingSourceSplineUnsupported;

export type CadDrawingSourceSplineEvidence = CadDrawingSourceSplineGeometry & Readonly<{
  handle: string;
  entityId: string;
  layer: string;
  scaleToMetres: number;
  unitSource: string;
  quantityIds: readonly string[];
}>;

class InvalidSpline extends Error {}

function requireValue(condition: boolean, message: string): asserts condition {
  if (!condition) throw new InvalidSpline(message);
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function vector(value: unknown): CadDrawingSourceSplinePoint {
  requireValue(Array.isArray(value) && value.length === 3
    && [0, 1, 2].every(index => Object.hasOwn(value, index) && finite(value[index])),
  'Original SPLINE points and vectors require three finite coordinates.');
  return Object.freeze([value[0], value[1], value[2]]) as CadDrawingSourceSplinePoint;
}

function points(value: unknown, field: string): readonly CadDrawingSourceSplinePoint[] {
  requireValue(Array.isArray(value), `Original SPLINE ${field} must be an array.`);
  const result: CadDrawingSourceSplinePoint[] = [];
  for (let index = 0; index < value.length; index += 1) {
    requireValue(Object.hasOwn(value, index), `Original SPLINE ${field} must be dense.`);
    result.push(vector(value[index]));
  }
  return Object.freeze(result);
}

function numbers(value: unknown, field: string): readonly number[] {
  requireValue(Array.isArray(value), `Original SPLINE ${field} must be an array.`);
  const result: number[] = [];
  for (let index = 0; index < value.length; index += 1) {
    requireValue(Object.hasOwn(value, index) && finite(value[index]),
      `Original SPLINE ${field} must contain finite numbers.`);
    result.push(value[index]);
  }
  return Object.freeze(result);
}

function metadata(geometry: Record<string, unknown>): CadDrawingSourceSplineMetadata {
  const result: Record<string, unknown> = {};
  const strings = ['sourceRecoveryScope', 'sourceCoordinateSpace', 'sourceCurveRecovery',
    'sourceCurveEntityType', 'sourceLayerHandle', 'sourceOwnerHandle', 'lengthMethod',
    'lengthStatus', 'fitReconstructionMethod', 'sourceLengthBoundBasis', 'areaMethod', 'areaStatus'];
  const booleans = ['weighted', 'fitPointOnly', 'recoveredFromOriginalDwg', 'sourceInvisible'];
  const nonnegative = ['controlPointTolerance', 'knotTolerance', 'sourceLengthEstimatedIntegrationError',
    'sourceLengthLowerBound', 'sourceLengthUpperBound', 'sourceLengthRelativeTolerance'];
  const integers = ['scenario', 'disconnectedComponentCount', 'sourceLengthIntegrationEvaluations',
    'sourceLengthSubdivisionLeaves'];
  for (const field of strings) {
    if (!Object.hasOwn(geometry, field)) continue;
    requireValue(typeof geometry[field] === 'string', `Original SPLINE ${field} must be a string.`);
    result[field] = geometry[field];
  }
  for (const field of booleans) {
    if (!Object.hasOwn(geometry, field)) continue;
    requireValue(typeof geometry[field] === 'boolean', `Original SPLINE ${field} must be a boolean.`);
    result[field] = geometry[field];
  }
  for (const field of nonnegative) {
    if (!Object.hasOwn(geometry, field)) continue;
    const value = geometry[field];
    requireValue(finite(value) && value >= 0, `Original SPLINE ${field} must be finite and nonnegative.`);
    result[field] = value;
  }
  for (const field of integers) {
    if (!Object.hasOwn(geometry, field)) continue;
    const value = geometry[field];
    requireValue(finite(value) && Number.isSafeInteger(value) && value >= 0,
      `Original SPLINE ${field} must be a nonnegative safe integer.`);
    result[field] = value;
  }
  if (Object.hasOwn(geometry, 'fitTolerance')) {
    const value = geometry.fitTolerance;
    requireValue(value === null || (finite(value) && value >= 0),
      'Original SPLINE fitTolerance must be null or finite and nonnegative.');
    result.fitTolerance = value;
  }
  return result;
}

function readGeometry(geometry: Record<string, unknown>): CadDrawingSourceSplineReadResult {
  requireValue(geometry.type === 'SPLINE', 'Original SPLINE geometry type is required.');
  const {degree, flags} = geometry;
  // This is the degree domain accepted by the native original-control producer.
  requireValue(finite(degree) && Number.isInteger(degree) && degree >= 1 && degree <= 16,
    'Original SPLINE degree must be an integer from 1 through 16.');
  requireValue(finite(flags) && Number.isSafeInteger(flags) && flags >= 0,
    'Original SPLINE flags must be a nonnegative safe integer.');
  const bit = (mask: number) => Math.floor(flags / mask) % 2 === 1;
  const closed = bit(1), periodic = bit(2), rational = bit(4);
  for (const [field, expected] of [['closed', closed], ['periodic', periodic], ['rational', rational]] as const) {
    if (!Object.hasOwn(geometry, field)) continue;
    requireValue(geometry[field] === expected, `Original SPLINE ${field} conflicts with its flags.`);
  }
  const optionalMetadata = metadata(geometry);
  const controlPoints = points(geometry.controlPoints, 'controlPoints');
  const knots = numbers(geometry.knots, 'knots');
  const weights = Object.hasOwn(geometry, 'weights') ? numbers(geometry.weights, 'weights') : undefined;
  requireValue(weights === undefined || weights.every(weight => weight > 0),
    'Original SPLINE weights must be positive.');
  const fitPoints = Object.hasOwn(geometry, 'fitPoints') ? points(geometry.fitPoints, 'fitPoints') : undefined;
  const parameters: SplineParameters = {
    ...optionalMetadata, degree, flags, closed, periodic, rational, planar: bit(8), linear: bit(16),
    extrusion: vector(geometry.extrusion),
    ...(fitPoints === undefined ? {} : {fitPoints}),
  };
  for (const field of ['startTangent', 'endTangent'] as const) {
    if (Object.hasOwn(geometry, field)) {
      Object.assign(parameters, {[field]: geometry[field] === null ? null : vector(geometry[field])});
    }
  }
  const fitOnly = controlPoints.length === 0 && knots.length === 0;
  const space = geometry.sourceCoordinateSpace;
  requireValue(space === undefined || space === 'wcs_control_points' || (fitOnly && space === 'wcs_fit_points'),
    'Original SPLINE parameters must use the native WCS coordinate space.');
  if (fitOnly) {
    requireValue(fitPoints !== undefined && fitPoints.length >= 2 && (weights === undefined || weights.length === 0)
      && geometry.fitPointOnly !== false,
    'Original fit-only SPLINE requires at least two fit points and no control weights.');
    return Object.freeze({
      reason: 'reconstruction-required' as const,
      message: 'Original SPLINE contains fit points without control points or knots. A declared fit reconstruction is required, with zero or absent tangents treated as unspecified.',
      sourceFitSpline: Object.freeze({...parameters, basis: 'fit-points', fitPoints}),
    });
  }
  requireValue(geometry.fitPointOnly !== true, 'Original SPLINE fitPointOnly conflicts with its control definition.');
  requireValue(controlPoints.length > degree && knots.length === controlPoints.length + degree + 1,
    'Original SPLINE control count and knot count must match its degree.');
  requireValue(weights === undefined || weights.length === 0 || weights.length === controlPoints.length,
    'Original SPLINE nonempty weights must match the control count.');
  for (let index = 1; index < knots.length; index += 1) {
    requireValue(knots[index]! >= knots[index - 1]!, 'Original SPLINE knots must be nondecreasing.');
  }
  const start = knots[degree]!, end = knots[controlPoints.length]!;
  requireValue(start < end, 'Original SPLINE active knot domain must be nonempty.');
  // Retain repeated knots and the raw parameter domain. No display tolerance,
  // coordinate quota or endpoint welding participates in source eligibility.
  return Object.freeze({sourceSpline: Object.freeze({
    ...parameters, basis: 'control-points', controlPoints, knots,
    ...(weights === undefined ? {} : {weights}),
    domain: Object.freeze([start, end]) as readonly [number, number],
  })});
}

export function cadReadDrawingSourceSplineGeometry(geometryJson: string): CadDrawingSourceSplineReadResult {
  if (typeof geometryJson !== 'string') {
    return Object.freeze({reason: 'unsupported-geometry' as const, message: 'Original SPLINE geometry JSON string is required.'});
  }
  let geometry: unknown;
  try { geometry = JSON.parse(geometryJson); } catch {
    return Object.freeze({reason: 'unsupported-geometry' as const, message: 'Original SPLINE geometry JSON is invalid.'});
  }
  if (geometry === null || typeof geometry !== 'object' || Array.isArray(geometry)) {
    return Object.freeze({reason: 'unsupported-geometry' as const, message: 'Original SPLINE geometry object is required.'});
  }
  try {
    return readGeometry(geometry as Record<string, unknown>);
  } catch (error) {
    if (!(error instanceof InvalidSpline)) throw error;
    return Object.freeze({reason: 'unsupported-geometry' as const, message: error.message});
  }
}

/** A strict original-control entry keeps fit reconstruction explicitly pending. */
export function cadReadDrawingSourceControlSplineGeometry(geometryJson: string): CadDrawingSourceSplineReadResult {
  return cadReadDrawingSourceSplineGeometry(geometryJson);
}

/** Transport validated fit parameters with their native identity before a
 * separately declared reconstruction. The strict original-control reader
 * retains its reconstruction-required result. */
export function cadReadDrawingSourceSplineTransportGeometry(geometryJson: string): CadDrawingSourceSplineGeometry | CadDrawingSourceSplineUnsupported {
  const result = cadReadDrawingSourceSplineGeometry(geometryJson);
  if ('reason' in result && result.reason === 'reconstruction-required') {
    return Object.freeze({sourceFitSpline: result.sourceFitSpline});
  }
  return result;
}
