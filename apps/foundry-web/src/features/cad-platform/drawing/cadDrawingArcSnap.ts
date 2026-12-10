import type {CadDrawingEntity,CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingArcContainsAngle,cadDrawingArcPoint} from './cadDrawingArc';
import type {CadDraftSnapPath} from '../drafting/cadDraftSnapTargets';
type Point=CadDrawingPoint;
type Arc=Extract<CadDrawingEntity,{kind:'arc'}>;
export type CadDrawingArcTarget={point:Point;kind:'vertex'|'midpoint'|'center'|'quadrant'|'edge'|'intersection'|'perpendicular'|'tangent'};
const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const angularRoundoff=(arc:Arc,p?:Point)=>Number.EPSILON*32*Math.max(arc.radius,...arc.center.map(Math.abs),...(p??[]).map(Math.abs))/arc.radius;
const contains=(arc:Arc,angle:number,p?:Point)=>cadDrawingArcContainsAngle(arc,angle,angularRoundoff(arc,p));
export function cadDrawingArcDistance(arc:Arc,point:Point):number{
 const angle=Math.atan2(point[1]-arc.center[1],point[0]-arc.center[0]);
 return contains(arc,angle,point)?Math.abs(distance(point,arc.center)-arc.radius):Math.min(distance(point,cadDrawingArcPoint(arc,0)),distance(point,cadDrawingArcPoint(arc,1)));
}
/** Exact arc targets. Display tessellation is deliberately absent from every calculation. */
export function cadDrawingArcSnapTargets(arcs:readonly Arc[],paths:readonly CadDraftSnapPath[],pointer:Point,tolerance:number,origin?:Point,axis?:'x'|'y'|null):CadDrawingArcTarget[]{
 if(![...pointer,tolerance].every(Number.isFinite)||tolerance<0)return [];
 const targets:CadDrawingArcTarget[]=[];
 const add=(point:Point,kind:CadDrawingArcTarget['kind'])=>{if(origin&&(kind==='tangent'||kind==='perpendicular')&&distance(point,origin)<=1e-9)return;if(point.every(Number.isFinite)&&distance(point,pointer)<=tolerance&&!targets.some(t=>t.kind===kind&&distance(t.point,point)<1e-9))targets.push({point,kind});};
 const onArc=(arc:Arc,p:Point)=>contains(arc,Math.atan2(p[1]-arc.center[1],p[0]-arc.center[0]),p);
 function lineHits(arc:Arc,a:Point,b:Point,finite=true){
  const dx=b[0]-a[0],dy=b[1]-a[1],length2=dx*dx+dy*dy;if(!length2)return;
  const t=((arc.center[0]-a[0])*dx+(arc.center[1]-a[1])*dy)/length2;
  const foot:Point=[a[0]+t*dx,a[1]+t*dy],distance2=distance(foot,arc.center)**2,gap2=arc.radius**2-distance2;
  if(gap2 < -Number.EPSILON*32*Math.max(arc.radius**2,distance2))return;
  const delta=Math.sqrt(Math.max(0,gap2)/length2);
  for(const amount of [t-delta,t+delta]){if(finite&&(amount<0||amount>1))continue;const p:Point=[a[0]+amount*dx,a[1]+amount*dy];if(onArc(arc,p))add(p,finite?'intersection':'edge');}
 }
 function circleHits(arc:Arc,other:{center:Point;radius:number},otherArc?:Arc){
  const d=distance(arc.center,other.center),r=arc.radius,s=other.radius;
  const linearRoundoff=Number.EPSILON*32*Math.max(d,r,s);
  if(d===0||d>r+s+linearRoundoff||d<Math.abs(r-s)-linearRoundoff)return;
  const along=(r*r-s*s+d*d)/(2*d),height2=r*r-along*along;if(height2 < -Number.EPSILON*64*Math.max(r*r,s*s,d*d,along*along))return;
  const ux=(other.center[0]-arc.center[0])/d,uy=(other.center[1]-arc.center[1])/d,h=Math.sqrt(Math.max(0,height2));
  for(const sign of [-1,1]){const p:Point=[arc.center[0]+along*ux-sign*h*uy,arc.center[1]+along*uy+sign*h*ux];if(onArc(arc,p)&&(!otherArc||onArc(otherArc,p)))add(p,'intersection');}
 }
 for(let index=0;index<arcs.length;index++){
  const arc=arcs[index]!;
  add(cadDrawingArcPoint(arc,0),'vertex');add(cadDrawingArcPoint(arc,1),'vertex');add(cadDrawingArcPoint(arc,.5),'midpoint');add([...arc.center],'center');
  for(const angle of [0,Math.PI/2,Math.PI,Math.PI*1.5])if(contains(arc,angle))add([arc.center[0]+Math.cos(angle)*arc.radius,arc.center[1]+Math.sin(angle)*arc.radius],'quadrant');
  const angle=Math.atan2(pointer[1]-arc.center[1],pointer[0]-arc.center[0]);
  if(distance(pointer,arc.center)>0&&contains(arc,angle,pointer))add([arc.center[0]+Math.cos(angle)*arc.radius,arc.center[1]+Math.sin(angle)*arc.radius],'edge');
  if(cadDrawingArcDistance(arc,pointer)>tolerance)continue;
  for(const path of paths){
   if(path.circle){circleHits(arc,path.circle);continue;}
   for(const boundary of [path,...(path.openings??[]).map(opening=>({outline:opening.outline,closed:true}))])for(let i=0;i<boundary.outline.length-(boundary.closed?0:1);i++)lineHits(arc,boundary.outline[i]!,boundary.outline[(i+1)%boundary.outline.length]!);
  }
  for(let other=index+1;other<arcs.length;other++)circleHits(arc,arcs[other]!,arcs[other]!);
  if(origin){
   const dx=origin[0]-arc.center[0],dy=origin[1]-arc.center[1],d=Math.hypot(dx,dy),a=Math.atan2(dy,dx);
   if(d>0)for(const theta of [a,a+Math.PI])if(contains(arc,theta))add([arc.center[0]+Math.cos(theta)*arc.radius,arc.center[1]+Math.sin(theta)*arc.radius],'perpendicular');
   if(d>=arc.radius&&d>0){const offset=Math.acos(Math.min(1,arc.radius/d));for(const theta of [a-offset,a+offset])if(contains(arc,theta))add([arc.center[0]+Math.cos(theta)*arc.radius,arc.center[1]+Math.sin(theta)*arc.radius],'tangent');}
   if(axis)lineHits(arc,origin,axis==='x'?[origin[0]+1,origin[1]]:[origin[0],origin[1]+1],false);
  }
 }
 const rank={vertex:0,midpoint:1,center:2,quadrant:3,intersection:4,perpendicular:5,tangent:6,edge:7};
 return targets.sort((a,b)=>distance(a.point,pointer)-distance(b.point,pointer)||rank[a.kind]-rank[b.kind]);
}
