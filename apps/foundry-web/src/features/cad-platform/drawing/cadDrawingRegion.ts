import {
  cadValidateRegionGeometry,cadRegionAnalyze,cadRegionPointState,cadRegionWorldBounds,
  cadRegionWorldPoint,cadRegionLocalPoint,cadRegionExactScalarMath,
  type CadRegionAnalysis,type CadRegionBounds,type CadRegionFrame,type CadRegionGeometry,type CadRegionLoop,type CadRegionPoint
} from '#shared/cad-region';
import {
  cadValidateDrawingDocument,cadValidateDrawingEntity,
  type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint,type CadDrawingSourceRef
} from './cadDrawingDocument';
import {cadDrawingEllipseClosed} from './cadDrawingEllipse';

export type {CadRegionAnalysis,CadRegionBounds,CadRegionFrame,CadRegionGeometry,CadRegionLoop,CadRegionPoint};
export {cadRegionIntersectsBox,cadRegionLoopEdges,cadRegionWorldPointAtEdge,cadRegionWorldPoint,cadRegionLocalPoint} from '#shared/cad-region';
export type CadDrawingRegionEntity=Extract<CadDrawingEntity,{kind:'region'}>;
type AnalysisEntry={frame:CadRegionFrame;loops:readonly CadRegionLoop[];hatchStyle:0|1|2;value:CadRegionAnalysis};
const analyses=new WeakMap<CadDrawingRegionEntity,AnalysisEntry>();

function geometry(entity:CadDrawingRegionEntity):CadRegionGeometry {
  return {frame:entity.frame,loops:entity.loops,hatchStyle:entity.hatchStyle};
}
function cached(entity:CadDrawingRegionEntity):CadRegionAnalysis|undefined {
  const entry=analyses.get(entity);
  if(entry&&entry.frame===entity.frame&&entry.loops===entity.loops&&entry.hatchStyle===entity.hatchStyle)return entry.value;
}

/** Admitted region frames and local loops are immutable. Metadata edits retain
 * the local topology cache; a new frame gets its own physical measurements. */
export function cadDrawingRegionAnalyze(entity:CadDrawingRegionEntity):CadRegionAnalysis {
  const existing=cached(entity);
  if(existing)return existing;
  const canonical=cadValidateRegionGeometry(geometry(entity));
  const result=cadRegionAnalyze(canonical);
  if(Object.isFrozen(entity.frame)&&Object.isFrozen(entity.loops)){
    analyses.set(entity,{frame:entity.frame,loops:entity.loops,hatchStyle:entity.hatchStyle,value:result});
  }
  return result;
}
export function cadDrawingRegionPointState(entity:CadDrawingRegionEntity,worldPoint:CadRegionPoint){
  return cadRegionPointState(geometry(entity),worldPoint);
}
export function cadDrawingRegionWorldBounds(entity:CadDrawingRegionEntity):CadRegionBounds {
  return cached(entity)?.bounds??cadRegionWorldBounds(geometry(entity));
}
export function cadDrawingRegionWorldVertices(entity:CadDrawingRegionEntity):CadDrawingPoint[] {
  return entity.loops.flatMap(loop=>loop.points.map(point=>[...cadRegionWorldPoint(entity.frame,point)] as CadDrawingPoint));
}
type ControlRange={loopId:string;start:number;end:number};
const controlRanges=new WeakMap<readonly CadRegionLoop[],readonly ControlRange[]>();
function regionControlRanges(entity:CadDrawingRegionEntity):readonly ControlRange[] {
  const existing=controlRanges.get(entity.loops);
  if(existing)return existing;
  let offset=0;
  const ranges=entity.loops.map(loop=>{
    const start=offset;
    offset+=loop.points.length;
    return Object.freeze({loopId:loop.id,start,end:offset});
  });
  if(Object.isFrozen(entity.loops)&&entity.loops.every(loop=>Object.isFrozen(loop)&&Object.isFrozen(loop.points))){
    controlRanges.set(entity.loops,Object.freeze(ranges));
  }
  return ranges;
}
export function cadDrawingRegionControlRanges(entity:CadDrawingRegionEntity):ControlRange[] {
  return regionControlRanges(entity).map(range=>({...range}));
}
/** The flattened compatibility index is confined to one entity. Stable loop
 * IDs are retained when converting controls back to their owned local loops. */
export function cadDrawingRegionVertexReference(entity:CadDrawingRegionEntity,index:number):{loopId:string;vertexIndex:number} {
  if(!Number.isSafeInteger(index)||index<0)throw Error('Invalid region vertex index');
  const ranges=regionControlRanges(entity);
  let lower=0,upper=ranges.length;
  while(lower<upper){
    const middle=lower+Math.floor((upper-lower)/2);
    const range=ranges[middle]!;
    if(index<range.start)upper=middle;
    else if(index>=range.end)lower=middle+1;
    else return {loopId:range.loopId,vertexIndex:index-range.start};
  }
  throw Error('Region vertex index is outside its local loops');
}
export function cadDrawingRegionFlatVertexIndex(entity:CadDrawingRegionEntity,reference:{loopId:string;vertexIndex:number}):number {
  let offset=0;
  for(const loop of entity.loops){
    if(loop.id===reference.loopId){
      if(!Number.isSafeInteger(reference.vertexIndex)||reference.vertexIndex<0||reference.vertexIndex>=loop.points.length)throw Error('Invalid region loop vertex');
      return offset+reference.vertexIndex;
    }
    offset+=loop.points.length;
  }
  throw Error('Region loop identity is absent');
}
export function cadDrawingRegionWithWorldVertices(entity:CadDrawingRegionEntity,points:readonly CadDrawingPoint[]):CadDrawingRegionEntity {
  const count=entity.loops.reduce((sum,loop)=>sum+loop.points.length,0);
  if(points.length!==count)throw Error('Region edits require every existing local vertex');
  let offset=0;
  const loops=entity.loops.map(loop=>({
    ...loop,points:loop.points.map(original=>{
      const requested=points[offset++]!;
      const previous=cadRegionWorldPoint(entity.frame,original);
      return requested[0]===previous[0]&&requested[1]===previous[1]
        ?original:cadRegionLocalPoint(entity.frame,requested);
    })
  }));
  return cadValidateDrawingEntity({...entity,loops}) as CadDrawingRegionEntity;
}

