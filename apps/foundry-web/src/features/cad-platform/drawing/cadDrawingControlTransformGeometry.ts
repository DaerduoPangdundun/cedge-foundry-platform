import {cadDrawingBezierDependentControls,cadDrawingBezierNodes,cadDrawingBezierNodeForControl} from './cadDrawingBezier';
import {cadDrawingSplineControlPoints,cadDrawingSplineWithWorldControls,cadDrawingSplineTransformFrame,cadDrawingBezierEndpointControls} from './cadDrawingSplineControls';
import {CadRegionCurveError,cadRegionLocalPoint} from '#shared/cad-region';
import {cadDrawingEllipseTransformFrame,cadDrawingEllipseWorldTransformFrame} from './cadDrawingEllipseTransform';
import {cadDrawingEllipseClosed,cadDrawingEllipsePoint} from './cadDrawingEllipse';
import {cadDrawingRegionControlRanges,cadDrawingRegionWorldVertices,cadDrawingRegionWithWorldVertices,cadRegionWorldPoint,type CadDrawingRegionEntity} from './cadDrawingRegion';
import {cadDrawingControlTransformPoint} from './cadDrawingControlTransformPoint';
import {cadDrawingArcPoint,cadDrawingNormalizeAngle} from './cadDrawingArc';
import {cadDrawingArcRoundoffEnvelope,cadDrawingCoordinateUlp,CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR} from './cadDrawingArcPrecision';
import {cadDrawingProducerScalarMath as math,cadDrawingProducerCircleSupport} from './cadDrawingProducerPrecision';
import {cadDrawingValidatePoint,cadValidateDrawingEntity,type CadDrawingEntity,type CadDrawingPoint as Point} from './cadDrawingDocument';
import type {CadDrawingControlRef} from './cadDrawingControlSelection';
import type {CadDrawingControlTransformSpec as Spec} from './cadDrawingControlTransform';
type Ellipse=Extract<CadDrawingEntity,{kind:'ellipse'}>;
type Arc=Extract<CadDrawingEntity,{kind:'arc'}>;
const fail=():never=>{throw Error('Arc endpoint transform cannot be represented reliably at this precision. No geometry was changed.');};
const same=(a:Point,b:Point)=>a[0]===b[0]&&a[1]===b[1];
type RegionControls={frame:CadDrawingRegionEntity['frame'];loops:CadDrawingRegionEntity['loops'];points:Point[];loopIds:string[]};
const regionControlCache=new WeakMap<CadDrawingRegionEntity,RegionControls>();
function regionControls(entity:CadDrawingRegionEntity):RegionControls {
 const existing=regionControlCache.get(entity);
 if(existing?.frame===entity.frame&&existing.loops===entity.loops)return existing;
 const points=cadDrawingRegionWorldVertices(entity),loopIds:string[]=[];
 for(const range of cadDrawingRegionControlRanges(entity))for(let index=range.start;index<range.end;index++)loopIds[index]=range.loopId;
 const result={frame:entity.frame,loops:entity.loops,points,loopIds};
 if(Object.isFrozen(entity.frame)&&Object.isFrozen(entity.loops))regionControlCache.set(entity,result);
 return result;
}
function wholeAffineControlTransform(entity:CadDrawingRegionEntity|Ellipse|Extract<CadDrawingEntity,{kind:'spline'}>,pivot:Point,spec:Spec):CadDrawingEntity {
 if(spec.mode!=='translate'&&spec.pivot.mode==='individual')return entity;
 let xAxis:Point=[1,0],yAxis:Point=[0,1],origin:Point=[...pivot],anchor:Point=[...pivot];
 if(spec.mode==='translate'){
  origin=[0,0];anchor=[spec.axis==='y'?0:spec.delta[0],spec.axis==='x'?0:spec.delta[1]];
 }else if(spec.mode==='rotate'){
  const cosine=Math.cos(spec.radians),sine=Math.sin(spec.radians);
  xAxis=[cosine,sine];yAxis=[-sine,cosine];
 }else{
  xAxis=[spec.axis==='y'?1:spec.factor,0];yAxis=[0,spec.axis==='x'?1:spec.factor];
 }
 const frame={origin,anchor,xAxis,yAxis},vectorFrame={...frame,origin:[0,0] as Point,anchor:[0,0] as Point};
 if(entity.kind==='spline')return cadValidateDrawingEntity({...entity,frame:cadDrawingSplineTransformFrame(entity,frame,point=>cadDrawingControlTransformPoint(point,pivot,spec))});
 if(entity.kind==='ellipse'){
  const point=(source:Point)=>cadDrawingControlTransformPoint(source,pivot,spec);
  const vector=(source:readonly[number,number]):Point=>spec.mode==='translate'?[...source]:[...cadRegionWorldPoint(vectorFrame,source)];
  const ordinaryFrame={...entity.frame,anchor:point([...entity.frame.anchor]),xAxis:vector(entity.frame.xAxis),yAxis:vector(entity.frame.yAxis)};
  const world=cadDrawingEllipseWorldTransformFrame(point,vector,pivot);
  return cadValidateDrawingEntity({...entity,frame:cadDrawingEllipseTransformFrame(entity,world,ordinaryFrame)});
 }
 return cadValidateDrawingEntity({...entity,frame:{...entity.frame,
  anchor:cadRegionWorldPoint(frame,entity.frame.anchor),
  xAxis:spec.mode==='translate'?entity.frame.xAxis:cadRegionWorldPoint(vectorFrame,entity.frame.xAxis),
  yAxis:spec.mode==='translate'?entity.frame.yAxis:cadRegionWorldPoint(vectorFrame,entity.frame.yAxis)
 }});
}
function partialRegionTransform(entity:CadDrawingRegionEntity,updates:ReadonlyMap<number,Point>):CadDrawingEntity {
 const source=regionControls(entity).points;
 const result=cadDrawingRegionWithWorldVertices(entity,source.map((point,index)=>updates.get(index)??point));
 const actual=regionControls(result).points;
 for(const [index,target] of updates)if(!same(source[index]!,target)&&same(actual[index]!,source[index]!))throw Error('Region control displacement cannot be represented in its local frame');
 return result;
}

