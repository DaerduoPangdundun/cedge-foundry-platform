import {createHash} from "node:crypto";
import {createPlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import {createNativeOperationCredentialAuthority} from "../operations/platform_operation_native_credential.js";
import {platformOperationAuthorityDigest as hash} from "../operations/platform_operation_project_authority.js";
import type {PlatformOperationContext} from "../operations/platform_operation_registry.js";
import {mediaError, mediaModel, mediaModels, mediaProjectAuthority} from "./platform_media_authority.js";
import {MEDIA_CHUNK_MAX_BYTES, MEDIA_SUBMIT_OPERATION, MEDIA_EXECUTE_OPERATION, type MediaTaskRequestPin,type MediaTaskBuild, type MediaJobInput, type PlatformMediaService, type PlatformMediaServiceOptions,
  type MediaSpeechInput, type PublicMediaArtifact, type MediaJobRecord} from "./platform_media_contract.js";
import {createMediaStore, publicMediaJob} from "./platform_media_store.js";
import {createMediaWorker} from "./platform_media_worker.js";
import {mediaWorkerContext,requireMediaJobCaller,mediaTaskImmutableFingerprint} from "./platform_media_job_authority.js";
import {platformModelAccessHasAdditionalAuthority} from "../model-resources/platform_model_access_context.js";
export type {PlatformMediaService,PlatformMediaServiceOptions} from "./platform_media_contract.js";

export function createPlatformMediaService(input: PlatformMediaServiceOptions): PlatformMediaService {
  const options={...input,blobStore:input.blobStore??createPlatformBlobStore(input.appRoot,input.storage)},store=createMediaStore(options);
  const credentials=input.credentials??createNativeOperationCredentialAuthority({appRoot:input.appRoot,namespace:input.namespace,auth:input.auth,now:input.now});
  const worker=createMediaWorker(options,store,credentials);
  async function job(request:MediaJobInput,context:PlatformOperationContext,write=false,privateAccess=false) {
    await mediaProjectAuthority(options,context,write); await mediaModel(options,request,context);
    const record=await store.get(context,request.jobId);
    if(record.projectId!==context.access.projectId||record.body.actor!==context.actor||record.body.request.modelId!==request.modelId||record.body.request.modelRevision!==request.modelRevision) return mediaError("Media job is unavailable.",404);
    const caller=await requireMediaJobCaller(record,context,credentials,options.operations?.(),privateAccess);
    await mediaProjectAuthority(options,caller.original); await mediaModel(options,request,caller.original);
    if(record.body.version===2){await mediaProjectAuthority(options,caller.context,write);await mediaModel(options,request,caller.context);}
    return record;
  }
  async function artifact(request:MediaJobInput,context:PlatformOperationContext) {
    const record=await job(request,context,false,true);
    if(record.status!=="completed"||!record.body.artifact) return mediaError("A completed media artifact is unavailable.",409);
    return {record,source:record.body.artifact,value:publicArtifact(record)};
  }
  function nativeJobId(context:PlatformOperationContext,key:string) {
    if(typeof key!=="string"||!key.trim()||key.length>128)return mediaError("Invalid media task key.",400);
    return `media-${hash({organizationId:context.organizationId,spaceId:context.spaceId,projectId:context.access.projectId,actor:context.actor,idempotencyKey:key})}`;
  }
  function requireExecute(context:PlatformOperationContext) {
    if(context.operation?.apiName!==MEDIA_EXECUTE_OPERATION||context.access.principal?.source!=="verified_session"||platformModelAccessHasAdditionalAuthority(context.access))return mediaError("Media tasks require their original primary execute identity.");
  }
  const taskPin=(record:MediaJobRecord):MediaTaskRequestPin=>({modelId:record.body.request.modelId,modelRevision:record.body.request.modelRevision,requestSha256:record.body.requestSha256});
  const taskBuild=(record:MediaJobRecord):MediaTaskBuild=>({...publicMediaJob(record),providerStopConfirmed:record.body.providerStopConfirmed===true,...(record.body.error?{failure:{code:record.body.error}}:{})});
  function checkTaskRequest(record:MediaJobRecord,context:PlatformOperationContext,request:MediaSpeechInput|MediaTaskRequestPin) {
    const {generation:_generation,...operation}=context.operation!;
    if(record.body.version!==2||record.currentAttempt!==1||hash(record.body.operation)!==hash(operation)||hash(record.body.submissionOperation)!==hash(operation))return mediaError("Media original task contract or attempt changed.",409);
    if("idempotencyKey" in request) {
      const {idempotencyKey,...speech}=request;
      if(nativeJobId(context,idempotencyKey)!==record.executionId||hash(speech)!==record.body.requestSha256)return mediaError("Media original task request changed.",409);
    }else if(hash(request)!==hash(taskPin(record)))return mediaError("Media task request pin changed.",409);
  }
  const service:PlatformMediaService={
    async taskBinding(context,reference,request) {
      requireExecute(context);
      const model=request;
      const current=await job({jobId:reference.jobId,modelId:model.modelId,modelRevision:model.modelRevision},context,false,true);
      if(reference.provider!=="platform.media.v1"||reference.attempt!==current.currentAttempt||reference.createdAt!==current.createdAt)return mediaError("Media Task native reference changed.",409);
      checkTaskRequest(current,context,request);
      const fresh=await job({jobId:reference.jobId,modelId:model.modelId,modelRevision:model.modelRevision},context,false,true);
      if(mediaTaskImmutableFingerprint(current)!==mediaTaskImmutableFingerprint(fresh))return mediaError("Media task authority changed during binding.",409);
      return {build:taskBuild(fresh),authorityExpiresAt:new Date(fresh.body.admission.expiresAt).toISOString(),request:taskPin(fresh)};
    },
    async recoverTaskAdmission(context,request) {
      requireExecute(context);validateSubmission(request);
      await mediaProjectAuthority(options,context);await mediaModel(options,request,context);
      const current=await store.find(context,nativeJobId(context,request.idempotencyKey));if(!current)return null;
      checkTaskRequest(current,context,request);
      const caller=await requireMediaJobCaller(current,context,credentials,options.operations?.(),true);
      await service.taskBinding(context,publicMediaJob(current).job,request);
      const fresh=await job({jobId:current.executionId,modelId:request.modelId,modelRevision:request.modelRevision},context,false,true);
      if(mediaTaskImmutableFingerprint(current)!==mediaTaskImmutableFingerprint(fresh))return mediaError("Media changed during admission recovery.",409);
      const build=publicMediaJob(fresh);
      return {admission:{phase:"admitted",job:build.job,build},authorityContext:caller.context,authorityExpiresAt:new Date(fresh.body.admission.expiresAt).toISOString()};
    },
    async taskResultWindow(context,reference,request,window={}) {
      await service.taskBinding(context,reference,request);
      const value=await service.chunk({jobId:reference.jobId,modelId:request.modelId,modelRevision:request.modelRevision,offset:window.offset??0,limit:window.limit},context);
      const final=await job({jobId:reference.jobId,modelId:request.modelId,modelRevision:request.modelRevision},context,false,true);
      checkTaskRequest(final,context,request);
      const {offset,nextOffset,eof,contentBase64,...artifact}=value;
      if(final.status!=="completed"||!final.body.artifact||final.currentAttempt!==reference.attempt||final.createdAt!==reference.createdAt||hash(publicArtifact(final))!==hash(artifact))return mediaError("Media result changed during delivery.",409);
      return {job:publicMediaJob(final).job,artifact,offset,returnedBytes:Buffer.byteLength(contentBase64,"base64"),totalBytes:artifact.sizeBytes,contentBase64,eof,nextOffset:eof?null:nextOffset};
    },
    authorize:async(context,write=false)=>{await mediaProjectAuthority(options,context,write);},
    models:context=>mediaModels(options,context),model:(request,context)=>mediaModel(options,request,context),
    async submit(request,context) {
      await mediaProjectAuthority(options,context,true); await mediaModel(options,request,context);
      validateSubmission(request);
      worker.requireAdmission(context);
      if(!context.operation||![MEDIA_SUBMIT_OPERATION,MEDIA_EXECUTE_OPERATION].includes(context.operation.apiName)||context.surface!=="http"&&context.surface!=="mcp"||!options.operations?.())return mediaError("The actual registered media operation contract is required.",503);
      const {generation:_generation,...operation}=context.operation,surface=context.surface;
      options.operations()!.assertContract(operation,context.access,surface);
      if(!options.blobStore.writeStream) return mediaError("Atomic streamed media storage is unavailable.",501);
      const {idempotencyKey,...speech}=request,projectId=context.access.projectId!;
      const jobId=nativeJobId(context,idempotencyKey),version=operation.apiName===MEDIA_EXECUTE_OPERATION?2 as const:1 as const;
      const extra=version===2?{attempt:1 as const,submissionOperation:operation,providerStopConfirmed:true}:{};
      const binding={domain:"media",operation:version===2?MEDIA_EXECUTE_OPERATION:MEDIA_SUBMIT_OPERATION,projectId,request:{jobId,speech,operation,surface,...(version===2?{version,attempt:1,submissionOperation:operation}:{})}};
      const admission=await credentials.capture(context.access,binding),requestSha256=hash(speech);
      await store.register(context);
      worker.requireAdmission(context);
      const currentOperations=options.operations?.();if(!currentOperations)return mediaError("The media operation registry is unavailable.",503);
      currentOperations.assertContract(operation,context.access,surface);
      const created=await store.create(context,projectId,jobId,{version,...extra,actor:context.actor,request:speech,requestSha256,admission,operation,surface});
      const saved=created??await store.get(context,jobId);
      if(saved.body.requestSha256!==requestSha256||saved.body.admission.authorityFingerprint!==admission.authorityFingerprint) return mediaError("The media idempotency key has a different request or original authority.",409);
      await mediaWorkerContext(saved,credentials,currentOperations);
      await mediaProjectAuthority(options,context,true); await mediaModel(options,request,context);
      worker.wake(context);
      return publicMediaJob(saved);
    },
    async status(request,context) {return publicMediaJob(await job(request,context));},
    async cancel(request,context) {
      const current=await job(request,context,true,true);
      if(current.revision!==request.expectedRevision) return mediaError("Media job revision changed.",409);
      if(!["queued","running","cancel_requested"].includes(current.status)) return publicMediaJob(current);
      const saved=await store.update(current,current.status==="queued"?"canceled":"cancel_requested",current.body);
      if(!saved) return mediaError("Media job revision changed.",409);
      await job(request,context,true,true); return publicMediaJob(saved);
    },
    async artifact(request,context) {return (await artifact(request,context)).value;},
    async chunk(request,context) {
      const limit=request.limit??MEDIA_CHUNK_MAX_BYTES;
      if(!Number.isSafeInteger(request.offset)||request.offset<0||!Number.isSafeInteger(limit)||limit<1||limit>MEDIA_CHUNK_MAX_BYTES) return mediaError("Invalid bounded media byte range.",400);
      const selected=await artifact(request,context),{source}=selected;
      if(source.sizeBytes>32*1024*1024||request.offset>source.sizeBytes) return mediaError("The media range or stored size is unavailable.",416);
      const digest=createHash("sha256"),parts:Buffer[]=[];let bytes=0,selectedBytes=0;
      for await(const raw of options.blobStore.stream(source.blobRef)) {
        context.signal?.throwIfAborted();
        if(bytes+raw.byteLength>source.sizeBytes) return mediaError("Stored media size changed.",409);
        digest.update(raw);
        const begin=Math.max(request.offset,bytes),end=Math.min(request.offset+limit,bytes+raw.byteLength);
        if(end>begin) {const part=Buffer.from(raw.subarray(begin-bytes,end-bytes));parts.push(part);selectedBytes+=part.length;}
        bytes+=raw.byteLength;
        if(selectedBytes>limit) return mediaError("Media byte limit exceeded.",503);
      }
      if(bytes!==source.sizeBytes||digest.digest("hex")!==source.sha256) return mediaError("Stored media integrity verification failed.",409);
      const current=await artifact(request,context);
      if(hash(current.value)!==hash(selected.value)) return mediaError("Media artifact changed during the read.",409);
      context.signal?.throwIfAborted();
      const nextOffset=request.offset+selectedBytes;
      return {...selected.value,offset:request.offset,nextOffset,eof:nextOffset===source.sizeBytes,contentBase64:Buffer.concat(parts,selectedBytes).toString("base64")};
    },
    drain:worker.drain,start:worker.start,stop:worker.stop
  };
  return service;
}
function publicArtifact(record:MediaJobRecord):PublicMediaArtifact {
  const artifact=record.body.artifact!;
  return {artifactId:record.executionId,kind:"audio",contentType:artifact.contentType,sizeBytes:artifact.sizeBytes,sha256:artifact.sha256,
    modelId:record.body.request.modelId,modelRevision:record.body.request.modelRevision};
}
function validateSubmission(input:MediaSpeechInput) {
  const keys=["modelId","modelRevision","input","idempotencyKey","voice","responseFormat","speed"];
  if(Object.keys(input).some(key=>!keys.includes(key))||typeof input.input!=="string"||!input.input.trim()||input.input.length>20000
    ||typeof input.idempotencyKey!=="string"||!input.idempotencyKey.trim()||input.idempotencyKey.length>128
    ||typeof input.modelId!=="string"||!input.modelId||input.modelId.length>128||!/^[a-f0-9]{64}$/.test(input.modelRevision)
    ||input.voice!==undefined&&(typeof input.voice!=="string"||!input.voice||input.voice.length>128)
    ||input.responseFormat!==undefined&&!["mp3","opus","aac","flac","wav","pcm"].includes(input.responseFormat)
    ||input.speed!==undefined&&(typeof input.speed!=="number"||!Number.isFinite(input.speed)||input.speed<0.25||input.speed>4)) return mediaError("Invalid bounded speech request.",400);
}
