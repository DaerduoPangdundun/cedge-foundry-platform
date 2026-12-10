import {cadDrawingValidatePoint,type CadDrawingPoint as Point} from './cadDrawingDocument';
import {cadDrawingArcFromBulge,type CadDrawingAnalyticEdge as Edge} from './cadDrawingPath';
import {cadDrawingArcPoint,cadDrawingNormalizeAngle,cadDrawingValidateArcGeometry,type CadDrawingArcGeometry as Arc} from './cadDrawingArc';
import {cadDrawingArcRoundoffEnvelope} from './cadDrawingArcPrecision';
import {createCadDrawingBoundaryPredicates} from './cadDrawingBoundaryPredicates';
export type CadDrawingFilletCornerResult={incomingPoint:Point;outgoingPoint:Point;incomingParameter:number;outgoingParameter:number;fillet:Arc};
const EPS=Number.EPSILON,TAU=2*Math.PI;
const fail=(message:string):never=>{throw Error('Cannot fillet corner: '+message);};
const sub=(a:Point,b:Point):Point=>[a[0]-b[0],a[1]-b[1]],add=(a:Point,b:Point):Point=>[a[0]+b[0],a[1]+b[1]],mul=(p:Point,s:number):Point=>[p[0]*s,p[1]*s],dot=(a:Point,b:Point)=>a[0]*b[0]+a[1]*b[1],cross=(a:Point,b:Point)=>a[0]*b[1]-a[1]*b[0],distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]),equal=(a:Point,b:Point)=>a[0]===b[0]&&a[1]===b[1];
function unit(v:Point):Point{const l=Math.hypot(...v);if(!Number.isFinite(l)||l===0)fail('a tangent direction cannot be represented');return[v[0]/l,v[1]/l];}
function tangent(edge:Edge,p:Point):Point{if(!edge.arc)return unit(sub(edge.end,edge.start));const u=unit(sub(p,edge.arc.center)),sign=Math.sign(edge.arc.sweepAngle);return[-sign*u[1],sign*u[0]];}
function edgeLength(e:Edge){return e.arc?e.arc.radius*Math.abs(e.arc.sweepAngle):distance(e.start,e.end);}
function admitted(edge:Edge):Edge{
 if(!edge||typeof edge!=='object')fail('two analytic edges are required');const start=cadDrawingValidatePoint(edge.start),end=cadDrawingValidatePoint(edge.end);if(distance(start,end)<=1e-9)fail('an original edge is degenerate');
 if(!edge.arc)return {start,end};const arc=cadDrawingValidateArcGeometry(edge.arc),bound=cadDrawingArcRoundoffEnvelope([arc],[start,end]);
 for(const [p,t] of [[start,0],[end,1]] as const){const actual=cadDrawingArcPoint(arc,t);if(!equal(actual,p)&&(!bound||distance(actual,p)>bound))fail('original arc endpoints do not have a reliable circle certificate');}
 return {start,end,arc};
}
type LineSupport={kind:'line';a:Point;b:Point;unit:Point;normal:Point};
type CircleSupport={kind:'circle';center:Point;radius:number;rho:number};
type Support=LineSupport|CircleSupport;
function support(edge:Edge,vertex:Point,side:number,radius:number):Support{
 if(!edge.arc){const u=unit(sub(edge.end,edge.start)),normal:Point=[-u[1],u[0]],shift=mul(normal,side*radius),a=add(sub(edge.start,vertex),shift),b=add(sub(edge.end,vertex),shift);if(equal(a,b)||![...a,...b].every(Number.isFinite))fail('offset line support cannot be represented');return{kind:'line',a,b,unit:u,normal};}
 const rho=edge.arc.radius-side*Math.sign(edge.arc.sweepAngle)*radius,center=sub(edge.arc.center,vertex);
 // A negative signed radius is a valid centre locus; its tangent point lies
 // on the opposite radial ray. Zero is a non-unique concentric construction.
 if(!Number.isFinite(rho)||!center.every(Number.isFinite)||Math.abs(rho)<=EPS*64*Math.max(edge.arc.radius,radius))fail('offset circle support is concentric or numerically singular');return{kind:'circle',center,radius:Math.abs(rho),rho};
}
function lineLine(a:LineSupport,b:LineSupport):Point[]{const det=cross(a.unit,b.unit);if(!Number.isFinite(det)||Math.abs(det)<=EPS*64)fail('linear supports are parallel or numerically uncertain');const t=cross(sub(b.a,a.a),b.unit)/det;return[add(a.a,mul(a.unit,t))];}
function lineCircle(line:LineSupport,circle:CircleSupport):Point[]{
 const exact=createCadDrawingBoundaryPredicates(),sign=exact.lineCircle(line.a,line.b,circle.center,circle.radius);if(sign<0)return[];
 const q=sub(circle.center,line.a),along=dot(q,line.unit),perp=cross(line.unit,q),gap=(circle.radius-perp)*(circle.radius+perp);
 if(![along,perp,gap].every(Number.isFinite)||sign>0&&gap<=EPS*64*Math.max(circle.radius**2,perp**2))fail('line/circle centre intersection is numerically uncertain');
 const h=sign===0?0:Math.sqrt(gap);if(!Number.isFinite(h))fail('line/circle centre intersection is not representable');return(h===0?[along]:[along-h,along+h]).map(t=>add(line.a,mul(line.unit,t)));
}
function circleCircle(a:CircleSupport,b:CircleSupport):Point[]{
 const exact=createCadDrawingBoundaryPredicates(),classification=exact.circles(a.center,a.radius,b.center,b.radius);if(classification.outer>0||classification.inner<0)return[];const d=sub(b.center,a.center),length=Math.hypot(...d);if(!length)fail('concentric circle supports do not define a unique fillet');
 const along=((a.radius-b.radius)*(a.radius+b.radius)/length+length)/2,gap=(a.radius-along)*(a.radius+along),tangent=classification.outer===0||classification.inner===0;
 if(!Number.isFinite(along)||!Number.isFinite(gap)||!tangent&&gap<=EPS*64*Math.max(a.radius**2,along**2))fail('circle/circle centre intersection is numerically uncertain');const h=tangent?0:Math.sqrt(gap);if(!Number.isFinite(h))fail('circle/circle centre intersection is not representable');const u=unit(d),base=add(a.center,mul(u,along));return(h===0?[0]:[-1,1]).map(s=>[base[0]-s*h*u[1],base[1]+s*h*u[0]]);
}
function contact(edge:Edge,locus:Support,center:Point,vertex:Point,side:number,radius:number):Point{
 const local=locus.kind==='line'?sub(center,mul(locus.normal,side*radius)):add(locus.center,mul(sub(center,locus.center),edge.arc!.radius/locus.rho));return add(vertex,local);
}
function parameter(edge:Edge,p:Point):number|null{
 if(equal(p,edge.start)||equal(p,edge.end))return null;
 let value:number;if(edge.arc){const angle=Math.atan2(p[1]-edge.arc.center[1],p[0]-edge.arc.center[0]),forward=cadDrawingNormalizeAngle(Math.sign(edge.arc.sweepAngle)*(angle-edge.arc.startAngle));value=forward/Math.abs(edge.arc.sweepAngle);}else{const v=sub(edge.end,edge.start),length=Math.hypot(...v),u=unit(v);value=dot(sub(p,edge.start),u)/length;}
 if(!Number.isFinite(value))fail('tangent point parameter is not representable');return value>0&&value<1?value:null;
}
/** Unique local G1 circular fillet between two directed finite analytic edges.
 * This helper does not validate full-path topology or mutate any entity. The
 * caller must verify retained intervals for simultaneously selected corners. */
