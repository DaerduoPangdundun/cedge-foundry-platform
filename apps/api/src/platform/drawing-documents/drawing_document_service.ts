import {createDrawingDocumentEngine} from "@foundry-platform/drawing-document-engine";
import {z} from "zod";
import {createPlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import {createNativeOperationCredentialAuthority} from "../operations/platform_operation_native_credential.js";
import {platformOperationAuthorityDigest as hash} from "../operations/platform_operation_project_authority.js";
import type {PlatformOperationContext} from "../operations/platform_operation_registry.js";
import {DRAWING_CHUNK_BYTES,DRAWING_JOB_OPERATIONS,DRAWING_EXECUTE_OPERATION,DRAWING_APPLICATION_EXECUTE_OPERATION,DRAWING_WORKFLOW_EXECUTE_OPERATION,type DrawingJobRecord,type DrawingTaskRequestPin,type DrawingTaskBuild,type DrawingDocumentServiceOptions,type DrawingJobInput,type DrawingJobRequest,type DrawingPublicArtifact,type PlatformDrawingDocumentService} from "./drawing_document_contract.js";
import {drawingAuthority,drawingError,drawingSource} from "./drawing_document_source.js";
import {createDrawingStore,publicDrawingJob} from "./drawing_document_store.js";
import {createDrawingWorker} from "./drawing_document_worker.js";
import {drawingCredentialBinding,drawingWorkerContext,requireDrawingJobCaller,drawingTaskImmutableFingerprint,drawingWorkflowBinding} from "./drawing_document_task_authority.js";
import {platformModelAccessHasAdditionalAuthority} from "../model-resources/platform_model_access_context.js";
import {publicDrawingMetadata} from "./drawing_document_execution.js";
import {queryDrawingIndex} from "./drawing_document_index.js";
import {readDrawingBytes} from "./drawing_document_bytes.js";
export type {DrawingDocumentServiceOptions,PlatformDrawingDocumentService} from "./drawing_document_contract.js";

export function createPlatformDrawingDocumentService(input:DrawingDocumentServiceOptions):PlatformDrawingDocumentService {
  const options={...input,engineConfiguration:input.engineConfiguration?Object.freeze({...input.engineConfiguration}):undefined},engine=options.engine??createDrawingDocumentEngine(options.engineConfiguration),blob=options.blobStore??createPlatformBlobStore(options.appRoot,options.storage);
  const credentials=options.credentials??createNativeOperationCredentialAuthority({appRoot:options.appRoot,namespace:options.namespace,auth:options.auth,now:options.now}),store=createDrawingStore(options),worker=createDrawingWorker(options,store,credentials,engine,blob);
  async function authorizedJob(context:PlatformOperationContext,request:DrawingJobInput,write=false,privateAccess=false,control=false) {
    await drawingAuthority(options,context,write);const row=await store.get(context,request.jobId);
    if(row.projectId!==context.access.projectId||row.resourceId!==context.access.resourceId||row.body.actor!==context.actor)return drawingError("Drawing job is unavailable.",404);
    const caller=await requireDrawingJobCaller(options,credentials,row,context,privateAccess,write,control);
    if(row.body.version!==1)await drawingAuthority(options,caller.context,write);
    const source=await drawingSource(options,caller.context,request,row.body.request);if(hash(source.seal)!==hash(row.body.source))return drawingError("Drawing source binding changed.",409);
    await drawingSource(options,caller.original,row.body.request,row.body.request);
    // File/catalog IO can outlive the App grant. Finish with the actual original consumer fence,
    // and do not reopen business storage after it before returning this authorized snapshot.
    if(row.body.version===3)await options.delegatedCredentials!.assertCaller(caller.context.access,row.body.delegatedAdmission!,
      {...drawingCredentialBinding(row),resourceId:row.resourceId!},write?"use":"read");
    if(row.body.version===4)await options.workflowCredentials!.assertCaller(caller.context.access,row.body.workflowAdmission!,drawingWorkflowBinding(row),control?"control":write?"use":"read");
    return row;
  }
  async function artifact(context:PlatformOperationContext,request:DrawingJobInput) {
    const row=await authorizedJob(context,request,false,true);if(row.status!=="completed"||!row.body.artifact||!row.body.metadata)return drawingError("A completed drawing artifact is required.",409);
    const value:DrawingPublicArtifact={artifactId:row.executionId,sha256:row.body.artifact.sha256,sizeBytes:row.body.artifact.sizeBytes,mediaType:row.body.artifact.mediaType,source:row.body.source,metadata:row.body.metadata};return {row,value};
  }
  function nativeJobId(context:PlatformOperationContext,key:string) {
    if(typeof key!=="string"||!key.length||key.length>128)return drawingError("Invalid drawing task key.",400);
    return `drawing-${hash({tenant:[context.organizationId,context.spaceId],projectId:context.access.projectId,resourceId:context.access.resourceId,actor:context.actor,idempotencyKey:key})}`;
  }
  const workflowContext=(context:PlatformOperationContext)=>context.operation?.apiName===DRAWING_WORKFLOW_EXECUTE_OPERATION&&context.surface==="workflow";
  const applicationContext=(context:PlatformOperationContext)=>context.operation?.apiName===DRAWING_APPLICATION_EXECUTE_OPERATION&&context.surface==="application";
  async function applicationPartition(context:PlatformOperationContext) {
    if(!applicationContext(context)||!options.delegatedCredentials||!context.access.projectId||!context.access.resourceId)return drawingError("Published application drawing authority is unavailable.",403);
    return options.delegatedCredentials.partition(context.access,{operation:DRAWING_APPLICATION_EXECUTE_OPERATION,projectId:context.access.projectId,resourceId:context.access.resourceId});
  }
  async function workflowPartition(context:PlatformOperationContext){
    if(!workflowContext(context)||!options.workflowCredentials||!context.access.projectId||!context.access.resourceId)return drawingError("Committed Workflow drawing authority is unavailable.");
    return options.workflowCredentials.partition(context.access,{operation:DRAWING_WORKFLOW_EXECUTE_OPERATION,projectId:context.access.projectId,resourceId:context.access.resourceId});
  }
  async function exactJobId(context:PlatformOperationContext,key:string) {
    const original=nativeJobId(context,key);if(workflowContext(context))return `drawing-workflow-${hash({native:original,partition:await workflowPartition(context)})}`;if(!applicationContext(context))return original;
    return `drawing-app-${hash({native:original,partition:await applicationPartition(context)})}`;
  }
  function requireExecute(context:PlatformOperationContext) {
    if(workflowContext(context)){if(!options.workflowCredentials)return drawingError("Workflow drawing authority is unavailable.",503);return;}
    if(applicationContext(context)){if(!options.delegatedCredentials)return drawingError("Published application drawing authority is unavailable.",503);return;}
    if(context.operation?.apiName!==DRAWING_EXECUTE_OPERATION||context.access.principal?.source!=="verified_session"||platformModelAccessHasAdditionalAuthority(context.access))return drawingError("Drawing tasks require their original primary execute identity.");
  }
  const taskPin=(row:DrawingJobRecord):DrawingTaskRequestPin=>({source:structuredClone(row.body.source),requestSha256:row.body.requestSha256,action:row.body.request.action});
  const taskBuild=(row:DrawingJobRecord):DrawingTaskBuild=>({...publicDrawingJob(row),...(row.body.error?{failure:{code:row.body.error}}:{})});
  const jobInput=(row:DrawingJobRecord):DrawingJobInput=>({jobId:row.executionId,expectedCatalogSha256:row.body.source.expectedCatalogSha256,engineRevision:row.body.source.engineRevision,branchName:row.body.source.branchName,transactionId:row.body.source.transactionId});
  async function checkTaskRequest(row:DrawingJobRecord,context:PlatformOperationContext,request:DrawingJobRequest|DrawingTaskRequestPin) {
    const {generation:_generation,...operation}=context.operation!;
    if(row.body.version!==(workflowContext(context)?4:applicationContext(context)?3:2)||row.currentAttempt!==1||hash(row.body.operation)!==hash(operation)||hash(row.body.submissionOperation)!==hash(operation))return drawingError("Drawing original task contract or attempt changed.",409);
    if("idempotencyKey" in request){const {idempotencyKey,...business}=request;if(await exactJobId(context,idempotencyKey)!==row.executionId||hash(business)!==row.body.requestSha256)return drawingError("Drawing task request changed.",409);}
    else if(hash(request)!==hash(taskPin(row)))return drawingError("Drawing task source pin changed.",409);
  }
  function artifactValue(row:DrawingJobRecord):DrawingPublicArtifact {if(!row.body.artifact||!row.body.metadata)return drawingError();return {artifactId:row.executionId,sha256:row.body.artifact.sha256,sizeBytes:row.body.artifact.sizeBytes,mediaType:row.body.artifact.mediaType,source:row.body.source,metadata:row.body.metadata};}
  // Leave room for the fixed Task wrapper while retaining every returned native record field.
  function projectionFits(value:unknown):boolean {
    if(Buffer.byteLength(JSON.stringify(value))>180*1024)return false;
    const pending=[{value,depth:0}];let nodes=0;
    while(pending.length){const item=pending.pop()!;if(++nodes>14000||item.depth>28)return false;if(item.value&&typeof item.value==="object")for(const child of Object.values(item.value)){if(nodes+pending.length>=14000)return false;pending.push({value:child,depth:item.depth+1});}}
    return true;
  }
  const service:PlatformDrawingDocumentService={
    applicationDelegationAvailable:()=>Boolean(options.delegatedCredentials),
    workflowDelegationAvailable:()=>Boolean(options.workflowCredentials),
    async openWorkflowTaskRead(context,reference,input) {
      // Only the closed Workflow delegate may enter this internal reader.
      if(!workflowContext(context)||!options.workflowCredentials)return drawingError();
      reference=structuredClone(reference);const request=structuredClone(input);
      const found=await store.get(context,reference.jobId),row=await authorizedJob(context,jobInput(found),false,true);
      await checkTaskRequest(row,context,request);
      if(reference.provider!=="platform.drawing-documents.v1"||reference.attempt!==row.currentAttempt||reference.createdAt!==row.createdAt)return drawingError("Drawing task reference changed.",409);
      const primaryFloor=hash(await options.workflowCredentials.readPrimaryPrincipal(context.access,row.body.workflowAdmission!,drawingWorkflowBinding(row)));
      const seal=(value:DrawingJobRecord)=>hash({immutable:drawingTaskImmutableFingerprint(value),build:taskBuild(value),artifact:value.body.artifact,metadata:value.body.metadata});
      const original=seal(row);let closed=false;
      const assertOpen=()=>{context.signal?.throwIfAborted();if(closed)return drawingError("Drawing read call is closed.",409);};
      async function revalidate(){
        assertOpen();
        try{
          const current=await authorizedJob(context,jobInput(row),false,true);await checkTaskRequest(current,context,request);
          // Source/Project checks can outlive the native row read at their start.
          const head=await store.get(context,row.executionId);
          if(seal(current)!==original||seal(head)!==original)return drawingError("Drawing read authority or artifact changed.",409);
          // Finish with signed original expiry and the actual full primary ceiling;
          // no Project/blob IO follows this canonical-only fence.
          const principal=await options.workflowCredentials!.readPrimaryPrincipal(context.access,head.body.workflowAdmission!,drawingWorkflowBinding(head));
          assertOpen();if(hash(principal)!==primaryFloor)return drawingError("Drawing read permission floor changed.",409);
        }
        catch(error){closed=true;throw error;}
      }
      return {
        binding:{build:taskBuild(row),authorityExpiresAt:new Date(row.body.admission.expiresAt).toISOString(),request:taskPin(row)},
        revalidate,close(){closed=true;},
        async resultWindow(window){
          assertOpen();
          try{
            if(row.status!=="completed"||row.body.request.action==="index"||!row.body.artifact||!row.body.metadata)return drawingError("A completed drawing image is required.",409);
            const artifact=artifactValue(row),offset=window.offset??0,limit=window.limit??131072;
            if(artifact.mediaType!=="image/png"||artifact.sizeBytes>6*1024*1024||limit>131072)return drawingError("Invalid Workflow image window.",400);
            await revalidate();
            const bytes=await readDrawingBytes(blob.stream(row.body.artifact.blobRef),artifact,{offset,limit,maximum:131072},context.signal);
            // The verified captured bytes stay local. Reopen original authority/source/head
            // after stream IO; later revalidation does not rematerialize those same bytes.
            await revalidate();
            const eof=offset+bytes.length===artifact.sizeBytes;
            return {job:taskBuild(row).job,artifact,offset,returnedBytes:bytes.length,totalBytes:artifact.sizeBytes,contentBase64:bytes.toString("base64"),eof,nextOffset:eof?null:offset+bytes.length};
          }catch(error){closed=true;throw error;}
        },
        async indexProjection(window){
          assertOpen();
          try{
            if(row.status!=="completed"||row.body.request.action!=="index"||!row.body.artifact)return drawingError("A completed exact drawing index is required.",409);
            let limit=window.limit??50,projection:unknown;
            if(!Number.isSafeInteger(limit)||limit<1||limit>100)return drawingError("Invalid bounded drawing index task limit.",400);
            for(;;){projection=await queryDrawingIndex(blob,row,{...jobInput(row),expectedIndexSha256:row.body.artifact.sha256,...window,limit},revalidate,context.signal);if(projectionFits(projection))break;if(limit===1)return drawingError("A native drawing record exceeds the bounded task projection contract.",413);limit=Math.max(1,Math.floor(limit/2));}
            await revalidate();return {job:taskBuild(row).job,projection:projection as Readonly<Record<string,unknown>>};
          }catch(error){closed=true;throw error;}
        }
      };
    },
    async taskBinding(context,reference,request) {
      requireExecute(context);
      const row=await store.get(context,reference.jobId),current=await authorizedJob(context,jobInput(row),false,true);
      if(reference.provider!=="platform.drawing-documents.v1"||reference.attempt!==current.currentAttempt||reference.createdAt!==current.createdAt)return drawingError("Drawing task reference changed.",409);
      await checkTaskRequest(current,context,request);
      const fresh=await authorizedJob(context,jobInput(current),false,true);
      if(drawingTaskImmutableFingerprint(current)!==drawingTaskImmutableFingerprint(fresh))return drawingError("Drawing task authority changed during binding.",409);
      return {build:taskBuild(fresh),authorityExpiresAt:new Date(fresh.body.admission.expiresAt).toISOString(),request:taskPin(fresh)};
    },
    async recoverTaskAdmission(context,request) {
      requireExecute(context);validate(request);await drawingAuthority(options,context);
      const row=await store.find(context,await exactJobId(context,request.idempotencyKey));if(!row)return null;
      await checkTaskRequest(row,context,request);
      const caller=await requireDrawingJobCaller(options,credentials,row,context,true);
      await service.taskBinding(context,publicDrawingJob(row).job,request);
      const fresh=await authorizedJob(context,jobInput(row),false,true);
      if(drawingTaskImmutableFingerprint(row)!==drawingTaskImmutableFingerprint(fresh))return drawingError("Drawing changed during admission recovery.",409);
      const build=publicDrawingJob(fresh);return {admission:{phase:"admitted",job:build.job,build},authorityContext:caller.context,authorityExpiresAt:new Date(fresh.body.admission.expiresAt).toISOString()};
    },
    async taskResultWindow(context,reference,request,window={}) {
      await service.taskBinding(context,reference,request);
      const input:DrawingJobInput={jobId:reference.jobId,...request.source},value=await service.result(context,{...input,...window});
      const final=await authorizedJob(context,input,false,true);await checkTaskRequest(final,context,request);
      const {offset,nextOffset,eof,contentBase64,...artifact}=value;
      if(final.status!=="completed"||final.currentAttempt!==reference.attempt||final.createdAt!==reference.createdAt||!final.body.artifact||hash(artifactValue(final))!==hash(artifact))return drawingError("Drawing result changed during delivery.",409);
      return {job:publicDrawingJob(final).job,artifact,offset,returnedBytes:Buffer.byteLength(contentBase64,"base64"),totalBytes:artifact.sizeBytes,contentBase64,eof,nextOffset:eof?null:nextOffset};
    },
    async taskIndexProjection(context,reference,request,window={}) {
      await service.taskBinding(context,reference,request);
      const row=await authorizedJob(context,{jobId:reference.jobId,...request.source},false,true);
      if(row.status!=="completed"||row.body.request.action!=="index"||!row.body.artifact)return drawingError("A completed exact drawing index is required.",409);
      let limit=window.limit??50,projection:unknown;
      if(!Number.isSafeInteger(limit)||limit<1||limit>100)return drawingError("Invalid bounded drawing index task limit.",400);
      for(;;){
        projection=await service.indexQuery(context,{...jobInput(row),expectedIndexSha256:row.body.artifact.sha256,...window,limit});
        if(projectionFits(projection))break;
        if(limit===1)return drawingError("A native drawing record exceeds the bounded task projection contract.",413);
        limit=Math.max(1,Math.floor(limit/2));
      }
      const final=await authorizedJob(context,jobInput(row),false,true);await checkTaskRequest(final,context,request);
      if(drawingTaskImmutableFingerprint(row)!==drawingTaskImmutableFingerprint(final)||final.status!=="completed"||hash(final.body.artifact)!==hash(row.body.artifact)||final.currentAttempt!==reference.attempt)return drawingError("Drawing index changed during delivery.",409);
      if(!projection||typeof projection!=="object"||Array.isArray(projection))return drawingError("Drawing index projection is invalid.",409);
      return {job:publicDrawingJob(final).job,projection:projection as Readonly<Record<string,unknown>>};
    },
    authorize:async(context,write=false)=>{await drawingAuthority(options,context,write);},
    resolvePins:async(context,branchName)=>{const source=await drawingSource(options,context,undefined,undefined,branchName);return source.pins;},
    async read(context,request) {
      const pinned=request.action==="inspect"||request.expectedCatalogSha256!==undefined||request.engineRevision!==undefined||request.transactionId!==undefined;
      if(pinned&&(!request.expectedCatalogSha256||!request.engineRevision||!request.branchName||!request.transactionId))return drawingError("All exact drawing snapshot pins are required.",400);
      const pins=pinned?{expectedCatalogSha256:request.expectedCatalogSha256!,engineRevision:request.engineRevision!,branchName:request.branchName!,transactionId:request.transactionId!}:undefined;
      const source=await drawingSource(options,context,pins,request.action==="inspect"?{fileId:request.fileId!,sourceSha256:request.sourceSha256!}:undefined,request.branchName);
      if(request.action==="files") {const files=source.snapshot.catalog.filter(file=>file.fileName.toLowerCase().endsWith(".pdf"));if(files.length>100)return drawingError("Drawing catalog exceeds 100 files.",413);await source.revalidate();return {...source.pins,files};}
      if(!source.file)return drawingError();
      const result=await engine.inspect({sourceSha256:source.file.sha256,sizeBytes:source.file.sizeBytes,loadContent:source.loadContent,authorize:source.revalidate},{pageStart:1,pageLimit:50},context.signal);
      await source.revalidate();return {source:source.seal,metadata:publicDrawingMetadata(result.metadata),quantityEligible:false};
    },
    async submit(context,request) {
      if(workflowContext(context))options.workflowCredentials?.assertUse(context.access);
      await drawingAuthority(options,context,true);validate(request);worker.requireAdmission(context);
      const source=await drawingSource(options,context,request,request);if(!source.seal)return drawingError();
      const operations=options.operations?.();if(!operations||!context.operation||!(workflowContext(context)||applicationContext(context)||["http","mcp"].includes(context.surface??"")&&[DRAWING_JOB_OPERATIONS[request.action],DRAWING_EXECUTE_OPERATION].includes(context.operation.apiName)))return drawingError("The actual registered drawing operation is required.",503);
      const {generation:_generation,...operation}=context.operation,surface=context.surface as "http"|"mcp"|"application"|"workflow";operations.assertContract(operation,context.access,surface);
      if(!blob.writeStream)return drawingError("Atomic drawing artifact storage is unavailable.",501);
      const {idempotencyKey,...business}=request,jobId=await exactJobId(context,idempotencyKey),version=workflowContext(context)?4 as const:applicationContext(context)?3 as const:operation.apiName===DRAWING_EXECUTE_OPERATION?2 as const:1 as const;
      if(version===3||version===4){const existing=await store.find(context,jobId);if(existing){
        await checkTaskRequest(existing,context,request);await authorizedJob(context,jobInput(existing),true,true);await source.revalidate();return publicDrawingJob(existing);
      }}
      const unsigned={version,...(version===2||version===3||version===4?{attempt:1 as const,submissionOperation:operation}:{}),
        ...(version===3?{delegationPartition:await applicationPartition(context),nativeCreatedAt:new Date((options.now??Date.now)()).toISOString()}:version===4?{workflowPartition:await workflowPartition(context),workflowRequestSha256:hash(request),workflowIdempotencyKey:idempotencyKey,nativeCreatedAt:new Date((options.now??Date.now)()).toISOString()}:{}),actor:context.actor,source:source.seal,request:business,requestSha256:hash(business),operation,surface};
      const binding=drawingCredentialBinding({executionId:jobId,projectId:context.access.projectId,resourceId:context.access.resourceId,body:unsigned});
      const delegatedAdmission=version===3?await options.delegatedCredentials!.capture(context.access,{...binding,resourceId:context.access.resourceId!}):undefined;
      const workflowAdmission=version===4?await options.workflowCredentials!.capture(context.access,{...binding,resourceId:context.access.resourceId!,requestSha256:hash(request)}):undefined;
      const admission=workflowAdmission?.primary??delegatedAdmission?.primary??await credentials.capture(context.access,binding);await store.register(context);await source.revalidate();worker.requireAdmission(context);
      const currentOperations=options.operations?.();if(!currentOperations)return drawingError("Drawing operation registry is unavailable.",503);currentOperations.assertContract(operation,context.access,surface);
      const created=await store.create(context,jobId,{...unsigned,admission,...(delegatedAdmission?{delegatedAdmission}:{}),...(workflowAdmission?{workflowAdmission}:{})}),row=created??await store.get(context,jobId);
      if(row.body.requestSha256!==unsigned.requestSha256||row.body.admission.authorityFingerprint!==admission.authorityFingerprint)return drawingError("The drawing idempotency key has a different request or original authority.",409);
      if(version===3||version===4){await checkTaskRequest(row,context,request);await requireDrawingJobCaller(options,credentials,row,context,true,true);}
      await drawingWorkerContext(options,credentials,row);await source.revalidate();return publicDrawingJob(row);
    },
    getJob:async(context,request)=>publicDrawingJob(await authorizedJob(context,request)),
    async cancel(context,request) {
      const row=await authorizedJob(context,request,true,true,true);if(row.revision!==request.expectedRevision)return drawingError("Drawing job revision changed.",409);
      if(!["queued","running","cancel_requested"].includes(row.status))return publicDrawingJob(row);
      const canceled=row.status==="queued",saved=await store.update(row,canceled?"canceled":"cancel_requested",{...row.body,...(canceled?{nativeClosed:true}:{})});if(!saved)return drawingError("Drawing job revision changed.",409);
      if(!canceled)worker.requestCancellation(row.executionId);await authorizedJob(context,request,true,true,true);return publicDrawingJob(saved);
    },
    artifact:async(context,request)=>(await artifact(context,request)).value,
    async result(context,request) {
      const {row,value}=await artifact(context,request),offset=request.offset??0,limit=request.limit??DRAWING_CHUNK_BYTES;
      if(row.body.request.action==="index"||value.mediaType!=="image/png")return drawingError("Sealed index storage is private; use the authorized native index query.",403);
      if(!Number.isSafeInteger(offset)||offset<0||offset>value.sizeBytes||!Number.isSafeInteger(limit)||limit<1||limit>DRAWING_CHUNK_BYTES)return drawingError("Invalid bounded drawing artifact range.",400);
      if(value.sizeBytes>6*1024*1024)return drawingError("The artifact exceeds its native byte budget.",413);
      const bytes=await readDrawingBytes(blob.stream(row.body.artifact!.blobRef),value,{offset,limit,maximum:DRAWING_CHUNK_BYTES},context.signal);
      const after=await artifact(context,request);if(hash(after.value)!==hash(value))return drawingError("Drawing artifact changed during read.",409);
      return {...value,offset,nextOffset:offset+bytes.length,eof:offset+bytes.length===value.sizeBytes,contentBase64:bytes.toString("base64")};
    },
    async indexQuery(context,request){const row=await authorizedJob(context,request,false,true);if(row.status!=="completed")return drawingError("A completed drawing index is required.",409);
      return queryDrawingIndex(blob,row,request,async()=>{await authorizedJob(context,request,false,true);},context.signal);},
    drain:worker.drain,start:worker.start,stop:worker.stop
  };
  return service;
}
const frame=z.object({coordinateSystem:z.literal("page-points-y-up"),pageNumber:z.number().int().min(1).max(500),width:z.number().positive().max(1e6),height:z.number().positive().max(1e6),rotation:z.union([z.literal(0),z.literal(90),z.literal(180),z.literal(270)]),cropBox:z.tuple([z.number(),z.number(),z.number(),z.number()])}).strict();
const submission=z.object({expectedCatalogSha256:z.string().regex(/^[a-f0-9]{64}$/),engineRevision:z.string().regex(/^[a-f0-9]{64}$/),branchName:z.string().min(1).max(256),transactionId:z.string().min(1).max(256),
  fileId:z.string().min(1).max(128),sourceSha256:z.string().regex(/^[a-f0-9]{64}$/),action:z.enum(["page","region","index"]),pageNumber:z.number().int().min(1).max(500),rotation:z.union([z.literal(0),z.literal(90),z.literal(180),z.literal(270)]).optional(),idempotencyKey:z.string().min(1).max(128),
  region:z.object({expectedFrame:frame,roi:z.tuple([z.number(),z.number(),z.number(),z.number()]),maxEdge:z.literal(960),maxDpi:z.literal(600),pixelsPerPagePoint:z.number().positive().max(4).optional()}).strict().optional()}).strict();
function validate(value:DrawingJobRequest){if(!submission.safeParse(value).success||value.action==="region"&&!value.region||value.action!=="region"&&value.region||value.action==="index"&&value.rotation!==undefined&&value.rotation!==0)return drawingError("Invalid bounded drawing task request.",400);}
