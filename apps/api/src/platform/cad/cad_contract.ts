import type {CadSourceUnitCommandService} from './units/cad_source_unit_contract.js';
import type {CadProjectUnitPolicy} from "#shared/projects";
import type {DataConnectionConnectorPreviewRecordsResponse, DataConnectionSourcePreviewRequest} from "#shared/data-connection";
import type {PlatformOperationContext} from "../operations/platform_operation_registry.js";
import type {PlatformOperationJobRef} from "#shared/platform-operations";
import type {DeclaredWallCalculationRequest} from "./quantities/building_quantity_declared_wall.js";
import type {projectCadHatchSituation} from "./cad_hatch_situation_observation.js";
import type {CadInventorySituationObservation} from "./cad_inventory_situation_observation.js";
import type {projectCadWallSituation} from "./cad_wall_situation_observation.js";
import type {AgentCadWallSnapshotChoices,CAD_SCENE_BINARY_DELIVERY,CadDuctReviewRequest,CadDuctReviewResponse,CadComponentReviewRequest,CadComponentReviewResponse} from "#shared/agents";
export interface CadEngineIdentity {provider: string; revision: string}
/** Pure binary parser port. The CAD owner, not this adapter, authorizes the source and job. */
export interface CadEnginePort {
  /** Each query returns caller-owned response objects, never shared with or
   * mutated by another invocation. Omit for legacy/shared-object adapters. */
  readonly queryResponseOwnership?: "independent";
  /** Calls the owner's authorize callback after admission, before source upload
   * and native dispatch, and after all response IO; no async IO follows that
   * closing callback. Omit when the owner must add outer query fences. */
  readonly queryAuthorization?: "owner_callback_fenced";
  /** This exact scene function observes its source-scene request immediately before HTTP send.
   * Not provider-wide native idleness: health probes may run and shared registration
   * cancellation need not finish promptly. Legacy/overridden scene functions omit this binding. */
  readonly sceneDispatchObservation?:{readonly kind:'before_http_send';readonly scene:CadEnginePort['scene']};
  completeQuantity?:import('./cad_quantity_export_contract.js').CadQuantityExportEnginePort;
  completeArea?:import('./cad_area_export_contract.js').CadAreaExportEnginePort;
  sourceViews?:import('./cad_source_views_contract.js').CadSourceViewsEnginePort;
  identity(signal?: AbortSignal): Promise<CadEngineIdentity>;
  query(input: {fileName: string; content: Buffer; query: DataConnectionSourcePreviewRequest & {table: string}; projectUnitPolicy: CadProjectUnitPolicy | null; authorize?: () => Promise<void>},
    signal?: AbortSignal): Promise<DataConnectionConnectorPreviewRecordsResponse & {sourceSha256?: string}>;
  /** Two independent reads of one source in one owner-authorized IO scope.
   * Both responses settle before the final owner callback and buffer release.
   * Only use with independent responses and owner_callback_fenced semantics. */
  queryBatch?(input:{fileName:string;content:Buffer;queries:readonly [DataConnectionSourcePreviewRequest & {table:string},DataConnectionSourcePreviewRequest & {table:string}];projectUnitPolicy:CadProjectUnitPolicy|null;authorize:()=>Promise<void>;wallSnapshot?:true},
    signal?:AbortSignal):Promise<[DataConnectionConnectorPreviewRecordsResponse & {sourceSha256?:string},DataConnectionConnectorPreviewRecordsResponse & {sourceSha256?:string}]>;
  scene(input: {fileName: string; content: Buffer; projectUnitPolicy: CadProjectUnitPolicy | null; allowPartialDisplay?: boolean; authorize?: () => Promise<void>;
    /** Optional fact observer immediately before this attempt's HTTP scene send. Not native admission or execution proof. */
    onDispatch?:()=>Promise<void>;
    /** Optional fact observer after the source/hash/scene receipt validates, before closing authority checks.
     * This is not delivery authority or a generic native-stop acknowledgement. Legacy adapters may omit it. */
    onValidatedScene?:()=>Promise<void>}, signal?: AbortSignal): Promise<{
    payloadBytes: Buffer; drawingSourceSha256: string; version: string; complete: boolean; uncompressedBytes: number;
    partialReasonCode?:'incomplete_source_geometry'; partialReasonSha256?:string;
    completenessScope: string; modelEntityCount: number; reachableEntityCount: number; layerCount: number; blockCount: number;
  }>;
}
export interface CadSourceSelection {fileId: string; sourceSha256: string}
export interface CadReadPins {expectedCatalogSha256?: string; expectedUnitPolicySha256?: string; expectedEngineRevision?: string}
export interface CadSourceEvidenceWindowRequest {offset?: number; length?: number; expectedSha256?: string; compression?: "identity" | "gzip"}
export interface CadSourceEvidenceBundleWindowRequest {offset?: number; length?: number; expectedSha256?: string}
export type CadSourceViewReadRequest=Required<CadReadPins> & CadSourceSelection & import('./cad_source_views_contract.js').CadSourceViewSelection & {action:'views';areaFramePage?:import('./cad_view_area_frame_page.js').CadViewAreaFramePageRequest};
export type CadReadRequest = (CadReadPins & {action: "files"; limit?: number})
  | (CadReadPins & CadSourceSelection & {action: "inspect"})
  | CadSourceViewReadRequest
  | (CadReadPins & CadSourceSelection & {action: "query"; table: string; limit?: number; offset?: number; expectedSnapshotId?: string; filters?: Record<string, string | string[]>; fields?: string[]; evidenceWindow?: CadSourceEvidenceWindowRequest; evidenceBundleWindow?:CadSourceEvidenceBundleWindowRequest});
