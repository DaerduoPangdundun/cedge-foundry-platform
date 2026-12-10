import {cadDrawingEllipseBounds,cadDrawingEllipseCenter,cadDrawingEllipsePoint,type CadDrawingEllipseGeometry} from './cadDrawingEllipse';
import type {CadDrawingPoint as Point} from './cadDrawingDocument';

const TAU=2*Math.PI;
const normalize=(angle:number)=>{const remainder=angle%TAU;return remainder<0?remainder+TAU:remainder;};

function parameter(ellipse:CadDrawingEllipseGeometry,angle:number):number|null{
 const sweep=Math.abs(ellipse.sweepAngle),delta=normalize(Math.sign(ellipse.sweepAngle)*(angle-ellipse.startAngle));
 return delta<=sweep?delta/sweep:null;
}

function derivativeBound(ellipse:CadDrawingEllipseGeometry){
 const {radius,frame}=ellipse;
 const bound=Math.hypot(radius*frame.xAxis[0],radius*frame.xAxis[1],radius*frame.yAxis[0],radius*frame.yAxis[1]);
 if(!Number.isFinite(bound))throw Error('Ellipse selection exceeds numeric range');
 return bound*(1+32*Number.EPSILON);
}

function segmentDistance(point:Point,start:Point,end:Point){
 const dx=end[0]-start[0],dy=end[1]-start[1],length=Math.hypot(dx,dy);
 if(length===0)return Math.hypot(point[0]-start[0],point[1]-start[1]);
 const along=Math.max(0,Math.min(length,(point[0]-start[0])*(dx/length)+(point[1]-start[1])*(dy/length)));
 return Math.hypot(point[0]-start[0]-along*(dx/length),point[1]-start[1]-along*(dy/length));
}

/** The true finite-curve distance lies in [distance-error,distance]. Each
 * chord has deviation at most sup|p''| * angularSpan² / 8. Subdivision is
 * query-local and never becomes stored geometry, a snap point or a quantity. */
export function cadDrawingEllipseWireDistance(ellipse:CadDrawingEllipseGeometry,point:Point,maximumError:number):{distance:number;error:number}{
 if(!point.every(Number.isFinite)||!Number.isFinite(maximumError)||maximumError<=0)throw Error('Ellipse picking requires a positive finite error bound');
 const curvature=derivativeBound(ellipse),first=cadDrawingEllipsePoint(ellipse,0),last=cadDrawingEllipsePoint(ellipse,1);
 const finiteDisplacement=curvature*Math.min(Math.abs(ellipse.sweepAngle),2);
 const arithmetic=Number.MIN_VALUE+32*Number.EPSILON*Math.max(...point.map(Math.abs),...first.map(Math.abs),...last.map(Math.abs),finiteDisplacement);
 if(arithmetic>=maximumError)throw Error('Ellipse picking tolerance exceeds numeric precision');
 type Interval={from:number;to:number;start:Point;end:Point;depth:number};
 const intervals:Interval[]=[{from:0,to:1,start:first,end:last,depth:0}];
 let upper=Math.min(Math.hypot(point[0]-first[0],point[1]-first[1]),Math.hypot(point[0]-last[0],point[1]-last[1]))+arithmetic;
 let lower=upper,evaluations=2;
 while(intervals.length){
  const interval=intervals.pop()!,angle=Math.abs(ellipse.sweepAngle)*(interval.to-interval.from);
  const deviation=curvature*(angle/8)*angle+arithmetic;
  const chord=segmentDistance(point,interval.start,interval.end),minimum=Math.max(0,chord-deviation);
  if(minimum>upper)continue;
  if(deviation<=maximumError/2){lower=Math.min(lower,minimum);upper=Math.min(upper,chord+deviation);continue;}
  if(interval.depth>=30||++evaluations>8192)throw Error('Ellipse picking work budget exceeded');
  const middle=(interval.from+interval.to)/2,position=cadDrawingEllipsePoint(ellipse,middle);
  upper=Math.min(upper,Math.hypot(point[0]-position[0],point[1]-position[1])+arithmetic);
  intervals.push({from:middle,to:interval.to,start:position,end:interval.end,depth:interval.depth+1},{from:interval.from,to:middle,start:interval.start,end:position,depth:interval.depth+1});
 }
 return{distance:upper,error:Math.max(0,upper-lower)};
}

/** Wire crossing only. An empty interior rectangle does not select a closed
 * ellipse. Coordinate roots are filtered by the stored signed finite span. */