export function cadDrawingFilletCorner(incoming:Edge,outgoing:Edge,radius:number):CadDrawingFilletCornerResult{
 if(typeof radius!=='number'||!Number.isFinite(radius)||radius<=1e-9)fail('radius must exceed 1e-9 metres');const a=admitted(incoming),b=admitted(outgoing);if(!equal(a.end,b.start))fail('original edges must share their stored corner exactly');const vertex=a.end,ta=tangent(a,vertex),tb=tangent(b,vertex),turn=cross(ta,tb);
 if(!Number.isFinite(turn)||Math.abs(turn)<=EPS*64)fail(dot(ta,tb)>0?'corner is already tangent or numerically straight':'corner folds back or has an uncertain turn');const side=Math.sign(turn),sa=support(a,vertex,side,radius),sb=support(b,vertex,side,radius),centers=sa.kind==='line'?sb.kind==='line'?lineLine(sa,sb):lineCircle(sa,sb):sb.kind==='line'?lineCircle(sb,sa):circleCircle(sa,sb);
 const candidates:Array<CadDrawingFilletCornerResult&{retreatIn:number;retreatOut:number;error:number}>=[];
 for(const localCenter of centers){if(!localCenter.every(Number.isFinite))fail('fillet centre overflow');const p=contact(a,sa,localCenter,vertex,side,radius),q=contact(b,sb,localCenter,vertex,side,radius),t=parameter(a,p),u=parameter(b,q);if(t===null||u===null)continue;
  const center=add(vertex,localCenter),startAngle=cadDrawingNormalizeAngle(Math.atan2(p[1]-center[1],p[0]-center[0])),endAngle=Math.atan2(q[1]-center[1],q[0]-center[0]),sweepAngle=side*cadDrawingNormalizeAngle(side*(endAngle-startAngle));
  if(!Number.isFinite(sweepAngle)||sweepAngle===0||Math.abs(sweepAngle)>=TAU)fail('fillet collapses or wraps a full circle');const fillet=cadDrawingValidateArcGeometry({center,radius,startAngle,sweepAngle}),arcs=[fillet,...(a.arc?[a.arc]:[]),...(b.arc?[b.arc]:[])],bound=cadDrawingArcRoundoffEnvelope(arcs,[vertex,p,q,a.start,b.end]);if(!bound)fail('fillet circle is below the certifiable coordinate precision');
  if(p.some(v=>!Number.isFinite(v))||q.some(v=>!Number.isFinite(v))||distance(p,q)<=1e-9||distance(p,vertex)<=bound*4||distance(q,vertex)<=bound*4)fail('tangent points or corner retreats cannot be distinguished');
  const retainedIn=t*edgeLength(a),retainedOut=(1-u)*edgeLength(b);if(retainedIn<=1e-9||retainedOut<=1e-9)continue;
  for(const [source,point] of [[a,p],[b,q]] as const){const gap=source.arc?Math.abs(distance(point,source.arc.center)-source.arc.radius):Math.abs(cross(unit(sub(source.end,source.start)),sub(point,source.start)));if(!Number.isFinite(gap)||gap>bound)fail('tangent point no longer lies on the original support');const radial=sub(point,center),radialLength=Math.hypot(...radial);if(Math.abs(radialLength-radius)>bound)fail('tangent point loses the requested fillet radius');const ft=mul([-radial[1]/radialLength,radial[0]/radialLength],side),original=tangent(source,point),angleError=distance(ft,original);if(!Number.isFinite(angleError)||angleError>EPS*128+8*bound/Math.min(radius,source.arc?.radius??radius))fail('fillet does not meet both original edges tangentially');}
  const rebuilt=cadDrawingArcFromBulge(p,q,Math.tan(sweepAngle/4));if(distance(rebuilt.center,center)>bound||Math.abs(rebuilt.radius-radius)>bound||Math.sign(rebuilt.sweepAngle)!==side)fail('canonical path bulge cannot preserve the fillet circle');
  const retreatIn=(1-t)*edgeLength(a),retreatOut=u*edgeLength(b),error=8*bound+EPS*64*Math.max(edgeLength(a),edgeLength(b));candidates.push({incomingPoint:[...p],outgoingPoint:[...q],incomingParameter:t,outgoingParameter:u,fillet,retreatIn,retreatOut,error});
 }
 if(!candidates.length)fail('no finite interior tangent solution fits both original edges');
 // A local branch must be no farther from the old corner on either edge.
 // Competing branches that trade one retreat against the other are ambiguous;
 // no support enumeration order or arbitrary aggregate score breaks the tie.
 let best=candidates[0]!;for(const next of candidates.slice(1)){if(equal(best.incomingPoint,next.incomingPoint)&&equal(best.outgoingPoint,next.outgoingPoint))continue;const tolerance=Math.max(best.error,next.error),x=best.retreatIn-next.retreatIn,y=best.retreatOut-next.retreatOut;if(x>tolerance&&y>tolerance)best=next;else if(!(x< -tolerance&&y< -tolerance))fail('more than one local tangent branch is numerically or geometrically ambiguous');}
 return{incomingPoint:best.incomingPoint,outgoingPoint:best.outgoingPoint,incomingParameter:best.incomingParameter,outgoingParameter:best.outgoingParameter,fillet:best.fillet};
}
