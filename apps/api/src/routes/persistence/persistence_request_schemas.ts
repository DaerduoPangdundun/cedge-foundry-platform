import { z } from "zod";
import {
  requestIdSchema,
  requestLongTextSchema,
  requestPositiveIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestStringListSchema
} from "../../http/request_schema.js";

const materializationTriggerSchema = z.enum(["manual", "scheduled", "projection_lag", "retention", "api"]);
const materializationProjectionSchema = z.enum(["object-index", "workflow-lineage", "global-search", "resource-summary"]);
const materializationCommonShape = {
  namespace: requestIdSchema.optional(),
  priority: z.number().int().min(-2_147_483_648).max(2_147_483_647).optional(),
  trigger: materializationTriggerSchema.optional(),
  reason: requestLongTextSchema.optional()
};

export const projectionRebuildRequestBodySchema = requestStrictObject({
  ...materializationCommonShape,
  projectionId: materializationProjectionSchema,
  projectId: requestIdSchema.optional(),
  runtimeId: requestIdSchema.optional()
});

export const projectionCompactRequestBodySchema = requestStrictObject({
  ...materializationCommonShape,
  projectionId: materializationProjectionSchema,
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional()
});

export const projectResourceCompactionRequestBodySchema = requestStrictObject({
  ...materializationCommonShape,
  projectId: requestIdSchema,
  resourceId: requestIdSchema,
  resourceType: requestIdSchema.optional()
});

export const materializationWorkerRunRequestBodySchema = requestStrictObject({
  namespace: requestIdSchema.optional(),
  workerId: requestIdSchema.optional(),
  leaseMs: requestPositiveIntegerSchema.optional(),
  kinds: z.array(z.enum([
    "object_export", "object_index_rebuild", "object_index_compaction", "workflow_lineage_rebuild",
    "workflow_lineage_compaction", "global_search_rebuild", "global_search_compaction",
    "resource_summary_rebuild", "resource_summary_compaction", "project_resource_compaction",
    "project_resource_blob_cleanup"
  ])).max(11).optional(),
  projectId: requestIdSchema.optional()
});

export const materializationFailureReviewRequestBodySchema = requestStrictObject({
  namespace: requestIdSchema.optional(),
  jobId: requestIdSchema,
  action: z.enum(["claim", "resolve", "reopen"]),
  resolution: z.enum(["configuration_fixed", "not_actionable", "retry_scheduled", "superseded", "other"]).optional(),
  reason: requestLongTextSchema.optional()
});

const datasetKernelLimitsShape = {
  primitiveLimit: requestPositiveIntegerSchema.max(500).optional(),
  activeViewLimit: requestPositiveIntegerSchema.max(200).optional(),
  publishLimit: requestPositiveIntegerSchema.max(200).optional(),
  repairReceiptLimit: requestPositiveIntegerSchema.max(200).optional()
};

export const datasetKernelRepairDispatchRequestBodySchema = requestStrictObject({
  namespace: requestIdSchema.optional(),
  ...datasetKernelLimitsShape
});

export const datasetKernelRepairReviewLifecycleRequestBodySchema = requestStrictObject({
  namespace: requestIdSchema.optional(),
  reviewId: requestIdSchema,
  action: z.enum(["claim", "close", "reopen"]),
  reason: requestLongTextSchema.optional(),
  repairReceiptLimit: requestPositiveIntegerSchema.max(200).optional()
});

export const datasetKernelRepairReviewExternalReferenceRequestBodySchema = requestStrictObject({
  namespace: requestIdSchema.optional(),
  reviewId: requestIdSchema,
  externalSystem: requestRequiredTextSchema,
  externalReferenceKind: requestRequiredTextSchema,
  externalReferenceId: requestRequiredTextSchema,
  externalStatus: z.enum(["pending", "approved", "rejected"]),
  evidence: requestStringListSchema,
  repairReceiptLimit: requestPositiveIntegerSchema.max(200).optional()
});
