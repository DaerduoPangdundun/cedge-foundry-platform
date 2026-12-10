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
  requestStringListSchema,
  requestTextSchema
} from "../../http/request_schema.js";

const ontologyResourceKindSchema = z.enum([
  "ontology", "object_type", "action_type", "link_type", "data_source", "source_mapping",
  "query_pattern", "shared_property", "group", "interface", "value_type", "ontology_code_repository"
]);

const ontologyWorkingStateResourceSchema = requestStrictObject({
  kind: ontologyResourceKindSchema,
  id: requestIdSchema,
  label: requestTextSchema.optional(),
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional()
});

export const ontologyWorkingStateRebaseRequestBodySchema = requestStrictObject({
  actor: requestIdSchema.optional(),
  expectedRevision: requestNonNegativeIntegerSchema.optional()
});

const ontologyWorkingStateResourceReviewFields = {
  actor: requestIdSchema.optional(),
  decision: z.enum(["approved", "rejected"]),
  comment: requestLongTextSchema.optional(),
  administrativeOverrideReason: requestLongTextSchema.optional()
};

export const ontologyWorkingStateResourceReviewRequestBodySchema = z.union([
  requestStrictObject({
    ...ontologyWorkingStateResourceReviewFields,
    resource: ontologyWorkingStateResourceSchema,
    expectedRevision: requestNonNegativeIntegerSchema.optional()
  }),
  requestStrictObject({
    ...ontologyWorkingStateResourceReviewFields,
    resources: z.array(ontologyWorkingStateResourceSchema).min(1).max(10_000),
    expectedRevision: requestNonNegativeIntegerSchema
  })
]);

export const ontologySchemaMigrationPlanRequestBodySchema = requestStrictObject({
  actor: requestIdSchema.optional(),
  instructions: z.array(requestStrictObject({
    changeId: requestIdSchema,
    strategy: z.enum([
      "drop_all_edits", "move_all_edits", "drop_property_edits", "move_property_edits",
      "retain_all_edits", "retain_property_edits",
      "cast_property_edits", "drop_struct_field_edits", "move_struct_field_edits", "cast_struct_field_edits"
    ]),
    targetPropertyId: requestIdSchema.optional(),
    targetStructFieldId: requestIdSchema.optional(),
    justification: requestLongTextSchema.optional()
  })).min(1).max(10_000),
  expectedRevision: requestNonNegativeIntegerSchema.optional()
});

const ontologyConflictResolutionStrategySchema = z.enum(["use_main", "keep_working", "custom"]);
export const ontologyWorkingStateConflictResolutionRequestBodySchema = requestStrictObject({
  actor: requestIdSchema.optional(),
  resolutions: z.array(requestStrictObject({
    resource: ontologyWorkingStateResourceSchema,
    strategy: ontologyConflictResolutionStrategySchema.optional(),
    customValue: requestJsonObjectSchema.optional(),
    fieldResolutions: z.array(requestStrictObject({
      fieldPath: requestRequiredTextSchema,
      strategy: ontologyConflictResolutionStrategySchema,
      value: z.json().optional()
    })).max(10_000).optional()
  })).min(1).max(10_000),
  expectedRevision: requestNonNegativeIntegerSchema.optional()
});

export const ontologyCleanupSettingsUpdateRequestBodySchema = requestStrictObject({
  projectId: requestIdSchema,
  settings: requestStrictObject({
    mode: z.enum(["optimized", "custom"]),
    flags: z.array(requestStrictObject({
      id: z.enum(["unused", "past_deprecation", "trashed_datasource", "stale_datasource", "missing_description", "name_regex", "deindexed"]),
      enabled: z.boolean(),
      priority: z.enum(["high", "medium", "low"]),
      days: requestPositiveIntegerSchema.optional(),
      pattern: requestTextSchema.optional()
    })).max(100)
  })
});

const discoverObjectTypeSchema = requestStrictObject({
  id: requestIdSchema,
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional()
});

export const ontologyDiscoverPreferencesUpdateRequestBodySchema = z.union([
  requestStrictObject({
    projectId: requestIdSchema,
    favoriteObjectTypeIds: requestStringListSchema,
    favoriteObjectTypes: z.array(discoverObjectTypeSchema).max(200).optional(),
    favoriteGroupIds: requestStringListSchema,
    sections: z.array(z.enum(["favorites", "recent", "groups", "actions", "functions", "links"])).max(6)
  }),
  requestStrictObject({
    projectId: requestIdSchema,
    objectType: discoverObjectTypeSchema,
    favorite: z.boolean()
  })
]);

export const ontologyDiscoverRecentRequestBodySchema = z.union([
  requestStrictObject({ projectId: requestIdSchema, objectTypeId: requestIdSchema }),
  requestStrictObject({ projectId: requestIdSchema, objectType: discoverObjectTypeSchema })
]);

