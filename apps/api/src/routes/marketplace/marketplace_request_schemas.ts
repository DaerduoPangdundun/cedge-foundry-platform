import { z } from "zod";
import {
  requestHttpUrlSchema,
  requestIdSchema,
  requestIsoTimestampSchema,
  requestJsonObjectSchema,
  requestLongTextSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestStringListSchema,
  requestTextSchema
} from "../../http/request_schema.js";

const marketplaceTagCategoriesSchema = z.array(requestStrictObject({
  categoryId: requestIdSchema,
  name: requestRequiredTextSchema,
  tags: z.array(requestStrictObject({ tagId: requestIdSchema, name: requestRequiredTextSchema })).max(10_000)
})).max(10_000);

export const marketplaceConnectedHubUpsertRequestBodySchema = requestStrictObject({
  hubId: requestIdSchema,
  name: requestRequiredTextSchema,
  hubUrl: requestHttpUrlSchema,
  apolloSpaceId: requestIdSchema,
  clientId: requestIdSchema,
  clientSecret: z.string().min(1).max(16_384).optional(),
  publishingStoreIds: requestStringListSchema.optional(),
  attachedEnvironmentId: requestIdSchema.optional(),
  thirdPartyInstallationsEnabled: z.boolean().optional(),
  installationPolicy: requestJsonObjectSchema.optional()
});
export const marketplaceRemoteStorePolicyRequestBodySchema = requestStrictObject({
  enabled: z.boolean().optional(),
  allowedGroupIds: requestStringListSchema.optional()
});
export const marketplaceStoreAuthoringRequestBodySchema = requestStrictObject({
  storeId: requestIdSchema.optional(),
  name: requestTextSchema.optional(),
  description: requestLongTextSchema.optional(),
  tags: requestStringListSchema.optional(),
  tagCategories: marketplaceTagCategoriesSchema.optional(),
  requireApprovalForNewVersions: z.boolean().optional()
});
export const marketplaceStoreSettingsRequestBodySchema = requestStrictObject({
  name: requestTextSchema.optional(),
  description: requestLongTextSchema.optional(),
  featuredProductIds: requestStringListSchema.optional(),
  tagCategories: marketplaceTagCategoriesSchema.optional(),
  requireApprovalForNewVersions: z.boolean().optional(),
  mavenGroup: requestTextSchema.nullable().optional(),
  linkedStoreIds: requestStringListSchema.optional()
});
export const marketplaceProductImportRequestBodySchema = requestStrictObject({ artifact: requestJsonObjectSchema });
export const marketplaceStoreContentImportRequestBodySchema = requestStrictObject({ artifact: requestJsonObjectSchema });

export const marketplaceProductAuthoringRequestBodySchema = requestStrictObject({
  productId: requestIdSchema,
  storeId: requestIdSchema,
  name: requestRequiredTextSchema,
  summary: requestLongTextSchema,
  description: requestLongTextSchema,
  category: requestIdSchema,
  version: requestIdSchema,
  releaseChannel: requestIdSchema,
  installationMode: requestIdSchema.optional(),
  devops: requestJsonObjectSchema.optional(),
  productSettings: requestStrictObject({
    preserveFolderStructure: z.boolean(), buildDatasets: z.boolean(), buildModels: z.boolean()
  }).optional(),
  sourceFolderTracking: requestStrictObject({
    mode: z.enum(["manual", "tracked", "strict"]),
    folderId: requestIdSchema.optional(),
    ignoredFolderIds: requestStringListSchema.optional()
  }).optional(),
  icon: requestTextSchema,
  tags: requestStringListSchema,
  builder: requestTextSchema,
  workshopAppIds: requestStringListSchema,
  manualActionTypeIds: requestStringListSchema.optional(),
  actionTypePackages: z.array(requestJsonObjectSchema).max(10_000).optional(),
  ontologyObjectTypeIds: requestStringListSchema.optional(),
  externalOntologyObjectTypeIds: requestStringListSchema.optional(),
  actionTypeIds: requestStringListSchema.optional(),
  toolboxes: requestStringListSchema.optional(),
  scenarios: requestStringListSchema.optional(),
  vertexGraphs: requestStringListSchema.optional(),
  codeTemplates: requestStringListSchema.optional(),
  dataSources: requestStringListSchema.optional(),
  dataSourcePackages: z.array(requestJsonObjectSchema).max(10_000).optional(),
  scenarioPackages: z.array(requestJsonObjectSchema).max(10_000).optional(),
  vertexGraphPackages: z.array(requestJsonObjectSchema).max(10_000).optional(),
  codeTemplatePackages: z.array(requestJsonObjectSchema).max(10_000).optional(),
  codeSourceTemplating: requestStrictObject({
    enabled: z.boolean(), parameters: z.record(z.string(), requestIdSchema)
  }).optional(),
  mediaPackages: z.array(requestJsonObjectSchema).max(10_000).optional(),
  documentPackages: z.array(requestJsonObjectSchema).max(10_000).optional(),
  pipelinePackages: z.array(requestJsonObjectSchema).max(10_000).optional(),
  functionPackages: z.array(requestJsonObjectSchema).max(10_000).optional(),
  developerApplicationIds: requestStringListSchema.optional(),
  developerApplicationPackages: z.array(requestJsonObjectSchema).max(10_000).optional(),
  media: requestStringListSchema.optional(),
  documents: requestStringListSchema.optional(),
  resourceManifest: requestJsonObjectSchema.optional(),
  inputs: z.array(requestJsonObjectSchema).max(10_000).optional(),
  changelog: z.array(requestLongTextSchema).max(10_000).optional()
});
export const marketplaceReasonRequestBodySchema = requestStrictObject({ reason: requestLongTextSchema.optional() });
export const marketplaceStoreContentExportRequestBodySchema = requestStrictObject({
  products: z.array(requestStrictObject({ productId: requestIdSchema, version: requestIdSchema })).min(1).max(10_000)
});
export const marketplaceProductDeprecationRequestBodySchema = requestStrictObject({
  reason: requestLongTextSchema.optional(), replacementProductId: requestIdSchema.optional()
});
export const marketplaceAutoUpgradePolicyRequestBodySchema = requestStrictObject({
  installationId: requestIdSchema.optional(),
  enabled: z.boolean().optional(),
  releaseChannel: requestIdSchema.optional(),
  maintenanceWindow: requestStrictObject({
    mode: z.enum(["always_open", "scheduled"]).optional(),
    day: requestIdSchema.optional(), startTime: requestTextSchema.optional(), endTime: requestTextSchema.optional(), timeZone: requestTextSchema.optional()
  }).optional()
});

