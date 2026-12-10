import type {CadModelComponent} from '../modeling/cadModelingContracts';
import type {CadModelDraftAnnotations} from '../modeling/cadModelingParameters';
import {cadValidateAlignedDimensions} from './cadDraftDxfDimensions';
import {cadValidateDraftAnnotations} from './cadDraftAnnotations';
import {cadResolveObjectAnnotations,cadValidateObjectAnnotations} from './cadDraftObjectAnnotations';

/** This failure happens before any native submission, so the candidate is retryable. */
export class CadDraftAppendAnnotationsError extends Error {}
export function cadDraftAppendAnnotations(previous:CadModelDraftAnnotations|undefined,components:readonly CadModelComponent[],created:readonly CadModelComponent[],names:Readonly<Record<string,string>>,offset:number,locale:string):CadModelDraftAnnotations{
 try{
  const annotations=cadValidateDraftAnnotations(previous?.annotations??[]),dimensions=cadValidateAlignedDimensions(previous?.dimensions??[]);
  const objectAnnotations=cadValidateObjectAnnotations([...(previous?.objectAnnotations??[]),...created.map(component=>({componentId:component.id,offset}))]);
  const resolved=cadResolveObjectAnnotations(objectAnnotations,components,names,locale,{dimensions:1000-dimensions.length,annotations:1000-annotations.length});
  if(created.some(component=>resolved.unavailableIds.includes(component.id)))throw Error('Insufficient annotation capacity or unsupported new geometry.');
  return {...previous,annotations,dimensions,objectAnnotations};
 }catch{
  throw new CadDraftAppendAnnotationsError(locale.startsWith('zh')?'无法添加关联标注，请检查标注间距、容量和构件几何。':'Cannot add linked measurements. Check annotation offset, capacity and component geometry.');
 }
}
