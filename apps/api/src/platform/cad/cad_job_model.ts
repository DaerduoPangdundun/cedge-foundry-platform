import type {PlatformOperationIdentity, PlatformOperationSurface} from "#shared/platform-operations";
import type {NativeOperationCredentialAdmission, NativeOperationCredentialBinding} from "../operations/platform_operation_native_credential.js";
import type {CadJobAction, CadJobStatus, CadSourcePin, CadJobSummary,CadSceneReceipt} from "./cad_contract.js";
import {validCadSceneReceipt} from "./cad_scene_receipt.js";
import {CadError} from "./cad_source.js";
import {isCadQuantityResultMediaType} from "./cad_quantity_export_contract.js";
import {cadQuantityLedgerInventorySchema,type CadQuantityLedgerInventory} from "./cad_quantity_inventory.js";
import {cadTakeoffDeliverySchema,isCadTakeoffJob,isPrivateCadQuantityArtifact,type CadTakeoffDelivery} from "./cad_takeoff_delivery_contract.js";
import {cadTakeoffReviewStateSchema,type CadTakeoffReviewState} from "./cad_takeoff_review_state.js";
export const CAD_JOB_KIND = "platform.cad.job", CAD_JOB_PROVIDER = "platform.cad.v1";
type CadCheckpointStatus=CadJobStatus|"reviewing";
export const CAD_JOB_STATUSES: CadCheckpointStatus[] = ["queued", "running", "cancel_requested", "canceled", "completed", "failed", "interrupted", "reviewing"];
export type CadStableOperation = Omit<PlatformOperationIdentity, "generation">;
export interface CadJobCheckpoint {
  version: "cad-job-v1"|"cad-job-v2"; jobId: string; organizationId: string; spaceId: string; projectId: string; resourceId: string; actor: string;
  source: CadSourcePin; action: CadJobAction; table?: string; allowPartialDisplay?: boolean;
  submissionOperation?:CadStableOperation; operation: CadStableOperation; surface: PlatformOperationSurface; binding: NativeOperationCredentialBinding; admission: NativeOperationCredentialAdmission;
  idempotencyKey: string; requestDigest: string; status: CadCheckpointStatus; phase: "admitted" | "source_loading" | "engine_running" | "storing" | "reviewing" | "terminal";
  attempt: number; createdAt: string; updatedAt: string; startedAt?: string; finishedAt?: string;
  lease?: {token: string; workerId: string; until: string}; cancellationRequestedAt?: string; cancellationCompletedAt?: string;
  engineStopConfirmed: boolean; canRetry: boolean; failure?: {code: string};
  result?: {blobRef: string; sha256: string; sizeBytes: number; mediaType: string;scene?:CadSceneReceipt};
  takeoffDelivery?:CadTakeoffDelivery;
  takeoffReview?:CadTakeoffReviewState;
  quantityLedgerInventory?:CadQuantityLedgerInventory;
}
export function cadCheckpoint(value: unknown): CadJobCheckpoint {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const job = value as CadJobCheckpoint;
  const allowed = new Set(["version","jobId","organizationId","spaceId","projectId","resourceId","actor","source","action","table","allowPartialDisplay","operation","submissionOperation","surface","binding","admission","idempotencyKey","requestDigest","status","phase","attempt","createdAt","updatedAt","startedAt","finishedAt","lease","cancellationRequestedAt","cancellationCompletedAt","engineStopConfirmed","canRetry","failure","result","takeoffDelivery","takeoffReview","quantityLedgerInventory"]);
  const id = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 512 && !/[\u0000-\u001f\u007f]/u.test(value);
  const date = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));
  if (Object.keys(job).some(key => !allowed.has(key)) || !["cad-job-v1","cad-job-v2"].includes(job.version) || !CAD_JOB_STATUSES.includes(job.status)
    || !["inspect","table_snapshot","scene","quantity_export"].includes(job.action) || !["admitted","source_loading","engine_running","storing","reviewing","terminal"].includes(job.phase)
    || ![job.jobId,job.organizationId,job.spaceId,job.projectId,job.resourceId,job.actor,job.idempotencyKey].every(id)
    || !/^[a-f0-9]{64}$/u.test(job.requestDigest) || !Number.isSafeInteger(job.attempt) || job.attempt < 1 || job.attempt > 5
    || !date(job.createdAt) || !date(job.updatedAt) || typeof job.engineStopConfirmed !== "boolean" || typeof job.canRetry !== "boolean"
    || !job.source || job.source.organizationId !== job.organizationId || job.source.spaceId !== job.spaceId || job.source.projectId !== job.projectId
    || job.source.resourceId !== job.resourceId || job.source.resourceType !== "upload-files" || !/^[a-f0-9]{64}$/u.test(job.source.sourceSha256)
    || !/^[a-f0-9]{64}$/u.test(job.source.catalogSha256) || !/^[a-f0-9]{64}$/u.test(job.source.unitPolicySha256)
    || job.version === "cad-job-v2" && (!job.submissionOperation || job.submissionOperation.apiName!=="platform.cad.jobs.execute.v1")
    || !job.operation || !id(job.operation.apiName) || !job.binding || job.binding.projectId !== job.projectId || job.binding.domain !== "cad"
    || !job.admission || job.admission.actor !== job.actor || job.admission.projectId !== job.projectId) throw invalid();
  const exactKeys = (value: unknown, allowed: readonly string[]) => value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).every(key => allowed.includes(key));
  const sourceKeys = ["organizationId","spaceId","projectId","resourceId","resourceType","fileId","fileName","sourceSha256","sizeBytes","catalogSha256","unitPolicySha256","engine"];
  if (!exactKeys(job.source, sourceKeys) || !id(job.source.fileId) || !id(job.source.fileName)
    || !Number.isSafeInteger(job.source.sizeBytes) || job.source.sizeBytes < 1 || job.source.sizeBytes > 200 * 1024 * 1024
    || !exactKeys(job.source.engine, ["provider","revision"]) || !/^[a-z][a-z0-9.-]{0,127}$/u.test(job.source.engine.provider)
    || !/^[a-f0-9]{64}$/u.test(job.source.engine.revision) || !["http","mcp"].includes(job.surface)
    || job.table !== undefined && (typeof job.table !== "string" || job.table.length > 256)
    || job.allowPartialDisplay !== undefined && typeof job.allowPartialDisplay !== "boolean"
    || job.lease && (!exactKeys(job.lease, ["token","workerId","until"]) || !id(job.lease.token) || !id(job.lease.workerId) || !date(job.lease.until))
    || job.failure && (!exactKeys(job.failure, ["code"]) || !/^[a-z][a-z0-9_]{0,127}$/u.test(job.failure.code))
    || [job.startedAt,job.finishedAt,job.cancellationRequestedAt,job.cancellationCompletedAt].some(value => value !== undefined && !date(value))
    || job.result && (!exactKeys(job.result, ["blobRef","sha256","sizeBytes","mediaType","scene"]) || !id(job.result.blobRef)
      || !/^[a-f0-9]{64}$/u.test(job.result.sha256) || !Number.isSafeInteger(job.result.sizeBytes) || job.result.sizeBytes < 0 || job.result.sizeBytes > cadJobResultLimit(job.action)
      || !(job.action==='quantity_export'?isCadQuantityResultMediaType(job.result.mediaType):["application/json","application/gzip"].includes(job.result.mediaType))
      || job.result.scene!==undefined&&(job.action!=="scene"||job.result.mediaType!=="application/gzip"||!validCadSceneReceipt(job.result.scene)))
    || job.status === "completed" && (!job.result || job.phase !== "terminal" || job.lease || !job.engineStopConfirmed)
    || (job.status==="reviewing")!==(job.phase==="reviewing")
    || job.status==="reviewing" && (!job.takeoffReview||!job.takeoffDelivery||!job.result||job.lease||job.finishedAt||!job.engineStopConfirmed)
    || job.takeoffReview!==undefined && (!isCadTakeoffJob(job)||!["reviewing","completed","canceled","failed"].includes(job.status)||!cadTakeoffReviewStateSchema.safeParse(job.takeoffReview).success)
    || job.takeoffDelivery!==undefined && (!isCadTakeoffJob(job)||!["reviewing","completed"].includes(job.status)||!cadTakeoffDeliverySchema.safeParse(job.takeoffDelivery).success)
    || job.quantityLedgerInventory!==undefined && (job.action!=="quantity_export"||!["reviewing","completed"].includes(job.status)||
      !cadQuantityLedgerInventorySchema.safeParse(job.quantityLedgerInventory).success)
    || ["canceled","failed","interrupted"].includes(job.status) && (job.phase !== "terminal" || job.lease)
    || ["running","cancel_requested"].includes(job.status) && !job.lease) throw invalid();
  return job;
}
const invalid = () => new CadError("cad_job_invalid", "Native CAD job state is invalid.", 409);
export const cadJobResultLimit=(action:CadJobCheckpoint['action'])=>(action==='quantity_export'?128:64)*1024*1024;
export function cadJobSummary(job: CadJobCheckpoint, revision: number): CadJobSummary {
  const result=isPrivateCadQuantityArtifact(job)?(job.status==="completed"?job.takeoffDelivery:undefined):job.result;
  return {jobId: job.jobId, status: job.status==="reviewing"?"running":job.status, attempt: job.attempt, revision, createdAt: job.createdAt, updatedAt: job.updatedAt,
    action: job.action, source: structuredClone(job.source), canCancel: ["queued","running","cancel_requested","reviewing"].includes(job.status),
    canRetry: job.status === "failed" && job.canRetry && job.attempt < 5, engineStopConfirmed: job.engineStopConfirmed,
    ...(job.cancellationRequestedAt ? {cancellationRequestedAt: job.cancellationRequestedAt} : {}),
    ...(job.cancellationCompletedAt ? {cancellationCompletedAt: job.cancellationCompletedAt} : {}),
    ...(job.finishedAt?{finishedAt:job.finishedAt}:{}),
    ...(job.failure ? {failure: {...job.failure}} : {}), ...(result ? {result: {sha256: result.sha256, sizeBytes: result.sizeBytes, mediaType: result.mediaType,...(!isPrivateCadQuantityArtifact(job)&&job.result?.scene?{scene:structuredClone(job.result.scene)}:{})}} : {})};
}
