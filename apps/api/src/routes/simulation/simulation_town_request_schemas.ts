import { z } from "zod";
import {
  requestIdSchema,
  requestIsoTimestampSchema,
  requestJsonObjectSchema,
  requestLongTextSchema,
  requestNonNegativeIntegerSchema,
  requestPositiveIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestStringListSchema
} from "../../http/request_schema.js";

const simulationProjectScopeShape = {
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  organizationId: requestIdSchema.optional(),
  spaceId: requestIdSchema.optional()
};

export const simulationTownDraftPreviewRequestBodySchema = requestStrictObject({
  ...simulationProjectScopeShape,
  ontologyVersion: requestIdSchema.optional(),
  savedObjectSetId: requestIdSchema.optional(),
  sourceSavedObjectSetId: requestIdSchema.optional()
});

export const simulationTownBootstrapRequestBodySchema = requestStrictObject({
  ...simulationProjectScopeShape,
  ontologyVersion: requestIdSchema.optional(),
  requireReady: z.boolean().optional(),
  runId: requestIdSchema.optional(),
  savedObjectSetId: requestIdSchema.optional(),
  scenarioId: requestIdSchema.optional(),
  snapshotId: requestIdSchema.optional(),
  sourceSavedObjectSetId: requestIdSchema.optional()
});

export const simulationScenarioCreateRequestBodySchema = requestStrictObject({
  ...simulationProjectScopeShape,
  scenarioId: requestIdSchema.optional(),
  name: requestRequiredTextSchema,
  description: requestLongTextSchema.optional(),
  profile: requestIdSchema.optional(),
  savedObjectSetId: requestIdSchema.optional(),
  ontologyVersion: requestIdSchema.optional(),
  rulePackId: requestIdSchema.optional(),
  allowedActionTypeIds: requestStringListSchema.optional(),
  parameters: requestJsonObjectSchema.optional(),
  createdBy: requestIdSchema.optional()
});

export const simulationRunCreateRequestBodySchema = requestStrictObject({
  ...simulationProjectScopeShape,
  runId: requestIdSchema.optional(),
  clockMode: z.enum(["manual", "batch", "scheduled"]).optional(),
  tickIntervalMs: requestPositiveIntegerSchema.optional(),
  snapshot: requestStrictObject({
    snapshotId: requestIdSchema.optional(),
    sourceSavedObjectSetId: requestIdSchema.optional(),
    objectCount: requestNonNegativeIntegerSchema.optional(),
    linkCount: requestNonNegativeIntegerSchema.optional(),
    ontologyVersion: requestIdSchema.optional(),
    frozenAt: requestIsoTimestampSchema.optional()
  }).optional(),
  parameters: requestJsonObjectSchema.optional(),
  createdBy: requestIdSchema.optional()
});

export const simulationTickAdvanceRequestBodySchema = requestStrictObject({
  tickIndex: requestNonNegativeIntegerSchema.optional(),
  simTime: requestIsoTimestampSchema.optional(),
  actor: requestIdSchema.optional(),
  intents: z.array(requestJsonObjectSchema).max(100_000).optional(),
  events: z.array(requestJsonObjectSchema).max(100_000).optional(),
  metrics: z.array(requestJsonObjectSchema).max(100_000).optional(),
  statePatches: z.array(requestJsonObjectSchema).max(100_000).optional()
});

export const simulationWorkerJobEnqueueRequestBodySchema = requestStrictObject({
  inputHash: requestIdSchema.optional(),
  jobId: requestIdSchema.optional(),
  maxAttempts: requestPositiveIntegerSchema.optional(),
  rulePackId: requestIdSchema.optional(),
  tickIndex: requestPositiveIntegerSchema.optional()
});
