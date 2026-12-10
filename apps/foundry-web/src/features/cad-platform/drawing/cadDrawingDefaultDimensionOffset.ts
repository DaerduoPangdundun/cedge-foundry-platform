import {cadDrawingSplineBounds} from './cadDrawingSpline';
import {cadDrawingSplineWorldLength} from './cadDrawingSplineLength';
import {cadDrawingEllipseBounds, cadDrawingEllipseWorldLength} from './cadDrawingEllipse';
import {cadDrawingArcDimensionRange} from './cadDrawingArcDimensionRange';
import {cadDrawingArcDimensionSource} from './cadDrawingArcDimensionSource';
import {cadDrawingDefaultCircularDimensionOffset} from './cadDrawingDefaultCircularDimensionOffset';
import {cadDrawingPathEdge} from './cadDrawingPath';
import {cadDrawingLimits,type CadDrawingDimension,type CadDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';
export type CadDrawingDefaultDimensionKind=Extract<CadDrawingDimension['kind'],'aligned'|'radius'|'diameter'|'arc-length'|'arc-sweep'>;
/** New-annotation spacing from the actual selected feature, in metres. This is
 * a dimensionless UI similarity policy, not a drafting/engineering standard.
 * Saved offsets and corner annotation radii are not routed through this helper. */
export function cadDrawingDefaultDimensionOffset(entity:CadDrawingEntity,kind:CadDrawingDefaultDimensionKind,edgeIndex?:number,edgeCount?:number):number{
 if(edgeCount!==undefined&&(entity.kind!=='path'||kind!=='arc-length'&&kind!=='arc-sweep'))throw Error('Arc edge intervals require a path arc annotation');
 if(edgeCount!==undefined&&edgeIndex===undefined)throw Error('Arc edge intervals require an explicit starting edge');
 if(entity.kind==='spline'){
  if(kind!=='arc-length'||edgeIndex!==undefined||edgeCount!==undefined)throw Error('Splines support standalone curve length annotations');
  const bounds=cadDrawingSplineBounds(entity),length=cadDrawingSplineWorldLength(entity);
  if(length.value===null)throw Error('Spline length is unavailable: '+(length.reason??length.method));
  const span=Math.max(bounds.max[0]-bounds.min[0],bounds.max[1]-bounds.min[1]),offset=.15*Math.min(span/2,length.value);
  if(!Number.isFinite(offset)||offset<=0||offset>cadDrawingLimits.coordinate)throw Error('Spline annotation spacing cannot be represented');
  return offset;
 }
 if (entity.kind === 'ellipse') {
  if (kind !== 'arc-length' || edgeIndex !== undefined || edgeCount !== undefined) throw Error('Ellipses support standalone arc length annotations');
  const bounds = cadDrawingEllipseBounds(entity), length = cadDrawingEllipseWorldLength(entity);
  if (length.value === null) throw Error('Elliptic arc length is unavailable: ' + (length.reason ?? length.method));
  const span = Math.max(bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1]);
  const offset = .15 * Math.min(span / 2, length.value);
  if (!Number.isFinite(offset) || offset <= 0 || offset > cadDrawingLimits.coordinate) throw Error('Elliptic annotation spacing cannot be represented');
  return offset;
 }
 edgeIndex??=0;
 if(kind==='aligned'){
  let start:CadDrawingPoint,end:CadDrawingPoint;
  if(entity.kind==='line'){if(edgeIndex!==0)throw Error('Aligned dimension edge is unavailable');start=entity.start;end=entity.end;}
  else if(entity.kind==='polyline'||entity.kind==='path'){
   const count=entity.points.length-(entity.closed?0:1);if(!Number.isInteger(edgeIndex)||edgeIndex<0||edgeIndex>=count)throw Error('Aligned dimension edge is unavailable');
   if(entity.kind==='path'){const edge=cadDrawingPathEdge(entity,edgeIndex);if(edge.arc)throw Error('Aligned dimensions require a straight path edge');start=edge.start;end=edge.end;}
   else{start=entity.points[edgeIndex]!;end=entity.points[(edgeIndex+1)%entity.points.length]!;}
  }else throw Error('Aligned dimensions require a selected straight edge');
  const length=Math.hypot(end[0]-start[0],end[1]-start[1]),offset=.15*length;
  if(!Number.isFinite(length)||length<=1e-9||!Number.isFinite(offset)||offset<=0||offset>cadDrawingLimits.coordinate)throw Error('Cannot represent a valid straight-edge annotation offset');
  return offset;
 }
 if(kind==='arc-length'||kind==='arc-sweep'){
  if(edgeCount!==undefined&&edgeCount!==1){
   const range=cadDrawingArcDimensionRange(entity,edgeIndex,edgeCount);
   if(kind==='arc-sweep'&&!range.uniformDirection)throw Error('Arc sweep intervals require a consistent traversal direction');
   const offset=.15*Math.min(range.minimumRadius,range.span);
   if(!Number.isFinite(offset)||offset<=0||offset>cadDrawingLimits.coordinate)throw Error('Cannot represent a valid scale-relative arc interval annotation offset');
   return offset;
  }
  const arc=cadDrawingArcDimensionSource(entity,entity.kind==='arc'?undefined:edgeIndex);
  return cadDrawingDefaultCircularDimensionOffset({kind:'arc',...arc});
 }
 if(kind==='radius'||kind==='diameter'){
  if(entity.kind==='circle'||entity.kind==='arc')return cadDrawingDefaultCircularDimensionOffset(entity);
  if(entity.kind==='path'){const edge=cadDrawingPathEdge(entity,edgeIndex);if(!edge.arc)throw Error('Circular path annotations require a selected curved edge');return cadDrawingDefaultCircularDimensionOffset({kind:'arc',radius:edge.arc.radius,startAngle:edge.arc.startAngle,sweepAngle:edge.arc.sweepAngle});}
  throw Error('Circular dimensions require a compatible circle or curved edge');
 }
 throw Error('Unsupported new dimension spacing kind');
}
