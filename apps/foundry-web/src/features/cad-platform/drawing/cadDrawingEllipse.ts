import {
  CadRegionCurveError,
  cadRegionCircleWorldArea,
  cadRegionCircleWorldLength,
  cadRegionCircleWorldPoint,
  cadRegionLocalPoint,
  cadRegionWorldPoint,
} from '#shared/cad-region';
import type {CadRegionFrame, CadRegionLength, CadRegionLengthOptions, CadRegionPoint} from '#shared/cad-region';

export type CadDrawingEllipseGeometry = {
  readonly frame: CadRegionFrame;
  readonly center: CadRegionPoint;
  readonly radius: number;
  readonly startAngle: number;
  readonly sweepAngle: number;
};

const TAU = Math.PI * 2;

function invalid(message: string): never {
  throw new CadRegionCurveError('invalid_geometry', message);
}

function point(value: unknown, label: string): CadRegionPoint {
  if (!Array.isArray(value) || value.length !== 2 || !Object.hasOwn(value, 0) || !Object.hasOwn(value, 1) || !value.every(number => typeof number === 'number' && Number.isFinite(number)))
    return invalid('Ellipse ' + label + ' must contain two finite coordinates');
  return Object.freeze([value[0], value[1]]);
}

/** Structural geometry admission does not impose a world-length work budget.
 * Numeric measurements expose their own unavailable result independently. */
export function cadDrawingValidateEllipseGeometry(value: unknown): CadDrawingEllipseGeometry {
  if (value === null || typeof value !== 'object')
    return invalid('Ellipse geometry is required');
  const input = value as Record<string, unknown>;
  if (input.frame === null || typeof input.frame !== 'object')
    return invalid('Ellipse frame is required');
  const rawFrame = input.frame as Record<string, unknown>;
  const frameFields = ['origin', 'anchor', 'xAxis', 'yAxis'];
  if (!frameFields.every(field => Object.hasOwn(rawFrame, field)) || Reflect.ownKeys(rawFrame).some(field => typeof field !== 'string' || !frameFields.includes(field)))
    return invalid('Ellipse frame must contain origin, anchor, X axis and Y axis only');
  const frame: CadRegionFrame = Object.freeze({
    origin: point(rawFrame.origin, 'frame origin'),
    anchor: point(rawFrame.anchor, 'frame anchor'),
    xAxis: point(rawFrame.xAxis, 'frame X axis'),
    yAxis: point(rawFrame.yAxis, 'frame Y axis'),
  });
  cadRegionLocalPoint(frame, frame.anchor);
  if (typeof input.radius !== 'number' || !Number.isFinite(input.radius) || input.radius <= 0)
    return invalid('Ellipse radius must be finite and positive');
  if (typeof input.startAngle !== 'number' || !Number.isFinite(input.startAngle) || input.startAngle < 0 || input.startAngle >= TAU)
    return invalid('Ellipse start angle must lie in [0, 2π)');
  if (typeof input.sweepAngle !== 'number' || !Number.isFinite(input.sweepAngle) || input.sweepAngle === 0 || Math.abs(input.sweepAngle) > TAU)
    return invalid('Ellipse sweep must be nonzero and span at most one turn');
  return Object.freeze({frame, center: point(input.center, 'center'), radius: input.radius, startAngle: input.startAngle, sweepAngle: input.sweepAngle});
}

export function cadDrawingEllipseClosed(geometry: CadDrawingEllipseGeometry): boolean {
  return Math.abs(geometry.sweepAngle) === TAU;
}

export function cadDrawingEllipseCenter(geometry: CadDrawingEllipseGeometry): [number, number] {
  return [...cadRegionWorldPoint(geometry.frame, geometry.center)];
}

/** t follows the original signed angular interval. Endpoint evaluation retains
 * the start/offset split instead of first rounding start + a tiny sweep. */
export function cadDrawingEllipsePoint(geometry: CadDrawingEllipseGeometry, t: number): [number, number] {
  if (!Number.isFinite(t) || t < 0 || t > 1)
    return invalid('Ellipse parameter must lie in [0, 1]');
  if (t === 1 && cadDrawingEllipseClosed(geometry))
    return [...cadRegionCircleWorldPoint(geometry.frame, geometry.center, geometry.radius, geometry.startAngle)];
  const delta = geometry.sweepAngle * t;
  if (t > 0 && delta === 0)
    throw new CadRegionCurveError('numeric_range', 'Ellipse parameter offset underflowed');
  return [...cadRegionCircleWorldPoint(geometry.frame, geometry.center, geometry.radius, geometry.startAngle, delta)];
}

function containsAngle(geometry: CadDrawingEllipseGeometry, angle: number): boolean {
  if (cadDrawingEllipseClosed(geometry))
    return true;
  const difference = geometry.sweepAngle > 0 ? angle - geometry.startAngle : geometry.startAngle - angle;
  const reduced = ((difference % TAU) + TAU) % TAU;
  return reduced <= Math.abs(geometry.sweepAngle);
}

/** Endpoints and exact stationary-angle candidates of the affine conic.
 * Trigonometric evaluation retains ordinary binary64 numerical precision. */
export function cadDrawingEllipseBounds(geometry: CadDrawingEllipseGeometry): {min:[number,number];max:[number,number]} {
  const points:CadRegionPoint[] = [cadDrawingEllipsePoint(geometry, 0), cadDrawingEllipsePoint(geometry, 1)];
  for (const axis of [0, 1] as const) {
    const first = Math.atan2(geometry.frame.yAxis[axis], geometry.frame.xAxis[axis]);
    for (const angle of [first, first + Math.PI]) {
      if (containsAngle(geometry, angle))
        points.push(cadRegionCircleWorldPoint(geometry.frame, geometry.center, geometry.radius, angle));
    }
  }
  return {
    min: [Math.min(...points.map(point => point[0])), Math.min(...points.map(point => point[1]))],
    max: [Math.max(...points.map(point => point[0])), Math.max(...points.map(point => point[1]))],
  };
}

export function cadDrawingEllipseWorldLength(geometry: CadDrawingEllipseGeometry, options: CadRegionLengthOptions = {}): CadRegionLength {
  return cadRegionCircleWorldLength(geometry.frame, geometry.radius, geometry.startAngle, geometry.sweepAngle, options);
}

export function cadDrawingEllipseWorldArea(geometry: CadDrawingEllipseGeometry): {value:number|null;method:string;reason?:string} {
  if (!cadDrawingEllipseClosed(geometry))
    return {value:null,method:'open-ellipse-area-v1',reason:'open_curve'};
  return cadRegionCircleWorldArea(geometry.frame, geometry.radius);
}