const cleanupObjectTypesSchema = z.array(discoverObjectTypeSchema).min(1).max(100);

export const ontologyCleanupSnoozeRequestBodySchema = z.union([
  requestStrictObject({ projectId: requestIdSchema, objectTypeIds: requestStringListSchema.min(1), until: requestIsoTimestampSchema }),
  requestStrictObject({ projectId: requestIdSchema, objectTypes: cleanupObjectTypesSchema, until: requestIsoTimestampSchema })
]);

const ontologyHistoryRestoreObjectTypeScope = {
  projectId: requestIdSchema,
  objectTypeId: requestIdSchema
};

export const ontologyHistoryRestoreObjectTypeRequestBodySchema = z.union([
  requestStrictObject({
    ...ontologyHistoryRestoreObjectTypeScope,
    versionId: requestIdSchema,
    resourceBinding: requestStrictObject({
      resourceId: requestIdSchema.optional(),
      resourceType: requestIdSchema.optional()
    }).optional()
  }),
  requestStrictObject({ ...ontologyHistoryRestoreObjectTypeScope, at: requestIsoTimestampSchema })
]);

export const ontologyObjectTypeCreationPreviewRequestBodySchema = requestStrictObject({
  backingMode: z.enum(["generated", "existing"]).optional(),
  datasourceId: requestIdSchema.optional(),
  backingDatasetName: requestTextSchema.optional(),
  backingDatasetLocation: requestTextSchema.optional(),
  permissionDatasetLocation: requestTextSchema.optional(),
  name: requestTextSchema.optional(),
  pluralName: requestTextSchema.optional(),
  icon: requestTextSchema.optional(),
  iconColor: requestTextSchema.optional(),
  developmentStatus: z.enum(["promoted", "active", "experimental", "deprecated", "example"]).optional(),
  displayVisibility: z.enum(["prominent", "normal", "hidden"]).optional(),
  groupIds: requestStringListSchema.optional(),
  id: requestIdSchema.optional(),
  description: requestLongTextSchema.optional(),
  properties: z.array(requestJsonObjectSchema).max(10_000).optional(),
  primaryKey: requestIdSchema.optional(),
  titleProperty: requestIdSchema.optional(),
  interfaceIds: requestStringListSchema.optional(),
  generatedActionKinds: requestStringListSchema.optional(),
  actionSubmission: requestStrictObject({
    scope: requestIdSchema,
    principalId: requestIdSchema.optional()
  }).optional()
});

export const ontologyLinkChangeCandidateRequestBodySchema = requestJsonObjectSchema;

export const ontologySourcePromotionRequestBodySchema = requestStrictObject({
  targetObjectTypeId: requestIdSchema,
  targetObjectTypeBinding: requestStrictObject({
    resourceId: requestIdSchema.optional(),
    resourceType: requestIdSchema.optional()
  }).optional(),
  targetObjectType: requestJsonObjectSchema.optional(),
  title: requestTextSchema.optional(),
  notes: z.array(requestLongTextSchema).max(10_000).optional(),
  primaryKeyField: requestIdSchema.optional(),
  displayField: requestIdSchema.optional(),
  fieldMappings: z.array(requestStrictObject({
    sourceField: requestRequiredTextSchema,
    sourceType: requestIdSchema.optional(),
    targetPropertyId: requestIdSchema.optional(),
    nullable: z.boolean().optional(),
    description: z.union([requestTextSchema, requestJsonObjectSchema]).optional()
  })).max(10_000).optional(),
  expectedSchemaDigest: requestIdSchema.optional(),
  replaceDataSourceId: requestIdSchema.optional()
});

export const ontologyMetadataBackfillSelectionRequestBodySchema = requestStrictObject({
  objectTypeIds: requestStringListSchema.optional(),
  linkTypeIds: requestStringListSchema.optional()
});

export const ontologyHealthTriageRequestBodySchema = requestStrictObject({
  projectId: requestIdSchema,
  status: z.enum(["open", "acknowledged", "waived"]),
  owner: requestTextSchema.optional(),
  remediation: requestLongTextSchema.optional()
});

const cleanupActionRequest = {
  projectId: requestIdSchema,
  action: z.enum(["deprecated", "deleted"])
};

export const ontologyCleanupActionRequestBodySchema = z.union([
  requestStrictObject({ ...cleanupActionRequest, objectTypeIds: requestStringListSchema.min(1) }),
  requestStrictObject({ ...cleanupActionRequest, objectTypes: cleanupObjectTypesSchema })
]);

export const ontologyUsageRecordRequestBodySchema = requestStrictObject({
  projectId: requestIdSchema,
  operation: z.enum(["read", "write"]),
  applicationId: requestIdSchema.optional()
});

export const ontologyLinkDraftRequestBodySchema = requestStrictObject({
  title: requestTextSchema.optional(),
  payload: requestJsonObjectSchema,
  notes: z.array(requestLongTextSchema).max(10_000).optional()
});
