import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadDraftPath,cadDraftValidate} from './cadDraftGeometry';
import {cadDraftDrivingDimensions,type CadDraftDimensionAnchor} from './cadDraftDrivingDimensions';
import {cadDraftTransformComponent} from './cadDraftTransform';
import {cadSketchValidation} from '../modeling/cadSketchGeometry';

export const cadDraftNormalizedDirection=(angle:number)=>((angle%360)+360)%360;
/** Directed edge bearing in WCS XY; circular geometry has no distinguished edge. */
export function cadDraftDirection(component:CadModelComponent,index:number){
 if(!Number.isInteger(index)||index<0||!cadDraftDrivingDimensions(component)[index])return null;
 const path=cadDraftPath(component);if(!path||cadSketchValidation(path.footprint))return null;
 const points=path.outline,a=points[index],b=points[(index+1)%points.length];
 if(!a||!b)return null;
 return {start:a,end:b,degrees:cadDraftNormalizedDirection(Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI)};
}
/** Rotate the entire object around a fixed edge anchor, retaining its physical
 * shape even for an existing nonuniform TRS. Do not fake rotation by reshaping an edge. */
export function cadDraftAlignDirection(component:CadModelComponent,index:number,degrees:number,anchor:CadDraftDimensionAnchor='start'):CadModelComponent|null{
 const direction=cadDraftDirection(component,index);
 if(!direction||!Number.isFinite(degrees)||Math.abs(degrees)>360000||!['start','end','center'].includes(anchor))return null;
 const target=cadDraftNormalizedDirection(degrees),delta=((target-direction.degrees+540)%360)-180;
 if(Math.abs(delta)<1e-10)return structuredClone(component);
 const pivot=anchor==='start'?direction.start:anchor==='end'?direction.end:[direction.start[0]+(direction.end[0]-direction.start[0])/2,direction.start[1]+(direction.end[1]-direction.start[1])/2] as [number,number];
 try{
  const next=cadDraftTransformComponent(component,'rotate',{start:direction.start,current:direction.end,pivot,zoom:1,axis:null,numeric:delta,gridStep:.1});
  if(cadDraftValidate(next))return null;
  const actual=cadDraftDirection(next,index);if(!actual)return null;
  const error=((actual.degrees-target+540)%360)-180;
  return Math.abs(error)<=1e-7?next:null;
 }catch{return null;}
}
