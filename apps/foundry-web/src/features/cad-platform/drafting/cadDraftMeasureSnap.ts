import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import type {CadDraftPath} from './cadDraftGeometry';
import {cadDraftSnapTargets} from './cadDraftSnapTargets';

/** Rulers snap to actual displayed geometry, including wall faces, without
 * rounding world coordinates to the drawing grid or changing the document. */
export function cadDraftMeasureSnap(paths:readonly CadDraftPath[],point:CadSketchPoint,tolerance:number):{point:CadSketchPoint;kind:'vertex'|'midpoint'|'intersection'|'center'|'quadrant'|'edge'|null}{
 if(!point.every(Number.isFinite)||!Number.isFinite(tolerance)||tolerance<0)return {point:[...point],kind:null};
 const outlines=paths.flatMap(path=>[{outline:path.outline,closed:path.closed,openings:path.openings,...(path.circle?{circle:path.circle}:{})},...(!path.circle?[{outline:path.footprint,closed:true}]:[])]);
 const target=cadDraftSnapTargets(outlines,point,tolerance)[0];if(target)return target;
 let nearest:CadSketchPoint|undefined,best=tolerance;
 const consider=(candidate:CadSketchPoint)=>{const distance=Math.hypot(candidate[0]-point[0],candidate[1]-point[1]);if(candidate.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000)&&distance<=best&&(!nearest||distance<best)){nearest=candidate;best=distance;}};
 for(const path of paths){
  if(path.circle){const {center,radius}=path.circle,dx=point[0]-center[0],dy=point[1]-center[1],length=Math.hypot(dx,dy);if(length>0)consider([center[0]+dx/length*radius,center[1]+dy/length*radius]);continue;}
  for(const [points,closed]of [[path.outline,path.closed],[path.footprint,true],...(path.openings??[]).map(opening=>[opening.outline,true] as const)] as const){
   for(let index=0;index<points.length-(closed?0:1);index++){
    const a=points[index]!,b=points[(index+1)%points.length]!,dx=b[0]-a[0],dy=b[1]-a[1],square=dx*dx+dy*dy;
    if(!square)continue;const t=Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/square));consider([a[0]+t*dx,a[1]+t*dy]);
   }
  }
 }
 return nearest?{point:nearest,kind:'edge'}:{point:[...point],kind:null};
}
