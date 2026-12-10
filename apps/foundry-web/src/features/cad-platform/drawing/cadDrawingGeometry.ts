import {cadDrawingSplineWorldArea} from './cadDrawingSplineArea';
import {cadDrawingSplineBounds,type CadDrawingSplineGeometry} from './cadDrawingSpline';
import {cadDrawingSplineWorldLength} from './cadDrawingSplineLength';
import {cadDrawingSplineTransformFrame} from './cadDrawingSplineControls';
import {cadDrawingEllipseTransformFrame, cadDrawingEllipseWorldTransformFrame} from './cadDrawingEllipseTransform';
import {cadDrawingEllipseBounds, cadDrawingEllipseClosed, cadDrawingEllipseWorldLength, cadDrawingEllipseWorldArea, type CadDrawingEllipseGeometry} from './cadDrawingEllipse';
import {cadDrawingRegionWorldBounds} from './cadDrawingRegion';
import {cadDrawingTextQuad} from './cadDrawingText';
import {cadDrawingRadialDimensionLayout} from './cadDrawingRadialDimensionLayout';
import {cadDrawingValidateDimensionTolerance} from './cadDrawingDimensionTolerance';
import {cadDrawingArcLengthDimensionGeometry} from './cadDrawingArcLengthDimension';
import {cadDrawingProjectedDimensionLayout} from './cadDrawingProjectedDimension';
import { cadDrawingPathEdge, cadDrawingPathEdges, cadDrawingPathMetrics, cadDrawingPathStrokeBounds, type CadDrawingAnalyticEdge } from './cadDrawingPath';
import { cadDrawingLimits, cadValidateDrawingEntity, cadDrawingValidatePoint, type CadDrawingDocument, type CadDrawingEntity, type CadDrawingPoint, type CadDrawingDimension } from './cadDrawingDocument';
import { cadAlignedDimensionGeometry } from '../drafting/cadDraftDxfDimensions';
import { cadDrawingArcBounds, cadDrawingArcFromThreePoints, cadDrawingArcPoint, cadDrawingNormalizeAngle, type CadDrawingArcGeometry } from './cadDrawingArc';