export interface CadSourcePin {
  organizationId: string; spaceId: string; projectId: string; resourceId: string; resourceType: "upload-files";
  fileId: string; fileName: string; sourceSha256: string; sizeBytes: number; catalogSha256: string; unitPolicySha256: string; engine: CadEngineIdentity;
}
export interface CadReadResponse {kind: "cad_read"; action: CadReadRequest["action"]; catalogSha256: string; unitPolicySha256: string;
  engine: CadEngineIdentity; value: Record<string, unknown>}
export type CadJobStatus = "queued" | "running" | "cancel_requested" | "canceled" | "completed" | "failed" | "interrupted";
export type CadJobAction = "inspect" | "table_snapshot" | "scene" | "quantity_export";
export interface CadSceneReceipt {version:"cad-scene.v1"|"cad-scene.v2";complete:boolean;completenessScope:"model_and_reachable_blocks"|"model_and_all_block_definitions"|"all_source_entities";modelEntityCount:number;reachableEntityCount:number;layerCount:number;blockCount:number;uncompressedBytes:number;partialReasonCode?:'incomplete_source_geometry';partialReasonSha256?:string}
export interface CadJobRequest extends CadSourceSelection, CadReadPins {action: CadJobAction; idempotencyKey: string; table?: string; allowPartialDisplay?: boolean}
export interface CadJobSummary {jobId: string; status: CadJobStatus; attempt: number; revision: number; createdAt: string; updatedAt: string;
  action: CadJobAction; source: CadSourcePin; canCancel: boolean; canRetry: boolean; cancellationRequestedAt?: string; cancellationCompletedAt?: string;
  finishedAt?:string; engineStopConfirmed: boolean; failure?: {code: string}; result?: {sha256: string; sizeBytes: number; mediaType: string;scene?:CadSceneReceipt}}
