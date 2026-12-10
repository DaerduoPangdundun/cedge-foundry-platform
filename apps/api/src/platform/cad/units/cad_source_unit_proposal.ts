import {normalizeCadProjectUnitPolicy,normalizeCadProjectUnitPolicyUpdate,type CadProjectUnitPolicy,type CadProjectUnitPolicyUpdate} from '#shared/projects';
import {validateOperationSchema} from '../../operations/platform_operation_schema_validation.js';
const sha={type:'string',pattern:'^[a-f0-9]{64}$'},time={type:'string',pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z$'};
const common={idempotencyKey:{type:'string',pattern:'^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'},fileId:{type:'string',minLength:1,maxLength:256},sourceSha256:sha,expectedCatalogSha256:sha,expectedUnitPolicySha256:sha,expectedEngineRevision:sha,expectedUpdatedAt:time,reason:{type:'string',minLength:1,maxLength:2000}};
/** Private, unpublished proposal. Scope project/resource is resolved by the host, never these JSON arguments. */
export const unitConfirmationSchema={type:'object',additionalProperties:false,required:[...Object.keys(common),'unitsCode'],properties:{...common,unitsCode:{type:'integer',minimum:1,maximum:24}}};
export const unitWithdrawalSchema={type:'object',additionalProperties:false,required:Object.keys(common),properties:common};
export type UnitMutationInput={idempotencyKey:string;fileId:string;sourceSha256:string;expectedCatalogSha256:string;expectedUnitPolicySha256:string;expectedEngineRevision:string;expectedUpdatedAt:string;reason:string;unitsCode?:number};
export function parseUnitMutation(kind:'confirm'|'withdraw',value:unknown):UnitMutationInput{
 const checked=validateOperationSchema(kind==='confirm'?unitConfirmationSchema:unitWithdrawalSchema,value);if(!checked.valid)throw Error('Invalid explicit source-unit declaration contract');
 const input=structuredClone(value) as UnitMutationInput;
 if(!input.reason.trim()||input.fileId!==input.fileId.trim()||/[\u0000-\u001f\u007f]/u.test(input.fileId)||new Date(input.expectedUpdatedAt).toISOString()!==input.expectedUpdatedAt)throw Error('Invalid source-unit declaration text or version');
 return {...input,reason:input.reason.trim()};
}
export type UnitMergeContext={projectId:string;fileId:string;sourceSha256:string;projectStatus:'active'|'archived'};
/** Pure proposed payload builder only: no storage, authorization, conversion, or server confirmation.
 * Production integration must additionally close credential/owner/source/policy/CAS and durable receipt gates.
 */
export function proposeSingleSourceUnitChange(kind:'confirm'|'withdraw',value:unknown,context:UnitMergeContext,stored:CadProjectUnitPolicy|null):CadProjectUnitPolicyUpdate{
 const input=parseUnitMutation(kind,value);
 if(context.projectStatus!=='active'||input.fileId!==context.fileId||input.sourceSha256!==context.sourceSha256)throw Error('Source identity or project state changed');
 const policy=stored?normalizeCadProjectUnitPolicy(stored):null;if(policy&&policy.projectId!==context.projectId)throw Error('Unit policy belongs to another project');
 const prior=policy?.drawingOverrides??[],found=prior.some(item=>item.sourceSha256===input.sourceSha256);
 if(kind==='withdraw'&&!found)throw Error('There is no matching source declaration to withdraw');
 const drawingOverrides=prior.filter(item=>item.sourceSha256!==input.sourceSha256);
 if(kind==='confirm')drawingOverrides.push({sourceSha256:input.sourceSha256,unitsCode:input.unitsCode!,reason:input.reason});
 return normalizeCadProjectUnitPolicyUpdate({defaultUnitsCode:policy?.defaultUnitsCode??null,drawingOverrides,reason:policy?.reason??input.reason});
}
