import {createHash} from "node:crypto";
import {z} from "zod";
import type {PlatformOperationJobRef,PlatformOperationOwner} from "#shared/platform-operations";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE} from "#shared/applications";
import type {FreeApplicationContext} from "../runtime/free_application_context.js";
import {freeApplicationJobRequestSchema,type FreeApplicationJob,type FreeApplicationJobScope} from "../jobs/free_application_job_contract.js";
import {getFreeApplicationTaskService} from "../tasks/free_application_task_service.js";
import {freeApplicationJobDigest as hash} from "../jobs/free_application_job_authority.js";
import {canonicalApplicationJson} from "../runtime/free_application_json.js";
import {FreeApplicationTaskError} from "../tasks/free_application_task_error.js";
import {FREE_APPLICATION_TASK_PROVIDER} from "../tasks/free_application_task_contract.js";
import {FREE_APPLICATION_EXECUTE_OPERATION as EXECUTE,FREE_APPLICATION_WINDOW_OPERATION as WINDOW,FREE_APPLICATION_WINDOW_BYTES as BYTES} from "../tasks/free_application_task_completion_contract.js";
import type {PlatformOperationCompletionProvider,PlatformOperationTaskBinding} from "../../operations/platform_operation_completion_contract.js";
import {PlatformOperationError,type PlatformOperationContext,type PlatformOperationContribution} from "../../operations/platform_operation_registry.js";

const id={type:"string",minLength:1,maxLength:256},sha={type:"string",pattern:"^[a-f0-9]{64}$"},date={type:"string",format:"date-time"};
const integer=(max=Number.MAX_SAFE_INTEGER)=>({type:"integer",minimum:0,maximum:max});
const closed=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:"object",additionalProperties:false,properties,required});
const pins={expectedApplicationVersion:{type:"integer",minimum:1},expectedArtifactSha256:sha};
const jobSchema=closed({provider:{const:FREE_APPLICATION_TASK_PROVIDER},jobId:id,status:{enum:["queued","running","completed","failed","canceled"]},attempt:{type:"integer",minimum:1,maximum:3},createdAt:date,updatedAt:date,cancellationRequestedAt:date,cancellationCompletedAt:date},["provider","jobId","status","attempt","createdAt","updatedAt"]);
const continuationSchema=closed({operation:{const:WINDOW},arguments:closed({...pins,jobId:id,resultSha256:sha,offset:integer(),limit:{const:BYTES}})});
const windowSchema=closed({kind:{const:"application_task_results_json_window"},job:jobSchema,sha256:sha,encoding:{const:"utf-8"},offset:integer(),returnedBytes:integer(BYTES),totalBytes:integer(),contentBase64:{type:"string",maxLength:262144},eof:{type:"boolean"},nextOffset:{oneOf:[integer(),{type:"null"}]},continuation:{oneOf:[continuationSchema,{type:"null"}]}});
const completedSchema={oneOf:[closed({phase:{const:"completed"},outcome:{const:"succeeded"},job:jobSchema,result:windowSchema}),closed({phase:{const:"completed"},outcome:{const:"failed"},job:jobSchema,failure:closed({code:{enum:["application_task_failed","application_task_effects_unknown"]}})})]};
const requestSchema=z.toJSONSchema(freeApplicationJobRequestSchema,{target:"draft-2020-12"});
const executeInput={...requestSchema,additionalProperties:false,required:[...(requestSchema.required??[]),...Object.keys(pins)],properties:{...requestSchema.properties,...pins}};
const fail=():never=>{throw new PlatformOperationError("application_task_unavailable","Native application task, result or original authority is unavailable.",409);};
const jobRef=(job:FreeApplicationJob):PlatformOperationJobRef=>({provider:FREE_APPLICATION_TASK_PROVIDER,jobId:job.jobId,status:job.status,attempt:job.attempts,createdAt:job.createdAt,updatedAt:job.updatedAt,...(job.cancellationRequestedAt?{cancellationRequestedAt:job.cancellationRequestedAt}:{}),...(job.cancellationCompletedAt?{cancellationCompletedAt:job.cancellationCompletedAt}:{})});
const request=(input:Readonly<Record<string,unknown>>)=>{const {expectedApplicationVersion:_v,expectedArtifactSha256:_s,...value}=input;return value;};
const nativePin=(job:FreeApplicationJob)=>({expectedApplicationVersion:job.applicationVersion,expectedArtifactSha256:job.applicationArtifactSha256,requestDigest:job.requestDigest,publicationFingerprint:job.applicationAuthorityFingerprint,agentId:job.agentId,agentResourceId:job.agentResourceId,agentVersion:job.agentVersion});

