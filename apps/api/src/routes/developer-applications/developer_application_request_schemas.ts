import { z } from "zod";
import { developerApplicationOperationBindingSchema } from "../../platform/developer-applications/developer_application_operation_bindings.js";
import {
  requestIdSchema,
  requestLongTextSchema,
  requestNonNegativeIntegerSchema,
  requestPositiveIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestStringListSchema,
  requestTextSchema
} from "../../http/request_schema.js";

const developerApplicationAuthorizationProfileSchema = requestStrictObject({
  mode: z.enum(["user_delegated", "service_principal"]).optional(),
  modes: z.array(z.enum(["user_delegated", "service_principal"])).max(2).optional(),
  restrictionMode: z.enum(["restricted", "unrestricted"]).optional(),
  redirectUris: z.array(z.string().url().max(2_048)).max(1_000).optional(),
  corsOrigins: z.array(z.string().max(2_048)).max(1_000).optional(),
  sharedOrganizationIds: requestStringListSchema.optional(),
  sharedPrincipalIds: requestStringListSchema.optional(),
  sharedPrincipalRoles: z.record(z.string(), z.enum(["owner", "editor", "viewer"])).optional()
});

const developerApplicationResourceSelectionSchema = requestStrictObject({
  scope: z.literal("project"),
  operationBindings: z.array(developerApplicationOperationBindingSchema).max(1000).optional(),
  resourceAliases: z.array(requestStrictObject({
    name: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
    kind: z.enum(["object_type", "action_type", "logic_function", "agent"]),
    resourceId: requestIdSchema,
    agentId: requestIdSchema.optional()
  })).max(1000).optional(),
  objectTypeIds: requestStringListSchema,
  interfaceTypeIds: requestStringListSchema,
  linkTypeIds: requestStringListSchema,
  actionTypeIds: requestStringListSchema,
  logicFunctionIds: requestStringListSchema,
  platformOperations: z.array(z.enum([
    "objects.query", "objects.read", "objects.traverse", "actions.validate", "actions.propose", "logic.run"
  ])).max(6)
});

const developerApplicationMarketplacePackageSchema = requestStrictObject({
  schemaVersion: z.literal(1),
  exportedAt: z.string().min(1).max(64).refine((value) => Number.isFinite(Date.parse(value)), "expected an ISO timestamp"),
  sourceApplicationId: requestIdSchema,
  application: requestStrictObject({
    slug: requestIdSchema,
    displayName: requestRequiredTextSchema,
    description: requestLongTextSchema,
    icon: requestTextSchema.optional(),
    iconColor: requestTextSchema.optional(),
    applicationType: z.enum(["client", "backend_service", "client_and_backend"]),
    authorizationProfile: developerApplicationAuthorizationProfileSchema.required({
      mode: true,
      restrictionMode: true,
      redirectUris: true,
      corsOrigins: true
    }),
    resourceSelection: developerApplicationResourceSelectionSchema
  }),
  authorizationClients: z.array(requestStrictObject({
    displayName: requestRequiredTextSchema,
    clientType: z.enum(["public", "confidential"]),
    redirectUris: z.array(z.string().url().max(2_048)).max(1_000),
    corsOrigins: z.array(z.string().max(2_048)).max(1_000)
  })).max(1_000),
  website: requestStrictObject({
    domainType: z.enum(["enrollment_subdomain", "custom_domain"]),
    contentSecurityPolicy: requestLongTextSchema.optional(),
    asset: requestStrictObject({
      fileName: requestRequiredTextSchema,
      mediaType: z.literal("application/zip"),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
      contentBase64: z.string().max(128 * 1024 * 1024)
    }).optional()
  }).optional()
});

