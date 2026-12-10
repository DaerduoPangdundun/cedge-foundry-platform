import type {CadCompleteProjectionEnginePort,CadQuantityExportIdentity} from './cad_quantity_export_contract.js';
/** Independent platform contract for native space_schema; no arbitrary table/schema admission. */
export const CAD_COMPLETE_AREA_FIELDS=Object.freeze([
 'spaceId','drawingId','entityType','containerType','containerName','layer','areaRaw','areaNormalizedM2',
 'perimeterRaw','centroidX','centroidY','primaryLabel','primaryLabelHeight','labelCount','labelsJson',
 'unitSource','methodVersion','legacySpaceId','spaceIdentityVersion','identityEvidenceJson','sourceFrameId','scopeStatus','scopeReviewJson'
] as const);
export interface CadAreaExportReceipt {
 kind:'cad.complete-area-export.v1';format:'cad.area-string-cells.jsonl.v1';schema:Array<{name:string;type:string}>;
 sourceSha256:string;runtimeSha256:string;unitPolicySha256:string;sceneVersion:string;
 rowCount:number;sizeBytes:number;sha256:string;
}
export interface CadAreaExportEnginePort extends CadCompleteProjectionEnginePort<CadAreaExportReceipt> {}
export function validateCadAreaExportReceipt(value:unknown,expected:CadQuantityExportIdentity):CadAreaExportReceipt {
 const fail=():never=>{throw Error('Invalid complete area export declaration');};
 if(![expected.sourceSha256,expected.runtimeSha256,expected.unitPolicySha256,expected.kernelSha256]
  .every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v))||!['cad-scene.v1','cad-scene.v2'].includes(expected.sceneVersion))return fail();
 if(!value||typeof value!=='object'||Array.isArray(value))return fail();const v=value as Record<string,unknown>;
 if(v.kind!=='cad.complete-area-export.v1'||v.format!=='cad.area-string-cells.jsonl.v1'
  ||v.sourceSha256!==expected.sourceSha256||v.runtimeSha256!==expected.runtimeSha256||v.unitPolicySha256!==expected.unitPolicySha256||v.sceneVersion!==expected.sceneVersion
  ||typeof v.rowCount!=='number'||!Number.isSafeInteger(v.rowCount)||v.rowCount<0||v.rowCount>100000
  ||typeof v.sizeBytes!=='number'||!Number.isSafeInteger(v.sizeBytes)||v.sizeBytes<0||v.sizeBytes>128*1024*1024
  ||typeof v.sha256!=='string'||!/^[a-f0-9]{64}$/.test(v.sha256)||!Array.isArray(v.schema)||v.schema.length!==23)return fail();
 const doubles=new Set([6,7,8,9,10,12,13]);
 const schema=v.schema.map((field,i)=>{
  if(!field||typeof field!=='object'||Array.isArray(field))return fail();const f=field as Record<string,unknown>,type=doubles.has(i)?'DOUBLE':'CHAR';
  if(f.name!==CAD_COMPLETE_AREA_FIELDS[i]||f.type!==type)return fail();return {name:CAD_COMPLETE_AREA_FIELDS[i]!,type};
 });
 return {kind:v.kind,format:v.format,schema,sourceSha256:expected.sourceSha256,runtimeSha256:expected.runtimeSha256,
  unitPolicySha256:expected.unitPolicySha256,sceneVersion:expected.sceneVersion,rowCount:v.rowCount,sizeBytes:v.sizeBytes,sha256:v.sha256};
}
