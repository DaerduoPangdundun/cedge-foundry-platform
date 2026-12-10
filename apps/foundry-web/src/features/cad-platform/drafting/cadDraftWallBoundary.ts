import type {CadModelComponent,CadWall} from '../modeling/cadModelingContracts';
import {cadSketchValidation,cadSketchWallOpeningsValid,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftPath,cadDraftValidate} from './cadDraftGeometry';
import type {CadDraftError} from './cadDraftTypes';
export type CadDraftWallBoundaryHit={key:string;point:CadSketchPoint;t:number;edgeIndex?:number};
export type CadDraftWallBoundaryMode='both'|'trim'|'extend';
export type CadDraftWallBoundaryCommand={sequence:number;mode:Exclude<CadDraftWallBoundaryMode,'both'>};
/** Classify along the original directed wall axis; no mode may reverse the wall. */
export function cadDraftWallBoundaryModeHits(hits:readonly CadDraftWallBoundaryHit[],endpoint:'start'|'end',mode:CadDraftWallBoundaryMode){
 return hits.filter(hit=>{
  const trim=hit.t>0&&hit.t<1,extend=endpoint==='start'?hit.t<0:hit.t>1;
  return mode==='trim'?trim:mode==='extend'?extend:trim||extend;
 });
}
export class CadDraftWallBoundaryError extends Error{constructor(readonly reason:Exclude<CadDraftError,null>){super(reason);}}

/** Intersect the wall's infinite centreline with real finite boundary edges or an analytic circle. */
export function cadDraftWallBoundaryHits(wall:CadWall,boundary:CadModelComponent):CadDraftWallBoundaryHit[]{
 if(wall.id===boundary.id||cadDraftValidate(wall)||cadDraftValidate(boundary))return [];
 const axis=cadDraftPath(wall),path=cadDraftPath(boundary);if(!axis||!path||cadSketchValidation(axis.outline,false))return [];
 const [a,b]=axis.outline;if(!a||!b)return [];
 const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy),hits:CadDraftWallBoundaryHit[]=[];
 const add=(t:number,key:string,edgeIndex?:number)=>{
  const point:CadSketchPoint=[a[0]+t*dx,a[1]+t*dy];
  if(!Number.isFinite(t)||point.some(value=>!Number.isFinite(value)||Math.abs(value)>100000)||hits.some(hit=>Math.abs(hit.t-t)*length<=1e-9))return;
  hits.push({key,point,t,...(edgeIndex===undefined?{}:{edgeIndex})});
 };
 if(path.circle){
  const {center,radius}=path.circle,ux=dx/length,uy=dy/length,cx=center[0]-a[0],cy=center[1]-a[1],along=cx*ux+cy*uy,perpendicular=cx*uy-cy*ux,gap=radius*radius-perpendicular*perpendicular;
  if(gap>=-Number.EPSILON*64*Math.max(1,radius*radius,perpendicular*perpendicular)){const delta=Math.sqrt(Math.max(0,gap));add((along-delta)/length,'circle-0');add((along+delta)/length,'circle-1');}
 }else for(let index=0;index<path.outline.length-(path.closed?0:1);index++){
  const c=path.outline[index]!,d=path.outline[(index+1)%path.outline.length]!,ex=d[0]-c[0],ey=d[1]-c[1],det=dx*ey-dy*ex;
  if(Math.abs(det)<=Number.EPSILON*64*length*Math.hypot(ex,ey))continue;
  const cx=c[0]-a[0],cy=c[1]-a[1],s=(cx*dy-cy*dx)/det;
  if(s>=-1e-12&&s<=1+1e-12)add((cx*ey-cy*ex)/det,`edge-${index}`,index);
 }
 return hits.sort((a,b)=>a.t-b.t);
}
/** Preserve the physical opening locations when changing the start of a wall.
 * An edit which cuts through/removes an opening is rejected, never repaired by deleting it. */
export function cadDraftWallBoundaryEdit(wall:CadWall,boundary:CadModelComponent,endpoint:'start'|'end',key:string):CadWall{
 const hit=cadDraftWallBoundaryHits(wall,boundary).find(hit=>hit.key===key);if(!hit)throw new CadDraftWallBoundaryError('edge');
 const length=Math.hypot(wall.end[0]-wall.start[0],wall.end[1]-wall.start[1]);
 if(Math.abs(hit.t-(endpoint==='start'?0:1))*length<1e-9)throw new CadDraftWallBoundaryError('edge');
 return cadDraftWallEndpointAtParameter(wall,endpoint,hit.t);
}
/** Shared axis-preserving endpoint edit. Physical opening positions are retained. */
export function cadDraftWallEndpointAtParameter(wall:CadWall,endpoint:'start'|'end',t:number):CadWall{
 if(!Number.isFinite(t)||cadDraftValidate(wall))throw new CadDraftWallBoundaryError('unsupported');
 if(endpoint==='start'?t>=1:t<=0)throw new CadDraftWallBoundaryError('edge');
 if(t===(endpoint==='start'?0:1))return structuredClone(wall);
 const length=Math.hypot(wall.end[0]-wall.start[0],wall.end[1]-wall.start[1]);
 const candidate=structuredClone(wall),point:CadSketchPoint=[wall.start[0]+(wall.end[0]-wall.start[0])*t,wall.start[1]+(wall.end[1]-wall.start[1])*t];candidate[endpoint]=point;
 if(endpoint==='start'&&wall.openings)candidate.openings=wall.openings.map(opening=>{let offset=opening.offset-t*length;if(Math.abs(offset)<=Number.EPSILON*64*Math.max(1,length,opening.offset))offset=0;return {...opening,offset};});
 if(!cadSketchWallOpeningsValid(candidate))throw new CadDraftWallBoundaryError('wall_openings');
 const invalid=cadDraftValidate(candidate);if(invalid)throw new CadDraftWallBoundaryError(invalid);
 const world=cadDraftPath(candidate);if(!world)throw new CadDraftWallBoundaryError('unsupported');
 const worldInvalid=cadSketchValidation(world.outline,false);if(worldInvalid)throw new CadDraftWallBoundaryError(worldInvalid);
 return candidate;
}
