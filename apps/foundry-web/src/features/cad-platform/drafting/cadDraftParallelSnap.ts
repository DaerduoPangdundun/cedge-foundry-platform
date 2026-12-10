import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import type {CadDraftSnapPath} from './cadDraftSnapTargets';
/** Optional angular aid: an infinite line through the accepted origin aligned with a visible real edge.
 * Pixel-derived tolerance limits attraction. Named snaps and explicit axes are resolved by the caller first. */
export function cadDraftParallelSnapTargets(paths:readonly CadDraftSnapPath[],pointer:CadSketchPoint,tolerance:number,origin:CadSketchPoint){
 return cadDraftEdgeDirectionSnapTargets(paths,pointer,tolerance,origin,['parallel']);
}
export function cadDraftEdgeDirectionSnapTargets<Kind extends 'parallel'|'normal'>(paths:readonly CadDraftSnapPath[],pointer:CadSketchPoint,tolerance:number,origin:CadSketchPoint,kinds:readonly Kind[]){
 const valid=(point:CadSketchPoint)=>point.length===2&&point.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000);
 if(!valid(pointer)||!valid(origin)||!Number.isFinite(tolerance)||tolerance<=0)return [];
 const targets:{point:CadSketchPoint;kind:Kind;gap:number}[]=[];
 for(const path of paths)for(const boundary of [path,...(path.openings??[]).map(opening=>({outline:opening.outline,closed:true}))]){
  for(let i=0;i<boundary.outline.length-(boundary.closed?0:1);i++){
   const a=boundary.outline[i]!,b=boundary.outline[(i+1)%boundary.outline.length]!;if(!valid(a)||!valid(b))continue;
   const length=Math.hypot(b[0]-a[0],b[1]-a[1]);if(!Number.isFinite(length)||length<1e-9)continue;
   for(const kind of kinds){
    const x=(kind==='normal'?a[1]-b[1]:b[0]-a[0])/length,y=(kind==='normal'?b[0]-a[0]:b[1]-a[1])/length,along=(pointer[0]-origin[0])*x+(pointer[1]-origin[1])*y;
    if(Math.abs(along)<=2*tolerance)continue;
    const point:CadSketchPoint=[origin[0]+along*x,origin[1]+along*y],gap=Math.hypot(point[0]-pointer[0],point[1]-pointer[1]);
    if(valid(point)&&gap<=tolerance)targets.push({point,kind,gap});
   }
  }
 }
 return targets.sort((a,b)=>a.gap-b.gap);
}
