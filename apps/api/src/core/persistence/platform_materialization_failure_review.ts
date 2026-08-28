import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformMaterializationJobRecord } from "./platform_materialization_persistence.js";
import type { PlatformPersistenceEvent, PlatformPersistenceRecord } from "./platform_persistence_primitives.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";

export const PLATFORM_MATERIALIZATION_FAILURE_REVIEW_AREA = "materializations";
export const PLATFORM_MATERIALIZATION_FAILURE_REVIEW_RECORD_TYPE =
  "platform_materialization.failure_review";
export const PLATFORM_MATERIALIZATION_FAILURE_REVIEW_EVENT_TYPE =
  "platform_materialization.failure_review.transition";

export type PlatformMaterializationFailureReviewAction = "claim" | "resolve" | "reopen";
export type PlatformMaterializationFailureReviewStatus = "open" | "claimed" | "resolved";
export type PlatformMaterializationFailureResolution =
  | "configuration_fixed"
  | "not_actionable"
  | "retry_scheduled"
  | "superseded"
  | "other";

export interface PlatformMaterializationFailureReviewState {
  kind: "platform_materialization_failure_review_state";
  jobId: string;
  materializationId: string;
  jobKind: PlatformMaterializationJobRecord["kind"];
  status: PlatformMaterializationFailureReviewStatus;
  revision: number;
  actor: string;
  updatedAt: string;
  claimedAt?: string;
  claimedBy?: string;
  resolvedAt?: string;
  resolvedBy?: string;
  resolution?: PlatformMaterializationFailureResolution;
  reason?: string;
}

export interface PlatformMaterializationFailureReviewTransitionInput extends PlatformTenantScope {
  namespace: string;
  job: PlatformMaterializationJobRecord;
  action: PlatformMaterializationFailureReviewAction;
  actor: string;
  recordedAt: string;
  resolution?: PlatformMaterializationFailureResolution;
  reason?: string;
}

export interface PlatformMaterializationFailureReviewTransitionResult {
  kind: "platform_materialization_failure_review_transition_result";
  action: PlatformMaterializationFailureReviewAction;
  previousStatus: PlatformMaterializationFailureReviewStatus;
  state: PlatformMaterializationFailureReviewState;
}

export class PlatformMaterializationFailureReviewTransitionError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
    this.name = "PlatformMaterializationFailureReviewTransitionError";
  }
}

