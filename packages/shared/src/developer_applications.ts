import type { ActionTypeDefinition } from "./actions.js";
import type { LogicFunctionDefinition } from "./logic.js";
import type { PlatformOperationIdentity, PlatformOperationTarget, PlatformOperationSdkAuthoritySnapshot, PlatformOperationSdkPinValue } from "./platform_operations.js";
import type {
  OntologyInterfaceDefinition,
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition,
} from "./ontology.js";

export type DeveloperApplicationType =
  "client" | "backend_service" | "client_and_backend";

export interface DeveloperApplicationRuntimeBindingResponse {
  ok: true;
  kind: "developer_application_runtime_binding";
  generatedAt: string;
  binding: {
    applicationId: string;
    projectId: string;
    organizationId: string;
    spaceId: string;
    applicationRevision: number;
    semver: string;
    snapshotSha256: string;
    /** Published selection; this is metadata and never an authorization grant. */
    selection: DeveloperApplicationResourceSelection;
  };
}
export const DEVELOPER_APPLICATION_RESOURCE_LIMIT = 1_000;
export type DeveloperApplicationStatus = "draft" | "active" | "archived";
export type DeveloperApplicationAuthorizationClientType =
  "public" | "confidential";
export type DeveloperApplicationAuthorizationClientStatus =
  "active" | "revoked";
export type DeveloperApplicationRestrictionMode = "restricted" | "unrestricted";
export type DeveloperApplicationSharingRole = "owner" | "editor" | "viewer";
export type OsdkGenerationStatus =
  "queued" | "running" | "succeeded" | "failed";
export type OsdkVersionStatus = "ready" | "deprecated" | "revoked";
export type OsdkCompatibilityLevel = "initial" | "patch" | "minor" | "major";
export type OsdkCompatibilityAuditStatus =
  "compatible" | "degraded" | "incompatible";
export type DeveloperApplicationBindingKind =
  "code_repository" | "hosted_application";
export type DeveloperApplicationBindingStatus = "active" | "removed";
export type DeveloperApplicationUsageDecision = "authorized" | "denied";
export type OsdkArtifactLanguage = "typescript" | "python" | "java";
export type OsdkPackageEcosystem = "npm" | "pypi" | "maven";
export type PlatformSdkOperationId =
  | "objects.query"
  | "objects.read"
  | "objects.traverse"
  | "actions.validate"
  | "actions.propose"
  | "logic.run";

export interface DeveloperApplicationResourceSelection {
  scope: "project";
  objectTypeIds: string[];
  interfaceTypeIds: string[];
  linkTypeIds: string[];
  actionTypeIds: string[];
  logicFunctionIds: string[];
  platformOperations: PlatformSdkOperationId[];
  /** Exact published grants for the public operation registry; absence grants nothing. */
  operationBindings?: DeveloperApplicationOperationBinding[];
  /** Versioned names for selected resources; aliases do not grant access. */
  resourceAliases?: DeveloperApplicationResourceAlias[];
}

export interface DeveloperApplicationOperationBinding {
  operation: Omit<PlatformOperationIdentity, "generation">;
  target: PlatformOperationTarget;
  publication?: DeveloperApplicationOperationPublication;
  authoritySnapshot?: PlatformOperationSdkAuthoritySnapshot;
  requestPins?: Record<string, PlatformOperationSdkPinValue>;
}

export type DeveloperApplicationOperationPublication =
  | { kind?: "free_application"; applicationResourceId: string; version: number; artifactSha256: string }
  | { kind: "workshop"; applicationResourceId: string; draftId: string; version: number; payloadSha256: string };

export interface DeveloperApplicationResourceAlias {
  name: string;
  kind: "object_type" | "action_type" | "logic_function" | "agent";
  resourceId: string;
  /** Required for agent aliases; resourceId is the associated project resource. */
  agentId?: string;
}

export interface DeveloperApplicationAuthorizationProfile {
  mode: "user_delegated" | "service_principal";
  modes?: Array<"user_delegated" | "service_principal">;
  restrictionMode: DeveloperApplicationRestrictionMode;
  redirectUris: string[];
  corsOrigins: string[];
  sharedOrganizationIds?: string[];
  sharedPrincipalIds?: string[];
  sharedPrincipalRoles?: Record<string, DeveloperApplicationSharingRole>;
}

