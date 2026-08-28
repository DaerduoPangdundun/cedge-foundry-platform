import { createHash } from "node:crypto";
import type {
  DataConnectionDatasetKernelReadPlanDiagnostic,
  DataConnectionMirrorSchemaReviewDecisionRequest,
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirrorSchemaReviewResponse,
  DataConnectionMirrorSchemaReviewsResponse,
  DataConnectionSyncRunRecord,
  DataConnectionSyncScheduleRecord,
  DataConnectionSourceMirrorRunRecord
} from "#shared/data-connection";
import {
  persistenceNamespace
} from "../../core/persistence/platform_persistence_helpers.js";
import { platformDatasetKernelRepairReviewId } from "../../core/persistence/platform_dataset_kernel_repair_docket.js";
import {
  platformDatasetKernelRepairReviewExternalReferenceWriteOperation
} from "../../core/persistence/platform_dataset_kernel_repair_review_external_reference.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type {
  DataConnectionMirrorSchemaReviewFilters,
  DataConnectionMirrorSchemaReviewPage,
  DataConnectionMirrorSchemaReviewPageOptions,
  DataConnectionMirrorSchemaReviewSummary
} from "./data_connection_audit_persistence.js";
import {
  DATA_CONNECTION_AUDIT_AREA,
  DataConnectionAuditStoreError,
  writeDataConnectionAuditBatch
} from "./audit_store.js";

export interface DataConnectionMirrorSchemaReviewStore {
  writeKernelReadReview(
    input: DataConnectionMirrorSchemaReviewKernelReadInput
  ): Promise<DataConnectionMirrorSchemaReviewResponse | undefined>;
  listReviewsPage(options?: DataConnectionMirrorSchemaReviewPageOptions): Promise<DataConnectionMirrorSchemaReviewPage>;
  summarizeReviews(filters?: DataConnectionMirrorSchemaReviewFilters): Promise<DataConnectionMirrorSchemaReviewSummary>;
  getReview(
    reviewId: string,
    filters?: DataConnectionMirrorSchemaReviewFilters
  ): Promise<DataConnectionMirrorSchemaReviewRecord | undefined>;
  decideReview(
    reviewId: string,
    request: DataConnectionMirrorSchemaReviewDecisionRequest,
    filters?: DataConnectionMirrorSchemaReviewFilters
  ): Promise<DataConnectionMirrorSchemaReviewResponse | null>;
}

export interface DataConnectionMirrorSchemaReviewKernelReadInput extends PlatformTenantScope {
  kernelRead: DataConnectionDatasetKernelReadPlanDiagnostic;
  schedule: DataConnectionSyncScheduleRecord;
  run?: DataConnectionSyncRunRecord;
  mirrorId?: string;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
}

export interface DataConnectionMirrorSchemaReviewStoreOptions {
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
}

export function createDataConnectionMirrorSchemaReviewStore(
  options: DataConnectionMirrorSchemaReviewStoreOptions
): DataConnectionMirrorSchemaReviewStore {
  const storage = options.storage ?? {};
  return {
    writeKernelReadReview: (input) =>
      writeDataConnectionMirrorSchemaReviewFromKernelRead(input, storage, options.persistence),
    listReviewsPage: (pageOptions = {}) =>
      listStoredDataConnectionMirrorSchemaReviewsPage(storage, options.persistence, pageOptions),
    summarizeReviews: (filters = {}) =>
      summarizeStoredDataConnectionMirrorSchemaReviews(storage, options.persistence, filters),
    getReview: (reviewId, filters = {}) =>
      getStoredDataConnectionMirrorSchemaReview(reviewId, storage, options.persistence, filters),
    decideReview: (reviewId, request, filters = {}) =>
      decideDataConnectionMirrorSchemaReview(reviewId, request, storage, options.persistence, filters)
  };
}

