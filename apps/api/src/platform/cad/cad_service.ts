import {createSourceUnitCommands} from './units/cad_source_unit_service.js';
import {CAD_HVAC_SNAPSHOT_MAX_BYTES} from '#shared/agents';
import {projectNamespace} from '../projects/model/platform_projects_helpers.js';
import type {PlatformPersistenceService} from '../../core/persistence/platform_persistence_service.js';
import type {PlatformStorageOptions} from '../../core/persistence/platform_storage.js';
import {createCadCompleteQuantityResultPort,createCadCompleteSceneResultPort} from "./cad_quantity_result_transfer.js";
import {sealVerifiedResultWindow} from "./cad_result_provenance.js";
import {platformModelAccessHasAdditionalAuthority} from "../model-resources/platform_model_access_context.js";
import type {PlatformExecutionKernelPersistence} from "../executions/platform_execution_kernel.js";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import {PlatformOperationError,type PlatformOperationContext} from "../operations/platform_operation_registry.js";
import {cadJobRef,type PlatformCadService,type CadJobRequest,type CadTaskRequestPin,type CadSourceSelection,type CadReadPins} from "./cad_contract.js";
import {CadJobStore} from "./cad_job_store.js";
import {cadJobSummary,cadJobResultLimit, type CadJobCheckpoint} from "./cad_job_model.js";
import {cadJobBoundRequest, createCadJobCallerCheckpoint, requireCadJobCaller, requireCadWrite, stableCadOperation, type CadJobAuthorityOptions} from "./cad_job_authority.js";
import {cadSourceAuthority, cadDigest, cadDenied, CadError, cadStreamNext} from "./cad_source.js";
import {createCadReadService, CAD_PUBLIC_TABLES} from "./cad_read.js";
import {createCadQuantityCalculationService} from "./cad_quantity_calculation.js";
import {CAD_HATCH_SITUATION_MAX_BYTES, projectCadHatchSituation} from "./cad_hatch_situation_observation.js";
import {CAD_INVENTORY_COVERAGE_TABLE, projectCadInventorySituation, projectCadQuantityLedgerSituation, type CadInventorySituationObservation} from "./cad_inventory_situation_observation.js";
import {CAD_HVAC_TAKEOFF_TABLE} from "./quantities/cad_hvac_takeoff.js";
import {projectCadWallInventory,projectCadWallSituation} from "./cad_wall_situation_observation.js";
import {cadTimingRoot,cadTimingSpan,cadTimingSyncSpan} from "./cad_timing.js";
import {BUILDING_WALL_TABLE} from "./quantities/building_quantity_native.js";
import {runCadJobOnce, stopCadJob} from "./cad_job_worker.js";
import {CAD_RESULT_DEFAULT_WINDOW_BYTES,CAD_RESULT_MAX_WINDOW_BYTES,projectCadResultWindow} from "./cad_result_window.js";
import {createCadSceneWindowReader} from "./cad_scene_window_reader.js";
import {cadSceneJobActive,createCadSceneJobWaiter} from './cad_scene_job_wait.js';
import {createHash} from "node:crypto";
import {isCadTakeoffJob,isPrivateCadQuantityArtifact} from "./cad_takeoff_delivery_contract.js";
import {projectCadTakeoffFinal} from "./cad_takeoff_publication.js";
import {projectCadTakeoffDuctReview} from "./cad_takeoff_duct_review.js";
import {projectCadTakeoffComponentReview} from "./cad_takeoff_component_review.js";
import type {CadTakeoffReviewPort} from "./cad_takeoff_review_state.js";
export interface CadServiceOptions extends CadJobAuthorityOptions {
  takeoffReview?:CadTakeoffReviewPort;
  /** Project policy writes require the same execution persistence owner and actual project storage namespace. */
  projectUnitCommands?:{appRoot:string;persistence:PlatformPersistenceService;storage?:PlatformStorageOptions};
  kernel: PlatformExecutionKernelPersistence;
  namespace: string;
  blobStore: PlatformBlobStore;
  supportedTenants: Array<{organizationId: string; spaceId: string}>;
  /** Trusted host liveness, omitted only for explicit manual drivers. */
  workerAvailable?: () => boolean;
  onSceneQueued?: () => void;
  now?: () => string;
  leaseMs?: number;
  /** Trusted host rollout; requires a qualified native complete-area provider. */
  areaSnapshotMode?:'continuous-v1';
}
export function createPlatformCadService(options: CadServiceOptions): PlatformCadService {
  if(options.areaSnapshotMode!==undefined&&options.areaSnapshotMode!=='continuous-v1')throw Error('Invalid CAD area snapshot execution mode');
  if(options.areaSnapshotMode==='continuous-v1'&&(!options.engine.completeArea||!options.blobStore.writeStream))
    throw Error('Continuous CAD area mode requires a complete-area provider and streaming blob storage');
  if(options.projectUnitCommands&&options.projectUnitCommands.persistence.executions!==options.kernel)throw Error('CAD unit commands cannot replace their execution persistence owner');
  const sourceUnits=options.projectUnitCommands?.persistence.supportsExecutionProjectBatch?createSourceUnitCommands({...options,appRoot:options.projectUnitCommands.appRoot,persistence:options.projectUnitCommands.persistence,namespace:projectNamespace(options.projectUnitCommands.storage??{namespace:options.namespace})}):undefined;
  const sceneWaiter=createCadSceneJobWaiter();
  const store = new CadJobStore(options.kernel, options.namespace,sceneWaiter.terminal);
  const readResultWindow = createCadSceneWindowReader(options.blobStore);
  const now = options.now ?? (() => new Date().toISOString());
  const worker = {...options, now, leaseMs: options.leaseMs ?? 30000};
  if (worker.leaseMs < 1000 || worker.leaseMs > 300000) throw new Error("Invalid CAD worker lease budget");
  const supported = (scope: {organizationId: string; spaceId: string}) => {
    if (!options.supportedTenants.some(item => item.organizationId === scope.organizationId && item.spaceId === scope.spaceId))
      return cadDenied("No native CAD worker serves this tenant.", 503);
  };
  const requireWorker = () => {
    if (options.workerAvailable && !options.workerAvailable())
      throw new CadError("cad_worker_unavailable", "The native CAD worker is not accepting tasks.", 503);
  };
  function notifySceneQueued(job:CadJobCheckpoint){
    if(job.action!=="scene")return;
    try{options.onSceneQueued?.();}catch{/* Polling can still claim the committed job. */}
  }
  const load = async (context: PlatformOperationContext, jobId: string, write = false, privateResult = false) => {
    const view = await store.get(context, jobId);
    if (!view) return cadDenied("CAD job is unavailable.", 404);
    await requireCadJobCaller(options, view.job, context, write, privateResult);
    return view;
  };
  const nativeJobId=(context:PlatformOperationContext,key:string)=>{
    if(!/^[A-Za-z0-9_.:-]{1,128}$/u.test(key))return cadDenied("Invalid CAD task key.",400);
    return cadDigest({organizationId:context.organizationId,spaceId:context.spaceId,projectId:context.access.projectId,resourceId:context.access.resourceId,actor:context.actor,key});
  };
  function requireExecute(context:PlatformOperationContext) {
    if(context.operation?.apiName!=="platform.cad.jobs.execute.v1"||!["verified_session","mcp_oauth"].includes(context.access.principal?.source??'')||platformModelAccessHasAdditionalAuthority(context.access))
      return cadDenied("CAD Tasks require their original primary execute identity.");
  }
  function requestPin(job:CadJobCheckpoint):CadTaskRequestPin {
    return {source:structuredClone(job.source),requestDigest:job.requestDigest,action:job.action,...(job.table?{table:job.table}:{}),...(job.allowPartialDisplay!==undefined?{allowPartialDisplay:job.allowPartialDisplay}:{})};
  }
  function taskIdentity(job:CadJobCheckpoint):string {
    return cadDigest({version:job.version,jobId:job.jobId,organizationId:job.organizationId,spaceId:job.spaceId,projectId:job.projectId,resourceId:job.resourceId,actor:job.actor,
      createdAt:job.createdAt,attempt:job.attempt,operation:job.operation,submissionOperation:job.submissionOperation,surface:job.surface,
      source:job.source,action:job.action,table:job.table,allowPartialDisplay:job.allowPartialDisplay,idempotencyKey:job.idempotencyKey,requestDigest:job.requestDigest,
      admission:job.admission,binding:job.binding});
  }
  function checkTaskRequest(job:CadJobCheckpoint,context:PlatformOperationContext,request:CadJobRequest|CadTaskRequestPin) {
    if(job.version!=="cad-job-v2"||!job.submissionOperation||cadDigest(stableCadOperation(context))!==cadDigest(job.submissionOperation))return cadDenied("CAD Task original contract changed.",409);
    if("idempotencyKey" in request) {
      if(nativeJobId(context,request.idempotencyKey)!==job.jobId||request.fileId!==job.source.fileId||request.sourceSha256!==job.source.sourceSha256
        ||request.action!==job.action||request.table!==job.table||request.allowPartialDisplay!==job.allowPartialDisplay
        ||request.expectedCatalogSha256!==undefined&&request.expectedCatalogSha256!==job.source.catalogSha256
        ||request.expectedUnitPolicySha256!==undefined&&request.expectedUnitPolicySha256!==job.source.unitPolicySha256
        ||request.expectedEngineRevision!==undefined&&request.expectedEngineRevision!==job.source.engine.revision)return cadDenied("CAD Task request changed.",409);
    }else if(cadDigest(request)!==cadDigest(requestPin(job)))return cadDenied("CAD Task request pin changed.",409);
  }
  async function readSituationJob<T>(context:PlatformOperationContext,jobId:string,project:(job:CadJobCheckpoint)=>T|Promise<T>){
    const view=await store.get(context,jobId);
    if(!view)return cadDenied("CAD job is unavailable.",404);
    const {job}=view,authorize=createCadJobCallerCheckpoint(options,job,context);
    await authorize();
    const observation=await project(job);
    const current=await store.get(context,jobId);
    const sameStagedEvidence=current&&job.status==="reviewing"&&["reviewing","completed"].includes(current.job.status)&&
      cadDigest([job.attempt,job.binding,job.admission,job.result,job.quantityLedgerInventory??null])===
      cadDigest([current.job.attempt,current.job.binding,current.job.admission,current.job.result,current.job.quantityLedgerInventory??null]);
    if(current?.revision!==view.revision&&!sameStagedEvidence)return cadDenied("CAD evidence changed before observation.",409);
    await authorize();
    context.signal?.throwIfAborted();
    const {projectId,resourceId,fileId}=job.source;
    return {...observation,reviewSource:{projectId,resourceId,fileId}};
  }
  async function readVerifiedArtifact(artifact:{blobRef:string;sizeBytes:number;sha256:string},signal?:AbortSignal){
    const bytes=Buffer.allocUnsafe(artifact.sizeBytes),hash=createHash("sha256");
    const iterator=options.blobStore.stream(artifact.blobRef)[Symbol.asyncIterator]();
    let size=0;
    try {
      try {
        while(true){
          const next=await cadStreamNext(iterator,signal);
          if(next.done)break;
          if(next.value.length>bytes.length-size)return cadDenied("CAD artifact exceeds its published size.",409);
          bytes.set(next.value,size);hash.update(next.value);size+=next.value.length;
        }
      } finally {
        const closing=iterator.return?.();
        if(signal?.aborted)void closing?.catch(()=>undefined);
        else await closing;
      }
    } catch(error){
      signal?.throwIfAborted();
      if(error instanceof CadError)throw error;
      throw new CadError("cad_result_invalid","The published CAD artifact could not be verified.",409);
    }
    if(size!==bytes.length||hash.digest("hex")!==artifact.sha256)return cadDenied("CAD artifact does not match its published result.",409);
    return bytes;
  }
  async function projectSituationArtifact<T>(context:PlatformOperationContext,job:CadJobCheckpoint,table:string|readonly string[],project:(job:CadJobCheckpoint,bytes:Uint8Array)=>T){
      const result = job.result;
      const selected=typeof table==="string"?job.table===table:job.table!==undefined&&table.includes(job.table);
      const available=job.status==="completed"&&job.phase==="terminal"||job.status==="reviewing"&&job.table===CAD_HVAC_TAKEOFF_TABLE;
      if (job.action !== "table_snapshot" || !selected || !available || result?.mediaType !== "application/json" || result.sizeBytes > CAD_HATCH_SITUATION_MAX_BYTES)
        return cadDenied("A completed CAD coverage snapshot is required.", 409);
      const bytes=await cadTimingSpan("situation.snapshot.read",()=>readVerifiedArtifact(result,context.signal));
      return cadTimingSyncSpan("situation.snapshot.project",()=>project(job,bytes));
  }
  function readSituationArtifact<T>(context:PlatformOperationContext,jobId:string,table:string,project:(job:CadJobCheckpoint,bytes:Uint8Array)=>T){
    return readSituationJob(context,jobId,job=>projectSituationArtifact(context,job,table,project));
  }
  async function authorizeTakeoff(context:PlatformOperationContext,view:NonNullable<Awaited<ReturnType<typeof store.get>>>){
    if(!["verified_session","mcp_oauth"].includes(context.access.principal?.source??"")||platformModelAccessHasAdditionalAuthority(context.access))
      return cadDenied("CAD takeoff requires a current human credential.");
    // Final downloads also allow the same account's current browser login. Both
    // it and the original task credential have to authorize the pinned source.
    await requireCadJobCaller(options,view.job,context,false,false,context.access.principal?.source==="mcp_oauth");
    const fresh=await store.get(context,view.job.jobId);
    if(fresh?.revision!==view.revision)return cadDenied("CAD takeoff changed during delivery.",409);
    context.signal?.throwIfAborted();
    if(view.job.status!=="completed"||!view.job.takeoffDelivery)
      throw new CadError("cad_takeoff_not_ready",view.job.status==="completed"?"This earlier quantity task has no Excel result. Submit a new takeoff.":"CAD takeoff is not complete.",409);
  }
  async function readHvacReview<T>(context:PlatformOperationContext,request:CadSourceSelection&Required<CadReadPins>&{jobId:string},
    project:(job:CadJobCheckpoint,bytes:Uint8Array)=>T){
    const view=await store.get(context,request.jobId);
    if(!view||view.job.action!=="table_snapshot"||view.job.table!==CAD_HVAC_TAKEOFF_TABLE)
      return cadDenied("An authorized HVAC takeoff result is required.",404);
    const {source}=view.job;
    if(source.fileId!==request.fileId||source.sourceSha256!==request.sourceSha256||source.catalogSha256!==request.expectedCatalogSha256||
      source.unitPolicySha256!==request.expectedUnitPolicySha256||source.engine.revision!==request.expectedEngineRevision)return cadDenied("CAD takeoff source changed.",409);
    if(view.job.result&&view.job.result.sizeBytes>CAD_HVAC_SNAPSHOT_MAX_BYTES)return cadDenied("The HVAC takeoff evidence exceeds its review budget.",413);
    await authorizeTakeoff(context,view);
    const review=await projectSituationArtifact(context,view.job,CAD_HVAC_TAKEOFF_TABLE,project);
    await authorizeTakeoff(context,view);
    return {job:cadJobSummary(view.job,view.revision),review};
  }
  const service: PlatformCadService = {
    sourceUnits,
    supportsSourceViews:typeof options.engine.sourceViews?.read==='function',
    withCompleteQuantityResult:createCadCompleteQuantityResultPort({authority:options,store:options.blobStore,readCurrent:(context,jobId)=>store.get(context,jobId)}),
    withCompleteSceneResult:createCadCompleteSceneResultPort({authority:options,store:options.blobStore,readCurrent:(context,jobId)=>store.get(context,jobId)}),
    async readTakeoffOutcome(context,jobId){
      const view=await store.get(context,jobId);
      if(!view||!isCadTakeoffJob(view.job))return;
      await authorizeTakeoff(context,view);
      return {job:cadJobSummary(view.job,view.revision),takeoff:projectCadTakeoffFinal(view.job,view.revision)};
    },
    async readTakeoffDuctReview(context,request){
      const {job,review}=await readHvacReview(context,request,(j,b)=>projectCadTakeoffDuctReview(j,b,request.ductReview));
      return {job,ductReview:review};
    },
    async readTakeoffComponentReview(context,request){
      const {job,review}=await readHvacReview(context,request,(j,b)=>projectCadTakeoffComponentReview(j,b,request.componentReview));
      return {job,componentReview:review};
    },
    async downloadTakeoff(context,request){
      const view=await store.get(context,request.jobId);
      if(!view||!isCadTakeoffJob(view.job))return cadDenied("CAD takeoff result is unavailable.",404);
      const {source}=view.job;
      if(view.revision!==request.expectedRevision||source.fileId!==request.fileId||source.sourceSha256!==request.sourceSha256||
        source.catalogSha256!==request.expectedCatalogSha256||source.unitPolicySha256!==request.expectedUnitPolicySha256||source.engine.revision!==request.expectedEngineRevision)
        return cadDenied("CAD takeoff source or revision changed.",409);
      await authorizeTakeoff(context,view);
      const delivery=view.job.takeoffDelivery!;
      const bytes=await readVerifiedArtifact(delivery,context.signal);
      await authorizeTakeoff(context,view);
      return {bytes,job:cadJobSummary(view.job,view.revision),workbook:projectCadTakeoffFinal(view.job,view.revision).workbook};
    },
    calculateQuantity: createCadQuantityCalculationService(options),
    readHatchSituation:(context,jobId)=>readSituationArtifact(context,jobId,"quantity_coverage",projectCadHatchSituation),
    readInventorySituation:(context,jobId)=>readSituationJob<CadInventorySituationObservation & {automaticTakeoffReview?:true}>(context,jobId,async job=>{
      const evidence=job.action==="quantity_export"?projectCadQuantityLedgerSituation(job):
        await projectSituationArtifact(context,job,[CAD_INVENTORY_COVERAGE_TABLE,CAD_HVAC_TAKEOFF_TABLE],projectCadInventorySituation);
      return {...evidence,...(job.takeoffReview?{automaticTakeoffReview:true as const}:{})};
    }),
    readWallSituation:(context,jobId)=>cadTimingRoot("situation.wall.snapshot",()=>readSituationArtifact(context,jobId,BUILDING_WALL_TABLE,projectCadWallSituation)),
    async listWallSituationSources(context,selection){
      const projectId=context.access.projectId;
      if(!projectId)return {items:[],truncated:false};
      const exact=selection?await store.get(context,selection.jobId):undefined;
      const views=selection?(exact?[exact]:[]):await store.list(context,{projectId,status:"completed"},100);
      const items=[];
      for(const {job} of views){
        context.signal?.throwIfAborted();
        if(job.actor!==context.actor||job.source.projectId!==projectId||job.table!==BUILDING_WALL_TABLE||
          job.action!=="table_snapshot"||job.phase!=="terminal"||job.status!=="completed"||
          !job.finishedAt||job.result?.mediaType!=="application/json"||
          selection&&job.source.resourceId!==selection.resourceId)continue;
        const {resourceId,fileName}=job.source;
        const sourceContext:PlatformOperationContext={...context,access:{...context.access,projectId,resourceId,resourceType:"upload-files",scope:"project",mode:"read"}};
        const choice={jobId:job.jobId,projectId,resourceId,fileName,finishedAt:job.finishedAt};
        try{
          if(selection){
            const {inventory,reviewSource,sourceSha256}=await cadTimingRoot("situation.wall.snapshot",()=>readSituationArtifact(sourceContext,job.jobId,BUILDING_WALL_TABLE,projectCadWallInventory));
            items.push({...choice,inventory,reviewSource:{...reviewSource,sourceSha256}});
          }else{
            await requireCadJobCaller(options,job,sourceContext,false,true,true);
            items.push(choice);
          }
        }catch(error){
          if(!(error instanceof CadError||error instanceof PlatformOperationError)||![401,403,404,409,410].includes(error.status))throw error;
          continue;
        }
        if(items.length>30)break;
      }
      return {items:items.slice(0,30),truncated:items.length>30||!selection&&views.length===100};
    },
    async taskBinding(context,reference,request) {
      requireExecute(context);
      const view=await load(context,reference.jobId,false,true),job=view.job;
      if(reference.provider!=="platform.cad.v1"||reference.attempt!==job.attempt||reference.createdAt!==job.createdAt)return cadDenied("CAD Task attempt changed.",409);
      checkTaskRequest(job,context,request);
      const fresh=await load(context,job.jobId,false,true);
      if(taskIdentity(fresh.job)!==taskIdentity(job))return cadDenied("CAD Task changed during binding.",409);
      return {build:cadJobSummary(fresh.job,fresh.revision),authorityExpiresAt:new Date(fresh.job.admission.expiresAt).toISOString(),request:requestPin(fresh.job)};
    },
    async recoverTaskAdmission(context,request) {
      requireExecute(context);const jobId=nativeJobId(context,request.idempotencyKey);
      await cadSourceAuthority(options,context);
      const view=await store.get(context,jobId);if(!view)return null;
      const current=await requireCadJobCaller(options,view.job,context,false,true);
      if(view.job.attempt!==1||cadDigest(view.job.operation)!==cadDigest(view.job.submissionOperation))return cadDenied("CAD original attempt cannot be recovered.",409);
      checkTaskRequest(view.job,context,request);
      await service.taskBinding(context,cadJobRef(cadJobSummary(view.job,view.revision)),request);
      const fresh=await load(context,jobId,false,true);
      if(taskIdentity(fresh.job)!==taskIdentity(view.job))return cadDenied("CAD changed during admission recovery.",409);
      const build=cadJobSummary(fresh.job,fresh.revision);
      return {admission:{phase:"admitted",job:cadJobRef(build),build},authorityContext:current.context,authorityExpiresAt:new Date(view.job.admission.expiresAt).toISOString()};
    },
    async taskResultWindow(context,reference,request,window={}) {
      await service.taskBinding(context,reference,request);
      const actual=await service.result(context,reference.jobId,window);
      const final=await service.taskBinding(context,reference,request);
      if(cadDigest(actual.job.result)!==cadDigest(final.build.result)||actual.job.attempt!==reference.attempt||!actual.job.result)return cadDenied("CAD result receipt changed.",409);
      const eof=actual.offset+actual.returnedBytes===actual.totalBytes;
      return {job:cadJobRef(actual.job),action:actual.job.action,source:actual.job.source,artifact:actual.job.result,content:actual.content,encoding:actual.encoding,offset:actual.offset,returnedBytes:actual.returnedBytes,totalBytes:actual.totalBytes,nextOffset:eof?null:actual.offset+actual.returnedBytes,eof};
    },
    read: createCadReadService(options),
    async submit(context, request: CadJobRequest) {
      supported(context); requireWorker(); await requireCadWrite(options, context);
      const surface = context.surface;
      if (surface !== "http" && surface !== "mcp") return cadDenied("CAD job admission requires its verified HTTP or MCP surface.");
      if (!/^[A-Za-z0-9_.:-]{1,128}$/u.test(request.idempotencyKey) || !["inspect","table_snapshot","scene","quantity_export"].includes(request.action))
        return cadDenied("Invalid CAD task admission.", 400);
      if (request.action === "table_snapshot" && (!request.table || !CAD_PUBLIC_TABLES.has(request.table)&&request.table!==CAD_HVAC_TAKEOFF_TABLE)
        || request.action !== "table_snapshot" && request.table !== undefined)
        return cadDenied("CAD task table must match its action.", 400);
      if(request.action==="table_snapshot"&&request.table==="quantity_primitives")
        return cadDenied("Use quantity_export for a final takeoff workbook. Individual source records are available through CAD query.",400);
      if(request.action==="table_snapshot"&&request.table==="source_hatch_failures")return cadDenied("Source HATCH diagnostics are query-only until metadata-preserving snapshot delivery is qualified.",400);
      const source = await cadSourceAuthority(options, context, request, request);
      if(request.action==='quantity_export'&&(!options.engine.completeQuantity||!options.blobStore.writeStream))
        return cadDenied('Complete CAD quantity export is unavailable on this provider.',503);
      const operation = stableCadOperation(context);
      const jobId = nativeJobId(context,request.idempotencyKey);
      const version=operation.apiName==="platform.cad.jobs.execute.v1"?"cad-job-v2" as const:"cad-job-v1" as const;
      const submission=version==="cad-job-v2"?{submissionOperation:operation}:{};
      const bound = {source: source.pin!, action: request.action, operation,
        ...(request.table ? {table: request.table} : {}), ...(request.allowPartialDisplay !== undefined ? {allowPartialDisplay: request.allowPartialDisplay} : {})};
      const binding = {domain: "cad", operation: operation.apiName, projectId: source.pin!.projectId, request: cadJobBoundRequest({...bound,version,attempt:1,...submission,jobId,idempotencyKey:request.idempotencyKey})};
      // Capture the original authorized use context, never the source reader's reduced access.
      const admission = await options.credentialAuthority.capture(context.access, binding);
      const requestDigest = cadDigest({request: binding.request, authorityFingerprint: admission.authorityFingerprint});
      const existing = await store.get(context, jobId);
      if (existing) {
        if (existing.job.requestDigest !== requestDigest) throw new CadError("cad_idempotency_conflict", "CAD task key already binds another request or original credential.", 409);
        await requireCadJobCaller(options, existing.job, context);
        return cadJobSummary(existing.job, existing.revision);
      }
      await source.assertCurrent(); context.signal?.throwIfAborted();
      const timestamp = now();
      const job: CadJobCheckpoint = {version, ...submission, jobId, organizationId: context.organizationId, spaceId: context.spaceId,
        projectId: source.pin!.projectId, resourceId: source.pin!.resourceId, actor: context.actor, ...bound,
        surface, binding, admission, idempotencyKey: request.idempotencyKey, requestDigest,
        status: "queued", phase: "admitted", attempt: 1, createdAt: timestamp, updatedAt: timestamp, engineStopConfirmed: true, canRetry: false};
      requireWorker();
      try {
        const saved = await store.save(job, null, requireWorker);
        notifySceneQueued(saved.job);
        return cadJobSummary(saved.job, saved.revision);
      }
      catch (error) {
        if (!(error instanceof CadError) || error.code !== "cad_job_changed") throw error;
        const raced = await load(context, jobId);
        if (raced.job.requestDigest !== requestDigest) throw new CadError("cad_idempotency_conflict", "CAD task key conflicts with a concurrent admission.", 409);
        return cadJobSummary(raced.job, raced.revision);
      }
    },
    async getJob(context, jobId) {const view = await load(context, jobId); return cadJobSummary(view.job, view.revision);},
    async waitSceneJob(context,jobId,pins){
      const initial=await load(context,jobId),source=initial.job.source;
      if(initial.job.action!=='scene'||pins.expectedCatalogSha256!==source.catalogSha256||
        pins.expectedUnitPolicySha256!==source.unitPolicySha256||pins.expectedEngineRevision!==source.engine.revision)
        return cadDenied('Scene job or its source pins changed.',409);
      if(!cadSceneJobActive(initial.job))return cadJobSummary(initial.job,initial.revision);
      await sceneWaiter.wait(initial.job,async()=>{
        const current=await store.get(context,jobId);
        return !current||current.job.attempt!==initial.job.attempt||!cadSceneJobActive(current.job);
      },context.signal);
      const current=await load(context,jobId);
      if(current.revision<initial.revision||current.job.attempt!==initial.job.attempt||cadDigest(current.job.source)!==cadDigest(source))
        return cadDenied('Scene job changed while waiting.',409);
      return cadJobSummary(current.job,current.revision);
    },
    async listJobs(context) {
      await cadSourceAuthority(options, context);
      const views = await store.list(context, {projectId: context.access.projectId, resourceId: context.access.resourceId});
      const result = [];
      for (const view of views) {
        if (view.job.actor !== context.actor) continue;
        await requireCadJobCaller(options, view.job, context);
        result.push(cadJobSummary(view.job, view.revision));
      }
      return result;
    },
    result:(context,jobId,window={})=>cadTimingRoot("job.result.window",async()=>{
      const view = await cadTimingSpan("result.authority",()=>load(context,jobId,false,true));
      if(isPrivateCadQuantityArtifact(view.job))throw new CadError("cad_takeoff_final_only","CAD takeoff delivers its final Excel report. Submit a takeoff for the selected drawing.",409);
      if (view.job.status !== "completed" || !view.job.result) return cadDenied("CAD result is not complete.", 409);
      const result = view.job.result, offset = window.offset ?? 0, length = window.length ?? CAD_RESULT_DEFAULT_WINDOW_BYTES;
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > result.sizeBytes || !Number.isSafeInteger(length) || length < 1 || length > CAD_RESULT_MAX_WINDOW_BYTES)
        return cadDenied("Invalid CAD result byte window.", 400);
      if (result.sizeBytes > cadJobResultLimit(view.job.action)) return cadDenied("CAD artifact exceeds its stored size.", 409);
      const batchKey = view.job.action === "scene" && result.sizeBytes > CAD_RESULT_MAX_WINDOW_BYTES
        ? cadDigest([context.organizationId,context.spaceId,view.job.projectId,view.job.resourceId,context.actor,jobId,view.revision,result])
        : undefined;
      const bytes = await cadTimingSpan("result.blobVerify",()=>readResultWindow(batchKey,result,offset,length,context.signal));
      await cadTimingSpan("result.authority",()=>requireCadJobCaller(options,view.job,context,false,true));
      const current = await cadTimingSpan("result.jobCurrent",()=>store.get(context,jobId));
      if (!current || current.revision !== view.revision) return cadDenied("CAD result changed during delivery.", 409);
      const output=projectCadResultWindow(cadJobSummary(view.job, view.revision),offset,result.sizeBytes,bytes);
      const boundRevision=view.revision,boundJob=cadDigest(output.job);
      return sealVerifiedResultWindow(service.result,output,{jobId,offset:window.offset,length:window.length},context,async currentContext=>{
        const fresh=await load(currentContext,jobId,false,true);
        if(fresh.revision!==boundRevision||cadDigest(cadJobSummary(fresh.job,fresh.revision))!==boundJob)return cadDenied("CAD result changed before verified window delivery.",409);
        currentContext.signal?.throwIfAborted();
      });
    }),
    async cancel(context, jobId, expectedRevision) {
      const view = await load(context, jobId, true);
      if (view.revision !== expectedRevision) return cadDenied("CAD job revision changed.", 409);
      if(view.job.status==="reviewing"){
        const timestamp=now(),{takeoffDelivery:_delivery,quantityLedgerInventory:_inventory,...body}=view.job;
        const saved=await store.save({...body,status:"canceled",phase:"terminal",finishedAt:timestamp,updatedAt:timestamp,
          cancellationRequestedAt:timestamp,cancellationCompletedAt:timestamp,canRetry:false},view.revision);
        if(body.takeoffReview)await options.takeoffReview?.stop(body,body.takeoffReview).catch(()=>undefined);
        return cadJobSummary(saved.job,saved.revision);
      }
      if (!["queued","running","cancel_requested"].includes(view.job.status)) return cadJobSummary(view.job, view.revision);
      if (view.job.status === "cancel_requested") return cadJobSummary(view.job, view.revision);
      const timestamp = now(), queued = view.job.status === "queued";
      const job: CadJobCheckpoint = {...view.job, status: queued ? "canceled" : "cancel_requested", updatedAt: timestamp,
        cancellationRequestedAt: timestamp, canRetry: false,
        ...(queued ? {phase: "terminal", finishedAt: timestamp, cancellationCompletedAt: timestamp, engineStopConfirmed: true} : {engineStopConfirmed: view.job.phase === "storing" && view.job.engineStopConfirmed === true})};
      const saved = await store.save(job, view.revision); stopCadJob(store, job);
      return cadJobSummary(saved.job, saved.revision);
    },
    async retry(context, jobId, expectedRevision) {
      supported(context); requireWorker(); const view = await load(context, jobId, true);
      if (view.revision !== expectedRevision) return cadDenied("CAD job revision changed.", 409);
      if (view.job.status !== "failed" || !view.job.canRetry || view.job.attempt >= 5 || view.job.phase !== "terminal")
        return cadDenied("CAD task has no safely retryable pre-dispatch failure.", 409);
      let job = {...view.job, status: "queued" as const, phase: "admitted" as const, attempt: view.job.attempt + 1,
        updatedAt: now(), engineStopConfirmed: true, canRetry: false};
      if(job.version==="cad-job-v2") {
        const current=await requireCadJobCaller(options,view.job,context,true,true),operation=stableCadOperation(context);
        if(operation.apiName!=="platform.cad.jobs.retry.v1")return cadDenied("CAD retry requires its real registered operation.");
        job={...job,operation};const binding={domain:"cad",operation:operation.apiName,projectId:job.projectId,request:cadJobBoundRequest(job)};
        const admission=await options.credentialAuthority.capture(current.context.access,binding);
        job={...job,binding,admission,requestDigest:cadDigest({request:binding.request,authorityFingerprint:admission.authorityFingerprint})};
      }
      delete job.failure; delete job.finishedAt; delete job.startedAt; delete job.lease;
      requireWorker();
      const saved = await store.save(job, view.revision, requireWorker);
      notifySceneQueued(saved.job);
      return cadJobSummary(saved.job, saved.revision);
    },
    async runOnce(tenant, workerId) {supported(tenant); return runCadJobOnce(store, worker, tenant, workerId);},
    async drain(tenant, workerId, limit = 10) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) return cadDenied("Invalid CAD worker drain budget.", 400);
      const results = [];
      for (let index = 0; index < limit; index++) {const result = await service.runOnce(tenant, workerId); if (!result) break; results.push(result);}
      return results;
    }
  };
  return service;
}
