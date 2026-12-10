import { z } from "zod";
import {
  requestIdSchema,
  requestIsoTimestampSchema,
  requestJsonObjectSchema,
  requestLongTextSchema,
  requestPositiveIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestStringListSchema,
  requestTextSchema
} from "../../http/request_schema.js";

const governedTaskRoutingSchema = requestStrictObject({
  projectId: requestIdSchema,
  resourceType: requestIdSchema,
  resourceId: requestIdSchema,
  providerBindingId: requestIdSchema.optional()
});

export const governedTaskEnqueueRequestBodySchema = requestStrictObject({
  taskId: requestIdSchema,
  idempotencyKey: requestIdSchema,
  approvalId: requestIdSchema,
  parameters: requestJsonObjectSchema.optional(),
  routing: governedTaskRoutingSchema.optional(),
  maxAttempts: requestPositiveIntegerSchema.optional()
});
export const governedTaskClaimRequestBodySchema = requestStrictObject({
  workerId: requestIdSchema,
  supportedTaskIds: requestStringListSchema.min(1),
  leaseMs: requestPositiveIntegerSchema.optional()
});
export const governedTaskWorkerLifecycleRequestBodySchema = requestStrictObject({
  desiredState: z.enum(["active", "draining", "disabled"]),
  reason: requestRequiredTextSchema,
  routingBindings: z.array(governedTaskRoutingSchema.extend({ taskId: requestIdSchema })).max(10_000).optional()
});
export const governedTaskWorkerHeartbeatRequestBodySchema = requestStrictObject({
  workerId: requestIdSchema,
  supportedTaskIds: requestStringListSchema,
  startedAt: requestIsoTimestampSchema,
  offlineAfterMs: requestPositiveIntegerSchema.optional(),
  version: requestTextSchema.optional(),
  hostname: requestTextSchema.optional(),
  processId: requestPositiveIntegerSchema.optional()
});
export const governedTaskHeartbeatRequestBodySchema = requestStrictObject({
  workerId: requestIdSchema,
  leaseToken: requestIdSchema,
  leaseMs: requestPositiveIntegerSchema.optional()
});
export const governedTaskCompleteRequestBodySchema = requestStrictObject({
  workerId: requestIdSchema,
  leaseToken: requestIdSchema,
  status: z.enum(["succeeded", "failed", "cancelled"]),
  retryable: z.boolean().optional(),
  exitCode: z.number().int().min(-2_147_483_648).max(2_147_483_647).optional(),
  summary: requestLongTextSchema.optional(),
  artifactRefs: requestStringListSchema.optional(),
  result: requestJsonObjectSchema.optional(),
  error: requestLongTextSchema.optional()
});
export const governedTaskReasonRequestBodySchema = requestStrictObject({ reason: requestRequiredTextSchema });
