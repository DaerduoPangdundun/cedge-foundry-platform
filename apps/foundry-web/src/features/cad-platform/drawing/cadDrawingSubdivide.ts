import {cadDrawingRemapArcDimensionRange} from './cadDrawingDimensionRangeRemap';
import {cadDrawingSubdivideArcPrecision} from './cadDrawingSubdividePrecision';
import {cadValidateDrawingDocument,cadDrawingLimits,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint as Point} from './cadDrawingDocument';
import {cadDrawingPathEdge,cadDrawingArcFromBulge} from './cadDrawingPath';
export const CAD_DRAWING_SUBDIVIDE_MAX_CUTS=1000;
export type CadDrawingSubdivideOptions={cuts:number};
export type CadDrawingSubdivideResult={document:CadDrawingDocument;retiredDimensionIds:string[];subdividedEdgeCount:number;insertedVertexCount:number;selectedVertexIndices:number[]};
export type CadDrawingSubdivideRuntime={signal?:AbortSignal;yieldControl?:()=>Promise<void>};
type Path=Extract<CadDrawingEntity,{kind:'line'|'polyline'|'path'}>;
function fail(message:string):never{throw Error(`Cannot subdivide drawing: ${message}`);}
function vertices(entity:CadDrawingEntity):{points:readonly Point[];closed:boolean}{
 if(entity.kind==='line')return{points:[entity.start,entity.end],closed:false};
 if((entity.kind!=='polyline'&&entity.kind!=='path')||!Array.isArray(entity.points)||typeof entity.closed!=='boolean'||entity.points.length<2)fail('requires a line or path');
 return{points:entity.points,closed:entity.closed};
}
function selection(indices:readonly number[],count:number):number[]{
 if(!Array.isArray(indices))fail('invalid vertex selection');const seen=new Set<number>(),result:number[]=[];
 for(const index of indices){if(!Number.isInteger(index)||index<0||index>=count)fail('invalid selected vertex index');if(!seen.has(index)){seen.add(index);result.push(index);}}
 return result;
}
/** Selected edges are the original directed edges whose two handles are selected.
 * Returns original edge order; selection order and duplicate handles do not pick
 * an arbitrary one of the two edges in a closed two-arc path. */
export function cadDrawingSubdivideEdgeIndices(entity:CadDrawingEntity,vertexIndices:readonly number[]):number[]{
 const {points,closed}=vertices(entity),selected=new Set(selection(vertexIndices,points.length)),edges:number[]=[];
 for(let i=0,n=points.length-(closed?0:1);i<n;i++)if(selected.has(i)&&selected.has((i+1)%points.length))edges.push(i);
 return edges;
}
/** Chord-local exact circular interpolation: no centre + large radius cancellation
 * and no sampled/fitted replacement. The resulting child supports are certified
 * against the original circle before any document can be published. */
