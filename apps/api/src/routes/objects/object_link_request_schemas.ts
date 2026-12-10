import { z } from "zod";
import type { PlatformObjectFilterExpression } from "#shared/objects";
import {
  PLATFORM_OBJECT_LINK_AGGREGATION_MAX_OBJECT_IDS,
  validatePlatformObjectFilterExpression
} from "#shared/objects";
import type {
  PlatformObjectLinkAggregationRequest,
  PlatformObjectLinkTraversalRequest
} from "../../core/runtime/platform_runtime_services.js";
import { requestOptionalIdSchema, requestRequiredTextSchema, requestStrictObject } from "../../http/request_schema.js";

const objectLinkIdSchema = requestRequiredTextSchema.max(500);
const objectQueryScopeSchema = z.enum(["all", "global", "project"]);
const objectTraversalDirectionSchema = z.enum(["incoming", "outgoing"]).default("outgoing");
const objectFilterExpressionSchema = z.unknown().superRefine((value, context) => {
  const error = validatePlatformObjectFilterExpression(value);
  if (error) context.addIssue({ code: "custom", message: error });
}).transform((value) => value as PlatformObjectFilterExpression);
const projectContextShape = {
  projectId: requestOptionalIdSchema,
  resourceId: requestOptionalIdSchema,
  resourceType: requestOptionalIdSchema,
  scope: objectQueryScopeSchema.optional()
};

export const objectLinkTraversalRequestSchema = requestStrictObject({
  objectTypeId: objectLinkIdSchema,
  objectId: objectLinkIdSchema,
  linkTypeId: objectLinkIdSchema,
  direction: objectTraversalDirectionSchema,
  limit: z.number().int().positive().transform((value) => Math.min(100, value)).default(25),
  ...projectContextShape
}) satisfies z.ZodType<PlatformObjectLinkTraversalRequest>;

export const objectLinkAggregationRequestSchema = requestStrictObject({
  objectTypeId: objectLinkIdSchema,
  objectIds: z.array(objectLinkIdSchema)
    .min(1)
    .max(PLATFORM_OBJECT_LINK_AGGREGATION_MAX_OBJECT_IDS)
    .transform((values) => [...new Set(values)]),
  linkedObjectTypeId: objectLinkIdSchema,
  linkTypeId: objectLinkIdSchema,
  direction: objectTraversalDirectionSchema,
  filterExpression: objectFilterExpressionSchema.optional(),
  ...projectContextShape
}) satisfies z.ZodType<PlatformObjectLinkAggregationRequest>;
