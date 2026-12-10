import type {CadModelComponent,CadProfile} from '../modeling/cadModelingContracts';
import {cadSketchOutline,cadSketchValidation} from '../modeling/cadSketchGeometry';
import {cadDraftPath,cadDraftValidate} from './cadDraftGeometry';

/** Explicit native type conversion: keep identity, local frame, elevation and
 * extrusion; only replace rectangle parameters with their exact four corners. */
export function cadDraftEditableProfile(component:CadModelComponent):CadProfile|null{
 if(component.kind!=='slab'||cadDraftValidate(component)||!Number.isFinite(component.base)||Math.abs(component.base)>100000||!Number.isFinite(component.height)||component.height<.001||component.height>100000)return null;
 const candidate:CadProfile={id:component.id,kind:'profile_extrusion',points:cadSketchOutline(component).map(point=>[...point]),base:component.base,height:component.height,...(component.cuts?{cuts:structuredClone(component.cuts)}:{}),...(component.transform?{transform:structuredClone(component.transform)}:{})};
 const path=cadDraftPath(candidate);
 return cadDraftValidate(candidate)||!path||cadSketchValidation(path.outline,true)?null:candidate;
}
export function cadDraftEditableProfileLabel(locale:string){return locale==='zh-HK'?'樓板轉為可編輯輪廓':locale.startsWith('zh')?'楼板转为可编辑轮廓':'Convert slab to editable outline';}
