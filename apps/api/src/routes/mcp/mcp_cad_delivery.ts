import type {IncomingMessage} from "node:http";
import {createHash,randomUUID} from "node:crypto";
import {promisify} from "node:util";
import {gunzip} from "node:zlib";
import {cadImportedStepFacePage,cadImportedStepEdgePage,type CadImportedStepFaceQuery,type CadImportedStepEdgeQuery} from "#shared/cad-model-preview";
import {cadStepBodySplitRevisionMatches,cadStepChamferSetbackInspectionMatches,cadStepDirectionalExtrusionResultMatches,cadStepFaceDistanceResultMatches,cadStepFaceAlignmentResultMatches,
  cadStepFindFacesNearPointResultMatches,cadStepFindEdgesNearPointResultMatches,type CadStepChamferSetbackQuery,
  type CadStepFindFacesNearPointQuery,type CadStepFindEdgesNearPointQuery,type CadStepFaceDistanceQuery} from "#shared/cad-profile";
import {cadDigest,cadStreamNext} from "../../platform/cad/cad_source.js";
import {cadStepRevisionBodySplit,cadStepRevisionTarget,type CadSavedStepRevision} from "../../platform/cad/cad_saved_revision.js";
import {cadTimingRoot,cadTimingSpan,cadTimingSyncSpan} from "../../platform/cad/cad_timing.js";
import {CAD_DRAFTING_CREATE,CAD_DRAFTING_LIMITS} from "../../platform/cad/drafting/cad_drafting_contract.js";
import {renderCadSceneImage} from "../../platform/cad/cad_drawing_image.js";
import {renderCadPreviewImage} from "../../platform/cad/cad_preview_image.js";
import {cadModelPreviewTriangles} from "../../platform/cad/cad_preview_svg.js";
import {CAD_IMPORTED_STEP_MAX_BYTES,CadModelingGatewayError,cadImportedStepReferenceSurfacesSchema} from "../../platform/cad/modeling/cad_modeling_contract.js";
import {CAD_MODELING_CHUNK_BYTES,CAD_MODELING_OPERATIONS} from "../../platform/cad/modeling/cad_modeling_operation_contract.js";
import {cadTransportConfigured,createConfiguredCadEngine} from "../../platform/cad/transport/platform_cad_engine.js";
import {CAD_IMPORTED_STEP_PROTOCOL,requestCadImportedStep,requestCadModelingCapabilities,type ImportedStepTopologyCommand} from "../../platform/cad/transport/platform_cad_modeling_transport.js";
import {cadDeliveryUnavailable,cadRepairFileName,createCadDraftDeliveryStore,parseCadDelivery,projectCadDelivery,readCadDeliveryBytes,repairCadDelivery,type CadDeliveryAccess,type CadDeliveryReference,type CadDraftExport,type CadProjectFile,type CadStepRepair} from "../../platform/mcp/platform_mcp_cad_delivery.js";
import {importedStepSpecialistMatches,type CadImportedStepEdit,type CadImportedStepPending,type CadImportedStepReceipt,type ImportedStepSpecialist} from "../../platform/mcp/platform_mcp_cad_imported_step.js";
import {McpCadQueueBusyError,withMcpCadQueue} from "../../platform/mcp/platform_mcp_cad_queue.js";
import {createStepViewportCache,packStepViewport,stepViewportRasterMesh,transformStepViewport,type StepViewportAsset,type StepViewportIdentity} from "../../platform/mcp/platform_mcp_step_viewport.js";
import {platformMcpToolIsCallable} from "../../platform/mcp/platform_mcp_tool_availability.js";
import {platformMcpAppsScopedUrl} from "../../platform/mcp/apps/platform_mcp_apps_workspace.js";
import type {PlatformMcpProtocolContext} from "../../platform/mcp/platform_mcp_protocol.js";
import {PROJECT_OPERATIONS} from "../../platform/projects/operations/project_operation_contract.js";
import {projectReadOptions} from "../projects/project_route_common.js";
import {hasMcpOAuthRequest,reauthorizeMcpOAuthRequest,resolveMcpOAuthCredentialIdentity} from "../mcp_oauth_access.js";
import type {McpRouteContext} from "./mcp_context.js";
import {createMcpOriginalDrawingRepair} from "./mcp_cad_original_drawing.js";
import {createCadRevisionStore,type CadFileRevision} from "./mcp_cad_revision_store.js";
import {savedModelReopenJobs} from "./mcp_cad_saved_model_jobs.js";

const record = (value:unknown):Record<string,unknown> =>
  value && typeof value==="object" && !Array.isArray(value) ? value as Record<string,unknown> : {};
const drafts=createCadDraftDeliveryStore();
const draftPreviews=new Map<string,Awaited<ReturnType<NonNullable<CadDeliveryAccess["draftPreview"]>>>>();
const draftPreviewEngine=createConfiguredCadEngine();
type StepRepair={key:string;owner:string;reference:CadStepRepair;source:CadProjectFile;artifact:CadFileRevision;
  expiresAt:number;receipt:CadImportedStepReceipt;savedRevision:CadSavedStepRevision};
type StepReview=Pick<CadImportedStepReceipt,"geometry"|"bodies"|"referenceSurfaces"|"previewMissingFaces"|"previewSimplified"|
  "stepPlanarEdits"|"stepEdgeEdits"|"stepShellEdits"|"stepDiameterEdits"|"stepCylinderRangeEdits"|"stepProfileEdits"|"stepHoleEdits"|
  "stepHoleHealEdits"|"stepHoleHealCurvedOpenings"|"stepDraftEdits"|"stepFaceOffsetEdits"|
  "stepFaceOffsetFilletEdits"|"stepFaceOffsetFacetEdits"|"stepMultiFaceOffsetEdits"|"stepFaceReplaceEdits"|"stepFaceReplaceReferenceEdits"|
  "stepFaceSplitEdits"|"stepFaceSplitProfileEdits"|"stepFaceSplitCylinderEdits"|"stepBodySplitEdits"|"stepDirectionalExtrusionEdits"|"stepExtrusionToPlaneEdits"|"stepExtrusionToInclinedPlaneEdits"|
  "stepFaceMergeEdits"|"stepEdgeFinishRemovalEdits"|"stepEdgeFinishResizeEdits"|"stepChamferSetbackEdits"|"stepFindFacesNearPoint"|"stepFindEdgesNearPoint"|"stepFaceDistanceMeasurements"|"stepFaceAlignmentEdits"|"stepFaceAlignmentClockingEdits"|"stepSurfaceEdits"|"stepToroidalTangencyEdits">;