export interface DeveloperApplicationHostingConfiguration {
  domainType: "enrollment_subdomain" | "custom_domain";
  subdomain?: string;
  customDomain?: string;
  hostname: string;
  url: string;
  status: "pending_approval" | "ready";
  bindingId?: string;
  requestedAt: string;
  requestedBy: string;
  approvedAt?: string;
  approvedBy?: string;
  environment: "local";
  contentSecurityPolicy?: string;
  productionAssetId?: string;
}

export type DeveloperApplicationHostingAssetStatus = "uploaded" | "deployed";

export interface DeveloperApplicationHostingAssetSummary {
  assetId: string;
  applicationId: string;
  projectId: string;
  version: number;
  fileName: string;
  mediaType: "application/zip";
  sha256: string;
  bytes: number;
  entryCount: number;
  status: DeveloperApplicationHostingAssetStatus;
  uploadedAt: string;
  uploadedBy: string;
  deployedAt?: string;
  deployedBy?: string;
}

export interface DeveloperApplicationMarketplacePackage {
  schemaVersion: 1;
  exportedAt: string;
  sourceApplicationId: string;
  application: {
    slug: string;
    displayName: string;
    description: string;
    icon?: string;
    iconColor?: string;
    applicationType: DeveloperApplicationType;
    authorizationProfile: DeveloperApplicationAuthorizationProfile;
    resourceSelection: DeveloperApplicationResourceSelection;
  };
  authorizationClients: Array<{
    displayName: string;
    clientType: DeveloperApplicationAuthorizationClientType;
    redirectUris: string[];
    corsOrigins: string[];
  }>;
  website?: {
    domainType: DeveloperApplicationHostingConfiguration["domainType"];
    contentSecurityPolicy?: string;
    asset?: {
      fileName: string;
      mediaType: "application/zip";
      sha256: string;
      contentBase64: string;
    };
  };
}

export interface DeveloperApplicationMarketplaceInstallRequest {
  projectId: string;
  installationId: string;
  package: DeveloperApplicationMarketplacePackage;
  subdomain?: string;
  customDomain?: string;
  parentFolderId?: string;
  ontologyId?: string;
  securityMarkingIds?: string[];
  /** Existing installation-owned target used only for governed Marketplace upgrades. */
  targetApplicationId?: string;
}

export interface DeveloperApplicationMarketplaceInstallResponse {
  ok: true;
  kind: "developer_application_marketplace_installation";
  generatedAt: string;
  application: DeveloperApplicationRecord;
  authorizationClients: DeveloperApplicationAuthorizationClientRecord[];
  domainApprovalRequired: boolean;
}