export const developerApplicationCreateRequestBodySchema = requestStrictObject({
  projectId: requestIdSchema,
  parentFolderId: requestIdSchema.optional(),
  ontologyId: requestIdSchema.optional(),
  securityMarkingIds: requestStringListSchema.optional(),
  slug: requestIdSchema.optional(),
  displayName: requestRequiredTextSchema,
  description: requestLongTextSchema.optional(),
  icon: requestTextSchema.optional(),
  iconColor: requestTextSchema.optional(),
  applicationType: z.enum(["client", "backend_service", "client_and_backend"]).optional(),
  legacyOauthClient: z.boolean().optional(),
  authorizationProfile: developerApplicationAuthorizationProfileSchema.optional()
});

export const developerApplicationMarketplaceInstallRequestBodySchema = requestStrictObject({
  projectId: requestIdSchema,
  installationId: requestIdSchema,
  package: developerApplicationMarketplacePackageSchema,
  subdomain: requestIdSchema.optional(),
  customDomain: requestTextSchema.optional(),
  parentFolderId: requestIdSchema.optional(),
  ontologyId: requestIdSchema.optional(),
  securityMarkingIds: requestStringListSchema.optional(),
  targetApplicationId: requestIdSchema.optional()
});

export const developerApplicationResourceSelectionRequestBodySchema = requestStrictObject({
  expectedRevision: requestNonNegativeIntegerSchema,
  resources: requestStrictObject({
    scope: z.literal("project").optional(),
    operationBindings: developerApplicationResourceSelectionSchema.shape.operationBindings,
    resourceAliases: developerApplicationResourceSelectionSchema.shape.resourceAliases,
    objectTypeIds: requestStringListSchema.optional(),
    interfaceTypeIds: requestStringListSchema.optional(),
    linkTypeIds: requestStringListSchema.optional(),
    actionTypeIds: requestStringListSchema.optional(),
    logicFunctionIds: requestStringListSchema.optional(),
    platformOperations: z.array(z.enum([
      "objects.query", "objects.read", "objects.traverse", "actions.validate", "actions.propose", "logic.run"
    ])).max(6).optional()
  })
});

export const developerApplicationArchiveRequestBodySchema = requestStrictObject({
  expectedRevision: requestNonNegativeIntegerSchema
});

export const osdkGenerationRequestBodySchema = requestStrictObject({
  semver: requestRequiredTextSchema.max(128),
  expectedApplicationRevision: requestNonNegativeIntegerSchema,
  idempotencyKey: requestIdSchema
});

export const developerApplicationTokenIssueRequestBodySchema = requestStrictObject({
  semver: requestTextSchema.max(128).optional(),
  ttlSeconds: requestPositiveIntegerSchema.optional()
});

export const developerApplicationLongLivedTokenCreateRequestBodySchema = requestStrictObject({
  displayName: requestRequiredTextSchema,
  semver: requestTextSchema.max(128).optional(),
  expiresInDays: requestPositiveIntegerSchema.max(36_500).optional()
});

export const developerApplicationBindingCreateRequestBodySchema = requestStrictObject({
  kind: z.enum(["code_repository", "hosted_application"]),
  targetResourceId: requestIdSchema
});

export const developerApplicationUpdateRequestBodySchema = requestStrictObject({
  expectedRevision: requestNonNegativeIntegerSchema,
  parentFolderId: requestIdSchema.nullable().optional(),
  ontologyId: requestIdSchema.nullable().optional(),
  securityMarkingIds: requestStringListSchema.optional(),
  displayName: requestTextSchema.optional(),
  description: requestLongTextSchema.optional(),
  icon: requestTextSchema.optional(),
  iconColor: requestTextSchema.optional(),
  status: z.enum(["draft", "active"]).optional(),
  authorizationProfile: developerApplicationAuthorizationProfileSchema.optional(),
  hosting: requestStrictObject({
    subdomain: requestIdSchema.optional(),
    customDomain: requestTextSchema.optional(),
    bindingId: requestIdSchema.optional(),
    contentSecurityPolicy: requestLongTextSchema.optional()
  }).nullable().optional()
});