const stepRepairs=new Map<string,StepRepair>();
const stepRevisions=createCadRevisionStore("step");
const stepViewports=createStepViewportCache<StepReview>();
const decompressStepRepair=promisify(gunzip);
const STEP_REPAIR_TTL_MS=10*60_000;
const STEP_REPAIR_CACHE_BYTES=40*1024*1024;
const STEP_REPAIR_VIEWPORT_CACHE_BYTES=16*1024*1024;
const STEP_OPEN_JOB_CACHE_BYTES=16*1024*1024;
const STEP_JOB_DEADLINE_MS=150_000;
const STEP_JOB_RESULT_TTL_MS=180_000;
type StepJob=CadImportedStepPending&{owner:string;sourceDigest:string;key:string;expiresAt:number;
  outcome?:{reference:CadStepRepair}|{preview:CadImportedStepReceipt;bytes:number}|{code:string}};
const stepJobs=new Map<string,StepJob>();
const stepEditKey=(owner:string,reference:CadProjectFile|CadStepRepair,edit:CadImportedStepEdit)=>cadDigest({owner,reference,edit});
function rememberStepOpen(job:StepJob,preview:CadImportedStepReceipt) {
  const bytes=(preview.viewport?.bytes.length??0)+(preview.image?.data.length??0)+Buffer.byteLength(JSON.stringify(preview.bodies));
  if(bytes>STEP_OPEN_JOB_CACHE_BYTES)throw new CadModelingGatewayError("cad_model_budget","STEP preview exceeds the job result budget.",413);
  const previous=[...stepJobs.values()].flatMap(item=>item.outcome&&"preview" in item.outcome?[{id:item.jobId,bytes:item.outcome.bytes}]:[]);
  let used=previous.reduce((total,item)=>total+item.bytes,bytes);
  for(const item of previous){
    if(used<=STEP_OPEN_JOB_CACHE_BYTES)break;
    stepJobs.delete(item.id);
    used-=item.bytes;
  }
  job.outcome={preview,bytes};
}
const stepReviewKey=(source:CadProjectFile,credential:{owner:string;previewScope?:string},sha256=source.sha256)=>
  cadDigest([credential.previewScope??credential.owner,source.scope.projectId,sha256]);
function stepRepairBytes(entry:StepRepair) {
  const bytes=entry.artifact.read();
  if(bytes.length!==entry.reference.sizeBytes||createHash("sha256").update(bytes).digest("hex")!==entry.reference.sha256)
    throw cadDeliveryUnavailable();
  return bytes;
}
function verifyStepRepair(entry:StepRepair,owner:string) {
  if(owner!==entry.owner||entry.expiresAt<=Date.now()||stepRepairs.get(entry.reference.repairId)!==entry)throw cadDeliveryUnavailable();
}
function renderStepRaster(prepare:()=>string,signal?:AbortSignal) {
  return cadTimingSpan("mcp.cad.step.raster",()=>renderCadPreviewImage(prepare,signal,"step-mesh"));
}
function sweepStepRepairs() {
  for(const [id,value] of stepRepairs){
    if(value.expiresAt>Date.now())continue;
    value.artifact.release();
    stepRepairs.delete(id);
  }
}
function hasStepViewportRoom(asset:StepViewportAsset) {
  let bytes=asset.bytes.length;
  for(const entry of stepRepairs.values())bytes+=entry.receipt.viewport?.bytes.length??0;
  return bytes<=STEP_REPAIR_VIEWPORT_CACHE_BYTES;
}

