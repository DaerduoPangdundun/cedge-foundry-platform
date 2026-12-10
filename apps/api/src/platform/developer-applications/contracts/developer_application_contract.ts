import { type DeveloperApplicationExecutionAuthorityReference } from "../developer_application_execution_authority.js";
import type { DeveloperApplicationOperationBinding } from "#shared/developer-applications";
import type { PlatformAgentStudioService } from "../../agents/platform_agent_contract.js";
import type { DeveloperApplicationArchiveRequest, DeveloperApplicationAuthorizationClientCreateRequest, DeveloperApplicationAuthorizationClientCredentialResponse, DeveloperApplicationAuthorizationClientRecord, DeveloperApplicationAuthorizationClientTokenRequest, DeveloperApplicationBindingCreateRequest, DeveloperApplicationBindingRecord, DeveloperApplicationCreateRequest, DeveloperApplicationLongLivedTokenCreateRequest, DeveloperApplicationLongLivedTokenCredentialResponse, DeveloperApplicationLongLivedTokenSummary, DeveloperApplicationMarketplaceInstallRequest, DeveloperApplicationMarketplaceInstallResponse, DeveloperApplicationMarketplacePackage, DeveloperApplicationHostingAssetSummary, DeveloperApplicationRecord, DeveloperApplicationResourceSelectionRequest, DeveloperApplicationRestrictionRequirement, DeveloperApplicationTokenIssueRequest, DeveloperApplicationTokenRecord, DeveloperApplicationUsageSummary, DeveloperApplicationUpdateRequest, DeveloperApplicationValidationResult, DeveloperApplicationVerifiedContext, OsdkCompatibilityAuditRecord, OsdkArtifactLanguage, OsdkArtifactReference, OsdkGenerationRecord, OsdkGenerationRequest, OsdkRegistryPackageRecord, OsdkVersionRecord, OsdkVersionStatus } from "#shared/developer-applications";
import type { PlatformPrincipalSource } from "#shared/identity";
import { type PlatformBlobStore } from "../../../core/persistence/platform_blob_store.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformActionService, PlatformLogicService } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformOntologyRegistryProvider } from "../../../ontology/registry/platform_ontology_registry.js";
import type { PlatformProjectResourcePersistence } from "../../projects/resources/platform_project_resource_persistence.js";
import { type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { type PlatformSecretStore } from "../../secrets/platform_secret_store.js";
import { type DeveloperApplicationPersistence } from "../developer_application_persistence.js";

export interface DeveloperApplicationAccessContext extends PlatformTenantScope {
  actor: string;
  actorGroups?: string[];
  actorPermissions?: string[];
  /** Server-verified markings granted to the acting principal. */
  actorMarkingIds?: string[];
  projectId?: string;
  principalSource?: PlatformPrincipalSource;
}

export interface DeveloperApplicationService {
  list(
    projectId: string,
    limit: number,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationRecord[]>;
  get(
    applicationId: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationRecord | null>;
  create(
    request: DeveloperApplicationCreateRequest,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationRecord>;
  update(
    applicationId: string,
    request: DeveloperApplicationUpdateRequest,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationRecord>;
  replaceResources(
    applicationId: string,
    request: DeveloperApplicationResourceSelectionRequest,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationRecord>;
  archive(
    applicationId: string,
    request: DeveloperApplicationArchiveRequest,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationRecord>;
  listAuthorizationClients(
    applicationId: string,
    limit: number,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationAuthorizationClientRecord[]>;
  createAuthorizationClient(
    applicationId: string,
    request: DeveloperApplicationAuthorizationClientCreateRequest,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationAuthorizationClientCredentialResponse>;
  rotateAuthorizationClient(
    applicationId: string,
    clientId: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationAuthorizationClientCredentialResponse>;
  revokeAuthorizationClient(
    applicationId: string,
    clientId: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationAuthorizationClientRecord>;
  exchangeAuthorizationClientToken(
    applicationId: string,
    clientId: string,
    request: DeveloperApplicationAuthorizationClientTokenRequest,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationTokenRecord>;
  validate(
    applicationId: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationValidationResult>;
  generate(
    applicationId: string,
    request: OsdkGenerationRequest,
    context: DeveloperApplicationAccessContext,
  ): Promise<OsdkGenerationRecord>;
  getGeneration(
    generationId: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<OsdkGenerationRecord | null>;
  listVersions(
    applicationId: string,
    limit: number,
    context: DeveloperApplicationAccessContext,
  ): Promise<OsdkVersionRecord[]>;
  getVersion(
    applicationId: string,
    semver: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<OsdkVersionRecord | null>;
  auditCompatibility(
    applicationId: string,
    semver: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<OsdkCompatibilityAuditRecord>;
  listCompatibilityAudits(
    applicationId: string,
    semver: string | undefined,
    limit: number,
    context: DeveloperApplicationAccessContext,
  ): Promise<OsdkCompatibilityAuditRecord[]>;
  updateVersionStatus(
    applicationId: string,
    semver: string,
    status: Exclude<OsdkVersionStatus, "ready">,
    context: DeveloperApplicationAccessContext,
  ): Promise<OsdkVersionRecord>;
  readArtifact(
    applicationId: string,
    semver: string,
    context: DeveloperApplicationAccessContext,
    language?: OsdkArtifactLanguage,
  ): Promise<{
    version: OsdkVersionRecord;
    artifact: OsdkArtifactReference;
    content: Buffer;
  }>;
  issueToken(
    applicationId: string,
    request: DeveloperApplicationTokenIssueRequest,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationTokenRecord>;
  listLongLivedTokens(
    applicationId: string,
    limit: number,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationLongLivedTokenSummary[]>;
  createLongLivedToken(
    applicationId: string,
    request: DeveloperApplicationLongLivedTokenCreateRequest,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationLongLivedTokenCredentialResponse>;
  revokeLongLivedToken(
    applicationId: string,
    tokenId: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationLongLivedTokenSummary>;
  listHostingAssets(
    applicationId: string,
    limit: number,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationHostingAssetSummary[]>;
  exportMarketplacePackage(
    applicationId: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationMarketplacePackage>;
  installMarketplacePackage(
    request: DeveloperApplicationMarketplaceInstallRequest,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationMarketplaceInstallResponse>;
  uploadHostingAsset(
    applicationId: string,
    input: { content: Buffer; fileName: string; mediaType: string },
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationHostingAssetSummary>;
  deployHostingAsset(
    applicationId: string,
    assetId: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationHostingAssetSummary>;
  approveHostingDomain(
    applicationId: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationRecord>;
  readHostingAssetFile(
    applicationId: string,
    assetId: string | "production",
    path: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<{
    content: Buffer;
    contentSecurityPolicy?: string;
    mediaType: string;
    path: string;
  }>;
  captureExecutionAuthority(token: string, requirement: DeveloperApplicationRestrictionRequirement,
    context: DeveloperApplicationAccessContext): Promise<DeveloperApplicationExecutionAuthorityReference>;
  authorizeExecutionAuthority(reference: DeveloperApplicationExecutionAuthorityReference, requirement: DeveloperApplicationRestrictionRequirement,
    context: DeveloperApplicationAccessContext): Promise<DeveloperApplicationVerifiedContext>;
  authorizeToken(
    token: string,
    requirement: DeveloperApplicationRestrictionRequirement,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationVerifiedContext>;
  usage(
    applicationId: string,
    limit: number,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationUsageSummary>;
  listBindings(
    applicationId: string,
    limit: number,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationBindingRecord[]>;
  createBinding(
    applicationId: string,
    request: DeveloperApplicationBindingCreateRequest,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationBindingRecord>;
  removeBinding(
    applicationId: string,
    bindingId: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<DeveloperApplicationBindingRecord>;
  listRegistryPackages(
    projectId: string,
    limit: number,
    context: DeveloperApplicationAccessContext,
  ): Promise<OsdkRegistryPackageRecord[]>;
  getRegistryPackage(
    applicationId: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<OsdkRegistryPackageRecord | null>;
}

export interface CreateDeveloperApplicationServiceOptions {
  resolveOperationBinding?: (binding: DeveloperApplicationOperationBinding, context: DeveloperApplicationAccessContext, options?: { mint?: boolean }) => Promise<void | import("#shared/platform-operations").PlatformOperationSdkGrant>;
  appRoot: string;
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  store?: DeveloperApplicationPersistence;
  blobStore?: PlatformBlobStore;
  secretStore?: PlatformSecretStore;
  ontology: PlatformOntologyRegistryProvider;
  actions: PlatformActionService;
  logic: PlatformLogicService;
  projectResources?: PlatformProjectResourcePersistence;
  agents?: Pick<PlatformAgentStudioService, "get">;
  now?: () => string;
  tokenSecret?: string;
}
