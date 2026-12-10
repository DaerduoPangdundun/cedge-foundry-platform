import {cadDrawingSplineSpans, cadDrawingSplineSpanSpeedNormalized} from './cad_spline_geometry.js';
import type {CadDrawingSplineGeometry} from './cad_spline_geometry.js';
import type {CadRegionLength} from './cad_region.js';
import {cadDrawingSplineIntegral, type CadDrawingSplineIntegralOptions} from './cad_spline_integral.js';

export type CadDrawingSplineLengthOptions = CadDrawingSplineIntegralOptions;

/** Existing normalized speed quadrature retains its evaluation order, global
 * discrepancy budget and estimated-error semantics. */
export function cadDrawingSplineWorldLength(
  geometry: CadDrawingSplineGeometry,
  options: CadDrawingSplineLengthOptions = {},
): CadRegionLength {
  function* spans() {
    for (const span of cadDrawingSplineSpans(geometry)) {
      const normalized = cadDrawingSplineSpanSpeedNormalized(geometry, span.index);
      yield {scale: normalized.scale, value: normalized.speed};
    }
  }
  return cadDrawingSplineIntegral(spans, options, 'rational-spline-adaptive-simpson-v1');
}
