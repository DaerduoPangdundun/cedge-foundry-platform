import type {PlatformOperationContext} from '../../operations/platform_operation_registry.js';
import {validateOperationSchema} from '../../operations/platform_operation_schema_validation.js';
const text={type:'string',minLength:1};
const sha={type:'string',pattern:'^[a-f0-9]{64}$'};
const time={type:'string',pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z$'};
const closed=(properties:Record<string,unknown>)=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
export const inspectSchema=closed({fileId:{...text,maxLength:256},sourceSha256:sha,expectedCatalogSha256:sha,expectedUnitPolicySha256:sha,expectedEngineRevision:sha});
export type UnitInspectionInput={fileId:string;sourceSha256:string;expectedCatalogSha256:string;expectedUnitPolicySha256:string;expectedEngineRevision:string};
export function parseUnitInspection(value:unknown):UnitInspectionInput{
 if(!validateOperationSchema(inspectSchema,value).valid)throw Error('Invalid source-unit inspection contract');
 const input=structuredClone(value) as UnitInspectionInput;
 if(input.fileId!==input.fileId.trim()||/[\u0000-\u001f\u007f]/u.test(input.fileId))throw Error('Invalid source-unit inspection file identity');
 return input;
}
const engine=closed({provider:text,revision:sha});
const source=closed({organizationId:text,spaceId:text,projectId:text,resourceId:text,resourceType:{const:'upload-files'},fileId:text,fileName:text,sourceSha256:sha,sizeBytes:{type:'integer',minimum:0},catalogSha256:sha,unitPolicySha256:sha,engine});
const declaration=closed({sourceSha256:sha,unitsCode:{type:'integer',minimum:1,maximum:24},reason:{...text,maxLength:2000}});
const native=closed(Object.fromEntries(['drawingId','sha256','unitsCode','nativeInsUnits','unitSource','inferredScaleToMeters','declaredScaleToMeters','unitConflictDetected','unitConflictReason','scaleInferenceEvidenceJson'].map(name=>[name,name==='sha256'?sha:name==='unitConflictDetected'?{enum:['true','false']}:{type:'string'}])));
export const inspectionOutputSchema=closed({kind:{const:'cad_units_inspection'},source,projectUpdatedAt:time,unitPolicySha256:sha,canConfirm:{type:'boolean'},unknownSource:{type:'boolean'},native,metadataSnapshotId:text,currentOverride:{anyOf:[{type:'null'},declaration]}});
export const confirmationOutputSchema=closed({kind:{const:'cad_units_command_receipt'},command:closed({provider:{const:'platform.cad.units.command.v1'},action:{const:'confirm'},receiptId:text,status:{const:'completed'},occurredAt:time}),source,policyBeforeSha256:sha,policyAfterSha256:sha,policyRevision:time,declaration,unknownSourceVerified:{const:true},engineeringScaleVerified:{const:false},professionalObjectIdentityConfirmed:{const:false},current:closed({unitPolicySha256:sha,projectUpdatedAt:time,policyMatches:{type:'boolean'}})});

export interface CadSourceUnitCommandService {inspect(context:PlatformOperationContext,input:unknown):Promise<Record<string,unknown>>;confirm(context:PlatformOperationContext,input:unknown):Promise<Record<string,unknown>>;status(context:PlatformOperationContext,input:unknown):Promise<Record<string,unknown>>;}
