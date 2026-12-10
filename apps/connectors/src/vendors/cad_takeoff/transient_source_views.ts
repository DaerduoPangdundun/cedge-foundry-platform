import {BuildingModelError} from './modeling/contract.js';
import {parseQuantitySourceInput,type TransientQuantityExportInput} from './transient_quantity_export.js';
export const CAD_SOURCE_VIEW_IDENTITY_PATH='/cad/transient-view-identity';
export const CAD_SOURCE_VIEW_CANDIDATES_PATH='/cad/transient-view-candidates';

export interface TransientSourceViewInput extends TransientQuantityExportInput {
 frameLayer:string;titleLayer:string;layoutName:string;includeLineFrames?:boolean;
}
/** Only a registered-source token and literal source selection cross this port. */
export function parseTransientSourceViewInput(value:unknown):TransientSourceViewInput {
 const invalid=():never=>{throw new BuildingModelError('cad_source_view_invalid','A registered original source, pinned identity and layout/layer selection are required.',400);};
 if(!value||typeof value!=='object'||Array.isArray(value))return invalid();
 const v=value as Record<string,unknown>,selection=['frameLayer','titleLayer','layoutName'];
 if(Object.keys(v).some(k=>!['sourceToken','sourceSha256','projectUnitPolicy','identity','includeLineFrames',...selection].includes(k))
  ||v.includeLineFrames!==undefined&&typeof v.includeLineFrames!=='boolean'
  ||selection.some(k=>typeof v[k]!=='string'||!v[k]||v[k]!==v[k].trim()||v[k].length>256||/[\u0000-\u001f]/u.test(v[k])))return invalid();
 const base=parseQuantitySourceInput({sourceToken:v.sourceToken,sourceSha256:v.sourceSha256,projectUnitPolicy:v.projectUnitPolicy,identity:v.identity},true);
 return {...base,frameLayer:v.frameLayer as string,titleLayer:v.titleLayer as string,layoutName:v.layoutName as string,...(v.includeLineFrames===true?{includeLineFrames:true}:{})};
}
