import {emitCadOperationFailureDiagnostic} from '../cad_operation_failure_diagnostic.js';
import {z} from 'zod';
import {cadSourceUnitOperations} from './cad_unit_operations.js';
import {cadDraftingOperations} from '../drafting/cad_drafting_operations.js';
import {createConfiguredCadEngine,cadTransportConfigured} from '../transport/platform_cad_engine.js';
import {authorizeVerifiedResultWindow} from "../cad_result_provenance.js";
import {authorizeCadLiveRead} from "../cad_read_provenance.js";
import {cadTimingRoot,cadReadTimingRoot} from "../cad_timing.js";
import type {PlatformCadService, CadReadRequest, CadJobSummary} from "../cad_contract.js";
import {cadJobRef} from "../cad_contract.js";
import {CadError, cadDigest} from "../cad_source.js";
import {CadSourceBusyError,CadSourceSnapshotChangedError,CadSourceTableInventoryError} from '../transport/platform_cad_transport.js';
import {CadEngineIdentityError} from '../transport/platform_cad_engine_identity.js';
import {PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution, type PlatformOperationOwnerContribution} from "../../operations/platform_operation_registry.js";
import type {PlatformOperationResult, PlatformOperationSdkAuthoritySnapshot, PlatformOperationTarget} from "#shared/platform-operations";
import {cadExecuteOperation} from "./cad_execute_operation.js";
import {cadModelingOperations,type CadModelingOperationServices} from "../modeling/cad_modeling_operations.js";
import type {PlatformAuthService} from "../../identity/platform_auth.js";
import {cadQuantityCalculationOperation} from "./cad_quantity_operation.js";
import {cadJobReadSnapshotMatches} from "./cad_job_read_snapshot.js";
import {CAD_RESULT_MAX_WINDOW_BYTES} from "../cad_result_window.js";
import {CAD_SCENE_BINARY_DELIVERY,CAD_SCENE_IMAGE_OPERATION,CAD_SCENE_WAIT_OPERATION,cadDuctReviewRequestSchema,cadComponentReviewRequestSchema} from '#shared/agents';
import {cadDrawingImageSource,readCadDrawingImage} from "../cad_drawing_image.js";
import {assertCadPreviewImage,cadPreviewImageSchema} from "../cad_preview_image.js";
import {
  CAD_AREA_EVIDENCE_PROFILE,CAD_ENTITY_EVIDENCE_PROFILE,CAD_QUANTITY_EVIDENCE_PROFILE,
  CAD_SOURCE_EVIDENCE_WINDOW_BYTES,CAD_SOURCE_EVIDENCE_MAX_BYTES,cadSourceEvidenceBundleBudgets
} from '../cad_source_evidence.js';
export {CAD_EXECUTE_OPERATION} from "./cad_execute_contract.js";
export const CAD_OPERATIONS = {
  files: "platform.cad.files.list.v1", inspect: "platform.cad.file.inspect.v1", query: "platform.cad.query.v1",views:'platform.cad.source.views.v1',
  list: "platform.cad.jobs.list.v1", get: "platform.cad.jobs.get.v1", wait: CAD_SCENE_WAIT_OPERATION, result: "platform.cad.jobs.result.v1", image: CAD_SCENE_IMAGE_OPERATION,
  submit: "platform.cad.jobs.submit.v1", cancel: "platform.cad.jobs.cancel.v1", retry: "platform.cad.jobs.retry.v1"
} as const;
type Action = keyof typeof CAD_OPERATIONS;
function isCadByteDelivery(result: PlatformOperationResult): boolean {
  return result.ok && isCadByteWindow(result.data);
}
function isCadByteWindow(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Record<string, unknown>;
  return data.encoding === "base64" && typeof data.content === "string"
    && Number.isSafeInteger(data.offset) && Number.isSafeInteger(data.returnedBytes) && Number.isSafeInteger(data.totalBytes);
}
function isCadSourceEvidenceDelivery(result: PlatformOperationResult): boolean {
  if (!result.ok || typeof result.data !== "object" || result.data === null) return false;
  const data = result.data as Record<string, unknown>;
  if (data.kind !== "cad_read" || data.action !== "query" || typeof data.value !== "object" || data.value === null) return false;
  const value = data.value as Record<string, unknown>;
  return value.candidateOnly === true && value.quantityEligible === false
    && (isCadByteWindow(value.evidence) || isCadByteWindow(value.evidenceBundle));
}
export interface CadOperationServices {cad(): PlatformCadService | undefined; auth(): PlatformAuthService | undefined;
  projects?:CadModelingOperationServices["projects"];modelingEngine?:CadModelingOperationServices["engine"];modelingGateway?:CadModelingOperationServices["gateway"]}
