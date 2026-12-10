import type { CadDrawingPoint } from './cadDrawingDocument';

export type CadDrawingArcGeometry = { center: CadDrawingPoint; radius: number; startAngle: number; sweepAngle: number };
const TAU = Math.PI * 2;
export function cadDrawingNormalizeAngle(angle: number): number {
  if (!Number.isFinite(angle)) throw Error('Invalid arc angle');
  const remainder = angle % TAU;
  const normalized = remainder < 0 ? remainder + TAU : remainder;
  return normalized === 0 || normalized >= TAU ? 0 : normalized;
}
export function cadDrawingArcPoint(arc: CadDrawingArcGeometry, ratio: number): CadDrawingPoint {
  if (!Number.isFinite(ratio)) throw Error('Invalid arc parameter');
  const angle = arc.startAngle + arc.sweepAngle * ratio;
  return [arc.center[0] + Math.cos(angle) * arc.radius, arc.center[1] + Math.sin(angle) * arc.radius];
}
/** Validate the numerical contract required by planar circular intersection math.
 * No arbitrary construction-centre range is imposed: squared terms must remain
 * finite, physical curve length must exceed the same 1e-9 m floor as line edges,
 * and start/middle/end must be distinguishable at this circle's floating scale.
 */
export function cadDrawingValidateArcGeometry(arc: CadDrawingArcGeometry): CadDrawingArcGeometry {
  const { center, radius, startAngle, sweepAngle } = arc;
  if (!Array.isArray(center) || center.length !== 2 || !Object.hasOwn(center, 0) || !Object.hasOwn(center, 1)
    || !center.every(value => typeof value === 'number' && Number.isFinite(value))
    || !Number.isFinite(radius) || radius <= 1e-9 || !Number.isFinite(startAngle) || startAngle < 0 || startAngle >= TAU
    || !Number.isFinite(sweepAngle) || sweepAngle === 0 || Math.abs(sweepAngle) >= TAU) throw Error('Invalid arc geometry');
  const length = radius * Math.abs(sweepAngle);
  if (!Number.isFinite(length) || length <= 1e-9) throw Error('Arc physical length must exceed 1e-9 metres');
  // Circle-circle and circle-line algorithms use these exact squared terms.
  if (!Number.isFinite(radius * radius) || !Number.isFinite(center[0] * center[0] + center[1] * center[1])) throw Error('Numerically unrepresentable arc: squared circle terms overflow');
  const resolution = Number.EPSILON * Math.max(Math.abs(center[0]), Math.abs(center[1]), radius);
  if (length <= resolution) throw Error('Numerically unrepresentable arc: curve is below circle precision');
  const points = [cadDrawingArcPoint(arc, 0), cadDrawingArcPoint(arc, .5), cadDrawingArcPoint(arc, 1)];
  if (points.some(point => !point.every(Number.isFinite)) || [[0, 1], [1, 2], [0, 2]].some(([a, b]) => Math.hypot(points[a!]![0] - points[b!]![0], points[a!]![1] - points[b!]![1]) <= resolution)) throw Error('Numerically unrepresentable arc: endpoints or midpoint cannot be distinguished; use a circle for a full turn');
  return { center: [center[0], center[1]], radius, startAngle, sweepAngle };
}
/** Angular membership includes both endpoints and accepts an explicit angular tolerance. */
export function cadDrawingArcContainsAngle(arc: CadDrawingArcGeometry, angle: number, tolerance = 1e-10): boolean {
  if (!Number.isFinite(angle) || !Number.isFinite(tolerance) || tolerance < 0) return false;
  const distance = cadDrawingNormalizeAngle((angle - arc.startAngle) * Math.sign(arc.sweepAngle));
  return distance <= Math.abs(arc.sweepAngle) + tolerance || TAU - distance <= tolerance;
}
/** Only the swept curve contributes to bounds; the unswept circle and centre do not. */
export function cadDrawingArcBounds(arc: CadDrawingArcGeometry): { min: CadDrawingPoint; max: CadDrawingPoint } {
  const points = [cadDrawingArcPoint(arc, 0), cadDrawingArcPoint(arc, 1)];
  const [x, y] = arc.center, r = arc.radius;
  const cardinals: CadDrawingPoint[] = [[x + r, y], [x, y + r], [x - r, y], [x, y - r]];
  for (let quadrant = 0; quadrant < 4; quadrant++) if (cadDrawingArcContainsAngle(arc, quadrant * Math.PI / 2, 0)) points.push(cardinals[quadrant]!);
  return { min: [Math.min(...points.map(point => point[0])), Math.min(...points.map(point => point[1]))], max: [Math.max(...points.map(point => point[0])), Math.max(...points.map(point => point[1]))] };
}
/** Exact circular interpolation through start/through/end, using a translated,
 * scaled determinant to avoid squaring large world coordinates.
 */
