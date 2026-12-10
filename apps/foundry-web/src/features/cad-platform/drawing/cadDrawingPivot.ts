import {cadDrawingSplineBounds} from './cadDrawingSpline';
import {cadDrawingSplineTransformFrame} from './cadDrawingSplineControls';
import {cadDrawingEllipseTransformFrame, cadDrawingEllipseWorldTransformFrame} from './cadDrawingEllipseTransform';
import {cadDrawingEllipseCenter} from './cadDrawingEllipse';
import {cadDrawingRegionWorldBounds} from './cadDrawingRegion';
import {cadDrawingValidatePoint,cadValidateDrawingEntity,type CadDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingBounds,cadDrawingValidateAuxiliaryPoint} from './cadDrawingGeometry';
import {cadDrawingNormalizeAngle} from './cadDrawingArc';

export type CadDrawingPivotMode='geometry'|'bounds'|'active'|'cursor'|'individual';
export type CadDrawingPivotOptions={mode:CadDrawingPivotMode;cursor?:CadDrawingPoint;activeId?:string;vertexIndices?:readonly number[];activeIndex?:number};
export type CadDrawingAxisScaleOptions={axis:'x'|'y';factor:number;pivot:CadDrawingPoint};
type Point=CadDrawingPoint;
function mean(points:readonly Point[]):Point{
 const sums:Point=[0,0],corrections:Point=[0,0];
 // Scale before summing and compensate cancellation: valid auxiliary arc
 // centres can be much larger than their actual in-bounds curve coordinates.
 for(const point of points)for(const axis of [0,1] as const){const value=point[axis]/points.length,total=sums[axis]+value;corrections[axis]+=Math.abs(sums[axis])>=Math.abs(value)?(sums[axis]-total)+value:(value-total)+sums[axis];sums[axis]=total;}
 const result:Point=[sums[0]+corrections[0],sums[1]+corrections[1]];if(!result.every(Number.isFinite))throw Error('Geometry reference point cannot be represented');return result;
}
function entityCenter(entity:CadDrawingEntity):Point{
 if (entity.kind === 'ellipse') return cadDrawingEllipseCenter(entity);
 if(entity.kind==='region'||entity.kind==='spline'){const bounds=entity.kind==='spline'?cadDrawingSplineBounds(entity):cadDrawingRegionWorldBounds(entity);return [bounds.min[0]/2+bounds.max[0]/2,bounds.min[1]/2+bounds.max[1]/2];}
 if(entity.kind==='point')return [...entity.position];
 if(entity.kind==='text')return [...entity.anchor];
 if(entity.kind==='line')return[entity.start[0]+(entity.end[0]-entity.start[0])/2,entity.start[1]+(entity.end[1]-entity.start[1])/2];
 if(entity.kind==='polyline'||entity.kind==='path')return mean(entity.points);
 return[entity.center[0],entity.center[1]];
}
/** A transient geometry reference, not a persistent CAD object-origin property.
 * Arc construction centres are exact, including valid centres outside the curve's workspace.
 */
export function cadDrawingEntityCenter(input:CadDrawingEntity):Point{return entityCenter(cadValidateDrawingEntity(input));}

/** Resolve one shared gesture reference. In individual mode callers must apply
 * each object's own EntityCenter (or each selected vertex itself) as its actual
 * pivot; this returned median-point reference only drives the common gesture.
 */
export function cadDrawingResolvePivot(input:readonly CadDrawingEntity[],options:CadDrawingPivotOptions):Point{
 if(!Array.isArray(input)||!input.length)throw Error('Pivot resolution requires a nonempty selection');
 if(!options||!['geometry','bounds','active','cursor','individual'].includes(options.mode))throw Error('Invalid drawing pivot mode');
 const entities=Array.from(input,cadValidateDrawingEntity),ids=new Set<string>();
 for(const entity of entities){if(ids.has(entity.id))throw Error('Pivot selection contains duplicate entities');ids.add(entity.id);}
 if(options.activeId!==undefined&&!ids.has(options.activeId))throw Error('Active entity must belong to the pivot selection');
 const cursor=options.cursor!==undefined?cadDrawingValidatePoint(options.cursor):undefined;
 let selectedPoints:Point[]|undefined;
 if(options.vertexIndices!==undefined){
  if(entities.length!==1||entities[0]!.kind!=='point'&&entities[0]!.kind!=='line'&&entities[0]!.kind!=='polyline'&&entities[0]!.kind!=='path')throw Error('Vertex pivots require one line or polyline');
  if(!Array.isArray(options.vertexIndices)||!options.vertexIndices.length)throw Error('Vertex pivot selection must not be empty');
  const entity=entities[0]!,points=entity.kind==='point'?[entity.position]:entity.kind==='line'?[entity.start,entity.end]:entity.kind==='polyline'||entity.kind==='path'?entity.points:[];
  const seen=new Set<number>();selectedPoints=Array.from(options.vertexIndices,index=>{if(!Number.isInteger(index)||index<0||index>=points.length||seen.has(index))throw Error('Invalid or duplicate pivot vertex index');seen.add(index);return points[index]!;});
  if(options.activeIndex!==undefined&&!seen.has(options.activeIndex))throw Error('Active vertex must belong to the pivot selection');
 }else if(options.activeIndex!==undefined)throw Error('Active vertex requires an explicit vertex selection');
 if(options.mode==='cursor'){if(!cursor)throw Error('Cursor pivot requires an explicit point');return cursor;}
 let result:Point;
 if(options.mode==='active'){
  if(selectedPoints){const position=options.activeIndex===undefined?selectedPoints.length-1:options.vertexIndices!.indexOf(options.activeIndex);result=[...selectedPoints[position]!] as Point;}
  else result=entityCenter(entities.find(entity=>entity.id===options.activeId)??entities[entities.length-1]!);
 }else if(options.mode==='bounds'){
  if(selectedPoints){let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;for(const point of selectedPoints){minX=Math.min(minX,point[0]);minY=Math.min(minY,point[1]);maxX=Math.max(maxX,point[0]);maxY=Math.max(maxY,point[1]);}result=[minX+(maxX-minX)/2,minY+(maxY-minY)/2];}
  else{const bounds=cadDrawingBounds(entities)!;result=[bounds.min[0]+(bounds.max[0]-bounds.min[0])/2,bounds.min[1]+(bounds.max[1]-bounds.min[1])/2];}
 }else result=mean(selectedPoints??entities.map(entityCenter));
 return cadDrawingValidateAuxiliaryPoint(result);
}

