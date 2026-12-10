import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadDraftCircle} from '../modeling/cadDraftCircle';
import {cadDraftPath,cadDraftValidate} from './cadDraftGeometry';

/** World measured lengths; authoring keeps the object's transform and extrusion. */
export function cadDraftDrivingDimensions(component:CadModelComponent):number[]{
 if(cadDraftValidate(component))return [];
 const path=cadDraftPath(component);if(!path||path.footprint.some(point=>point.some(value=>!Number.isFinite(value)||Math.abs(value)>100000)))return [];
 if(path.circle)return [path.circle.radius*2];
 const count=component.kind==='wall'?1:component.kind==='slab'?2:path.outline.length;
 return Array.from({length:count},(_,index)=>{const a=path.outline[index]!,b=path.outline[(index+1)%path.outline.length]!;return Math.hypot(b[0]-a[0],b[1]-a[1]);});
}

export type CadDraftDimensionAnchor='start'|'end'|'center';
/** One-shot world length edit. Wall openings retain their world position when
 * the start moves. Slabs retain rectangular topology; circles retain centres. */
export function cadDraftDriveDimension(component:CadModelComponent,index:number,length:number,anchor:CadDraftDimensionAnchor='start'):CadModelComponent|null{
 const lengths=cadDraftDrivingDimensions(component),old=lengths[index];
 if(!Number.isInteger(index)||old===undefined||old<=0||!Number.isFinite(length)||length<.001||length>100000)return null;
 if(!['start','end','center'].includes(anchor))return null;
 const ratio=length/old,fraction=anchor==='start'?0:anchor==='end'?1:.5;let next:CadModelComponent;
 if(component.kind==='primitive'){
  const circle=cadDraftCircle(component);if(!circle)return null;
  next={...component,radius:length/(2*circle.radialScale)};
 }else if(component.kind==='wall'){
  const dx=(component.end[0]-component.start[0])*(ratio-1),dy=(component.end[1]-component.start[1])*(ratio-1);
  const extension=Math.hypot(component.end[0]-component.start[0],component.end[1]-component.start[1])*(ratio-1);
  next={...component,start:[component.start[0]-dx*fraction,component.start[1]-dy*fraction],end:[component.end[0]+dx*(1-fraction),component.end[1]+dy*(1-fraction)],...(component.openings?{openings:component.openings.map(opening=>({...opening,offset:opening.offset+extension*fraction}))}:{})};
 }else if(component.kind==='slab'){
  next=index===0?{...component,x:component.x-component.width*(ratio-1)*fraction,width:component.width*ratio}:{...component,y:component.y-component.depth*(ratio-1)*fraction,depth:component.depth*ratio};
 }else{
  const a=component.points[index]!,end=(index+1)%component.points.length,b=component.points[end]!;
  const dx=(b[0]-a[0])*(ratio-1),dy=(b[1]-a[1])*(ratio-1);
  next={...component,points:component.points.map((p,i)=>i===index?[a[0]-dx*fraction,a[1]-dy*fraction]:i===end?[b[0]+dx*(1-fraction),b[1]+dy*(1-fraction)]:[...p])};
 }
 if(cadDraftValidate(next))return null;
 const actual=cadDraftDrivingDimensions(next)[index];
 return actual!==undefined&&Math.abs(actual-length)<=Math.max(1,length)*1e-9?next:null;
}