/** Actual stored vertex or analytic endpoint; no display tessellation. */
export function cadDrawingControlTransformControlPoint(entity:CadDrawingEntity,ref:CadDrawingControlRef):Point {
 if(!ref||typeof ref!=='object'||ref.entityId!==entity.id)throw Error('Control reference belongs to another entity');
 if(ref.kind==='arc-endpoint'){
  if((entity.kind!=='arc'&&(entity.kind!=='ellipse'||cadDrawingEllipseClosed(entity)))||entity.kind==='ellipse'&&(!['entityId','kind','endpoint'].every(field=>Object.hasOwn(ref,field))||Array.isArray(ref))||Object.keys(ref).some(key=>!['entityId','kind','endpoint'].includes(key))||ref.endpoint!=='start'&&ref.endpoint!=='end')throw Error('Invalid analytic arc endpoint control');
  return cadDrawingValidatePoint(entity.kind==='ellipse'?cadDrawingEllipsePoint(entity,ref.endpoint==='start'?0:1):cadDrawingArcPoint(entity,ref.endpoint==='start'?0:1));
 }
 if(entity.kind==='spline'){if(ref.kind!=='vertex'||Object.keys(ref).some(key=>!['entityId','kind','index'].includes(key))||!Number.isSafeInteger(ref.index)||ref.index<0||ref.index>=entity.controlPoints.length)throw Error('Invalid spline control index');return [...cadRegionWorldPoint(entity.frame,entity.controlPoints[ref.index]!)];}
 if(entity.kind==='region'){
  if(ref.kind!=='vertex'||!Object.hasOwn(ref,'loopId')||Object.keys(ref).some(key=>!['entityId','kind','index','loopId'].includes(key)))throw Error('Invalid region vertex control loop fields');
  const controls=regionControls(entity);
  if(!Number.isSafeInteger(ref.index)||ref.index<0||ref.index>=controls.points.length||ref.loopId!==controls.loopIds[ref.index])throw Error('Region control loop or vertex identity changed');
  return cadDrawingValidatePoint(controls.points[ref.index]);
 }
 if(ref.kind!=='vertex'||Object.keys(ref).some(key=>!['entityId','kind','index','loopId'].includes(key))||Object.hasOwn(ref,'loopId')||ref.loopId!==undefined||entity.kind!=='point'&&entity.kind!=='line'&&entity.kind!=='polyline'&&entity.kind!=='path')throw Error('Invalid persistent vertex control');
 const points=entity.kind==='point'?[entity.position]:entity.kind==='line'?[entity.start,entity.end]:entity.points;
 if(!Number.isInteger(ref.index)||ref.index<0||ref.index>=points.length||!Object.hasOwn(points,ref.index))throw Error('Invalid persistent vertex index');
 return cadDrawingValidatePoint(points[ref.index]);
}
function fixedSweepSupport(start:Point,end:Point,sweep:number,failure:()=>never=fail){
 const {base,sub,add,div,neg,tangent,good}=math,absolute=Math.abs(sweep);
 // 2PI = received double high + low +/- one low ULP. The low split
 // encloses the true residual; no cancellation near PI/2 enters tangent.
 const low=2.4492935982947064e-16;
 const quarter=absolute>Math.PI?div(add(sub(base(Math.PI*2),base(absolute)),base(low,cadDrawingCoordinateUlp(low))),base(4)):div(base(absolute),base(4));
 let bulge=absolute>Math.PI?div(base(1),tangent(quarter)):tangent(quarter);if(sweep<0)bulge=neg(bulge);
 if(!good(bulge)||bulge.value===0||same(start,end))failure();
 const support=cadDrawingProducerCircleSupport({point:start,errors:[0,0]},{point:end,errors:[0,0]},bulge);
 if(![support.x,support.y,support.radius].every(good))failure();
 const cap=CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR*Math.min(support.radius.value,support.radius.value*absolute);
 if(!Number.isFinite(cap)||math.upperSum(support.x.error,support.y.error,support.radius.error)>cap)failure();
 return support;
}
function exactSum(a:number,b:number,result:number):boolean{const sum=a+b,z=sum-a,error=(a-(sum-z))+(b-z);return Number.isFinite(sum)&&Number.isFinite(error)&&sum===result&&error===0;}
function exactScaled(value:number,pivot:number,factor:number,result:number):boolean{const delta=value-pivot,scaled=delta*factor,expected=pivot+scaled;return exactSum(value,-pivot,delta)&&Number.isFinite(scaled)&&scaled/factor===delta&&exactSum(pivot,scaled,expected)&&expected===result;}
function exactSimilarity(source:Arc,next:Arc,pivot:Point,spec:Spec):boolean{
 if(spec.mode==='translate'){const x=spec.axis==='y'?0:spec.delta[0],y=spec.axis==='x'?0:spec.delta[1];return exactSum(source.center[0],x,next.center[0])&&exactSum(source.center[1],y,next.center[1])&&next.radius===source.radius&&next.startAngle===source.startAngle;}
 if(spec.mode!=='scale'||spec.axis!==null||!(spec.factor>0)||2**Math.log2(spec.factor)!==spec.factor||!Number.isInteger(Math.log2(spec.factor)))return false;
 return next.radius/spec.factor===source.radius&&next.startAngle===source.startAngle&&[0,1].every(axis=>exactScaled(source.center[axis]!,pivot[axis]!,spec.factor,next.center[axis]!));
}
function certifyEndpoints(source:Arc,next:Arc,targets:readonly Point[],original:readonly Point[],selected:ReadonlySet<string>,exactConstruction:boolean){
 const actual=[cadDrawingArcPoint(next,0),cadDrawingArcPoint(next,1)];
 for(let i=0;i<2;i++){
  if(selected.has(i===0?'start':'end')&&!same(targets[i]!,original[i]!)&&same(actual[i]!,original[i]!))fail();
 }
 if(JSON.stringify([source.center,source.radius,source.startAngle,source.sweepAngle])===JSON.stringify([next.center,next.radius,next.startAngle,next.sweepAngle]))fail();
 // Exact parameter-level positive binary scaling / translation and exact
 // actual endpoints require no nonzero roundoff envelope or widened cap.
 if(exactConstruction&&actual.every((point,index)=>same(point,targets[index]!)))return;
 const envelope=cadDrawingArcRoundoffEnvelope([next],targets);if(!(envelope>0))fail();
 for(let i=0;i<2;i++)if(Math.hypot(actual[i]![0]-targets[i]![0],actual[i]![1]-targets[i]![1])>envelope)fail();
}
function ellipsePrecisionFailure():never {
 throw new CadRegionCurveError('numeric_range','Ellipse endpoint transform is outside the certified numerical range. No geometry was changed.');
}
function certifyEllipseEndpoints(source:Ellipse,next:Ellipse,targets:readonly Point[],original:readonly Point[],selected:ReadonlySet<string>):void {
 if(next.sweepAngle!==source.sweepAngle)ellipsePrecisionFailure();
 const actual=[cadDrawingEllipsePoint(next,0),cadDrawingEllipsePoint(next,1)];
 for(let index=0;index<2;index++)if(selected.has(index===0?'start':'end')&&!same(targets[index]!,original[index]!)&&same(actual[index]!,original[index]!))ellipsePrecisionFailure();
 const unchangedSupport=next.center[0]===source.center[0]&&next.center[1]===source.center[1]&&next.radius===source.radius&&next.startAngle===source.startAngle;
 if(unchangedSupport&&actual.every((point,index)=>same(point,targets[index]!)))return;
 const localTargets=targets.map(target=>[...cadRegionLocalPoint(next.frame,target)] as Point);
 const localArc={center:[...next.center] as Point,radius:next.radius,startAngle:next.startAngle,sweepAngle:next.sweepAngle};
 const localEnvelope=cadDrawingArcRoundoffEnvelope([localArc],localTargets);
 if(!(localEnvelope>0))ellipsePrecisionFailure();
 const scale=Math.max(...next.frame.xAxis.map(Math.abs),...next.frame.yAxis.map(Math.abs));
 if(!(scale>0)||!Number.isFinite(scale))ellipsePrecisionFailure();
 const a=math.div(math.base(next.frame.xAxis[0]),math.base(scale)),b=math.div(math.base(next.frame.xAxis[1]),math.base(scale));
 const c=math.div(math.base(next.frame.yAxis[0]),math.base(scale)),d=math.div(math.base(next.frame.yAxis[1]),math.base(scale));
 const determinant=math.sub(math.mul(a,d),math.mul(b,c));
 const norm=math.hypot(math.hypot(a,b),math.hypot(c,d));
 if(!math.good(determinant)||!math.good(norm))ellipsePrecisionFailure();
 const determinantGap=Math.abs(determinant.value)-determinant.error;
 const determinantLower=determinantGap-cadDrawingCoordinateUlp(determinantGap);
 const normUpper=math.upperSum(norm.value,norm.error);
 if(!(determinantLower>0)||!(normUpper>0)||!Number.isFinite(normUpper))ellipsePrecisionFailure();
 const scaledRadius=math.mul(math.base(next.radius),math.base(scale));
 const minor=math.div(math.mul(scaledRadius,math.base(determinantLower)),math.base(normUpper));
 if(!math.good(scaledRadius)||!math.good(minor))ellipsePrecisionFailure();
 const minorGap=minor.value-minor.error,minorLower=minorGap-cadDrawingCoordinateUlp(minorGap);
 const cap=CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR*Math.min(minorLower,minorLower*Math.abs(next.sweepAngle));
 let spacing=0;for(const point of [...targets,...actual])for(const coordinate of point)spacing=Math.max(spacing,cadDrawingCoordinateUlp(coordinate));
 const worldMajor=math.upperProduct(math.upperSum(scaledRadius.value,scaledRadius.error),normUpper);
 const envelope=math.upperSum(math.upperProduct(math.upperProduct(localEnvelope,scale),normUpper),math.upperProduct(2*Math.SQRT2,spacing),math.upperProduct(Number.EPSILON*16,worldMajor));
 if(!(cap>0)||!Number.isFinite(cap)||!Number.isFinite(envelope)||envelope>cap)ellipsePrecisionFailure();
 for(let index=0;index<2;index++)if(Math.hypot(actual[index]![0]-targets[index]![0],actual[index]![1]-targets[index]![1])>envelope)ellipsePrecisionFailure();
}
function partialEllipseTransform(entity:Ellipse,targets:readonly Point[],original:readonly Point[],selected:ReadonlySet<string>):CadDrawingEntity {
 if(targets.every((point,index)=>same(point,original[index]!)))return entity;
 const local=targets.map(target=>[...cadRegionLocalPoint(entity.frame,target)] as Point);
 const support=fixedSweepSupport(local[0]!,local[1]!,entity.sweepAngle,ellipsePrecisionFailure);
 const center:Point=[support.x.value,support.y.value];
 const startAngle=cadDrawingNormalizeAngle(Math.atan2(local[0]![1]-center[1],local[0]![0]-center[0]));
 const next=cadValidateDrawingEntity({...entity,center,radius:support.radius.value,startAngle}) as Ellipse;
 certifyEllipseEndpoints(entity,next,targets,original,selected);
 return next;
}
/** Entity-local preview/commit producer. ARC endpoint editing retains its signed
 * sweep. Whole-region and two-endpoint ellipse selections update the affine
 * frame. Partial ellipse controls reconstruct certified local circular support.
 * Partial region controls retain local bulges and pass topology admission.
 * Caller owns full-document admission, permissions, cohort and history CAS. */
