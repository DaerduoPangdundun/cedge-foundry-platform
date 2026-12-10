import {cadDrawingRemapArcDimensionRange} from './cadDrawingDimensionRangeRemap';
import {cadDrawingPathDimensionEdgeIndices} from './cadDrawingArcDimensionRange';
import {cadDrawingLimits,cadValidateDrawingDocument,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint as Point} from './cadDrawingDocument';
import {cadDrawingEditableSelection} from './cadDrawingSelection';
import {cadDrawingPathEdge,type CadDrawingAnalyticPath,type CadDrawingAnalyticEdge} from './cadDrawingPath';
import {cadDrawingArcRoundoffEnvelope} from './cadDrawingArcPrecision';
import {cadDrawingFilletCorner,type CadDrawingFilletCornerResult} from './cadDrawingFilletCorner';
import {cadDrawingFilletSignedArea,cadDrawingVerifyFilletPath} from './cadDrawingFilletTopology';

export type CadDrawingFilletOptions={radius:number};
export type CadDrawingFilletResult={document:CadDrawingDocument;retiredDimensionIds:string[];filletedVertexCount:number;selectedVertexIndices:number[]};
export type CadDrawingFilletAsyncOptions={signal?:AbortSignal;yieldTask?:()=>Promise<void>};
export const CAD_DRAWING_FILLET_MAX_COMPARISONS=2_000_000;
function fail(reason:string):never{throw Error('Cannot fillet drawing: '+reason);}
const equal=(a:Point,b:Point)=>a[0]===b[0]&&a[1]===b[1];
const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const vertexCount=(entity:CadDrawingEntity)=>entity.kind==='path'||entity.kind==='polyline'?entity.points.length:entity.kind==='line'?2:1;
function certify(expected:NonNullable<CadDrawingAnalyticEdge['arc']>,actual:CadDrawingAnalyticEdge,sourcePoints:Point[]){
 if(!actual.arc)fail('a circular edge lost its analytic curvature');
 const arc=actual.arc!;
 if(equal(expected.center,arc.center)&&expected.radius===arc.radius)return;
 const bound=cadDrawingArcRoundoffEnvelope([expected,arc],[...sourcePoints,actual.start,actual.end]);
 if(!bound||distance(expected.center,arc.center)>bound||Math.abs(expected.radius-arc.radius)>bound)fail('circular support cannot be preserved within numeric precision');
}
function* calculate(input:CadDrawingDocument,id:string,indices:readonly number[],options:CadDrawingFilletOptions):Generator<void,CadDrawingFilletResult,unknown>{
 if(!options||!Number.isFinite(options.radius)||options.radius<=0)fail('radius must be finite and positive');
 const radius=options.radius,document=cadValidateDrawingDocument(input),entity=cadDrawingEditableSelection(document,[id])[0]!;
 if(entity.kind!=='path'&&entity.kind!=='polyline')fail('target must be a polyline or analytic path');
 const path:CadDrawingAnalyticPath=entity.kind==='path'?entity:{...entity,kind:'path',bulges:Array(entity.points.length-(entity.closed?0:1)).fill(0)},count=path.points.length,edgeCount=path.bulges.length,selected=new Set<number>();
 if(!Array.isArray(indices)||!indices.length)fail('select at least one interior corner');
 for(const index of indices){if(!Number.isInteger(index)||index<0||index>=count||selected.has(index)||!path.closed&&(index===0||index===count-1))fail('invalid, duplicate or open-endpoint corner index');selected.add(index);}
 if(document.entities.reduce((sum,current)=>sum+vertexCount(current),0)+selected.size>cadDrawingLimits.vertices)fail('total drawing vertex budget exceeded');
 yield;
 const budget={count:0};yield* cadDrawingVerifyFilletPath(path,budget);
 const orientation=path.closed?Math.sign(yield* cadDrawingFilletSignedArea(path)):0,edges:CadDrawingAnalyticEdge[]=[],lengths:number[]=[],corners=new Map<number,CadDrawingFilletCornerResult>();
 for(let i=0;i<edgeCount;i++){const edge=cadDrawingPathEdge(path,i);edges.push(edge);lengths.push(edge.arc?edge.arc.radius*Math.abs(edge.arc.sweepAngle):distance(edge.start,edge.end));yield;}
 for(const index of selected){corners.set(index,cadDrawingFilletCorner(edges[(index+edgeCount-1)%edgeCount]!,edges[index%edgeCount]!,radius));yield;}
 const intervals:Array<[number,number]>=[];
 for(let i=0;i<edgeCount;i++){
  const start=corners.get(i)?.outgoingParameter??0,end=corners.get((i+1)%count)?.incomingParameter??1;
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>1||start>=end||lengths[i]!*(end-start)<=1e-9)fail('fillets consume or collapse an original edge');
  intervals.push([start,end]);yield;
 }
 const points:Point[]=[],incoming:number[]=[],outgoing:number[]=[],selectedVertexIndices:number[]=[];
 for(let i=0;i<count;i++){
  const corner=corners.get(i);incoming.push(points.length);
  if(corner){selectedVertexIndices.push(points.length,points.length+1);points.push(corner.incomingPoint,corner.outgoingPoint);}else points.push(path.points[i]!);
  outgoing.push(points.length-1);yield;
 }
 const bulges=Array<number>(points.length-(path.closed?0:1)).fill(0);
 for(let i=0;i<edgeCount;i++){
  const edge=edges[i]!,interval=intervals[i]!;
  bulges[outgoing[i]!]=!corners.has(i)&&!corners.has((i+1)%count)?path.bulges[i]!:edge.arc?Math.tan(edge.arc.sweepAngle*(interval[1]-interval[0])/4):0;
  yield;
 }
 for(const [index,corner] of corners){bulges[incoming[index]!]=Math.tan(corner.fillet.sweepAngle/4);yield;}
 const replacement:CadDrawingAnalyticPath={...path,points,bulges};
 for(let i=0;i<edgeCount;i++){const edge=edges[i]!;if(edge.arc)certify(edge.arc,cadDrawingPathEdge(replacement,outgoing[i]!),[edge.start,edge.end]);yield;}
 for(const [index,corner] of corners){certify(corner.fillet,cadDrawingPathEdge(replacement,incoming[index]!),[corner.incomingPoint,corner.outgoingPoint]);yield;}
 yield* cadDrawingVerifyFilletPath(replacement,budget);
 if(path.closed&&Math.sign(yield* cadDrawingFilletSignedArea(replacement))!==orientation)fail('closed contour orientation collapses');
 const retiredDimensionIds:string[]=[],dimensions=document.dimensions.flatMap(dimension=>{
  if(dimension.entityId!==id)return[dimension];
  if(dimension.kind==='angle'){
   if(selected.has(dimension.vertexIndex!)){retiredDimensionIds.push(dimension.id);return[];}
   return[{...dimension,vertexIndex:outgoing[dimension.vertexIndex!]!}];
  }
  if(dimension.kind==='arc-length'||dimension.kind==='arc-sweep'){
   const measured=new Set(cadDrawingPathDimensionEdgeIndices(path,dimension.edgeIndex,dimension.edgeCount));
   const mapped=cadDrawingRemapArcDimensionRange(dimension,path,replacement,edge=>{
    const next=(edge+1)%edgeCount;
    const includeCorner=corners.has((edge+1)%count)&&measured.has(next);
    return includeCorner?[outgoing[edge]!,incoming[(edge+1)%count]!]:[outgoing[edge]!];
   });
   if(mapped)return[mapped];
   retiredDimensionIds.push(dimension.id);return[];
  }
  return[{...dimension,edgeIndex:outgoing[dimension.edgeIndex??0]!}];
 });
 return{document:cadValidateDrawingDocument({...document,entities:document.entities.map(current=>current.id===id?replacement:current),dimensions}),retiredDimensionIds,filletedVertexCount:selected.size,selectedVertexIndices};
}
/** Atomically replace selected corners with true tangent arcs of the requested radius. */
export function cadDrawingFillet(document:CadDrawingDocument,id:string,indices:readonly number[],options:CadDrawingFilletOptions):CadDrawingFilletResult{const task=calculate(document,id,indices,options);for(;;){const next=task.next();if(next.done)return next.value;}}
export async function cadDrawingFilletAsync(document:CadDrawingDocument,id:string,indices:readonly number[],options:CadDrawingFilletOptions,asyncOptions:CadDrawingFilletAsyncOptions={}):Promise<CadDrawingFilletResult>{
 const check=()=>{if(asyncOptions.signal?.aborted){const error=Error('Vertex fillet was aborted');error.name='AbortError';throw error;}},pause=asyncOptions.yieldTask??(()=>new Promise<void>(resolve=>setTimeout(resolve,0))),task=calculate(document,id,indices,options);let first=true,start=performance.now();
 try{for(;;){check();const next=task.next();if(next.done){check();return next.value;}if(first||performance.now()-start>=8){first=false;await pause();check();start=performance.now();}}}finally{task.return(undefined as never);}
}
