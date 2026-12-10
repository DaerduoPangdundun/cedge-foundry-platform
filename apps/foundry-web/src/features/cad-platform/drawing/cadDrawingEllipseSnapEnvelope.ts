import {cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
import {cadDrawingProducerScalarMath as math} from './cadDrawingProducerPrecision';
import type {CadDrawingProducerScalar} from './cadDrawingProducerPrecision';
import type {CadDrawingEllipseGeometry} from './cadDrawingEllipse';

type Envelope = {min: [number, number]; max: [number, number]};

function interval(value: CadDrawingProducerScalar): [number, number] | null {
  if (!math.good(value)) return null;
  const low = value.value - value.error;
  const high = value.value + value.error;
  const result: [number, number] = [low - cadDrawingCoordinateUlp(low), high + cadDrawingCoordinateUlp(high)];
  return result.every(Number.isFinite) ? result : null;
}

/** Full affine conic enclosure using |sin|, |cos| <= 1. The scalar error
 * bounds retain cancellation and arithmetic roundoff. An unavailable finite
 * enclosure leaves the existing exact geometry path responsible for admission. */
export function cadDrawingEllipseSnapEnvelope(geometry: CadDrawingEllipseGeometry): Envelope | null {
  const min: [number, number] = [0, 0];
  const max: [number, number] = [0, 0];
  for (const axis of [0, 1] as const) {
    const x = math.mul(math.base(geometry.frame.xAxis[axis]),
      math.sub(math.base(geometry.center[0]), math.base(geometry.frame.origin[0])));
    const y = math.mul(math.base(geometry.frame.yAxis[axis]),
      math.sub(math.base(geometry.center[1]), math.base(geometry.frame.origin[1])));
    const center = math.add(math.add(math.base(geometry.frame.anchor[axis]), x), y);
    const extent = math.mul(math.base(Math.abs(geometry.radius)),
      math.add(math.base(Math.abs(geometry.frame.xAxis[axis])), math.base(Math.abs(geometry.frame.yAxis[axis]))));
    const lower = interval(math.sub(center, extent));
    const upper = interval(math.add(center, extent));
    if (!lower || !upper) return null;
    min[axis] = lower[0];
    max[axis] = upper[1];
  }
  return {min, max};
}

export function cadDrawingEllipseSnapAperture(
  pointer: readonly [number, number], tolerance: number,
): Envelope | null {
  const min: [number, number] = [0, 0];
  const max: [number, number] = [0, 0];
  for (const axis of [0, 1] as const) {
    const lower = interval(math.sub(math.base(pointer[axis]), math.base(tolerance)));
    const upper = interval(math.add(math.base(pointer[axis]), math.base(tolerance)));
    if (!lower || !upper) return null;
    min[axis] = lower[0];
    max[axis] = upper[1];
  }
  return {min, max};
}

export function cadDrawingEllipseSnapEnvelopeOutside(envelope: Envelope | null, aperture: Envelope | null): boolean {
  if (!envelope || !aperture) return false;
  return aperture.max[0] < envelope.min[0] || aperture.min[0] > envelope.max[0]
    || aperture.max[1] < envelope.min[1] || aperture.min[1] > envelope.max[1];
}