const provider = "platform.cad.file-authority.v1";
const sha = {type: "string", pattern: "^[a-f0-9]{64}$"};
const id = {type: "string", minLength: 1, maxLength: 256};
const pins = {expectedCatalogSha256: sha, expectedUnitPolicySha256: sha, expectedEngineRevision: sha};
/** Service reads own fresh original/current caller, exact source and closing unit/runtime fences.
 * Match the public request against that authorized job; never substitute a files-only preflight. */
function checkedJobSource(job:Pick<CadJobSummary,"jobId"|"source">|undefined,input:Readonly<Record<string,unknown>>,context:PlatformOperationContext){
  const source=job?.source;
  const hash=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{64}$/u.test(value);
  if(job?.jobId!==input.jobId||!source||source.organizationId!==context.organizationId||source.spaceId!==context.spaceId
    ||source.projectId!==context.access.projectId||source.resourceId!==context.access.resourceId
    ||context.access.resourceType!=="upload-files"||source.resourceType!=="upload-files"
    ||typeof source.fileId!=="string"||!source.fileId.trim()||!hash(source.sourceSha256)||!hash(source.catalogSha256)
    ||!hash(source.unitPolicySha256)||!hash(source.engine?.revision)
    ||input.fileId!==undefined&&input.fileId!==source.fileId
    ||input.sourceSha256!==undefined&&input.sourceSha256!==source.sourceSha256
    ||input.expectedCatalogSha256!==undefined&&input.expectedCatalogSha256!==source.catalogSha256
    ||input.expectedUnitPolicySha256!==undefined&&input.expectedUnitPolicySha256!==source.unitPolicySha256
    ||input.expectedEngineRevision!==undefined&&input.expectedEngineRevision!==source.engine.revision)
    throw new PlatformOperationError("cad_changed","CAD result does not match its exact current source pins.",409);
  return source;
}
export function cadOperationContributions(services: CadOperationServices): PlatformOperationOwnerContribution {
  const owner = {kind: "platform" as const, id: "cad", version: "1.0.0"};
  const native = () => {const service = services.cad(); if (!service) throw new PlatformOperationError("cad_unavailable", "Native CAD service is unavailable.", 503); return service;};
  const grant = async (target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) => {
    if (target.kind !== "project_resource" || target.resourceType !== "upload-files" || target.resourceId !== context.access.resourceId)
      throw new PlatformOperationError("cad_target_forbidden", "CAD requires its exact uploaded-file resource.", 403);
    const current = await native().read(context, {action: "files"});
    const values = {actorId: context.actor, projectId: context.access.projectId!, resourceId: target.resourceId,
      catalogSha256: current.catalogSha256, unitPolicySha256: current.unitPolicySha256, engineRevision: current.engine.revision};
    const result = {provider, revision: cadDigest(values), values};
    if (requested && cadDigest(requested) !== cadDigest(result)) throw new PlatformOperationError("cad_changed", "CAD source grant changed; issue a current grant.", 409);
    return result;
  };
  async function imageJob(input:Readonly<Record<string,unknown>>,context:PlatformOperationContext) {
    const build=await native().getJob(context,String(input.jobId));
    checkedJobSource(build,input,context);
    return build;
  }
  async function read(action: Action, input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
    // Direct source reads own their complete pinned lease, byte/native IO and closing source check.
    if (action === "files" || action === "inspect" || action === "query" || action==='views') return native().read(context, {...input, action} as CadReadRequest);
    if (action === "image") return readCadDrawingImage(native(),context,await imageJob(input,context));
    if (action === "result") {
      if(input.ductReview!==undefined||input.componentReview!==undefined){
        const service=native();
        if(input.ductReview!==undefined&&input.componentReview!==undefined||input.offset!==undefined||input.length!==undefined||typeof input.fileId!=='string'||
          typeof input.sourceSha256!=='string'||typeof input.expectedCatalogSha256!=='string'||
          typeof input.expectedUnitPolicySha256!=='string'||typeof input.expectedEngineRevision!=='string')
          throw new PlatformOperationError('cad_invalid_action','Select one HVAC review with a pinned drawing and no byte window.',400);
        const pinned={jobId:String(input.jobId),fileId:input.fileId,sourceSha256:input.sourceSha256,expectedCatalogSha256:input.expectedCatalogSha256,
          expectedUnitPolicySha256:input.expectedUnitPolicySha256,expectedEngineRevision:input.expectedEngineRevision};
        if(input.componentReview!==undefined){
          const request=cadComponentReviewRequestSchema.safeParse(input.componentReview);
          if(!request.success)throw new PlatformOperationError('cad_invalid_action','Invalid HVAC component selection.',400);
          if(!service.readTakeoffComponentReview)throw new PlatformOperationError('cad_unavailable','HVAC component review is unavailable.',503);
          const result=await service.readTakeoffComponentReview(context,{...pinned,componentReview:request.data});
          checkedJobSource(result.job,input,context);return result;
        }
        const request=cadDuctReviewRequestSchema.safeParse(input.ductReview);
        if(!request.success)throw new PlatformOperationError('cad_invalid_action','Invalid HVAC duct selection.',400);
        if(!service.readTakeoffDuctReview)throw new PlatformOperationError('cad_unavailable','HVAC duct review is unavailable.',503);
        const result=await service.readTakeoffDuctReview(context,{...pinned,ductReview:request.data});
        checkedJobSource(result.job,input,context);return result;
      }
      const takeoff=await native().readTakeoffOutcome?.(context,String(input.jobId));
      if(takeoff){
        checkedJobSource(takeoff.job,input,context);
        if(input.offset!==undefined||input.length!==undefined)throw new PlatformOperationError("cad_takeoff_final_only","Takeoff delivers a final Excel report. Read the result without a byte window.",400);
        return takeoff;
      }
      // result owns fresh original/current caller, source/unit/runtime, full artifact
      // EOF/SHA and closing revision checks. Do not repeat a public files listing.
      const result = await native().result(context, String(input.jobId), {offset: input.offset as number | undefined, length: input.length as number | undefined});
      checkedJobSource(result.job,input,context);
      return result;
    }
    if(action==="get"||action==="wait"){
      const service=native(),jobId=String(input.jobId);
      if(action==='wait'&&!service.waitSceneJob)throw new PlatformOperationError('cad_unavailable','Scene wait is unavailable.',503);
      const build=action==='wait'?await service.waitSceneJob!(context,jobId,{
        expectedCatalogSha256:String(input.expectedCatalogSha256),expectedUnitPolicySha256:String(input.expectedUnitPolicySha256),
        expectedEngineRevision:String(input.expectedEngineRevision),
      }):await service.getJob(context,jobId);
      const source=checkedJobSource(build,input,context);
      // This describes the transport, not authorization or completion. Keep it
      // stable while the job progresses so the normal result fence can compare it.
      const sceneDelivery=build.action==='scene'&&context.surface==='mcp'&&service.withCompleteSceneResult&&
        ['verified_session','mcp_oauth'].includes(context.access.principal?.source??'')?CAD_SCENE_BINARY_DELIVERY:undefined;
      return {build,catalogSha256:source.catalogSha256,...(sceneDelivery?{sceneDelivery}:{})};
    }
    // Job channels still verify the explicit public pins before entering their separate service path.
    const current = await native().read(context, {action: "files", ...Object.fromEntries(Object.keys(pins).filter(key => input[key] !== undefined).map(key => [key, input[key]]))});
    if (action === "list") return {jobs: await native().listJobs(context), catalogSha256: current.catalogSha256};
    throw new PlatformOperationError("cad_invalid_action", "Unsupported CAD read action.", 400);
  }
  const operations = (Object.keys(CAD_OPERATIONS) as Action[]).map((action): PlatformOperationContribution => {
    const mutation = ["submit","cancel","retry"].includes(action), admission = action === "submit" || action === "retry";
    const timed=<T>(callback:"grant"|"authorize"|"execute"|"authorizeResult",work:()=>Promise<T>):Promise<T>=>
      action==="files"||action==="inspect"||action==="query"||action==='views'?cadTimingRoot(cadReadTimingRoot(action,callback),work):work();
    const base: Omit<PlatformOperationContribution, "execute" | "admit"> = {
      definition: {operationId: CAD_OPERATIONS[action].replace(/\.v1$/u, ""), apiName: CAD_OPERATIONS[action], version: "1.0.0", owner,
        title: action==="image"?"Show CAD drawing image":`CAD ${action}`, description: (action==='files'?'List CAD files in one authorized upload-files resource. Discover an active upload-files resource with platform.projects.resources.list.v1 before calling. Supply its resourceId and resourceType together with projectId in the account connection scope. If no authorized upload-files resource is available, report that and request a drawing upload. An authorized resource containing no CAD files returns files: [] and total: 0.':action==='views'?'Read source-bound plan/elevation/section title and rectangle candidates from explicit native layout/layers. Discover literal names using CAD layer/layout queries first and repeat exact file/catalog/unit/engine pins. Candidates are not confirmed drawing views, rooms, floor areas or professional quantities; block definitions are not expanded. Oversized selections are refused without truncation.':action==="image"?"Return an inline PNG top view from an authorized completed CAD scene job. Use the scene jobId from the current drawing. Reuse a completed scene when available. The result identifies partial source coverage.":mutation ? "Admit or control the native durable CAD parser task; unknown engine outcomes cannot be replayed." : "Read actual authorized CAD source and native parser evidence with exact source, unit and engine pins.")+
          (action==="query"?" Query building_quantity_objects with quantitySource=electrical_routes for electrical tray, conduit, cable, trunking, busway and duct bank centerlines and eligible open solid-bottom tray areas, plumbing_routes for plumbing and fire pipe centerlines, straight pipe external areas, and insulation volumes with explicit outside diameter and insulation thickness, or structural_routes for rectangular beam centerlines and source-supported candidate volumes. Use wall_routes for gross face area and volume of marked uniform walls,, slab_volumes for uniform slab boundaries,, strip_footing_volumes for uniform strip footing outlines, or raft_foundation_volumes for uniform raft and mat foundation outlines. Foundation volume requires explicit same-mark thickness and no area overlap with another recognized strip or raft outline. The optional layer filter selects an exact layer. Overlaps and unverified geometry or units require review. For placed symbols, candidate structural volumes and declared rectangular opening areas, use quantitySource=inserts and read sourceInstanceReviewJson and calculationsJson.":""),
        scope: "project" as const, resourceRequired: true, resourceTypes: ["upload-files"], projectAccess: mutation ? "write" as const : "read" as const, resultAccess: "custom" as const,
        effect: action === "cancel" ? "cancel" as const : mutation ? "compute" as const : "read" as const,
        execution: admission ? "job" as const : "sync" as const,
        ...(action==="image"?{resultRetention:"ephemeral" as const,externalInteraction:false}:{}),
        ...(mutation ? {job: {provider: "platform.cad.v1", action: action as "submit" | "cancel" | "retry"}} : {}),
        allowedPrincipalSources: mutation||action==="image" ? ["verified_session" as const,"mcp_oauth" as const] : ["verified_session" as const,"api_key" as const,"mcp_oauth" as const],
        requiredPermissions: [], surfaces: action==='wait'||action==="image"?["mcp" as const]:mutation ? ["http" as const,"mcp" as const] : ["http" as const,"mcp" as const,"workflow" as const,"application" as const],
        ...(!mutation ? {sdk: {target: "project_resource" as const, authority: {provider}, requestPins: {
          expectedCatalogSha256: "catalogSha256", expectedUnitPolicySha256: "unitPolicySha256", expectedEngineRevision: "engineRevision"}}} : {}),
        inputSchema: schema(action), outputSchema: action==="image"?{type:"object",required:["kind","jobId","image"],properties:{
          kind:{const:"cad_drawing_image"},jobId:id,image:cadPreviewImageSchema}}:{type: "object", additionalProperties: true}},
      ...(action === "files" || action === "get" || action === "list" || action === "wait" ? { ephemeralDelivery: () => true } : {}),
      ...(action === "query" ? { ephemeralDelivery: (result, surface) => surface === "mcp" || isCadSourceEvidenceDelivery(result) } : {}),
      ...(action === "result" ? { ephemeralDelivery: isCadByteDelivery } : {}),
      isReady: () => Boolean(services.cad() && services.auth()?.resolveObjectSecurityPrincipal && (action!=='views'||services.cad()?.supportsSourceViews===true)
        && (action!=='wait'||services.cad()?.waitSceneJob) && (action!=="image"||services.cad()?.withCompleteSceneResult)),
      authorize: async (_input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) => timed("authorize",()=>safe(async () => {await native().read(context, {action: "files"});})),
      ...(!mutation ? {authorizeTarget: (target: Readonly<PlatformOperationTarget>, context: PlatformOperationContext) => timed("grant",()=>safe(async () => {await grant(target, undefined, context);})),
        resolveSdkGrant: (target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) => timed("grant",()=>safe(() => grant(target, requested, context)))} : {}),
      authorizeResult: (input: Readonly<Record<string, unknown>>, output: Readonly<Record<string, unknown>>, context: PlatformOperationContext) => timed("authorizeResult",()=>safe(async () => {
        if (!mutation) {
          if(action==="image"){
            assertCadPreviewImage(output,cadDrawingImageSource(await imageJob(input,context)));
            return;
          }
          if(action==="result"&&await authorizeVerifiedResultWindow(native().result,input,output,context))return;
          if((action==="files"||action==="inspect"||action==="query"||action==='views')&&await authorizeCadLiveRead(native().read,{...input,action} as CadReadRequest,output,context))return;
          // Revalidate the observed status without starting a second wait.
          const readAction=action==='wait'?'get':action;
          const fresh=await read(readAction,input,context);
          const same=readAction==="get"||readAction==="list"?cadJobReadSnapshotMatches(readAction,output,fresh as Record<string,unknown>,readAction==="get"?String(input.jobId):undefined):cadDigest(fresh)===cadDigest(output);
          if(!same)throw new PlatformOperationError("cad_changed", "CAD evidence or its current source authority changed.", 409);
        }
        else {const build = output.build as {jobId?: unknown} | undefined; if (!build || typeof build.jobId !== "string") throw new PlatformOperationError("cad_invalid_result", "CAD admission receipt is invalid.", 409); await native().getJob(context, build.jobId);}
      }))
    };
    if (admission) return {...base, admit: (input, context) => safe(async () => {
      const build = action === "submit" ? await native().submit(context, input as unknown as Parameters<PlatformCadService["submit"]>[1])
        : await native().retry(context, String(input.jobId), Number(input.expectedRevision));
      return {job: cadJobRef(build), build};
    })};
    return {...base, execute: (input, context) => timed("execute",()=>safe(async () => {
      if (action !== "cancel") return read(action, input, context);
      const build = await native().cancel(context, String(input.jobId), Number(input.expectedRevision)); return {job: cadJobRef(build), build};
    }))};
  });
  return {owner,operations:[...operations,cadExecuteOperation(services,owner),cadQuantityCalculationOperation(services,owner),...cadSourceUnitOperations(services,owner),...(services.projects?[
    ...cadModelingOperations({projects:services.projects,auth:services.auth,engine:services.modelingEngine,gateway:services.modelingGateway,ownerKey:services.cad()},owner),
    ...cadDraftingOperations({projects:services.projects,auth:services.auth,engine:services.modelingEngine??createConfiguredCadEngine(),ready:()=>Boolean(services.modelingEngine||cadTransportConfigured())},owner)
  ]:[])]};
}
function schema(action: Action) {
  const properties: Record<string, unknown> = {...pins}; const required: string[] = [];
  if (["inspect","query","submit","views"].includes(action)) {Object.assign(properties, {fileId: id, sourceSha256: sha}); required.push("fileId","sourceSha256");}
  if(action==='views'){
    Object.assign(properties,{frameLayer:{...id,description:'Literal source layer containing candidate rectangle outlines.'},titleLayer:{...id,description:'Literal source layer containing native TEXT/MTEXT titles.'},layoutName:{...id,description:'Explicit source layout, such as Model. Block definitions are not expanded.'}});
    properties.includeLineFrames={type:'boolean',description:'Also find closed rectangles formed by four exact source LINE edges on the selected frame layer.'};
    properties.areaFramePage={type:'object',additionalProperties:false,description:'Review the position of native area candidates against titled line frames. Requires includeLineFrames. Continuations repeat the returned snapshot.',properties:{offset:{type:'integer',minimum:0,maximum:1000000},limit:{type:'integer',minimum:1,maximum:100},expectedSnapshotId:{type:'string',maxLength:144}}};
    required.push('expectedCatalogSha256','expectedUnitPolicySha256','expectedEngineRevision','frameLayer','titleLayer','layoutName');
  }
  if (["get","result","image","cancel","retry"].includes(action)) {properties.jobId = id; required.push("jobId");}
  if(action==='wait'){properties.jobId=id;required.push('jobId','expectedCatalogSha256','expectedUnitPolicySha256','expectedEngineRevision');}
  if (["cancel","retry"].includes(action)) {properties.expectedRevision = {type: "integer", minimum: 1}; required.push("expectedRevision");}
  if (action === "submit") {Object.assign(properties, {action: {enum: ["inspect","table_snapshot","scene","quantity_export"],description:"Use quantity_export for a final drawing measurement workbook. After completion call jobs.result with the job ID for the Excel link."}, idempotencyKey: {...id, maxLength: 128}, table: {...id,description:"For table_snapshot, hvac_takeoff_inventory produces a final material workbook for supported HVAC drawings. building_wall_objects captures wall-line and overlap evidence for review."}, allowPartialDisplay: {type: "boolean"}}); required.push("action","idempotencyKey");}
  if (action === "query") {Object.assign(properties, {table: {...id,description:"Choose source evidence for this exact drawing. drawings reports declared units and conflicts; texts returns original notes and handles; spaces returns boundary candidates; inserts returns block references; quantity_primitives reports geometry measurements; geometric_tolerances reads GD&T feature control frames (几何公差框, 形位公差) with authored cells and source handles. A note or candidate does not establish a component's approved material, quantity, or regulatory applicability."}, limit: {type: "integer", minimum: 1, maximum: 200}, offset: {type: "integer", minimum: 0, maximum: 1000000}, expectedSnapshotId: {...id,maxLength:512}, filters: {type: "object", maxProperties: 16, properties: {standardCode: {type: "string", maxLength: 256, description: "Only for texts. Look up a standalone GB or GB/T code with its exact edition, such as GB 50243-2016. Cannot be combined with plainText."}}, additionalProperties: {oneOf: [{type: "string", maxLength: 256},{type: "array", maxItems:20,items:{type:"string",maxLength:256}}]}}}); required.push("table");}
  if(action==="query")Object.assign(properties,{fields:{type:"array",minItems:1,maxItems:64,uniqueItems:true,items:id,
    description:"Select public fields for drawings (including declared units), texts (including handle and plainText), inserts (including handle, blockName and layer), quantity_primitives, spaces or entities. Omit fields on texts for explicit area declaration review. Query entities with filters.entityType set to ACAD_TABLE and omit fields to review supported DXF schedule cells, their source handles and row and column numbers. Filter texts with plainText for exact text, textContains for a substring, or standardCode for a complete standalone GB or GB/T number and year across common space/dash variants. A found reference is a drawing citation only. For source evidence use coverage.evidence and bounded windows on quantity_primitives, spaces and entities. Entity metadata fields are entityId, handle, containerType, containerName, entityType and layer. spaces defaults to boundary-candidate metadata and uses spaceId (also building_area_objects.sourceRowId)."},
    evidenceWindow:{type:"object",additionalProperties:false,description:"quantity_primitives uses an exact scalar quantityId; spaces uses spaceId; entities uses entityId to read the original definition geometryJson. Catalog/unit/engine pins are required. First window returns its own source-row snapshot and complete representation SHA256; repeat both and compression on continuation. identity is the default; gzip is lossless. Verify original byte count and SHA after bounded decompression. Maximum 16 KiB per window and 16 MiB per original JSON/representation; never truncated.",properties:{offset:{type:"integer",minimum:0,maximum:CAD_SOURCE_EVIDENCE_MAX_BYTES},length:{type:"integer",minimum:1,maximum:CAD_SOURCE_EVIDENCE_WINDOW_BYTES},expectedSha256:sha,compression:{enum:["identity","gzip"]}}},
    evidenceBundleWindow:{type:'object',additionalProperties:false,description:'Use a server-issued bundleReadRequest: quantity_primitives with 1..20 distinct quantityId values, spaces with spaceId values, or entities with entityId values. Exact catalog/unit/engine pins are required. Lossless gzip bundle preserves each original JSON and SHA. Repeat its snapshot/full SHA on continuation. Maximum 16 KiB per window, 16 MiB per source and 32 MiB original evidence per bundle; native transport may require fewer IDs. Incomplete/oversized selections are refused. Cannot combine with fields or evidenceWindow.',properties:{offset:{type:'integer',minimum:0,maximum:Math.max(cadSourceEvidenceBundleBudgets(CAD_QUANTITY_EVIDENCE_PROFILE).maximumWireBytes,cadSourceEvidenceBundleBudgets(CAD_AREA_EVIDENCE_PROFILE).maximumWireBytes,cadSourceEvidenceBundleBudgets(CAD_ENTITY_EVIDENCE_PROFILE).maximumWireBytes)},length:{type:'integer',minimum:1,maximum:CAD_SOURCE_EVIDENCE_WINDOW_BYTES},expectedSha256:sha}}});
  if (action === "files") properties.limit = {type: "integer", minimum:1, maximum:100};
  if (action === "result") Object.assign(properties, {fileId:id,sourceSha256:sha,offset: {type:"integer",minimum:0,description:"For scene or source evidence only. Omit for quantity takeoff."}, length:{type:"integer",minimum:1,maximum:CAD_RESULT_MAX_WINDOW_BYTES,description:"For scene or source evidence only. Omit for quantity takeoff."},
    ductReview: {...z.toJSONSchema(cadDuctReviewRequestSchema,{io:'input'}),description:'Review a completed HVAC takeoff for the current drawing. Use list to identify annotated segments and obtain snapshotSha256. For follow-ups on one segment use read with its exact centerlineHandle and expectedSnapshotSha256 to return dimensions and source quantities together. Use recalculate for a declared section change. Requires fileId, sourceSha256 and all three current source pins. Omit byte-window parameters.'},
    componentReview:{...z.toJSONSchema(cadComponentReviewRequestSchema,{io:'input'}),description:'Review a completed hvac_takeoff_inventory job with its file, source, catalog, unit and engine pins. List by family and optional floor to obtain handles and snapshotSha256. For a component or drawing-wide refrigerant sizing question pass the original wording with action question and expectedSnapshotSha256. For a reference to the previous component include its family, handle and verified source and snapshot hashes. Read selects an explicit family and handle. English-plan centerlines use refrigerant_pipe, condensate_pipe or hydronic_pipe; length facts include the source layer and native snapshots. For refrigerant_riser and condensate_riser, provide floor and toFloor to trace a specific span. Use supply_duct for a straight, elbow or tee. List one row per piece and read by any centerline handle. Report original duct surface and the source and assumptions for any insulation projection. RF denotes the roof. Use roof_common for the shared polyline and roof_branch for an outdoor-location sketch branch. Read enclosure exit, original riser rim, casing or drawn end and conditional shared lengths separately. For an outdoor_unit read, roofTopic piping selects pipe size, projected casing contact or gap and model elevations. RoofTopic mounting selects the support facts. For a refrigerant terminal junction, read the assigned pipe stations, any free extension and the numbered plan circuit before applying a downstream load. For condensate_pipe, read interval-specific upstream equipment and labelled cooling capacity plus the net planar gap after subtracting existing pipe. For indoor_unit, read the planar route to the riser. Installed length and drain diameter require project routing and sizing evidence. Actual installation length requires routing details. Floor intervals are counts and net height requires elevations. For a paged component read, repeat read with nextOffset as offset and the same handle and snapshot hash to obtain the remaining facts. Issues returns outstanding material rows, floor examples and evidence needs. Scope issues with refrigerantDiameters (optional diameterMm) for drawing and repeated-floor partial pipe lengths.'}});
  return {type:"object",additionalProperties:false,properties,required};
}
async function safe<T>(work:()=>Promise<T>):Promise<T> {
  try {return await work();} catch(error) {
    if (error instanceof PlatformOperationError) throw error;
    if (error instanceof CadError) throw new PlatformOperationError(error.code,error.publicMessage,error.status);
    if (error instanceof CadSourceBusyError) throw new PlatformOperationError('cad_busy',error.publicMessage,error.status);
    if (error instanceof CadSourceTableInventoryError) throw new PlatformOperationError('cad_table_inventory_unverified',error.message,error.status);
    if (error instanceof CadSourceSnapshotChangedError) throw new PlatformOperationError("cad_changed",
      "The selected CAD snapshot changed. Recheck the drawing and restart the query at offset 0.",error.status);
    if (error instanceof CadEngineIdentityError) throw new PlatformOperationError('cad_provider_unavailable',error.message,503);
    emitCadOperationFailureDiagnostic(error);
    throw new PlatformOperationError("cad_unavailable","Native CAD source or current authority is unavailable.",409);
  }
}
