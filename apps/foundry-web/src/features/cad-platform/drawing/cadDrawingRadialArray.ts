import {cadCopyBlocks} from './cadDrawingBlocks';
import {cadDrawingSplineTransformFrame} from './cadDrawingSplineControls';
import {cadDrawingEllipseTransformFrame, cadDrawingEllipseWorldTransformFrame} from './cadDrawingEllipseTransform';
import {cadRegionFullCircleWorldSupport, cadRegionCircleWorldSupport} from '#shared/cad-region';
import {cadDrawingEllipseClosed} from './cadDrawingEllipse';
import {cadDrawingRegionWorldBounds,cadRegionWorldPoint} from './cadDrawingRegion';
import {cadDrawingLimits,cadValidateDrawingDocument,cadValidateDrawingEntity,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint as Point,type CadDrawingDimension} from './cadDrawingDocument';
import {cadDrawingEditableSelection} from './cadDrawingSelection';
import {cadDrawingBounds,cadDrawingDimensionGeometry,cadDrawingValidateAuxiliaryPoint} from './cadDrawingGeometry';
import {cadDrawingAngularDimensionGeometry} from './cadDrawingAngularDimension';
import {cadDrawingArcSweepDimensionGeometry} from './cadDrawingArcSweepDimension';
import {cadDrawingNormalizeAngle,cadDrawingArcBounds,type CadDrawingArcGeometry as Arc} from './cadDrawingArc';
import {cadDrawingPathEdge} from './cadDrawingPath';
import {cadDrawingArcRoundoffEnvelope,cadDrawingAdjacentArcSupportError,cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
export type CadDrawingRadialArrayOptions={count:number;center:Point;sweepAngle:number;rotateCopies?:boolean;allocateId:(kind:'entity'|'dimension',sourceId:string,instanceIndex:number)=>string};
export type CadDrawingRadialArrayResult={document:CadDrawingDocument;selectedIds:string[]};
export type CadDrawingRadialArrayAsyncOptions={signal?:AbortSignal;yieldTask?:()=>Promise<void>};
const TAU=2*Math.PI;
const fail=(message:string):never=>{throw Error('Cannot create radial array: '+message);};
const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const equal=(a:Point,b:Point)=>a[0]===b[0]&&a[1]===b[1];
const vertexCount=(entity:CadDrawingEntity)=>entity.kind==='spline'?entity.controlPoints.length:entity.kind==='region'?entity.loops.reduce((sum,loop)=>sum+loop.points.length,0):entity.kind==='polyline'||entity.kind==='path'?entity.points.length:entity.kind==='line'?2:1;
const referenceCount=(entity:CadDrawingEntity)=>(entity.sourceRef?1:0)+(entity.sourceRefs?.length??0);
function rotation(angle:number){
 let sine:number,cardinal:number|undefined;
 if(angle===0){sine=0;cardinal=0;}else if(angle===Math.PI/2){sine=1;cardinal=-1;}else if(angle===-Math.PI/2){sine=-1;cardinal=-1;}else if(Math.abs(angle)===Math.PI){sine=0;cardinal=-2;}else if(angle===3*Math.PI/2){sine=-1;cardinal=-1;}else if(angle===-3*Math.PI/2){sine=1;cardinal=-1;}else if(Math.abs(angle)===TAU){sine=0;cardinal=0;}else sine=Math.sin(angle);
 const half=Math.sin(angle/2),minusOne=(value:number)=>cardinal!==undefined?cardinal*value:-2*(half*value)*half;
 const delta=(point:Point,center:Point):Point=>{const x=point[0]-center[0],y=point[1]-center[1];return[minusOne(x)-sine*y,sine*x+minusOne(y)];};
 const vector=(point:readonly[number,number]):Point=>{
  const cosine=cardinal!==undefined?1+cardinal:Math.cos(angle);
  return [cosine*point[0]-sine*point[1],sine*point[0]+cosine*point[1]];
 };
 return{delta,vector,point:(point:Point,center:Point):Point=>{const d=delta(point,center);return[point[0]+d[0],point[1]+d[1]];}};
}
/** Booth minimum cyclic representation is linear even for repeated vertices. */
function* cyclic(tokens:readonly string[]):Generator<void,string,unknown>{const n=tokens.length;if(!n)return'[]';let a=0,b=1,k=0;while(a<n&&b<n&&k<n){const x=tokens[(a+k)%n]!,y=tokens[(b+k)%n]!;if(x===y)k++;else{if(x>y){a+=k+1;if(a===b)a++;}else{b+=k+1;if(a===b)b++;}k=0;}yield;}const start=Math.min(a,b),result:string[]=[];for(let i=0;i<n;i++){result.push(tokens[(start+i)%n]!);yield;}return JSON.stringify(result);}
function* geometryKey(entity:CadDrawingEntity):Generator<void,string,unknown>{
 if(entity.kind==='spline')return JSON.stringify(['spline',entity.frame,entity.degree,entity.knots,entity.controlPoints,entity.weights,entity.closed,entity.periodic]);
 if (entity.kind === 'ellipse') {
  if (cadDrawingEllipseClosed(entity)) return JSON.stringify(['ellipse-support', cadRegionCircleWorldSupport(entity.frame, entity.center, entity.radius)]);
  return JSON.stringify(['ellipse-interval', entity.frame, entity.center, entity.radius, entity.startAngle, entity.sweepAngle]);
 }
 if(entity.kind==='region'){
  if(entity.loops.every(loop=>loop.bulges.every(bulge=>bulge===0))){
   const keys:string[]=[];
   for(const loop of entity.loops){
    const points:string[]=[];
    for(const point of loop.points){
     points.push(JSON.stringify(cadRegionWorldPoint(entity.frame,point)));
     yield;
    }
    const a=yield* cyclic(points),b=yield* cyclic([...points].reverse());
    keys.push(a<=b?a:b);
   }
   return JSON.stringify(['region-lines',entity.hatchStyle,keys]);
  }
  const circles:string[]=[];
  let completeCircles=true;
  for(const loop of entity.loops){
   const key=cadRegionFullCircleWorldSupport(entity.frame,loop);
   if(key===null){completeCircles=false;break;}
   circles.push(key);
   yield;
  }
  if(completeCircles)return JSON.stringify(['region-conics',entity.hatchStyle,circles]);
  return JSON.stringify(['region',entity.frame,entity.loops,entity.hatchStyle]);
 }
 if(entity.kind==='point')return JSON.stringify(['point',entity.position]);
 if(entity.kind==='text')return JSON.stringify(['text',entity.anchor,entity.xAxis,entity.yAxis,entity.height,entity.text,entity.widthFactor,entity.horizontalAlign,entity.verticalAlign,entity.referenceWidth,entity.attachmentPoint]);
 if(entity.kind==='circle')return JSON.stringify(['circle',entity.center,entity.radius]);
 if(entity.kind==='arc')return JSON.stringify(['arc',entity.center,entity.radius,entity.startAngle,entity.sweepAngle]);
 if(entity.kind==='line'){const a=JSON.stringify(entity.start),b=JSON.stringify(entity.end);return JSON.stringify(['line',...(a<=b?[a,b]:[b,a])]);}
 const n=entity.points.length,forward:string[]=[],backward:string[]=[];
 for(let i=0;i<n;i++){forward.push(JSON.stringify([entity.points[i],entity.kind==='path'?(i<entity.bulges.length?entity.bulges[i]:null):0]));const j=n-1-i;backward.push(JSON.stringify([entity.points[j],entity.kind==='path'?(entity.closed?-entity.bulges[(j+n-1)%n]!:j>0?-entity.bulges[j-1]!:null):0]));yield;}
 const a=entity.closed?yield* cyclic(forward):JSON.stringify(forward),b=entity.closed?yield* cyclic(backward):JSON.stringify(backward);return JSON.stringify([entity.kind,entity.closed,a<=b?a:b]);
}
function* selectedBounds(entities:readonly CadDrawingEntity[]):Generator<void,{min:Point;max:Point},unknown>{
 const min:Point=[Infinity,Infinity],max:Point=[-Infinity,-Infinity],include=(p:Point)=>{for(const axis of [0,1] as const){min[axis]=Math.min(min[axis],p[axis]);max[axis]=Math.max(max[axis],p[axis]);}};
 for(const e of entities){if(e.kind==='spline'||e.kind==='point'||e.kind==='text'||e.kind==='region'||e.kind==='ellipse'){const bounds=e.kind==='region'?cadDrawingRegionWorldBounds(e):cadDrawingBounds([e])!;include([...bounds.min]);include([...bounds.max]);yield;}else if(e.kind==='path'){for(let i=0;i<e.bulges.length;i++){const edge=cadDrawingPathEdge(e,i);include(edge.start);include(edge.end);if(edge.arc){const bounds=cadDrawingArcBounds(edge.arc);include(bounds.min);include(bounds.max);}yield;}}else if(e.kind==='polyline'){for(const p of e.points){include(p);yield;}}else{if(e.kind==='line'){include(e.start);include(e.end);}else if(e.kind==='arc'){const bounds=cadDrawingArcBounds(e);include(bounds.min);include(bounds.max);}else{include([e.center[0]-e.radius,e.center[1]-e.radius]);include([e.center[0]+e.radius,e.center[1]+e.radius]);}yield;}}
 return{min,max};
}
type CircularPath={center:Point;radius:number;turns:number};
function* circularPath(entity:CadDrawingEntity):Generator<void,CircularPath|null,unknown>{
 if(entity.kind!=='path'||!entity.closed)return null;const edges:ReturnType<typeof cadDrawingPathEdge>[]=[];for(let i=0;i<entity.bulges.length;i++){if(entity.bulges[i]===0)return null;edges.push(cadDrawingPathEdge(entity,i));yield;}const first=edges[0]!.arc!,sign=Math.sign(first.sweepAngle);let total=0,correction=0,error=0,uncertain=false,ordinary=false;
 for(let i=0;i<edges.length;i++){const edge=edges[i]!,arc=edge.arc!;if(Math.sign(arc.sweepAngle)!==sign)return null;
  if(!equal(arc.center,first.center)||arc.radius!==first.radius){const previous=edges[(i+edges.length-1)%edges.length]!,cert=cadDrawingAdjacentArcSupportError(previous,edge),bound=cadDrawingArcRoundoffEnvelope([first,arc],[edges[0]!.start,edges[0]!.end,edge.start,edge.end]);
   if(!cert||distance(previous.arc!.center,arc.center)>cert.center||Math.abs(previous.arc!.radius-arc.radius)>cert.radius||!bound||distance(first.center,arc.center)>bound||Math.abs(first.radius-arc.radius)>bound){let spacing=0;for(const p of [first.center,arc.center,edges[0]!.start,edges[0]!.end,edge.start,edge.end])for(const v of p)spacing=Math.max(spacing,cadDrawingCoordinateUlp(v));const raw=2*Math.SQRT2*spacing+Number.EPSILON*16*Math.max(first.radius,arc.radius);if(distance(first.center,arc.center)<=raw&&Math.abs(first.radius-arc.radius)<=raw)uncertain=true;else ordinary=true;}
  }
  const next=total+arc.sweepAngle;correction+=Math.abs(total)>=Math.abs(arc.sweepAngle)?total-next+arc.sweepAngle:arc.sweepAngle-next+total;total=next;error+=4*cadDrawingCoordinateUlp(arc.sweepAngle);yield;
 }
 const sum=Math.abs(total+correction),turns=Math.round(sum/TAU);if(turns<1||Math.abs(sum-turns*TAU)>error+4*cadDrawingCoordinateUlp(sum)||ordinary)return null;if(uncertain)fail('a full circular path has numerically ambiguous circle supports');return{center:[...first.center],radius:first.radius,turns};
}
function transformed(entity:CadDrawingEntity,point:(point:Point)=>Point,angle:number):CadDrawingEntity{
 if(entity.kind==='region'||entity.kind==='ellipse'||entity.kind==='spline'){
  const turn=rotation(angle);
  const ordinary = {...entity.frame, anchor: point([...entity.frame.anchor]), xAxis: turn.vector(entity.frame.xAxis), yAxis: turn.vector(entity.frame.yAxis)};
  const frame = entity.kind === 'spline' ? cadDrawingSplineTransformFrame(entity,cadDrawingEllipseWorldTransformFrame(point,turn.vector),point) : entity.kind === 'ellipse'
   ? cadDrawingEllipseTransformFrame(entity, cadDrawingEllipseWorldTransformFrame(point, turn.vector), ordinary)
   : ordinary;
  return cadValidateDrawingEntity({...entity, frame});
 }
 if(entity.kind==='point')return cadValidateDrawingEntity({...entity,position:point(entity.position)});
 if(entity.kind==='text'){const turn=rotation(angle);return cadValidateDrawingEntity({...entity,anchor:point(entity.anchor),xAxis:turn.point(entity.xAxis,[0,0]),yAxis:turn.point(entity.yAxis,[0,0])});}
 return cadValidateDrawingEntity(entity.kind==='line'?{...entity,start:point(entity.start),end:point(entity.end)}:entity.kind==='polyline'||entity.kind==='path'?{...entity,points:entity.points.map(point)}:{...entity,center:point(entity.center),...(entity.kind==='arc'?{startAngle:cadDrawingNormalizeAngle(entity.startAngle+angle)}:{})});}
function* preservePathSupports(source:CadDrawingEntity,candidate:CadDrawingEntity,point:(p:Point)=>Point):Generator<void,void,unknown>{
 if(source.kind!=='path'||candidate.kind!=='path')return;for(let i=0;i<source.bulges.length;i++){if(source.bulges[i]!==0){const old=cadDrawingPathEdge(source,i),actual=cadDrawingPathEdge(candidate,i),expected:Arc={...old.arc!,center:point(old.arc!.center)},arc=actual.arc!,same=equal(expected.center,arc.center)&&expected.radius===arc.radius;if(!same){const bound=cadDrawingArcRoundoffEnvelope([expected,arc],[actual.start,actual.end]);if(!bound||distance(expected.center,arc.center)>bound||Math.abs(expected.radius-arc.radius)>bound)fail('an analytic path circle support cannot preserve its rigid placement within numeric precision');}}yield;}
}
function* calculate(input:CadDrawingDocument,entityIds:readonly string[],options:CadDrawingRadialArrayOptions):Generator<void,CadDrawingRadialArrayResult,unknown>{
 if(!options||!Number.isInteger(options.count)||options.count<2||options.count>10000||typeof options.allocateId!=='function'||!Number.isFinite(options.sweepAngle)||options.sweepAngle===0||Math.abs(options.sweepAngle)>TAU||options.rotateCopies!==undefined&&typeof options.rotateCopies!=='boolean')fail('count, signed nonzero sweep or rotate-copies option is invalid');
 const count=options.count,span=options.sweepAngle,rotate=options.rotateCopies??true,center=cadDrawingValidateAuxiliaryPoint(options.center),allocateId=options.allocateId;
 if(!Array.isArray(entityIds)||!entityIds.length||Array.from(entityIds).some(id=>typeof id!=='string'))fail('a complete nonempty editable selection is required');
 const ids=Array.from(entityIds),document=cadValidateDrawingDocument(input),selected=cadDrawingEditableSelection(document,ids),set=new Set(ids),dimensions=document.dimensions.filter(d=>set.has(d.entityId));
 const copies=count-1,vertices=document.entities.reduce((sum,e)=>sum+vertexCount(e),0),references=document.entities.reduce((sum,e)=>sum+referenceCount(e),0);
 if(document.entities.length+selected.length*copies>cadDrawingLimits.entities||vertices+selected.reduce((sum,e)=>sum+vertexCount(e),0)*copies>cadDrawingLimits.vertices||document.dimensions.length+dimensions.length*copies>cadDrawingLimits.dimensions||references+selected.reduce((sum,e)=>sum+referenceCount(e),0)*copies>cadDrawingLimits.sourceRefs)fail('drawing entity, vertex, dimension or source reference budget exceeded');
 const bounds=yield* selectedBounds(selected);const anchor:Point=[bounds.min[0]+(bounds.max[0]-bounds.min[0])/2,bounds.min[1]+(bounds.max[1]-bounds.min[1])/2],denominator=Math.abs(span)===TAU?count:count-1;
 const circles:Array<CircularPath|null>=[],seen:Array<Set<string>>=[];for(const entity of selected){const circle=yield* circularPath(entity);if(rotate&&circle&&entity.kind==='path'&&!equal(circle.center,center)){const edge=cadDrawingPathEdge(entity,0),bound=cadDrawingArcRoundoffEnvelope([edge.arc!],[edge.start,edge.end]);if(bound&&distance(circle.center,center)<=bound)fail('a circular path at the array centre cannot be distinguished from an unchanged instance');}circles.push(circle);seen.push(new Set([circle?JSON.stringify(['circular-path',circle.center,circle.radius,circle.turns]):yield* geometryKey(entity)]));yield;}
 const staged:CadDrawingEntity[][]=[];let previousAngle=0;
 for(let instance=1;instance<count;instance++){
  const angle=instance===denominator?span:span*(instance/denominator);if(!Number.isFinite(angle)||angle===0||angle===previousAngle)fail('distinct angular instances cannot be represented');previousAngle=angle;const r=rotation(angle),delta=rotate?null:r.delta(anchor,center);if(delta&&!delta.every(Number.isFinite))fail('group orbit displacement overflows');
  const point=rotate?(p:Point)=>r.point(p,center):(p:Point):Point=>[p[0]+delta![0],p[1]+delta![1]],group:CadDrawingEntity[]=[];
  for(let index=0;index<selected.length;index++){const source=selected[index]!,candidate=transformed(source,point,rotate?angle:0);yield* preservePathSupports(source,candidate,point);
   const circle=circles[index],signature=circle?JSON.stringify(['circular-path',point(circle.center),circle.radius,circle.turns]):yield* geometryKey(candidate);if(seen[index]!.has(signature))fail('a source instance is unchanged or exactly overlaps another angular instance');seen[index]!.add(signature);group.push(candidate);yield;
  }
  const targets=new Map(group.map(entity=>[entity.id,entity]));for(const dimension of dimensions){const local={...document,entities:[targets.get(dimension.entityId)!]};if(dimension.kind==='angle')cadDrawingAngularDimensionGeometry(local,dimension);else if(dimension.kind==='arc-sweep')cadDrawingArcSweepDimensionGeometry(targets.get(dimension.entityId)!,dimension);else cadDrawingDimensionGeometry(local,dimension);yield;}staged.push(group);
 }
 const blocks=document.blocks?.slice();
 const occupied=new Set([...document.entities.map(e=>e.id),...document.dimensions.map(d=>d.id)]),entities:CadDrawingEntity[]=[],newDimensions:CadDrawingDimension[]=[],selectedIds:string[]=[];
 const allocate=(kind:'entity'|'dimension',sourceId:string,instanceIndex:number)=>{const id=allocateId(kind,sourceId,instanceIndex);if(typeof id!=='string'||!id.trim()||id.length>128||/[\u0000-\u001f\u007f]/u.test(id)||occupied.has(id))fail('ID allocation is invalid or collides across entity/dimension identities');occupied.add(id);return id;};
 for(let instance=1;instance<count;instance++){const replacements=new Map<string,string>();for(const entity of staged[instance-1]!){const id=allocate('entity',entity.id,instance);replacements.set(entity.id,id);entities.push({...entity,id});selectedIds.push(id);yield;}if(blocks)blocks.push(...cadCopyBlocks(document.blocks,replacements));
  for(const dimension of dimensions){newDimensions.push({...dimension,id:allocate('dimension',dimension.id,instance),entityId:replacements.get(dimension.entityId)!});yield;}}
 return{document:cadValidateDrawingDocument({...document,...(blocks?{blocks}:{}),entities:[...document.entities,...entities],dimensions:[...document.dimensions,...newDimensions]}),selectedIds};
}
export function cadDrawingRadialArray(input:CadDrawingDocument,ids:readonly string[],options:CadDrawingRadialArrayOptions):CadDrawingRadialArrayResult{const task=calculate(input,ids,options);for(;;){const next=task.next();if(next.done)return next.value;}}
export async function cadDrawingRadialArrayAsync(input:CadDrawingDocument,ids:readonly string[],options:CadDrawingRadialArrayOptions,asyncOptions:CadDrawingRadialArrayAsyncOptions={}):Promise<CadDrawingRadialArrayResult>{
 const signal=asyncOptions.signal,schedule=asyncOptions.yieldTask??(()=>new Promise<void>(resolve=>setTimeout(resolve,0))),task=calculate(input,ids,options),check=()=>{if(signal?.aborted){const error=new Error('Radial array was aborted');error.name='AbortError';throw error;}};let first=true,start=performance.now();
 try{for(;;){check();const next=task.next();if(next.done){check();return next.value;}if(first||performance.now()-start>=8){first=false;await schedule();check();start=performance.now();}}}finally{task.return(undefined as never);}
}