export async function writeDataConnectionMirrorSchemaReviewFromKernelRead(
  input: DataConnectionMirrorSchemaReviewKernelReadInput,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined
): Promise<DataConnectionMirrorSchemaReviewResponse | undefined> {
  if (input.kernelRead.recommendedAction !== "repair_governance") return undefined;
  const persistenceService = requireDataConnectionAuditPersistence(persistence);
  const namespace = persistenceNamespace(storage.namespace);
  const review = dataConnectionMirrorSchemaReviewFromKernelRead(input);
  await writeDataConnectionAuditBatch({
    storage,
    persistence: persistenceService,
    errorContext: "Persist Data Connection DatasetKernel governance review",
    operations: [
      {
        kind: "data-connection.mirror-schema-review.upsert",
        namespace,
        ...dataConnectionMirrorSchemaReviewTenant(input),
        review
      },
      {
        kind: "event.append",
        event: {
          namespace,
          area: DATA_CONNECTION_AUDIT_AREA,
          eventType: "data_connection.dataset_kernel_governance_review.requested",
          recordId: review.reviewId,
          ...dataConnectionMirrorSchemaReviewTenant(input),
          payload: {
            reviewId: review.reviewId,
            mirrorId: review.mirrorId,
            runId: review.runId,
            projectId: review.projectId,
            resourceId: review.resourceId,
            resourceType: review.resourceType,
            sourceId: review.sourceId,
            datasetId: input.kernelRead.datasetId,
            governedStatus: input.kernelRead.status,
            recommendedAction: input.kernelRead.recommendedAction,
            datasetKernelRepairReviewId: review.datasetKernelRepairReviewId,
            planId: input.kernelRead.planId
          }
        }
      },
      ...dataConnectionDatasetKernelRepairReviewExternalReferenceOperations(review, namespace, input)
    ]
  });
  return dataConnectionMirrorSchemaReviewResponse(review);
}

export async function listStoredDataConnectionMirrorSchemaReviewsPage(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: DataConnectionMirrorSchemaReviewPageOptions
): Promise<DataConnectionMirrorSchemaReviewPage> {
  const dataConnectionAudit = requireDedicatedDataConnectionAuditPersistence(
    requireDataConnectionAuditPersistence(persistence)
  );
  return dataConnectionAudit.listMirrorSchemaReviewsPage(persistenceNamespace(storage.namespace), options);
}

export async function summarizeStoredDataConnectionMirrorSchemaReviews(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: DataConnectionMirrorSchemaReviewFilters
): Promise<DataConnectionMirrorSchemaReviewSummary> {
  const dataConnectionAudit = requireDedicatedDataConnectionAuditPersistence(
    requireDataConnectionAuditPersistence(persistence)
  );
  return dataConnectionAudit.summarizeMirrorSchemaReviews(persistenceNamespace(storage.namespace), filters);
}

export async function getStoredDataConnectionMirrorSchemaReview(
  reviewId: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: DataConnectionMirrorSchemaReviewFilters
): Promise<DataConnectionMirrorSchemaReviewRecord | undefined> {
  const dataConnectionAudit = requireDedicatedDataConnectionAuditPersistence(
    requireDataConnectionAuditPersistence(persistence)
  );
  return (await dataConnectionAudit.getMirrorSchemaReview(
    persistenceNamespace(storage.namespace),
    reviewId,
    filters
  )) ?? undefined;
}

export async function decideDataConnectionMirrorSchemaReview(
  reviewId: string,
  request: DataConnectionMirrorSchemaReviewDecisionRequest,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: DataConnectionMirrorSchemaReviewFilters = {}
): Promise<DataConnectionMirrorSchemaReviewResponse | null> {
  const persistenceService = requireDataConnectionAuditPersistence(persistence);
  const dataConnectionAudit = requireDedicatedDataConnectionAuditPersistence(persistenceService);
  const namespace = persistenceNamespace(storage.namespace);
  const existing = await dataConnectionAudit.getMirrorSchemaReview(namespace, reviewId, filters);
  if (!existing) return null;
  if (existing.status === "superseded") {
    throw new DataConnectionAuditStoreError(`Data Connection mirror schema review ${reviewId} has been superseded.`, 409);
  }
  const now = new Date().toISOString();
  const review: DataConnectionMirrorSchemaReviewRecord = {
    ...existing,
    status: request.decision,
    decidedAt: now,
    decidedBy: request.decidedBy?.trim() || filters.actor,
    ...(request.reason?.trim() ? { decisionReason: request.reason.trim() } : {})
  };
  await writeDataConnectionAuditBatch({
    storage,
    persistence: persistenceService,
    errorContext: "Persist Data Connection mirror schema review decision",
    operations: [
      {
        kind: "data-connection.mirror-schema-review.upsert",
        namespace,
        ...dataConnectionMirrorSchemaReviewTenant(filters),
        review
      },
      {
        kind: "event.append",
        event: {
          namespace,
          area: DATA_CONNECTION_AUDIT_AREA,
          eventType: "data_connection.source_mirror_schema_review.decided",
          recordId: review.reviewId,
          ...dataConnectionMirrorSchemaReviewTenant(filters),
          payload: {
            reviewId: review.reviewId,
            mirrorId: review.mirrorId,
            runId: review.runId,
            projectId: review.projectId,
            resourceId: review.resourceId,
            resourceType: review.resourceType,
            status: review.status,
            decidedAt: review.decidedAt,
            decidedBy: review.decidedBy,
            decisionReason: review.decisionReason,
            datasetKernelRepairReviewId: review.datasetKernelRepairReviewId,
            change: review.change
          }
        }
      },
      ...dataConnectionDatasetKernelRepairReviewExternalReferenceOperations(review, namespace, filters)
    ]
  });
  return dataConnectionMirrorSchemaReviewResponse(review);
}