/** Executes only through the existing native queue. The completion ledger contains immutable pins, never a second job payload. */
export function freeApplicationExecuteOperations(context:FreeApplicationContext,owner:PlatformOperationOwner):PlatformOperationContribution[]{
 const ready=()=>Boolean(context.projects&&context.agents&&context.tools?.operations&&context.auth?.resolveObjectSecurityPrincipal&&context.getOriginalCredentialAuthority?.()&&context.persistence?.freeApplicationAnalysis&&context.persistence.withAdvisoryLock);
 async function load(input:Readonly<Record<string,unknown>>,invocation:PlatformOperationContext,write=false){
  if(!invocation.operation||!invocation.surface||!invocation.access.projectId||!invocation.access.resourceId||invocation.access.resourceType!==PLATFORM_FREE_APPLICATION_RESOURCE_TYPE)return fail();
  const scope:FreeApplicationJobScope={actor:invocation.actor,organizationId:invocation.organizationId,spaceId:invocation.spaceId,projectId:invocation.access.projectId,applicationResourceId:invocation.access.resourceId};
  const pin={expectedApplicationVersion:input.expectedApplicationVersion as number,expectedArtifactSha256:input.expectedArtifactSha256 as string};
  const {generation:_generation,...operation}=invocation.operation,options={access:invocation.access,operation,surface:invocation.surface},service=getFreeApplicationTaskService(context);
  await service.authorize(scope,pin,write?"write":"read",options);invocation.signal?.throwIfAborted();return {scope,pin,options,service};
 }
 async function managed(input:Readonly<Record<string,unknown>>,reference:PlatformOperationJobRef,invocation:PlatformOperationContext){
  const value=await load(input,invocation),job=await value.service.get(value.scope,value.pin,reference.jobId,value.options);
  if(reference.provider!==FREE_APPLICATION_TASK_PROVIDER||reference.attempt!==job.attempts||reference.createdAt!==job.createdAt||job.operationBinding?.operation.apiName!==EXECUTE||job.currentOperationBinding?.operation.apiName!==EXECUTE||job.attempts!==1)return fail();
  const original=await value.service.originalCaller(value.scope,job,value.options);if(!job.nativeAdmission)return fail();return {...value,job,original};
 }
 async function bound(binding:Readonly<PlatformOperationTaskBinding>,invocation:PlatformOperationContext){
  if(binding.target.kind!=="project_resource"||binding.target.resourceType!==PLATFORM_FREE_APPLICATION_RESOURCE_TYPE||binding.target.resourceId!==invocation.access.resourceId)return fail();
  const value=await managed(binding.value,binding.job,invocation);if(hash(nativePin(value.job))!==hash(binding.value)||new Date(value.job.nativeAdmission!.expiresAt).toISOString()!==binding.authorityExpiresAt)return fail();return value;
 }
 async function window(input:Readonly<Record<string,unknown>>,invocation:PlatformOperationContext){
  const value=await load(input,invocation),job=await value.service.get(value.scope,value.pin,String(input.jobId),value.options);
  await managed(input,jobRef(job),invocation);if(job.status!=="completed")return fail();
  const first=await value.service.open(value.scope,value.pin,job.jobId,value.options),bytes=Buffer.from(canonicalApplicationJson({results:first.results}),"utf8");
  // Hash the actual complete bytes, not a transport envelope or individual step prefix.
  const digest=createHash("sha256").update(bytes).digest("hex");
  const offset=input.offset===undefined?0:Number(input.offset),limit=input.limit===undefined?BYTES:Number(input.limit);
  if(!Number.isSafeInteger(offset)||offset<0||offset>bytes.length||!Number.isSafeInteger(limit)||limit<1||limit>BYTES||input.resultSha256!==undefined&&input.resultSha256!==digest)return fail();
  const nextOffset=Math.min(offset+limit,bytes.length),content=bytes.subarray(offset,nextOffset),eof=nextOffset===bytes.length;
  const second=await value.service.open(value.scope,value.pin,job.jobId,value.options);if(canonicalApplicationJson(first)!==canonicalApplicationJson(second))return fail();
  await managed(input,jobRef(job),invocation);invocation.signal?.throwIfAborted();
  return {kind:"application_task_results_json_window",job:jobRef(second.job),sha256:digest,encoding:"utf-8",offset,returnedBytes:content.length,totalBytes:bytes.length,contentBase64:content.toString("base64"),eof,nextOffset:eof?null:nextOffset,continuation:eof?null:{operation:WINDOW,arguments:{...value.pin,jobId:job.jobId,resultSha256:digest,offset:nextOffset,limit:BYTES}}};
 }
 const completion:PlatformOperationCompletionProvider={isReady:ready,
  recoverAdmission:async(input,invocation)=>{const value=await load(input,invocation,true),job=await value.service.recoverAdmission(value.scope,value.pin,request(input),value.options);if(!job)return null;
   const original=await value.service.originalCaller(value.scope,job,value.options,true);return {admission:{phase:"admitted",job:jobRef(job)},access:original.access};},
  bind:async(input,admission,invocation)=>{const value=await managed(input,admission.job,invocation);if(hash(request(input))!==hash({idempotencyKey:value.job.idempotencyKey,title:value.job.title,sources:value.job.sources,steps:value.job.steps,metadata:value.job.metadata}))return fail();
   return {job:jobRef(value.job),target:{kind:"project_resource",resourceId:value.scope.applicationResourceId,resourceType:PLATFORM_FREE_APPLICATION_RESOURCE_TYPE},authorityExpiresAt:new Date(value.job.nativeAdmission!.expiresAt).toISOString(),value:nativePin(value.job)};},
  read:async(binding,invocation)=>{const value=await bound(binding,invocation),job=jobRef(value.job);
   if(job.status==="queued"||job.status==="running")return {job,status:"working"};
   if(job.status==="canceled"){if(!job.cancellationCompletedAt)return fail();return {job,status:"cancelled"};}
   if(job.status==="failed")return {job,status:"completed",isError:true,data:{phase:"completed",outcome:"failed",job,failure:{code:value.job.executionSafety==="unknown"?"application_task_effects_unknown":"application_task_failed"}}};
   if(job.status!=="completed")return fail();return {job,status:"completed",data:{phase:"completed",outcome:"succeeded",job,result:await window({...value.pin,jobId:job.jobId},invocation)}};},
  cancel:async(binding,invocation)=>{const value=await bound(binding,invocation);if(["queued","running"].includes(value.job.status))await value.service.cancel(value.scope,value.pin,value.job.jobId,value.options);}
 };
 const policy=<T>(fn:(input:Readonly<Record<string,unknown>>,invocation:PlatformOperationContext)=>Promise<T>)=>async(input:Readonly<Record<string,unknown>>,invocation:PlatformOperationContext)=>{try{return await fn(input,invocation);}catch(error){if(error instanceof PlatformOperationError)throw error;if(error instanceof FreeApplicationTaskError)throw new PlatformOperationError("application_task_unavailable",error.publicMessage,error.status);throw error;}};
 return [{definition:{operationId:EXECUTE.replace(/\.v1$/u,""),apiName:EXECUTE,version:"1.0.0",owner,title:"Execute a published application task",description:"Run the existing native App worker once and read verified complete results in byte windows.",scope:"project",resourceTypes:[PLATFORM_FREE_APPLICATION_RESOURCE_TYPE],projectAccess:"write",resultAccess:"custom",effect:"compute",execution:"job",requiredPermissions:[],allowedPrincipalSources:["verified_session","api_key"],surfaces:["http","mcp"],job:{provider:FREE_APPLICATION_TASK_PROVIDER,action:"submit",completion:{provider:"application.free-app.completion.v1",version:"1.0.0",outputSchema:completedSchema,maxTtlMs:3600000,retention:"native"}},inputSchema:executeInput,outputSchema:{oneOf:[closed({phase:{const:"admitted"},job:jobSchema}),completedSchema]}},isReady:ready,completion,
  authorize:policy(async(input,invocation)=>{await load(input,invocation,true);}),
  admit:policy(async(input,invocation)=>{const value=await load(input,invocation,true),job=await value.service.submit(value.scope,value.pin,request(input),value.options);return {phase:"admitted",job:jobRef(job)};}),
  authorizeResult:async(input,data,invocation)=>{const saved=data as {phase?:string;job?:PlatformOperationJobRef};if(!saved.job)return fail();const value=await managed(input,saved.job,invocation);if(saved.phase==="admitted")return;if(saved.phase!=="completed")return fail();const fresh=await completion.read({job:saved.job,target:{kind:"project_resource",resourceId:value.scope.applicationResourceId,resourceType:PLATFORM_FREE_APPLICATION_RESOURCE_TYPE},authorityExpiresAt:new Date(value.job.nativeAdmission!.expiresAt).toISOString(),value:nativePin(value.job)},invocation);if(fresh.status!=="completed"||hash(fresh.data)!==hash(data))return fail();}},
 {definition:{operationId:WINDOW.replace(/\.v1$/u,""),apiName:WINDOW,version:"1.0.0",owner,title:"Read verified application task results",description:"Read the actual complete source-verified native results under their original credential and publication.",scope:"project",resourceTypes:[PLATFORM_FREE_APPLICATION_RESOURCE_TYPE],projectAccess:"read",resultAccess:"custom",effect:"read",execution:"sync",requiredPermissions:[],allowedPrincipalSources:["verified_session","api_key"],surfaces:["http","mcp"],inputSchema:closed({...pins,jobId:id,resultSha256:sha,offset:integer(),limit:{type:"integer",minimum:1,maximum:BYTES}},[...Object.keys(pins),"jobId","resultSha256","offset"]),outputSchema:windowSchema},isReady:ready,authorize:policy(async(input,invocation)=>{await load(input,invocation);}),execute:policy(window),authorizeResult:async(input,data,invocation)=>{if(hash(await window(input,invocation))!==hash(data))return fail();}}];
}
