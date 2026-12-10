import type {CadCompleteAreaExportMetadata} from './service_complete_area.js';
import type {CadCompleteQuantityIdentity} from './service_complete_quantity.js';
import {CAD_COMPLETE_AREA_SCHEMA} from './service_preview_gzip_artifact.js';
import {cadQuantityHash,type TransientQuantityIdentityInput,type TransientQuantityExportInput} from './transient_quantity_export.js';
import {BuildingModelError} from './modeling/contract.js';
export const CAD_AREA_IDENTITY_PATH='/cad/transient-area-identity';
export const CAD_AREA_EXPORT_PATH='/cad/transient-area-export';
/** Identity/source admission is deliberately the same strict wire schema for both exports. */
export type TransientAreaIdentityInput=TransientQuantityIdentityInput;
export type TransientAreaExportInput=TransientQuantityExportInput;
export function cleanAreaExportMetadata(value:unknown,identity:CadCompleteQuantityIdentity):CadCompleteAreaExportMetadata {
 const invalid=():never=>{throw new BuildingModelError('cad_area_request_invalid','Invalid complete area metadata.',400);};
 if(!value||typeof value!=='object'||Array.isArray(value))return invalid();const v=value as Record<string,unknown>;
 if(v.kind!=='cad.complete-area-export.v1'||v.format!=='cad.area-string-cells.jsonl.v1'
  ||v.sourceSha256!==identity.sourceSha256||v.runtimeSha256!==identity.runtimeSha256||v.unitPolicySha256!==identity.unitPolicySha256||v.sceneVersion!==identity.sceneVersion
  ||!cadQuantityHash(v.sha256)||typeof v.rowCount!=='number'||!Number.isSafeInteger(v.rowCount)||v.rowCount<0||v.rowCount>200000
  ||typeof v.sizeBytes!=='number'||!Number.isSafeInteger(v.sizeBytes)||v.sizeBytes<0||v.sizeBytes>128*1024*1024
  ||!Array.isArray(v.schema)||v.schema.length!==CAD_COMPLETE_AREA_SCHEMA.length)return invalid();
 const schema=v.schema.map((field,index)=>{
  if(!field||typeof field!=='object'||Array.isArray(field))return invalid();const f=field as Record<string,unknown>,expected=CAD_COMPLETE_AREA_SCHEMA[index]!;
  if(f.name!==expected[0]||f.type!==expected[1])return invalid();return {name:expected[0],type:expected[1]};
 });
 return {kind:v.kind,format:v.format,schema,rowCount:v.rowCount,sizeBytes:v.sizeBytes,sha256:v.sha256,
  sourceSha256:identity.sourceSha256,runtimeSha256:identity.runtimeSha256,unitPolicySha256:identity.unitPolicySha256,sceneVersion:identity.sceneVersion};
}
