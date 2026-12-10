import { z } from "zod";
import {
  requestHttpUrlSchema,
  requestIdSchema,
  requestJsonObjectSchema,
  requestLongTextSchema,
  requestNonNegativeIntegerSchema,
  requestPositiveIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestStringListSchema,
  requestTextSchema
} from "../../http/request_schema.js";

const longTurnMemoryDocumentSchema = requestStrictObject({
  documentId: requestIdSchema.optional(),
  title: requestRequiredTextSchema,
  text: requestLongTextSchema,
  sourceUri: z.string().max(4_096).optional(),
  metadata: requestJsonObjectSchema.optional(),
  tags: requestStringListSchema.optional()
});

const longTurnMemoryChunkingShape = {
  chunkChars: requestPositiveIntegerSchema.optional(),
  overlapChars: requestNonNegativeIntegerSchema.optional(),
  maxChunksPerRun: requestPositiveIntegerSchema.optional(),
  embed: z.boolean().optional()
};

export const longTurnMemoryIngestRequestBodySchema = requestStrictObject({
  idempotencyKey: requestIdSchema.optional(),
  datasetId: requestIdSchema.optional(),
  collectionName: requestIdSchema.optional(),
  vectorNamespace: requestIdSchema.optional(),
  title: requestTextSchema.optional(),
  organizationId: requestIdSchema.optional(),
  spaceId: requestIdSchema.optional(),
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  indexId: requestIdSchema.optional(),
  scope: requestIdSchema.optional(),
  ...longTurnMemoryChunkingShape,
  embeddingEndpoint: requestHttpUrlSchema.optional(),
  embeddingModel: requestIdSchema.optional(),
  embeddingModelId: requestIdSchema.optional(),
  embeddingProvider: requestIdSchema.optional(),
  documents: z.array(longTurnMemoryDocumentSchema).min(1).max(10_000)
});

export const longTurnMemoryProjectFilesIngestRequestBodySchema = requestStrictObject({
  datasetId: requestIdSchema.optional(),
  collectionName: requestIdSchema.optional(),
  vectorNamespace: requestIdSchema.optional(),
  title: requestTextSchema.optional(),
  resourceTypes: requestStringListSchema.optional(),
  resourceIds: requestStringListSchema.optional(),
  files: z.array(requestStrictObject({
    resourceId: requestIdSchema,
    fileId: requestIdSchema
  })).max(10_000).optional(),
  limit: requestPositiveIntegerSchema.max(10_000).optional(),
  maxBytesPerFile: requestPositiveIntegerSchema.max(Number.MAX_SAFE_INTEGER).optional(),
  ...longTurnMemoryChunkingShape
});

export const longTurnMemoryIngestJobReplayRequestBodySchema = requestStrictObject({
  resetProgress: z.boolean().optional()
});