export function cadDrawingEllipseBoxIntersects(ellipse:CadDrawingEllipseGeometry,a:Point,b:Point):boolean{
 if(![...a,...b].every(Number.isFinite))return false;
 const min:Point=[Math.min(a[0],b[0]),Math.min(a[1],b[1])],max:Point=[Math.max(a[0],b[0]),Math.max(a[1],b[1])];
 const bounds=cadDrawingEllipseBounds(ellipse);
 if(bounds.max[0]<min[0]||bounds.min[0]>max[0]||bounds.max[1]<min[1]||bounds.min[1]>max[1])return false;
 const inside=(point:Point)=>point[0]>=min[0]&&point[0]<=max[0]&&point[1]>=min[1]&&point[1]<=max[1];
 if(inside(cadDrawingEllipsePoint(ellipse,0))||inside(cadDrawingEllipsePoint(ellipse,1)))return true;
 const start=cadDrawingEllipsePoint(ellipse,0),sin=Math.sin(ellipse.startAngle),cos=Math.cos(ellipse.startAngle);
 const candidateRatios=(delta:number)=>{
  const values:number[]=[];
  for(const period of [-TAU,0,TAU]){
   const directed=Math.sign(ellipse.sweepAngle)*(delta+period);
   if(directed>=0&&directed<=Math.abs(ellipse.sweepAngle))values.push(directed/Math.abs(ellipse.sweepAngle));
  }
  return values;
 };
 const roots=(a:number,b:number,c:number)=>{
  const scale=Math.max(Math.abs(a),Math.abs(b),Math.abs(c));
  if(!Number.isFinite(scale))throw Error('Ellipse box selection exceeds numeric range');
  if(scale===0)return[];
  a/=scale;b/=scale;c/=scale;
  if(a===0)return b===0?[]:[-c/b];
  const product=4*a*c,discriminant=b*b-product,rounding=16*Number.EPSILON*(b*b+Math.abs(product));
  if(discriminant < -rounding)return[];
  const radical=Math.sqrt(Math.max(0,discriminant)),q=-(b+(b<0?-radical:radical))/2;
  return q===0?[-b/(2*a)]:[q/a,c/q];
 };
 for(const axis of [0,1] as const){
  const x=ellipse.radius*ellipse.frame.xAxis[axis],y=ellipse.radius*ellipse.frame.yAxis[axis],u=x*cos+y*sin,v=-x*sin+y*cos;
  for(const coordinate of [min[axis],max[axis]]){
   // Anchor at the actual first world point. tan(delta/2) gives a quadratic
   // without subtracting a large construction centre from a small box edge.
   const k=coordinate-start[axis],deltas=roots(-2*u-k,2*v,-k).map(value=>2*Math.atan(value));
   deltas.push(Math.PI,-Math.PI);
   for(const delta of deltas)for(const ratio of candidateRatios(delta)){
    const point=cadDrawingEllipsePoint(ellipse,ratio),other=axis===0?1:0;
    const rounding=Number.MIN_VALUE+32*Number.EPSILON*Math.max(...point.map(Math.abs),...min.map(Math.abs),...max.map(Math.abs));
    if(Math.abs(point[axis]-coordinate)<=rounding&&point[other]>=min[other]-rounding&&point[other]<=max[other]+rounding)return true;
   }
  }
 }
 return false;
}

export function cadDrawingEllipseAnchorTargets(ellipse:CadDrawingEllipseGeometry):{point:Point;kind:'vertex'|'midpoint'|'center'|'quadrant'}[]{
 const targets:{point:Point;kind:'vertex'|'midpoint'|'center'|'quadrant'}[]=[{point:cadDrawingEllipseCenter(ellipse),kind:'center'}];
 const closed=Math.abs(ellipse.sweepAngle)===TAU;
 if(!closed)targets.push({point:cadDrawingEllipsePoint(ellipse,0),kind:'vertex'},{point:cadDrawingEllipsePoint(ellipse,1),kind:'vertex'},{point:cadDrawingEllipsePoint(ellipse,.5),kind:'midpoint'});
 for(const axis of [0,1] as const){
  const angle=Math.atan2(ellipse.frame.yAxis[axis],ellipse.frame.xAxis[axis]);
  for(const extremum of [angle,angle+Math.PI]){
   const ratio=parameter(ellipse,extremum);
   if(ratio!==null)targets.push({point:cadDrawingEllipsePoint(ellipse,ratio),kind:'quadrant'});
  }
 }
 return targets;
}