function arcPoint(a:Point,b:Point,sweep:number,t:number):Point{
 const denominator=Math.sin(sweep/2),first=Math.sin(t*sweep/2),alpha=first*Math.cos((t-1)*sweep/2)/denominator,beta=-first*Math.sin((1-t)*sweep/2)/denominator,dx=b[0]-a[0],dy=b[1]-a[1];
 return[a[0]+alpha*dx-beta*dy,a[1]+alpha*dy+beta*dx];
}
function* subdivideTask(document:CadDrawingDocument,id:string,indices:readonly number[],cuts:number):Generator<void,CadDrawingSubdivideResult,unknown>{
 const entity=document.entities.find(e=>e.id===id);if(!entity||entity.kind!=='line'&&entity.kind!=='polyline'&&entity.kind!=='path')fail('missing target or unsupported path');const {points:old,closed}=vertices(entity),selected=selection(indices,old.length),edges=cadDrawingSubdivideEdgeIndices(entity,selected),edgeSet=new Set(edges),layer=document.layers.find(l=>l.id===entity.layerId)!;
 if(!layer.visible||layer.locked)fail('requires a visible unlocked layer');if(!edges.length)fail('select both endpoints of at least one edge');
 const insertedVertexCount=edges.length*cuts;let total=0;for(const e of document.entities)total+=e.kind==='line'?2:e.kind==='polyline'||e.kind==='path'?e.points.length:1;
 if(!Number.isSafeInteger(insertedVertexCount)||total+insertedVertexCount>cadDrawingLimits.vertices)fail('vertex budget exceeded');
 yield;
 const points:Point[]=[],bulges:number[]=[],vertexMap:number[]=[],edgeMap:number[]=[],newHandles:number[]=[];let work=0,last=performance.now();
 const checkpoint=()=>++work%256===0||performance.now()-last>=8;
 for(let i=0;i<old.length;i++){
  vertexMap[i]=points.length;points.push([...old[i]!]);
  if(i>=old.length-(closed?0:1))continue;
  edgeMap[i]=points.length-1;const a=old[i]!,b=old[(i+1)%old.length]!,chosen=edgeSet.has(i),parts=chosen?cuts+1:1,originalBulge=entity.kind==='path'?entity.bulges[i]!:0;
  const originalArc=chosen&&entity.kind==='path'&&originalBulge!==0?cadDrawingPathEdge(entity,i).arc:undefined,childBulge=originalArc?Math.tan(originalArc.sweepAngle/parts/4):originalBulge;
  const precision=originalArc?cadDrawingSubdivideArcPrecision(a,b,originalBulge,parts):undefined;let previous:Point=a,previousReceipt=precision?.point(0);
  for(let part=1;part<=parts;part++){
   const next:Point=part===parts?b:originalArc?arcPoint(a,b,originalArc.sweepAngle,part/parts):[a[0]+(b[0]-a[0])*(part/parts),a[1]+(b[1]-a[1])*(part/parts)];
   if(!next.every(Number.isFinite)||Math.hypot(next[0]-previous[0],next[1]-previous[1])<=1e-9)fail('subdivision is numerically collapsed');
   if(originalArc){const child=cadDrawingArcFromBulge(previous,next,childBulge),receipt=precision!.point(part);if(!receipt.point.every((value,index)=>Object.is(value,next[index]))||!Object.is(precision!.childBulge,childBulge)||Math.sign(child.sweepAngle)!==Math.sign(originalArc.sweepAngle)||!precision!.certify(previousReceipt!,receipt,originalArc,child).valid)fail('cannot certify original arc support at this precision');previousReceipt=receipt;}
   if(entity.kind==='path')bulges.push(childBulge);
   if(part!==parts){newHandles.push(points.length);points.push(next);}
   previous=next;if(checkpoint()){last=performance.now();yield;}
  }
 }
 const next:Path=entity.kind==='line'?{...entity,kind:'polyline',points,closed:false}:entity.kind==='path'?{...entity,points,bulges}:{...entity,points};
 // LINE fields are not valid on the resulting ordinary polyline.
 if(entity.kind==='line'){delete (next as unknown as {start?:Point}).start;delete (next as unknown as {end?:Point}).end;}
 const retiredDimensionIds:string[]=[],dimensions=[] as CadDrawingDocument['dimensions'];
 for(const d of document.dimensions){if(d.entityId!==id)dimensions.push(d);else if((d.kind==='arc-length'||d.kind==='arc-sweep')&&entity.kind==='path'&&next.kind==='path'){
   const mapped=cadDrawingRemapArcDimensionRange(d,entity,next,index=>{
    const parts=edgeSet.has(index)?cuts+1:1;
    return Array.from({length:parts},(_,part)=>edgeMap[index]!+part);
   });
   if(mapped)dimensions.push(mapped);else retiredDimensionIds.push(d.id);
  }else if(d.kind==='angle')dimensions.push({...d,vertexIndex:vertexMap[d.vertexIndex!]!});else if(d.kind==='aligned'&&edgeSet.has(d.edgeIndex??0))retiredDimensionIds.push(d.id);else dimensions.push({...d,edgeIndex:edgeMap[d.edgeIndex??0]!});if(checkpoint()){last=performance.now();yield;}}
 const selectedVertexIndices=[...newHandles,...selected.map(i=>vertexMap[i]!)],active=vertexMap[indices[indices.length-1]!]!;
 const position=selectedVertexIndices.indexOf(active);if(position>=0){selectedVertexIndices.splice(position,1);selectedVertexIndices.push(active);}
 const result=cadValidateDrawingDocument({...document,entities:document.entities.map(e=>e.id===id?next:e),dimensions});
 return{document:result,retiredDimensionIds,subdividedEdgeCount:edges.length,insertedVertexCount,selectedVertexIndices};
}
/** Admission and final persistence validation are bounded synchronous steps.
 * Geometry construction is linear and cooperatively abortable between batches. */
export async function cadDrawingSubdivideAsync(input:CadDrawingDocument,entityId:string,vertexIndices:readonly number[],options:CadDrawingSubdivideOptions,runtime:CadDrawingSubdivideRuntime={}):Promise<CadDrawingSubdivideResult>{
 const signal=runtime.signal,yieldControl=runtime.yieldControl??(()=>new Promise<void>(resolve=>setTimeout(resolve,0))),check=()=>{if(signal?.aborted)throw new DOMException('Subdivision cancelled','AbortError');};check();
 const cuts=options?.cuts;if(!Number.isInteger(cuts)||cuts<1||cuts>CAD_DRAWING_SUBDIVIDE_MAX_CUTS)fail('cuts must be an integer from 1 through 1000');
 const document=cadValidateDrawingDocument(input),indices=[...vertexIndices],task=subdivideTask(document,entityId,indices,cuts);check();let step=task.next();
 while(!step.done){await yieldControl();check();step=task.next();}check();return step.value;
}