export interface DeveloperApplicationRecord {
  applicationId: string;
  projectId: string;
  parentFolderId?: string;
  ontologyId?: string;
  securityMarkingIds?: string[];
  slug: string;
  displayName: string;
  description: string;
  icon?: string;
  iconColor?: string;
  applicationType: DeveloperApplicationType;
  /** Legacy OAuth-only primitive shown separately from custom applications. */
  legacyOauthClient?: boolean;
  status: DeveloperApplicationStatus;
  revision: number;
  resourceSelection: DeveloperApplicationResourceSelection;
  authorizationProfile: DeveloperApplicationAuthorizationProfile;
  hosting?: DeveloperApplicationHostingConfiguration;
  latestReadySdkVersion?: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface DeveloperApplicationCreateRequest {
  projectId: string;
  parentFolderId?: string;
  ontologyId?: string;
  securityMarkingIds?: string[];
  slug?: string;
  displayName: string;
  description?: string;
  icon?: string;
  iconColor?: string;
  applicationType?: DeveloperApplicationType;
  legacyOauthClient?: boolean;
  authorizationProfile?: Partial<DeveloperApplicationAuthorizationProfile>;
}

export interface DeveloperApplicationUpdateRequest {
  expectedRevision: number;
  parentFolderId?: string | null;
  ontologyId?: string | null;
  securityMarkingIds?: string[];
  displayName?: string;
  description?: string;
  icon?: string;
  iconColor?: string;
  status?: Exclude<DeveloperApplicationStatus, "archived">;
  authorizationProfile?: Partial<DeveloperApplicationAuthorizationProfile>;
  hosting?: {
    subdomain?: string;
    customDomain?: string;
    bindingId?: string;
    contentSecurityPolicy?: string;
  } | null;
}

export interface DeveloperApplicationResourceSelectionRequest {
  expectedRevision: number;
  resources: Partial<DeveloperApplicationResourceSelection>;
}

export interface DeveloperApplicationArchiveRequest {
  expectedRevision: number;
}

export interface DeveloperApplicationAuthorizationClientRecord {
  clientId: string;
  applicationId: string;
  projectId: string;
  displayName: string;
  clientType: DeveloperApplicationAuthorizationClientType;
  authorizationMode: DeveloperApplicationAuthorizationProfile["mode"];
  principalId?: string;
  redirectUris: string[];
  corsOrigins: string[];
  status: DeveloperApplicationAuthorizationClientStatus;
  credentialVersion: number;
  secretConfigured: boolean;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  lastRotatedAt?: string;
  lastRotatedBy?: string;
  revokedAt?: string;
  revokedBy?: string;
}

export interface DeveloperApplicationAuthorizationClientCreateRequest {
  displayName: string;
  authorizationMode?: DeveloperApplicationAuthorizationProfile["mode"];
  principalId?: string;
  redirectUris?: string[];
  corsOrigins?: string[];
}

export interface DeveloperApplicationAuthorizationClientCredentialResponse {
  client: DeveloperApplicationAuthorizationClientRecord;
  clientSecret?: string;
}

export interface DeveloperApplicationAuthorizationClientTokenRequest extends DeveloperApplicationTokenIssueRequest {
  clientSecret: string;
}

export type DeveloperApplicationValidationSeverity = "error" | "warning";
export type DeveloperApplicationValidationCode =
  | "resource_not_found"
  | "resource_outside_project_scope"
  | "resource_dependency_missing"
  | "registry_invalid"
  | "selection_empty"
  | "type_fallback";

export interface DeveloperApplicationValidationIssue {
  severity: DeveloperApplicationValidationSeverity;
  code: DeveloperApplicationValidationCode;
  field: keyof DeveloperApplicationResourceSelection | "registry";
  resourceId?: string;
  dependencyId?: string;
  message: string;
}

export interface DeveloperApplicationValidationResult {
  ok: boolean;
  generatedAt: string;
  applicationId: string;
  projectId: string;
  normalizedSelection: DeveloperApplicationResourceSelection;
  sourceVersions: OsdkSourceVersions;
  issues: DeveloperApplicationValidationIssue[];
}

export interface OsdkSourceVersions {
  ontologyRegistryVersion: string;
  actionRegistryVersion: string;
  logicRegistryVersion: string;
}

export interface OsdkResourceManifest {
  schemaVersion: 1;
  applicationId: string;
  projectId: string;
  packageName: string;
  packageVersion: string;
  generatorVersion: string;
  selection: DeveloperApplicationResourceSelection;
  sourceVersions: OsdkSourceVersions;
  objectTypes: OntologyObjectTypeDefinition[];
  interfaceTypes: OntologyInterfaceDefinition[];
  links: OntologyLinkDefinition[];
  actionTypes: ActionTypeDefinition[];
  logicFunctions: LogicFunctionDefinition[];
  generatedAt: string;
}

export interface OsdkArtifactReference {
  backend: "local-fs" | "s3" | "oss";
  blobRef: string;
  fileName: string;
  mimeType: "application/gzip" | "application/zip";
  sha256: string;
  bytes: number;
}

export interface OsdkPackageArtifact {
  language: OsdkArtifactLanguage;
  ecosystem: OsdkPackageEcosystem;
  packageName: string;
  artifact: OsdkArtifactReference;
  distribution: OsdkInternalDistribution;
}

export interface OsdkCompatibilityChange {
  kind: "added" | "removed" | "changed";
  resourceKind:
    | "object_type"
    | "interface_type"
    | "link_type"
    | "action_type"
    | "logic_function"
    | "platform_operation"
    | "resource_alias";
  resourceId: string;
  detail: string;
  breaking: boolean;
}

export interface OsdkCompatibilityReport {
  level: OsdkCompatibilityLevel;
  requiredBump: OsdkCompatibilityLevel;
  previousVersion?: string;
  changes: OsdkCompatibilityChange[];
}

export interface OsdkCompatibilityAuditRecord {
  auditId: string;
  applicationId: string;
  projectId: string;
  versionId: string;
  semver: string;
  status: OsdkCompatibilityAuditStatus;
  sourceVersions: {
    packaged: OsdkSourceVersions;
    current: OsdkSourceVersions;
  };
  compatibility: OsdkCompatibilityReport;
  validationIssues: DeveloperApplicationValidationIssue[];
  auditedAt: string;
  auditedBy: string;
}

export interface DeveloperApplicationBindingRecord {
  bindingId: string;
  applicationId: string;
  projectId: string;
  kind: DeveloperApplicationBindingKind;
  targetResourceId: string;
  targetResourceType: string;
  targetResourceName: string;
  status: DeveloperApplicationBindingStatus;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  removedAt?: string;
  removedBy?: string;
}

export interface DeveloperApplicationBindingCreateRequest {
  kind: DeveloperApplicationBindingKind;
  targetResourceId: string;
}

export interface DeveloperApplicationUsageRecord {
  usageId: string;
  applicationId: string;
  projectId: string;
  versionId: string;
  semver: string;
  decision: DeveloperApplicationUsageDecision;
  operation: DeveloperApplicationRestrictionRequirement["operation"];
  /** Validated exact operation grant metadata; absent on legacy/discovery or malformed requests. */
  operationBinding?: DeveloperApplicationOperationBinding;
  resources: DeveloperApplicationRestrictionResource[];
  actor: string;
  tokenId: string;
  authorizationClientId?: string;
  reasonCode?: string;
  latencyMs?: number;
  recordedAt: string;
}

export interface DeveloperApplicationUsageDimensionSummary {
  id: string;
  authorized: number;
  denied: number;
  total: number;
}

export interface DeveloperApplicationUsageSummary {
  applicationId: string;
  projectId: string;
  generatedAt: string;
  authorized: number;
  denied: number;
  total: number;
  byOperation: DeveloperApplicationUsageDimensionSummary[];
  byReason: DeveloperApplicationUsageDimensionSummary[];
  records: DeveloperApplicationUsageRecord[];
}

export interface OsdkVersionRecord {
  versionId: string;
  applicationId: string;
  projectId: string;
  packageName: string;
  semver: string;
  status: OsdkVersionStatus;
  generatorVersion: string;
  resourceManifest: OsdkResourceManifest;
  sourceVersions: OsdkSourceVersions;
  snapshotSha256: string;
  artifact: OsdkArtifactReference;
  distribution?: OsdkInternalDistribution;
  artifacts?: OsdkPackageArtifact[];
  compatibility: OsdkCompatibilityReport;
  createdAt: string;
  createdBy: string;
}

export interface OsdkGenerationRequest {
  semver: string;
  expectedApplicationRevision: number;
  idempotencyKey: string;
}

export interface DeveloperApplicationTokenIssueRequest {
  semver?: string;
  ttlSeconds?: number;
}

export interface DeveloperApplicationTokenRecord {
  applicationToken: string;
  tokenType: "FoundryApplicationContext";
  applicationId: string;
  projectId: string;
  versionId: string;
  semver: string;
  manifestSha256: string;
  authorizationClientId?: string;
  authorizationClientCredentialVersion?: number;
  primaryCredentialSource?: "api_key" | "verified_session";
  issuedAt: string;
  expiresAt: string;
  requiresPlatformIdentity: true;
}

export type DeveloperApplicationLongLivedTokenStatus = "active" | "revoked";

export interface DeveloperApplicationLongLivedTokenCreateRequest {
  displayName: string;
  semver?: string;
  expiresInDays?: number;
}

export interface DeveloperApplicationLongLivedTokenSummary {
  tokenId: string;
  displayName: string;
  applicationId: string;
  projectId: string;
  versionId: string;
  semver: string;
  manifestSha256: string;
  actor: string;
  status: DeveloperApplicationLongLivedTokenStatus;
  issuedAt: string;
  expiresAt: string;
  createdBy: string;
  lastUsedAt?: string;
  revokedAt?: string;
  revokedBy?: string;
}

export interface DeveloperApplicationLongLivedTokenCredentialResponse {
  token: DeveloperApplicationLongLivedTokenSummary;
  applicationToken: string;
}

export type DeveloperApplicationRestrictedResourceKind =
  | "object_type"
  | "interface_type"
  | "link_type"
  | "action_type"
  | "logic_function";

export interface DeveloperApplicationRestrictionResource {
  kind: DeveloperApplicationRestrictedResourceKind;
  id: string;
}

export type DeveloperApplicationRestrictionRequirement = {
  operation: PlatformSdkOperationId; projectId?: string; resources?: DeveloperApplicationRestrictionResource[];
} | {
  operation: "platform.operation"; projectId: string; operationBinding: DeveloperApplicationOperationBinding; resources?: never;
} | {
  /** Validates the token envelope only; each catalog entry still requires current domain authorization. */
  operation: "platform.operations.discover"; projectId: string; resources?: never;
};

export interface DeveloperApplicationVerifiedContext {
  /** Exact current-selection / fixed-manifest intersection; this metadata does not grant domain access. */
  operationBindings?: DeveloperApplicationOperationBinding[];
  applicationId: string;
  projectId: string;
  versionId: string;
  semver: string;
  manifestSha256: string;
  tokenId: string;
  actor: string;
  authorizationClientId?: string;
  primaryCredentialSource?: "api_key" | "verified_session";
  authorizationMode: DeveloperApplicationAuthorizationProfile["mode"];
  expiresAt: string;
}

export interface OsdkInternalDistribution {
  registry: "foundry-internal";
  packageId: string;
  integrity: string;
  publishedAt: string;
  publishedBy: string;
}

export interface OsdkRegistryVersionSummary {
  versionId: string;
  semver: string;
  status: OsdkVersionStatus;
  generatorVersion: string;
  manifestSha256: string;
  artifactSha256: string;
  artifactBytes: number;
  integrity: string;
  compatibility: OsdkCompatibilityReport;
  publishedAt: string;
  publishedBy: string;
  artifactPath: string;
  artifacts?: OsdkRegistryArtifactSummary[];
}

export interface OsdkRegistryArtifactSummary {
  language: OsdkArtifactLanguage;
  ecosystem: OsdkPackageEcosystem;
  packageName: string;
  artifactSha256: string;
  artifactBytes: number;
  integrity: string;
  artifactPath: string;
}

export interface OsdkRegistryPackageRecord {
  packageId: string;
  registry: "foundry-internal";
  packageName: string;
  applicationId: string;
  applicationSlug: string;
  applicationDisplayName: string;
  projectId: string;
  latestVersion?: string;
  versions: OsdkRegistryVersionSummary[];
}

export interface OsdkGenerationRecord {
  generationId: string;
  applicationId: string;
  projectId: string;
  idempotencyKey: string;
  requestedSemver: string;
  status: OsdkGenerationStatus;
  attempt: number;
  queuedAt: string;
  startedAt?: string;
  finishedAt?: string;
  requestedBy: string;
  version?: OsdkVersionRecord;
  diagnostics: string[];
  problemCode?: string;
}

export interface DeveloperApplicationsResponse {
  ok: true;
  kind: "developer_applications";
  generatedAt: string;
  total: number;
  applications: DeveloperApplicationRecord[];
}

export interface DeveloperApplicationResponse {
  ok: true;
  kind: "developer_application";
  generatedAt: string;
  application: DeveloperApplicationRecord | null;
}

export interface DeveloperApplicationValidationResponse {
  ok: true;
  kind: "developer_application_validation";
  generatedAt: string;
  validation: DeveloperApplicationValidationResult;
}

export interface OsdkGenerationResponse {
  ok: true;
  kind: "osdk_generation";
  generatedAt: string;
  generation: OsdkGenerationRecord | null;
}

export interface DeveloperApplicationTokenResponse {
  ok: true;
  kind: "developer_application_token";
  generatedAt: string;
  token: DeveloperApplicationTokenRecord;
}

export interface DeveloperApplicationLongLivedTokensResponse {
  ok: true;
  kind: "developer_application_long_lived_tokens";
  generatedAt: string;
  total: number;
  tokens: DeveloperApplicationLongLivedTokenSummary[];
}

export interface DeveloperApplicationLongLivedTokenResponse {
  ok: true;
  kind: "developer_application_long_lived_token";
  generatedAt: string;
  token: DeveloperApplicationLongLivedTokenSummary;
}

export interface DeveloperApplicationLongLivedTokenCredentialApiResponse {
  ok: true;
  kind: "developer_application_long_lived_token_credential";
  generatedAt: string;
  credential: DeveloperApplicationLongLivedTokenCredentialResponse;
}

export interface DeveloperApplicationHostingAssetsResponse {
  ok: true;
  kind: "developer_application_hosting_assets";
  generatedAt: string;
  total: number;
  assets: DeveloperApplicationHostingAssetSummary[];
}

export interface DeveloperApplicationHostingAssetResponse {
  ok: true;
  kind: "developer_application_hosting_asset";
  generatedAt: string;
  asset: DeveloperApplicationHostingAssetSummary;
}

export interface DeveloperApplicationAuthorizationClientsResponse {
  ok: true;
  kind: "developer_application_authorization_clients";
  generatedAt: string;
  total: number;
  clients: DeveloperApplicationAuthorizationClientRecord[];
}

export interface DeveloperApplicationAuthorizationClientResponse {
  ok: true;
  kind: "developer_application_authorization_client";
  generatedAt: string;
  client: DeveloperApplicationAuthorizationClientRecord;
}

export interface DeveloperApplicationAuthorizationClientCredentialApiResponse {
  ok: true;
  kind: "developer_application_authorization_client_credential";
  generatedAt: string;
  credential: DeveloperApplicationAuthorizationClientCredentialResponse;
}

export interface OsdkRegistryPackagesResponse {
  ok: true;
  kind: "osdk_registry_packages";
  generatedAt: string;
  total: number;
  packages: OsdkRegistryPackageRecord[];
}

export interface OsdkRegistryPackageResponse {
  ok: true;
  kind: "osdk_registry_package";
  generatedAt: string;
  package: OsdkRegistryPackageRecord | null;
}

export interface OsdkVersionsResponse {
  ok: true;
  kind: "osdk_versions";
  generatedAt: string;
  total: number;
  versions: OsdkVersionRecord[];
}

export interface OsdkCompatibilityAuditsResponse {
  ok: true;
  kind: "osdk_compatibility_audits";
  generatedAt: string;
  total: number;
  audits: OsdkCompatibilityAuditRecord[];
}

export interface OsdkCompatibilityAuditResponse {
  ok: true;
  kind: "osdk_compatibility_audit";
  generatedAt: string;
  audit: OsdkCompatibilityAuditRecord;
}

export interface DeveloperApplicationBindingsResponse {
  ok: true;
  kind: "developer_application_bindings";
  generatedAt: string;
  total: number;
  bindings: DeveloperApplicationBindingRecord[];
}

export interface DeveloperApplicationBindingResponse {
  ok: true;
  kind: "developer_application_binding";
  generatedAt: string;
  binding: DeveloperApplicationBindingRecord;
}

export interface DeveloperApplicationUsageResponse {
  ok: true;
  kind: "developer_application_usage";
  generatedAt: string;
  usage: DeveloperApplicationUsageSummary;
}

export interface OsdkVersionResponse {
  ok: true;
  kind: "osdk_version";
  generatedAt: string;
  version: OsdkVersionRecord | null;
}