export function mcpCadDeliveryAccess(request:IncomingMessage,url:URL,services:McpRouteContext,
  rebuild:(url:URL)=>Promise<PlatformMcpProtocolContext>):CadDeliveryAccess {
  async function selected(reference:CadDeliveryReference,operation:string,signal?:AbortSignal) {
    signal?.throwIfAborted();
    await reauthorizeMcpOAuthRequest(request);
    const scopedUrl=platformMcpAppsScopedUrl(url,reference.scope);
    const context=await rebuild(scopedUrl);
    const tool=await context.findReadOperationTool?.(operation,signal);
    if (!tool || !context.runOperationTool) throw cadDeliveryUnavailable();
    signal?.throwIfAborted();
    return {scopedUrl,context,tool};
  }
  async function draftCredential() {
    if (hasMcpOAuthRequest(request)) {
      const {id,expiresAt}=await resolveMcpOAuthCredentialIdentity(request);
      return {owner:cadDigest(["mcp_oauth",id]),expiresAt:Date.parse(expiresAt)};
    }
    const credential=await services.auth?.captureModelAuthorityCredential?.(request);
    if (credential?.reference.kind!=="session") return undefined;
    return {owner:cadDigest(credential.reference),expiresAt:credential.expiresAt ? Date.parse(credential.expiresAt) : Number.MAX_SAFE_INTEGER};
  }
  async function authorizeDraft(reference:CadDraftExport,signal?:AbortSignal) {
    signal?.throwIfAborted();
    const scopedUrl=platformMcpAppsScopedUrl(url,reference.scope);
    if (scopedUrl.searchParams.has("resourceId") || scopedUrl.searchParams.has("resourceType")) throw cadDeliveryUnavailable();
    const context=await rebuild(scopedUrl);
    const surface=await (context.toolSurfaceForCall?.(CAD_DRAFTING_CREATE,signal) ?? context.mcp.toolSurface(context.surfaceOptions));
    if (!surface.tools.some(tool=>tool.kind==="platform_operation" && tool.source.id===CAD_DRAFTING_CREATE && platformMcpToolIsCallable(tool,context))) {
      throw cadDeliveryUnavailable();
    }
    const credential=await draftCredential();
    signal?.throwIfAborted();
    if (!credential) throw cadDeliveryUnavailable();
    return credential.owner;
  }
  async function savedRevision(reference:CadProjectFile,signal?:AbortSignal,phase?:"before-native-import") {
    const projects=services.projects, store=services.savedCadUploads;
    if (!projects?.getResource || !projects.getResourceFileMetadata || !store?.readCadRevision || !store.ready()) return undefined;
    const {scopedUrl,context}=await selected(reference,PROJECT_OPERATIONS.files,signal);
    const {projectId,resourceId}=reference.scope;
    const access=await projectReadOptions(request,scopedUrl,services.auth);
    const {organizationId,spaceId}=context.resources?.actor??{};
    if (!organizationId || !spaceId) return undefined;
    const {resource}=await projects.getResource(projectId,resourceId,access);
    const marker=record(resource?.metadata?.mcpFileUpload);
    if (resource?.projectId!==projectId || resource.resourceId!==resourceId || resource.resourceType!=="upload-files"
        || resource.status!=="active" || marker.cadEditable!==true || marker.version!==1 || typeof marker.uploadId!=="string"
        || marker.sha256!==reference.sha256 || marker.sizeBytes!==reference.sizeBytes) return undefined;
    const file=await projects.getResourceFileMetadata(projectId,resourceId,reference.fileId,access);
    if (!file || file.projectId!==projectId || file.resourceId!==resourceId || file.fileId!==reference.fileId
        || file.sha256!==reference.sha256 || file.fileName!==reference.name || file.sizeBytes!==reference.sizeBytes) return undefined;
    const revision=await store.readCadRevision({organizationId,spaceId},marker.uploadId,file);
    if (!revision) return undefined;
    if (revision.kind==="drawing-repair" || revision.kind==="step-repair") {
      // The imported preview checks the live source and compute grant itself.
      // Reopen still checks the same durable revision and authority on delivery.
      if(phase==="before-native-import")return revision;
      await Promise.all([
        repairProject(projectId,revision.kind==="drawing-repair"?CAD_DRAFTING_CREATE:CAD_MODELING_OPERATIONS.preview,signal),
        selected(reference,PROJECT_OPERATIONS.files,signal)
      ]);
      return revision;
    }
    const origin=revision.kind==="source-model"?{projectId,resourceId:revision.resourceId,resourceType:revision.resourceType}:{projectId};
    const originUrl=platformMcpAppsScopedUrl(url,origin);
    if (originUrl.searchParams.get("resourceId")!==(origin.resourceId??null)
        || originUrl.searchParams.get("resourceType")!==(origin.resourceType??null)) return undefined;
    const compute=await rebuild(originUrl);
    const operation=revision.kind==="draft"?CAD_DRAFTING_CREATE:revision.kind==="model"?CAD_MODELING_OPERATIONS.preview:CAD_MODELING_OPERATIONS.fromSource;
    const surface=await (compute.toolSurfaceForCall?.(operation,signal) ?? compute.mcp.toolSurface(compute.surfaceOptions));
    if (!surface.tools.some(tool=>tool.kind==="platform_operation" && tool.source.id===operation && platformMcpToolIsCallable(tool,compute))) return undefined;
    await selected(reference,PROJECT_OPERATIONS.files,signal);
    return revision;
  }
  async function repairProject(projectId:string,operation:string,signal?:AbortSignal) {
    signal?.throwIfAborted();
    const scopedUrl=platformMcpAppsScopedUrl(url,{projectId});
    if(scopedUrl.searchParams.has("resourceId")||scopedUrl.searchParams.has("resourceType"))throw cadDeliveryUnavailable();
    const context=await rebuild(scopedUrl);
    const surface=await (context.toolSurfaceForCall?.(operation,signal)??context.mcp.toolSurface(context.surfaceOptions));
    if(!surface.tools.some(tool=>tool.kind==="platform_operation"&&tool.source.id===operation&&platformMcpToolIsCallable(tool,context)))
      throw cadDeliveryUnavailable();
    const credential=await draftCredential();
    signal?.throwIfAborted();
    if(!credential||credential.expiresAt<=Date.now())throw cadDeliveryUnavailable();
    const actor=context.resources?.actor;
    return {...credential,previewScope:actor?cadDigest([actor.organizationId,actor.spaceId]):undefined,
      revisionCacheScope:actor?.userId&&actor.organizationId&&actor.spaceId
        ?cadDigest([actor.organizationId,actor.spaceId,actor.userId]):undefined};
  }
  const stepProject=(projectId:string,signal?:AbortSignal)=>cadTimingSpan("modeling.authority",()=>repairProject(projectId,CAD_MODELING_OPERATIONS.preview,signal));
  async function assertRepairSource(reference:CadProjectFile,signal?:AbortSignal) {
    const {scopedUrl}=await selected(reference,PROJECT_OPERATIONS.files,signal);
    const {projectId,resourceId}=reference.scope;
    const access=await projectReadOptions(request,scopedUrl,services.auth);
    const file=await services.projects?.getResourceFileMetadata?.(projectId,resourceId,reference.fileId,access);
    if(file?.projectId!==projectId||file.resourceId!==resourceId||file.fileId!==reference.fileId||file.fileName!==reference.name
        ||file.sha256!==reference.sha256||file.sizeBytes!==reference.sizeBytes)throw cadDeliveryUnavailable();
    signal?.throwIfAborted();
  }
  async function readStepRepair(reference:CadStepRepair,signal?:AbortSignal) {
    sweepStepRepairs();
    const entry=stepRepairs.get(reference.repairId);
    if(!entry||cadDigest(reference)!==cadDigest(entry.reference))throw cadDeliveryUnavailable();
    const credential=await authorizeStepSource(entry.source,signal);
    verifyStepRepair(entry,credential.owner);
    return {entry,credential};
  }
  async function authorizeStepSource(source:CadProjectFile,signal?:AbortSignal) {
    const [credential]=await cadTimingSpan("source.authority",()=>Promise.all([
      stepProject(source.scope.projectId,signal),cadTimingSpan("source.fileSnapshot",()=>assertRepairSource(source,signal)),
    ]));
    return credential;
  }
  async function importedStepAvailable(projectId:string,signal?:AbortSignal) {
    try {await stepProject(projectId,signal);}
    catch {signal?.throwIfAborted();return false;}
    const deadline=AbortSignal.timeout(6000);
    try{
      const {body}=await requestCadModelingCapabilities(signal?AbortSignal.any([signal,deadline]):deadline);
      return body.importedStepProtocol===CAD_IMPORTED_STEP_PROTOCOL;
    }catch{
      signal?.throwIfAborted();
      // An authorized file stays openable while the first native capability probe warms up.
      return deadline.aborted;
    }
  }
  async function importedStepViewport(reference:CadProjectFile|CadStepRepair,target:StepViewportIdentity,signal?:AbortSignal) {
    let asset;
    if(reference.kind==="step-repair"){
      const {entry:{receipt}}=await readStepRepair(reference,signal);
      if(receipt.nativeRuntimeSha256===target.runtimeSha256)asset=receipt.viewport;
    }else{
      const credential=await authorizeStepSource(reference,signal);
      asset=stepViewports.read(stepReviewKey(reference,credential),target.runtimeSha256);
    }
    return asset?.mesh.sha256===target.sha256?asset:undefined;
  }
  async function importedStepImage(reference:CadProjectFile|CadStepRepair,target:StepViewportIdentity,signal?:AbortSignal) {
    const viewport=await importedStepViewport(reference,target,signal);
    if(!viewport)return undefined;
    const image=await renderStepRaster(()=>cadModelPreviewTriangles(stepViewportRasterMesh(viewport)),signal);
    return await importedStepViewport(reference,target,signal)===viewport?image:undefined;
  }
  async function importedStepTopology(reference:CadProjectFile|CadStepRepair,command:ImportedStepTopologyCommand,signal?:AbortSignal) {
    if(reference.sizeBytes>CAD_IMPORTED_STEP_MAX_BYTES)throw new CadModelingGatewayError("cad_model_budget","STEP file exceeds its import budget.",413);
    const parent=reference.kind==="step-repair"?await readStepRepair(reference,signal):undefined;
    const source=parent?.entry.source??reference as CadProjectFile;
    const credential=parent?.credential??await authorizeStepSource(source,signal);
    const bytes=parent?stepRepairBytes(parent.entry):await readCadDeliveryBytes(source,access,signal);
    const {native}=await requestCadImportedStep(bytes,command,signal);
    const latest=await authorizeStepSource(source,signal);
    if(latest.owner!==credential.owner||latest.previewScope!==credential.previewScope)throw cadDeliveryUnavailable();
    if(parent)verifyStepRepair(parent.entry,latest.owner);
    return native;
  }
  async function importedStepFaces(reference:CadProjectFile|CadStepRepair,query:CadImportedStepFaceQuery,signal?:AbortSignal) {
    const native=await importedStepTopology(reference,{...query,operation:"inspect-faces"},signal);
    if(!cadImportedStepFacePage(native,query))throw cadDeliveryUnavailable();
    return native;
  }
  async function importedStepFindFacesNearPoint(reference:CadProjectFile|CadStepRepair,query:CadStepFindFacesNearPointQuery,signal?:AbortSignal) {
    const native=await importedStepTopology(reference,{...query,operation:"find-faces-near-point"},signal);
    const {nativeRuntimeSha256}=native;
    if(nativeRuntimeSha256!==query.runtimeSha256||!cadStepFindFacesNearPointResultMatches(native,query))throw cadDeliveryUnavailable();
    return {...native,nativeRuntimeSha256};
  }
  async function importedStepFindEdgesNearPoint(reference:CadProjectFile|CadStepRepair,query:CadStepFindEdgesNearPointQuery,signal?:AbortSignal) {
    const native=await importedStepTopology(reference,{...query,operation:"find-edges-near-point"},signal);
    const {nativeRuntimeSha256}=native;
    if(nativeRuntimeSha256!==query.runtimeSha256||!cadStepFindEdgesNearPointResultMatches(native,query))throw cadDeliveryUnavailable();
    return {...native,nativeRuntimeSha256};
  }
  async function importedStepFaceDistance(reference:CadProjectFile|CadStepRepair,query:CadStepFaceDistanceQuery,signal?:AbortSignal) {
    const native=await importedStepTopology(reference,{...query,operation:"measure-face-distance"},signal);
    const {nativeRuntimeSha256}=native;
    if(nativeRuntimeSha256!==query.runtimeSha256||!cadStepFaceDistanceResultMatches(native,query))throw cadDeliveryUnavailable();
    return {...native,nativeRuntimeSha256};
  }
  async function importedStepEdges(reference:CadProjectFile|CadStepRepair,query:CadImportedStepEdgeQuery,signal?:AbortSignal) {
    const native=await importedStepTopology(reference,{...query,operation:"inspect-edges"},signal);
    if(!cadImportedStepEdgePage(native,query))throw cadDeliveryUnavailable();
    return native;
  }
  async function importedStepChamferSetbacks(reference:CadProjectFile|CadStepRepair,query:CadStepChamferSetbackQuery,signal?:AbortSignal){
    const native=await importedStepTopology(reference,{...query,operation:"inspect-chamfer-setbacks"},signal);
    const {nativeRuntimeSha256}=native;
    if(nativeRuntimeSha256!==query.runtimeSha256||!cadStepChamferSetbackInspectionMatches(native,query))throw cadDeliveryUnavailable();
    const {bodyId,stepSha256,faceId,supports}=native;
    return {bodyId,stepSha256,faceId,supports,nativeRuntimeSha256};
  }
  async function stepReceipt(reference:CadProjectFile|CadStepRepair,receipt:CadImportedStepReceipt,presentation:"app-viewport"|undefined,signal?:AbortSignal) {
    if(receipt.image||presentation==="app-viewport")return receipt;
    if(!receipt.viewport)throw cadDeliveryUnavailable();
    const image=await importedStepImage(reference,{sha256:receipt.viewport.mesh.sha256,runtimeSha256:receipt.nativeRuntimeSha256},signal);
    if(!image)throw cadDeliveryUnavailable();
    return {...receipt,image};
  }
  async function importedStep(reference:CadProjectFile|CadStepRepair,edit:CadImportedStepEdit|undefined,signal?:AbortSignal,presentation?:"app-viewport",background=false) {
    if(reference.sizeBytes>CAD_IMPORTED_STEP_MAX_BYTES)throw new CadModelingGatewayError("cad_model_budget","STEP file exceeds its import budget.",413);
    const authorizedParent=reference.kind==="step-repair"?await readStepRepair(reference,signal):undefined;
    const parent=authorizedParent?.entry;
    if(parent&&!edit)return stepReceipt(parent.reference,parent.receipt,presentation,signal);
    const source=parent?.source??reference as CadProjectFile;
    const {projectId}=source.scope;
    const readSource=()=>cadTimingSpan("source.bytes",async()=>parent?stepRepairBytes(parent):readCadDeliveryBytes(source,access,signal));
    const [credential,openedBytes]=!edit&&!parent
      ?await Promise.all([stepProject(projectId,signal),readSource()])
      :[authorizedParent?.credential??await stepProject(projectId,signal),undefined] as const;
    async function authorizeResult(){
      const latest=await authorizeStepSource(source,signal);
      if(latest.owner!==credential.owner||latest.previewScope!==credential.previewScope)throw cadDeliveryUnavailable();
      if(parent)verifyStepRepair(parent,latest.owner);
      return latest;
    }
    function sourceLink(){
      const file=projectCadDelivery({fileId:source.fileId,fileName:source.name,sha256:source.sha256,sizeBytes:source.sizeBytes,mimeType:source.mimeType},source.scope);
      if(!file)throw cadDeliveryUnavailable();
      return file;
    }
    if(!edit){
      const reviewKey=stepReviewKey(source,credential);
      const cached=stepViewports.peek(reviewKey);
      if(cached?.preview){
        // Give a deferred reopen time to verify the sealed worker. A premature
        // miss would submit the entire STEP for another import and mesh pass.
        const timeout=AbortSignal.timeout(background?12_000:2_000);
        const ready=await requestCadModelingCapabilities(signal?AbortSignal.any([signal,timeout]):timeout).catch(()=>{
          signal?.throwIfAborted();
          return undefined;
        });
        if(ready?.body.ready===true&&ready.body.importedStepProtocol===CAD_IMPORTED_STEP_PROTOCOL
            &&ready.body.nativeRuntimeSha256===cached.runtimeSha256){
          // The project bytes were checked above. Revalidate access and the
          // provider before reusing geometry for the exact file and runtime.
          const latest=await authorizeResult();
          if(stepViewports.peek(reviewKey)===cached){
            stepViewports.remember(reviewKey,cached.asset,cached.runtimeSha256,Math.min(latest.expiresAt,Date.now()+STEP_REPAIR_TTL_MS),cached.preview);
            return stepReceipt(reference,{...cached.preview,file:sourceLink(),stepSha256:source.sha256,
              nativeRuntimeSha256:cached.runtimeSha256,draft:false,viewport:cached.asset},presentation,signal);
          }
        }
      }
    }
    const key=edit?stepEditKey(credential.owner,reference,edit):undefined;
    const cached=()=>[...stepRepairs.values()].find(entry=>entry.key===key&&entry.expiresAt>Date.now());
    if(key){
      const hit=cached();
      if(hit)return stepReceipt(hit.reference,(await readStepRepair(hit.reference,signal)).entry.receipt,presentation,signal);
    }
    const bytes=openedBytes??await readSource();
    signal?.throwIfAborted();
    const command=edit??{operation:"review" as const,stepSha256:reference.sha256};
    const rigidEdit=edit&&(edit.operation==="move"||edit.operation==="rotate")?edit:undefined;
    const cachedSource=rigidEdit&&presentation==="app-viewport"?stepViewports.peek(stepReviewKey(source,credential,reference.sha256)):undefined;
    const sourceViewport=cachedSource?.runtimeSha256===rigidEdit?.runtimeSha256?cachedSource:undefined;
    const {native,produced}=await cadTimingSpan("mcp.cad.step.native",()=>requestCadImportedStep(bytes,command,signal,background,!!sourceViewport));
    const supportsInclinedExtrusion=native.stepDirectionalExtrusionEdits===true&&native.stepExtrusionToPlaneEdits===true&&native.stepExtrusionToInclinedPlaneEdits===true;
    if(edit&&(!produced||native.nativeRuntimeSha256!==edit.runtimeSha256||record(native.revision).bodyId!==edit.bodyId))throw cadDeliveryUnavailable();
    if(edit?.operation==="split-body-plane"||edit?.operation==="extrude-directional"||edit?.operation==="align-body-to-face"){
      const cached=stepViewports.peek(stepReviewKey(source,credential,reference.sha256));
      const original=parent?.receipt.nativeRuntimeSha256===edit.runtimeSha256?parent.receipt
        :cached?.runtimeSha256===edit.runtimeSha256?cached.preview:undefined;
      if(original){
        const bodyGeometries=original.bodies.map(body=>body.geometry);
        const verified=edit.operation==="split-body-plane"
          ?cadStepBodySplitRevisionMatches(native.revision,edit,{geometry:native.geometry,components:native.components,
            referenceSurfaces:native.referenceSurfaces},{bodyGeometries,referenceCount:original.referenceSurfaces?.length??0})
          :edit.operation==="align-body-to-face"?cadStepFaceAlignmentResultMatches(native.revision,edit,native.components,bodyGeometries)
          :cadStepDirectionalExtrusionResultMatches(native.revision,edit,native.components,bodyGeometries,supportsInclinedExtrusion);
        if(!verified)throw cadDeliveryUnavailable();
      }
    }
    const bodies=(native.components as unknown[]).map(value=>{const body=record(value);return {id:String(body.id),geometry:body.geometry};});
    const surfaces=cadImportedStepReferenceSurfacesSchema.optional().safeParse(native.referenceSurfaces);
    if(!surfaces.success)throw cadDeliveryUnavailable();
    const referenceSurfaces=surfaces.data;
    const bodyIds=bodies.map(body=>body.id),surfaceIds=referenceSurfaces?.map(surface=>surface.id)??[];
    const nativeRevision=record(native.revision);
    const reused=native.reuseSourceViewport===true&&sourceViewport&&rigidEdit
      ?cadTimingSyncSpan("mcp.cad.step.transform",()=>transformStepViewport(sourceViewport.asset,rigidEdit,{bodyIds,surfaceIds,
        bounds:record(native.geometry).boundsMetres,previousBounds:record(nativeRevision.before).boundsMetres})):undefined;
    let preview=native,exact:Buffer|undefined;
    if(native.reuseSourceViewport===true&&!reused&&produced){
      // Rebuild the display from the already verified export if the cached
      // mesh cannot represent the new placement.
      exact=produced.compressed?await decompressStepRepair(produced.bytes,{maxOutputLength:produced.sizeBytes}):produced.bytes;
      const result=await requestCadImportedStep(exact,{operation:"review",stepSha256:String(native.stepSha256)},signal,background);
      if(result.native.nativeRuntimeSha256!==native.nativeRuntimeSha256)throw cadDeliveryUnavailable();
      preview=result.native;
    }
    const viewport=reused??cadTimingSyncSpan("mcp.cad.step.pack",()=>packStepViewport(preview,bodyIds,surfaceIds));
    const render=()=>renderStepRaster(()=>cadModelPreviewTriangles(reused?stepViewportRasterMesh(reused):preview),signal);
    let image=presentation==="app-viewport"&&viewport?undefined:await render();
    if(produced&&edit)exact??=produced.compressed?await decompressStepRepair(produced.bytes,{maxOutputLength:produced.sizeBytes}):produced.bytes;
    let latest=await authorizeResult();
    const detail=reused?sourceViewport?.preview:preview;
    const previewMissingFaces=typeof detail?.previewMissingFaces==="number"&&Number.isSafeInteger(detail.previewMissingFaces)&&detail.previewMissingFaces>0
      ?detail.previewMissingFaces:undefined;
    const previewSimplified=detail?.previewSimplified===true?true as const:undefined;
    const review:StepReview={geometry:native.geometry,bodies,referenceSurfaces,previewMissingFaces,previewSimplified,
      stepPlanarEdits:native.stepPlanarEdits===true?true:undefined,stepEdgeEdits:native.stepEdgeEdits===true?true:undefined,
      stepShellEdits:native.stepShellEdits===true?true:undefined,stepDiameterEdits:native.stepDiameterEdits===true?true:undefined,
      stepCylinderRangeEdits:native.stepDiameterEdits===true&&native.stepCylinderRangeEdits===true?true:undefined,
      stepProfileEdits:native.stepProfileEdits===true?true:undefined,stepHoleEdits:native.stepHoleEdits===true?true:undefined,
      stepHoleHealEdits:native.stepHoleHealEdits===true?true:undefined,
      stepHoleHealCurvedOpenings:native.stepHoleHealEdits===true&&native.stepHoleHealCurvedOpenings===true?true:undefined,
      stepDraftEdits:native.stepDraftEdits===true?true:undefined,stepFaceOffsetEdits:native.stepFaceOffsetEdits===true?true:undefined,
      stepFaceOffsetFilletEdits:native.stepFaceOffsetFilletEdits===true?true:undefined,
      stepFaceOffsetFacetEdits:native.stepFaceOffsetFacetEdits===true?true:undefined,
      stepMultiFaceOffsetEdits:native.stepMultiFaceOffsetEdits===true?true:undefined,
      stepFaceReplaceEdits:native.stepFaceReplaceEdits===true?true:undefined,
      stepFaceReplaceReferenceEdits:native.stepFaceReplaceEdits===true&&native.stepFaceReplaceReferenceEdits===true?true:undefined,
      stepFaceSplitEdits:native.stepFaceSplitEdits===true?true:undefined,
      stepFaceSplitProfileEdits:native.stepFaceSplitEdits===true&&native.stepFaceSplitProfileEdits===true?true:undefined,
      stepFaceSplitCylinderEdits:native.stepFaceSplitEdits===true&&native.stepFaceSplitCylinderEdits===true?true:undefined,
      stepBodySplitEdits:native.stepBodySplitEdits===true?true:undefined,
      stepDirectionalExtrusionEdits:native.stepDirectionalExtrusionEdits===true?true:undefined,
      stepExtrusionToPlaneEdits:native.stepDirectionalExtrusionEdits===true&&native.stepExtrusionToPlaneEdits===true?true:undefined,
      stepExtrusionToInclinedPlaneEdits:supportsInclinedExtrusion?true:undefined,
      stepFaceMergeEdits:native.stepFaceMergeEdits===true?true:undefined,
      stepEdgeFinishRemovalEdits:native.stepEdgeFinishRemovalEdits===true?true:undefined,
      stepEdgeFinishResizeEdits:native.stepEdgeFinishResizeEdits===true?true:undefined,
      stepChamferSetbackEdits:native.stepEdgeFinishResizeEdits===true&&native.stepChamferSetbackEdits===true?true:undefined,
      stepFindFacesNearPoint:native.stepFindFacesNearPoint===true?true:undefined,
      stepFindEdgesNearPoint:native.stepFindEdgesNearPoint===true?true:undefined,
      stepFaceDistanceMeasurements:native.stepFaceDistanceMeasurements===true?true:undefined,
      stepFaceAlignmentEdits:native.stepFaceAlignmentEdits===true?true:undefined,
      stepFaceAlignmentClockingEdits:native.stepFaceAlignmentEdits===true&&native.stepFaceAlignmentClockingEdits===true?true:undefined,
      stepSurfaceEdits:native.stepSurfaceEdits===true?true:undefined,
      stepToroidalTangencyEdits:native.stepSurfaceEdits===true&&native.stepToroidalTangencyEdits===true?true:undefined};
    const common={stepSha256:String(native.stepSha256),nativeRuntimeSha256:String(native.nativeRuntimeSha256),...review};
    if(!produced||!key||!edit){
      if(viewport)stepViewports.remember(stepReviewKey(source,latest),viewport,common.nativeRuntimeSha256,Math.min(latest.expiresAt,Date.now()+STEP_REPAIR_TTL_MS),review);
      return {...common,file:sourceLink(),draft:false,image,viewport};
    }
    sweepStepRepairs();
    if(!image&&viewport&&!hasStepViewportRoom(viewport)){
      image=await render();latest=await authorizeResult();sweepStepRepairs();
    }
    const concurrent=cached();if(concurrent)return stepReceipt(concurrent.reference,concurrent.receipt,presentation,signal);
    if(!exact||exact.length!==produced.sizeBytes||createHash("sha256").update(exact).digest("hex")!==common.stepSha256)
      throw cadDeliveryUnavailable();
    if(stepRepairs.size>=48)
      throw new CadModelingGatewayError("cad_model_busy","There are too many active repair previews.",429);
    const name=cadRepairFileName(source,common.stepSha256,"step");
    const repaired:CadStepRepair={kind:"step-repair",repairId:randomUUID(),scope:{projectId},name,mimeType:"model/step",sha256:common.stepSha256,sizeBytes:produced.sizeBytes};
    const file=repairCadDelivery(repaired),canonical=parseCadDelivery(file.uri);
    if(canonical.kind!=="step-repair")throw cadDeliveryUnavailable();
    const target=cadStepRevisionTarget(bodies,edit,nativeRevision,supportsInclinedExtrusion),bodySplit=cadStepRevisionBodySplit(bodies,edit,nativeRevision);
    if(edit.operation==="split-body-plane"&&!bodySplit)throw cadDeliveryUnavailable();
    const profile=edit.operation==="extrude-profile"||edit.operation==="extrude-directional"?edit.profile:undefined;
    const receipt={...common,file,revision:{...nativeRevision,...(bodySplit?{}:target?{resultBodyId:target.bodyId}:{selectionRequired:true}),
      ...(profile?{profileSha256:cadDigest(profile)}:{})},draft:true,image,
      viewport:viewport&&hasStepViewportRoom(viewport)?viewport:undefined};
    const savedRevision:CadSavedStepRevision={kind:"step-repair",version:1,fileSha256:repaired.sha256,parentSourceSha256:edit.stepSha256,
      runtimeSha256:common.nativeRuntimeSha256,operation:edit.operation,...(bodySplit?{bodySplit}:{target})};
    const used=[...stepRepairs.values()].reduce((total,item)=>total+(item.receipt.image?.data.length??0),stepRevisions.retainedBytes);
    const family=cadDigest([latest.owner,latest.previewScope,source]);
    const artifact=stepRevisions.store(family,exact,STEP_REPAIR_CACHE_BYTES-used-(image?.data.length??0));
    if(!artifact)throw new CadModelingGatewayError("cad_model_busy","There are too many active repair previews.",429);
    stepRepairs.set(repaired.repairId,{owner:latest.owner,key,source,reference:canonical,artifact,receipt,savedRevision,
      expiresAt:Math.min(latest.expiresAt,Date.now()+STEP_REPAIR_TTL_MS)});
    if(receipt.viewport)stepViewports.remember(stepReviewKey(source,latest,common.stepSha256),receipt.viewport,common.nativeRuntimeSha256,
      Math.min(latest.expiresAt,Date.now()+STEP_REPAIR_TTL_MS),review);
    return receipt;
  }
  async function startImportedStepJob(reference:CadProjectFile|CadStepRepair,edit:CadImportedStepEdit|undefined,signal?:AbortSignal,presentation?:"app-viewport") {
    const credential=await draftCredential();
    signal?.throwIfAborted();
    const now=Date.now();
    if(!credential||credential.expiresAt<=now)throw cadDeliveryUnavailable();
    if(reference.sizeBytes>CAD_IMPORTED_STEP_MAX_BYTES)throw new CadModelingGatewayError("cad_model_budget","STEP file exceeds its import budget.",413);
    const key=edit?stepEditKey(credential.owner,reference,edit):cadDigest({owner:credential.owner,reference,presentation});
    for(const [id,job] of stepJobs)if(job.expiresAt<=now)stepJobs.delete(id);
    const jobs=[...stepJobs.values()];
    const previous=jobs.find(job=>job.key===key&&(!job.outcome||!("code" in job.outcome)));
    if(previous)return previous;
    if(stepJobs.size>=48||jobs.filter(job=>job.owner===credential.owner&&!job.outcome).length>=2)
      throw new CadModelingGatewayError("cad_model_busy","Too many active STEP jobs.",429);

    const expiresAt=Math.min(credential.expiresAt,now+STEP_JOB_DEADLINE_MS);
    const job:StepJob={jobId:randomUUID(),edit,owner:credential.owner,sourceDigest:cadDigest(reference),key,expiresAt};
    stepJobs.set(job.jobId,job);
    const deadline=AbortSignal.timeout(Math.max(1,expiresAt-now));
    // The queue owns the job after admission, even if the caller loses the response.
    setImmediate(()=>{
      void cadTimingRoot("mcp.cad.step",()=>cadTimingSpan(edit?"mcp.cad.step.edit":"mcp.cad.step.open",()=>withMcpCadQueue(async()=>{
        const receipt=await importedStep(reference,edit,deadline,presentation,true);
        deadline.throwIfAborted();
        if(stepJobs.get(job.jobId)!==job)return;
        if(edit||reference.kind==="step-repair"){
          const repaired=parseCadDelivery(receipt.file.uri);
          if(repaired.kind!=="step-repair")throw cadDeliveryUnavailable();
          job.outcome={reference:repaired};
        }else rememberStepOpen(job,receipt);
      },deadline))).catch(error=>{
        const code=deadline.aborted?"cad_model_timeout":error instanceof McpCadQueueBusyError?"cad_model_busy"
          :error instanceof CadModelingGatewayError?error.code:"";
        job.outcome={code};
      }).finally(()=>{
        job.expiresAt=Math.min(credential.expiresAt,Date.now()+STEP_JOB_RESULT_TTL_MS);
        setTimeout((jobId:string)=>stepJobs.delete(jobId),Math.max(0,job.expiresAt-Date.now()),job.jobId).unref();
      });
    });
    return job;
  }
  async function readImportedStepJob(reference:CadProjectFile|CadStepRepair,jobId:string,signal?:AbortSignal,presentation?:"app-viewport",specialist?:ImportedStepSpecialist) {
    const credential=await draftCredential();
    signal?.throwIfAborted();
    const job=stepJobs.get(jobId),now=Date.now();
    if(!credential||credential.expiresAt<=now||!job||job.expiresAt<=now||job.owner!==credential.owner||job.sourceDigest!==cadDigest(reference))return;
    if(specialist&&!importedStepSpecialistMatches(specialist,job.edit?.operation))
      throw new CadModelingGatewayError("cad_step_job_mismatch","Use the tool that started this STEP job.",409);
    if(!job.outcome)return job;
    if("code" in job.outcome)throw new CadModelingGatewayError(job.outcome.code,"STEP job failed.",422);
    if("reference" in job.outcome){
      const {entry}=await readStepRepair(job.outcome.reference,signal);
      return stepReceipt(entry.reference,entry.receipt,presentation,signal);
    }
    if(reference.kind!=="project-file")return undefined;
    const preview=job.outcome.preview;
    const [latest]=await Promise.all([stepProject(reference.scope.projectId,signal),
      verifyProjectFile(reference,signal)]);
    if(latest.owner!==job.owner||reference.sha256!==preview.stepSha256)throw cadDeliveryUnavailable();
    if(job.expiresAt<=Date.now()||stepJobs.get(jobId)!==job)return undefined;
    return stepReceipt(reference,preview,presentation,signal);
  }
  async function consumeProjectFile(reference:CadProjectFile,signal:AbortSignal|undefined,consume:(chunk:Buffer,offset:number)=>void) {
    const {scopedUrl}=await selected(reference,PROJECT_OPERATIONS.files,signal);
    const projects=services.projects;
    if(!projects?.streamResourceFile)throw cadDeliveryUnavailable();
    const {projectId,resourceId}=reference.scope;
    const access=await projectReadOptions(request,scopedUrl,services.auth);
    const {file,contentStream}=await projects.streamResourceFile(projectId,resourceId,reference.fileId,access);
    const iterator=contentStream[Symbol.asyncIterator]();
    let offset=0;
    try{
      if(file.fileId!==reference.fileId||file.fileName!==reference.name||file.sha256!==reference.sha256||file.sizeBytes!==reference.sizeBytes)
        throw cadDeliveryUnavailable();
      while(true){
        const next=await cadStreamNext(iterator,signal);
        if(next.done)break;
        const chunk=next.value;
        if(!Buffer.isBuffer(chunk)||offset+chunk.length>reference.sizeBytes)throw cadDeliveryUnavailable();
        consume(chunk,offset);
        offset+=chunk.length;
      }
    }finally{
      const closing=iterator.return?.();
      if(signal?.aborted)void closing?.catch(()=>undefined);
      else await closing;
    }
    if(offset!==reference.sizeBytes)throw cadDeliveryUnavailable();
    await selected(reference,PROJECT_OPERATIONS.files,signal);
  }
  async function verifyProjectFile(reference:CadProjectFile,signal?:AbortSignal) {
    const hash=createHash("sha256");
    await consumeProjectFile(reference,signal,chunk=>hash.update(chunk));
    if(hash.digest("hex")!==reference.sha256)throw cadDeliveryUnavailable();
  }
  const access:CadDeliveryAccess={
    verifyProjectFile,
    ...(services.savedCadUploads?.ready()?{savedRevision,
      savedModelReopen:savedModelReopenJobs(draftCredential,verifyProjectFile,(preview,offset,signal)=>access.stepWindow(preview,offset,signal))}:{}),
    ...(cadTransportConfigured()&&services.projects?.streamResourceFile&&services.projects.getResourceFileMetadata?{
      importedStepAvailable,importedStep,importedStepFaces,importedStepEdges,importedStepChamferSetbacks,importedStepFindFacesNearPoint,
      importedStepFindEdgesNearPoint,importedStepFaceDistance,
      startImportedStepJob,readImportedStepJob,importedStepViewport,importedStepImage,
      async repairedStepFile(reference,signal) {
        const {entry}=await readStepRepair(reference,signal);
        const bytes=stepRepairBytes(entry);
        verifyStepRepair(entry,(await authorizeStepSource(entry.source,signal)).owner);
        return bytes;
      },
      async repairedStepRevision(reference,signal) {
        return (await readStepRepair(reference,signal)).entry.savedRevision;
      },
      ...createMcpOriginalDrawingRepair({authorizeFile:assertRepairSource,authorizeProject:(projectId,signal)=>repairProject(projectId,CAD_DRAFTING_CREATE,signal),
        readFile:(reference,signal)=>readCadDeliveryBytes(reference,access,signal)})
    }:{}),
    async canReadProjectFile(reference,signal) {
      try {await selected(reference,PROJECT_OPERATIONS.files,signal);return true;}
      catch {signal?.throwIfAborted();return false;}
    },
    async registerDraft(receipt,input,signal) {
      const projectId=url.searchParams.get("projectId");
      if (!projectId || url.searchParams.has("resourceId") || url.searchParams.has("resourceType")) return undefined;
      const credential=await draftCredential();
      signal?.throwIfAborted();
      return credential ? drafts.register(receipt,input,projectId,credential.owner,credential.expiresAt) : undefined;
    },
    async draftFile(reference,signal) {
      return drafts.read(reference,await authorizeDraft(reference,signal));
    },
    async draftRecipe(reference,signal) {
      return drafts.recipe(reference,await authorizeDraft(reference,signal));
    },
    async draftPreview(reference,signal) {
      const owner=await authorizeDraft(reference,signal);
      const recipe=drafts.recipe(reference,owner);
      const cached=draftPreviews.get(reference.draftId);
      if (cached) return cached;
      const authorize=async()=>{
        if (await authorizeDraft(reference,signal)!==owner) throw cadDeliveryUnavailable();
        drafts.recipe(reference,owner);
      };
      if ((await draftPreviewEngine.identity(signal)).revision!==recipe.expectedEngineRevision) throw cadDeliveryUnavailable();
      const scene=await draftPreviewEngine.scene({fileName:reference.name,content:drafts.read(reference,owner),
        projectUnitPolicy:null,authorize},signal);
      if (scene.drawingSourceSha256!==reference.sha256 || !scene.complete || scene.payloadBytes.length>CAD_DRAFTING_LIMITS.sceneBytes
          || scene.uncompressedBytes>CAD_DRAFTING_LIMITS.sceneBytes) throw cadDeliveryUnavailable();
      const rendered=await renderCadSceneImage(scene.payloadBytes,scene,reference.sha256,signal,false,drafts.selection(reference,owner));
      await authorize();
      const preview={...rendered,sceneSha256:createHash("sha256").update(scene.payloadBytes).digest("hex")};
      if (draftPreviews.size>=8) draftPreviews.delete(draftPreviews.keys().next().value!);
      draftPreviews.set(reference.draftId,preview);
      return preview;
    },
    async projectFile(reference,signal) {
      let bytes:Buffer|undefined;
      await consumeProjectFile(reference,signal,(chunk,offset)=>{chunk.copy(bytes??=Buffer.allocUnsafe(reference.sizeBytes),offset);});
      return bytes??Buffer.alloc(0);
    },
    fixedStepWindows:true,
    async stepWindow(reference,offset,signal) {
      const {context,tool}=await selected(reference,reference.operation,signal);
      const result=await context.runOperationTool!(tool,{...reference.input,offset,limit:CAD_MODELING_CHUNK_BYTES},signal);
      if (!result.ok || result.resultRetention!=="ephemeral") throw cadDeliveryUnavailable();
      return record(result.result).data;
    }
  };
  return access;
}
