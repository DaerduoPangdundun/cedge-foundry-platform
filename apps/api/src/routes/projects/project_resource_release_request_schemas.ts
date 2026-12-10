import { z } from "zod";
import {
  requestIdSchema,
  requestLongTextSchema,
  requestStrictObject,
  requestStringListSchema,
  requestTextSchema
} from "../../http/request_schema.js";

export const projectResourceReleaseValidationRequestBodySchema = requestStrictObject({
  resourceIds: requestStringListSchema.optional(),
  actor: requestIdSchema.optional()
});

export const projectResourceReleaseCreateRequestBodySchema = projectResourceReleaseValidationRequestBodySchema.extend({
  title: requestTextSchema.optional(),
  summary: requestLongTextSchema.optional(),
  notes: z.array(requestLongTextSchema).max(10_000).optional()
});

export const projectResourceReleasePublishRequestBodySchema = requestStrictObject({
  actor: requestIdSchema.optional()
});

export const projectResourceReleaseRollbackRequestBodySchema = requestStrictObject({
  actor: requestIdSchema.optional(),
  reason: requestLongTextSchema.optional(),
  title: requestTextSchema.optional(),
  summary: requestLongTextSchema.optional()
});