export function cadDrawingArcFromThreePoints(start: CadDrawingPoint, through: CadDrawingPoint, end: CadDrawingPoint): CadDrawingArcGeometry {
  for (const point of [start, through, end]) if (!Array.isArray(point) || point.length !== 2 || !Object.hasOwn(point, 0) || !Object.hasOwn(point, 1)
    || !point.every(value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 100000)) throw Error('Invalid arc input point');
  const ux = through[0] - start[0], uy = through[1] - start[1], vx = end[0] - start[0], vy = end[1] - start[1];
  if (Math.min(Math.hypot(ux, uy), Math.hypot(vx, vy), Math.hypot(end[0] - through[0], end[1] - through[1])) <= 1e-9) throw Error('Arc requires three distinct points');
  const scale = Math.max(Math.abs(ux), Math.abs(uy), Math.abs(vx), Math.abs(vy));
  const a = ux / scale, b = uy / scale, c = vx / scale, d = vy / scale;
  const cross = a * d - b * c;
  if (Math.abs(cross) <= Number.EPSILON * 64 * (Math.abs(a * d) + Math.abs(b * c))) throw Error('Arc points are collinear or numerically unstable');
  const u2 = a * a + b * b, v2 = c * c + d * d;
  const ox = (u2 * d - v2 * b) / (2 * cross) * scale, oy = (a * v2 - c * u2) / (2 * cross) * scale;
  const center: CadDrawingPoint = [start[0] + ox, start[1] + oy], radius = Math.hypot(ox, oy);
  if (!center.every(Number.isFinite) || !Number.isFinite(radius) || radius <= 1e-9) throw Error('Invalid arc circle');
  const startAngle = cadDrawingNormalizeAngle(Math.atan2(start[1] - center[1], start[0] - center[0]));
  const throughAngle = cadDrawingNormalizeAngle(Math.atan2(through[1] - center[1], through[0] - center[0]));
  const endAngle = cadDrawingNormalizeAngle(Math.atan2(end[1] - center[1], end[0] - center[0]));
  const positiveSweep = cadDrawingNormalizeAngle(endAngle - startAngle);
  const sweepAngle = cadDrawingNormalizeAngle(throughAngle - startAngle) < positiveSweep ? positiveSweep : positiveSweep - TAU;
  if (sweepAngle === 0 || Math.abs(sweepAngle) >= TAU) throw Error('Arc angles collapse numerically');
  const arc = cadDrawingValidateArcGeometry({ center, radius, startAngle, sweepAngle });
  // Near-collinear inputs can produce huge circles whose endpoints are no longer
  // represented accurately by double precision. Reject instead of drifting input.
  const tolerance = Math.max(1e-8, scale * 1e-9);
  for (const [point, ratio] of [[start, 0], [end, 1]] as const) {
    const reconstructed = cadDrawingArcPoint(arc, ratio);
    if (Math.hypot(reconstructed[0] - point[0], reconstructed[1] - point[1]) > tolerance) throw Error('Arc construction loses endpoint precision');
  }
  return arc;
}
