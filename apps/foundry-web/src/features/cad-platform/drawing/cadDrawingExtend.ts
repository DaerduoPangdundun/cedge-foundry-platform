import {cadDrawingArcRoundoffEnvelope} from './cadDrawingArcPrecision';
import {cadDrawingPathEdge} from './cadDrawingPath';
import {cadDrawingPrimitives} from './cadDrawingPrimitives';
import {cadValidateDrawingDocument,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingArcContainsAngle,cadDrawingArcPoint,cadDrawingNormalizeAngle} from './cadDrawingArc';
import {cadDrawingEditableSelection} from './cadDrawingSelection';
import {createCadPlanarPredicates} from '../geometry/cadPlanarPredicates';
export type CadDrawingExtendOptions={entityId:string;endpoint:'start'|'end';boundaryIds?:readonly string[]};
export type CadDrawingExtendResult={document:CadDrawingDocument;entityId:string;endpoint:'start'|'end';boundaryId:string;addedLength:number;from:CadDrawingPoint;to:CadDrawingPoint};
export type CadDrawingExtendAsyncOptions={signal?:AbortSignal;yieldTask?:()=>Promise<void>};
export const CAD_DRAWING_EXTEND_MAX_COMPARISONS=2_000_000;
type Point=CadDrawingPoint;
type Round=Extract<CadDrawingEntity,{kind:'circle'|'arc'}>;
const TAU=2*Math.PI,EPS=Number.EPSILON;
function fail(reason:string):never{throw Error('Cannot extend drawing: '+reason);}
const sub=(a:Point,b:Point):Point=>[a[0]-b[0],a[1]-b[1]];
const cross=(a:Point,b:Point)=>a[0]*b[1]-a[1]*b[0];
const dot=(a:Point,b:Point)=>a[0]*b[0]+a[1]*b[1];
const equal=(a:Point,b:Point)=>a[0]===b[0]&&a[1]===b[1];
/** Dyadic predicates classify received doubles exactly. They do not snap near
 * contacts into tangencies or turn almost-concentric circles into coincidences.
 */
