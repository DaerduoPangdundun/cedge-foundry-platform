import { z } from "zod";
import type { PlatformObjectFilterExpression } from "#shared/objects";
import { validatePlatformObjectFilterExpression } from "#shared/objects";
import {
  requestFiniteNumberSchema,
  requestIdSchema,
  requestIsoTimestampSchema,
  requestJsonObjectSchema,
  requestNonNegativeIntegerSchema,
  requestPositiveIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestStringListSchema
} from "../../http/request_schema.js";

export const logicEvalSuiteCreateRequestBodySchema = requestStrictObject({
  title: requestRequiredTextSchema,
  functionId: requestIdSchema,
  projectId: requestIdSchema
});

const logicEvalObjectFilterExpressionSchema = z.unknown().superRefine((value, context) => {
  const error = validatePlatformObjectFilterExpression(value);
  if (error) context.addIssue({ code: "custom", message: error });
}).transform((value) => value as PlatformObjectFilterExpression);

const logicEvalObjectSetValueMappingSchema = z.union([
  requestStrictObject({ kind: z.literal("object") }),
  requestStrictObject({ kind: z.literal("property"), propertyId: requestIdSchema }),
  requestStrictObject({
    kind: z.literal("linked_object"),
    linkTypeId: requestIdSchema,
    direction: z.enum(["incoming", "outgoing"]),
    linkedObjectTypeId: requestIdSchema
  }),
  requestStrictObject({
    kind: z.literal("linked_object_set"),
    linkTypeId: requestIdSchema,
    direction: z.enum(["incoming", "outgoing"]),
    linkedObjectTypeId: requestIdSchema,
    limit: requestPositiveIntegerSchema.max(50)
  }),
  requestStrictObject({
    kind: z.literal("linked_property"),
    linkTypeId: requestIdSchema,
    direction: z.enum(["incoming", "outgoing"]),
    linkedObjectTypeId: requestIdSchema,
    propertyId: requestIdSchema
  }),
  requestStrictObject({
    kind: z.literal("linked_properties"),
    linkTypeId: requestIdSchema,
    direction: z.enum(["incoming", "outgoing"]),
    linkedObjectTypeId: requestIdSchema,
    propertyId: requestIdSchema,
    limit: requestPositiveIntegerSchema.max(50)
  }),
  requestStrictObject({ kind: z.literal("static"), value: z.json() })
]);

export const logicEvalSuiteUpdateRequestBodySchema = requestStrictObject({
  title: requestRequiredTextSchema,
  caseDefinitions: z.array(requestStrictObject({
    id: requestIdSchema,
    title: z.union([requestRequiredTextSchema, requestJsonObjectSchema]),
    input: requestJsonObjectSchema,
    expected: requestJsonObjectSchema.optional(),
    mode: z.enum(["read_only", "proposal", "auto_execute"]).optional(),
    expectedStatus: z.enum(["queued", "running", "completed", "blocked", "failed"]).optional(),
    requiredOutputKeys: requestStringListSchema.optional(),
    expectedProblemCodes: requestStringListSchema.optional(),
    expectedProposalRequired: z.boolean().optional(),
    expectedAudit: requestStrictObject({
      toolCalls: requestNonNegativeIntegerSchema.optional(),
      actionProposals: requestNonNegativeIntegerSchema.optional(),
      llmBlocks: requestNonNegativeIntegerSchema.optional()
    }).optional()
  })).max(10_000),
  objectSetCaseSources: z.array(requestStrictObject({
    id: requestIdSchema,
    kind: z.literal("object_set"),
    objectTypeId: requestIdSchema,
    filterExpression: logicEvalObjectFilterExpressionSchema.optional(),
    limit: requestPositiveIntegerSchema.max(50),
    inputMappings: z.record(z.string(), logicEvalObjectSetValueMappingSchema),
    expectedMappings: z.record(z.string(), logicEvalObjectSetValueMappingSchema).optional()
  })).max(20).nullable().optional(),
  resultDataset: requestStrictObject({
    projectId: requestIdSchema,
    resourceId: requestIdSchema,
    schemaVersion: z.literal("1")
  }).nullable().optional(),
  metrics: requestStringListSchema,
  builtInEvaluators: z.array(requestStrictObject({
    id: requestIdSchema,
    evaluatorId: z.enum([
      "exact_match",
      "exact_boolean_match",
      "exact_boolean_array_match",
      "exact_string_match",
      "exact_string_array_match",
      "regex_match",
      "levenshtein_distance",
      "string_length",
      "keyword_checker",
      "exact_numeric_match",
      "exact_numeric_array_match",
      "exact_object_match",
      "integer_range",
      "floating_point_range",
      "temporal_range",
      "object_set_contains",
      "object_set_size_range"
    ]),
    outputMappings: z.record(z.string(), requestStrictObject({
      outputId: requestIdSchema
    })),
    actual: z.union([
      requestStrictObject({ kind: z.literal("tested_input"), path: requestRequiredTextSchema }),
      requestStrictObject({ kind: z.literal("tested_output"), path: requestRequiredTextSchema })
    ]),
    expected: z.union([
      requestStrictObject({ kind: z.literal("expected"), path: requestRequiredTextSchema }),
      requestStrictObject({ kind: z.literal("static"), value: z.json() })
    ]),
    options: requestStrictObject({
      ignoreCase: z.boolean().optional(),
      trimWhitespace: z.boolean().optional(),
      orderIndependent: z.boolean().optional()
    }).optional()
  })).max(50).optional(),
  customEvaluators: z.array(requestStrictObject({
    id: requestIdSchema,
    functionId: requestIdSchema,
    inputMappings: z.record(z.string(), z.union([
      requestStrictObject({ kind: z.literal("tested_input"), path: requestRequiredTextSchema }),
      requestStrictObject({ kind: z.literal("tested_output"), path: requestRequiredTextSchema }),
      requestStrictObject({ kind: z.literal("expected"), path: requestRequiredTextSchema }),
      requestStrictObject({ kind: z.literal("static"), value: z.json() })
    ])),
    outputMappings: z.record(z.string(), requestStrictObject({
      outputId: requestIdSchema,
      path: requestRequiredTextSchema.optional()
    }))
  })).max(20).optional(),
  evaluatorObjectives: z.record(z.string(), z.union([
    requestStrictObject({
      kind: z.literal("boolean"),
      expected: z.boolean()
    }),
    requestStrictObject({
      kind: z.literal("number"),
      operator: z.enum(["equal", "greater_than", "greater_than_or_equal", "less_than", "less_than_or_equal"]),
      target: requestFiniteNumberSchema,
      tolerance: requestFiniteNumberSchema.nonnegative().optional()
    })
  ])).optional(),
  expectedUpdatedAt: requestIsoTimestampSchema
});

