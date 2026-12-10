import { z } from "zod";
import {
  requestIdSchema,
  requestIsoTimestampSchema,
  requestJsonObjectSchema,
  requestLongTextSchema,
  requestPositiveIntegerSchema,
  requestStrictObject,
  requestStringListSchema,
  requestTextSchema
} from "../../http/request_schema.js";

export const pipelineGraphRequestBodySchema = requestStrictObject({
  query: requestLongTextSchema.optional(),
  joins: z.array(requestJsonObjectSchema).max(10_000).optional(),
  unions: z.array(requestJsonObjectSchema).max(10_000).optional(),
  trainedModels: z.array(requestJsonObjectSchema).max(10_000).optional(),
  dataConnectionInputs: z.array(requestJsonObjectSchema).max(10_000).optional(),
  limit: requestPositiveIntegerSchema.optional()
});

export const pipelinePreviewRequestBodySchema = requestStrictObject({
  nodeKind: z.enum(["source", "sync", "output", "join", "union", "trainedModel", "pythonFunction"]),
  sourceId: requestIdSchema.optional(),
  syncId: requestIdSchema.optional(),
  target: requestTextSchema.optional(),
  fieldNames: requestStringListSchema.optional(),
  limit: requestPositiveIntegerSchema.optional(),
  samplingStrategy: requestTextSchema.optional(),
  syncReadMode: z.enum(["snapshot", "incremental"]).optional(),
  join: requestJsonObjectSchema.optional(),
  union: requestJsonObjectSchema.optional(),
  trainedModel: requestJsonObjectSchema.optional(),
  pythonFunction: requestJsonObjectSchema.optional()
});

export const pipelineBuildScheduleMutationRequestBodySchema = requestStrictObject({
  operation: z.enum(["create", "update", "delete"]),
  targetOutputId: requestIdSchema.optional(),
  enabled: z.boolean().optional(),
  trigger: requestJsonObjectSchema.optional(),
  scheduleId: requestIdSchema.optional(),
  expectedUpdatedAt: requestIsoTimestampSchema.optional()
});

export const pipelineVersionControlMutationRequestBodySchema = requestStrictObject({
  operation: requestIdSchema,
  name: requestIdSchema.optional(),
  globalBranchName: requestIdSchema.optional(),
  fromBranch: requestIdSchema.optional(),
  fromRevisionId: requestIdSchema.optional(),
  branchName: requestIdSchema.optional(),
  expectedHeadRevisionId: requestIdSchema.optional(),
  workspace: requestJsonObjectSchema.optional(),
  title: requestTextSchema.optional(),
  description: requestLongTextSchema.optional(),
  sourceBranch: requestIdSchema.optional(),
  targetBranch: requestIdSchema.optional(),
  proposalId: requestIdSchema.optional(),
  protectedBranches: requestStringListSchema.optional(),
  fallbackBranches: z.array(requestJsonObjectSchema).max(10_000).optional(),
  approvalRequired: z.boolean().optional(),
  proposalTemplate: requestLongTextSchema.optional()
});

export const pipelineWorkspaceSaveRequestBodySchema = requestStrictObject({
  expectedResourceUpdatedAt: requestIsoTimestampSchema.optional(),
  workspace: requestJsonObjectSchema,
  savedBy: requestIdSchema.optional()
});

export const pipelineMappingBlueprintMaterializeRequestBodySchema = requestStrictObject({
  draftId: requestIdSchema,
  materializedBy: requestIdSchema.optional()
});

const pipelineEventReplayDeclarationSchema = requestStrictObject({
  mode: z.enum(["append_events", "change_log"]),
  payloadMode: z.enum(["full_object_state", "domain_event"]),
  eventTimeColumnKey: requestIdSchema,
  completenessWatermarkColumnKey: requestIdSchema,
  objectIdentityColumnKeys: requestStringListSchema.min(1),
  sequenceColumnKey: requestIdSchema.optional(),
  operationColumnKey: requestIdSchema.optional(),
  allowedUse: z.enum(["operational_replay", "analytics_only", "prohibited"]),
  sourceContract: requestJsonObjectSchema
});

export const pipelineEventReplaySourceOnboardRequestBodySchema = requestStrictObject({
  action: z.enum(["onboard", "renew", "supersede", "revoke"]).optional(),
  approvalId: requestIdSchema.optional(),
  outputId: requestIdSchema,
  expectedOutputCreatedAt: requestIsoTimestampSchema,
  declaration: pipelineEventReplayDeclarationSchema,
  registeredBy: requestIdSchema.optional()
});
export const pipelineEventReplaySourceApprovalRequestBodySchema = requestStrictObject({
  action: z.enum(["onboard", "renew", "supersede", "revoke"]),
  outputId: requestIdSchema,
  expectedOutputCreatedAt: requestIsoTimestampSchema,
  declaration: pipelineEventReplayDeclarationSchema,
  requestedBy: requestIdSchema.optional()
});

export const pipelineWorkspaceDeployRequestBodySchema = requestStrictObject({
  deploymentRequestId: z.string().uuid().optional(),
  expectedResourceUpdatedAt: requestIsoTimestampSchema.optional(),
  expectedBranchHeadRevisionId: requestIdSchema.optional(),
  branchName: requestIdSchema.optional(),
  workspace: requestJsonObjectSchema.optional(),
  deployedBy: requestIdSchema.optional(),
  scope: requestJsonObjectSchema.optional()
});