export async function readPlatformMaterializationFailureReviewState(
  persistence: PlatformPersistenceService,
  namespace: string,
  jobId: string,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMaterializationFailureReviewState | null> {
  const record = await persistence.getRecord<PlatformMaterializationFailureReviewState>({
    namespace,
    area: PLATFORM_MATERIALIZATION_FAILURE_REVIEW_AREA,
    recordType: PLATFORM_MATERIALIZATION_FAILURE_REVIEW_RECORD_TYPE,
    recordId: jobId,
    ...tenant
  });
  return record?.payload ?? null;
}

export async function listPlatformMaterializationFailureReviewStates(
  persistence: PlatformPersistenceService,
  namespace: string,
  tenant: PlatformTenantScope & { limit?: number } = {}
): Promise<PlatformMaterializationFailureReviewState[]> {
  const records = await persistence.listRecords<PlatformMaterializationFailureReviewState>({
    namespace,
    area: PLATFORM_MATERIALIZATION_FAILURE_REVIEW_AREA,
    recordType: PLATFORM_MATERIALIZATION_FAILURE_REVIEW_RECORD_TYPE,
    limit: tenant.limit ?? 500,
    ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
    ...(tenant.spaceId ? { spaceId: tenant.spaceId } : {})
  });
  return records.map((record) => record.payload);
}

export async function transitionPlatformMaterializationFailureReview(
  persistence: PlatformPersistenceService,
  input: PlatformMaterializationFailureReviewTransitionInput
): Promise<PlatformMaterializationFailureReviewTransitionResult> {
  const task = async () => {
    const currentRecord = await persistence.getRecord<PlatformMaterializationFailureReviewState>({
      namespace: input.namespace,
      area: PLATFORM_MATERIALIZATION_FAILURE_REVIEW_AREA,
      recordType: PLATFORM_MATERIALIZATION_FAILURE_REVIEW_RECORD_TYPE,
      recordId: input.job.jobId,
      ...(input.organizationId ? { organizationId: input.organizationId } : {}),
      ...(input.spaceId ? { spaceId: input.spaceId } : {})
    });
    const current = currentRecord?.payload;
    const previousStatus = current?.status ?? "open";
    validateTransition(previousStatus, input);
    const state = nextFailureReviewState(current, input);
    const record = failureReviewRecord(state, currentRecord, input);
    const event = failureReviewEvent(previousStatus, state, input);
    await persistence.writeBatch([{
      kind: "record.upsert",
      record,
      ...(currentRecord ? {
        expected: {
          updatedAt: currentRecord.updatedAt,
          payloadStatus: previousStatus
        }
      } : {})
    }, {
      kind: "event.append",
      event
    }]);
    return {
      kind: "platform_materialization_failure_review_transition_result" as const,
      action: input.action,
      previousStatus,
      state
    };
  };
  if (!persistence.withAdvisoryLock) return task();
  return persistence.withAdvisoryLock(
    `materialization-failure-review:${input.organizationId ?? "platform"}:${input.spaceId ?? "platform-default"}:${input.namespace}:${input.job.jobId}`,
    task
  );
}

function validateTransition(
  status: PlatformMaterializationFailureReviewStatus,
  input: PlatformMaterializationFailureReviewTransitionInput
): void {
  if (input.job.status !== "failed") {
    throw new PlatformMaterializationFailureReviewTransitionError(
      "Only failed materialization jobs can enter failure review"
    );
  }
  if (input.action === "claim" && status !== "open") {
    throw new PlatformMaterializationFailureReviewTransitionError(
      `Materialization failure review must be open before claim; current status is ${status}`
    );
  }
  if (input.action === "resolve" && status !== "claimed") {
    throw new PlatformMaterializationFailureReviewTransitionError(
      `Materialization failure review must be claimed before resolve; current status is ${status}`
    );
  }
  if (input.action === "resolve" && !input.resolution) {
    throw new PlatformMaterializationFailureReviewTransitionError(
      "Materialization failure resolution is required when resolving",
      400
    );
  }
  if (input.action === "reopen" && status !== "resolved") {
    throw new PlatformMaterializationFailureReviewTransitionError(
      `Materialization failure review must be resolved before reopen; current status is ${status}`
    );
  }
}

function nextFailureReviewState(
  current: PlatformMaterializationFailureReviewState | undefined,
  input: PlatformMaterializationFailureReviewTransitionInput
): PlatformMaterializationFailureReviewState {
  const status: PlatformMaterializationFailureReviewStatus = input.action === "claim"
    ? "claimed"
    : input.action === "resolve"
      ? "resolved"
      : "open";
  return {
    kind: "platform_materialization_failure_review_state",
    jobId: input.job.jobId,
    materializationId: input.job.materializationId,
    jobKind: input.job.kind,
    status,
    revision: (current?.revision ?? 0) + 1,
    actor: input.actor,
    updatedAt: input.recordedAt,
    ...(input.action === "claim" ? {
      claimedAt: input.recordedAt,
      claimedBy: input.actor
    } : current?.claimedAt ? {
      claimedAt: current.claimedAt,
      ...(current.claimedBy ? { claimedBy: current.claimedBy } : {})
    } : {}),
    ...(input.action === "resolve" ? {
      resolvedAt: input.recordedAt,
      resolvedBy: input.actor,
      resolution: input.resolution
    } : {}),
    ...(input.reason ? { reason: input.reason } : {})
  };
}

function failureReviewRecord(
  state: PlatformMaterializationFailureReviewState,
  current: PlatformPersistenceRecord<PlatformMaterializationFailureReviewState> | null,
  input: PlatformMaterializationFailureReviewTransitionInput
): PlatformPersistenceRecord<PlatformMaterializationFailureReviewState> {
  return {
    namespace: input.namespace,
    area: PLATFORM_MATERIALIZATION_FAILURE_REVIEW_AREA,
    recordType: PLATFORM_MATERIALIZATION_FAILURE_REVIEW_RECORD_TYPE,
    recordId: state.jobId,
    payload: state,
    createdAt: current?.createdAt ?? input.recordedAt,
    updatedAt: input.recordedAt,
    ...(input.organizationId ? { organizationId: input.organizationId } : {}),
    ...(input.spaceId ? { spaceId: input.spaceId } : {})
  };
}

function failureReviewEvent(
  previousStatus: PlatformMaterializationFailureReviewStatus,
  state: PlatformMaterializationFailureReviewState,
  input: PlatformMaterializationFailureReviewTransitionInput
): PlatformPersistenceEvent {
  return {
    namespace: input.namespace,
    area: PLATFORM_MATERIALIZATION_FAILURE_REVIEW_AREA,
    eventType: PLATFORM_MATERIALIZATION_FAILURE_REVIEW_EVENT_TYPE,
    recordId: state.jobId,
    ...(input.organizationId ? { organizationId: input.organizationId } : {}),
    ...(input.spaceId ? { spaceId: input.spaceId } : {}),
    payload: {
      kind: "platform_materialization_failure_review_transition",
      jobId: state.jobId,
      materializationId: state.materializationId,
      jobKind: state.jobKind,
      action: input.action,
      previousStatus,
      status: state.status,
      revision: state.revision,
      actor: input.actor,
      recordedAt: input.recordedAt,
      ...(state.resolution ? { resolution: state.resolution } : {}),
      ...(state.reason ? { reason: state.reason } : {})
    }
  };
}