/** Exact single-axis scaling; a non-unit axis factor would turn a circle/arc
 * into an ellipse, so it is rejected instead of changing its analytic kind.
 */
export function cadDrawingScaleEntityAxis(input:CadDrawingEntity,options:CadDrawingAxisScaleOptions):CadDrawingEntity{
 if(!options||options.axis!=='x'&&options.axis!=='y'||!Number.isFinite(options.factor)||Math.abs(options.factor)<1e-9)throw Error('Invalid drawing axis scale');
 const entity=cadValidateDrawingEntity(input),pivot=cadDrawingValidateAuxiliaryPoint(options.pivot),axis=options.axis==='x'?0:1;
 if(entity.kind==='path'&&(entity.constantWidth??0)>0&&options.factor!==1&&options.factor!==-1)throw Error('Nonuniform scaling cannot preserve a constant-width path');
 const point=(source:Point):Point=>{const result:Point=[source[0],source[1]];result[axis]=source[axis]+(options.factor-1)*(source[axis]-pivot[axis]);return result;};
 if(entity.kind==='region'||entity.kind==='ellipse'||entity.kind==='spline'){
  const vector=(source:readonly[number,number]):Point=>{const result:Point=[...source];result[axis]*=options.factor;return result;};
  const ordinary = {...entity.frame, anchor: point([...entity.frame.anchor]), xAxis: vector(entity.frame.xAxis), yAxis: vector(entity.frame.yAxis)};
  const frame = entity.kind === 'spline' ? cadDrawingSplineTransformFrame(entity,cadDrawingEllipseWorldTransformFrame(point,vector,options.pivot),point) : entity.kind === 'ellipse'
   ? cadDrawingEllipseTransformFrame(entity, cadDrawingEllipseWorldTransformFrame(point, vector, pivot), ordinary)
   : ordinary;
  return cadValidateDrawingEntity({...entity, frame});
 }
 if(entity.kind==='text'){
  const vector=(source:Point):Point=>{const result:Point=[...source];result[axis]*=options.factor;return result;};
  return cadValidateDrawingEntity({...entity,anchor:point(entity.anchor),xAxis:vector(entity.xAxis),yAxis:vector(entity.yAxis)});
 }
 if(entity.kind==='point')return cadValidateDrawingEntity({...entity,position:point(entity.position)});
 if(entity.kind==='line')return cadValidateDrawingEntity({...entity,start:point(entity.start),end:point(entity.end)});
 if(entity.kind==='polyline'||entity.kind==='path'){if(entity.kind==='path'&&entity.bulges.some(b=>b!==0)&&options.factor!==1&&options.factor!==-1)throw Error('Nonuniform curved path scaling requires an ellipse and is not supported');return cadValidateDrawingEntity({...entity,points:entity.points.map(point),...(entity.kind==='path'?{bulges:entity.bulges.map(b=>options.factor<0?-b:b)}:{})});}
 if (options.factor !== 1 && options.factor !== -1) {
  const source = {...entity,
   startAngle: entity.kind === 'arc' ? entity.startAngle : 0,
   sweepAngle: entity.kind === 'arc' ? entity.sweepAngle : Math.PI * 2,
   frame: {origin: [...entity.center] as Point, anchor: [...entity.center] as Point, xAxis: [1, 0] as Point, yAxis: [0, 1] as Point},
  };
  const vector = (value: readonly [number, number]): Point => options.axis === 'x'
   ? [value[0] * options.factor, value[1]] : [value[0], value[1] * options.factor];
  const ordinary = {...source.frame, anchor: point([...entity.center]), xAxis: vector(source.frame.xAxis), yAxis: vector(source.frame.yAxis)};
  const frame = cadDrawingEllipseTransformFrame(source, cadDrawingEllipseWorldTransformFrame(point, vector, pivot), ordinary);
  return cadValidateDrawingEntity({...source, kind: 'ellipse', frame});
 }
 if(options.factor===1)return entity;
 return cadValidateDrawingEntity({...entity,center:point(entity.center),...(entity.kind==='arc'?{startAngle:cadDrawingNormalizeAngle(options.axis==='x'?Math.PI-entity.startAngle:-entity.startAngle),sweepAngle:-entity.sweepAngle}:{})});
}
