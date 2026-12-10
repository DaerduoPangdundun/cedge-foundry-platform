import {
  cadDrawingValidateSplineGeometry,
  cadDrawingSplineWorldLength,
  cadDrawingSplineWorldArea,
  cadDrawingSplineParameterClosure,
} from '@foundry-platform/shared/cad-spline';
import {PlatformOperationError} from '../../operations/platform_operation_registry.js';
import type {CadDraftingEntity} from './cad_drafting_contract.js';

type Spline = Extract<CadDraftingEntity, {kind: 'spline'}>;

function invalid(message: string): never {
  throw new PlatformOperationError('cad_drafting_invalid', message, 400);
}

/** World XY controls use metres. Knot parameters and positive weights retain
 * their authored values, independently of world coordinates. */
export function draftSplineMeasurement(entity: Spline) {
  try {
    const geometry = cadDrawingValidateSplineGeometry({
      frame: {origin: [0, 0], anchor: [0, 0], xAxis: [1, 0], yAxis: [0, 1]},
      degree: entity.degree,
      knots: entity.knots,
      controlPoints: entity.controlPoints,
      ...(entity.weights === undefined ? {} : {weights: entity.weights}),
    });
    if (entity.closed) {
      const closure = cadDrawingSplineParameterClosure(geometry);
      if (!closure.closed) invalid('Spline parameters do not form a continuous closed curve.');
    }
    const length = cadDrawingSplineWorldLength(geometry);
    if (length.value === null || !(length.value > 0)) {
      invalid('Spline length cannot be measured within the supported numerical domain.');
    }
    const area = entity.closed ? cadDrawingSplineWorldArea({...geometry, closed: true}) : null;
    return {length: length.value, area: area?.value ?? null,
      referenceAreaErrorEstimate: area?.errorEstimate ?? 0};
  } catch (error) {
    if (error instanceof PlatformOperationError) throw error;
    return invalid('Invalid spline control points, degree, knots or positive weights.');
  }
}

export function draftSplineFlags(entity: Spline): number {
  return 8 | (entity.closed ? 1 : 0) | (entity.periodic ? 2 : 0) | (entity.weights?.length ? 4 : 0);
}

export function draftSplineLengthMatches(actual: number, expected: number): boolean {
  const tolerance = Math.max(1e-10 * Math.abs(expected), 64 * Number.MIN_VALUE);
  return Number.isFinite(actual) && actual > 0 && Math.abs(actual - expected) <= tolerance;
}

/** Compare the exact received source parameters after native DXF parsing. */
export function draftSplineMatchesGeometry(geometry: Record<string, unknown>, entity: Spline): boolean {
  const sameNumbers = (actual: unknown, expected: readonly number[]) =>
    Array.isArray(actual) && actual.length === expected.length && expected.every((value, index) => actual[index] === value);
  const controls = geometry.controlPoints;
  return geometry.type === 'SPLINE'
    && geometry.degree === entity.degree
    && geometry.flags === draftSplineFlags(entity)
    && sameNumbers(geometry.knots, entity.knots)
    && sameNumbers(geometry.weights, entity.weights ?? [])
    && sameNumbers(geometry.extrusion, [0, 0, 1])
    && Array.isArray(geometry.fitPoints) && geometry.fitPoints.length === 0
    && Array.isArray(controls) && controls.length === entity.controlPoints.length
    && entity.controlPoints.every((point, index) => sameNumbers(controls[index], [point[0]!, point[1]!, 0]));
}

/** The native parser qualifies its own planar source-area measurements.
 * Sampled boundaries retain their diagnostic while the receipt area stays nullable. */
export function draftSplineVerifiedArea(geometry: Record<string, unknown>, nativeArea: number | null,
  referenceArea: number | null, referenceErrorEstimate = 0): {area: number | null; areaMethod: string; areaReason?: string} {
  const method = typeof geometry.areaMethod === 'string' && geometry.areaMethod.length > 0 && geometry.areaMethod.length <= 128
    ? geometry.areaMethod : 'unavailable';
  const status = typeof geometry.areaStatus === 'string' && geometry.areaStatus.length > 0 && geometry.areaStatus.length <= 128
    ? geometry.areaStatus : undefined;
  if (nativeArea !== null && !Number.isFinite(nativeArea)) {
    throw new PlatformOperationError('cad_drafting_unavailable', 'Native spline area is nonfinite.', 422);
  }
  if (nativeArea === null) {
    return {area: null, areaMethod: method,
      areaReason: status && status !== 'source_integrated_area' ? status : 'native_area_unavailable'};
  }
  const qualified = method === 'xy-planar-source-integrated-control-spline-sampled-boundary-v1'
    && status === 'source_integrated_area';
  if (!qualified) {
    return {area: null, areaMethod: method,
      areaReason: status && status !== 'source_integrated_area' ? status : 'unverified_native_area_method'};
  }
  const tolerance = Math.max(1e-10 * Math.abs(referenceArea ?? 0), referenceErrorEstimate, 64 * Number.MIN_VALUE);
  if (referenceArea === null || nativeArea < 0
      || referenceArea > referenceErrorEstimate && nativeArea === 0
      || referenceArea === 0 && referenceErrorEstimate === 0 && nativeArea !== 0
      || Math.abs(nativeArea - referenceArea) > tolerance) {
    throw new PlatformOperationError('cad_drafting_unavailable', 'Native spline area did not match its independent source integral.', 422);
  }
  return {area: nativeArea, areaMethod: method};
}
