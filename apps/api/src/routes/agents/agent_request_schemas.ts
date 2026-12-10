import { z } from "zod";
import {
  requestFiniteNumberSchema,
  requestIdSchema,
  requestIsoTimestampSchema,
  requestLongTextSchema,
  requestNonNegativeIntegerSchema,
  requestPositiveIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestStringListSchema,
  requestTextSchema
} from "../../http/request_schema.js";

export const agentProjectBindingSchema = requestStrictObject({
  projectId: requestIdSchema,
  resourceId: requestIdSchema,
  resourceType: z.literal("runtime-agent")
});

export const agentRequestBodyScopeShape = {
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: z.literal("runtime-agent").optional(),
  projectBinding: agentProjectBindingSchema.optional(),
  organizationId: requestIdSchema.optional(),
  spaceId: requestIdSchema.optional()
};

export const agentRuntimeBudgetSchema = requestStrictObject({
  maxModelTurns: requestPositiveIntegerSchema.optional(),
  maxProviderCalls: requestPositiveIntegerSchema.optional(),
  maxToolCalls: requestPositiveIntegerSchema.optional(),
  maxWallClockMs: requestPositiveIntegerSchema.optional(),
  maxInputTokens: requestPositiveIntegerSchema.optional(),
  maxOutputTokens: requestPositiveIntegerSchema.optional(),
  maxTotalTokens: requestPositiveIntegerSchema.optional(),
  maxEstimatedCostUsd: requestFiniteNumberSchema.nonnegative().optional()
});

const agentSecretActorSchema = requestStrictObject({
  userId: requestIdSchema.optional(),
  username: requestIdSchema.optional(),
  displayName: requestTextSchema.optional(),
  organizationId: requestIdSchema.optional(),
  spaceId: requestIdSchema.optional(),
  teamId: requestIdSchema.optional(),
  teamIds: requestStringListSchema.optional()
});

const agentChatContentPartSchema = z.discriminatedUnion("type", [
  requestStrictObject({ type: z.literal("text"), text: requestLongTextSchema }),
  requestStrictObject({
    type: z.literal("image_url"),
    image_url: requestStrictObject({
      url: z.string().min(1).max(4_194_304),
      detail: z.enum(["auto", "low", "high"]).optional()
    })
  }),
  requestStrictObject({
    type: z.literal("input_audio"),
    input_audio: requestStrictObject({ data: z.string().min(1).max(16_777_216), format: requestIdSchema })
  }),
  requestStrictObject({ type: z.literal("audio_url"), audio_url: requestStrictObject({ url: z.string().min(1).max(4_194_304) }) }),
  requestStrictObject({ type: z.literal("video_url"), video_url: requestStrictObject({ url: z.string().min(1).max(4_194_304) }) })
]);

const agentParameterInputSchema = z.discriminatedUnion("type", [
  requestStrictObject({ type: z.literal("string"), value: requestLongTextSchema }),
  requestStrictObject({
    type: z.literal("objectSet"),
    ontology: requestIdSchema,
    objectSet: z.record(z.string(), z.json())
  })
]);

const agentRetrievalContextSchema = requestStrictObject({
  contextId: requestIdSchema,
  sourceType: z.enum(["long_turn_memory", "ontology", "function"]),
  title: requestRequiredTextSchema,
  functionId: requestIdSchema.optional(),
  applicationVariableIds: requestStringListSchema.optional(),
  mode: z.enum(["full_text", "relevant_chunks"]).optional(),
  ontologyInputMode: z.enum(["static", "variable"]).optional(),
  ontologyRetrievalMode: z.enum(["fixed", "semantic"]).optional(),
  objectTypeId: requestIdSchema.optional(),
  inputVariableId: requestIdSchema.optional(),
  propertyIds: requestStringListSchema.optional(),
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  datasetId: requestIdSchema.optional(),
  collectionName: requestIdSchema.optional(),
  vectorNamespace: requestIdSchema.optional(),
  indexId: requestIdSchema.optional(),
  limit: requestPositiveIntegerSchema.optional(),
  scoreThreshold: requestFiniteNumberSchema.min(-1).max(1).optional(),
  maxContextChars: requestPositiveIntegerSchema.optional()
});

const parameterInputsSchema = z.record(z.string(), agentParameterInputSchema).refine(
  (value) => Object.keys(value).length <= 10_000,
  "too many parameter inputs"
);