const marketplaceInstallationTargetSchema = requestStrictObject({
  folderId: requestIdSchema.optional(), ontologyId: requestIdSchema.optional(), securityMarkingIds: requestStringListSchema.optional(),
  installationSuffix: requestTextSchema.optional(), ontologyInstallPrefix: requestTextSchema.optional(),
  ontologyInstallPrefixMode: z.enum(["display_name", "display_and_api_name"]).optional(), lockProject: z.boolean().optional(),
  preserveSourceOntologyApiNames: z.boolean().optional()
});
export const marketplaceInstallRequestBodySchema = requestStrictObject({
  idempotencyKey: requestIdSchema.optional(), productId: requestIdSchema.optional(), version: requestIdSchema.optional(),
  installationMode: requestIdSchema.optional(), operation: requestIdSchema.optional(), sourceInstallationId: requestIdSchema.optional(),
  projectId: requestIdSchema.optional(), projectName: requestTextSchema.optional(), target: marketplaceInstallationTargetSchema.optional(),
  installedBy: requestIdSchema.optional(), inputValues: z.record(z.string(), z.string()).optional(),
  linkedProductReferences: z.array(requestJsonObjectSchema).max(10_000).optional(),
  inputPresetSelections: z.record(z.string(), requestJsonObjectSchema).optional(),
  dataSourceBindings: z.record(z.string(), requestJsonObjectSchema).optional(), activationMode: requestIdSchema.optional()
});
export const marketplaceFoundryProductManagedInstallRequestBodySchema = marketplaceInstallRequestBodySchema.extend({
  provider: z.literal("apollo"), providerInstallationId: requestIdSchema, changeId: requestIdSchema,
  changedAt: requestIsoTimestampSchema, hubId: requestIdSchema.optional(), apolloEnvironmentId: requestIdSchema.optional()
});
export const marketplacePlaceholderInputsRequestBodySchema = requestStrictObject({
  idempotencyKey: requestIdSchema, productId: requestIdSchema, version: requestIdSchema.optional(), projectId: requestIdSchema,
  folderId: requestIdSchema, inputIds: requestStringListSchema.min(1)
});
export const marketplaceUninstallDraftRequestBodySchema = requestStrictObject({
  reason: requestLongTextSchema.optional(), confirmation: requestTextSchema.optional()
});
export const marketplaceUninstallForceDeleteRequestBodySchema = marketplaceUninstallDraftRequestBodySchema;
export const marketplaceProjectUnlockRequestBodySchema = requestStrictObject({
  confirmation: z.literal("unlock project"), reason: requestRequiredTextSchema
});
export const marketplaceInstallationBatchRequestBodySchema = requestStrictObject({
  idempotencyKey: requestIdSchema.optional(), projectId: requestIdSchema.optional(), projectName: requestTextSchema.optional(),
  items: z.array(marketplaceInstallRequestBodySchema).min(1).max(10_000)
});
export const marketplaceInstallationDraftSaveRequestBodySchema = requestStrictObject({
  draftId: requestIdSchema.optional(), expectedUpdatedAt: requestIsoTimestampSchema.optional(), idempotencyKey: requestIdSchema.optional(),
  projectId: requestIdSchema.optional(), projectName: requestTextSchema.optional(),
  productSelections: z.array(requestStrictObject({ productId: requestIdSchema, storeId: requestIdSchema, version: requestIdSchema })).min(1).max(10_000),
  currentProductId: requestIdSchema, remainingProductIds: requestStringListSchema, items: z.array(marketplaceInstallRequestBodySchema).min(1).max(10_000)
});
