import {cadDrawingSplineSpans,cadDrawingSplineSpanPoint,cadDrawingSplineSpanDerivative} from './cadDrawingSpline';
import {cadDrawingSplineWorldLength} from './cadDrawingSplineLength';
import {cadDrawingEllipsePoint, cadDrawingEllipseWorldLength} from './cadDrawingEllipse';
import {cadDrawingArcDimensionRange} from './cadDrawingArcDimensionRange';
import {cadDrawingArcDimensionSource} from './cadDrawingArcDimensionSource';
import {cadDrawingArcPoint} from './cadDrawingArc';
import type {CadDrawingDimension,CadDrawingEntity,CadDrawingPoint} from './cadDrawingDocument';
export type CadDrawingArcLengthDimensionGeometry={anchor:CadDrawingPoint;labelPoint:CadDrawingPoint;value:number;offset:number};
/** A linked local-metre arc-length annotation, not a chord or supporting-circle
 * measurement. Its leader follows the signed traversal midpoint of the ARC. */
export function cadDrawingArcLengthDimensionGeometry(entity:CadDrawingEntity,dimension:CadDrawingDimension):CadDrawingArcLengthDimensionGeometry{
 if(dimension.kind!=='arc-length'||dimension.entityId!==entity.id||dimension.vertexIndex!==undefined||dimension.reflex!==undefined||dimension.axis!==undefined)throw Error('Invalid linked arc length annotation fields');
 if(entity.kind==='spline'){
  if(dimension.edgeIndex!==undefined||dimension.edgeCount!==undefined)throw Error('A standalone spline has no path-edge interval');
  if(!Number.isFinite(dimension.offset)||dimension.offset===0||Math.abs(dimension.offset)>100000)throw Error('Invalid spline length annotation offset');
  const measurement=cadDrawingSplineWorldLength(entity);
  if(measurement.value===null||measurement.value<=0)throw Error('Spline length is unavailable: '+(measurement.reason??measurement.method));
  const middle=entity.knots[entity.degree]!/2+entity.knots[entity.controlPoints.length]!/2,span=cadDrawingSplineSpans(entity).find(span=>middle>=span.start&&middle<=span.end);
  if(!span)throw Error('Spline annotation parameter is unavailable');
  const ratio=(middle-span.start)/(span.end-span.start),anchor=cadDrawingSplineSpanPoint(entity,span.index,ratio),tangent=cadDrawingSplineSpanDerivative(entity,span.index,ratio),norm=Math.hypot(...tangent);
  if(!Number.isFinite(norm)||norm===0)throw Error('Spline annotation normal is unavailable at its parameter midpoint');
  const labelPoint:CadDrawingPoint=[anchor[0]+dimension.offset*tangent[1]/norm,anchor[1]-dimension.offset*tangent[0]/norm];
  if(!labelPoint.every(Number.isFinite))throw Error('Spline annotation placement exceeds numeric range');
  return {anchor,labelPoint,value:measurement.value,offset:dimension.offset};
 }
 if (entity.kind === 'ellipse') {
  if (dimension.edgeIndex !== undefined || dimension.edgeCount !== undefined) throw Error('A standalone ellipse has no path-edge interval');
  if (!Number.isFinite(dimension.offset) || dimension.offset === 0 || Math.abs(dimension.offset) > 100000) throw Error('Invalid elliptic arc length annotation offset');
  const measurement = cadDrawingEllipseWorldLength(entity);
  if (measurement.value === null) throw Error('Elliptic arc length is unavailable: ' + (measurement.reason ?? measurement.method));
  const anchor = cadDrawingEllipsePoint(entity, .5);
  const half = entity.sweepAngle / 2;
  const cosine = Math.cos(entity.startAngle) * Math.cos(half) - Math.sin(entity.startAngle) * Math.sin(half);
  const sine = Math.sin(entity.startAngle) * Math.cos(half) + Math.cos(entity.startAngle) * Math.sin(half);
  const scale = Math.max(...entity.frame.xAxis.map(Math.abs), ...entity.frame.yAxis.map(Math.abs));
  const x = entity.frame.xAxis.map(value => value / scale), y = entity.frame.yAxis.map(value => value / scale);
  const orientation = Math.sign(x[0]! * y[1]! - x[1]! * y[0]!);
  const tangentX = -x[0]! * sine + y[0]! * cosine;
  const tangentY = -x[1]! * sine + y[1]! * cosine;
  const norm = Math.hypot(tangentX, tangentY);
  if (!Number.isFinite(norm) || norm === 0 || orientation === 0) throw Error('Elliptic annotation normal cannot be represented');
  const labelPoint: CadDrawingPoint = [anchor[0] + dimension.offset * orientation * tangentY / norm,
   anchor[1] - dimension.offset * orientation * tangentX / norm];
  if (![...anchor, ...labelPoint, measurement.value].every(Number.isFinite) || measurement.value <= 0) throw Error('Elliptic arc length annotation geometry must be finite and positive');
  return {anchor, labelPoint, value: measurement.value, offset: dimension.offset};
 }
 if(dimension.edgeCount!==undefined&&entity.kind!=='path')throw Error('Arc edge intervals require a path');
 if(dimension.edgeCount!==undefined&&dimension.edgeCount!==1){
  const range=cadDrawingArcDimensionRange(entity,dimension.edgeIndex,dimension.edgeCount);
  if(!Number.isFinite(dimension.offset)||dimension.offset===0||Math.abs(dimension.offset)>100000)throw Error('Invalid arc length annotation offset');
  const anchor=range.anchor,labelPoint:CadDrawingPoint=[anchor[0]+dimension.offset*range.radialDirection[0],anchor[1]+dimension.offset*range.radialDirection[1]],value=range.length;
  if(![...anchor,...labelPoint,value].every(Number.isFinite)||value<=0)throw Error('Arc length annotation geometry must be finite and positive');
  return{anchor,labelPoint,value,offset:dimension.offset};
 }
 const arc=cadDrawingArcDimensionSource(entity,dimension.edgeIndex);
 if(!Number.isFinite(dimension.offset)||dimension.offset===0||Math.abs(dimension.offset)>100000)throw Error('Invalid arc length annotation offset');
 const anchor=cadDrawingArcPoint(arc,.5),angle=arc.startAngle+arc.sweepAngle/2,labelPoint:CadDrawingPoint=[anchor[0]+dimension.offset*Math.cos(angle),anchor[1]+dimension.offset*Math.sin(angle)],value=arc.radius*Math.abs(arc.sweepAngle);
 if(![...anchor,...labelPoint,value].every(Number.isFinite)||value<=0)throw Error('Arc length annotation geometry must be finite and positive');
 return{anchor,labelPoint,value,offset:dimension.offset};
}
