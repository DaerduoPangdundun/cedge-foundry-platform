import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadDraftQuantities,cadDraftWallFaceQuantities} from '../modeling/cadDraftQuantities';
import {cadDisplayObjectName} from '../i18n/cadEditorCopy';
import {cadDraftPath,cadDraftValidate} from './cadDraftGeometry';
import {cadValidateDraftAnnotations,type CadDraftAnnotation} from './cadDraftAnnotations';
import {cadValidateAlignedDimensions,type CadDraftAlignedDimension} from './cadDraftDxfDimensions';
export type CadDraftObjectAnnotation={componentId:string;offset:number};
export type CadDraftMeasurementTarget={componentId:string;index:number};
export function cadValidateObjectAnnotations(value:unknown):CadDraftObjectAnnotation[]{
 if(!Array.isArray(value)||value.length>100)throw Error('Invalid object annotations.');
 const seen=new Set<string>();return Array.from(value,item=>{
  if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).length!==2||!Object.hasOwn(item,'componentId')||!Object.hasOwn(item,'offset'))throw Error('Invalid object annotation.');
  const {componentId,offset}=item as Record<string,unknown>;
  if(typeof componentId!=='string'||!componentId.trim()||componentId.length>100||/[\u0000-\u001f\u007f]/u.test(componentId)||seen.has(componentId)||typeof offset!=='number'||!Number.isFinite(offset)||offset<.001||offset>10000)throw Error('Invalid object annotation.');
  seen.add(componentId);return {componentId,offset};
 });
}

/** Persist links, resolve values from the current accepted geometry. Missing or
 * unsupported targets produce no stale measurements, and are explicitly reported. */
export function cadResolveObjectAnnotations(links:readonly CadDraftObjectAnnotation[],components:readonly CadModelComponent[],names:Readonly<Record<string,string>>,locale:string,limits={dimensions:1000,annotations:1000}){
 const dimensions:CadDraftAlignedDimension[]=[],annotations:CadDraftAnnotation[]=[],unavailableIds:string[]=[];
 const targets={notes:new Map<CadDraftAnnotation,string>(),dimensions:new Map<CadDraftAlignedDimension,string>(),measurements:new Map<CadDraftAlignedDimension,CadDraftMeasurementTarget>()};
 const zh=locale.startsWith('zh'),number=(n:number)=>String(Number(n.toPrecision(8)));
 for(const link of links){
  try{
   const component=components.find(c=>c.id===link.componentId),path=component&&cadDraftPath(component),q=component&&cadDraftQuantities(component);
   if(!component||!path||!q?.ok||cadDraftValidate(component))throw Error('Unsupported annotation target.');
   const generated:CadDraftAlignedDimension[]=[],points=path.circle?[[path.circle.center[0]-path.circle.radius,path.circle.center[1]],[path.circle.center[0]+path.circle.radius,path.circle.center[1]]] as [number,number][]:path.outline;
   let text=cadDisplayObjectName(names,component,locale);
   if(component.kind==='wall'){
    generated.push({start:points[0]!,end:points[1]!,offset:link.offset+q.areaM2/(q.centerlineLengthM??1)/2});
    const face=cadDraftWallFaceQuantities(component);if(!face)throw Error('Invalid wall openings.');
    text+=`\n${zh?'中心线长':'Centreline'} ${number(q.centerlineLengthM!)} m\n${zh?'单侧净立面':'Net one-side face'} ${number(face.netM2)} m²\n${zh?'洞口扣减':'Opening deduction'} ${number(face.openingM2)} m²`;
   }else{
    if(path.circle){generated.push({start:points[0]!,end:points[1]!,offset:path.circle.radius+link.offset});text+=`\nD ${number(2*path.circle.radius)} m`;}
    else{
     const origin=points[0]!,signed=points.reduce((sum,a,i)=>{const b=points[(i+1)%points.length]!;return sum+(a[0]-origin[0])*(b[1]-origin[1])-(b[0]-origin[0])*(a[1]-origin[1]);},0);
     points.forEach((point,index)=>generated.push({start:point,end:points[(index+1)%points.length]!,offset:signed>0?-link.offset:link.offset}));
    }
    text+=`\n${zh?'几何面积':'Geometric area'} ${number(q.areaM2)} m²\n${zh?'周长':'Perimeter'} ${number(q.perimeterM)} m`;
   }
   const all=path.circle?[...points,[path.circle.center[0],path.circle.center[1]+path.circle.radius] as [number,number]]:path.outline;
   const minX=Math.min(...all.map(p=>p[0])),maxX=Math.max(...all.map(p=>p[0])),minY=Math.min(...all.map(p=>p[1])),maxY=Math.max(...all.map(p=>p[1]));
   const label:CadDraftAnnotation={id:`cad-auto-${link.componentId}`,kind:'mtext',position:[minX+(maxX-minX)*.1,(minY+maxY)/2],text,height:Math.max(.01,Math.min(.15,Math.max(maxX-minX,maxY-minY)/30)),rotationDegrees:0,layer:'CEDGE_QUANTITY_LABEL',width:Math.max(.1,Math.min(4,Math.max(maxX-minX,maxY-minY)))};
   const checked=cadValidateAlignedDimensions(generated);cadValidateDraftAnnotations([label]);
   if(dimensions.length+checked.length>limits.dimensions||annotations.length+1>limits.annotations)throw Error('Annotation capacity reached.');
   dimensions.push(...checked);annotations.push(label);
   targets.notes.set(label,component.id);checked.forEach((dimension,index)=>{targets.dimensions.set(dimension,component.id);targets.measurements.set(dimension,{componentId:component.id,index:component.kind==='slab'?index%2:index});});
  }catch{unavailableIds.push(link.componentId);}
 }
 return {dimensions,annotations,unavailableIds,targets};
}

export function cadObjectAnnotationCopy(locale:string){
 const zh=locale.startsWith('zh');return zh?{title:'关联量测标注',add:'标注选中构件',remove:'移除选中构件的关联标注',offset:'尺寸线间距 (m)',note:'边长、直径与几何量随构件更新；墙面为单侧净立面，洞口已扣除。这些量不代替专业计量规则。',unavailable:'部分标注目标已删除、不支持或超出标注容量；相应旧数值已隐藏。',invalid:'请选择有效的水平墙、楼板、封闭轮廓或圆；检查间距、范围与标注容量。'}:{title:'Linked measurement annotations',add:'Annotate selected objects',remove:'Remove selected linked annotations',offset:'Dimension offset (m)',note:'Lengths, diameter and geometric quantities follow the objects. Wall face is one side, with openings deducted. Professional measurement rules still apply.',unavailable:'Some targets are missing, unsupported or exceed annotation capacity. Their old values are hidden.',invalid:'Select valid horizontal walls, slabs, closed profiles or circles. Check offset, bounds and annotation capacity.'};
}