export function cadDrawingControlTransformGeometry(entity:CadDrawingEntity,selectedRefs:readonly CadDrawingControlRef[],pivot:Point,spec:Spec):CadDrawingEntity {
 if(!Array.isArray(selectedRefs))throw Error('Selected controls must be a dense array');if(!selectedRefs.length)return entity;
 const points:Point[]=[],seen=new Set<string>();
 for(let i=0;i<selectedRefs.length;i++){if(!Object.hasOwn(selectedRefs,i))throw Error('Selected controls must be dense');const ref=selectedRefs[i]!,point=cadDrawingControlTransformControlPoint(entity,ref),key=ref.kind==='arc-endpoint'?`arc:${ref.endpoint}`:`vertex:${ref.index}`;if(seen.has(key))throw Error('Selected controls must be distinct');seen.add(key);points.push(point);}
 if(entity.kind==='ellipse'){
  const selected=new Set(selectedRefs.map(ref=>(ref as Extract<CadDrawingControlRef,{kind:'arc-endpoint'}>).endpoint));
  const original=[cadDrawingEllipsePoint(entity,0),cadDrawingEllipsePoint(entity,1)];
  const targets=original.map((point,index)=>selected.has(index===0?'start':'end')?cadDrawingValidatePoint(cadDrawingControlTransformPoint(point,pivot,spec)):point);
  if(selected.size===2){
   const next=wholeAffineControlTransform(entity,pivot,spec) as Ellipse;
   if(JSON.stringify(next)===JSON.stringify(entity))return entity;
   certifyEllipseEndpoints(entity,next,targets,original,selected);
   return next;
  }
  return partialEllipseTransform(entity,targets,original,selected);
 }
 if(entity.kind==='spline'){
  const original=cadDrawingSplineControlPoints(entity),updates=new Map<number,Point>();
  const indices=selectedRefs.map(ref=>{if(ref.kind!=='vertex')throw Error('Expected spline control');return ref.index;});
  const nodes=spec.bezierNodes?cadDrawingBezierNodes(entity):null;
  const affected=nodes?cadDrawingBezierDependentControls(entity,indices):indices;
  const individual=!!nodes&&spec.pivot.mode==='individual'&&spec.mode!=='translate';
  const operation=individual?{...spec,pivot:{...spec.pivot,mode:'geometry' as const}}:spec;
  for(const index of affected){
   const center=individual?original[cadDrawingBezierNodeForControl(nodes!,index).anchor]!:pivot;
   updates.set(index,cadDrawingValidatePoint(cadDrawingControlTransformPoint(original[index]!,center,operation)));
  }
  if([...updates].every(([index,target])=>same(target,original[index]!)))return entity;
  if(updates.size===entity.controlPoints.length&&!individual)return wholeAffineControlTransform(entity,pivot,spec);
  const hiddenUpdates=new Map<string,Point>();
  if(nodes)for(const control of cadDrawingBezierEndpointControls(entity)){
   const node=nodes[control.nodeIndex]!;
   if(!indices.includes(node.anchor)&&!(node.duplicateAnchor!==undefined&&indices.includes(node.duplicateAnchor)))continue;
   const center=individual?original[node.anchor]!:pivot;
   hiddenUpdates.set(`${node.index}:${control.side}`,cadDrawingControlTransformPoint(control.point,center,operation));
  }
  return cadDrawingSplineWithWorldControls(entity,updates,{indices,nodes:!!nodes,hiddenUpdates});
 }
 if(entity.kind==='region'){
  const updates=new Map<number,Point>();let changed=false;
  for(let index=0;index<selectedRefs.length;index++){
   const ref=selectedRefs[index]!;
   if(ref.kind!=='vertex')throw Error('Expected a region vertex');
   const target=cadDrawingValidatePoint(cadDrawingControlTransformPoint(points[index]!,pivot,spec));
   updates.set(ref.index,target);changed||=!same(target,points[index]!);
  }
  if(!changed)return entity;
  return updates.size===regionControls(entity).points.length?wholeAffineControlTransform(entity,pivot,spec):partialRegionTransform(entity,updates);
 }
 if(entity.kind!=='arc'){
  const updates=new Map<number,Point>();let changed=false;for(let i=0;i<selectedRefs.length;i++){const ref=selectedRefs[i]!;if(ref.kind!=='vertex')throw Error('Expected persistent vertex');const target=cadDrawingValidatePoint(cadDrawingControlTransformPoint(points[i]!,pivot,spec));updates.set(ref.index,target);if(!same(target,points[i]!))changed=true;}
  if(!changed)return entity;
  const original=entity.kind==='point'?[entity.position]:entity.kind==='line'?[entity.start,entity.end]:entity.kind==='polyline'||entity.kind==='path'?entity.points:[];
  const moved=original.map((point,index)=>updates.get(index)??point);
  return cadValidateDrawingEntity(entity.kind==='point'?{...entity,position:moved[0]!}:entity.kind==='line'?{...entity,start:moved[0]!,end:moved[1]!}:{...entity,points:moved});
 }
 const original=[cadDrawingArcPoint(entity,0),cadDrawingArcPoint(entity,1)],selected=new Set(selectedRefs.map(ref=>(ref as Extract<CadDrawingControlRef,{kind:'arc-endpoint'}>).endpoint));
 const targets=original.map((point,index)=>selected.has(index===0?'start':'end')?cadDrawingValidatePoint(cadDrawingControlTransformPoint(point,pivot,spec)):point);
 if(targets.every((point,index)=>same(point,original[index]!)))return entity;
 let next:Arc;
 if(selected.size===2&&(spec.mode==='translate'||spec.mode==='rotate'||spec.mode==='scale'&&spec.axis===null)){
  const center=cadDrawingControlTransformPoint(entity.center,pivot,spec);let radius=entity.radius,startAngle=entity.startAngle;
  if(spec.mode==='rotate'){const unit=cadDrawingControlTransformPoint([Math.cos(entity.startAngle),Math.sin(entity.startAngle)],[0,0],spec);startAngle=cadDrawingNormalizeAngle(Math.atan2(unit[1],unit[0]));}
  else if(spec.mode==='scale'){radius*=Math.abs(spec.factor);if(spec.factor<0)startAngle=cadDrawingNormalizeAngle(Math.atan2(-Math.sin(entity.startAngle),-Math.cos(entity.startAngle)));}
  next={...entity,center,radius,startAngle};
 }else{
  const support=fixedSweepSupport(targets[0]!,targets[1]!,entity.sweepAngle),center:Point=[support.x.value,support.y.value];
  next={...entity,center,radius:support.radius.value,startAngle:cadDrawingNormalizeAngle(Math.atan2(targets[0]![1]-center[1],targets[0]![0]-center[0]))};
 }
 next=cadValidateDrawingEntity(next) as Arc;certifyEndpoints(entity,next,targets,original,selected,selected.size===2&&exactSimilarity(entity,next,pivot,spec));return next;
}