export interface CadTaskRequestPin {source:CadSourcePin;requestDigest:string;action:CadJobAction;table?:string;allowPartialDisplay?:boolean}
export interface CadTaskBinding {build:CadJobSummary;authorityExpiresAt:string;request:CadTaskRequestPin}
export interface CadTaskRecoveredAdmission {admission:{phase:"admitted";job:PlatformOperationJobRef;build:CadJobSummary};authorityContext:PlatformOperationContext;authorityExpiresAt:string}
export interface CadTaskResultWindow {job:PlatformOperationJobRef;action:CadJobAction;source:CadSourcePin;artifact:{sha256:string;sizeBytes:number;mediaType:string};content:string;encoding:"base64";offset:number;returnedBytes:number;totalBytes:number;nextOffset:number|null;eof:boolean}
export interface CadCompleteResultRequest extends CadSourceSelection,Required<CadReadPins> {
  jobId:string;expectedRevision:number;
}
export type CadCompleteQuantityResultRequest = CadCompleteResultRequest;
export interface CadCompleteQuantityResultMetadata {
  kind:"cad.complete-quantity-result.v1";jobId:string;revision:number;action:"quantity_export";
  source:CadSourcePin;artifact:{sha256:string;sizeBytes:number;mediaType:import('./cad_quantity_export_contract.js').CadQuantityResultMediaType};
}
export interface CadCompleteSceneResultMetadata {
  kind:typeof CAD_SCENE_BINARY_DELIVERY;jobId:string;revision:number;attempt:number;action:"scene";
  source:CadSourcePin;artifact:{sha256:string;sizeBytes:number;mediaType:"application/gzip";scene:CadSceneReceipt};
}
export interface PlatformCadService {
  /** Declared only by a host configured for the source-view protocol. */
  readonly supportsSourceViews?:boolean;
  /** Optional atomic source-SHA unit declaration capability, supplied only by the trusted host. */
  sourceUnits?:CadSourceUnitCommandService;
  /** Internal original-credential delivery. Bytes are provisional until owner and transport final guards resolve. */
  withCompleteQuantityResult?<T>(context:PlatformOperationContext,request:CadCompleteQuantityResultRequest,
    consume:(metadata:Readonly<CadCompleteQuantityResultMetadata>,chunks:AsyncIterable<Buffer>)=>Promise<T>):Promise<T>;
  readTakeoffOutcome?(context:PlatformOperationContext,jobId:string):Promise<import("./cad_takeoff_delivery_contract.js").CadTakeoffOutcome|undefined>;
  readTakeoffDuctReview?(context:PlatformOperationContext,request:CadSourceSelection&Required<CadReadPins>&{jobId:string;ductReview:CadDuctReviewRequest}):
    Promise<{job:CadJobSummary;ductReview:CadDuctReviewResponse}>;
  readTakeoffComponentReview?(context:PlatformOperationContext,request:CadSourceSelection&Required<CadReadPins>&{jobId:string;componentReview:CadComponentReviewRequest}):
    Promise<{job:CadJobSummary;componentReview:CadComponentReviewResponse}>;
  downloadTakeoff?(context:PlatformOperationContext,request:CadCompleteResultRequest):Promise<{
    bytes:Buffer;job:CadJobSummary;workbook:import("./cad_takeoff_delivery_contract.js").CadTakeoffFinal["workbook"];
  }>;
  withCompleteSceneResult?<T>(context:PlatformOperationContext,request:CadCompleteResultRequest,
    consume:(metadata:Readonly<CadCompleteSceneResultMetadata>,chunks:AsyncIterable<Buffer>)=>Promise<T>):Promise<T>;
  /** Read-only, source-bound arithmetic; declarations do not establish professional approval. */
  calculateQuantity?(context: PlatformOperationContext, request: DeclaredWallCalculationRequest & CadSourceSelection): Promise<Record<string, unknown>>;
  /** Internal situation source. Only the original primary credential can observe the exact job. */
  readHatchSituation?(context: PlatformOperationContext, jobId: string): Promise<ReturnType<typeof projectCadHatchSituation> & {
    reviewSource?: Pick<CadSourcePin, 'projectId' | 'resourceId' | 'fileId'>;
  }>;
  readWallSituation?(context:PlatformOperationContext,jobId:string):Promise<ReturnType<typeof projectCadWallSituation> & {
    reviewSource?:Pick<CadSourcePin,'projectId'|'resourceId'|'fileId'>;
  }>;
  readInventorySituation?(context:PlatformOperationContext,jobId:string):Promise<CadInventorySituationObservation & {
    reviewSource?:Pick<CadSourcePin,'projectId'|'resourceId'|'fileId'>;
    automaticTakeoffReview?:true;
  }>;
  listWallSituationSources?(context:PlatformOperationContext,selection?:{jobId:string;resourceId:string}):Promise<AgentCadWallSnapshotChoices>;
  taskBinding(context:PlatformOperationContext,reference:PlatformOperationJobRef,request:CadJobRequest|CadTaskRequestPin):Promise<CadTaskBinding>;
  recoverTaskAdmission(context:PlatformOperationContext,request:CadJobRequest):Promise<CadTaskRecoveredAdmission|null>;
  taskResultWindow(context:PlatformOperationContext,reference:PlatformOperationJobRef,request:CadTaskRequestPin,window?:{offset?:number;length?:number}):Promise<CadTaskResultWindow>;
  read(context: PlatformOperationContext, request: CadReadRequest): Promise<CadReadResponse>;
  submit(context: PlatformOperationContext, request: CadJobRequest): Promise<CadJobSummary>;
  getJob(context: PlatformOperationContext, jobId: string): Promise<CadJobSummary>;
  waitSceneJob?(context:PlatformOperationContext,jobId:string,pins:Required<CadReadPins>):Promise<CadJobSummary>;
  listJobs(context: PlatformOperationContext): Promise<CadJobSummary[]>;
  result(context: PlatformOperationContext, jobId: string, options?: {offset?: number; length?: number}): Promise<{job: CadJobSummary; content: string; encoding: "base64"; offset: number; returnedBytes: number; totalBytes: number}>;
  cancel(context: PlatformOperationContext, jobId: string, expectedRevision: number): Promise<CadJobSummary>;
  retry(context: PlatformOperationContext, jobId: string, expectedRevision: number): Promise<CadJobSummary>;
  runOnce(tenant: {organizationId: string; spaceId: string}, workerId?: string): Promise<CadJobSummary | null>;
  drain(tenant: {organizationId: string; spaceId: string}, workerId?: string, limit?: number): Promise<CadJobSummary[]>;
}
/** Public lifecycle DTO excludes native summary, source proof, credential references and kernel revisions. */
export function cadJobRef(job: CadJobSummary): PlatformOperationJobRef {
  return {provider: "platform.cad.v1", jobId: job.jobId, status: job.status, attempt: job.attempt, createdAt: job.createdAt, updatedAt: job.updatedAt,
    ...(job.cancellationRequestedAt ? {cancellationRequestedAt: job.cancellationRequestedAt} : {}),
    ...(job.cancellationCompletedAt ? {cancellationCompletedAt: job.cancellationCompletedAt} : {})};
}