export const agentRunRequestBodySchema = requestStrictObject({
  ...agentRequestBodyScopeShape,
  maxAnswerWords: z.number().int().min(1).max(10000).optional(),
  requiredToolResults: z.array(z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,127}$/)).max(8)
    .refine(names => new Set(names).size === names.length, "requiredToolResults must be distinct").optional(),
  input: requestLongTextSchema.optional(),
  conversationId: requestIdSchema.optional(),
  contentParts: z.array(agentChatContentPartSchema).max(1_000).optional(),
  speech: requestStrictObject({
    modelId: requestIdSchema.optional(),
    voice: requestTextSchema.optional(),
    responseFormat: z.enum(["mp3", "opus", "aac", "flac", "wav", "pcm"]).optional(),
    speed: requestFiniteNumberSchema.min(0.25).max(4).optional()
  }).optional(),
  interactionMode: z.enum(["text", "voice"]).optional(),
  actor: requestIdSchema.optional(),
  credentialActor: agentSecretActorSchema.optional(),
  parameterInputs: parameterInputsSchema.optional(),
  variables: z.record(z.string(), z.json()).optional(),
  dryRun: z.boolean().optional(),
  runtimeBudget: agentRuntimeBudgetSchema.optional(),
  conversationHistory: z.array(requestStrictObject({
    input: requestLongTextSchema,
    answer: requestLongTextSchema
  })).max(10_000).optional(),
  sessionId: requestIdSchema.optional(),
  runtimeRetrievalContexts: z.array(agentRetrievalContextSchema).max(10_000).optional(),
  runtimeRetrievalMode: z.enum(["append", "replace"]).optional(),
  runtimeInstructionMode: z.enum(["default", "session_ephemeral"]).optional(),
  runtimeSessionContext: requestLongTextSchema.optional(),
  disabledRuntimeToolNames: requestStringListSchema.optional(),
  ignorePublishedKnowledgeSources: z.boolean().optional(),
  ignorePublishedVariables: z.boolean().optional()
});

export const agentRunJobEnqueueRequestBodySchema = agentRunRequestBodySchema.extend({
  idempotencyKey: z.string().min(1).max(200).refine(value => value.trim() === value && value.trim().length > 0,
    "idempotency key must not contain surrounding whitespace").optional(),
  priority: requestNonNegativeIntegerSchema.max(100).optional(),
  maxAttempts: requestPositiveIntegerSchema.max(100).optional()
});

export const agentRunFeedbackRequestBodySchema = requestStrictObject({
  ...agentRequestBodyScopeShape,
  rating: z.enum(["helpful", "unhelpful"]),
  comment: requestLongTextSchema.optional(),
  actor: requestIdSchema.optional()
});

const agentJsonObjectSchema = z.record(z.string(), z.json());
const agentJsonObjectListSchema = z.array(agentJsonObjectSchema).max(10_000);
const agentOptionalModelSelectionSchema = z.union([requestIdSchema, z.literal("")]);

export const agentCreateRequestBodySchema = requestStrictObject({
  organizationId: requestIdSchema.optional(),
  spaceId: requestIdSchema.optional(),
  name: requestTextSchema.optional(),
  description: requestLongTextSchema.optional(),
  agentType: requestIdSchema.optional(),
  projectId: requestIdSchema.optional(),
  locationPath: requestTextSchema.optional(),
  model: requestIdSchema.optional(),
  executionMode: requestIdSchema.optional(),
  outputContract: agentJsonObjectSchema.nullable().optional(),
  speechModel: agentOptionalModelSelectionSchema.optional(),
  instructions: requestLongTextSchema.optional(),
  toolBindings: agentJsonObjectListSchema.optional(),
  actor: requestIdSchema.optional(),
  publishSettings: agentJsonObjectSchema.optional()
});

export const agentDraftUpdateRequestBodySchema = requestStrictObject({
  ...agentRequestBodyScopeShape,
  name: requestTextSchema.optional(),
  description: requestLongTextSchema.optional(),
  locationPath: requestTextSchema.optional(),
  actor: requestIdSchema.optional(),
  model: requestIdSchema.optional(),
  executionMode: requestIdSchema.optional(),
  outputContract: agentJsonObjectSchema.nullable().optional(),
  speechModel: agentOptionalModelSelectionSchema.optional(),
  temperature: requestFiniteNumberSchema.optional(),
  instructions: requestLongTextSchema.optional(),
  variables: agentJsonObjectListSchema.optional(),
  toolNames: requestStringListSchema.optional(),
  toolBindings: agentJsonObjectListSchema.optional(),
  objectSetIds: requestStringListSchema.optional(),
  governance: agentJsonObjectSchema.optional(),
  publishSettings: agentJsonObjectSchema.optional()
});

export const agentDeleteRequestBodySchema = requestStrictObject({
  ...agentRequestBodyScopeShape,
  actor: requestIdSchema.optional()
});

