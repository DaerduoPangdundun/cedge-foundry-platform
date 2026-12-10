import {emitCadSceneFailureDiagnostic} from './cad_scene_failure_diagnostic.js';
import {emitCadOperationFailureDiagnostic} from './cad_operation_failure_diagnostic.js';
import {isCadIncompleteSceneReceipt} from './transport/platform_cad_scene_response.js';
import {createHash, randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {PlatformBlobStore,PlatformBlobReference} from "../../core/persistence/platform_blob_store.js";
import {persistCadCompleteQuantity} from './cad_quantity_export.js';
import {CAD_QUANTITY_PARQUET_MEDIA_TYPE} from './cad_quantity_export_contract.js';
import {CadJobStore, type CadJobView} from "./cad_job_store.js";
import {cadJobSummary, type CadJobCheckpoint} from "./cad_job_model.js";
import {validCadSceneReceipt} from "./cad_scene_receipt.js";
import type {CadSceneReceipt} from "./cad_contract.js";
import {resolveCadJobAuthority, type CadJobAuthorityOptions} from "./cad_job_authority.js";
import {CadError, cadDenied, withCadSourceBytes} from "./cad_source.js";
import {queryCadSource} from "./cad_read.js";
import {createCadAreaEvidence} from './cad_area_stream.js';
import {BUILDING_AREA_TABLE,BUILDING_WALL_TABLE} from './quantities/building_quantity_native.js';
import {reviewCapturedWallStations} from './quantities/building_quantity_walls.js';
import type {CadWallInventoryWitness} from './cad_quantity_coverage_projection.js';
import {cadTimingRoot,cadTimingSpan,cadTimingSyncSpan} from './cad_timing.js';
import {createCadContinuousAreaEvidence} from './cad_area_continuous_evidence.js';
import {createCadAreaJobUnitWitness} from './cad_area_job_unit_witness.js';
import {CAD_WALL_OPENING_SAMPLE_LIMIT,projectCadWallOpeningReview} from './cad_wall_opening_review.js';
import {createCadHvacTakeoffSnapshot} from "./cad_hvac_takeoff_snapshot.js";
import {CAD_HVAC_TAKEOFF_TABLE} from "./quantities/cad_hvac_takeoff.js";
import {createCadMeasurementReport,type CadQuantityLedgerInventory} from "./cad_quantity_inventory.js";
import {createCadTakeoffWorkbook} from "./cad_takeoff_workbook.js";
import {CAD_TAKEOFF_MEDIA_TYPE,cadTakeoffDeliverySchema} from "./cad_takeoff_delivery_contract.js";
import {CAD_TAKEOFF_REVIEW_WINDOW_MS,type CadTakeoffReviewPort} from "./cad_takeoff_review_state.js";
import {reconcileCadTakeoffReview} from "./cad_takeoff_review_worker.js";
const active = new Map<string, AbortController>();
const activeKey = (store: CadJobStore, job: CadJobCheckpoint) => `${store.namespace}/${job.organizationId}/${job.spaceId}/${job.jobId}`;
const isHvacSnapshot = (job: CadJobCheckpoint) => job.action === 'table_snapshot' && job.table === CAD_HVAC_TAKEOFF_TABLE;
export function stopCadJob(store: CadJobStore, job: CadJobCheckpoint) {active.get(activeKey(store, job))?.abort(new CadError("cad_canceled", "CAD task cancellation requested.", 409));}
export interface CadJobWorkerOptions extends CadJobAuthorityOptions {blobStore: PlatformBlobStore; leaseMs: number; now(): string;
  takeoffReview?:CadTakeoffReviewPort;
  /** Trusted composition opt-in only, after provider qualification. Never a task/MCP argument. */
  areaSnapshotMode?:'continuous-v1'}
type CadJobTablePage=Extract<Awaited<ReturnType<typeof queryCadSource>>['value'],{fields:unknown;records:unknown;page:unknown}>;
/** Durable table jobs consume pages only, never any quantity evidence delivery representation. */
export function assertCadJobTablePage(value:unknown):asserts value is CadJobTablePage {
  if(value===null||typeof value!=='object'||Array.isArray(value)||'evidence' in value||'evidenceBundle' in value||!('fields' in value)||!Array.isArray(value.fields)
    ||!('records' in value)||!Array.isArray(value.records)||!('page' in value)||!value.page||typeof value.page!=='object'||Array.isArray(value.page))
    return cadDenied('CAD table snapshots require a native table page, never quantity evidence byte windows or bundles.',502);
}
export async function runCadJobOnce(store: CadJobStore, options: CadJobWorkerOptions, tenant: {organizationId: string; spaceId: string}, workerId: string = randomUUID()) {
  const now = options.now();
  for (const status of ["running", "cancel_requested"]) for (const view of await store.list(tenant, {status})) {
    if (!view.job.lease || view.job.lease.until > now) continue;
    const evidence = engineSettlement(view.job), canceled = view.job.status === "cancel_requested" && evidence.confirmed;
    const {lease: _lease, cancellationCompletedAt: _oldCompletion, ...body} = view.job;
    const finished = options.now();
    try {const recovered = await store.save({...body, status: !evidence.confirmed ? "interrupted" : canceled ? "canceled" : "failed", phase: "terminal", updatedAt: finished, finishedAt: finished,
      engineStopConfirmed: evidence.confirmed, canRetry: evidence.preDispatch && !canceled,
      failure: {code: !evidence.confirmed ? "cad_engine_outcome_unknown" : canceled ? "cad_canceled" : evidence.preDispatch ? "cad_worker_expired_before_dispatch" : "cad_worker_expired_after_engine"},
      ...(canceled ? {cancellationRequestedAt: body.cancellationRequestedAt ?? finished, cancellationCompletedAt: finished} : {})}, view.revision);
      if (isHvacSnapshot(view.job) && !evidence.confirmed) {
        emitHvacSnapshotFailure(view.job, 'lease_expired');
      }
      stopCadJob(store, view.job); return cadJobSummary(recovered.job, recovered.revision);}
    catch (error) {if (!(error instanceof CadError && error.code === "cad_job_changed")) throw error;}
  }
  for(const candidate of await store.list(tenant,{status:"reviewing"})){
    if(candidate.job.takeoffReview?.nextCheckAt&&candidate.job.takeoffReview.nextCheckAt<=now){
      const reviewed=await reconcileCadTakeoffReview(store,options,candidate);
      if(reviewed)return reviewed;
    }
  }
  for (const candidate of await store.list(tenant, {status: "queued"})) {
    const token = randomUUID(), started = options.now(); let claimed: CadJobView;
    try {claimed = await store.save({...candidate.job, status: "running", phase: "source_loading", startedAt: started, updatedAt: started,
      lease: {token, workerId, until: new Date(Date.parse(started) + options.leaseMs).toISOString()}}, candidate.revision);}
    catch (error) {if (error instanceof CadError && error.code === "cad_job_changed") continue; throw error;}
    const run=()=>runClaim(store,options,claimed,token);
    if(claimed.job.action==="scene")return cadTimingRoot("job.scene",run);
    if(isHvacSnapshot(claimed.job))return cadTimingRoot("job.hvac.snapshot",run);
    if(claimed.job.action==="table_snapshot"&&claimed.job.table===BUILDING_AREA_TABLE)return cadTimingRoot("job.area.snapshot",run);
    return claimed.job.action==="table_snapshot"&&claimed.job.table===BUILDING_WALL_TABLE?cadTimingRoot("job.wall.snapshot",run):run();
  }
  return null;
}
function emitHvacSnapshotFailure(job: CadJobCheckpoint, path: 'lease_expired' | 'heartbeat' | 'execution', error?: unknown) {
  emitCadOperationFailureDiagnostic(error, ({errorName, systemCode, frames}) => {
    const reason = error instanceof CadError && ['cad_lease_lost', 'cad_job_changed', 'cad_source_unavailable', 'cad_canceled'].includes(error.code)
      ? error.code : undefined;
    const jobId = /^[a-f0-9]{64}$/u.test(job.jobId) ? job.jobId : createHash('sha256').update(job.jobId).digest('hex');
    console.warn(JSON.stringify({kind: 'cad_hvac_snapshot_failure', jobId, attempt: job.attempt, phase: job.phase,
      path, reason, errorName, systemCode, frames}));
  });
}
async function runClaim(store: CadJobStore, options: CadJobWorkerOptions, claimed: CadJobView, token: string) {
  const controller = new AbortController(), tenant = {organizationId: claimed.job.organizationId, spaceId: claimed.job.spaceId};
  const key = activeKey(store, claimed.job); active.set(key, controller);
  let chain: Promise<unknown> = Promise.resolve(), heartbeatError: unknown;
  const currentClaim=async(allowStop=false,sourceFingerprint?:string):Promise<CadJobView>=>{
      const current = await store.get(tenant, claimed.job.jobId);
      if (!current || !current.job.lease || current.job.lease.token !== token || Date.parse(current.job.lease.until)<=Date.parse(options.now()) || current.job.attempt !== claimed.job.attempt
        || !["running","cancel_requested"].includes(current.job.status)) throw new CadError("cad_lease_lost", "CAD worker lost its durable lease.", 409);
      if (!allowStop) {
        controller.signal.throwIfAborted();
        if (current.job.status === "cancel_requested") throw new CadError("cad_canceled", "CAD task cancellation requested.", 409);
        const authority=await cadTimingSpan("job.authority",()=>resolveCadJobAuthority(options,current.job,controller.signal,true));
        if(sourceFingerprint!==undefined&&authority.source.fingerprint!==sourceFingerprint)
          return cadDenied('CAD source or original permissions changed during execution.',409);
        if(Date.parse(current.job.lease.until)<=Date.parse(options.now()))
          throw new CadError('cad_lease_lost','CAD worker lease expired during authority IO.',409);
      }
      return current;
  };
  const mutate = (change: (job: CadJobCheckpoint) => CadJobCheckpoint, allowStop = false): Promise<CadJobView> => {
    const pending = chain.then(async () => {
      const current=await currentClaim(allowStop);
      const next = change(structuredClone(current.job));
      const updated = await store.save(next, current.revision); claimed = updated; return updated;
    });
    chain = pending.catch(() => undefined); return pending;
  };
  const reauthorize=async(sourceFingerprint?:string):Promise<void>=>{
    if(sourceFingerprint===undefined){await mutate(job=>({...job,updatedAt:options.now()}));return;}
    // One fresh original-credential, contract, lease and exact-source check at
    // each existing source fence. No authorization result survives this call.
    const pending=chain.then(async()=>{
      const checked=await currentClaim(false,sourceFingerprint);
      // Read-only authorization still needs the old mutation's CAS fence: a
      // cancellation or displaced lease during authority IO must stop dispatch.
      const current=await store.get(tenant,claimed.job.jobId);
      if(!current||current.revision!==checked.revision)
        throw new CadError('cad_job_changed','CAD task changed during source authorization.',409);
      if(!current.job.lease||Date.parse(current.job.lease.until)<=Date.parse(options.now()))
        throw new CadError('cad_lease_lost','CAD worker lease expired during source authorization.',409);
      claimed=current;
    });
    chain=pending.catch(()=>undefined);await pending;
  };
  const heartbeat = setInterval(() => {void mutate(job => ({...job, updatedAt: options.now(), lease: {...job.lease!, until: new Date(Date.parse(options.now()) + options.leaseMs).toISOString()}}))
    .catch(error => {heartbeatError = error; controller.abort(error);});}, Math.max(250, Math.floor(options.leaseMs / 3)));
  try {
    const isScene = claimed.job.action === "scene";
    // Scene capture opens with a fresh authority check before reading source bytes.
    if (!isScene) await resolveCadJobAuthority(options, claimed.job, controller.signal, true);
    const result = await cadTimingSpan("job.capture",()=>executeCadJob(options, claimed.job, controller.signal, async () => {await mutate(job => ({...job, phase: "engine_running", engineStopConfirmed: false, updatedAt: options.now()}));},async()=>{await mutate(job=>({...job,phase:'storing',engineStopConfirmed:true,updatedAt:options.now()}));},reauthorize));
    await mutate(job => ({...job, phase: "storing", engineStopConfirmed: true, updatedAt: options.now()}));
    const blob = result.blob??await cadTimingSpan("job.persist",()=>options.blobStore.write({collection: "cad-jobs", fileName: `${claimed.job.jobId}.${result.mediaType === "application/gzip" ? "gz" : "json"}`,
      mediaType: result.mediaType, content: result.bytes, metadata: {cadJobId: claimed.job.jobId, sourceSha256: claimed.job.source.sourceSha256, requestDigest: claimed.job.requestDigest}}));
    const takeoff = result.takeoff;
    const takeoffDelivery=takeoff?await (async()=>{
      await reauthorize();
      const file=await options.blobStore.write({collection:"cad-takeoff-workbooks",fileName:`${claimed.job.jobId}.xlsx`,
        mediaType:CAD_TAKEOFF_MEDIA_TYPE,content:takeoff.bytes,metadata:{cadJobId:claimed.job.jobId,sourceSha256:claimed.job.source.sourceSha256}});
      return cadTakeoffDeliverySchema.parse({blobRef:file.blobRef,sha256:file.sha256,sizeBytes:file.sizeBytes,mediaType:CAD_TAKEOFF_MEDIA_TYPE,summary:takeoff.summary});
    })():undefined;
    // The completion mutation restores authority against the current lease after storage.
    if (!isScene) await resolveCadJobAuthority(options, claimed.job, controller.signal, true);
    const complete = await mutate(job => {const {lease: _lease, ...body} = job; const finished = options.now();
      const profile=takeoffDelivery&&["session","mcp_oauth"].includes(job.admission.credential.kind)?options.takeoffReview?.profile(job):undefined;
      return {...body,...(profile?{status:"reviewing" as const,phase:"reviewing" as const,
          takeoffReview:{profile,deadline:new Date(Date.parse(finished)+CAD_TAKEOFF_REVIEW_WINDOW_MS).toISOString(),nextCheckAt:finished}}
        :{status:"completed" as const,phase:"terminal" as const,finishedAt:finished}),updatedAt:finished,engineStopConfirmed:true,canRetry:false,
        result: {blobRef: blob.blobRef, sha256: blob.sha256, sizeBytes: blob.sizeBytes, mediaType: result.mediaType,...(result.scene?{scene:result.scene}:{})},
        ...(takeoffDelivery?{takeoffDelivery:profile?takeoffDelivery:{...takeoffDelivery,summary:{...takeoffDelivery.summary,situationReview:"not_configured" as const}}}:{}),
        ...(result.quantityLedgerInventory?{quantityLedgerInventory:result.quantityLedgerInventory}:{})};});
    return cadJobSummary(complete.job, complete.revision);
  } catch (caught) {
    const error = heartbeatError ?? caught;
    if(claimed.job.action==="scene")emitCadSceneFailureDiagnostic(error,{jobId:claimed.job.jobId,attempt:claimed.job.attempt,phase:claimed.job.phase,sourceSha256:claimed.job.source.sourceSha256});
    if (isHvacSnapshot(claimed.job) && claimed.job.phase === 'engine_running') {
      emitHvacSnapshotFailure(claimed.job, heartbeatError === undefined ? 'execution' : 'heartbeat', error);
    }
    try {const failed = await mutate(job => {
      const evidence = engineSettlement(job);
      const sceneIncomplete = job.action === 'scene' && job.allowPartialDisplay !== true && job.phase === 'engine_running'
        && isCadIncompleteSceneReceipt(error);
      const exportLimit = job.action === 'quantity_export' && error instanceof CadError && error.code === 'cad_quantity_export_limit' && error.status === 413;
      const confirmed = evidence.confirmed || sceneIncomplete || exportLimit;
      const cancelRequested = job.status === "cancel_requested" || error instanceof CadError && error.code === "cad_canceled";
      const canceled = cancelRequested && confirmed;
      const {lease: _lease, cancellationCompletedAt: _oldCompletion, ...body} = job; const finished = options.now();
      return {...body, status: !confirmed ? "interrupted" : canceled ? "canceled" : "failed", phase: "terminal", updatedAt: finished, finishedAt: finished,
        engineStopConfirmed: confirmed, canRetry: !cancelRequested && evidence.preDispatch && error instanceof CadError && error.status === 503,
        failure: {code: !confirmed ? "cad_engine_outcome_unknown" : canceled ? "cad_canceled" : sceneIncomplete ? "cad_scene_incomplete" : exportLimit ? "cad_quantity_export_limit" : "cad_execution_failed"},
        ...(cancelRequested ? {cancellationRequestedAt: job.cancellationRequestedAt ?? finished} : {}),
        ...(canceled ? {cancellationCompletedAt: finished} : {})};
    }, true); return cadJobSummary(failed.job, failed.revision);} catch (finalError) {
      if (finalError instanceof CadError && finalError.code === "cad_lease_lost") return null; throw finalError;
    }
  } finally {clearInterval(heartbeat); await chain; if (active.get(key) === controller) active.delete(key);}
}
type CadExecutionResult={mediaType:string;scene?:CadSceneReceipt;takeoff?:Awaited<ReturnType<typeof createCadTakeoffWorkbook>>;quantityLedgerInventory?:CadQuantityLedgerInventory}&({bytes:Buffer;blob?:never}|{blob:PlatformBlobReference;bytes?:never});
async function executeCadJob(options: CadJobWorkerOptions, job: CadJobCheckpoint, signal: AbortSignal, dispatch: () => Promise<void>,engineComplete:()=>Promise<void>,reauthorize:(sourceFingerprint?:string)=>Promise<void>): Promise<CadExecutionResult> {
  const {context, source} = await resolveCadJobAuthority(options, job, signal, true);
  if (/\.pdf$/iu.test(source.file!.fileName)) return cadDenied("PDF drawings require the independently configured native drawing-document provider.", 422);
  if(job.action==='quantity_export'){
    if(!options.engine.completeQuantity||!options.blobStore.writeStream)
      return cadDenied('Complete CAD quantity export is unavailable on this provider.',503);
    const measurement=createCadMeasurementReport(job.source.sourceSha256);
    const blob=await persistCadCompleteQuantity({...options,onEngineComplete:engineComplete,onDispatch:dispatch,observeRow:measurement.observe},context,{fileId:job.source.fileId,sourceSha256:job.source.sourceSha256,
      expectedCatalogSha256:job.source.catalogSha256,expectedUnitPolicySha256:job.source.unitPolicySha256,expectedEngineRevision:job.source.engine.revision});
    return {blob,mediaType:options.engine.completeQuantity.deliveryFormat==='parquet'?CAD_QUANTITY_PARQUET_MEDIA_TYPE:'application/x-ndjson',
      quantityLedgerInventory:measurement.inventory(),takeoff:await createCadTakeoffWorkbook(job.source,measurement.report())};
  }
  if (job.action === "scene") return withCadSourceBytes(source, signal, async content => {
    const invokeScene=options.engine.scene,observation=options.engine.sceneDispatchObservation;
    const observed=observation?.kind==='before_http_send'&&observation.scene===invokeScene;
    // Legacy adapters retain the early conservative fence. Exact opt-in delays
    // only this scene request's dispatch fact, never its durable owner authority.
    if(!observed)await dispatch();
    const result = await invokeScene.call(options.engine,{fileName: source.file!.fileName, content, projectUnitPolicy: source.units.policy, allowPartialDisplay: job.allowPartialDisplay,
      authorize: observed ? ()=>reauthorize(source.fingerprint) : async()=>{await source.assertCurrent();await dispatch();},
      ...(observed?{onDispatch:dispatch}:{})}, signal);
    signal.throwIfAborted(); await source.assertCurrent();
    if (!Buffer.isBuffer(result.payloadBytes) || result.payloadBytes.length > 64 * 1024 * 1024 || result.drawingSourceSha256 !== job.source.sourceSha256
      || !Number.isSafeInteger(result.uncompressedBytes) || result.uncompressedBytes < 0 || result.uncompressedBytes > 512 * 1024 * 1024
      || !result.complete && job.allowPartialDisplay !== true) return cadDenied("CAD scene exceeded its sealed source, coverage or byte contract.", 502);
    const scene={version:result.version,complete:result.complete,completenessScope:result.completenessScope,modelEntityCount:result.modelEntityCount,reachableEntityCount:result.reachableEntityCount,layerCount:result.layerCount,blockCount:result.blockCount,uncompressedBytes:result.uncompressedBytes,
      ...(Object.hasOwn(result,'partialReasonCode')?{partialReasonCode:result.partialReasonCode}:{}),
      ...(Object.hasOwn(result,'partialReasonSha256')?{partialReasonSha256:result.partialReasonSha256}:{})};
    // Legacy stored eight-field receipts remain readable; every newly produced
    // partial result must retain the native reason pair, never infer or discard it.
    if(result.complete===false&&(!Object.hasOwn(result,'partialReasonCode')||!Object.hasOwn(result,'partialReasonSha256')))return cadDenied("Native partial CAD scene reason evidence is missing.",502);
    if(!validCadSceneReceipt(scene))return cadDenied("Native CAD scene display receipt is invalid.",502);
    return {bytes: result.payloadBytes, mediaType: "application/gzip",scene};
  });
  if(job.action==='table_snapshot'&&job.table===BUILDING_AREA_TABLE){
    if(options.areaSnapshotMode==='continuous-v1')return withCadSourceBytes(source,signal,content=>createCadContinuousAreaEvidence({
      engine:options.engine,source:job.source,content,projectUnitPolicy:source.units.policy,jobId:job.jobId,requestDigest:job.requestDigest,store:options.blobStore,signal,
      authorize:()=>reauthorize(source.fingerprint),dispatch,engineComplete}));
    const currentSource={...source,assertCurrent:()=>reauthorize(source.fingerprint)};
    const areaUnits=options.engine.queryBatch&&job.source.engine.provider==='cad-native-release'&&options.engine.queryAuthorization==='owner_callback_fenced'&&
      options.engine.queryResponseOwnership==='independent'?createCadAreaJobUnitWitness():undefined;
    return withCadSourceBytes(source,signal,content=>createCadAreaEvidence({
      source:job.source,jobId:job.jobId,requestDigest:job.requestDigest,store:options.blobStore,signal,
      authorize:currentSource.assertCurrent,
      read:(offset,snapshot)=>cadTimingRoot('job.area.page',async()=>{
        await dispatch();
        const result=await queryCadSource(options,context,{action:'query',fileId:job.source.fileId,sourceSha256:job.source.sourceSha256,
          table:BUILDING_AREA_TABLE,limit:200,offset,...(snapshot?{expectedSnapshotId:snapshot}:{})},
          {source:currentSource,content,delivery:'worker_quantity_snapshot',areaUnits});
        return result.value;
      }),
      engineComplete,
    }));
  }
  if(job.action==="table_snapshot"&&job.table===CAD_HVAC_TAKEOFF_TABLE){
    const {bytes,takeoff}=await withCadSourceBytes(source,signal,content=>createCadHvacTakeoffSnapshot({
      engine:options.engine,source:job.source,content,projectUnitPolicy:source.units.policy,signal,dispatch,
      authorize:()=>reauthorize(source.fingerprint),
    }));
    await engineComplete();
    return {bytes,mediaType:"application/json",takeoff:await createCadTakeoffWorkbook(job.source,{hvac:takeoff})};
  }
  return withCadSourceBytes(source, signal, async content => {
  const records: Record<string, string>[] = []; let offset = 0, snapshot: string | undefined, fields: unknown, accumulatedBytes = 0,wallTotal:number|undefined;
  const table = job.action === "inspect" ? "drawings" : job.table!;
  let nativeWallWitness:CadWallInventoryWitness|undefined;
  let allWallPagesHaveWitness=true;
  for (let page = 0; page < 50; page++) {
    await dispatch();
    const result = await queryCadSource(options, context, {action: "query", fileId: job.source.fileId, sourceSha256: job.source.sourceSha256,
      table, limit: job.action === "inspect" ? 1 : 200, offset, ...(snapshot ? {expectedSnapshotId: snapshot} : {})},
      {source,content,authorize:dispatch,...(table===BUILDING_WALL_TABLE?{delivery:'worker_quantity_snapshot'}:{})});
    const value = result.value;
    assertCadJobTablePage(value);
    if(table===BUILDING_WALL_TABLE){
      wallTotal??=value.page.totalRows;
      const seen=offset+value.records.length;
      if(value.page.sourceSha256!==job.source.sourceSha256||value.page.offset!==offset||value.page.totalRows!==wallTotal||
          snapshot!==undefined&&snapshot!==value.page.snapshotId||value.page.returnedRows!==value.records.length||
          seen>wallTotal||(seen===wallTotal?value.page.nextOffset!==null:!value.records.length||value.page.nextOffset!==seen))
        return cadDenied("CAD wall snapshot changed or did not cover its selected candidates.",409);
      const witness='wallInventoryWitness' in value.coverage?value.coverage.wallInventoryWitness:undefined;
      if(witness){
        if(nativeWallWitness&&!isDeepStrictEqual(nativeWallWitness,witness))
          return cadDenied("CAD wall coverage changed between native pages.",409);
        nativeWallWitness=witness;
      }else allWallPagesHaveWitness=false;
    }
    // A bounded JSON snapshot cannot deliver this table. Refuse as soon as
    // the native count is known instead of parsing another 49 doomed pages.
    if(job.action!=="inspect" && value.page.totalRows>10000)
      return cadDenied("CAD table snapshot exceeds its explicit 10,000-row capacity.",413);
    fields ??= value.fields;
    if (JSON.stringify(fields) !== JSON.stringify(value.fields)) return cadDenied("CAD table fields changed during the native scan.", 409);
    snapshot ??= value.page.snapshotId; accumulatedBytes += Buffer.byteLength(JSON.stringify(value.records));
    if (accumulatedBytes > 32 * 1024 * 1024) return cadDenied("CAD table snapshot exceeds its bounded accumulation budget.", 413);
    records.push(...value.records);
    if (records.length > 10000) return cadDenied("CAD table snapshot exceeds its explicit 10,000-row capacity.", 413);
    if (job.action === "inspect" || value.page.nextOffset === null) {
      const wallStationReview=table===BUILDING_WALL_TABLE?cadTimingSyncSpan("job.wall.review",()=>reviewCapturedWallStations(records,job.source.sourceSha256)):undefined;
      let wallInventoryWitness=allWallPagesHaveWitness?nativeWallWitness:undefined;
      if(wallStationReview&&!wallInventoryWitness){
        const {value:coveragePage}=await queryCadSource(options,context,{action:'query',fileId:job.source.fileId,sourceSha256:job.source.sourceSha256,
          table:'quantity_coverage',limit:1},{source,content,authorize:dispatch,wallInventoryWitness:true});
        assertCadJobTablePage(coveragePage);
        if('wallInventoryWitness' in coveragePage.coverage){
          const witness=coveragePage.coverage.wallInventoryWitness;
          if(witness?.returnedRowCount===records.length)wallInventoryWitness=witness;
        }
      }
      let wallOpeningReview:ReturnType<typeof projectCadWallOpeningReview>|undefined;
      if(wallStationReview?.overlappingCandidateIds.length&&job.source.engine.provider==='cad-native-release'){
        const {value:openings}=await queryCadSource(options,context,{action:'query',fileId:job.source.fileId,sourceSha256:job.source.sourceSha256,
          table:'building_quantity_objects',limit:CAD_WALL_OPENING_SAMPLE_LIMIT,filters:{quantitySource:'openings',containerName:'Model'}},
          {source,content,authorize:dispatch});
        assertCadJobTablePage(openings);
        if(openings.page.sourceSha256!==job.source.sourceSha256||openings.page.offset!==0||
          openings.records.length!==Math.min(openings.page.totalRows,CAD_WALL_OPENING_SAMPLE_LIMIT)||
          openings.page.returnedRows!==openings.records.length)
          return cadDenied('CAD opening review source changed during the wall snapshot.',409);
        wallOpeningReview=projectCadWallOpeningReview({sourceSha256:job.source.sourceSha256,wallRows:records,
          openingRows:openings.records,openingSnapshotId:openings.page.snapshotId,openingTotal:openings.page.totalRows});
      }
      const bytes = Buffer.from(JSON.stringify({kind: "cad_job_evidence", source: job.source, table, snapshotId: snapshot, fields, records,
        ...(wallOpeningReview?{wallOpeningReview}:{}),
        ...(wallStationReview?{wallStationReview}:{}),...(wallInventoryWitness?{wallInventoryWitness}:{}),candidateOnly: true, quantityEligible: false, complete: job.action !== "inspect" || value.page.totalRows <= 1}));
      if (bytes.length > 32 * 1024 * 1024) return cadDenied("CAD job evidence exceeds its 32 MiB snapshot budget.", 413);
      return {bytes, mediaType: "application/json"};
    }
    offset = value.page.nextOffset;
  }
  return cadDenied("CAD native table scan exceeds its bounded page budget.", 413);
  });
}

/** An aborted HTTP request is not a remote parser stop acknowledgement. Legacy engine_running=true is not trusted. */
function engineSettlement(job: CadJobCheckpoint) {
  const preDispatch = job.phase === "admitted" || job.phase === "source_loading";
  return {preDispatch, confirmed: preDispatch || job.phase === "storing" && job.engineStopConfirmed === true};
}