export type CadDrawingPathShape = { kind: 'path'; points: readonly CadDrawingPoint[]; bulges: readonly number[]; closed: boolean; constantWidth?: number };
export type CadDrawingTextShape = Omit<Extract<CadDrawingEntity,{kind:'text'}>, 'id'|'layerId'|'name'|'sourceRef'|'sourceRefs'|'xAxis'|'yAxis'> & {xAxis?: CadDrawingPoint; yAxis?: CadDrawingPoint};
export type CadDrawingRegionShape = Omit<Extract<CadDrawingEntity,{kind:'region'}>,'id'|'layerId'|'name'|'sourceRef'|'sourceRefs'>;
export type CadDrawingPointShape = {kind:'point';position:CadDrawingPoint};
export type CadDrawingEllipseShape = {kind:'ellipse'} & CadDrawingEllipseGeometry;
export type CadDrawingSplineShape = {kind:'spline';closed:boolean;periodic:boolean;bezierHandles?:import('./cadDrawingBezierHandles').CadDrawingBezierHandleTypes[]}&CadDrawingSplineGeometry;
export type CadDrawingShape = CadDrawingSplineShape | CadDrawingEllipseShape | CadDrawingPointShape | CadDrawingRegionShape | CadDrawingPathShape | CadDrawingTextShape | { kind: 'line' | 'polyline' | 'rectangle' | 'circle' | 'arc'; points: readonly CadDrawingPoint[]; closed?: boolean };
export type CadDrawingTransform = { mode: 'translate'; delta: CadDrawingPoint } | { mode: 'rotate'; angle: number; pivot: CadDrawingPoint } | { mode: 'scale'; factor: number; pivot: CadDrawingPoint };
export type CadDrawingPath = { entityId: string; layerId: string; outline: CadDrawingPoint[]; closed: boolean; circle?: { center: CadDrawingPoint; radius: number }; arc?: CadDrawingArcGeometry; segments?: CadDrawingAnalyticEdge[]; constantWidth?: number; spline?: CadDrawingSplineGeometry; ellipse?: CadDrawingEllipseGeometry };
const copy = (p: CadDrawingPoint): CadDrawingPoint => [p[0], p[1]];
const distance = (a: CadDrawingPoint, b: CadDrawingPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Construction references are finite auxiliary points, not drawn geometry.
 * Valid arc centres and transform pivots can lie outside workspace bounds.
 */
export function cadDrawingValidateAuxiliaryPoint(value: unknown): CadDrawingPoint {
  if (!Array.isArray(value) || value.length !== 2 || !Object.hasOwn(value, 0) || !Object.hasOwn(value, 1)
    || !value.every(item => typeof item === 'number' && Number.isFinite(item))) throw Error('Invalid finite auxiliary pivot');
  return [value[0] as number, value[1] as number];
}
export function cadDrawingCreateEntity(shape: CadDrawingShape, identity: Pick<CadDrawingEntity, 'id' | 'layerId' | 'name' | 'sourceRef' | 'sourceRefs'>): CadDrawingEntity {
  if (shape.kind === 'spline'||shape.kind === 'ellipse'||shape.kind === 'point'||shape.kind === 'text'||shape.kind === 'region') return cadValidateDrawingEntity({...shape,...identity});
  const points = Array.from(shape.points, cadDrawingValidatePoint);
  if (shape.kind === 'path') return cadValidateDrawingEntity({ ...identity, kind: 'path', points, bulges: Array.from(shape.bulges), closed: shape.closed, ...(shape.constantWidth !== undefined ? { constantWidth: shape.constantWidth } : {}) });
  if (shape.kind === 'line' && points.length === 2) return cadValidateDrawingEntity({ ...identity, kind: 'line', start: points[0], end: points[1] });
  if (shape.kind === 'circle' && points.length === 2) return cadValidateDrawingEntity({ ...identity, kind: 'circle', center: points[0], radius: distance(points[0]!, points[1]!) });
  if (shape.kind === 'arc' && points.length === 3) return cadValidateDrawingEntity({ ...identity, kind: 'arc', ...cadDrawingArcFromThreePoints(points[0]!, points[1]!, points[2]!) });
  if (shape.kind === 'rectangle' && points.length === 2) {
    const [a, b] = points as [CadDrawingPoint, CadDrawingPoint];
    return cadValidateDrawingEntity({ ...identity, kind: 'polyline', closed: true, points: [a, [b[0], a[1]], b, [a[0], b[1]]] });
  }
  if (shape.kind === 'polyline') return cadValidateDrawingEntity({ ...identity, kind: 'polyline', closed: shape.closed ?? false, points });
  throw Error('Invalid drawing shape');
}
export function cadDrawingEntityPath(entity: CadDrawingEntity): CadDrawingPath {
  const common = { entityId: entity.id, layerId: entity.layerId };
  if(entity.kind==='spline')return {...common,outline:[],closed:entity.closed,spline:entity};
  if (entity.kind === 'ellipse') return {...common, outline: [], closed: cadDrawingEllipseClosed(entity), ellipse: entity};
  if (entity.kind === 'point') return {...common,outline:[copy(entity.position)],closed:false};
  if (entity.kind === 'text'||entity.kind === 'region') return {...common,outline:[],closed:false};
  if (entity.kind === 'line') return { ...common, outline: [copy(entity.start), copy(entity.end)], closed: false };
  if (entity.kind === 'path') return { ...common, outline: entity.points.map(copy), closed: entity.closed, segments: cadDrawingPathEdges(entity), ...(entity.constantWidth !== undefined ? { constantWidth: entity.constantWidth } : {}) };
  if (entity.kind === 'polyline') return { ...common, outline: entity.points.map(copy), closed: entity.closed };
  if (entity.kind === 'arc') {
    const segments = Math.max(2, Math.ceil(Math.abs(entity.sweepAngle) / (Math.PI / 48)));
    return { ...common, closed: false, outline: Array.from({ length: segments + 1 }, (_, index) => cadDrawingArcPoint(entity, index / segments)), arc: { center: copy(entity.center), radius: entity.radius, startAngle: entity.startAngle, sweepAngle: entity.sweepAngle } };
  }
  return { ...common, outline: Array.from({ length: 96 }, (_, i): CadDrawingPoint => [entity.center[0] + Math.cos(i * Math.PI / 48) * entity.radius, entity.center[1] + Math.sin(i * Math.PI / 48) * entity.radius]), closed: true, circle: { center: copy(entity.center), radius: entity.radius } };
}
/** Returns visible paths; locked paths remain visible and available for reference snapping. */
export function cadDrawingPaths(document: CadDrawingDocument): CadDrawingPath[] {
  const visible = new Set(document.layers.filter(layer => layer.visible).map(layer => layer.id));
  return document.entities.filter(entity => visible.has(entity.layerId)).map(cadDrawingEntityPath);
}
export function cadDrawingBounds(entities: readonly CadDrawingEntity[]): { min: CadDrawingPoint; max: CadDrawingPoint } | null {
  if (!entities.length) return null;
  const min: CadDrawingPoint = [Infinity, Infinity], max: CadDrawingPoint = [-Infinity, -Infinity];
  const include = (point: CadDrawingPoint) => { for (const axis of [0, 1] as const) { min[axis] = Math.min(min[axis], point[axis]); max[axis] = Math.max(max[axis], point[axis]); } };
  for (const entity of entities) {
    if(entity.kind==='spline'){const bounds=cadDrawingSplineBounds(entity);include(bounds.min);include(bounds.max);}
    else if (entity.kind === 'ellipse') {const bounds = cadDrawingEllipseBounds(entity); include(bounds.min); include(bounds.max);}
    else if(entity.kind==='region'){const bounds=cadDrawingRegionWorldBounds(entity);include([...bounds.min]);include([...bounds.max]);}
    else if (entity.kind === 'point') include(entity.position);
    else if (entity.kind === 'text') cadDrawingTextQuad(entity).forEach(include);
    else if (entity.kind === 'circle') { include([entity.center[0] - entity.radius, entity.center[1] - entity.radius]); include([entity.center[0] + entity.radius, entity.center[1] + entity.radius]); }
    else if (entity.kind === 'path') { const bounds = cadDrawingPathStrokeBounds(entity); include(bounds.min); include(bounds.max); }
    else if (entity.kind === 'arc') { const bounds = cadDrawingArcBounds(entity); include(bounds.min); include(bounds.max); }
    else if (entity.kind === 'line') { include(entity.start); include(entity.end); }
    else entity.points.forEach(include);
  }
  return { min, max };
}
export function cadDrawingTransformEntity(entity: CadDrawingEntity, transform: CadDrawingTransform): CadDrawingEntity {
  if (transform.mode !== 'translate') {
    cadDrawingValidateAuxiliaryPoint(transform.pivot);
    if (transform.mode === 'rotate' ? !Number.isFinite(transform.angle) : !Number.isFinite(transform.factor) || Math.abs(transform.factor) < 1e-9) throw Error('Invalid drawing transform');
  } else cadDrawingValidatePoint(transform.delta);
  let pathWidth = entity.kind === 'path' ? entity.constantWidth : undefined;
  if (pathWidth !== undefined && transform.mode === 'scale') {
    const scaledWidth = pathWidth * Math.abs(transform.factor);
    if (pathWidth > 0 && scaledWidth === 0) throw Error('Scaled path width loses floating-point precision');
    pathWidth = scaledWidth;
  }
  const point = (p: CadDrawingPoint): CadDrawingPoint => {
    if (transform.mode === 'translate') return [p[0] + transform.delta[0], p[1] + transform.delta[1]];
    const [px, py] = transform.pivot, x = p[0] - px, y = p[1] - py;
    if (transform.mode === 'scale') return [p[0] + (transform.factor - 1) * x, p[1] + (transform.factor - 1) * y];
    const cMinusOne = -2 * Math.sin(transform.angle / 2) ** 2, s = Math.sin(transform.angle);
    return [p[0] + cMinusOne * x - s * y, p[1] + s * x + cMinusOne * y];
  };
  const vector=(axis:readonly [number,number]):CadDrawingPoint=>{
    if(transform.mode==='translate')return [...axis];
    if(transform.mode==='scale')return [axis[0]*transform.factor,axis[1]*transform.factor];
    const cosine=Math.cos(transform.angle),sine=Math.sin(transform.angle);
    return [cosine*axis[0]-sine*axis[1],sine*axis[0]+cosine*axis[1]];
  };
  if(entity.kind==='spline'){const world=cadDrawingEllipseWorldTransformFrame(point,vector,transform.mode==='translate'?[0,0]:transform.pivot);return cadValidateDrawingEntity({...entity,frame:cadDrawingSplineTransformFrame(entity,world,point)});}
  if (entity.kind === 'ellipse') {
    const ordinary = {...entity.frame, anchor: point([...entity.frame.anchor]), xAxis: vector(entity.frame.xAxis), yAxis: vector(entity.frame.yAxis)};
    const world = cadDrawingEllipseWorldTransformFrame(point, vector, transform.mode === 'translate' ? [0, 0] : transform.pivot);
    return cadValidateDrawingEntity({...entity, frame: cadDrawingEllipseTransformFrame(entity, world, ordinary)});
  }
  if(entity.kind==='region')return cadValidateDrawingEntity({...entity,frame:{...entity.frame,anchor:point([...entity.frame.anchor]),xAxis:vector(entity.frame.xAxis),yAxis:vector(entity.frame.yAxis)}});
  if(entity.kind==='point')return cadValidateDrawingEntity({...entity,position:point(entity.position)});
  if(entity.kind==='text')return cadValidateDrawingEntity({...entity,anchor:point(entity.anchor),xAxis:vector(entity.xAxis),yAxis:vector(entity.yAxis)});
  return cadValidateDrawingEntity(entity.kind === 'line' ? { ...entity, start: point(entity.start), end: point(entity.end) }
    : entity.kind === 'polyline' || entity.kind === 'path' ? { ...entity, points: entity.points.map(point), ...(pathWidth !== undefined ? { constantWidth: pathWidth } : {}) }
      : { ...entity, center: point(entity.center), radius: entity.radius * (transform.mode === 'scale' ? Math.abs(transform.factor) : 1),
        ...(entity.kind === 'arc' ? { startAngle: cadDrawingNormalizeAngle(entity.startAngle + (transform.mode === 'rotate' ? transform.angle : transform.mode === 'scale' && transform.factor < 0 ? Math.PI : 0)) } : {}) });
}
/** Closed self-intersecting paths use algebraic (winding) area; this is not professional BoQ. */
export function cadDrawingQuantity(entity: CadDrawingEntity): { length: number; perimeter: number; area: number | null } {
  if(entity.kind==='spline'){const length=cadDrawingSplineWorldLength(entity);if(length.value===null)throw Error('Spline length is unavailable: '+(length.reason??length.method));const area=entity.closed?cadDrawingSplineWorldArea(entity).value:null;return {length:length.value,perimeter:entity.closed?length.value:0,area};}
  if (entity.kind === 'ellipse') {
    const length = cadDrawingEllipseWorldLength(entity);
    if (length.value === null) throw Error('Ellipse length is unavailable: ' + (length.reason ?? length.method));
    const area = cadDrawingEllipseWorldArea(entity);
    return {length: length.value, perimeter: cadDrawingEllipseClosed(entity) ? length.value : 0, area: area.value};
  }
  // Filled-domain measurements are reported separately from raw curve quantities.
  if (entity.kind === 'point'||entity.kind === 'text'||entity.kind === 'region') return {length:0,perimeter:0,area:null};
  if (entity.kind === 'path') return cadDrawingPathMetrics(entity);
  if (entity.kind === 'circle') return { length: 2 * Math.PI * entity.radius, perimeter: 2 * Math.PI * entity.radius, area: Math.PI * entity.radius ** 2 };
  if (entity.kind === 'line') return { length: distance(entity.start, entity.end), perimeter: 0, area: null };
  if (entity.kind === 'arc') return { length: entity.radius * Math.abs(entity.sweepAngle), perimeter: 0, area: null };
  let length = 0, twiceArea = 0;
  const origin = entity.points[0]!;
  for (let i = 0; i < entity.points.length - (entity.closed ? 0 : 1); i++) {
    const a = entity.points[i]!, b = entity.points[(i + 1) % entity.points.length]!;
    length += distance(a, b);
    // Translating the shoelace origin avoids cancellation for millimetre parts
    // drawn far from the world origin.
    twiceArea += (a[0] - origin[0]) * (b[1] - origin[1]) - (b[0] - origin[0]) * (a[1] - origin[1]);
  }
  return { length, perimeter: entity.closed ? length : 0, area: entity.closed ? Math.abs(twiceArea) / 2 : null };
}
/** Local geometry read: validate only the requested dimension and its geometric
 * inputs. Full document/layer/source admission belongs to commit and persistence.
 * Callers rendering many dimensions may pass a pre-indexed single-entity view.
 */
export function cadDrawingDimensionGeometry(document: CadDrawingDocument, dimension: CadDrawingDimension): { start: CadDrawingPoint; end: CadDrawingPoint; offset: number; value: number; kind: CadDrawingDimension['kind']; axis?: 'x' | 'y' } {
  if (!dimension || typeof dimension !== 'object' || Array.isArray(dimension)) throw Error('Invalid linked drawing dimension');
  if (dimension.kind === 'arc-sweep') throw Error('Arc sweep dimensions require cadDrawingArcSweepDimensionGeometry; angular values are not lengths');
  if (dimension.kind === 'angle') throw Error('Angle dimensions require cadDrawingAngularDimensionGeometry; angular values are not lengths');
  const identifier = (value: unknown) => typeof value === 'string' && !!value.trim() && value.length <= 128 && !/[\u0000-\u001f\u007f]/u.test(value);
  if (Object.keys(dimension).some(key => !['id', 'entityId', 'kind', 'edgeIndex', 'edgeCount', 'offset', 'vertexIndex', 'reflex', 'axis', 'textOffset', 'tolerance'].includes(key))
    || dimension.edgeCount!==undefined&&(dimension.kind!=='arc-length'||!Number.isSafeInteger(dimension.edgeCount)||dimension.edgeCount<1)
    || dimension.textOffset!==undefined&&((dimension.kind!=='radius'&&dimension.kind!=='diameter')||typeof dimension.textOffset!=='number'||!Number.isFinite(dimension.textOffset)||Math.abs(dimension.textOffset)>100000)
    || !identifier(dimension.id) || !identifier(dimension.entityId) || !['aligned', 'diameter', 'radius', 'arc-length'].includes(dimension.kind)
    || dimension.axis !== undefined && (dimension.kind !== 'aligned' || dimension.axis !== 'x' && dimension.axis !== 'y')
    || dimension.vertexIndex !== undefined || dimension.reflex !== undefined
    || dimension.edgeIndex !== undefined && (typeof dimension.edgeIndex !== 'number' || !Number.isInteger(dimension.edgeIndex) || dimension.edgeIndex < 0)
    || typeof dimension.offset !== 'number' || !Number.isFinite(dimension.offset) || dimension.offset === 0 || Math.abs(dimension.offset) > 100000) throw Error('Invalid linked drawing dimension');
  cadDrawingValidateDimensionTolerance(dimension.tolerance, dimension.kind, cadDrawingLimits.coordinate);
  const entity = document.entities.find(entity => entity.id === dimension.entityId);
  if (!entity) throw Error('Invalid linked drawing dimension: missing entity');
  if(dimension.kind==='arc-length'){const geometry=cadDrawingArcLengthDimensionGeometry(entity,dimension);return{start:geometry.anchor,end:geometry.labelPoint,value:geometry.value,offset:geometry.offset,kind:dimension.kind};}
  function checkedRadialResult(start: CadDrawingPoint, end: CadDrawingPoint, value: number) {
    // Support diameters do not assert a complete circle or hole. Their opposite
    // construction point can be outside the drawn arc/workspace; only finite
    // auxiliary geometry is required, while the source arc keeps its bounds.
    if (![...start, ...end, value].every(Number.isFinite)) throw Error('Radial dimension geometry must remain finite');
    if(dimension.textOffset!==undefined)cadDrawingRadialDimensionLayout(start,end,dimension.offset,dimension.textOffset);
    return { start, end, offset: dimension.offset, value, kind: dimension.kind };
  }
  function radialArcGeometry(arc: CadDrawingArcGeometry) {
    const end = cadDrawingArcPoint(arc, .5), center = arc.center;
    // Avoid 2*center: large auxiliary circle centres are legal references.
    const start: CadDrawingPoint = dimension.kind === 'diameter' ? [center[0] - (end[0] - center[0]), center[1] - (end[1] - center[1])] : copy(center);
    return checkedRadialResult(start, end, arc.radius * (dimension.kind === 'diameter' ? 2 : 1));
  }
  if (entity.kind === 'path' && (dimension.kind === 'radius' || dimension.kind === 'diameter')) {
    if (typeof dimension.edgeIndex !== 'number') throw Error('Path radial dimension requires an explicit curved edge');
    const edge = cadDrawingPathEdge(entity, dimension.edgeIndex); if (!edge.arc) throw Error('Path radial dimension requires an explicit curved edge');
    return radialArcGeometry(edge.arc);
  }
  if (entity.kind === 'arc' || entity.kind === 'circle') {
    if (dimension.edgeIndex !== undefined || dimension.kind === 'aligned') throw Error('Radial dimension requires a compatible circle or arc');
    // Copy geometry fields explicitly, never spread or clone entity provenance.
    const checked = cadValidateDrawingEntity(entity.kind === 'arc'
      ? { id: entity.id, layerId: '0', kind: 'arc', center: entity.center, radius: entity.radius, startAngle: entity.startAngle, sweepAngle: entity.sweepAngle }
      : { id: entity.id, layerId: '0', kind: 'circle', center: entity.center, radius: entity.radius });
    if (checked.kind === 'arc') return radialArcGeometry(checked);
    const circle = checked as Extract<CadDrawingEntity, { kind: 'circle' }>;
    const start: CadDrawingPoint = dimension.kind === 'diameter' ? [circle.center[0] - circle.radius, circle.center[1]] : copy(circle.center);
    return checkedRadialResult(start, [circle.center[0] + circle.radius, circle.center[1]], circle.radius * (dimension.kind === 'diameter' ? 2 : 1));
  }
  if (dimension.kind !== 'aligned' || entity.kind !== 'line' && entity.kind !== 'polyline' && entity.kind !== 'path') throw Error('Invalid aligned dimension target');
  if (entity.kind === 'polyline' && (typeof entity.closed !== 'boolean' || !Array.isArray(entity.points) || entity.points.length < (entity.closed ? 3 : 2) || entity.points.length > cadDrawingLimits.vertices)) throw Error('Invalid polyline vertices');
  const count = entity.kind === 'line' ? 1 : entity.points.length - (entity.closed ? 0 : 1), index = dimension.edgeIndex ?? 0;
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= count) throw Error('Invalid aligned dimension edge');
  if (entity.kind === 'path' && cadDrawingPathEdge(entity, index).arc) throw Error('Aligned dimensions require a straight path edge');
  const start = cadDrawingValidatePoint(entity.kind === 'line' ? entity.start : entity.points[index]);
  const end = cadDrawingValidatePoint(entity.kind === 'line' ? entity.end : entity.points[(index + 1) % entity.points.length]);
  const value = distance(start, end);
  if (value <= 1e-9) throw Error('Aligned dimension requires distinct endpoints');
  if (dimension.axis) {
    const projected = cadDrawingProjectedDimensionLayout(start, end, dimension.offset, dimension.axis);
    return { start, end, offset: dimension.offset, value: projected.value, kind: dimension.kind, axis: dimension.axis };
  }
  cadAlignedDimensionGeometry({ start, end, offset: dimension.offset });
  return { start, end, offset: dimension.offset, value, kind: dimension.kind };
}
