import type {PlatformOperationSdkAuthoritySnapshot,PlatformOperationTarget} from "#shared/platform-operations";
import {platformOperationAuthorityDigest as hash} from "../../operations/platform_operation_project_authority.js";
import {PlatformOperationError,type PlatformOperationContext,type PlatformOperationContribution,type PlatformOperationOwnerContribution} from "../../operations/platform_operation_registry.js";
import {MEDIA_JOB_PROVIDER,type PlatformMediaService,type MediaSpeechInput,type MediaJobInput,type MediaCancelInput,type MediaChunkInput} from "../platform_media_contract.js";
import {MEDIA_OPERATIONS,mediaOperationInput,mediaOperationOutput,type MediaOperationAction} from "./media_operation_contract.js";
import {mediaExecuteOperation} from "./media_execute_operation.js";
export {MEDIA_OPERATIONS} from "./media_operation_contract.js";
export {MEDIA_EXECUTE_OPERATION} from "./media_execute_contract.js";
export interface MediaOperationServices {media():PlatformMediaService|undefined;auth?():{resolveObjectSecurityPrincipal?:unknown}|undefined}
const modelProvider="platform.media.speech-model.v1",catalogProvider="platform.media.speech-catalog.v1";
export function mediaOperationContributions(services:MediaOperationServices):PlatformOperationOwnerContribution {
  const owner={kind:"platform" as const,id:"media",version:"1.0.0"};
  const native=()=>{const media=services.media();if(!media)throw new PlatformOperationError("media_unavailable","Media service is unavailable.",503);return media;};
  async function grant(action:MediaOperationAction,target:Readonly<PlatformOperationTarget>,requested:Readonly<PlatformOperationSdkAuthoritySnapshot>|undefined,context:PlatformOperationContext) {
    await native().authorize(context);
    if(target.kind!=="project"||!context.access.projectId||context.access.resourceId)throw new PlatformOperationError("media_target_unavailable","The actual media project target is required.",403);
    let snapshot:PlatformOperationSdkAuthoritySnapshot;
    if(action==="models") {
      const catalog=await native().models(context);
      snapshot={provider:catalogProvider,revision:catalog.catalogSha256,values:{catalogSha256:catalog.catalogSha256}};
    } else {
      const catalog=await native().models(context),modelId=requested?.values.modelId;
      const model=modelId?catalog.items.find(item=>item.modelId===modelId):catalog.items.length===1?catalog.items[0]:undefined;
      if(!model)throw new PlatformOperationError("media_selection_required","Select an actual visible speech model.",409);
      snapshot={provider:modelProvider,revision:model.modelRevision,values:{modelId:model.modelId,modelRevision:model.modelRevision}};
    }
    if(requested&&hash(requested)!==hash(snapshot))throw new PlatformOperationError("media_model_changed","Media SDK selection changed; issue a current binding.",409);
    return snapshot;
  }
  async function run(action:MediaOperationAction,input:Readonly<Record<string,unknown>>,context:PlatformOperationContext):Promise<unknown> {
    const media=native();
    if(action==="models")return media.models(context);
    if(action==="model")return media.model(input as unknown as MediaJobInput,context);
    if(action==="submit")return media.submit(input as unknown as MediaSpeechInput,context);
    if(action==="cancel")return media.cancel(input as unknown as MediaCancelInput,context);
    if(action==="status")return media.status(input as unknown as MediaJobInput,context);
    if(action==="artifact")return media.artifact(input as unknown as MediaJobInput,context);
    return media.chunk(input as unknown as MediaChunkInput,context);
  }
  const operations=(Object.keys(MEDIA_OPERATIONS) as MediaOperationAction[]).map((action):PlatformOperationContribution=>{
    const mutation=action==="submit"||action==="cancel",apiName=MEDIA_OPERATIONS[action];
    // Public model selection and media reads are native HTTP/MCP consumers, never Agent wrappers.
    return {definition:{operationId:apiName.replace(/\.v1$/,""),apiName,version:"1.0.0",owner,title:titles[action],description:titles[action]+" with current project, original credential and model authorization.",
      scope:"project",projectAccess:mutation?"write":"read",resultAccess:"custom",requiredPermissions:[],surfaces:["http","mcp"],
      allowedPrincipalSources:mutation?["verified_session"]:["verified_session","api_key","mcp_oauth"],effect:action==="submit"?"compute":action==="cancel"?"cancel":"read",execution:action==="submit"?"job":"sync",
      ...(mutation?{job:{provider:MEDIA_JOB_PROVIDER,action:action==="submit"?"submit" as const:"cancel" as const}}:{}),
      ...(!mutation?{sdk:{target:"project" as const,authority:{provider:action==="models"?catalogProvider:modelProvider},requestPins:action==="models"?{}:{modelId:"modelId",modelRevision:"modelRevision"}}}:{}),
      inputSchema:mediaOperationInput(action),outputSchema:mediaOperationOutput(action)},isReady:()=>Boolean(services.media()&&services.auth?.()?.resolveObjectSecurityPrincipal),
      authorize:async(_input,context)=>{await native().authorize(context,mutation);},
      ...(!mutation?{authorizeTarget:async(target,context)=>{await grant(action,target,undefined,context);},resolveSdkGrant:(target,requested,context)=>grant(action,target,requested,context)}:{}),
      ...(action==="submit"?{admit:async(input,context)=>native().submit(input as unknown as MediaSpeechInput,context)}:{execute:(input,context)=>run(action,input,context)}),
      authorizeResult:async(input,data,context)=>{
        if(!data||typeof data!=="object")throw new PlatformOperationError("media_result_unavailable","Media result is unavailable.",403);
        if(mutation) {
          const receipt=data as Awaited<ReturnType<PlatformMediaService["status"]>>;
          await native().status({jobId:receipt.job.jobId,modelId:receipt.modelId,modelRevision:receipt.modelRevision},context);
        } else if(hash(await run(action,input,context))!==hash(data))throw new PlatformOperationError("media_result_changed","Media source or its current authority changed.",409);
      }};
  });
  operations.push(mediaExecuteOperation(services,owner));
  return {owner,operations};
}
const titles:Record<MediaOperationAction,string>={models:"List usable speech models",model:"Inspect a fixed speech model",submit:"Queue speech synthesis",status:"Read my speech job",cancel:"Cancel my speech job",artifact:"Inspect my generated audio",chunk:"Read a verified audio byte chunk"};
