import {cadDrawingPathChamferTask} from './cadDrawingPathChamfer';
import {createCadPlanarPredicates} from '../geometry/cadPlanarPredicates';
import {cadDrawingLimits,cadValidateDrawingDocument,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingEditableSelection} from './cadDrawingSelection';
export type CadDrawingChamferOptions={distance:number};
export type CadDrawingChamferResult={document:CadDrawingDocument;retiredDimensionIds:string[];chamferedVertexCount:number;selectedVertexIndices:number[]};
export type CadDrawingChamferAsyncOptions={signal?:AbortSignal;yieldTask?:()=>Promise<void>};
export const CAD_DRAWING_CHAMFER_MAX_COMPARISONS=2_000_000;
type Point=CadDrawingPoint;
type Segment={a:Point;b:Point;index:number;minX:number;maxX:number;minY:number;maxY:number};
const fail=(reason:string):never=>{throw Error('Cannot chamfer drawing: '+reason);};
const vertexCount=(e:CadDrawingEntity)=>e.kind==='polyline'||e.kind==='path'?e.points.length:e.kind==='line'?2:1;
function* sorted<T>(values:readonly T[],compare:(a:T,b:T)=>number):Generator<void,T[],unknown>{
 let source=Array.from(values),ordered=true;
 for(let i=1;i<source.length;i++){if(compare(source[i-1]!,source[i]!)>0)ordered=false;yield;}
 if(ordered)return source;
 let target=Array<T>(source.length);
 for(let width=1;width<source.length;width*=2){for(let start=0;start<source.length;start+=width*2){let left=start,right=Math.min(start+width,source.length),output=start;const middle=right,end=Math.min(start+width*2,source.length);while(left<middle||right<end){target[output++]=right>=end||left<middle&&compare(source[left]!,source[right]!)<=0?source[left++]!:source[right++]!;yield;}}const old=source;source=target;target=old;}
 return source;
}
function* calculate(input:CadDrawingDocument,entityId:string,indices:readonly number[],options:CadDrawingChamferOptions):Generator<void,CadDrawingChamferResult,unknown>{
 if(!options||!Number.isFinite(options.distance)||options.distance<=0)fail('distance must be finite and positive');
 const distance=options.distance,doc=cadValidateDrawingDocument(input),entity=cadDrawingEditableSelection(doc,[entityId])[0]!;
 if(entity.kind==='path')return yield* cadDrawingPathChamferTask(doc,entityId,indices,{distance});
 if(entity.kind!=='polyline')fail('vertex chamfer requires a polyline');
 const path=entity as Extract<CadDrawingEntity,{kind:'polyline'}>,points=path.points,count=points.length;
 if(!Array.isArray(indices)||!indices.length)fail('select at least one interior corner');
 const selected=new Set<number>();for(const i of indices){if(!Number.isInteger(i)||i<0||i>=count||!path.closed&&(i===0||i===count-1)||selected.has(i))fail('invalid, duplicate or open-endpoint corner index');selected.add(i);}
 if(doc.entities.reduce((sum,e)=>sum+vertexCount(e),0)+selected.size>cadDrawingLimits.vertices)fail('total drawing vertex budget exceeded');
 yield;
 const predicates=createCadPlanarPredicates();let comparisons=0;
 const on=(a:Point,b:Point,p:Point)=>p[0]>=Math.min(a[0],b[0])&&p[0]<=Math.max(a[0],b[0])&&p[1]>=Math.min(a[1],b[1])&&p[1]<=Math.max(a[1],b[1]);
 function* simple(vertices:Point[]):Generator<void,void,unknown>{
  const edgeCount=vertices.length-(path.closed?0:1),segments:Segment[]=[];
  for(let i=0;i<edgeCount;i++){const a=vertices[i]!,b=vertices[(i+1)%vertices.length]!;if(Math.hypot(b[0]-a[0],b[1]-a[1])<=1e-9)fail('an edge is zero length or numerically collapsed');segments.push({a,b,index:i,minX:Math.min(a[0],b[0]),maxX:Math.max(a[0],b[0]),minY:Math.min(a[1],b[1]),maxY:Math.max(a[1],b[1])});yield;}
  for(let i=path.closed?0:1;i<vertices.length-(path.closed?0:1);i++){const a=vertices[(i+vertices.length-1)%vertices.length]!,b=vertices[i]!,c=vertices[(i+1)%vertices.length]!;if(predicates.orientation(a,b,c)===0&&(b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1])<=0)fail('the path doubles back');yield;}
  const ordered=yield* sorted(segments,(a,b)=>a.minX-b.minX||a.index-b.index);
  for(let i=0;i<ordered.length;i++)for(let j=i+1;j<ordered.length;j++){
   const a=ordered[i]!,b=ordered[j]!;if(b.minX>a.maxX)break;if(++comparisons>CAD_DRAWING_CHAMFER_MAX_COMPARISONS)fail('global topology comparison budget exceeded');yield;
   if(a.maxY<b.minY||b.maxY<a.minY||Math.abs(a.index-b.index)===1||path.closed&&Math.abs(a.index-b.index)===edgeCount-1)continue;
   const ac=predicates.orientation(a.a,a.b,b.a),ad=predicates.orientation(a.a,a.b,b.b),ca=predicates.orientation(b.a,b.b,a.a),cb=predicates.orientation(b.a,b.b,a.b);
   if(ac*ad<0&&ca*cb<0||ac===0&&on(a.a,a.b,b.a)||ad===0&&on(a.a,a.b,b.b)||ca===0&&on(b.a,b.b,a.a)||cb===0&&on(b.a,b.b,a.b))fail('the path self-intersects or touches itself');
  }
 }
 function* winding(vertices:Point[]):Generator<void,number,unknown>{
  let index=0;for(let i=1;i<vertices.length;i++){const p=vertices[i]!,best=vertices[index]!;if(p[0]<best[0]||p[0]===best[0]&&p[1]<best[1])index=i;yield;}
  // A lexicographic extreme of a simple path is convex; exact orientation
  // avoids a large-coordinate area sum and unbounded BigInt argument spreads.
  return predicates.orientation(vertices[(index+vertices.length-1)%vertices.length]!,vertices[index]!,vertices[(index+1)%vertices.length]!);
 }
 yield* simple(points);
 const orientation=path.closed?yield* winding(points):0;if(path.closed&&!orientation)fail('closed contour has degenerate area');
 const lengths:number[]=[],edgeCount=count-(path.closed?0:1);
 for(let i=0;i<edgeCount;i++){const a=points[i]!,b=points[(i+1)%count]!,length=Math.hypot(b[0]-a[0],b[1]-a[1]),trim=(selected.has(i)?distance:0)+(selected.has((i+1)%count)?distance:0);if(trim>=length||length-trim<=1e-9)fail('corner retreats consume or collapse an original edge');lengths.push(length);yield;}
 const nextPoints:Point[]=[],outgoing:number[]=[],selectedVertexIndices:number[]=[];
 for(let i=0;i<count;i++){
  const v=points[i]!;
  if(selected.has(i)){
   const p=points[(i+count-1)%count]!,n=points[(i+1)%count]!;
   if(predicates.orientation(p,v,n)===0)fail('selected corner is collinear or folded back');
   const before=distance/lengths[(i+edgeCount-1)%edgeCount]!,after=distance/lengths[i%edgeCount]!;
   const a:Point=[v[0]+(p[0]-v[0])*before,v[1]+(p[1]-v[1])*before],b:Point=[v[0]+(n[0]-v[0])*after,v[1]+(n[1]-v[1])*after];
   if(![...a,...b].every(Number.isFinite)||a.every((value,axis)=>value===v[axis])||b.every((value,axis)=>value===v[axis]))fail('corner retreat cannot be represented');
   selectedVertexIndices.push(nextPoints.length,nextPoints.length+1);nextPoints.push(a,b);outgoing.push(nextPoints.length-1);
  }else{nextPoints.push(v);outgoing.push(nextPoints.length-1);}yield;
 }
 for(let i=0;i<edgeCount;i++){const oldA=points[i]!,oldB=points[(i+1)%count]!,a=nextPoints[outgoing[i]!]!,b=nextPoints[(outgoing[i]!+1)%nextPoints.length]!,length=lengths[i]!;if(((b[0]-a[0])*(oldB[0]-oldA[0])+(b[1]-a[1])*(oldB[1]-oldA[1]))/length<=1e-9)fail('an original edge disappears or reverses');yield;}
 yield* simple(nextPoints);
 if(path.closed&&(yield* winding(nextPoints))!==orientation)fail('closed contour orientation collapses');
 const retiredDimensionIds:string[]=[];
 const replacement:CadDrawingEntity={...path,points:nextPoints},dimensions=doc.dimensions.flatMap(d=>{
  if(d.entityId!==entityId)return[d];
  if(d.kind==='angle'){if(selected.has(d.vertexIndex!)){retiredDimensionIds.push(d.id);return[];}return[{...d,vertexIndex:outgoing[d.vertexIndex!]!}];}
  return[{...d,edgeIndex:outgoing[d.edgeIndex??0]!}];
 });
 return{document:cadValidateDrawingDocument({...doc,entities:doc.entities.map(e=>e.id===entityId?replacement:e),dimensions}),retiredDimensionIds,chamferedVertexCount:selected.size,selectedVertexIndices};
}
/** Replaces each selected corner with one straight segment, preserving all shortened original edges and linked dimensions. */
export function cadDrawingChamfer(doc:CadDrawingDocument,id:string,indices:readonly number[],options:CadDrawingChamferOptions):CadDrawingChamferResult{const task=calculate(doc,id,indices,options);for(;;){const next=task.next();if(next.done)return next.value;}}
export async function cadDrawingChamferAsync(doc:CadDrawingDocument,id:string,indices:readonly number[],options:CadDrawingChamferOptions,asyncOptions:CadDrawingChamferAsyncOptions={}):Promise<CadDrawingChamferResult>{
 const check=()=>{if(asyncOptions.signal?.aborted){const e=new Error('Vertex chamfer was aborted');e.name='AbortError';throw e;}},schedule=asyncOptions.yieldTask??(()=>new Promise<void>(resolve=>setTimeout(resolve,0))),task=calculate(doc,id,indices,options);let first=true,start=performance.now();
 try{for(;;){check();const next=task.next();if(next.done){check();return next.value;}if(first||performance.now()-start>=8){first=false;await schedule();check();start=performance.now();}}}finally{task.return(undefined as never);}
}
