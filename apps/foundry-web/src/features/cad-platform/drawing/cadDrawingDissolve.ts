import {cadDrawingRemapArcDimensionRange} from './cadDrawingDimensionRangeRemap';
import {cadDrawingPathDimensionEdgeIndices} from './cadDrawingArcDimensionRange';
import {cadValidateDrawingDocument,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint as Point} from './cadDrawingDocument';
import {createCadPlanarPredicates} from '../geometry/cadPlanarPredicates';
import {cadDrawingPathEdge,cadDrawingArcFromBulge,type CadDrawingAnalyticEdge as Edge} from './cadDrawingPath';
import {cadDrawingAdjacentArcSupportError,cadDrawingArcRoundoffEnvelope} from './cadDrawingArcPrecision';
export type CadDrawingDissolveRetainedReason='endpoint'|'shape_change'|'precision'|'representation';
export type CadDrawingDissolveResult={document:CadDrawingDocument;removedVertexIndices:number[];removedVertexCount:number;retainedSelectedVertexCount:number;retainedReasons:Partial<Record<CadDrawingDissolveRetainedReason,number>>;retiredDimensionIds:string[];selectedVertexIndices:number[]};
export type CadDrawingDissolveRuntime={signal?:AbortSignal;yieldControl?:()=>Promise<void>};
type Path=Extract<CadDrawingEntity,{kind:'polyline'|'path'}>;
function fail(message:string):never{throw Error(`Cannot dissolve drawing vertices: ${message}`);}
function selectedIndices(entity:CadDrawingEntity,indices:readonly number[]):number[]{
 if((entity.kind!=='polyline'&&entity.kind!=='path')||!Array.isArray(entity.points)||typeof entity.closed!=='boolean'||!Array.isArray(indices)||!indices.length)fail('requires selected polyline or path vertices');
 const selected:number[]=[],seen=new Set<number>();for(const i of indices){if(!Number.isInteger(i)||i<0||i>=entity.points.length)fail('invalid selected vertex index');if(!seen.has(i)){seen.add(i);selected.push(i);}}return selected;
}
/** Structural menu eligibility only, without support reconstruction or geometry scans. */
export function cadDrawingCanDissolveVertices(entity:CadDrawingEntity,indices:readonly number[]):boolean{try{return selectedIndices(entity,indices).length>0;}catch{return false;}}
const samePoint=(a:Point,b:Point)=>a[0]===b[0]&&a[1]===b[1];
function* task(document:CadDrawingDocument,id:string,indices:readonly number[]):Generator<void,CadDrawingDissolveResult,unknown>{
 const entity=document.entities.find(e=>e.id===id);if(!entity||entity.kind!=='polyline'&&entity.kind!=='path')fail('requires a polyline or analytic path');
 const selected=selectedIndices(entity,indices),layer=document.layers.find(l=>l.id===entity.layerId)!;if(!layer.visible||layer.locked)fail('requires a visible unlocked layer');
 const points=entity.points,n=points.length,edgeCount=n-(entity.closed?0:1),edges:Edge[]=[],removable=new Uint8Array(n),reason:(CadDrawingDissolveRetainedReason|undefined)[]=new Array(n),predicates=createCadPlanarPredicates();let work=0,last=performance.now();
 const tick=()=>++work%256===0||performance.now()-last>=8;
 yield;
 for(let i=0;i<edgeCount;i++){edges.push(entity.kind==='path'?cadDrawingPathEdge(entity,i):{start:points[i]!,end:points[(i+1)%n]!});if(tick()){last=performance.now();yield;}}
 for(const i of selected){
  if(!entity.closed&&(i===0||i===n-1)){reason[i]='endpoint';continue;}
  const a=edges[(i+n-1)%n]!,b=edges[i]!;
  if(!a.arc&&!b.arc){const axis=Math.abs(b.end[0]-a.start[0])>=Math.abs(b.end[1]-a.start[1])?0:1;const between=points[i]![axis]>Math.min(a.start[axis],b.end[axis])&&points[i]![axis]<Math.max(a.start[axis],b.end[axis]);if(between&&predicates.orientation(a.start,points[i]!,b.end)===0)removable[i]=1;else reason[i]='shape_change';}
  else if(!a.arc||!b.arc||Math.sign(a.arc.sweepAngle)!==Math.sign(b.arc.sweepAngle))reason[i]='shape_change';
  else{const certificate=cadDrawingAdjacentArcSupportError(a,b);if(!certificate)reason[i]='precision';else if(Math.hypot(a.arc.center[0]-b.arc.center[0],a.arc.center[1]-b.arc.center[1])>certificate.center||Math.abs(a.arc.radius-b.arc.radius)>certificate.radius)reason[i]='shape_change';else removable[i]=1;}
  if(tick()){last=performance.now();yield;}
 }
 // A closed analytic full circle is represented by at least two stored anchors;
 // ordinary closed polylines keep their existing three-vertex minimum.
 const minimum=entity.closed?(entity.kind==='path'?2:3):2;let kept=n;for(const value of removable)kept-=value;
 if(entity.closed&&entity.kind==='path'&&kept<2){
  if(kept===0){removable[0]=0;reason[0]='representation';kept++;}
  let anchor=0;while(removable[anchor])anchor++;
  let opposite=-1,distance=-1;for(let i=0;i<n;i++)if(removable[i]){const d=Math.hypot(points[i]![0]-points[anchor]![0],points[i]![1]-points[anchor]![1]);if(d>distance){opposite=i;distance=d;}if(tick()){last=performance.now();yield;}}
  if(opposite>=0){removable[opposite]=0;reason[opposite]='representation';kept++;}
 }else if(kept<minimum){const anchors=[0,Math.floor(n/3),Math.floor(2*n/3)];for(const i of anchors)if(kept<minimum&&removable[i]){removable[i]=0;reason[i]='representation';kept++;}for(let i=0;kept<minimum&&i<n;i++)if(removable[i]){removable[i]=0;reason[i]='representation';kept++;}}
 const initialKept:number[]=[];for(let i=0;i<n;i++)if(!removable[i])initialKept.push(i);
 type Merge={start:number;end:number;oldEdges:number[];removed:number[];bulge:number};const merges:Merge[]=[];
 for(let k=0;k<initialKept.length-(entity.closed?0:1);k++){
  const start=initialKept[k]!,end=initialKept[(k+1)%initialKept.length]!,oldEdges:number[]=[],removed:number[]=[];for(let i=start;i!==end;i=(i+1)%n){oldEdges.push(i);const next=(i+1)%n;if(next!==end)removed.push(next);if(tick()){last=performance.now();yield;}}
  if(!removed.length)continue;
  let bulge=0,reject:CadDrawingDissolveRetainedReason|undefined;const first=edges[oldEdges[0]!]!;
  if(first.arc){let sum=0,error=0;for(const i of oldEdges){const angle=edges[i]!.arc!.sweepAngle,next=sum+angle;error+=Math.abs(sum)>=Math.abs(angle)?sum-next+angle:angle-next+sum;sum=next;}const sweep=sum+error;
   if(Math.abs(sweep)>=Math.PI*2||samePoint(points[start]!,points[end]!))reject='representation';
   else try{bulge=Math.abs(sweep)===Math.PI?Math.sign(sweep):Math.tan(sweep/4);const merged=cadDrawingArcFromBulge(points[start]!,points[end]!,bulge);
    for(const i of oldEdges){const old=edges[i]!,envelope=cadDrawingArcRoundoffEnvelope([old.arc!,merged],[old.start,old.end,points[start]!,points[end]!]);if(Math.sign(merged.sweepAngle)!==Math.sign(old.arc!.sweepAngle)||Math.hypot(old.arc!.center[0]-merged.center[0],old.arc!.center[1]-merged.center[1])>envelope||Math.abs(old.arc!.radius-merged.radius)>envelope){reject='precision';break;}if(tick()){last=performance.now();yield;}}
   }catch{reject='precision';}
  }else{for(const i of oldEdges){const old=edges[i]!;if(old.arc||predicates.orientation(points[start]!,points[end]!,old.start)!==0||predicates.orientation(points[start]!,points[end]!,old.end)!==0){reject='precision';break;}if(tick()){last=performance.now();yield;}}}
  if(reject){for(const i of removed){removable[i]=0;reason[i]=reject;}}
  else merges.push({start,end,oldEdges,removed,bulge});
 }
 const keptIndices:number[]=[],removedVertexIndices:number[]=[],vertexMap:number[]=[],edgeMap:number[]=[],nextPoints:Point[]=[],nextBulges:number[]=[];
 for(let i=0;i<n;i++){if(removable[i])removedVertexIndices.push(i);else{vertexMap[i]=nextPoints.length;keptIndices.push(i);nextPoints.push([...points[i]!]);}if(tick()){last=performance.now();yield;}}
 const mergeByStart=new Map(merges.map(m=>[m.start,m])),mergedEdges=new Set<number>(),removedRunStart=new Map<number,number>();
 for(const m of merges){for(const i of m.oldEdges)mergedEdges.add(i);for(const i of m.removed)removedRunStart.set(i,m.start);}
 for(let k=0;k<keptIndices.length-(entity.closed?0:1);k++){const start=keptIndices[k]!,merge=mergeByStart.get(start);if(merge){for(const i of merge.oldEdges)edgeMap[i]=k;nextBulges.push(merge.bulge);}else{edgeMap[start]=k;if(entity.kind==='path')nextBulges.push(entity.bulges[start]!);}if(tick()){last=performance.now();yield;}}
 const next:Path=entity.kind==='path'?{...entity,points:nextPoints,bulges:nextBulges}:{...entity,points:nextPoints},dimensions:CadDrawingDocument['dimensions']=[],retiredDimensionIds:string[]=[];
 for(const d of document.dimensions){if(d.entityId!==id)dimensions.push(d);else if((d.kind==='arc-length'||d.kind==='arc-sweep')&&entity.kind==='path'&&next.kind==='path'){
   const measured=new Set(cadDrawingPathDimensionEdgeIndices(entity,d.edgeIndex,d.edgeCount));
   // A partial reference to a merged edge would lengthen the measured feature.
   const complete=merges.every(merge=>!merge.oldEdges.some(edge=>measured.has(edge))||merge.oldEdges.every(edge=>measured.has(edge)));
   const mapped=complete?cadDrawingRemapArcDimensionRange(d,entity,next,index=>[edgeMap[index]!]):undefined;
   if(mapped)dimensions.push(mapped);else retiredDimensionIds.push(d.id);
  }else if(d.kind==='angle'){if(removable[d.vertexIndex!])retiredDimensionIds.push(d.id);else dimensions.push({...d,vertexIndex:vertexMap[d.vertexIndex!]!});}else if(d.kind==='aligned'&&mergedEdges.has(d.edgeIndex??0))retiredDimensionIds.push(d.id);else{const mapped=edgeMap[d.edgeIndex??0]!;dimensions.push({...d,...(d.edgeIndex!==undefined||mapped!==0?{edgeIndex:mapped}:{})});}if(tick()){last=performance.now();yield;}}
 const selectedVertexIndices:number[]=[],seen=new Set<number>(),add=(old:number)=>{const mapped=vertexMap[old]!;if(!seen.has(mapped)){seen.add(mapped);selectedVertexIndices.push(mapped);}};
 for(const m of merges){add(m.start);add(m.end);}for(const i of selected)if(!removable[i])add(i);
 const oldActive=indices[indices.length-1]!,active=vertexMap[removable[oldActive]?removedRunStart.get(oldActive)!:oldActive]!;const pos=selectedVertexIndices.indexOf(active);if(pos>=0)selectedVertexIndices.splice(pos,1);selectedVertexIndices.push(active);
 const retainedReasons:CadDrawingDissolveResult['retainedReasons']={};for(const i of selected)if(!removable[i]){const r=reason[i]??'precision';retainedReasons[r]=(retainedReasons[r]??0)+1;}
 const result=cadValidateDrawingDocument({...document,entities:document.entities.map(e=>e.id===id?next:e),dimensions});
 return{document:result,removedVertexIndices,removedVertexCount:removedVertexIndices.length,retainedSelectedVertexCount:selected.length-removedVertexIndices.length,retainedReasons,retiredDimensionIds,selectedVertexIndices};
}
export async function cadDrawingDissolveVerticesAsync(input:CadDrawingDocument,entityId:string,vertexIndices:readonly number[],runtime:CadDrawingDissolveRuntime={}):Promise<CadDrawingDissolveResult>{
 const signal=runtime.signal,yieldControl=runtime.yieldControl??(()=>new Promise<void>(resolve=>setTimeout(resolve,0))),check=()=>{if(signal?.aborted)throw new DOMException('Dissolve cancelled','AbortError');};check();const document=cadValidateDrawingDocument(input),indices=[...vertexIndices],operation=task(document,entityId,indices);check();let step=operation.next();while(!step.done){await yieldControl();check();step=operation.next();}check();return step.value;
}