export function dataConnectionMirrorSchemaReviewFromRun(
  run: DataConnectionSourceMirrorRunRecord
): DataConnectionMirrorSchemaReviewRecord | undefined {
  const governance = run.provenance.schemaGovernance;
  const change = governance?.change;
  if (!governance || !change || change.status !== "changed") return undefined;
  return {
    reviewId: `mirror-schema-review:${digest(`${run.mirrorId}:${change.previousFieldFingerprint ?? ""}:${governance.fieldFingerprint}`).slice(0, 32)}`,
    mirrorId: run.mirrorId,
    runId: run.runId,
    ...(run.projectId ? { projectId: run.projectId } : {}),
    ...(run.resourceId ? { resourceId: run.resourceId } : {}),
    ...(run.resourceType ? { resourceType: run.resourceType } : {}),
    sourceId: run.sourceId,
    sourceName: run.sourceName,
    ...(run.sourceInstanceId ? { sourceInstanceId: run.sourceInstanceId } : {}),
    ...(run.targetDatasetId ? { targetDatasetId: run.targetDatasetId } : {}),
    ...(run.targetObjectTypeId ? { targetObjectTypeId: run.targetObjectTypeId } : {}),
    ...(governance.schemaDigest ? { schemaDigest: governance.schemaDigest } : {}),
    ...(change.previousSchemaDigest ? { previousSchemaDigest: change.previousSchemaDigest } : {}),
    fieldFingerprint: governance.fieldFingerprint,
    ...(change.previousFieldFingerprint ? { previousFieldFingerprint: change.previousFieldFingerprint } : {}),
    change,
    status: "pending",
    requestedAt: change.changedAt,
    evidence: [...governance.evidence],
    ...(run.security ? { security: run.security } : {}),
    provenance: {
      provider: "source_mirror_schema_review",
      sourceSystem: run.provenance.sourceSystem,
      ...(run.provenance.registryVersion ? { registryVersion: run.provenance.registryVersion } : {})
    }
  };
}

export function dataConnectionMirrorSchemaReviewFromKernelRead(
  input: DataConnectionMirrorSchemaReviewKernelReadInput
): DataConnectionMirrorSchemaReviewRecord {
  const { kernelRead, schedule, run } = input;
  const now = kernelRead.generatedAt;
  const mirrorId = input.mirrorId ?? `source-mirror:${schedule.sourceId}`;
  const runId = run?.runId ?? `dataset-kernel-read:${schedule.scheduleId}`;
  const fieldFingerprint = `dataset-kernel:${kernelRead.datasetId}:${kernelRead.status}`;
  return {
    reviewId: `mirror-schema-review:dataset-kernel:${digest(`${mirrorId}:${kernelRead.planId}:${kernelRead.status}`).slice(0, 32)}`,
    mirrorId,
    runId,
    ...(run?.projectId ?? schedule.projectId ? { projectId: run?.projectId ?? schedule.projectId } : {}),
    ...(run?.resourceId ?? schedule.resourceId ? { resourceId: run?.resourceId ?? schedule.resourceId } : {}),
    ...(run?.resourceType ?? schedule.resourceType ? { resourceType: run?.resourceType ?? schedule.resourceType } : {}),
    sourceId: run?.sourceId ?? schedule.sourceId,
    sourceName: schedule.sourceName,
    targetDatasetId: input.targetDatasetId ?? kernelRead.datasetId,
    ...(input.targetObjectTypeId ? { targetObjectTypeId: input.targetObjectTypeId } : {}),
    ...(kernelRead.ledgerTransactionId ? {
      datasetKernelRepairReviewId: platformDatasetKernelRepairReviewId({
        ledgerTransactionId: kernelRead.ledgerTransactionId,
        action: "repair_governance"
      })
    } : {}),
    fieldFingerprint,
    change: {
      status: "changed",
      changedAt: now,
      addedFields: [],
      removedFields: [],
      changedFields: [`dataset-kernel:${kernelRead.status}`]
    },
    status: "pending",
    requestedAt: now,
    requestedBy: schedule.requestedBy,
    ...(run?.security ? { security: run.security } : {}),
    evidence: [
      `DatasetKernel read plan ${kernelRead.planId}`,
      `Dataset ${kernelRead.datasetId}`,
      `Governed status ${kernelRead.status}`,
      `Recommended action ${kernelRead.recommendedAction}`,
      ...(kernelRead.ledgerTransactionId ? [`Ledger ${kernelRead.ledgerTransactionId}`] : [])
    ],
    provenance: {
      provider: "dataset_kernel_read_plan",
      sourceSystem: "dataset-kernel"
    }
  };
}

