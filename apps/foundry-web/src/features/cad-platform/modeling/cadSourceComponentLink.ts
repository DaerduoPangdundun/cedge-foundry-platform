import type {CadModelResult,CadProjectDrawing,CadSourceModelInput} from "./cadModelingContracts";
export type CadSourceComponentLink={file:CadProjectDrawing;componentId:string;entityId:string;handle:string;fingerprint:string};
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const sha=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value);
/** Only accepted, complete source provenance can bind a native component to an original entity.
 * source_model.cpp emits source-wall-(i+1) in the exact selected entity order.
 * File resource authority comes from the coupled accepted document/receipt, never a name lookup.
 */
export function cadSourceComponentLink(source:CadSourceModelInput|undefined,result:CadModelResult|null|undefined,componentId:string):CadSourceComponentLink|null{
 if(!source||!record(source.file)||!Array.isArray(source.selections)||!result||!record(result.parameters)||!Array.isArray(result.parameters.components)||result.ok!==true||!['wall','profile_extrusion','circle_extrusion'].includes(source.kind)||result.parameters.units!=="m"||!componentId||!sha(source.file.sha256)||!source.file.resourceId||!source.file.fileId)return null;
 const binding=result.source,components=result.parameters.components,selections=source.selections;
 if(!record(binding)||binding.fileId!==source.file.fileId||binding.fileName!==source.file.name||binding.sourceSha256!==source.file.sha256||binding.resourceId!==undefined&&binding.resourceId!==source.file.resourceId||binding.snapshotsTruncated===true||!Array.isArray(binding.snapshots)||!selections.length||selections.length>100||binding.snapshots.length!==selections.length||components.length!==selections.length)return null;
 if(selections.some(item=>!record(item)||typeof item.entityId!=="string"||typeof item.handle!=="string")||components.some(item=>!record(item)||typeof item.id!=="string"))return null;
 if(new Set(selections.map(item=>item.entityId)).size!==selections.length||new Set(selections.map(item=>item.handle)).size!==selections.length||new Set(components.map(item=>item.id)).size!==components.length)return null;
 for(let index=0;index<selections.length;index++){
  const selected=selections[index]!,snapshot=binding.snapshots[index],component=components[index]!;
  if((source.kind==='circle_extrusion'?(component.kind!=='primitive'||component.primitive!=='cylinder'):component.kind!==source.kind)||component.id!==`source-${source.kind==='wall'?'wall':source.kind==='circle_extrusion'?'circle':'profile'}-${index+1}`||!selected.entityId||!selected.handle||!sha(selected.fingerprint)||!record(snapshot)||snapshot.entityId!==selected.entityId||snapshot.handle!==selected.handle||snapshot.fingerprint!==selected.fingerprint||!sha(snapshot.snapshotId))return null;
 }
 const index=components.findIndex(item=>item.id===componentId);if(index<0)return null;
 const selected=selections[index]!;
 return {file:{...source.file},componentId,entityId:selected.entityId,handle:selected.handle,fingerprint:selected.fingerprint};
}
