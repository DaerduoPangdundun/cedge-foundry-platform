import { CAD_OBJECT_PICK_RADIUS } from '../../../shared/cad-preview/cadObjectPick';
import { cadDrawingArcDistance } from './cadDrawingArcSnap';
import { cadDrawingBoxIntersects } from './cadDrawingBoxSelection';
import type { CadDrawingEntity, CadDrawingPoint as Point } from './cadDrawingDocument';
import { cadDrawingEllipseBounds } from './cadDrawingEllipse';
import { cadDrawingEllipseWireDistance } from './cadDrawingEllipseSelection';
import type { CadDrawingAnalyticEdge } from './cadDrawingPath';
import { cadDrawingPathStrokeDistance, type CadDrawingPathStroke } from './cadDrawingPathStroke';
import { cadDrawingRegionPointState, cadRegionIntersectsBox } from './cadDrawingRegion';
import { cadDrawingSplineWireDistance } from './cadDrawingSplineSelection';
import { cadDrawingTextQuadDistance } from './cadDrawingTextSelection';

type TrimEntity = Extract<CadDrawingEntity, { kind: 'line' | 'arc' | 'circle' | 'path' }>;
type Ellipse = Extract<CadDrawingEntity, { kind: 'ellipse' }>;

interface WireGeometry {
  mixedEdges: ReadonlyMap<string, readonly CadDrawingAnalyticEdge[]>;
  wideStrokes: ReadonlyMap<string, CadDrawingPathStroke>;
}

interface HitGeometry extends WireGeometry {
  textQuads: ReadonlyMap<string, [Point, Point, Point, Point]>;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function segmentDistance(point: Point, start: Point, end: Point): number {
  const dx = end[0] - start[0], dy = end[1] - start[1];
  const squaredLength = dx * dx + dy * dy;
  const ratio = squaredLength
    ? Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / squaredLength))
    : 0;
  return distance(point, [start[0] + dx * ratio, start[1] + dy * ratio]);
}

function wireDistance(entity: TrimEntity, point: Point, geometry: WireGeometry): number {
  const stroke = geometry.wideStrokes.get(entity.id);
  if (stroke) return cadDrawingPathStrokeDistance(stroke, point);
  switch (entity.kind) {
    case 'line': return segmentDistance(point, entity.start, entity.end);
    case 'arc': return cadDrawingArcDistance(entity, point);
    case 'circle': return Math.abs(distance(point, entity.center) - entity.radius);
    case 'path': {
      let nearest = Infinity;
      for (const edge of geometry.mixedEdges.get(entity.id) ?? []) {
        const candidate = edge.arc
          ? cadDrawingArcDistance({ kind: 'arc', id: entity.id, layerId: entity.layerId, ...edge.arc }, point)
          : segmentDistance(point, edge.start, edge.end);
        nearest = Math.min(nearest, candidate);
      }
      return nearest;
    }
  }
}

function ellipseDistance(entity: Ellipse, point: Point, tolerance: number, approximationError: number): number {
  const { min, max } = cadDrawingEllipseBounds(entity);
  if (point[0] < min[0] - tolerance || point[0] > max[0] + tolerance
    || point[1] < min[1] - tolerance || point[1] > max[1] + tolerance) return Infinity;
  return cadDrawingEllipseWireDistance(entity, point, approximationError).distance;
}

export function cadDrawingObjectPickCandidates(
  point: Point,
  zoom: number,
  editableInBox: (min: Point, max: Point) => readonly CadDrawingEntity[],
  geometry: HitGeometry,
  reportError?: (message: string) => void
) {
  const half = CAD_OBJECT_PICK_RADIUS / zoom;
  const cornerDistance = half * Math.SQRT2;
  const approximationError = .1 / zoom;
  const min: Point = [point[0] - half, point[1] - half];
  const max: Point = [point[0] + half, point[1] + half];
  const hits: { id: string; distance: number; order: number }[] = [];

  editableInBox(min, max).forEach((entity, order) => {
    try {
      if (entity.kind === 'region') {
        if (cadDrawingRegionPointState(entity, point) !== 'outside' || cadRegionIntersectsBox(entity, min, max)) {
          hits.push({ id: entity.id, distance: Infinity, order });
        }
        return;
      }
      let nearest: number;
      switch (entity.kind) {
        case 'spline': nearest = cadDrawingSplineWireDistance(entity, point, approximationError); break;
        case 'ellipse': nearest = ellipseDistance(entity, point, cornerDistance, approximationError); break;
        case 'point': nearest = distance(entity.position, point); break;
        case 'text': nearest = cadDrawingTextQuadDistance(geometry.textQuads.get(entity.id)!, point); break;
        case 'polyline': {
          nearest = Infinity;
          const points = entity.points;
          for (let i = 0; i < points.length - (entity.closed ? 0 : 1); i++) {
            nearest = Math.min(nearest, segmentDistance(point, points[i]!, points[(i + 1) % points.length]!));
          }
          break;
        }
        default: nearest = wireDistance(entity, point, geometry);
      }
      if (nearest <= half || nearest <= cornerDistance && cadDrawingBoxIntersects(entity, min, max)) {
        hits.push({ id: entity.id, distance: nearest, order });
      }
    } catch (error) {
      reportError?.(error instanceof Error ? error.message : String(error));
    }
  });
  return hits.sort((a, b) => a.distance - b.distance || b.order - a.order);
}

type TrimHit = { kind: 'target'; entity: TrimEntity } | { kind: 'spline' | 'ellipse' | 'none' };

export function cadDrawingTrimHit(
  point: Point,
  zoom: number,
  editable: readonly CadDrawingEntity[],
  ellipses: readonly Ellipse[],
  geometry: WireGeometry,
  reportError: (message: string) => void
): TrimHit {
  let tolerance = 8 / zoom;
  let target: TrimEntity | undefined;
  for (const entity of editable) {
    if (entity.kind !== 'line' && entity.kind !== 'arc' && entity.kind !== 'circle' && entity.kind !== 'path') continue;
    const nearest = wireDistance(entity, point, geometry);
    if (nearest <= tolerance) {
      target = entity;
      tolerance = nearest;
    }
  }
  if (target) return { kind: 'target', entity: target };

  const approximationError = .1 / zoom;
  for (const entity of editable) {
    if (entity.kind !== 'spline') continue;
    try {
      if (cadDrawingSplineWireDistance(entity, point, approximationError) <= tolerance) return { kind: 'spline' };
    } catch { /* Invalid spline geometry is ignored for trim hit testing. */ }
  }
  for (const entity of ellipses) {
    try {
      if (ellipseDistance(entity, point, tolerance, approximationError) <= tolerance) return { kind: 'ellipse' };
    } catch (error) {
      reportError(error instanceof Error ? error.message : String(error));
    }
  }
  return { kind: 'none' };
}