/** Structural subset of the influence prototype's targets. Extra diagnostics
 * (distance/reachable) carry no geometry authority and are not consumed here. */
export type CadDrawingWeightedControlTarget={ref:CadDrawingControlRef;point:Point;weight:number;target:Point};
function weightedControlSpec(spec:Spec,weight:number):Spec{
 if(weight===1)return spec;
 if(spec.mode==='translate')return {...spec,delta:[spec.delta[0]*weight,spec.delta[1]*weight]};
 if(spec.mode==='rotate')return {...spec,radians:spec.radians*weight};
 return {...spec,factor:1+(spec.factor-1)*weight};
}
/** Shared target arithmetic for influence, per-pointer preview and producer.
 * Admission of the transform and pivot belongs to the caller. Keep the scale
 * expression only for partial weights; full strength preserves the original spec. */
export function cadDrawingControlTransformWeightedPoint(point:Point,pivot:Point,spec:Spec,weight:number):Point{
 if(!Number.isFinite(weight)||weight<0||weight>1)throw Error('Influence weight must be finite in [0,1]');
 const original=cadDrawingValidatePoint(point);
 return weight===0?[...original]:cadDrawingValidatePoint(cadDrawingControlTransformPoint(original,pivot,weightedControlSpec(spec,weight)));
}
/** Entity-local proportional preview/producer. Does not grant edit authority,
 * determine influence or write history. The caller must fresh-plan the complete
 * editable cohort before committing. Original selected controls can be stationary
 * at the pivot while positive-weight neighbours legitimately change geometry. */
