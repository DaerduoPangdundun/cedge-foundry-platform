import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import type {CadDraftSnapPath,CadDraftSnapTarget} from './cadDraftSnapTargets';
/** Closest actual finite edge, with analytic circles and no display tessellation. */
export function cadDraftNearestEdge(paths:readonly CadDraftSnapPath[],point:CadSketchPoint,tolerance:number):CadDraftSnapTarget|undefined{
 if(!point.every(Number.isFinite)||!Number.isFinite(tolerance)||tolerance<0)return;
 let nearest:CadSketchPoint|undefined,best=tolerance;
 const consider=(candidate:CadSketchPoint)=>{const distance=Math.hypot(candidate[0]-point[0],candidate[1]-point[1]);if(candidate.every(v=>Number.isFinite(v)&&Math.abs(v)<=100000)&&distance<=best&&(!nearest||distance<best)){nearest=candidate;best=distance;}};
 for(const path of paths){
  if(path.circle){const {center,radius}=path.circle,dx=point[0]-center[0],dy=point[1]-center[1],length=Math.hypot(dx,dy);if(length>0&&Number.isFinite(radius)&&radius>0)consider([center[0]+dx/length*radius,center[1]+dy/length*radius]);}
  for(const {outline,closed} of [...(!path.circle?[path]:[]),...(path.openings??[]).map(opening=>({outline:opening.outline,closed:true}))]){
   for(let index=0;index<outline.length-(closed?0:1);index++){
    const a=outline[index]!,b=outline[(index+1)%outline.length]!,dx=b[0]-a[0],dy=b[1]-a[1],square=dx*dx+dy*dy;
    if(!Number.isFinite(square)||square<=0)continue;
    const t=Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/square));consider([a[0]+t*dx,a[1]+t*dy]);
   }
  }
 }
 return nearest?{point:nearest,kind:'edge'}:undefined;
}
