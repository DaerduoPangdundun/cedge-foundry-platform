import type {PlatformOperationJobRef,PlatformOperationOwner} from "#shared/platform-operations";
import type {PlatformOperationCompletionProvider,PlatformOperationTaskBinding} from "../../operations/platform_operation_completion_contract.js";
import {platformOperationAuthorityDigest as hash} from "../../operations/platform_operation_project_authority.js";
import {PlatformOperationError,type PlatformOperationContext,type PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import {MEDIA_CHUNK_MAX_BYTES,MEDIA_JOB_PROVIDER,type MediaSpeechInput,type MediaTaskRequestPin} from "../platform_media_contract.js";
import {projectMediaTaskCompletion} from "../platform_media_task_completion.js";
import type {MediaOperationServices} from "./media_operations.js";
import {MEDIA_EXECUTE_OPERATION,MEDIA_COMPLETION_PROVIDER,MEDIA_COMPLETION_VERSION,mediaExecuteInputSchema,mediaExecuteOutputSchema,mediaTaskCompletionSchema} from "./media_execute_contract.js";

const unavailable=(message="The speech task or its original authority changed."):never=>{throw new PlatformOperationError("media_task_unavailable",message,409);};
export function mediaExecuteOperation(services:MediaOperationServices,owner:PlatformOperationOwner):PlatformOperationContribution {
  const native=()=>{const value=services.media();if(!value)return unavailable();return value;};
  async function bound(binding:Readonly<PlatformOperationTaskBinding>,context:PlatformOperationContext) {
    if(binding.target.kind!=="project"||!context.access.projectId||context.access.resourceId||context.access.resourceType
      ||binding.job.provider!==MEDIA_JOB_PROVIDER||Object.keys(binding.value).some(key=>!["modelId","modelRevision","requestSha256"].includes(key)))return unavailable();
    const value=await native().taskBinding(context,binding.job,binding.value as unknown as MediaTaskRequestPin);
    if(value.authorityExpiresAt!==binding.authorityExpiresAt)return unavailable("The original speech admission expiry changed.");
    return value;
  }
  const completion:PlatformOperationCompletionProvider={
    isReady:()=>Boolean(services.media()?.taskBinding&&services.media()?.taskResultWindow&&services.auth?.()?.resolveObjectSecurityPrincipal),
    recoverAdmission:async(input,context)=>{const value=await native().recoverTaskAdmission(context,input as unknown as MediaSpeechInput);
      return value===null?null:{admission:value.admission,access:value.authorityContext.access};},
    bind:async(input,admission,context)=>{const value=await native().taskBinding(context,admission.job,input as unknown as MediaSpeechInput);
      return {job:value.build.job,target:{kind:"project"},authorityExpiresAt:value.authorityExpiresAt,value:value.request as unknown as Readonly<Record<string,unknown>>};},
    read:async(binding,context)=>{const value=await bound(binding,context),job=value.build.job;
      if(job.status==="canceled"){if(!value.build.providerStopConfirmed)return unavailable("Speech cancellation has no native stop confirmation.");return {job,status:"cancelled"};}
      if(["queued","running","cancel_requested"].includes(job.status))return {job,status:"working"};
      if(["failed","interrupted"].includes(job.status))return {job,status:"completed",isError:true,data:projectMediaTaskCompletion(value.build)};
      if(job.status!=="completed")return unavailable();
      const window=await native().taskResultWindow(context,job,value.request,{offset:0,limit:MEDIA_CHUNK_MAX_BYTES});
      return {job:window.job,status:"completed",data:projectMediaTaskCompletion(value.build,window)};
    },
    cancel:async(binding,context)=>{const value=await bound(binding,context);if(!["queued","running","cancel_requested"].includes(value.build.job.status))return;
      await native().cancel({jobId:value.build.job.jobId,modelId:value.build.modelId,modelRevision:value.build.modelRevision,expectedRevision:value.build.revision},context);}
  };
  return {definition:{operationId:MEDIA_EXECUTE_OPERATION.replace(/\.v1$/u,""),apiName:MEDIA_EXECUTE_OPERATION,version:"1.0.0",owner,
    title:"Execute a pinned speech synthesis task",description:"Use the native speech worker and deliver a verified bounded audio window under the original model and credential authority.",
    scope:"project",projectAccess:"write",resultAccess:"custom",requiredPermissions:[],allowedPrincipalSources:["verified_session"],surfaces:["http","mcp"],effect:"compute",execution:"job",
    job:{provider:MEDIA_JOB_PROVIDER,action:"submit",completion:{provider:MEDIA_COMPLETION_PROVIDER,version:MEDIA_COMPLETION_VERSION,outputSchema:mediaTaskCompletionSchema,maxTtlMs:3600000,retention:"native"}},
    inputSchema:mediaExecuteInputSchema,outputSchema:mediaExecuteOutputSchema},completion,
    isReady:()=>Boolean(services.media()&&services.auth?.()?.resolveObjectSecurityPrincipal),
    authorize:async(input,context)=>{await native().authorize(context,true);await native().model({modelId:input.modelId as string,modelRevision:input.modelRevision as string},context);},
    admit:async(input,context)=>{const build=await native().submit(input as unknown as MediaSpeechInput,context);return {phase:"admitted",job:build.job,build};},
    authorizeResult:async(input,data,context)=>{
      if(!data||typeof data!=="object"||Array.isArray(data))return unavailable();const saved=data as {phase?:string;job?:PlatformOperationJobRef};if(!saved.job)return unavailable();
      const value=await native().taskBinding(context,saved.job,input as unknown as MediaSpeechInput);if(saved.phase==="admitted")return;
      if(saved.phase!=="completed")return unavailable();
      const binding:PlatformOperationTaskBinding={job:saved.job,target:{kind:"project"},authorityExpiresAt:value.authorityExpiresAt,value:value.request as unknown as Readonly<Record<string,unknown>>};
      const current=await completion.read(binding,context);if(current.status!=="completed"||hash(current.data)!==hash(data))return unavailable("The verified audio completion changed before delivery.");
    }};
}
