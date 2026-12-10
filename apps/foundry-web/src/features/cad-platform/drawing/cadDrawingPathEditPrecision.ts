import {cadDrawingProducerScalarMath as math,cadDrawingProducerCircleSupport,type CadDrawingProducerScalar as Scalar,type CadDrawingProducerPointReceipt as Receipt} from './cadDrawingProducerPrecision';
import {cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
import {cadDrawingArcFromBulge,cadDrawingPathEdge} from './cadDrawingPath';
import {cadDrawingNormalizeAngle,type CadDrawingArcGeometry as Arc} from './cadDrawingArc';
import type {CadDrawingEntity,CadDrawingPoint as Point} from './cadDrawingDocument';
import type {CadDrawingPathShape} from './cadDrawingGeometry';
const {base,add,sub,mul,div,neg,trig,tangent,hypot,upperSum,up,good}=math;
function fail():never{throw Error('Path edit cannot certify the original analytic curve at this precision. No geometry was changed.');}
const pi=()=>base(Math.PI,cadDrawingCoordinateUlp(Math.PI));
const upperAbs=(value:Scalar)=>upperSum(up(Math.abs(value.value)),value.error);
/** Reduce only the reference evaluation; the actual endpoint still uses the
 * original Math.sin/cos expression. PI uncertainty and reduction roundoff are
 * propagated. No libm accuracy assumption or geometry tolerance is introduced. */
function trigAny(angle:Scalar,cosine=false):Scalar{
 const quadrant=Math.round(angle.value/(Math.PI/2));if(!Number.isSafeInteger(quadrant)||Math.abs(quadrant)>16)return base(NaN,Infinity);
 const reduced=sub(angle,mul(div(pi(),base(2)),base(quadrant))),q=(quadrant%4+4)%4,useCos=cosine?q%2===0:q%2!==0;
 let reference=trig(reduced,useCos);if((cosine?[1,-1,-1,1]:[1,1,-1,-1])[q]===-1)reference=neg(reference);
 const value=cosine?Math.cos(angle.value):Math.sin(angle.value);return base(value,upperSum(up(Math.abs(value-reference.value)),reference.error));
}
function phaseError(expected:Scalar,actual:number):number{
 const turns=Math.round((expected.value-actual)/(2*Math.PI));if(!Number.isSafeInteger(turns)||Math.abs(turns)>4)return Infinity;
 const expanded=add(base(actual),mul(pi(),base(2*turns)));return upperAbs(sub(expected,expanded));
}
const exact=(point:Point):Receipt=>({point:[...point],errors:[0,0]});
function supportMatches(support:ReturnType<typeof cadDrawingProducerCircleSupport>,arc:Arc){return support.x.value===arc.center[0]&&support.y.value===arc.center[1]&&support.radius.value===arc.radius;}
function certify(source:Arc,target:Arc,targetSupport:ReturnType<typeof cadDrawingProducerCircleSupport>,expectedStart:Scalar,expectedSweep:Scalar,sourceSupport?:ReturnType<typeof cadDrawingProducerCircleSupport>){
 const old=sourceSupport??{x:base(source.center[0]),y:base(source.center[1]),radius:base(source.radius)};
 if(!supportMatches(old,source)||!supportMatches(targetSupport,target)||![old.x,old.y,old.radius,targetSupport.x,targetSupport.y,targetSupport.radius,expectedStart,expectedSweep].every(good))fail();
 const norm=hypot(base(upperSum(old.x.error,targetSupport.x.error)),base(upperSum(old.y.error,targetSupport.y.error))),centerBound=upperSum(norm.value,norm.error),radiusBound=upperSum(old.radius.error,targetSupport.radius.error);
 const startBound=phaseError(expectedStart,target.startAngle),sweepBound=upperAbs(sub(expectedSweep,base(target.sweepAngle))),directionBound=upperSum(startBound,sweepBound),phaseBound=up(target.radius*directionBound);
 const totalBound=upperSum(centerBound,radiusBound,phaseBound),cap=1e-7*Math.min(source.radius,target.radius,target.radius*Math.abs(target.sweepAngle));
 const centerDelta=hypot(sub(base(source.center[0]),base(target.center[0])),sub(base(source.center[1]),base(target.center[1]))),radiusDelta=upperAbs(sub(base(source.radius),base(target.radius)));
 if(!Number.isFinite(totalBound)||!Number.isFinite(cap)||cap<=0||totalBound>cap||upperSum(centerDelta.value,centerDelta.error)>centerBound||radiusDelta>radiusBound)fail();
 return directionBound;
}
function sourcePoint(arc:Arc,ratio:number,ratioError=0):{receipt:Receipt;angle:Scalar}{
 const angle=ratio===0?base(arc.startAngle):add(base(arc.startAngle),mul(base(arc.sweepAngle),base(ratio,ratioError)));
 const x=add(base(arc.center[0]),mul(trigAny(angle,true),base(arc.radius))),y=add(base(arc.center[1]),mul(trigAny(angle),base(arc.radius)));
 if(!good(x)||!good(y))fail();return{receipt:{point:[x.value,y.value],errors:[x.error,y.error]},angle};
}
export type CadDrawingCurvePathCandidate={shape:CadDrawingPathShape;radialEdgeIndex:number};
/** True circular supports only. Near-full arcs use three equal real arcs if
 * their original endpoint chord cannot satisfy the existing path-edge floor. */
export function cadDrawingCurvePathCandidate(entity:Extract<CadDrawingEntity,{kind:'circle'|'arc'}>):CadDrawingCurvePathCandidate{
 if(entity.kind==='circle'){
  const cx=base(entity.center[0]),cy=base(entity.center[1]),r=base(entity.radius),bottom=sub(cy,r),top=add(cy,r),receipts:Receipt[]=[{point:[cx.value,bottom.value],errors:[0,bottom.error]},{point:[cx.value,top.value],errors:[0,top.error]}];
  for(let i=0;i<2;i++){const first=receipts[i]!,second=receipts[1-i]!,target=cadDrawingArcFromBulge(first.point,second.point,1),source:Arc={center:[...entity.center],radius:entity.radius,startAngle:i===0?3*Math.PI/2:Math.PI/2,sweepAngle:Math.PI};
   // Circle has no stored phase; only the support certificate matters here.
   const support=cadDrawingProducerCircleSupport(first,second,base(1)),norm=hypot(base(support.x.error),base(support.y.error)),bound=upperSum(norm.value,norm.error,support.radius.error),cap=1e-7*entity.radius;
   if(!supportMatches(support,target)||![support.x,support.y,support.radius].every(good)||!Number.isFinite(bound)||bound>cap)fail();
   const difference=hypot(sub(base(source.center[0]),base(target.center[0])),sub(base(source.center[1]),base(target.center[1])));if(upperSum(difference.value,difference.error)>upperSum(norm.value,norm.error)||upperAbs(sub(base(source.radius),base(target.radius)))>support.radius.error)fail();
  }
  return{shape:{kind:'path',points:receipts.map(r=>r.point),bulges:[1,1],closed:true},radialEdgeIndex:0};
 }
 const initial=sourcePoint(entity,0),end=sourcePoint(entity,1),chord=Math.hypot(end.receipt.point[0]-initial.receipt.point[0],end.receipt.point[1]-initial.receipt.point[1]),parts=chord<=1e-9?3:1;
 const points:Point[]=[initial.receipt.point],sweep=parts===1?base(entity.sweepAngle):div(base(entity.sweepAngle),base(3)),bulge=tangent(div(sweep,base(4))),bulges:number[]=[];let first=initial;
 for(let i=1;i<=parts;i++){
  const second=i===parts?end:sourcePoint(entity,i/parts,math.round(i/parts)),target=cadDrawingArcFromBulge(first.receipt.point,second.receipt.point,bulge.value),support=cadDrawingProducerCircleSupport(first.receipt,second.receipt,bulge);
  certify(entity,target,support,first.angle,sweep);points.push(second.receipt.point);bulges.push(bulge.value);first=second;
 }
 return{shape:{kind:'path',points,bulges,closed:false},radialEdgeIndex:parts===3?1:0};
}
/** Arc reversal preserves the stored support; canonical start-angle reduction
 * must still be certified, since huge auxiliary centres amplify phase roundoff. */
export function cadDrawingReverseArcCandidate(entity:Extract<CadDrawingEntity,{kind:'arc'}>):Extract<CadDrawingEntity,{kind:'arc'}>{
 const expected=add(base(entity.startAngle),base(entity.sweepAngle)),startAngle=cadDrawingNormalizeAngle(expected.value),next={...entity,center:[...entity.center] as Point,startAngle,sweepAngle:-entity.sweepAngle};
 const error=phaseError(expected,startAngle),bound=up(entity.radius*error),cap=1e-7*Math.min(entity.radius,entity.radius*Math.abs(entity.sweepAngle));if(!Number.isFinite(bound)||bound>cap)fail();
 return next;
}
export function cadDrawingCertifyReversedPathEdge(original:Extract<CadDrawingEntity,{kind:'path'}>,next:Extract<CadDrawingEntity,{kind:'path'}>,oldIndex:number,newIndex:number):number{
 const before=cadDrawingPathEdge(original,oldIndex),after=cadDrawingPathEdge(next,newIndex);if(!before.arc&&!after.arc)return 0;if(!before.arc||!after.arc||after.arc.sweepAngle!==-before.arc.sweepAngle)fail();
 const oldSupport=cadDrawingProducerCircleSupport(exact(before.start),exact(before.end),base(original.bulges[oldIndex]!)),newSupport=cadDrawingProducerCircleSupport(exact(after.start),exact(after.end),base(next.bulges[newIndex]!));
 return certify(before.arc,after.arc,newSupport,add(base(before.arc.startAngle),base(before.arc.sweepAngle)),base(-before.arc.sweepAngle),oldSupport);
}