export function cadDrawingControlTransformWeightedGeometry(entity:CadDrawingEntity,targets:readonly CadDrawingWeightedControlTarget[],pivot:Point,spec:Spec,selectedRefs:readonly CadDrawingControlRef[]=[]):CadDrawingEntity{
 if(!Array.isArray(targets)||targets.length>120000)throw Error('Weighted targets must be a bounded dense array');
 if(!Array.isArray(pivot)||pivot.length!==2||![0,1].every(i=>Object.hasOwn(pivot,i)&&Number.isFinite(pivot[i])))throw Error('Expected a finite auxiliary pivot');
 const seen=new Set<string>(),updates=new Map<number,Point>(),arcTargets=new Map<'start'|'end',CadDrawingWeightedControlTarget>();let changed=false;
 for(let i=0;i<targets.length;i++){
  if(!Object.hasOwn(targets,i))throw Error('Weighted targets must be dense');const item=targets[i]!;
  if(!item||typeof item!=='object'||!Number.isFinite(item.weight)||item.weight<0||item.weight>1)throw Error('Influence weight must be finite in [0,1]');
  const original=cadDrawingControlTransformControlPoint(entity,item.ref),received=cadDrawingValidatePoint(item.point),target=cadDrawingValidatePoint(item.target);
  if(!same(received,original))throw Error('Weighted target belongs to stale source geometry');
  const key=item.ref.kind==='vertex'?`vertex:${item.ref.index}`:`arc:${item.ref.endpoint}`;if(seen.has(key))throw Error('Weighted controls must be distinct');seen.add(key);
  const expected=cadDrawingControlTransformWeightedPoint(original,pivot,spec,item.weight);
  if(!same(target,expected))throw Error('Weighted target differs from its original control, weight and transform');
  if(!same(target,original))changed=true;
  if(item.ref.kind==='vertex')updates.set(item.ref.index,[...target]);else arcTargets.set(item.ref.endpoint,{...item,point:[...original],target:[...target]});
 }
 if(!changed)return entity;
 if(entity.kind==='ellipse'){
  const start=arcTargets.get('start'),end=arcTargets.get('end');
  if(start&&end&&start.weight===end.weight)return cadDrawingControlTransformGeometry(entity,[start.ref,end.ref],pivot,weightedControlSpec(spec,start.weight));
  const original=[cadDrawingEllipsePoint(entity,0),cadDrawingEllipsePoint(entity,1)],wanted=[start?.target??original[0]!,end?.target??original[1]!];
  const active=new Set<string>();if(start&&start.weight>0)active.add('start');if(end&&end.weight>0)active.add('end');
  return partialEllipseTransform(entity,wanted,original,active);
 }
 if(entity.kind==='spline'){
  const nodes=spec.bezierNodes?cadDrawingBezierNodes(entity):null;
  if(nodes){
   const affected=cadDrawingBezierDependentControls(entity,selectedRefs.map(ref=>{if(ref.kind!=='vertex')throw Error('Expected spline control');return ref.index;}));
   const original=cadDrawingSplineControlPoints(entity),individual=spec.pivot.mode==='individual'&&spec.mode!=='translate';
   const operation=individual?{...spec,pivot:{...spec.pivot,mode:'geometry' as const}}:spec;
   for(const index of affected){const center=individual?original[cadDrawingBezierNodeForControl(nodes,index).anchor]!:pivot;updates.set(index,cadDrawingControlTransformPoint(original[index]!,center,operation));}
   if(affected.length===entity.controlPoints.length&&!individual)return wholeAffineControlTransform(entity,pivot,spec);
   const hiddenUpdates=new Map<string,Point>(),indices=selectedRefs.map(ref=>{if(ref.kind!=='vertex')throw Error('Expected spline control');return ref.index;});
   for(const control of cadDrawingBezierEndpointControls(entity)){
    const node=nodes[control.nodeIndex]!,selected=indices.includes(node.anchor)||node.duplicateAnchor!==undefined&&indices.includes(node.duplicateAnchor);
    const weighted=targets.find(target=>target.ref.kind==='vertex'&&target.ref.index===node.anchor);
    if(!selected&&!weighted)continue;
    const target=selected?cadDrawingControlTransformPoint(control.point,individual?original[node.anchor]!:pivot,operation):cadDrawingControlTransformWeightedPoint(control.point,pivot,spec,weighted!.weight);
    hiddenUpdates.set(`${node.index}:${control.side}`,target);
   }
   return cadDrawingSplineWithWorldControls(entity,updates,{indices,nodes:true,hiddenUpdates});
  }
  const first=targets[0]!;
  if(updates.size===entity.controlPoints.length&&targets.every(target=>target.weight===first.weight))return wholeAffineControlTransform(entity,pivot,weightedControlSpec(spec,first.weight));
  return cadDrawingSplineWithWorldControls(entity,updates);
 }
 if(entity.kind==='region'){
  const first=targets[0]!;
  if(updates.size===regionControls(entity).points.length&&targets.every(target=>target.weight===first.weight))return wholeAffineControlTransform(entity,pivot,weightedControlSpec(spec,first.weight));
  return partialRegionTransform(entity,updates);
 }
 if(entity.kind!=='arc'){
  const original=entity.kind==='point'?[entity.position]:entity.kind==='line'?[entity.start,entity.end]:entity.kind==='polyline'||entity.kind==='path'?entity.points:[];
  const moved=original.map((point,index)=>updates.get(index)??point);
  return cadValidateDrawingEntity(entity.kind==='point'?{...entity,position:moved[0]!}:entity.kind==='line'?{...entity,start:moved[0]!,end:moved[1]!}:{...entity,points:moved});
 }
 const start=arcTargets.get('start'),end=arcTargets.get('end');
 // A common effective transform is an actual similarity only when both weights
 // match. Unequal endpoint weights must reconstruct the fixed signed sweep.
 if(start&&end&&start.weight===end.weight)return cadDrawingControlTransformGeometry(entity,[start.ref,end.ref],pivot,weightedControlSpec(spec,start.weight));
 const original=[cadDrawingArcPoint(entity,0),cadDrawingArcPoint(entity,1)],wanted=[start?.target??original[0]!,end?.target??original[1]!];
 const support=fixedSweepSupport(wanted[0]!,wanted[1]!,entity.sweepAngle),center:Point=[support.x.value,support.y.value];
 const next=cadValidateDrawingEntity({...entity,center,radius:support.radius.value,startAngle:cadDrawingNormalizeAngle(Math.atan2(wanted[0]![1]-center[1],wanted[0]![0]-center[0]))}) as Arc;
 const active=new Set<string>();if(start&&start.weight>0)active.add('start');if(end&&end.weight>0)active.add('end');
 certifyEndpoints(entity,next,wanted,original,active,false);return next;
}
