import { z } from "zod";
import {
  requestFiniteNumberSchema,
  requestIdSchema,
  requestJsonObjectSchema,
  requestLongTextSchema,
  requestPositiveIntegerSchema,
  requestStrictObject,
  requestTextSchema
} from "../../http/request_schema.js";

export const workshopDocumentSearchRequestBodySchema = requestStrictObject({
  ensureIndex: z.literal(true),
  query: requestLongTextSchema.optional(),
  limit: requestPositiveIntegerSchema.optional(),
  datasetId: requestIdSchema.optional(),
  indexId: requestIdSchema.optional(),
  collectionName: requestIdSchema.optional(),
  embeddingModelId: requestIdSchema.optional(),
  vector: z.array(requestFiniteNumberSchema).max(65_536).optional(),
  actor: requestIdSchema.optional()
});

export const workshopSharePolicyUpdateRequestBodySchema = requestStrictObject({
  mode: requestIdSchema.optional(),
  members: z.array(requestJsonObjectSchema).max(10_000).optional(),
  actor: requestIdSchema.optional()
});

export const workshopPublishedAppRollbackRequestBodySchema = requestStrictObject({
  version: requestPositiveIntegerSchema.optional(),
  notes: requestLongTextSchema.optional(),
  actor: requestIdSchema.optional()
});

export const workshopDraftSaveRequestBodySchema = requestStrictObject({
  appId: requestIdSchema.optional(),
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  resourceName: requestTextSchema.optional(),
  projectBinding: requestJsonObjectSchema.optional(),
  title: requestTextSchema.optional(),
  purpose: requestLongTextSchema.optional(),
  savedBy: requestIdSchema.optional(),
  draft: requestJsonObjectSchema.optional(),
  payload: requestJsonObjectSchema.optional()
});

export const workshopWidgetRunRequestBodySchema = requestStrictObject({
  widgetId: requestIdSchema.optional(),
  actionId: requestIdSchema.optional(),
  input: z.json().optional(),
  currentObject: requestJsonObjectSchema.optional(),
  actor: requestIdSchema.optional(),
  dryRun: z.boolean().optional(),
  mode: requestIdSchema.optional()
});