export function dataConnectionMirrorSchemaReviewsResponse(
  reviews: DataConnectionMirrorSchemaReviewRecord[],
  page: DataConnectionMirrorSchemaReviewsResponse["page"],
  summary: DataConnectionMirrorSchemaReviewsResponse["summary"] = summarizeMirrorSchemaReviewRecords(reviews)
): DataConnectionMirrorSchemaReviewsResponse {
  return {
    ok: true,
    kind: "data_connection_mirror_schema_reviews",
    generatedAt: new Date().toISOString(),
    items: reviews,
    page: { limit: page.limit, nextCursor: page.nextCursor ?? null },
    summary
};
}

function summarizeMirrorSchemaReviewRecords(
  reviews: DataConnectionMirrorSchemaReviewRecord[]
): DataConnectionMirrorSchemaReviewsResponse["summary"] {
  return {
    total: reviews.length,
    pending: reviews.filter((review) => review.status === "pending").length,
    approved: reviews.filter((review) => review.status === "approved").length,
    rejected: reviews.filter((review) => review.status === "rejected").length,
    superseded: reviews.filter((review) => review.status === "superseded").length,
    changed: reviews.filter((review) => review.change.status === "changed").length,
    firstSeen: reviews.filter((review) => review.change.status === "first_seen").length
  };
}

export function dataConnectionMirrorSchemaReviewResponse(
  review: DataConnectionMirrorSchemaReviewRecord
): DataConnectionMirrorSchemaReviewResponse {
  return {
    ok: true,
    kind: "data_connection_mirror_schema_review",
    generatedAt: new Date().toISOString(),
    review
  };
}

function requireDataConnectionAuditPersistence(
  persistence: PlatformPersistenceService | undefined
): PlatformPersistenceService {
  if (!persistence) {
    throw new DataConnectionAuditStoreError("PostgreSQL persistence is required for Data Connection audit storage", 503);
  }
  return persistence;
}

function requireDedicatedDataConnectionAuditPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["dataConnectionAudit"]> {
  if (!persistence.dataConnectionAudit) {
    throw new DataConnectionAuditStoreError("PostgreSQL Data Connection audit persistence is required", 503);
  }
  return persistence.dataConnectionAudit;
}

function dataConnectionMirrorSchemaReviewTenant(input: PlatformTenantScope): PlatformTenantScope {
  return {
    ...(input.organizationId ? { organizationId: input.organizationId } : {}),
    ...(input.spaceId ? { spaceId: input.spaceId } : {})
  };
}

function dataConnectionDatasetKernelRepairReviewExternalReferenceOperations(
  review: DataConnectionMirrorSchemaReviewRecord,
  namespace: string,
  tenant: PlatformTenantScope
) {
  if (!review.datasetKernelRepairReviewId) return [];
  return [{
    ...platformDatasetKernelRepairReviewExternalReferenceWriteOperation({
      kind: "platform_dataset_kernel_repair_review_external_reference_record",
      reviewId: review.datasetKernelRepairReviewId,
      externalSystem: "data_connection",
      externalReferenceKind: "mirror_schema_review",
      externalReferenceId: review.reviewId,
      externalStatus: review.status,
      recordedAt: review.decidedAt ?? review.requestedAt,
      evidence: [
        `Data Connection mirror schema review ${review.reviewId}`,
        `Mirror ${review.mirrorId}`,
        `Status ${review.status}`
      ]
    }, {
      namespace,
      ...dataConnectionMirrorSchemaReviewTenant(tenant)
    })
  }];
}

function digest(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return createHash("sha256").update(text).digest("hex");
}
