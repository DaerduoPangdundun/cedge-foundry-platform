import {CadRegionCurveError} from '#shared/cad-region';
import {cadDrawingSplineSpans, cadDrawingSplineSpanBezier} from './cadDrawingSpline';
import type {CadDrawingSplineGeometry} from './cadDrawingSpline';

type Point = [number, number];
type Control = {point: Point; weight: number};
export type CadDrawingSplineDisplay = {
  paths: {spanIndex: number; points: Point[]}[];
  complete: boolean;
  reason?: string;
};

function distance(point: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const length = Math.hypot(dx, dy);
  if (length === 0) return Math.hypot(point[0] - a[0], point[1] - a[1]);
  const ux = dx / length, uy = dy / length;
  const projection = Math.max(0, Math.min(length, (point[0] - a[0]) * ux + (point[1] - a[1]) * uy));
  return Math.hypot(point[0] - a[0] - projection * ux, point[1] - a[1] - projection * uy);
}

function split(controls: readonly Control[]): [Control[], Control[]] {
  let row = Array.from(controls);
  const left = [row[0]!], right = [row.at(-1)!];
  while (row.length > 1) {
    row = row.slice(0, -1).map((a, index) => {
      const b = row[index + 1]!, sum = a.weight + b.weight;
      const alpha = b.weight / sum;
      return {weight: sum * 0.5, point: [
        a.point[0] * (1 - alpha) + b.point[0] * alpha,
        a.point[1] * (1 - alpha) + b.point[1] * alpha,
      ] as Point};
    });
    left.push(row[0]!);
    right.push(row.at(-1)!);
  }
  return [left, right.reverse()];
}

/** Rendering uses positive-weight rational Bezier control hulls. Every knot
 * span remains a separate subpath, including a source discontinuity. The
 * polyline is only a display approximation; geometry and quantities retain
 * the original degree, knots and controls. */
export function cadDrawingSplineDisplayPaths(
  geometry: CadDrawingSplineGeometry,
  options: {tolerance: number; maxSegments?: number},
): CadDrawingSplineDisplay {
  const {tolerance, maxSegments = 8192} = options;
  const result: CadDrawingSplineDisplay = {paths: [], complete: false};
  if (!Number.isFinite(tolerance) || tolerance <= 0 || !Number.isSafeInteger(maxSegments) || maxSegments < 1) {
    return {...result, reason: 'invalid_budget'};
  }
  let segments = 0;
  try {
    for (const span of cadDrawingSplineSpans(geometry)) {
      const controls = cadDrawingSplineSpanBezier(geometry, span.index);
      const points: Point[] = [[...controls[0]!.point]];
      const pending = [{controls, depth: 0}];
      while (pending.length) {
        const part = pending.pop()!, a = part.controls[0]!.point, b = part.controls.at(-1)!.point;
        let deviation = 0, magnitude = 0;
        for (const control of part.controls) {
          deviation = Math.max(deviation, distance(control.point, a, b));
          magnitude = Math.max(magnitude, Math.abs(control.point[0]), Math.abs(control.point[1]));
        }
        const rounding = Number.EPSILON * magnitude * (geometry.degree + 1) * (part.depth + 2) * 8;
        if (!Number.isFinite(deviation) || !Number.isFinite(rounding)) return {...result, reason: 'numeric_range'};
        if (deviation + rounding <= tolerance) {
          if (segments >= maxSegments) return {...result, reason: 'display_budget'};
          points.push([...b]);
          segments++;
        } else {
          if (part.depth >= 48 || rounding >= tolerance) return {...result, reason: 'numeric_range'};
          if (segments + pending.length + 2 > maxSegments) return {...result, reason: 'display_budget'};
          const [left, right] = split(part.controls);
          pending.push({controls: right, depth: part.depth + 1}, {controls: left, depth: part.depth + 1});
        }
      }
      result.paths.push({spanIndex: span.index, points});
    }
    result.complete = true;
    return result;
  } catch (error) {
    if (!(error instanceof CadRegionCurveError)) throw error;
    return {...result, reason: error.reason};
  }
}