function exactPredicates(){
 const view=new DataView(new ArrayBuffer(8));
 function integers(values:number[]):bigint[]{const parts=values.map(value=>{view.setFloat64(0,value,false);const hi=view.getUint32(0,false),lo=view.getUint32(4,false),e=(hi>>>20)&2047;let m=(BigInt(hi&1048575)<<32n)|BigInt(lo);if(e)m|=1n<<52n;if(hi>>>31)m=-m;return{m,e:e?e-1075:-1074};});let base=Infinity;for(const p of parts)if(p.m)base=Math.min(base,p.e);return parts.map(p=>p.m?p.m<<BigInt(p.e-base):0n);}
 const sign=(n:bigint)=>n<0n?-1:n>0n?1:0;
 const pointCircle=(p:Point,c:Round)=>{const [x,y,cx,cy,r]=integers([...p,...c.center,c.radius]) as [bigint,bigint,bigint,bigint,bigint];return sign((x-cx)**2n+(y-cy)**2n-r*r);};
 const lineCircle=(a:Point,b:Point,c:Round)=>{const [ax,ay,bx,by,cx,cy,r]=integers([...a,...b,...c.center,c.radius]) as [bigint,bigint,bigint,bigint,bigint,bigint,bigint];const x=bx-ax,y=by-ay,qx=cx-ax,qy=cy-ay;return sign((x*x+y*y)*r*r-(x*qy-y*qx)**2n);};
 const circles=(a:Round,b:Round)=>{const [ax,ay,bx,by,r,s]=integers([...a.center,...b.center,a.radius,b.radius]) as [bigint,bigint,bigint,bigint,bigint,bigint];const d=(ax-bx)**2n+(ay-by)**2n,outer=sign(d-(r+s)**2n),inner=sign(d-(r-s)**2n);return{outer,inner,same:d===0n&&r===s};};
 return{pointCircle,lineCircle,circles};
}
function* calculate(input:CadDrawingDocument,options:CadDrawingExtendOptions):Generator<void,CadDrawingExtendResult,unknown>{
 if(!options||!['start','end'].includes(options.endpoint))fail('choose a start or end endpoint');
 const endpoint=options.endpoint,id=options.entityId,requested=options.boundaryIds===undefined?undefined:Array.from(options.boundaryIds),document=cadValidateDrawingDocument(input),target=cadDrawingEditableSelection(document,[id])[0]!;
 if(target.kind==='point'||target.kind==='text')fail('extension requires geometric entities');
 if(target.kind==='region')return fail('filled-region extension requires loop-specific editing');
 if(target.kind==='path'){
  if(target.closed)fail('extension requires an open analytic path');const index=endpoint==='start'?0:target.bulges.length-1,edge=cadDrawingPathEdge(target,index);let primitive:CadDrawingEntity=edge.arc?{id,layerId:target.layerId,kind:'arc',...edge.arc}:{id,layerId:target.layerId,kind:'line',start:edge.start,end:edge.end};
  // A bulge's reconstructed support may differ by one ULP from a circular
  // boundary on which BOTH stored endpoints lie exactly. That strong incidence
  // plus the signed-sweep certificate permits canonical support recovery;
  // merely close or concentric supports never qualify.
  if(edge.arc){const exact=exactPredicates(),visible=new Set(document.layers.filter(layer=>layer.visible).map(layer=>layer.id));outer:for(const source of document.entities){if(source.id===id||!visible.has(source.layerId)||requested&&!requested.includes(source.id))continue;for(const boundary of cadDrawingPrimitives(source)){yield;if(boundary.kind!=='circle'&&boundary.kind!=='arc')continue;if(exact.pointCircle(edge.start,boundary)!==0||exact.pointCircle(edge.end,boundary)!==0)continue;const startAngle=cadDrawingNormalizeAngle(Math.atan2(edge.start[1]-boundary.center[1],edge.start[0]-boundary.center[0])),endAngle=Math.atan2(edge.end[1]-boundary.center[1],edge.end[0]-boundary.center[0]),direction=Math.sign(edge.arc.sweepAngle),sweepAngle=direction*cadDrawingNormalizeAngle((endAngle-startAngle)*direction);if(Math.abs(sweepAngle-edge.arc.sweepAngle)<=EPS*32*Math.abs(edge.arc.sweepAngle)){primitive={id,layerId:target.layerId,kind:'arc',center:[...boundary.center],radius:boundary.radius,startAngle,sweepAngle};break outer;}}}}
  const temporary={...document,entities:document.entities.map(entity=>entity.id===id?primitive:entity),dimensions:document.dimensions.filter(dimension=>dimension.entityId!==id)};
  const extension=yield* calculate(temporary,{entityId:id,endpoint,...(requested?{boundaryIds:requested}:{})}),extended=extension.document.entities.find(entity=>entity.id===id)!,from:Point=[...target.points[endpoint==='start'?0:target.points.length-1]!],points=target.points.map((point,i)=>i===(endpoint==='start'?0:target.points.length-1)?extension.to:point),bulges=target.bulges.slice();
  if(edge.arc){if(extended.kind!=='arc')fail('extension lost its analytic curve');bulges[index]=Math.tan(extended.sweepAngle/4);}
  const next={...target,points,bulges},result=cadValidateDrawingDocument({...document,entities:document.entities.map(entity=>entity.id===id?next:entity)}),updated=result.entities.find(entity=>entity.id===id)!;
  if(edge.arc&&updated.kind==='path'){const nextEdge=cadDrawingPathEdge(updated,index),arc=nextEdge.arc;if(!arc)fail('extension lost its analytic circular support');const bound=cadDrawingArcRoundoffEnvelope([edge.arc,arc],[edge.start,edge.end,nextEdge.start,nextEdge.end]);if(bound===0||Math.abs(arc.radius-edge.arc.radius)>bound||Math.hypot(arc.center[0]-edge.arc.center[0],arc.center[1]-edge.arc.center[1])>bound)fail('extended path arc cannot preserve its circular support within precision');}
  return{...extension,document:result,from,to:[...points[endpoint==='start'?0:points.length-1]!]};
 }
 if(target.kind!=='line'&&target.kind!=='arc'&&(target.kind!=='polyline'||target.closed))fail('target must be a line, open polyline or signed arc');
 const entityMap=new Map(document.entities.map(entity=>[entity.id,entity])),visible=new Set(document.layers.filter(layer=>layer.visible).map(layer=>layer.id));
 const requestedSet=requested?new Set(requested):undefined;
 if(requested&&(!requested.length||requestedSet!.size!==requested.length))fail('explicit boundaries must be nonempty and distinct');
 if(requested)for(const boundaryId of requested){const boundary=entityMap.get(boundaryId);if(typeof boundaryId!=='string'||!boundary||boundary.kind==='point'||boundary.kind==='text'||boundary.kind==='region'||boundaryId===id||!visible.has(boundary.layerId))fail('every explicit boundary must exist, be visible and differ from target');}
 const curve=target.kind==='arc'?target:undefined,points=target.kind==='line'?[target.start,target.end]:target.kind==='polyline'?target.points:undefined;
 const from:Point=curve?cadDrawingArcPoint(curve,endpoint==='start'?0:1):[...points![endpoint==='start'?0:points!.length-1]!];
 const neighbour=points?.[endpoint==='start'?1:points.length-2],vector=neighbour?sub(from,neighbour):undefined,length=vector?Math.hypot(...vector):undefined,unit=vector?[vector[0]/length!,vector[1]/length!] as Point:undefined;
 const direction=curve?Math.sign(curve.sweepAngle)*(endpoint==='end'?1:-1):0,fromAngle=curve?endpoint==='start'?curve.startAngle:cadDrawingNormalizeAngle(curve.startAngle+curve.sweepAngle):0;
 const predicates=createCadPlanarPredicates(),exact=exactPredicates();let comparisons=0,best:{point:Point;distance:number;boundaryId:string;angle?:number;delta?:number}|undefined;
 yield;
 const onSegment=(p:Point,a:Point,b:Point)=>predicates.orientation(a,b,p)===0&&p[0]>=Math.min(a[0],b[0])&&p[0]<=Math.max(a[0],b[0])&&p[1]>=Math.min(a[1],b[1])&&p[1]<=Math.max(a[1],b[1]);
 function onFiniteArc(boundary:Round,p:Point){
  if(boundary.kind==='circle')return true;
  if(equal(p,cadDrawingArcPoint(boundary,0))||equal(p,cadDrawingArcPoint(boundary,1)))return true;
  const angle=Math.atan2(p[1]-boundary.center[1],p[0]-boundary.center[0]);if(cadDrawingArcContainsAngle(boundary,angle,0))return true;
  const tolerance=EPS*64*Math.max(1,boundary.radius,...boundary.center.map(Math.abs),...p.map(Math.abs))/boundary.radius;
  if(cadDrawingArcContainsAngle(boundary,angle,tolerance))fail('finite arc endpoint membership is numerically uncertain');return false;
 }
 function candidate(p:Point,boundary:CadDrawingEntity){
  if(!p.every(Number.isFinite))fail('intersection cannot be represented');
  let distance:number,angle:number|undefined,delta:number|undefined;
  if(curve){angle=cadDrawingNormalizeAngle(Math.atan2(p[1]-curve.center[1],p[0]-curve.center[0]));delta=cadDrawingNormalizeAngle((angle-fromAngle)*direction);if(delta===0)fail('the endpoint already lies on a boundary');if(delta+Math.abs(curve.sweepAngle)>=TAU)return;distance=curve.radius*delta;}
  else{distance=dot(sub(p,from),unit!);if(distance<0)return;if(distance===0)fail('the endpoint already lies on a boundary');}
  if(!Number.isFinite(distance)||equal(p,from))fail('positive extension cannot be represented');
  if(distance<=EPS*32*Math.max(1,...from.map(Math.abs),...(curve?[curve.radius,...curve.center.map(Math.abs)]:[])))fail('forward extension is below intersection precision');
  if(best){const uncertainty=EPS*32*Math.max(Math.abs(distance),Math.abs(best.distance));if(Math.abs(distance-best.distance)<=uncertainty){if(!equal(p,best.point))fail('nearest intersection is numerically ambiguous');return;}}
  if(!best||distance<best.distance)best={point:p,distance,boundaryId:boundary.id,...(angle!==undefined?{angle,delta}:{})};
 }
 // Circle/line intersections use exact discriminant signs. Projection math is
 // translated and scaled; positive but unresolvable roots fail conservatively.
 function circleLine(circle:Round,a:Point,b:Point,finite:boolean,filterArc=true):Point[]{
  const status=exact.lineCircle(a,b,circle);if(status<0)return[];
  const edge=sub(b,a),len=Math.hypot(...edge),u:Point=[edge[0]/len,edge[1]/len],offset=sub(circle.center,a),along=dot(offset,u),perpendicular=cross(u,offset),gap=circle.radius**2-perpendicular**2;
  if(![along,perpendicular,gap].every(Number.isFinite))fail('circle intersection loses numeric range');
  if(status>0&&gap<=EPS*16*Math.max(circle.radius**2,perpendicular**2))fail('circle intersection roots are numerically uncertain');
  const step=status===0?0:Math.sqrt(gap),result:Point[]=[];
  const atStart=finite&&exact.pointCircle(a,circle)===0,atEnd=finite&&exact.pointCircle(b,circle)===0;
  if(atStart&&(!filterArc||onFiniteArc(circle,a)))result.push([...a]);if(atEnd&&(!filterArc||onFiniteArc(circle,b)))result.push([...b]);
  for(const t of step===0?[along]:[along-step,along+step]){
   if(finite&&(t<0||t>len)){const tolerance=EPS*32*Math.max(len,Math.abs(along),circle.radius);if(t<0&&t>=-tolerance&&!atStart||t>len&&t<=len+tolerance&&!atEnd)fail('finite boundary endpoint intersection is numerically uncertain');continue;}
   const p:Point=t===0?[...a]:t===len?[...b]:[a[0]+t*u[0],a[1]+t*u[1]];
   if(filterArc&&!onFiniteArc(circle,p))continue;result.push(p);
  }
  return result;
 }
 function circleCircle(a:Round,b:Round):Point[]{
  const status=exact.circles(a,b);if(status.same)fail('coincident circular supports are ambiguous');if(status.outer>0||status.inner<0)return[];
  const d=sub(b.center,a.center),length=Math.hypot(...d);if(!Number.isFinite(length)||length===0)fail('circle separation cannot be represented');
  // (r-s)(r+s) avoids subtracting two almost equal squared radii.
  const along=((a.radius-b.radius)*(a.radius+b.radius)/length+length)/2,height2=(a.radius-along)*(a.radius+along);
  const tangent=status.outer===0||status.inner===0;if(!Number.isFinite(along)||!Number.isFinite(height2)||!tangent&&height2<=EPS*16*Math.max(a.radius**2,along**2))fail('circle intersection roots are numerically uncertain');
  const height=tangent?0:Math.sqrt(height2),ux=d[0]/length,uy=d[1]/length,base:Point=[a.center[0]+along*ux,a.center[1]+along*uy];
  return(height===0?[base]:[[base[0]-height*uy,base[1]+height*ux],[base[0]+height*uy,base[1]-height*ux]] as Point[]).filter(p=>onFiniteArc(b,p));
 }
 for(const originalBoundary of document.entities)for(const boundary of cadDrawingPrimitives(originalBoundary)){
  if(boundary.id===id||!visible.has(boundary.layerId)||requestedSet&&!requestedSet.has(boundary.id))continue;
  if(++comparisons>CAD_DRAWING_EXTEND_MAX_COMPARISONS)fail('intersection comparison budget exceeded');yield;
  if (boundary.kind === 'spline') throw Error('Spline intersections or parallel-curve operations are unavailable');
  if (boundary.kind === 'ellipse') throw Error('Elliptic curve intersections are unavailable for this operation');
  if(boundary.kind==='circle'||boundary.kind==='arc'){
   if(curve&&equal(curve.center,boundary.center)&&curve.radius===boundary.radius){
    if(boundary.kind==='circle'||cadDrawingArcContainsAngle(boundary,fromAngle,0))fail('the endpoint already lies on a circular boundary');
    const finite=boundary as Extract<CadDrawingEntity,{kind:'arc'}>;candidate(cadDrawingArcPoint(finite,0),boundary);candidate(cadDrawingArcPoint(finite,1),boundary);continue;
   }
   if(exact.pointCircle(from,boundary)===0&&onFiniteArc(boundary,from))fail('the endpoint already lies on a boundary');
   const intersections=curve?circleCircle(curve,boundary):circleLine(boundary,from,neighbour!,false);
   for(const p of intersections)candidate(p,boundary);continue;
  }
  const vertices=boundary.kind==='line'?[boundary.start,boundary.end]:boundary.points,n=vertices.length-(boundary.kind==='polyline'&&boundary.closed?0:1);
  for(let i=0;i<n;i++){
   if(++comparisons>CAD_DRAWING_EXTEND_MAX_COMPARISONS)fail('intersection comparison budget exceeded');yield;
   const a=vertices[i]!,b=vertices[(i+1)%vertices.length]!;if(onSegment(from,a,b))fail('the endpoint already lies on a boundary');
   if(curve){for(const p of circleLine(curve,a,b,true,false))candidate(p,boundary);continue;}
   const sideA=predicates.orientation(neighbour!,from,a),sideB=predicates.orientation(neighbour!,from,b),edge=sub(b,a),det=cross(vector!,edge);
   if(sideA===0&&sideB===0){const ta=dot(sub(a,from),unit!),tb=dot(sub(b,from),unit!);if(ta>0&&tb>0)candidate(ta<tb?a:b,boundary);continue;}
   if(sideA===0){candidate(a,boundary);continue;}if(sideB===0){candidate(b,boundary);continue;}if(sideA===sideB)continue;
   if(predicates.orientation([0,0],vector!,edge)===0)continue;
   if(!Number.isFinite(det)||Math.abs(det)<=EPS*32*length!*Math.hypot(...edge))fail('line intersection is nearly parallel and numerically uncertain');
   const offset=sub(a,from),t=cross(offset,edge)/det,u=cross(offset,vector!)/det;
   if(!Number.isFinite(t)||!Number.isFinite(u))fail('line intersection cannot be represented');
   if(u<0||u>1)continue;
   const p:Point=u===0?[...a]:u===1?[...b]:[from[0]+t*vector![0],from[1]+t*vector![1]];candidate(p,boundary);
  }
 }
 if(!best)fail('no reachable forward boundary intersection');
 const hit=best as {point:Point;distance:number;boundaryId:string;angle?:number;delta?:number};let next:CadDrawingEntity;
 if(curve){const sweepAngle=Math.sign(curve.sweepAngle)*(Math.abs(curve.sweepAngle)+hit.delta!);if(Math.abs(sweepAngle)<=Math.abs(curve.sweepAngle)||Math.abs(sweepAngle)>=TAU)fail('arc extension collapses or reaches a full circle');next={...curve,startAngle:endpoint==='start'?hit.angle!:curve.startAngle,sweepAngle};}
 else if(target.kind==='line')next={...target,...(endpoint==='start'?{start:hit.point}:{end:hit.point})};
 else{const path=target as Extract<CadDrawingEntity,{kind:'polyline'}>;next={...path,points:path.points.map((p,i)=>i===(endpoint==='start'?0:path.points.length-1)?hit.point:p)};}
 const result=cadValidateDrawingDocument({...document,entities:document.entities.map(e=>e.id===id?next:e)}),updated=result.entities.find(e=>e.id===id)!;
 const to:Point=updated.kind==='arc'?cadDrawingArcPoint(updated,endpoint==='start'?0:1):[...hit.point];
 if(equal(from,to)||!Number.isFinite(hit.distance)||hit.distance<=0)fail('positive extension cannot be represented');
 if(curve&&Math.hypot(to[0]-hit.point[0],to[1]-hit.point[1])>EPS*64*Math.max(1,curve.radius,...curve.center.map(Math.abs)))fail('arc endpoint loses intersection precision');
 return{document:result,entityId:id,endpoint,boundaryId:hit.boundaryId,addedLength:hit.distance,from,to};
}
export function cadDrawingExtend(document:CadDrawingDocument,options:CadDrawingExtendOptions):CadDrawingExtendResult{const task=calculate(document,options);for(;;){const next=task.next();if(next.done)return next.value;}}
export async function cadDrawingExtendAsync(document:CadDrawingDocument,options:CadDrawingExtendOptions,asyncOptions:CadDrawingExtendAsyncOptions={}):Promise<CadDrawingExtendResult>{
 const check=()=>{if(asyncOptions.signal?.aborted){const error=new Error('Extend was aborted');error.name='AbortError';throw error;}},schedule=asyncOptions.yieldTask??(()=>new Promise<void>(resolve=>setTimeout(resolve,0))),task=calculate(document,options);let first=true,start=performance.now();
 try{for(;;){check();const next=task.next();if(next.done){check();return next.value;}if(first||performance.now()-start>=8){first=false;await schedule();check();start=performance.now();}}}finally{task.return(undefined as never);}
}
