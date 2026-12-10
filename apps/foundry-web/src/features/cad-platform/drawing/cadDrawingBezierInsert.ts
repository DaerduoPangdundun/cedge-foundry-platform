import {cadRegionWorldPoint} from '#shared/cad-region';
import {cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
import {cadDrawingBezierNodes,type CadDrawingBezierHandleTypes} from './cadDrawingBezierHandles';
import {cadDrawingLimits,cadValidateDrawingEntity,type CadDrawingEntity} from './cadDrawingDocument';
type Point=readonly[number,number];
type Spline=Extract<CadDrawingEntity,{kind:'spline'}>;
const mix=(a:Point,b:Point,t:number):[number,number]=>[a[0]*(1-t)+b[0]*t,a[1]*(1-t)+b[1]*t];
function split(p:readonly Point[],t:number):[Point[],Point[]]{const a=mix(p[0]!,p[1]!,t),b=mix(p[1]!,p[2]!,t),c=mix(p[2]!,p[3]!,t),d=mix(a,b,t),e=mix(b,c,t),f=mix(d,e,t);return [[p[0]!,a,d,f],[f,e,c,p[3]!]];}
/** De Casteljau subdivision preserves the cubic and the original global parameter domain. */
export function cadDrawingInsertBezierNode(entity:Spline,segment:number,t:number):Spline{
 const nodes=cadDrawingBezierNodes(entity),segments=(entity.controlPoints.length-1)/3;
 if(!nodes||!Number.isSafeInteger(segment)||segment<0||segment>=segments||!Number.isFinite(t)||t<=1e-7||t>=1-1e-7)throw Error('Choose an interior point on a composite cubic Bezier segment');
 if(entity.controlPoints.length+3>cadDrawingLimits.vertices)throw Error('Bezier insertion exceeds the control budget');
 const a=entity.knots[3+segment*3]!,b=entity.knots[4+segment*3]!,u=a*(1-t)+b*t;
 if(!Number.isFinite(u)||u<=a||u>=b||!Number.isFinite(b-a))throw Error('Bezier split parameter cannot be represented');
 const resolved=(u-a)/(b-a);
 if(!Number.isFinite(resolved)||Math.abs(resolved-t)>64*Number.EPSILON)throw Error('Bezier split parameter cannot retain the requested placement');
 t=resolved;
 const offset=segment*3,[left,right]=split(entity.controlPoints.slice(offset,offset+4),t),anchor=left[3]!;
 if([entity.controlPoints[offset]!,entity.controlPoints[offset+3]!].some(p=>p[0]===anchor[0]&&p[1]===anchor[1]))throw Error('Bezier split point cannot be distinguished from an endpoint');
 const controlPoints=[...entity.controlPoints.slice(0,offset),...left,...right.slice(1),...entity.controlPoints.slice(offset+4)];
 const sourceWorld=entity.controlPoints.slice(offset,offset+4).map(p=>cadRegionWorldPoint(entity.frame,p)),[expectedLeft,expectedRight]=split(sourceWorld,t),expected=[...expectedLeft,...expectedRight.slice(1)];
 if([...sourceWorld,...expected].some(p=>!p.every(Number.isFinite)))throw Error('Bezier subdivision cannot retain its world control placement');
 for(let index=0;index<7;index++){
  const actual=cadRegionWorldPoint(entity.frame,controlPoints[offset+index]!);
  for(const axis of [0,1] as const){const allowance=64*Math.max(cadDrawingCoordinateUlp(expected[index]![axis]),...sourceWorld.map(p=>cadDrawingCoordinateUlp(p[axis])),Number.MIN_VALUE);
   if(!Number.isFinite(actual[axis])||Math.abs(actual[axis]-expected[index]![axis])>allowance)throw Error('Bezier subdivision cannot retain its world control placement');
  }
 }
 const knots=[...entity.knots.slice(0,4+segment*3),u,u,u,...entity.knots.slice(4+segment*3)];
 const types:CadDrawingBezierHandleTypes[]=entity.bezierHandles?entity.bezierHandles.map(p=>({...p})):nodes.map(()=>({left:'free',right:'free'}));
 const next=(segment+1)%nodes.length;
 // Freeze only modes whose neighbor/handle relationship changed. Other nodes and endpoint auxiliaries survive.
 for(const index of new Set([segment,next])){const type=types[index]!;if(type.left==='auto')type.left='free';if(type.right==='auto')type.right='free';}
 if(types[segment]!.right==='vector')types[segment]!.right='free';if(types[next]!.left==='vector')types[next]!.left='free';
 if(!entity.closed&&segment===0&&types[0]!.leftPoint&&types[0]!.left==='vector')types[0]!.left='free';
 if(!entity.closed&&segment===segments-1&&types.at(-1)!.rightPoint&&types.at(-1)!.right==='vector')types.at(-1)!.right='free';
 types.splice(segment+1,0,{left:'aligned',right:'aligned'});
 const weights=entity.weights?.length?Array(controlPoints.length).fill(entity.weights[0]):entity.weights;
 const replacement={...entity,controlPoints,knots,bezierHandles:types,...(weights?{weights}:{})};
 try{return cadValidateDrawingEntity(replacement) as Spline;}catch(error){
  if(!(error instanceof Error)||error.message!=='Bezier control geometry does not match its handle modes')throw error;
  // Near a stationary point or endpoint, rounded de Casteljau controls may not support a stable Aligned constraint.
  // Preserve the exact computed controls rather than rotating a handle merely to satisfy a mode label.
  types[segment+1]={left:'free',right:'free'};
  return cadValidateDrawingEntity({...replacement,bezierHandles:types}) as Spline;
 }
}
/** The convex hull bounds the exact cubic. Subdivision only resolves a pick parameter; it never replaces the curve. */
export function cadDrawingPickBezierInsertion(entity:Spline,p:Point,tolerance:number):{segment:number;t:number;distance:number}|null{
 if(!cadDrawingBezierNodes(entity)||!Number.isFinite(tolerance)||tolerance<=0||!p.every(Number.isFinite))return null;
 let budget=32768,best=tolerance,result:{segment:number;t:number;distance:number}|null=null;
 const evaluate=(points:readonly Point[],t:number)=>split(points,t)[0][3]!;
 for(let segment=0;segment<(entity.controlPoints.length-1)/3;segment++){
  const source=entity.controlPoints.slice(segment*3,segment*3+4).map(q=>cadRegionWorldPoint(entity.frame,q));
  const stack=[{points:source as Point[],lo:0,hi:1,depth:0}];
  while(stack.length){if(--budget<0)throw Error('Bezier insertion pick exceeded its precision budget');const n=stack.pop()!,xs=n.points.map(q=>q[0]),ys=n.points.map(q=>q[1]),xmin=Math.min(...xs),xmax=Math.max(...xs),ymin=Math.min(...ys),ymax=Math.max(...ys);
   const lower=Math.hypot(Math.max(xmin-p[0],0,p[0]-xmax),Math.max(ymin-p[1],0,p[1]-ymax));if(lower>best)continue;
   const middle=n.lo/2+n.hi/2,q=evaluate(source,middle),distance=Math.hypot(q[0]-p[0],q[1]-p[1]);if(distance<best){best=distance;result={segment,t:middle,distance};}
   if(Math.hypot(xmax-xmin,ymax-ymin)<=tolerance*1e-5)continue;
   if(n.depth>=48||middle<=n.lo||middle>=n.hi)throw Error('Bezier insertion pick cannot resolve this parameter');
   const [left,right]=split(n.points,.5);stack.push({points:right,lo:middle,hi:n.hi,depth:n.depth+1},{points:left,lo:n.lo,hi:middle,depth:n.depth+1});
  }
 }
 return result;
}
