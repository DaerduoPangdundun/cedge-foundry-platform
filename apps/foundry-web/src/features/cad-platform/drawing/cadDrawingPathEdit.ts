import {cadDrawingRemapArcDimensionRange} from './cadDrawingDimensionRangeRemap';
import {cadValidateDrawingDocument,cadValidateDrawingEntity,cadDrawingLimits,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingDimension} from './cadDrawingDocument';
import {cadDrawingEditableSelection} from './cadDrawingSelection';
import {cadDrawingArcPoint} from './cadDrawingArc';
import {cadDrawingCurvePathCandidate,cadDrawingReverseArcCandidate,cadDrawingCertifyReversedPathEdge} from './cadDrawingPathEditPrecision';
import {cadDrawingAngularGeometryFromEntity} from './cadDrawingAngularDimension';
import {cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
export type CadDrawingPathEditOperation='convert'|'reverse';
export type CadDrawingPathEditResult={document:CadDrawingDocument;selectedIds:string[];changedEntityCount:number;remappedDimensionCount:number;vertexMappings:Record<string,number[]>};
export type CadDrawingPathEditRuntime={signal?:AbortSignal;yieldControl?:()=>Promise<void>};
function fail(message:string):never{throw Error(`Cannot ${message}. No selected entities were changed.`);}
const identity=(e:CadDrawingEntity)=>({id:e.id,layerId:e.layerId,...(e.name!==undefined?{name:e.name}:{}),...(e.sourceRef?{sourceRef:e.sourceRef}:{}),...(e.sourceRefs?{sourceRefs:e.sourceRefs}:{})});
const sameDimension=(a:CadDrawingDimension,b:CadDrawingDimension)=>{const keys=Object.keys(a) as (keyof CadDrawingDimension)[];return keys.length===Object.keys(b).length&&keys.every(k=>a[k]===b[k]);};
function* pathEditTask(document:CadDrawingDocument,ids:readonly string[],operation:CadDrawingPathEditOperation):Generator<void,CadDrawingPathEditResult,unknown>{
 const selected=cadDrawingEditableSelection(document,ids);if(!selected.length)fail('edit an empty selection');
 let vertices=document.entities.reduce((n,e)=>n+(e.kind==='spline'?e.controlPoints.length:e.kind==='line'?2:e.kind==='polyline'||e.kind==='path'?e.points.length:1),0);
 for(const e of selected){if(operation==='convert'){if(e.kind==='line'||e.kind==='polyline')continue;if(e.kind!=='circle'&&e.kind!=='arc')fail('convert unsupported entity types to paths');let count=2;if(e.kind==='arc'){const a=cadDrawingArcPoint(e,0),b=cadDrawingArcPoint(e,1);if(Math.hypot(b[0]-a[0],b[1]-a[1])<=1e-9)count=4;}vertices+=count-1;}else if(e.kind==='circle')fail('reverse a circle without a stored direction');}
 if(vertices>cadDrawingLimits.vertices)fail('exceed the drawing vertex budget');yield;
 const replacements=new Map<string,CadDrawingEntity>(),verticesById=new Map<string,number[]>(),edgesById=new Map<string,number[]>(),radialEdges=new Map<string,number>(),directions=new Map<string,number>();
 let work=0,last=performance.now();const checkpoint=()=>++work%256===0||performance.now()-last>=8;
 for(const e of selected){
  if(operation==='convert'){
   if(e.kind==='line'||e.kind==='polyline'){
    const sourcePoints=e.kind==='line'?[e.start,e.end]:e.points;
    const closed=e.kind==='polyline'&&e.closed;
    const points:[number,number][]=[],vertexMap:number[]=[];
    for(let index=0;index<sourcePoints.length;index++){
     points.push([...sourcePoints[index]!]);
     vertexMap.push(index);
     if(checkpoint()){last=performance.now();yield;}
    }
    replacements.set(e.id,cadValidateDrawingEntity({
     ...identity(e),kind:'path',points,closed,
     bulges:Array(points.length-(closed?0:1)).fill(0),
    }));
    verticesById.set(e.id,vertexMap);
   }else{
    if(e.kind!=='circle'&&e.kind!=='arc')fail('convert unsupported geometry');const candidate=cadDrawingCurvePathCandidate(e);replacements.set(e.id,cadValidateDrawingEntity({...identity(e),...candidate.shape}));radialEdges.set(e.id,candidate.radialEdgeIndex);
   }
  }else if(e.kind==='arc')replacements.set(e.id,cadValidateDrawingEntity(cadDrawingReverseArcCandidate(e)));
  else if(e.kind==='line'){replacements.set(e.id,{...e,start:[...e.end],end:[...e.start]});verticesById.set(e.id,[1,0]);edgesById.set(e.id,[0]);}
  else if(e.kind==='polyline'||e.kind==='path'){
   const n=e.points.length,vertexMap:number[]=[],edgeMap:number[]=[],points=Array.from({length:n},()=>[0,0] as [number,number]);
   for(let i=0;i<n;i++){const mapped=e.closed?(n-i)%n:n-1-i;vertexMap[i]=mapped;points[mapped]=[...e.points[i]!];if(checkpoint()){last=performance.now();yield;}}
   const edgeCount=n-(e.closed?0:1),bulges:number[]=[];for(let i=0;i<edgeCount;i++){const mapped=edgeCount-1-i;edgeMap[i]=mapped;if(e.kind==='path')bulges[mapped]=e.bulges[i]===0?0:-e.bulges[i]!;if(checkpoint()){last=performance.now();yield;}}
   const next=e.kind==='path'?{...e,points,bulges}:{...e,points};let maxDirection=0;
   if(e.kind==='path'&&next.kind==='path')for(let i=0;i<edgeCount;i++){if(e.bulges[i]!==0)maxDirection=Math.max(maxDirection,cadDrawingCertifyReversedPathEdge(e,next,i,edgeMap[i]!));if(checkpoint()){last=performance.now();yield;}}
   replacements.set(e.id,next);verticesById.set(e.id,vertexMap);edgesById.set(e.id,edgeMap);directions.set(e.id,maxDirection);
  }else fail('reverse unsupported geometry');
  if(checkpoint()){last=performance.now();yield;}
 }
 const originalById=new Map(selected.map(e=>[e.id,e])),dimensions:CadDrawingDimension[]=[];let remappedDimensionCount=0;
 for(const d of document.dimensions){let next=d;const target=replacements.get(d.entityId);
  if(target){if(operation==='convert'){
    const original=originalById.get(d.entityId)!;
    if(original.kind==='line'||original.kind==='polyline'){next=d;}
    else if(d.kind==='arc-length'||d.kind==='arc-sweep'){
     const original=originalById.get(d.entityId)!;if(original.kind!=='arc'||target.kind!=='path')fail('preserve the original arc annotation');
     const mapped=cadDrawingRemapArcDimensionRange(d,original,target,()=>Array.from({length:target.bulges.length},(_,i)=>i));
     if(!mapped)fail('preserve the complete arc annotation');next=mapped;
    }else next={...d,edgeIndex:radialEdges.get(d.entityId)!};
   }
   else if(d.kind==='angle'){
    const original=originalById.get(d.entityId)!,mapped=verticesById.get(d.entityId)![d.vertexIndex!]!,before=cadDrawingAngularGeometryFromEntity(original,d);
    next={...d,vertexIndex:mapped,...(before.valueRad===Math.PI?{reflex:!d.reflex}:{})};const after=cadDrawingAngularGeometryFromEntity(target,next);
    const directionError=directions.get(d.entityId)??0,unitReadError=8*Math.max(cadDrawingCoordinateUlp(before.center[0]),cadDrawingCoordinateUlp(before.center[1]),cadDrawingCoordinateUlp(1)),allowance=2*directionError+unitReadError;
    if(Math.cos(before.textAngle-after.textAngle)<=0||Math.abs(before.valueRad-after.valueRad)>allowance)fail('preserve the linked angular sector at this precision');
   }else if(edgesById.has(d.entityId)&&(d.kind==='arc-length'||d.kind==='arc-sweep')){
    const original=originalById.get(d.entityId)!;if(original.kind!=='path'||target.kind!=='path')fail('preserve the original arc annotation');
    const mapped=cadDrawingRemapArcDimensionRange(d,original,target,index=>{const edge=edgesById.get(d.entityId)![index];return edge===undefined?undefined:[edge];},{reversed:true});
    if(!mapped)fail('preserve the complete reversed arc annotation');next=mapped;
   }else if(edgesById.has(d.entityId)){
    const edge=edgesById.get(d.entityId)![d.edgeIndex??0]!;next={...d,...(d.edgeIndex!==undefined||edge!==0?{edgeIndex:edge}:{}),...(d.kind==='aligned'&&d.axis===undefined?{offset:-d.offset}:{})};
   }
  }
  if(!sameDimension(d,next))remappedDimensionCount++;dimensions.push(next);if(checkpoint()){last=performance.now();yield;}
 }
 const result=cadValidateDrawingDocument({...document,entities:document.entities.map(e=>replacements.get(e.id)??e),dimensions});
 return{document:result,selectedIds:[...ids],changedEntityCount:selected.length,remappedDimensionCount,vertexMappings:Object.fromEntries(verticesById)};
}
/** One complete editable selection and one atomic document. Numeric receipts
 * are transient producer proofs, never persisted source-history assertions. */
export async function cadDrawingPathEditAsync(input:CadDrawingDocument,ids:readonly string[],operation:CadDrawingPathEditOperation,runtime:CadDrawingPathEditRuntime={}):Promise<CadDrawingPathEditResult>{
 const signal=runtime.signal,yieldControl=runtime.yieldControl??(()=>new Promise<void>(resolve=>setTimeout(resolve,0))),check=()=>{if(signal?.aborted)throw new DOMException('Path edit cancelled','AbortError');};check();if(operation!=='convert'&&operation!=='reverse')fail('run an unsupported path edit');if(!Array.isArray(ids))fail('edit an invalid selection');
 const document=cadValidateDrawingDocument(input),selected=[...ids],task=pathEditTask(document,selected,operation);check();let step=task.next();while(!step.done){await yieldControl();check();step=task.next();}check();return step.value;
}
