import type {CadModelComponent,CadModelParameters,CadModelResult,CadSourceModelInput} from '../modeling/cadModelingContracts';
import {cadDraftQuantities,cadDraftWallFaceQuantities} from '../modeling/cadDraftQuantities';
import {cadDisplayObjectName} from '../i18n/cadEditorCopy';
export type CadGeometryQuantityRow={componentId:string;name:string;kind:CadModelComponent['kind'];status:'measured'|'partial'|'unavailable';reason:string|null;areaM2:number|null;perimeterM:number|null;centrelineM:number|null;grossWallFaceM2:number|null;openingDeductionM2:number|null;netWallFaceM2:number|null;nativeVolumeM3:number|null};
function canonical(value:unknown):unknown{
 if(Array.isArray(value))return value.map(canonical);
 return value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)])):value;
}
export function cadDraftQuantitySchedule(input:{projectId:string;parameters:CadModelParameters;names:Readonly<Record<string,string>>;locale:string;selectedIds?:readonly string[];result?:CadModelResult|null;source?:CadSourceModelInput;historyEntryId?:string|null}){
 const {parameters,result}=input,ids=input.selectedIds?new Set(input.selectedIds):null;
 if(parameters.units!=='m'||new Set(parameters.components.map(component=>component.id)).size!==parameters.components.length||ids&&(ids.size!==input.selectedIds!.length||[...ids].some(id=>!parameters.components.some(component=>component.id===id))))throw Error('Invalid geometry quantity selection.');
 const nativeCurrent=Boolean(result?.geometry.valid&&JSON.stringify(canonical(result.parameters))===JSON.stringify(canonical(parameters)));
 const rows:CadGeometryQuantityRow[]=parameters.components.filter(component=>!ids||ids.has(component.id)).map(component=>{
  const q=cadDraftQuantities(component),face=q.ok&&component.kind==='wall'?cadDraftWallFaceQuantities(component):undefined;
  const native=nativeCurrent?result!.components.filter(part=>part.id===component.id&&part.kind===component.kind):[],volume=native.length===1?native[0]!.geometry.volumeM3:undefined;
  return {componentId:component.id,name:cadDisplayObjectName(input.names,component,input.locale),kind:component.kind,status:!q.ok?'unavailable':component.kind==='wall'&&!face?'partial':'measured',reason:!q.ok?q.reason:component.kind==='wall'&&!face?'invalid-wall-openings':null,areaM2:q.ok?q.areaM2:null,perimeterM:q.ok?q.perimeterM:null,centrelineM:q.ok?q.centerlineLengthM??null:null,grossWallFaceM2:face?.grossM2??null,openingDeductionM2:face?.openingM2??null,netWallFaceM2:face?.netM2??null,nativeVolumeM3:typeof volume==='number'&&Number.isFinite(volume)&&volume>=0?volume:null};
 });
 const sum=(field:keyof CadGeometryQuantityRow)=>{const values=rows.map(row=>row[field]).filter((value):value is number=>typeof value==='number');const total=values.reduce((total,value)=>total+value,0);return {count:values.length,value:values.length&&Number.isFinite(total)?total:null};};
 return {format:'cedge.cad.geometry-quantities' as const,version:1,generatedAt:new Date().toISOString(),projectId:input.projectId,scope:ids?'selected':'all',measurementBasis:'world_metres',overlapPolicy:'sum_per_object',wallFaceBasis:'one_side_openings_deducted',professionalBoq:false,historyEntryId:input.historyEntryId??null,nativeModelDigest:nativeCurrent?result!.modelDigest:null,source:input.source?structuredClone(input.source):null,rows,totals:{objects:rows.length,measuredObjects:rows.filter(row=>row.status==='measured').length,unavailableObjects:rows.filter(row=>row.status==='unavailable').length,partialObjects:rows.filter(row=>row.status==='partial').length,areaM2:sum('areaM2'),perimeterM:sum('perimeterM'),centrelineM:sum('centrelineM'),grossWallFaceM2:sum('grossWallFaceM2'),openingDeductionM2:sum('openingDeductionM2'),netWallFaceM2:sum('netWallFaceM2'),nativeVolumeM3:sum('nativeVolumeM3')}};
}
export type CadGeometryQuantitySchedule=ReturnType<typeof cadDraftQuantitySchedule>;
/** Text cells are formula-safe for spreadsheet clients. JSON preserves exact names. */
export function cadDraftQuantityCsv(report:CadGeometryQuantitySchedule){
 const cell=(value:unknown)=>{if(value===null||value===undefined)return '';if(typeof value==='number')return String(value);let text=String(value);if(/^\s*[=+\-@\t\r\n]/u.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';};
 const fields=['componentId','name','kind','status','reason','areaM2','perimeterM','centrelineM','grossWallFaceM2','openingDeductionM2','netWallFaceM2','nativeVolumeM3'] as const;
 const headers=['project_id','scope','basis','professional_boq','native_model_digest','source_file_id','source_sha256','source_scale_to_metres','component_id','name','kind','status','reason','area_m2','perimeter_m','centreline_m','gross_wall_face_m2','opening_deduction_m2','net_wall_face_m2','native_volume_m3'];
 return '\uFEFF'+[headers.map(cell).join(','),...report.rows.map(row=>[report.projectId,report.scope,report.measurementBasis,false,report.nativeModelDigest,report.source?.file.fileId,report.source?.file.sha256,report.source?.confirmedScaleToMeters,...fields.map(field=>row[field])].map(cell).join(','))].join('\r\n')+'\r\n';
}
