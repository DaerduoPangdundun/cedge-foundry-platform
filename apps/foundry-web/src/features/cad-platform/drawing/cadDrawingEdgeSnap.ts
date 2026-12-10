import type {CadDraftSnapPath} from '../drafting/cadDraftSnapTargets';
import type {CadDrawingPoint as Point} from './cadDrawingDocument';
import {createCadDrawingBoundaryPredicates} from './cadDrawingBoundaryPredicates';
export type CadDrawingEdgeSnapTarget={point:Point;kind:'edge'};
const auxiliary=(p:unknown):p is Point=>Array.isArray(p)&&p.length===2&&[0,1].every(i=>Object.hasOwn(p,i)&&typeof p[i]==='number'&&Number.isFinite(p[i]));
const point=(p:unknown):p is Point=>auxiliary(p)&&p.every(value=>Math.abs(value)<=100000);
/** Nearest points on finite straight edges and true circles. Circle display
 * outlines are deliberately ignored. Axis constraints intersect the analytic
 * geometry, rather than rejecting an unconstrained projection afterwards. */
export function cadDrawingEdgeSnapTargets(paths:readonly CadDraftSnapPath[],pointer:Point,tolerance:number,origin?:Point,axis?:'x'|'y'|null):CadDrawingEdgeSnapTarget[]{
 if(!Array.isArray(paths)||!auxiliary(pointer)||!Number.isFinite(tolerance)||tolerance<0||origin!==undefined&&!auxiliary(origin)||axis!==undefined&&axis!==null&&axis!=='x'&&axis!=='y')return[];
 const targets:CadDrawingEdgeSnapTarget[]=[],seen=new Set<string>();const constrained=!!axis&&origin!==undefined,fixed=axis==='x'?1:0,free=fixed===0?1:0;
 const add=(p:Point)=>{if(!point(p)||Math.hypot(p[0]-pointer[0],p[1]-pointer[1])>tolerance)return;const key=`${p[0]},${p[1]}`;if(!seen.has(key)){seen.add(key);targets.push({point:[...p],kind:'edge'});}};
 const nearest=(a:Point,b:Point,p:Point):Point=>{const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy),ux=dx/length,uy=dy/length,along=(p[0]-a[0])*ux+(p[1]-a[1])*uy;if(along<=0)return[...a];if(along>=length)return[...b];return[a[0]+along*ux,a[1]+along*uy];};
 const segment=(a:Point,b:Point)=>{
  if(!point(a)||!point(b)||a[0]===b[0]&&a[1]===b[1])return;
  if(!constrained){add(nearest(a,b,pointer));return;}
  const coordinate=origin![fixed];if(coordinate<Math.min(a[fixed],b[fixed])||coordinate>Math.max(a[fixed],b[fixed]))return;
  if(a[fixed]===b[fixed]){add(nearest(a,b,pointer));return;}
  if(coordinate===a[fixed]){add(a);return;}if(coordinate===b[fixed]){add(b);return;}
  const t=(coordinate-a[fixed])/(b[fixed]-a[fixed]),p:Point=[0,0];p[fixed]=coordinate;p[free]=a[free]+t*(b[free]-a[free]);add(p);
 };
 const outline=(points:readonly Point[],closed:boolean)=>{if(!Array.isArray(points))return;for(let i=0,n=closed?points.length:points.length-1;i<n;i++)segment(points[i]!,points[(i+1)%points.length]!);};
 let predicates:ReturnType<typeof createCadDrawingBoundaryPredicates>|undefined;
 for(const path of paths){
  if(path.circle){const {center,radius}=path.circle;if(!point(center)||!Number.isFinite(radius)||radius<=0)continue;
   if(!constrained){const dx=pointer[0]-center[0],dy=pointer[1]-center[1],length=Math.hypot(dx,dy);if(length!==0)add([center[0]+radius*(dx/length),center[1]+radius*(dy/length)]);}
   else{const foot:Point=[...center];foot[fixed]=origin![fixed];predicates??=createCadDrawingBoundaryPredicates();const sign=predicates.pointCircle(foot,center,radius);if(sign>0)continue;const d=Math.abs(foot[fixed]-center[fixed]),square=(radius-d)*(radius+d);if(sign<0&&(!Number.isFinite(square)||square<=0))continue;const height=sign===0?0:Math.sqrt(square);const first:Point=[...foot];first[free]=center[free]-height;add(first);if(height!==0){const second:Point=[...foot];second[free]=center[free]+height;add(second);}}
  }else outline(path.outline,path.closed);
  for(const opening of path.openings??[])outline(opening.outline,true);
 }
 return targets.map((target,index)=>({target,index,distance:Math.hypot(target.point[0]-pointer[0],target.point[1]-pointer[1])})).sort((a,b)=>a.distance-b.distance||a.index-b.index).map(item=>item.target);
}