export type CadDrawingCreateRegionOptions={id:string;layerId:string;hatchStyle?:0|1|2};
/** Certify that a circular source remains circular in the fill's local frame. */
function regionCircleAxes(source:CadRegionFrame,target:CadRegionFrame){
 const {source:exact,add,subtract,multiply,divide,number,sign}=cadRegionExactScalarMath;
 const [a,b]=target.xAxis.map(exact),[c,d]=target.yAxis.map(exact);
 const determinant=subtract(multiply(a!,d!),multiply(b!,c!));
 const local=(axis:CadRegionPoint)=>{
  const [x,y]=axis.map(exact);
  return [divide(subtract(multiply(d!,x!),multiply(c!,y!)),determinant),divide(subtract(multiply(a!,y!),multiply(b!,x!)),determinant)] as const;
 };
 const u=local(source.xAxis),v=local(source.yAxis);
 const dot=add(multiply(u[0],v[0]),multiply(u[1],v[1]));
 const norm=(axis:typeof u)=>add(multiply(axis[0],axis[0]),multiply(axis[1],axis[1]));
 if(sign(dot)!==0||sign(subtract(norm(u),norm(v)))!==0)throw Error('These curved contours require different affine supports. Create their fills separately.');
 return {axis:[number(u[0]),number(u[1])] as CadDrawingPoint,orientation:sign(subtract(multiply(u[0],v[1]),multiply(u[1],v[0])))};
}
/** Create an independent fill from the selected closed centerline contours.
 * Source entities, their dimensions and their layer state retain their values. */
export function cadDrawingCreateRegion(document:CadDrawingDocument,selectedIds:readonly string[],options:CadDrawingCreateRegionOptions):CadDrawingRegionEntity {
  const admitted=cadValidateDrawingDocument(document);
  if(!selectedIds.length||new Set(selectedIds).size!==selectedIds.length)throw Error('Choose distinct closed contours for the filled region');
  if(admitted.entities.some(entity=>entity.id===options.id))throw Error('The new filled region identity already exists');
  const target=admitted.layers.find(layer=>layer.id===options.layerId);
  if(!target||target.locked||!target.visible)throw Error('The destination layer must be visible and writable');
  const entities=new Map(admitted.entities.map(entity=>[entity.id,entity]));
  const sources=selectedIds.map(id=>{
    const entity=entities.get(id);
    if(!entity||!(entity.kind==='circle'||entity.kind==='ellipse'&&cadDrawingEllipseClosed(entity)||(entity.kind==='path'||entity.kind==='polyline')&&entity.closed))throw Error('Filled regions require selected closed curves');
    return entity;
  });
  const first=sources[0]!;
  const ellipse=sources.find(entity=>entity.kind==='ellipse');
  const anchor:CadDrawingPoint=first.kind==='circle'?[...first.center]:first.kind==='ellipse'?[...cadRegionWorldPoint(first.frame,first.center)]:[...first.points[0]!];
  const worldFrame:CadRegionFrame={origin:[0,0],anchor:[0,0],xAxis:[1,0],yAxis:[0,1]};
  const frame:CadRegionFrame=ellipse?.frame??{...worldFrame,anchor};
  const relative=(point:CadRegionPoint):CadDrawingPoint=>[...cadRegionLocalPoint(frame,point)];
  const loops:CadRegionLoop[]=sources.map((entity,index)=>{
    if(entity.kind==='circle'||entity.kind==='ellipse'){
      const center=relative(entity.kind==='circle'?entity.center:cadRegionWorldPoint(entity.frame,entity.center));
      const axes=regionCircleAxes(entity.kind==='circle'?worldFrame:entity.frame,frame);
      const dx=axes.axis[0]*entity.radius,dy=axes.axis[1]*entity.radius;
      return {id:'loop-'+(index+1),points:[[center[0]+dx,center[1]+dy],[center[0]-dx,center[1]-dy]],bulges:[1,1]};
    }
    const orientation=entity.kind==='path'&&entity.bulges.some(value=>value!==0)?regionCircleAxes(worldFrame,frame).orientation:1;
    return {id:'loop-'+(index+1),points:entity.points.map(relative),bulges:entity.kind==='path'?entity.bulges.map(value=>value*orientation):entity.points.map(()=>0)};
  });
  const references=new Map<string,CadDrawingSourceRef>();
  for(const entity of sources)for(const reference of [...(entity.sourceRef?[entity.sourceRef]:[]),...(entity.sourceRefs??[])]){
    const key=JSON.stringify([reference.handle,reference.entityType,reference.sourceInstanceKey,reference.primitivePath]);
    references.set(key,reference);
  }
  const sourceRefs=[...references.values()];
  const region=cadValidateDrawingEntity({
    id:options.id,kind:'region',layerId:options.layerId,
    frame,loops,hatchStyle:options.hatchStyle??0,
    ...(sourceRefs.length===1?{sourceRef:sourceRefs[0]}:sourceRefs.length?{sourceRefs}:{})
  }) as CadDrawingRegionEntity;
  const next=cadValidateDrawingDocument({...admitted,entities:[...admitted.entities,region]});
  return next.entities[next.entities.length-1] as CadDrawingRegionEntity;
}