export const agentVoiceModeReadinessRequestBodySchema = requestStrictObject({
  ...agentRequestBodyScopeShape,
  actor: requestIdSchema.optional(),
  credentialActor: agentSecretActorSchema.optional()
});

export const agentPublishRequestBodySchema = requestStrictObject({
  ...agentRequestBodyScopeShape,
  actor: requestIdSchema.optional(),
  publishSettings: agentJsonObjectSchema.optional()
});

export const agentRuntimeBudgetPolicyUpsertRequestBodySchema = requestStrictObject({
  ...agentRequestBodyScopeShape,
  actor: requestIdSchema.optional(),
  defaultBudget: agentRuntimeBudgetSchema.optional(),
  maximumBudget: agentRuntimeBudgetSchema.optional()
});

export const agentSessionCleanupRequestBodySchema = requestStrictObject({
  actor: requestIdSchema.optional(),
  organizationId: requestIdSchema.optional(),
  spaceId: requestIdSchema.optional(),
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: z.literal("runtime-agent").optional(),
  limit: requestPositiveIntegerSchema.max(10_000).optional()
});

export const agentSessionCreateRequestBodySchema = requestStrictObject({
  ...agentRequestBodyScopeShape,
  actor: requestIdSchema.optional(),
  ttlSeconds: requestPositiveIntegerSchema.optional(),
  metadata: agentJsonObjectSchema.optional()
});

const agentSessionFileChunkingShape = {
  chunkChars: requestPositiveIntegerSchema.optional(),
  overlapChars: requestNonNegativeIntegerSchema.optional(),
  maxChunksPerRun: requestPositiveIntegerSchema.optional(),
  embed: z.boolean().optional()
};

/** Preview is entirely selected by the authenticated route target; no body overrides are accepted. */
export const agentSessionCadPreviewRequestBodySchema = requestStrictObject({});

export const agentSessionProjectFilesImportRequestBodySchema = requestStrictObject({
  ...agentRequestBodyScopeShape,
  actor: requestIdSchema.optional(),
  files: z.array(requestStrictObject({
    resourceId: requestIdSchema,
    fileId: requestIdSchema
  })).min(1).max(10_000),
  ...agentSessionFileChunkingShape
});

export const agentSessionHeartbeatRequestBodySchema = requestStrictObject({
  ...agentRequestBodyScopeShape,
  actor: requestIdSchema.optional(),
  extendTtlSeconds: requestPositiveIntegerSchema.optional()
});

const agentHarnessCaseSchema = requestStrictObject({
  caseId: requestIdSchema,
  title: requestTextSchema.optional(),
  input: requestLongTextSchema,
  variables: agentJsonObjectSchema.optional(),
  runtimeBudget: agentRuntimeBudgetSchema.optional(),
  expect: agentJsonObjectSchema.optional()
});

const agentHarnessRequestCommonShape = {
  ...agentRequestBodyScopeShape,
  actor: requestIdSchema.optional(),
  credentialActor: agentSecretActorSchema.optional(),
  runtimeBudget: agentRuntimeBudgetSchema.optional(),
  aggregateExpect: agentJsonObjectSchema.optional()
};

export const agentHarnessRunRequestBodySchema = requestStrictObject({
  ...agentHarnessRequestCommonShape,
  cases: z.array(agentHarnessCaseSchema).min(1).max(10_000)
});

export const agentHarnessSuiteRunRequestBodySchema = requestStrictObject({
  ...agentHarnessRequestCommonShape
});

export const agentHarnessSuiteUpsertRequestBodySchema = requestStrictObject({
  ...agentHarnessRequestCommonShape,
  suiteId: requestIdSchema.optional(),
  name: requestRequiredTextSchema,
  description: requestLongTextSchema.optional(),
  cases: z.array(agentHarnessCaseSchema).min(1).max(10_000),
  schedule: requestStrictObject({
    enabled: z.boolean().optional(),
    intervalSeconds: requestPositiveIntegerSchema.optional(),
    nextRunAt: requestIsoTimestampSchema.optional(),
    priority: requestNonNegativeIntegerSchema.max(100).optional(),
    maxAttempts: requestPositiveIntegerSchema.max(100).optional(),
    variables: agentJsonObjectSchema.optional(),
    runtimeBudget: agentRuntimeBudgetSchema.optional()
  }).optional()
});

export const agentHarnessJobEnqueueRequestBodySchema = requestStrictObject({
  ...agentHarnessRequestCommonShape,
  variables: agentJsonObjectSchema.optional(),
  priority: requestNonNegativeIntegerSchema.max(100).optional(),
  maxAttempts: requestPositiveIntegerSchema.max(100).optional()
});
