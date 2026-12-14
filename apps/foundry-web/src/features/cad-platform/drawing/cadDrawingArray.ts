import {cadCopyBlocks} from './cadDrawingBlocks';
import {cadDrawingSplineTransformFrame} from './cadDrawingSplineControls';
import {cadDrawingEllipseTransformFrame, cadDrawingEllipseWorldTransformFrame} from './cadDrawingEllipseTransform';
import {cadDrawingLimits,cadValidateDrawingDocument,cadValidateDrawingEntity,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint,type CadDrawingDimension} from './cadDrawingDocument';
import {cadDrawingEditableSelection} from './cadDrawingSelection';
import {cadDrawingTransformEntity,cadDrawingValidateAuxiliaryPoint} from './cadDrawingGeometry';

export type CadDrawingArrayOptions={count:number;step:CadDrawingPoint;allocateId:(kind:'entity'|'dimension',sourceId:string,instanceIndex:number)=>string};
export type CadDrawingArrayResult={document:CadDrawingDocument;selectedIds:string[]};
export type CadDrawingArrayAsyncOptions={signal?:AbortSignal;yieldTask?:()=>Promise<void>};
const vertexCount=(entity:CadDrawingEntity)=>entity.kind==='spline'?entity.controlPoints.length:entity.kind==='region'?entity.loops.reduce((sum,loop)=>sum+loop.points.length,0):(entity.kind==='polyline'||entity.kind==='path')?entity.points.length:entity.kind==='line'?2:1;
const referenceCount=(entity:CadDrawingEntity)=>(entity.sourceRef?1:0)+(entity.sourceRefs?.length??0);
function translated(entity:CadDrawingEntity,delta:CadDrawingPoint):CadDrawingEntity{
 // The shared gesture transform bounds its translate delta, but a valid array
 // can span from -100000 to +100000. Keep the API's finite-step contract while
 // still validating the actual resulting geometry against workspace bounds.
 if(delta.every(value=>Math.abs(value)<=cadDrawingLimits.coordinate))return cadDrawingTransformEntity(entity,{mode:'translate',delta});
 const point=(p:CadDrawingPoint):CadDrawingPoint=>[p[0]+delta[0],p[1]+delta[1]];
 if(entity.kind==='spline')return cadValidateDrawingEntity({...entity,frame:cadDrawingSplineTransformFrame(entity,cadDrawingEllipseWorldTransformFrame(point,axis=>[...axis]),point)});
 if (entity.kind === 'ellipse') {
  const ordinary = {...entity.frame, anchor: point([...entity.frame.anchor])};
  const world = cadDrawingEllipseWorldTransformFrame(point, value => [...value]);
  return cadValidateDrawingEntity({...entity, frame: cadDrawingEllipseTransformFrame(entity, world, ordinary)});
 }
 if(entity.kind==='region')return cadValidateDrawingEntity({...entity,frame:{...entity.frame,anchor:point([...entity.frame.anchor])}});
 if(entity.kind==='point')return cadValidateDrawingEntity({...entity,position:point(entity.position)});
 if(entity.kind==='text')return cadValidateDrawingEntity({...entity,anchor:point(entity.anchor)});
 return cadValidateDrawingEntity(entity.kind==='line'?{...entity,start:point(entity.start),end:point(entity.end)}:entity.kind==='polyline'||entity.kind==='path'?{...entity,points:entity.points.map(point)}:{...entity,center:point(entity.center)});
}
function sameGeometry(a:CadDrawingEntity,b:CadDrawingEntity):boolean{
 if((a.kind==='spline'&&b.kind==='spline')||(a.kind==='region'&&b.kind==='region')||(a.kind==='ellipse'&&b.kind==='ellipse'))return a.frame.anchor.every((value,axis)=>value===b.frame.anchor[axis]);
 if(a.kind==='point'&&b.kind==='point')return a.position.every((value,axis)=>value===b.position[axis]);
 if(a.kind==='text'&&b.kind==='text')return a.anchor.every((value,axis)=>value===b.anchor[axis]);
 if(a.kind==='line'&&b.kind==='line')return a.start.every((value,axis)=>value===b.start[axis])&&a.end.every((value,axis)=>value===b.end[axis]);
 if((a.kind==='polyline'&&b.kind==='polyline')||(a.kind==='path'&&b.kind==='path'))return a.points.every((point,index)=>point.every((value,axis)=>value===b.points[index]![axis]));
 return (a.kind==='circle'||a.kind==='arc')&&(b.kind==='circle'||b.kind==='arc')&&a.center.every((value,axis)=>value===b.center[axis]);
}
function* calculate(input:CadDrawingDocument,entityIds:readonly string[],options:CadDrawingArrayOptions):Generator<void,CadDrawingArrayResult,unknown>{
 if(!options||!Number.isInteger(options.count)||options.count<2||options.count>10000||typeof options.allocateId!=='function')throw Error('Array count must be an integer from 2 to 10000 with an ID allocator');
 const count=options.count,allocateId=options.allocateId,step=cadDrawingValidateAuxiliaryPoint(options.step);
 if(step[0]===0&&step[1]===0)throw Error('Array step must be finite and nonzero');
 if(!Array.isArray(entityIds)||!entityIds.length||Array.from(entityIds).some(id=>typeof id!=='string'))throw Error('Array requires a nonempty complete selection');
 const ids=Array.from(entityIds),document=cadValidateDrawingDocument(input),selected=cadDrawingEditableSelection(document,ids),selectedSet=new Set(ids),dimensions=document.dimensions.filter(dimension=>selectedSet.has(dimension.entityId));
 yield;
 const copies=count-1;
 const vertices=document.entities.reduce((sum,entity)=>sum+vertexCount(entity),0),newVertices=selected.reduce((sum,entity)=>sum+vertexCount(entity),0)*copies;
 const references=document.entities.reduce((sum,entity)=>sum+referenceCount(entity),0),newReferences=selected.reduce((sum,entity)=>sum+referenceCount(entity),0)*copies;
 if(document.entities.length+selected.length*copies>cadDrawingLimits.entities||vertices+newVertices>cadDrawingLimits.vertices||document.dimensions.length+dimensions.length*copies>cadDrawingLimits.dimensions||references+newReferences>cadDrawingLimits.sourceRefs)throw Error('Array exceeds the drawing entity, vertex, dimension or source reference budget');
 if(!step.every(value=>Number.isFinite(value*copies)))throw Error('Array displacement overflows');
 // Complete geometry preflight for every instance before the first allocator
 // invocation. Every displacement comes from the source, never a previous copy.
 const staged:CadDrawingEntity[][]=[];
 for(let instance=1;instance<count;instance++){
  const delta:CadDrawingPoint=[step[0]*instance,step[1]*instance];if(!delta.every(Number.isFinite))throw Error('Array displacement overflows');
  const group:CadDrawingEntity[]=[];
  for(const entity of selected){
   const candidate=translated(entity,delta),previous=instance>1?staged[instance-2]![group.length]!:entity;
   // Translation is monotone in each coordinate, so any indistinguishable
   // later instances necessarily include an indistinguishable adjacent pair.
   // Comparing only with the original misses rounding across a binade boundary.
   if(sameGeometry(entity,candidate)||sameGeometry(previous,candidate))throw Error('Array displacement cannot be represented between consecutive instances');
   group.push(candidate);yield;
  }
  staged.push(group);
 }
 const blocks=document.blocks?.slice();
 const occupied=new Set([...document.entities.map(entity=>entity.id),...document.dimensions.map(dimension=>dimension.id)]),entities:CadDrawingEntity[]=[],newDimensions:CadDrawingDimension[]=[],selectedIds:string[]=[];
 function allocate(kind:'entity'|'dimension',sourceId:string,instanceIndex:number){const id=allocateId(kind,sourceId,instanceIndex);if(typeof id!=='string'||!id.trim()||id.length>128||/[\u0000-\u001f\u007f]/u.test(id)||occupied.has(id))throw Error('Array ID allocation is invalid or collides with another identity');occupied.add(id);return id;}
 for(let instance=1;instance<count;instance++){
  const replacements=new Map<string,string>();
  for(const entity of staged[instance-1]!){const id=allocate('entity',entity.id,instance);replacements.set(entity.id,id);entities.push({...entity,id});selectedIds.push(id);yield;}
  if(blocks)blocks.push(...cadCopyBlocks(document.blocks,replacements));
  for(const dimension of dimensions){newDimensions.push({...dimension,id:allocate('dimension',dimension.id,instance),entityId:replacements.get(dimension.entityId)!});yield;}
 }
 return{document:cadValidateDrawingDocument({...document,...(blocks?{blocks}:{}),entities:[...document.entities,...entities],dimensions:[...document.dimensions,...newDimensions]}),selectedIds};
}
export function cadDrawingArray(input:CadDrawingDocument,ids:readonly string[],options:CadDrawingArrayOptions):CadDrawingArrayResult{const task=calculate(input,ids,options);for(;;){const next=task.next();if(next.done)return next.value;}}
/** Same atomic operation with bounded cooperative geometry/copy slices. The
 * validated input and option values are captured before the first scheduler yield.
 */
export async function cadDrawingArrayAsync(input:CadDrawingDocument,ids:readonly string[],options:CadDrawingArrayOptions,asyncOptions:CadDrawingArrayAsyncOptions={}):Promise<CadDrawingArrayResult>{
 const check=()=>{if(asyncOptions.signal?.aborted){const error=new Error('Drawing array was aborted');error.name='AbortError';throw error;}},schedule=asyncOptions.yieldTask??(()=>new Promise<void>(resolve=>setTimeout(resolve,0))),task=calculate(input,ids,options);let first=true,start=performance.now();
 try{for(;;){check();const next=task.next();if(next.done){check();return next.value;}if(first||performance.now()-start>=8){first=false;await schedule();check();start=performance.now();}}}finally{task.return(undefined as never);}
}