const logicFunctionMonitorScopeSchema = z.union([
  requestStrictObject({ kind: z.literal("function"), functionId: requestIdSchema }),
  requestStrictObject({ kind: z.literal("workflow_lineage"), projectId: requestIdSchema }),
  requestStrictObject({ kind: z.literal("workshop"), projectId: requestIdSchema, resourceId: requestIdSchema }),
  requestStrictObject({ kind: z.literal("osdk_application"), projectId: requestIdSchema, resourceId: requestIdSchema })
]);

export const logicFunctionMonitorUpsertRequestBodySchema = requestStrictObject({
  monitorId: requestIdSchema.optional(),
  functionId: requestIdSchema,
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  title: requestRequiredTextSchema,
  scope: logicFunctionMonitorScopeSchema.optional(),
  rules: z.array(requestStrictObject({
    ruleId: requestIdSchema,
    kind: z.enum(["duration_p95", "failures", "user_facing_failures", "non_user_facing_failures"]),
    threshold: requestFiniteNumberSchema,
    windowMinutes: requestPositiveIntegerSchema,
    severity: z.enum(["warning", "critical"]),
    enabled: z.boolean()
  })).max(10_000)
});

export const logicFunctionAlertSubscriptionUpsertRequestBodySchema = requestStrictObject({
  functionId: requestIdSchema,
  monitorId: requestIdSchema,
  enabled: z.boolean(),
  minimumSeverity: z.enum(["warning", "critical"]).optional(),
  notifyOn: z.array(z.enum(["opened", "resolved"])).max(2).optional()
});

export const logicFunctionPublicationSurfacesUpdateRequestBodySchema = requestStrictObject({
  surfaces: z.array(z.enum(["object_action", "automate", "workshop", "api", "agent_tool", "mcp_server"])).max(6),
  actor: requestIdSchema.optional()
});

export const logicFunctionRuntimeConfigurationUpdateRequestBodySchema = requestStrictObject({
  timeoutMs: requestPositiveIntegerSchema.optional(),
  memoryMb: requestPositiveIntegerSchema.optional(),
  concurrency: requestPositiveIntegerSchema.optional(),
  retryCount: requestNonNegativeIntegerSchema.optional(),
  snapshotMode: z.enum(["default", "disabled", "enabled"]).optional(),
  inheritFromPreviousStable: z.boolean().optional(),
  actor: requestIdSchema.optional()
});
