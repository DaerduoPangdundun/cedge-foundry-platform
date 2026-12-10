import {cadDrawingArcPoint,type CadDrawingArcGeometry as Arc} from './cadDrawingArc';
import {CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR} from './cadDrawingArcPrecision';
import {cadDrawingProducerScalarMath as scalar,type CadDrawingProducerScalar} from './cadDrawingProducerPrecision';
import type {CadDrawingPoint as Point} from './cadDrawingDocument';
export type CadDrawingLocalCirclePoint=readonly[CadDrawingProducerScalar,CadDrawingProducerScalar];
type Support=Pick<Arc,'center'|'radius'>;
/** Circle-local arithmetic certificates only; never a geometric weld or projection. */
export function cadDrawingCircleLocalPoint(circle:Support,point:Point):CadDrawingLocalCirclePoint{return[scalar.sub(scalar.base(point[0]),scalar.base(circle.center[0])),scalar.sub(scalar.base(point[1]),scalar.base(circle.center[1]))];}
/** Same exact signed sector certificate for line and circular cutting supports. */
export function cadDrawingFiniteArcClassifier(boundary:Arc){
 const {base,sub,add,mul,trig,good}=scalar;
 // Enclose true 2PI with the high/low double split, then use the existing
 // a-posteriori Taylor/libm certificate on the reduced angle.
 const tau=base(2*Math.PI),low=base(2.4492935982947064e-16,4.930380657631324e-32);
 const ray=(phase:CadDrawingProducerScalar)=>{while(phase.value>Math.PI)phase=sub(sub(phase,tau),low);while(phase.value< -Math.PI)phase=add(add(phase,tau),low);return[trig(phase,true),trig(phase)] as const;};
 const a=ray(base(boundary.startAngle)),b=ray(add(base(boundary.startAngle),base(boundary.sweepAngle))),direction=Math.sign(boundary.sweepAngle),endpoints=[cadDrawingArcPoint(boundary,0),cadDrawingArcPoint(boundary,1)];
 const cap=CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR*Math.min(boundary.radius,boundary.radius*Math.abs(boundary.sweepAngle));
 const sign=(value:CadDrawingProducerScalar)=>!good(value)?0:value.value>value.error?1:value.value< -value.error?-1:0;
 return(point:Point,local:CadDrawingLocalCirclePoint,endpointOnOtherSupport:(point:Point)=>boolean)=>{
  const [px,py]=local;
  const alias=endpoints.findIndex(endpoint=>endpoint[0]===point[0]&&endpoint[1]===point[1]);
  if(alias>=0){const endpoint=endpoints[alias]!,ray=alias===0?a:b,residual=scalar.hypot(sub(px,mul(base(boundary.radius),ray[0])),sub(py,mul(base(boundary.radius),ray[1])));
   if(endpointOnOtherSupport(endpoint)&&good(residual)&&Math.abs(residual.value)+residual.error<=cap)return true;
   throw Error('Trim finite arc endpoint alias is numerically uncertain');
  }
  const first=mul(base(direction),sub(mul(a[0],py),mul(a[1],px))),last=mul(base(direction),sub(mul(px,b[1]),mul(py,b[0]))),s=sign(first),e=sign(last);
  if(Math.abs(boundary.sweepAngle)<=Math.PI){if(s<0||e<0)return false;if(s>0&&e>0)return true;}
  else{if(s>0||e>0)return true;if(s<0&&e<0)return false;}
  throw Error('Trim finite arc endpoint membership is numerically uncertain');
 };
}

export function cadDrawingLineCircleRoots(boundary:Support,start:Point,end:Point,tangent:boolean){
 const {base,sub,add,mul,div,squareRoot}=scalar;
 const vx=sub(base(end[0]),base(start[0])),vy=sub(base(end[1]),base(start[1])),ox=sub(base(boundary.center[0]),base(start[0])),oy=sub(base(boundary.center[1]),base(start[1]));
 const length2=add(mul(vx,vx),mul(vy,vy)),t=div(add(mul(ox,vx),mul(oy,vy)),length2),qx=sub(mul(t,vx),ox),qy=sub(mul(t,vy),oy);
 const gap=sub(mul(base(boundary.radius),base(boundary.radius)),add(mul(qx,qx),mul(qy,qy))),delta=tangent?base(0):squareRoot(div(gap,length2));
 return(side:number):CadDrawingLocalCirclePoint=>[add(qx,mul(base(side),mul(delta,vx))),add(qy,mul(base(side),mul(delta,vy)))];
}
export function cadDrawingCircleCircleRoots(first:Support,second:Support,tangent:boolean){
 const {base,sub,add,mul,div,squareRoot,hypot}=scalar;
 const dx=sub(base(second.center[0]),base(first.center[0])),dy=sub(base(second.center[1]),base(first.center[1])),distance=hypot(dx,dy),r=base(first.radius),s=base(second.radius);
 const along=div(add(div(mul(sub(r,s),add(r,s)),distance),distance),base(2)),height=tangent?base(0):squareRoot(mul(sub(r,along),add(r,along))),ux=div(dx,distance),uy=div(dy,distance);
 return(side:number):{first:CadDrawingLocalCirclePoint;second:CadDrawingLocalCirclePoint}=>{const x=sub(mul(along,ux),mul(base(side),mul(height,uy))),y=add(mul(along,uy),mul(base(side),mul(height,ux)));return{first:[x,y],second:[sub(x,dx),sub(y,dy)]};};
}
