import {cadDrawingProducerScalarMath as m,cadDrawingProducerCircleSupport as support,type CadDrawingProducerPointReceipt as Receipt,type CadDrawingProducerScalar as Scalar} from './cadDrawingProducerPrecision';
import {cadDrawingSubdivideArcPrecision} from './cadDrawingSubdividePrecision';
import {cadDrawingArcFromBulge} from './cadDrawingPath';
import type {CadDrawingPoint as Point} from './cadDrawingDocument';
const {base,add,sub,mul,div,neg,hypot,atan,good,upperSum}=m;
const input=(point:Point):Receipt=>({point:[...point],errors:[0,0]});
function fail():never{throw Error('Inserted vertex must lie on the actual arc with certifiable original analytic support');}
function splitBulge(a:Receipt,b:Receipt,p:Receipt,bulge:Scalar):Scalar{
 const ax=base(a.point[0],a.errors[0]),ay=base(a.point[1],a.errors[1]),bx=base(b.point[0],b.errors[0]),by=base(b.point[1],b.errors[1]),px=base(p.point[0],p.errors[0]),py=base(p.point[1],p.errors[1]),dx=sub(bx,ax),dy=sub(by,ay),vx=sub(px,ax),vy=sub(py,ay);
 const normalized=Math.abs(bulge.value)>1?div(base(1),bulge):bulge,square=mul(normalized,normalized),den=add(base(1),square),q=div(Math.abs(bulge.value)>1?sub(square,base(1)):sub(base(1),square),den),s=div(mul(base(2),normalized),den),tx=add(mul(q,dx),mul(s,dy)),ty=sub(mul(q,dy),mul(s,dx)),cross=sub(mul(tx,vy),mul(ty,vx)),dot=add(mul(tx,vx),mul(ty,vy)),product=mul(hypot(tx,ty),hypot(vx,vy));
 return dot.value>=0?div(cross,add(product,dot)):div(sub(product,dot),cross);
}
/** Received coordinates are exact doubles, never projected or interpreted as
 * historical source intent. Default points use the producer parts=2 witness.
 * Custom supports are compared in the common old-anchor local frame, cancelling
 * repeated world-origin additions. Actual support/phase deviation AND its
 * arithmetic bound remain inside the unchanged physical-curve cap. */
export function cadDrawingTopologyArcInsertion(start:Point,end:Point,bulge:number,point?:Point):{point:Point;bulges:[number,number]}{
 const original=cadDrawingArcFromBulge(start,end,bulge),factory=cadDrawingSubdivideArcPrecision(start,end,bulge,2),mid=factory.point(1);
 if(point===undefined){const parts=[factory.point(0),mid,factory.point(2)];for(let i=0;i<2;i++){const child=cadDrawingArcFromBulge(parts[i]!.point,parts[i+1]!.point,factory.childBulge);if(!factory.certify(parts[i]!,parts[i+1]!,original,child).valid)fail();}return{point:mid.point,bulges:[factory.childBulge,factory.childBulge]};}
 // The received point and written bulges are the actual exact doubles. Their
 // generating expression error is not substituted for the resulting geometry.
 const a=input(start),b=input(end),p=input(point),old=support(a,b,base(bulge)),first=splitBulge(a,b,p,base(bulge)),second=neg(splitBulge(b,a,p,base(-bulge))),left=mul(base(4),atan(base(first.value))),right=mul(base(4),atan(base(second.value))),total=mul(base(4),atan(base(bulge))),difference=sub(add(left,right),total);
 if(old.x.value!==original.center[0]||old.y.value!==original.center[1]||old.radius.value!==original.radius||total.value!==original.sweepAngle)fail();// C_global=A+C_local. Cancel the shared A before support comparison so
 // adding the same large world coordinate cannot inflate the certificate.
 const local=(q:Receipt):Receipt=>{const x=sub(base(q.point[0]),base(a.point[0])),y=sub(base(q.point[1]),base(a.point[1]));return{point:[x.value,y.value],errors:[x.error,y.error]};};const la=local(a),lb=local(b),lp=local(p),sourceLocal=support(la,lb,base(bulge));if(![first,second,left,right,total,difference].every(good)||Math.sign(first.value)!==Math.sign(bulge)||Math.sign(second.value)!==Math.sign(bulge))fail();
 for(const [x,y,z,lx,ly] of [[a,p,first,la,lp],[p,b,second,lp,lb]] as const){const child=cadDrawingArcFromBulge(x.point,y.point,z.value),globalSupport=support(x,y,base(z.value));if(globalSupport.x.value!==child.center[0]||globalSupport.y.value!==child.center[1]||globalSupport.radius.value!==child.radius)fail();const current=support(lx,ly,base(z.value)),delta=hypot(sub(sourceLocal.x,current.x),sub(sourceLocal.y,current.y)),cb=upperSum(delta.value,delta.error),radius=sub(sourceLocal.radius,current.radius),rb=upperSum(Math.abs(radius.value),radius.error),cap=1e-7*Math.min(original.radius,child.radius,child.radius*Math.abs(child.sweepAngle)),phase=m.upperProduct(upperSum(Math.abs(difference.value),difference.error),original.radius),bound=upperSum(m.upperProduct(2,cb),rb,phase);const actualCenter=hypot(sub(base(original.center[0]),base(child.center[0])),sub(base(original.center[1]),base(child.center[1]))),actualRadius=sub(base(original.radius),base(child.radius));if(upperSum(actualCenter.value,actualCenter.error,Math.abs(actualRadius.value),actualRadius.error)>cap)fail();if(![sourceLocal.x,sourceLocal.y,sourceLocal.radius,current.x,current.y,current.radius].every(good)||!Number.isFinite(bound)||bound>cap)fail();}
 return{point:[...point],bulges:[first.value,second.value]};
}
