import type {CadViewportModel,CadViewportLineSegments,CadViewportPointSet} from '../viewport/cadViewportDisplayModel';
import type {CadDrawingDocument,CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingBounds,cadDrawingEntityPath,cadDrawingDimensionGeometry} from './cadDrawingGeometry';
import {cadDrawingAngularDimensionGeometry} from './cadDrawingAngularDimension';
import {cadDrawingArcLengthDimensionGeometry} from './cadDrawingArcLengthDimension';
import {cadDrawingArcSweepDimensionGeometry} from './cadDrawingArcSweepDimension';
import {cadDrawingProjectedDimensionLayout} from './cadDrawingProjectedDimension';
import {cadDrawingRadialDimensionLayout} from './cadDrawingRadialDimensionLayout';
import {cadDrawingArcPoint} from './cadDrawingArc';
import {cadDrawingEllipsePoint} from './cadDrawingEllipse';
import {cadDrawingSplineDisplayPaths} from './cadDrawingSplineDisplay';
import {cadRegionLoopEdges,cadRegionWorldPointAtEdge} from './cadDrawingRegion';
import {cadDrawingTextQuad} from './cadDrawingText';
import type {CadDraftSnapPath} from '../drafting/cadDraftSnapTargets';

/** Local drawing metres are displayed on XY. These samples never enter authoring or quantities. */
export function cadDrawingSpatialDisplay(document:CadDrawingDocument,hiddenIds:readonly string[]=[],referencePaths:readonly CadDraftSnapPath[]=[]){
 const visibleLayers=new Set(document.layers.filter(layer=>layer.visible).map(layer=>layer.id));
 const hidden=new Set(hiddenIds),entities=document.entities.filter(entity=>visibleLayers.has(entity.layerId)&&!hidden.has(entity.id));
 const bounds=cadDrawingBounds(entities),span=bounds?Math.max(bounds.max[0]-bounds.min[0],bounds.max[1]-bounds.min[1]):1;
 const tolerance=Math.max(span/4000,1e-9),lineSegments:CadViewportLineSegments[]=[],pointSets:CadViewportPointSet[]=[];
 let segmentCount=0,textCount=0,partialCurves=0;
 const curve=(at:(ratio:number)=>CadDrawingPoint,sweep:number)=>{
  const count=Math.max(2,Math.ceil(Math.abs(sweep)/(Math.PI/96)));
  return Array.from({length:count+1},(_,index)=>at(index/count));
 };
 for(const entity of entities){
  const vertices:[number,number,number][]=[];
  const append=(points:readonly CadDrawingPoint[],closed=false)=>{
   const count=points.length-(closed?0:1);
   for(let index=0;index<count;index++){
    if(++segmentCount>500000)throw Error('Drawing exceeds the spatial display segment budget');
    const first=points[index]!,second=points[(index+1)%points.length]!;
    vertices.push([first[0],first[1],0],[second[0],second[1],0]);
   }
  };
  if(entity.kind==='point')pointSets.push({id:entity.id,vertices:[[...entity.position,0]],color:0x344251});
  else if(entity.kind==='text'){append(cadDrawingTextQuad(entity),true);textCount++;}
  else if(entity.kind==='ellipse')append(curve(ratio=>cadDrawingEllipsePoint(entity,ratio),entity.sweepAngle));
  else if(entity.kind==='spline'){
   const display=cadDrawingSplineDisplayPaths(entity,{tolerance,maxSegments:8192});
   for(const path of display.paths)append(path.points);
   if(!display.complete)partialCurves++;
  }else if(entity.kind==='region'){
   for(const loop of entity.loops)for(const edge of cadRegionLoopEdges(loop)){
    const sweep=edge.bulge===0?0:4*Math.atan(edge.bulge);
    append(sweep===0?[0,1].map(ratio=>[...cadRegionWorldPointAtEdge(edge,entity.frame,ratio)] as CadDrawingPoint)
     :curve(ratio=>[...cadRegionWorldPointAtEdge(edge,entity.frame,ratio)],sweep));
   }
  }else{
   const path=cadDrawingEntityPath(entity);
   if(path.segments)for(const edge of path.segments)append(edge.arc?curve(ratio=>cadDrawingArcPoint(edge.arc!,ratio),edge.arc.sweepAngle):[edge.start,edge.end]);
   else append(path.outline,path.closed);
  }
  if(vertices.length)lineSegments.push({id:entity.id,vertices,color:entity.kind==='region'?0x287b88:0x344251});
 }
 let displayBounds=bounds?{min:[...bounds.min],max:[...bounds.max]}:null;
 const include=(point:readonly number[])=>{
  if(!point.every(Number.isFinite))return;
  if(!displayBounds)displayBounds={min:[...point],max:[...point]};
  else for(let axis=0;axis<2;axis++){displayBounds.min[axis]=Math.min(displayBounds.min[axis]!,point[axis]!);displayBounds.max[axis]=Math.max(displayBounds.max[axis]!,point[axis]!);}
 };
 const entityIndex=new Map(entities.map(entity=>[entity.id,entity]));
 for(const dimension of document.dimensions){
  const entity=entityIndex.get(dimension.entityId);if(!entity)continue;
  try{
   if(dimension.kind==='arc-length'||dimension.kind==='arc-sweep'){
    const layout=dimension.kind==='arc-length'?cadDrawingArcLengthDimensionGeometry(entity,dimension):cadDrawingArcSweepDimensionGeometry(entity,dimension);
    include(layout.anchor);include(layout.labelPoint);continue;
   }
   if(dimension.kind==='angle'){
    const layout=cadDrawingAngularDimensionGeometry({...document,entities:[entity]},dimension);include(layout.bounds.min);include(layout.bounds.max);continue;
   }
   const {start,end,offset}=cadDrawingDimensionGeometry({...document,entities:[entity]},dimension);
   if(dimension.kind==='radius'||dimension.kind==='diameter'){
    const layout=cadDrawingRadialDimensionLayout(start,end,offset,dimension.textOffset);for(const point of [layout.start,layout.end,layout.textPoint])include(point);
   }else if(dimension.axis){
    const layout=cadDrawingProjectedDimensionLayout(start,end,offset,dimension.axis);for(const point of [layout.a,layout.b,layout.textPoint])include(point);
   }else{
    const length=Math.hypot(end[0]-start[0],end[1]-start[1]),normal=length?[-(end[1]-start[1])/length,(end[0]-start[0])/length]:[0,1];
    for(const point of [start,end])include([point[0]+normal[0]!*offset,point[1]+normal[1]!*offset]);
   }
  }catch{/* Invalid linked dimensions do not prevent inspecting the drawing. */}
 }
 const ids=new Set(entities.map(entity=>entity.id));
 for(const [index,path] of referencePaths.entries()){
  const vertices:[number,number,number][]=[];
  for(const loop of [{outline:path.outline,closed:path.closed},...(path.openings??[]).map(opening=>({...opening,closed:true}))]){
   for(let i=0;i<loop.outline.length-(loop.closed?0:1);i++){
    const a=loop.outline[i]!,b=loop.outline[(i+1)%loop.outline.length]!;
    if(![...a,...b].every(Number.isFinite))throw Error('Reference drawing contains non-finite coordinates');
    if(++segmentCount>500000)throw Error('Drawing exceeds the spatial display segment budget');
    vertices.push([a[0],a[1],0],[b[0],b[1],0]);
    for(const point of [a,b])include(point);
   }
  }
  let id=`__drawing-reference-${index}`;while(ids.has(id))id+='-';ids.add(id);
  if(vertices.length)lineSegments.push({id,vertices,color:0xa2aab3});
 }
 const model:CadViewportModel={parts:[],componentMeshes:[],lineSegments,pointSets,
  geometry:{boundsMetres:displayBounds?[...displayBounds.min,0,...displayBounds.max,0] as [number,number,number,number,number,number]:[-1,-1,0,1,1,0]}};
 return {model,textCount,dimensionCount:document.dimensions.filter(dimension=>entities.some(entity=>entity.id===dimension.entityId)).length,partialCurves};
}
