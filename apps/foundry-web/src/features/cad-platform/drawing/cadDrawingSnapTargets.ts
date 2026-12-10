import {cadDrawingEllipseSnapTargets,type CadDrawingEllipseSnapReferences,type CadDrawingEllipseSnapIssue} from './cadDrawingEllipseSnap';
import {cadDrawingEdgeSnapTargets} from './cadDrawingEdgeSnap';
import type {CadDrawingEntity,CadDrawingPoint as Point} from './cadDrawingDocument';
import {cadDraftSnapTargets,type CadDraftSnapPath} from '../drafting/cadDraftSnapTargets';
import {cadDraftPrecisionSnapTargets} from '../drafting/cadDraftPrecisionSnap';
import {cadDraftEdgeDirectionSnapTargets} from '../drafting/cadDraftParallelSnap';
import {cadDrawingArcSnapTargets} from './cadDrawingArcSnap';
export const cadDrawingSnapKinds=['vertex','midpoint','intersection','center','quadrant','perpendicular','tangent','edge','parallel','normal'] as const;
export type CadDrawingSnapKind=typeof cadDrawingSnapKinds[number];
export type CadDrawingSnapTarget={point:Point;kind:CadDrawingSnapKind};
export type CadDrawingSnapCandidatesInput={paths:readonly CadDraftSnapPath[];directionPaths?:readonly CadDraftSnapPath[];arcs:readonly Extract<CadDrawingEntity,{kind:'arc'}>[];pointer:Point;tolerance:number;origin?:Point;axis?:'x'|'y'|null;kinds?:readonly CadDrawingSnapKind[];ellipses?:readonly Extract<CadDrawingEntity,{kind:'ellipse'}>[];ellipseAnchors?:readonly CadDrawingSnapTarget[];ellipseMaxWork?:number;ellipseReferences?:CadDrawingEllipseSnapReferences};
const finite=(point:unknown):point is Point=>Array.isArray(point)&&point.length===2&&[0,1].every(index=>Object.hasOwn(point,index)&&typeof point[index]==='number'&&Number.isFinite(point[index]));
/** Settings adapter only: existing analytic providers retain their mathematics.
 * Base-kind eligibility is supplied before its coordinate deduplication, so an
 * inactive vertex cannot hide an active midpoint at the same point. No grid
 * candidates or geometric approximations are introduced by these settings. */
export function cadDrawingSnapCandidates(input:CadDrawingSnapCandidatesInput):{targets:CadDrawingSnapTarget[];intersectionLimited:boolean;ellipseSnap?:{complete:boolean;issues:CadDrawingEllipseSnapIssue[]}}{
 const empty=()=>({targets:[] as CadDrawingSnapTarget[],intersectionLimited:false});
 if(!input||!Array.isArray(input.paths)||!Array.isArray(input.arcs)||input.ellipses!==undefined&&!Array.isArray(input.ellipses)||input.ellipseAnchors!==undefined&&!Array.isArray(input.ellipseAnchors)||!finite(input.pointer)||!Number.isFinite(input.tolerance)||input.tolerance<0||input.origin!==undefined&&!finite(input.origin)||input.axis!==undefined&&input.axis!==null&&input.axis!=='x'&&input.axis!=='y'||input.kinds!==undefined&&!Array.isArray(input.kinds))return empty();
 const enabled=new Set<CadDrawingSnapKind>(input.kinds??cadDrawingSnapKinds),allowed=(kind:CadDrawingSnapKind)=>enabled.has(kind);if(!cadDrawingSnapKinds.some(allowed))return empty();
 const {paths,arcs,pointer,tolerance,origin,axis}=input;let intersectionLimited=false;
 const targets:CadDrawingSnapTarget[]=[...cadDraftSnapTargets(paths,pointer,tolerance,allowed,diagnostics=>{intersectionLimited=allowed('intersection')&&diagnostics.intersectionLimited;})];
 if(origin&&(allowed('perpendicular')||allowed('tangent')))targets.push(...cadDraftPrecisionSnapTargets(paths,pointer,tolerance,origin).filter(target=>allowed(target.kind)));
 if((['vertex','midpoint','intersection','center','quadrant','perpendicular','tangent','edge'] as const).some(allowed))targets.push(...cadDrawingArcSnapTargets(arcs,paths,pointer,tolerance,origin,axis).filter(target=>allowed(target.kind)));
 if(allowed('edge'))targets.push(...cadDrawingEdgeSnapTargets(paths,pointer,tolerance,origin,axis));
 const compatible=targets.filter(target=>allowed(target.kind)&&(!axis||!origin||Math.abs(target.point[axis==='x'?1:0]-origin[axis==='x'?1:0])<1e-8));
 // Infinite directions through the last point can originate at a remote edge.
 if(!axis&&origin){const kinds=(['parallel','normal'] as const).filter(allowed);if(kinds.length)compatible.push(...cadDraftEdgeDirectionSnapTargets(input.directionPaths??paths,pointer,tolerance,origin,kinds).map(target=>({point:target.point,kind:target.kind})));}
 let ellipseSnap:{complete:boolean;issues:CadDrawingEllipseSnapIssue[]}|undefined;
 if(input.ellipses?.length){
  // Canvas supplies its existing memoized authored anchors. Other callers can
  // use the same provider directly without preparing a display/snap cache.
  const providerKinds=[...enabled].filter(kind=>!input.ellipseAnchors||!['vertex','midpoint','center','quadrant'].includes(kind));
  const result=cadDrawingEllipseSnapTargets({ellipses:input.ellipses,paths,pointer,tolerance,origin,axis,kinds:providerKinds,maxWork:input.ellipseMaxWork,references:input.ellipseReferences});
  ellipseSnap={complete:result.complete,issues:result.issues};
  if(input.ellipseAnchors)compatible.push(...input.ellipseAnchors.filter(target=>allowed(target.kind)&&Math.hypot(target.point[0]-pointer[0],target.point[1]-pointer[1])<=tolerance&&(!axis||!origin||Math.abs(target.point[axis==='x'?1:0]-origin[axis==='x'?1:0])<1e-8)));
  compatible.push(...result.targets.filter(target=>allowed(target.kind)));
 }
 const distance=(point:Point)=>Math.hypot(point[0]-pointer[0],point[1]-pointer[1]);return{targets:compatible.map((target,index)=>({target,index})).sort((a,b)=>distance(a.target.point)-distance(b.target.point)||a.index-b.index).map(({target})=>({point:[...target.point],kind:target.kind})),intersectionLimited,...(ellipseSnap?{ellipseSnap}:{})};
}
