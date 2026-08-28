import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import JSZip from "jszip";
import { DEVELOPER_APPLICATION_RESOURCE_LIMIT } from "#shared/developer-applications";
import type {
  ActionTypeDefinition,
  ActionTypeRegistryResponse,
} from "#shared/actions";
import type {
  DeveloperApplicationArchiveRequest,
  DeveloperApplicationAuthorizationClientCreateRequest,
  DeveloperApplicationAuthorizationClientCredentialResponse,
  DeveloperApplicationAuthorizationClientRecord,
  DeveloperApplicationAuthorizationClientTokenRequest,
  DeveloperApplicationAuthorizationProfile,
  DeveloperApplicationBindingCreateRequest,
  DeveloperApplicationBindingRecord,
  DeveloperApplicationCreateRequest,
  DeveloperApplicationLongLivedTokenCreateRequest,
  DeveloperApplicationLongLivedTokenCredentialResponse,
  DeveloperApplicationLongLivedTokenSummary,
  DeveloperApplicationMarketplaceInstallRequest,
  DeveloperApplicationMarketplaceInstallResponse,
  DeveloperApplicationMarketplacePackage,
  DeveloperApplicationHostingAssetSummary,
  DeveloperApplicationRecord,
  DeveloperApplicationResourceSelection,
  DeveloperApplicationResourceSelectionRequest,
  DeveloperApplicationRestrictedResourceKind,
  DeveloperApplicationRestrictionRequirement,
  DeveloperApplicationSharingRole,
  DeveloperApplicationTokenIssueRequest,
  DeveloperApplicationTokenRecord,
  DeveloperApplicationUsageRecord,
  DeveloperApplicationUsageSummary,
  DeveloperApplicationUpdateRequest,
  DeveloperApplicationValidationIssue,
  DeveloperApplicationValidationResult,
  DeveloperApplicationVerifiedContext,
  OsdkCompatibilityChange,
  OsdkCompatibilityAuditRecord,
  OsdkCompatibilityLevel,
  OsdkCompatibilityReport,
  OsdkArtifactLanguage,
  OsdkArtifactReference,
  OsdkGenerationRecord,
  OsdkGenerationRequest,
  OsdkRegistryPackageRecord,
  OsdkRegistryVersionSummary,
  OsdkResourceManifest,
  OsdkVersionRecord,
  OsdkVersionStatus,
  PlatformSdkOperationId,
} from "#shared/developer-applications";
import type { PlatformPrincipalSource } from "#shared/identity";
import type {
  LogicFunctionDefinition,
  LogicRegistryResponse,
} from "#shared/logic";
import type {
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse,
} from "#shared/ontology";
import {
  OSDK_GENERATOR_VERSION,
  canonicalJson,
  generateJavaOsdkPackage,
  generateOsdkPackage,
  generatePythonOsdkPackage,
  osdkManifestSha256,
} from "#osdk-generator";
import {
  createPlatformBlobStore,
  type PlatformBlobStore,
} from "../../core/persistence/platform_blob_store.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type {
  PlatformActionService,
  PlatformLogicService,
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformOntologyRegistryProvider } from "../../ontology/registry/platform_ontology_registry.js";
import type { PlatformProjectResourcePersistence } from "../projects/platform_project_resource_persistence.js";
import {
  platformTenantScope,
  type PlatformTenantScope,
} from "../tenancy/platform_tenant_scope.js";
import {
  createPlatformSecretStore,
  safeSecretRefSegment,
  withCompensatedPlatformSecretDelete,
  withCompensatedPlatformSecretDeletes,
  withCompensatedPlatformSecretPut,
  type PlatformSecretStore,
} from "../secrets/platform_secret_store.js";
import {
  createMemoryDeveloperApplicationPersistence,
  type DeveloperApplicationAuditEvent,
  type DeveloperApplicationPersistence,
  type StoredDeveloperApplicationAuthorizationClient,
  type StoredDeveloperApplicationLongLivedToken,
  type StoredDeveloperApplicationHostingAsset,
} from "./developer_application_persistence.js";
import {
  configureDeveloperApplicationTokenSecret,
  issueDeveloperApplicationToken,
  verifyDeveloperApplicationToken,
  type DeveloperApplicationTokenClaims,
} from "./developer_application_token.js";

const MAX_OSDK_ARTIFACT_BYTES = 64 * 1024 * 1024;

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
  now?: () => string;
  tokenSecret?: string;
}

export class DeveloperApplicationError extends Error {
  readonly details: Record<string, unknown>;

  constructor(
    message: string,
    readonly status = 400,
    code = "DEVELOPER_APPLICATION_ERROR",
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.details = { code, ...details };
  }
}

const SAFE_ID_RE = /^[A-Za-z0-9_.:-]+$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_.:-]{8,160}$/;
const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/;
const LONG_LIVED_TOKEN_PREFIX = "falt1";
const DEFAULT_LONG_LIVED_TOKEN_DAYS = 90;
const MAX_LONG_LIVED_TOKEN_DAYS = 365;
const MAX_HOSTING_ARCHIVE_BYTES = 64 * 1024 * 1024;
const MAX_HOSTING_EXPANDED_BYTES = 256 * 1024 * 1024;
const MAX_HOSTING_ARCHIVE_ENTRIES = 5_000;
const ALL_PLATFORM_OPERATIONS: PlatformSdkOperationId[] = [
  "objects.query",
  "objects.read",
  "objects.traverse",
  "actions.validate",
  "actions.propose",
  "logic.run",
];

export function createDeveloperApplicationService(
  options: CreateDeveloperApplicationServiceOptions,
): DeveloperApplicationService {
  const storage = options.storage ?? {};
  const namespace = persistenceNamespace(storage.namespace);
  const persistence = options.persistence;
  const store =
    options.store ??
    persistence?.developerApplications ??
    createMemoryDeveloperApplicationPersistence({
      appendAudit: persistence
        ? async (event) =>
            persistence.appendEvent({
              namespace,
              area: "developer-applications",
              ...event,
            })
        : undefined,
    });
  const blobStore =
    options.blobStore ?? createPlatformBlobStore(options.appRoot, storage);
  const secretStore =
    options.secretStore ??
    (persistence
      ? createPlatformSecretStore(options.appRoot, storage, persistence)
      : undefined);
  const projectResources =
    options.projectResources ?? persistence?.projectResources;
  const now = options.now ?? (() => new Date().toISOString());
  let applicationTokenSecret = options.tokenSecret;
  const signingSecret = () =>
    (applicationTokenSecret ??= configureDeveloperApplicationTokenSecret(
      options.appRoot,
    ));

  const tenant = (context: DeveloperApplicationAccessContext) =>
    platformTenantScope(context);

  const applicationAllowsContext = (
    application: DeveloperApplicationRecord,
    context: DeveloperApplicationAccessContext,
  ): boolean => {
    const scope = tenant(context);
    if (!contextAllowsProject(application.projectId, context)) return false;
    if (
      application.authorizationProfile.sharedOrganizationIds?.length &&
      !application.authorizationProfile.sharedOrganizationIds.includes(
        scope.organizationId,
      )
    )
      return false;
    return (
      !application.authorizationProfile.sharedPrincipalIds?.length ||
      application.authorizationProfile.sharedPrincipalIds.some(
        (principalId) =>
          principalId === context.actor ||
          context.actorGroups?.includes(principalId),
      )
    );
  };

  const requireApplication = async (
    applicationId: string,
    context: DeveloperApplicationAccessContext,
    permission: "view" | "edit" = "view",
  ) => {
    assertSafeId(applicationId, "application id");
    const storedApplication = await store.getApplication(
      namespace,
      applicationId,
      tenant(context),
    );
    const application = storedApplication
      ? normalizeLoadedApplication(storedApplication)
      : null;
    if (!application || !contextAllowsProject(application.projectId, context)) {
      throw new DeveloperApplicationError(
        "developer application not found",
        404,
        "APPLICATION_NOT_FOUND",
      );
    }
    if (
      application.authorizationProfile.sharedOrganizationIds?.length &&
      !application.authorizationProfile.sharedOrganizationIds.includes(
        tenant(context).organizationId,
      )
    ) {
      throw new DeveloperApplicationError(
        "application is not shared with this organization",
        403,
        "APPLICATION_ORGANIZATION_FORBIDDEN",
      );
    }
    const matchingPrincipals = [
      context.actor,
      ...(context.actorGroups ?? []),
    ].filter((principalId) =>
      application.authorizationProfile.sharedPrincipalIds?.includes(
        principalId,
      ),
    );
    if (
      application.authorizationProfile.sharedPrincipalIds?.length &&
      !matchingPrincipals.length
    ) {
      throw new DeveloperApplicationError(
        "application is not shared with this principal",
        403,
        "APPLICATION_PRINCIPAL_FORBIDDEN",
      );
    }
    if (
      permission === "edit" &&
      application.authorizationProfile.sharedPrincipalIds?.length
    ) {
      const roles = application.authorizationProfile.sharedPrincipalRoles ?? {};
      const effectiveRoles = matchingPrincipals.map(
        (principalId) =>
          roles[principalId] ??
          (principalId === application.createdBy ? "owner" : "editor"),
      );
      if (
        !effectiveRoles.some((role) => role === "owner" || role === "editor")
      ) {
        throw new DeveloperApplicationError(
          "application role does not allow editing",
          403,
          "APPLICATION_EDIT_FORBIDDEN",
        );
      }
    }
    return application;
  };

  const withApplicationLock = async <T>(
    applicationId: string,
    context: DeveloperApplicationAccessContext,
    task: () => Promise<T>,
  ): Promise<T> => {
    const scope = tenant(context);
    const key = [
      namespace,
      scope.organizationId,
      scope.spaceId,
      "developer-application",
      applicationId,
    ].join(":");
    return persistence?.withAdvisoryLock
      ? persistence.withAdvisoryLock(key, task, { timeoutMs: 5_000 })
      : task();
  };

  const withApplicationSlugLock = async <T>(
    projectId: string,
    slug: string,
    context: DeveloperApplicationAccessContext,
    task: () => Promise<T>,
  ): Promise<T> => {
    const scope = tenant(context);
    const key = [
      namespace,
      scope.organizationId,
      scope.spaceId,
      "developer-application-slug",
      projectId,
      slug,
    ].join(":");
    return persistence?.withAdvisoryLock
      ? persistence.withAdvisoryLock(key, task, { timeoutMs: 5_000 })
      : task();
  };

  const appendAudit = async (
    eventType: string,
    applicationId: string,
    context: DeveloperApplicationAccessContext,
    payload: Record<string, unknown>,
  ) => {
    if (!persistence) return;
    await persistence.appendEvent({
      namespace,
      area: "developer-applications",
      eventType,
      recordId: applicationId,
      payload: {
        at: now(),
        actor: context.actor,
        applicationId,
        ...tenant(context),
        ...payload,
      },
    });
  };

  const auditEvent = (
    eventType: string,
    applicationId: string,
    context: DeveloperApplicationAccessContext,
    payload: Record<string, unknown>,
  ): DeveloperApplicationAuditEvent => ({
    eventType,
    recordId: applicationId,
    payload: {
      at: now(),
      actor: context.actor,
      applicationId,
      ...tenant(context),
      ...payload,
    },
  });

  const saveUsage = async (
    decision: DeveloperApplicationUsageRecord["decision"],
    claims: {
      applicationId: string;
      projectId: string;
      versionId: string;
      semver: string;
      tokenId: string;
      actor: string;
      authorizationClientId?: string;
    },
    requirement: DeveloperApplicationRestrictionRequirement,
    context: DeveloperApplicationAccessContext,
    reasonCode?: string,
    latencyMs?: number,
  ): Promise<void> => {
    const recordedAt = now();
    const usage: DeveloperApplicationUsageRecord = {
      usageId: `developer-application-usage-${randomUUID()}`,
      applicationId: claims.applicationId,
      projectId: claims.projectId,
      versionId: claims.versionId,
      semver: claims.semver,
      decision,
      operation: requirement.operation,
      resources: requirement.resources ?? [],
      actor: context.actor,
      tokenId: claims.tokenId,
      ...(claims.authorizationClientId
        ? { authorizationClientId: claims.authorizationClientId }
        : {}),
      ...(reasonCode ? { reasonCode } : {}),
      ...(latencyMs !== undefined
        ? { latencyMs: Math.max(0, Math.round(latencyMs * 100) / 100) }
        : {}),
      recordedAt,
    };
    await store.saveUsage(namespace, usage, tenant(context));
  };

  const validateSelection = async (
    application: DeveloperApplicationRecord,
    context: DeveloperApplicationAccessContext,
  ): Promise<ValidationSnapshot> => {
    const selection = normalizeSelection(application.resourceSelection);
    const ontology = options.ontology.registry({
      scope: "project",
      projectId: application.projectId,
    });
    const actions = options.actions.registryForScope({
      scope: "project",
      projectId: application.projectId,
    });
    const logic = await options.logic.registry(tenant(context));
    const visibleLogicFunctions = logic.functions.filter(
      (fn) =>
        !fn.projectBinding ||
        fn.projectBinding.projectId === application.projectId,
    );
    const issues = resourceSelectionIssues(
      application,
      selection,
      ontology,
      actions,
      logic,
      visibleLogicFunctions,
    );
    return {
      result: {
        ok: !issues.some((issue) => issue.severity === "error"),
        generatedAt: now(),
        applicationId: application.applicationId,
        projectId: application.projectId,
        normalizedSelection: selection,
        sourceVersions: {
          ontologyRegistryVersion: ontology.version,
          actionRegistryVersion: actions.version,
          logicRegistryVersion: logic.version,
        },
        issues,
      },
      ontology,
      actions,
      logicFunctions: visibleLogicFunctions,
    };
  };

  const requireAuthorizationClient = async (
    applicationId: string,
    clientId: string,
    context: DeveloperApplicationAccessContext,
    permission: "view" | "edit" = "view",
  ): Promise<StoredDeveloperApplicationAuthorizationClient> => {
    await requireApplication(applicationId, context, permission);
    const client = await store.getAuthorizationClient(
      namespace,
      applicationId,
      requiredSafeId(clientId, "authorization client id"),
      tenant(context),
    );
    if (!client || !contextAllowsProject(client.projectId, context)) {
      throw new DeveloperApplicationError(
        "authorization client not found",
        404,
        "AUTHORIZATION_CLIENT_NOT_FOUND",
      );
    }
    return client;
  };

  const requiredSecretStore = (): PlatformSecretStore => {
    if (!secretStore) {
      throw new DeveloperApplicationError(
        "platform secret storage is required for confidential authorization clients",
        503,
        "AUTHORIZATION_CLIENT_SECRET_STORE_UNAVAILABLE",
      );
    }
    return secretStore;
  };

  const issueBoundToken = async (
    application: DeveloperApplicationRecord,
    request: DeveloperApplicationTokenIssueRequest,
    context: DeveloperApplicationAccessContext,
    authorizationClient?: StoredDeveloperApplicationAuthorizationClient,
  ): Promise<DeveloperApplicationTokenRecord> => {
    if (application.status !== "active") {
      throw new DeveloperApplicationError(
        "developer application is not active",
        409,
        "APPLICATION_NOT_ACTIVE",
      );
    }
    const semver = request.semver
      ? requiredSemver(request.semver)
      : application.latestReadySdkVersion;
    if (!semver)
      throw new DeveloperApplicationError(
        "developer application has no ready SDK version",
        409,
        "SDK_VERSION_NOT_READY",
      );
    const version = await store.getVersion(
      namespace,
      application.applicationId,
      semver,
      tenant(context),
    );
    if (!version)
      throw new DeveloperApplicationError(
        "SDK version not found",
        404,
        "SDK_VERSION_NOT_FOUND",
      );
    if (version.status === "revoked") {
      throw new DeveloperApplicationError(
        "SDK version is revoked",
        403,
        "SDK_VERSION_REVOKED",
      );
    }
    const scope = tenant(context);
    const primaryCredentialSource = verifiedCredentialSource(
      context.principalSource,
    );
    let issued: ReturnType<typeof issueDeveloperApplicationToken>;
    try {
      issued = issueDeveloperApplicationToken(
        {
          actor: context.actor,
          applicationId: application.applicationId,
          projectId: application.projectId,
          versionId: version.versionId,
          semver: version.semver,
          manifestSha256: version.snapshotSha256,
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          authorizationMode:
            authorizationClient?.authorizationMode ??
            application.authorizationProfile.mode,
          ...(primaryCredentialSource ? { primaryCredentialSource } : {}),
          ...(authorizationClient
            ? {
                authorizationClientId: authorizationClient.clientId,
                authorizationClientCredentialVersion:
                  authorizationClient.credentialVersion,
              }
            : {}),
          ttlSeconds: request.ttlSeconds,
        },
        signingSecret(),
        new Date(now()),
      );
    } catch (error) {
      throw new DeveloperApplicationError(
        error instanceof Error
          ? error.message
          : "invalid application token request",
        400,
        "INVALID_APPLICATION_TOKEN_REQUEST",
      );
    }
    const record: DeveloperApplicationTokenRecord = {
      applicationToken: issued.token,
      tokenType: "FoundryApplicationContext",
      applicationId: application.applicationId,
      projectId: application.projectId,
      versionId: version.versionId,
      semver: version.semver,
      manifestSha256: version.snapshotSha256,
      ...(authorizationClient
        ? {
            authorizationClientId: authorizationClient.clientId,
            authorizationClientCredentialVersion:
              authorizationClient.credentialVersion,
          }
        : {}),
      ...(primaryCredentialSource ? { primaryCredentialSource } : {}),
      issuedAt: new Date(issued.claims.issuedAt * 1000).toISOString(),
      expiresAt: new Date(issued.claims.expiresAt * 1000).toISOString(),
      requiresPlatformIdentity: true,
    };
    await appendAudit(
      "developer-application.token-issued",
      application.applicationId,
      context,
      {
        authorizationMode: issued.claims.authorizationMode,
        authorizationClientId: authorizationClient?.clientId,
        credentialVersion: authorizationClient?.credentialVersion,
        expiresAt: record.expiresAt,
        primaryCredentialSource,
        semver: version.semver,
        tokenId: issued.claims.tokenId,
        versionId: version.versionId,
      },
    );
    return record;
  };

  const resolveLongLivedToken = async (
    credential: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<{
    claims: DeveloperApplicationTokenClaims;
    stored: StoredDeveloperApplicationLongLivedToken;
  }> => {
    const parts = credential.split(".");
    if (
      parts.length !== 4 ||
      parts[0] !== LONG_LIVED_TOKEN_PREFIX ||
      credential.length > 2_048
    ) {
      throw new DeveloperApplicationError(
        "invalid long-lived application token",
        401,
        "APPLICATION_TOKEN_INVALID",
      );
    }
    let applicationId: string;
    let tokenId: string;
    try {
      applicationId = Buffer.from(parts[1]!, "base64url").toString("utf8");
      tokenId = Buffer.from(parts[2]!, "base64url").toString("utf8");
      assertSafeId(applicationId, "application id");
      assertSafeId(tokenId, "token id");
    } catch {
      throw new DeveloperApplicationError(
        "invalid long-lived application token",
        401,
        "APPLICATION_TOKEN_INVALID",
      );
    }
    const stored = await store.getLongLivedToken(
      namespace,
      applicationId,
      tokenId,
      tenant(context),
    );
    if (
      !stored ||
      !constantTimeTextEqual(
        stored.tokenHash,
        createHash("sha256").update(credential).digest("hex"),
      )
    ) {
      throw new DeveloperApplicationError(
        "invalid long-lived application token",
        401,
        "APPLICATION_TOKEN_INVALID",
      );
    }
    if (stored.status !== "active") {
      throw new DeveloperApplicationError(
        "long-lived application token is revoked",
        403,
        "APPLICATION_TOKEN_REVOKED",
      );
    }
    const expiresAt = Math.floor(new Date(stored.expiresAt).getTime() / 1_000);
    if (
      !Number.isFinite(expiresAt) ||
      expiresAt <= Math.floor(new Date(now()).getTime() / 1_000)
    ) {
      throw new DeveloperApplicationError(
        "long-lived application token expired",
        401,
        "APPLICATION_TOKEN_EXPIRED",
      );
    }
    return {
      stored,
      claims: {
        version: 1,
        tokenId: stored.tokenId,
        actor: stored.actor,
        applicationId: stored.applicationId,
        projectId: stored.projectId,
        versionId: stored.versionId,
        semver: stored.semver,
        manifestSha256: stored.manifestSha256,
        organizationId: stored.organizationId,
        spaceId: stored.spaceId,
        authorizationMode: stored.authorizationMode,
        issuedAt: Math.floor(new Date(stored.issuedAt).getTime() / 1_000),
        expiresAt,
      },
    };
  };

  const registryPackageFor = async (
    application: DeveloperApplicationRecord,
    context: DeveloperApplicationAccessContext,
  ): Promise<OsdkRegistryPackageRecord | null> => {
    const versions = (
      await store.listAllVersions(
        namespace,
        application.applicationId,
        tenant(context),
      )
    ).sort((left, right) =>
      compareSemver(parseSemver(right.semver), parseSemver(left.semver)),
    );
    if (!versions.length) return null;
    const summaries = versions.map((version): OsdkRegistryVersionSummary => {
      const distribution = version.distribution ?? {
        registry: "foundry-internal" as const,
        packageId: osdkRegistryPackageId(application.applicationId),
        integrity: sha256Integrity(version.artifact.sha256),
        publishedAt: version.createdAt,
        publishedBy: version.createdBy,
      };
      const packageArtifacts = osdkPackageArtifacts(version);
      return {
        versionId: version.versionId,
        semver: version.semver,
        status: version.status,
        generatorVersion: version.generatorVersion,
        manifestSha256: version.snapshotSha256,
        artifactSha256: version.artifact.sha256,
        artifactBytes: version.artifact.bytes,
        integrity: distribution.integrity,
        compatibility: version.compatibility,
        publishedAt: distribution.publishedAt,
        publishedBy: distribution.publishedBy,
        artifactPath: osdkRegistryArtifactPath(application, version.semver),
        artifacts: packageArtifacts.map((entry) => ({
          language: entry.language,
          ecosystem: entry.ecosystem,
          packageName: entry.packageName,
          artifactSha256: entry.artifact.sha256,
          artifactBytes: entry.artifact.bytes,
          integrity: entry.distribution.integrity,
          artifactPath: osdkRegistryArtifactPath(
            application,
            version.semver,
            entry.language,
          ),
        })),
      };
    });
    return {
      packageId:
        versions[0]?.distribution?.packageId ??
        osdkRegistryPackageId(application.applicationId),
      registry: "foundry-internal",
      packageName: versions[0]!.packageName,
      applicationId: application.applicationId,
      applicationSlug: application.slug,
      applicationDisplayName: application.displayName,
      projectId: application.projectId,
      ...(summaries.find((version) => version.status === "ready")?.semver
        ? {
            latestVersion: summaries.find(
              (version) => version.status === "ready",
            )!.semver,
          }
        : {}),
      versions: summaries,
    };
  };

  const service: DeveloperApplicationService = {
    list: async (projectId, limit, context) => {
      assertSafeId(projectId, "project id");
      if (!contextAllowsProject(projectId, context)) return [];
      return (
        await store.listApplications(
          namespace,
          projectId,
          boundedLimit(limit),
          tenant(context),
        )
      )
        .map(normalizeLoadedApplication)
        .filter((application) =>
          applicationAllowsContext(application, context),
        );
    },
    get: async (applicationId, context) => {
      const storedApplication = await store.getApplication(
        namespace,
        requiredSafeId(applicationId, "application id"),
        tenant(context),
      );
      const application = storedApplication
        ? normalizeLoadedApplication(storedApplication)
        : null;
      return application && applicationAllowsContext(application, context)
        ? application
        : null;
    },
    create: async (request, context) => {
      const projectId = requiredSafeId(request.projectId, "project id");
      if (!contextAllowsProject(projectId, context)) {
        throw new DeveloperApplicationError(
          "developer application project access is forbidden",
          403,
          "APPLICATION_PROJECT_FORBIDDEN",
        );
      }
      const displayName = requiredText(request.displayName, "displayName");
      const slug = normalizeSlug(request.slug ?? displayName);
      return withApplicationSlugLock(projectId, slug, context, async () => {
        const existing = await store.findActiveApplicationBySlug(
          namespace,
          projectId,
          slug,
          tenant(context),
        );
        if (existing) {
          throw new DeveloperApplicationError(
            "developer application slug already exists in project",
            409,
            "APPLICATION_SLUG_CONFLICT",
            { slug },
          );
        }
        const at = now();
        const applicationType =
          request.applicationType === "backend_service" ||
          request.applicationType === "client_and_backend"
            ? request.applicationType
            : "client";
        const application: DeveloperApplicationRecord = {
          applicationId: `developer-app-${randomUUID()}`,
          projectId,
          ...(request.parentFolderId
            ? { parentFolderId: requiredSafeId(request.parentFolderId, "parent folder id") }
            : {}),
          ...(request.ontologyId
            ? { ontologyId: requiredSafeId(request.ontologyId, "ontology id") }
            : {}),
          ...(request.securityMarkingIds?.length
            ? { securityMarkingIds: authorizedSecurityMarkings(request.securityMarkingIds, context) }
            : {}),
          slug,
          displayName,
          description: text(request.description) ?? "",
          icon: applicationIcon(request.icon),
          iconColor: applicationIconColor(request.iconColor),
          applicationType,
          ...(request.legacyOauthClient ? { legacyOauthClient: true } : {}),
          status: "draft",
          revision: 1,
          resourceSelection: emptySelection(),
          authorizationProfile: normalizeAuthorizationProfile(
            {
              ...request.authorizationProfile,
              ...(request.legacyOauthClient
                ? { restrictionMode: "unrestricted" as const }
                : {}),
              sharedOrganizationIds: request.authorizationProfile
                ?.sharedOrganizationIds ?? [tenant(context).organizationId],
              sharedPrincipalIds: request.authorizationProfile
                ?.sharedPrincipalIds ?? [context.actor],
              sharedPrincipalRoles: request.authorizationProfile
                ?.sharedPrincipalRoles ?? { [context.actor]: "owner" },
            },
            applicationType,
          ),
          createdAt: at,
          createdBy: context.actor,
          updatedAt: at,
          updatedBy: context.actor,
        };
        await store.commitApplicationMutation(
          namespace,
          application,
          auditEvent(
            "developer-application.created",
            application.applicationId,
            context,
            { projectId, revision: 1 },
          ),
          tenant(context),
        );
        return application;
      });
    },
    update: (applicationId, request, context) =>
      withApplicationLock(applicationId, context, async () => {
        const existing = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertRevision(existing, request.expectedRevision);
        assertMutable(existing);
        const at = now();
        const authorizationProfile = request.authorizationProfile
          ? normalizeAuthorizationProfile(
              {
                ...existing.authorizationProfile,
                ...request.authorizationProfile,
              },
              existing.applicationType,
            )
          : existing.authorizationProfile;
        const switchingToUnrestricted =
          existing.authorizationProfile.restrictionMode !== "unrestricted" &&
          authorizationProfile.restrictionMode === "unrestricted";
        let hosting = existing.hosting;
        if (request.hosting === null) {
          hosting = undefined;
        } else if (request.hosting) {
          if (existing.applicationType !== "client") {
            throw new DeveloperApplicationError(
              "website hosting is only available for client-facing applications",
              409,
              "HOSTING_CLIENT_APPLICATION_REQUIRED",
            );
          }
          const domain = requiredHostingDomain(request.hosting);
          const hostedBindings = (
            await store.listAllBindings(
              namespace,
              applicationId,
              tenant(context),
            )
          ).filter(
            (binding) =>
              binding.kind === "hosted_application" &&
              binding.status === "active",
          );
          const binding = request.hosting.bindingId
            ? hostedBindings.find(
                (entry) => entry.bindingId === request.hosting?.bindingId,
              )
            : undefined;
          if (request.hosting.bindingId && !binding) {
            throw new DeveloperApplicationError(
              "the selected hosted application binding is unavailable",
              409,
              "HOSTED_APPLICATION_BINDING_REQUIRED",
            );
          }
          const hostname =
            domain.domainType === "custom_domain"
              ? domain.customDomain!
              : `${domain.subdomain}.foundry.local`;
          const sameApprovedDomain =
            existing.hosting?.hostname === hostname &&
            existing.hosting.bindingId === binding?.bindingId &&
            existing.hosting.status === "ready";
          hosting = {
            ...domain,
            hostname,
            url: `https://${hostname}`,
            status: sameApprovedDomain ? "ready" : "pending_approval",
            ...(binding ? { bindingId: binding.bindingId } : {}),
            requestedAt: sameApprovedDomain
              ? existing.hosting!.requestedAt
              : at,
            requestedBy: sameApprovedDomain
              ? existing.hosting!.requestedBy
              : context.actor,
            environment: "local",
            ...(sameApprovedDomain && existing.hosting?.approvedAt
              ? {
                  approvedAt: existing.hosting.approvedAt,
                  approvedBy: existing.hosting.approvedBy,
                  ...(existing.hosting.productionAssetId
                    ? { productionAssetId: existing.hosting.productionAssetId }
                    : {}),
                }
              : {}),
            ...(request.hosting.contentSecurityPolicy !== undefined
              ? {
                  contentSecurityPolicy: boundedCsp(
                    request.hosting.contentSecurityPolicy,
                  ),
                }
              : existing.hosting?.contentSecurityPolicy
                ? {
                    contentSecurityPolicy:
                      existing.hosting.contentSecurityPolicy,
                  }
                : {}),
          };
        }
        const updated: DeveloperApplicationRecord = {
          ...existing,
          ...(request.parentFolderId !== undefined
            ? {
                parentFolderId: request.parentFolderId === null
                  ? undefined
                  : requiredSafeId(request.parentFolderId, "parent folder id"),
              }
            : {}),
          ...(request.ontologyId !== undefined
            ? {
                ontologyId: request.ontologyId === null
                  ? undefined
                  : requiredSafeId(request.ontologyId, "ontology id"),
              }
            : {}),
          ...(request.securityMarkingIds !== undefined
            ? { securityMarkingIds: authorizedSecurityMarkings(request.securityMarkingIds, context) }
            : {}),
          ...(request.displayName !== undefined
            ? { displayName: requiredText(request.displayName, "displayName") }
            : {}),
          ...(request.description !== undefined
            ? { description: text(request.description) ?? "" }
            : {}),
          ...(request.icon !== undefined
            ? { icon: applicationIcon(request.icon) }
            : {}),
          ...(request.iconColor !== undefined
            ? { iconColor: applicationIconColor(request.iconColor) }
            : {}),
          ...(request.status ? { status: request.status } : {}),
          ...(request.authorizationProfile ? { authorizationProfile } : {}),
          ...(request.hosting !== undefined ? { hosting } : {}),
          ...(switchingToUnrestricted
            ? {
                resourceSelection: {
                  ...existing.resourceSelection,
                  platformOperations: [],
                },
              }
            : {}),
          revision: existing.revision + 1,
          updatedAt: at,
          updatedBy: context.actor,
        };
        await store.commitApplicationMutation(
          namespace,
          updated,
          auditEvent("developer-application.updated", applicationId, context, {
            restrictionMode: updated.authorizationProfile.restrictionMode,
            revision: updated.revision,
            ...(switchingToUnrestricted
              ? { platformOperationRestrictionsRemoved: true }
              : {}),
            ...(request.hosting !== undefined
              ? { hosting: hosting ?? null }
              : {}),
          }),
          tenant(context),
        );
        return updated;
      }),
    replaceResources: (applicationId, request, context) =>
      withApplicationLock(applicationId, context, async () => {
        const existing = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertRevision(existing, request.expectedRevision);
        assertMutable(existing);
        const resourceSelection = normalizeSelection({
          ...request.resources,
          ...(existing.authorizationProfile.restrictionMode === "unrestricted"
            ? { platformOperations: [] }
            : {}),
        });
        assertSelectionWithinLimit(resourceSelection);
        const updated: DeveloperApplicationRecord = {
          ...existing,
          resourceSelection,
          revision: existing.revision + 1,
          updatedAt: now(),
          updatedBy: context.actor,
        };
        await store.commitApplicationMutation(
          namespace,
          updated,
          auditEvent(
            "developer-application.resources-replaced",
            applicationId,
            context,
            {
              revision: updated.revision,
              resources: updated.resourceSelection,
            },
          ),
          tenant(context),
        );
        return updated;
      }),
    archive: (applicationId, request, context) =>
      withApplicationLock(applicationId, context, async () => {
        const existing = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertRevision(existing, request.expectedRevision);
        const archivedAt = now();
        const authorizationClients = await store.listAllAuthorizationClients(
          namespace,
          applicationId,
          tenant(context),
        );
        const revokedClients = authorizationClients
          .filter((entry) => entry.status === "active")
          .map((client): StoredDeveloperApplicationAuthorizationClient => ({
            ...client,
            status: "revoked",
            credentialVersion: client.credentialVersion + 1,
            secretConfigured: false,
            secretRef: undefined,
            updatedAt: archivedAt,
            updatedBy: context.actor,
            revokedAt: archivedAt,
            revokedBy: context.actor,
          }));
        const bindings = await store.listAllBindings(
          namespace,
          applicationId,
          tenant(context),
        );
        const removedBindings = bindings
          .filter((entry) => entry.status === "active")
          .map((binding): DeveloperApplicationBindingRecord => ({
            ...binding,
            status: "removed",
            updatedAt: archivedAt,
            updatedBy: context.actor,
            removedAt: archivedAt,
            removedBy: context.actor,
          }));
        const longLivedTokens = await store.listLongLivedTokens(
          namespace,
          applicationId,
          10_000,
          tenant(context),
        );
        const revokedLongLivedTokens = longLivedTokens
          .filter((entry) => entry.status === "active")
          .map((token): StoredDeveloperApplicationLongLivedToken => ({
            ...token,
            status: "revoked",
            revokedAt: archivedAt,
            revokedBy: context.actor,
          }));
        const updated: DeveloperApplicationRecord = {
          ...existing,
          status: "archived",
          revision: existing.revision + 1,
          updatedAt: archivedAt,
          updatedBy: context.actor,
        };
        const secretRefs = authorizationClients
          .filter((client) => client.status === "active" && client.secretRef)
          .map((client) => client.secretRef!);
        const archiveAudit = auditEvent(
          "developer-application.archived",
          applicationId,
          context,
          {
            removedBindings: removedBindings.length,
            revision: updated.revision,
            revokedAuthorizationClients: revokedClients.length,
            revokedLongLivedTokens: revokedLongLivedTokens.length,
          },
        );
        const commitArchive = () =>
          store.commitArchive(
            namespace,
            {
              application: updated,
              authorizationClients: revokedClients,
              bindings: removedBindings,
              longLivedTokens: revokedLongLivedTokens,
            },
            archiveAudit,
            tenant(context),
          );
        if (secretRefs.length) {
          await withCompensatedPlatformSecretDeletes(
            requiredSecretStore(),
            secretRefs,
            commitArchive,
            { actor: { userId: context.actor }, tenant: tenant(context) },
          );
        } else {
          await commitArchive();
        }
        return updated;
      }),
    listAuthorizationClients: async (applicationId, limit, context) => {
      await requireApplication(applicationId, context);
      return (
        await store.listAuthorizationClients(
          namespace,
          applicationId,
          boundedLimit(limit),
          tenant(context),
        )
      ).map(publicAuthorizationClient);
    },
    createAuthorizationClient: (applicationId, request, context) =>
      withApplicationLock(applicationId, context, async () => {
        const application = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertMutable(application);
        const displayName = requiredText(request.displayName, "displayName");
        const allowedModes = application.authorizationProfile.modes ?? [
          application.authorizationProfile.mode,
        ];
        const authorizationMode =
          request.authorizationMode ?? application.authorizationProfile.mode;
        if (!allowedModes.includes(authorizationMode)) {
          throw new DeveloperApplicationError(
            "authorization mode is not enabled for this application",
            422,
            "AUTHORIZATION_MODE_NOT_ENABLED",
          );
        }
        const confidential = authorizationMode === "service_principal";
        const principalId = confidential
          ? requiredSafeId(request.principalId, "principal id")
          : undefined;
        const clientId = `foundry-client-${randomUUID()}`;
        const at = now();
        const client: StoredDeveloperApplicationAuthorizationClient = {
          clientId,
          applicationId,
          projectId: application.projectId,
          displayName,
          clientType: confidential ? "confidential" : "public",
          authorizationMode: confidential
            ? "service_principal"
            : "user_delegated",
          ...(principalId ? { principalId } : {}),
          redirectUris: authorizationClientAllowlist(
            request.redirectUris,
            application.authorizationProfile.redirectUris,
            "redirect URI",
          ),
          corsOrigins: authorizationClientAllowlist(
            request.corsOrigins,
            application.authorizationProfile.corsOrigins,
            "CORS origin",
          ),
          status: "active",
          credentialVersion: 1,
          secretConfigured: confidential,
          createdAt: at,
          createdBy: context.actor,
          updatedAt: at,
          updatedBy: context.actor,
        };
        let clientSecret: string | undefined;
        const creationAudit = auditEvent(
          "developer-application.authorization-client.created",
          applicationId,
          context,
          {
            authorizationMode: client.authorizationMode,
            clientId,
            clientType: client.clientType,
            principalId,
          },
        );
        if (confidential) {
          clientSecret = generateAuthorizationClientSecret(clientId);
          const secrets = requiredSecretStore();
          const secretRef = authorizationClientSecretRef(
            applicationId,
            clientId,
          );
          await withCompensatedPlatformSecretPut(
            secrets,
            {
              ref: secretRef,
              scope: "platform",
              purpose: "developer_application_client_secret",
              value: clientSecret,
              label: `${application.displayName} / ${displayName}`,
              actor: { userId: context.actor },
            },
            async (storedSecretRef) => {
              await store.commitAuthorizationClientMutation(
                namespace,
                { ...client, secretRef: storedSecretRef },
                creationAudit,
                { createOnly: true, ...tenant(context) },
              );
            },
            { tenant: tenant(context) },
          );
        } else {
          await store.commitAuthorizationClientMutation(
            namespace,
            client,
            creationAudit,
            { createOnly: true, ...tenant(context) },
          );
        }
        return {
          client: publicAuthorizationClient(client),
          ...(clientSecret ? { clientSecret } : {}),
        };
      }),
    rotateAuthorizationClient: (applicationId, clientId, context) =>
      withApplicationLock(applicationId, context, async () => {
        const client = await requireAuthorizationClient(
          applicationId,
          clientId,
          context,
          "edit",
        );
        if (client.status !== "active") {
          throw new DeveloperApplicationError(
            "authorization client is revoked",
            410,
            "AUTHORIZATION_CLIENT_REVOKED",
          );
        }
        if (client.clientType !== "confidential" || !client.secretRef) {
          throw new DeveloperApplicationError(
            "public authorization clients do not have a client secret",
            409,
            "AUTHORIZATION_CLIENT_NOT_CONFIDENTIAL",
          );
        }
        const clientSecret = generateAuthorizationClientSecret(client.clientId);
        const at = now();
        const updated: StoredDeveloperApplicationAuthorizationClient = {
          ...client,
          credentialVersion: client.credentialVersion + 1,
          secretConfigured: true,
          updatedAt: at,
          updatedBy: context.actor,
          lastRotatedAt: at,
          lastRotatedBy: context.actor,
        };
        const rotationAudit = auditEvent(
          "developer-application.authorization-client.rotated",
          applicationId,
          context,
          {
            clientId: client.clientId,
            credentialVersion: updated.credentialVersion,
            priorCredentialVersion: client.credentialVersion,
          },
        );
        await withCompensatedPlatformSecretPut(
          requiredSecretStore(),
          {
            ref: client.secretRef.ref,
            scope: client.secretRef.scope,
            purpose: client.secretRef.purpose,
            value: clientSecret,
            label: client.secretRef.label ?? client.displayName,
            actor: { userId: context.actor },
          },
          async (secretRef) => {
            await store.commitAuthorizationClientMutation(
              namespace,
              { ...updated, secretRef },
              rotationAudit,
              tenant(context),
            );
          },
          { tenant: tenant(context) },
        );
        return { client: publicAuthorizationClient(updated), clientSecret };
      }),
    revokeAuthorizationClient: (applicationId, clientId, context) =>
      withApplicationLock(applicationId, context, async () => {
        const client = await requireAuthorizationClient(
          applicationId,
          clientId,
          context,
          "edit",
        );
        if (client.status === "revoked")
          return publicAuthorizationClient(client);
        const at = now();
        const revoked: StoredDeveloperApplicationAuthorizationClient = {
          ...client,
          status: "revoked",
          credentialVersion: client.credentialVersion + 1,
          secretConfigured: false,
          secretRef: undefined,
          updatedAt: at,
          updatedBy: context.actor,
          revokedAt: at,
          revokedBy: context.actor,
        };
        const revocationAudit = auditEvent(
          "developer-application.authorization-client.revoked",
          applicationId,
          context,
          {
            clientId: client.clientId,
            credentialVersion: revoked.credentialVersion,
          },
        );
        const persistRevocation = () =>
          store.commitAuthorizationClientMutation(
            namespace,
            revoked,
            revocationAudit,
            tenant(context),
          );
        if (client.secretRef) {
          await withCompensatedPlatformSecretDelete(
            requiredSecretStore(),
            client.secretRef,
            persistRevocation,
            {
              actor: { userId: context.actor },
              tenant: tenant(context),
            },
          );
        } else {
          await persistRevocation();
        }
        return publicAuthorizationClient(revoked);
      }),
    exchangeAuthorizationClientToken: async (
      applicationId,
      clientId,
      request,
      context,
    ) => {
      const application = await requireApplication(applicationId, context);
      const client = await requireAuthorizationClient(
        applicationId,
        clientId,
        context,
      );
      if (client.status !== "active") {
        throw new DeveloperApplicationError(
          "authorization client is revoked",
          403,
          "AUTHORIZATION_CLIENT_REVOKED",
        );
      }
      if (
        client.clientType !== "confidential" ||
        !client.principalId ||
        !client.secretRef
      ) {
        throw new DeveloperApplicationError(
          "authorization client does not support client credential exchange",
          409,
          "AUTHORIZATION_CLIENT_NOT_CONFIDENTIAL",
        );
      }
      if (context.principalSource !== "api_key") {
        throw new DeveloperApplicationError(
          "confidential client exchange requires a verified service-account API key",
          403,
          "AUTHORIZATION_CLIENT_API_KEY_REQUIRED",
        );
      }
      if (context.actor !== client.principalId) {
        throw new DeveloperApplicationError(
          "authorization client principal binding mismatch",
          403,
          "AUTHORIZATION_CLIENT_PRINCIPAL_MISMATCH",
        );
      }
      const suppliedSecret = requiredText(request.clientSecret, "clientSecret");
      const expectedSecret = await requiredSecretStore().getSecret(
        client.secretRef,
        tenant(context),
      );
      if (
        !expectedSecret ||
        !constantTimeTextEqual(suppliedSecret, expectedSecret)
      ) {
        throw new DeveloperApplicationError(
          "invalid authorization client credentials",
          401,
          "AUTHORIZATION_CLIENT_CREDENTIAL_INVALID",
        );
      }
      await appendAudit(
        "developer-application.authorization-client.exchanged",
        applicationId,
        context,
        {
          clientId: client.clientId,
          credentialVersion: client.credentialVersion,
          principalId: client.principalId,
        },
      );
      return issueBoundToken(application, request, context, client);
    },
    validate: async (applicationId, context) => {
      const application = await requireApplication(applicationId, context);
      const snapshot = await validateSelection(application, context);
      await appendAudit(
        "developer-application.validated",
        applicationId,
        context,
        {
          ok: snapshot.result.ok,
          issueCount: snapshot.result.issues.length,
          revision: application.revision,
        },
      );
      return snapshot.result;
    },
    generate: (applicationId, request, context) =>
      withApplicationLock(applicationId, context, async () => {
        const requestedSemver = requiredSemver(request.semver);
        const idempotencyKey = requiredIdempotencyKey(request.idempotencyKey);
        const existingGeneration = await store.findGenerationByIdempotencyKey(
          namespace,
          applicationId,
          idempotencyKey,
          tenant(context),
        );
        if (existingGeneration) {
          if (existingGeneration.requestedSemver !== requestedSemver) {
            throw new DeveloperApplicationError(
              "idempotency key was already used for a different SDK version",
              409,
              "IDEMPOTENCY_KEY_CONFLICT",
              {
                generationId: existingGeneration.generationId,
              },
            );
          }
          return existingGeneration;
        }

        const application = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertRevision(application, request.expectedApplicationRevision);
        assertMutable(application);
        if (
          await store.getVersion(
            namespace,
            applicationId,
            requestedSemver,
            tenant(context),
          )
        ) {
          throw new DeveloperApplicationError(
            "SDK version already exists",
            409,
            "SDK_VERSION_CONFLICT",
            { semver: requestedSemver },
          );
        }
        const queuedAt = now();
        const running: OsdkGenerationRecord = {
          generationId: `osdk-generation-${randomUUID()}`,
          applicationId,
          projectId: application.projectId,
          idempotencyKey,
          requestedSemver,
          status: "running",
          attempt: 1,
          queuedAt,
          startedAt: queuedAt,
          requestedBy: context.actor,
          diagnostics: [],
        };
        await store.saveGeneration(namespace, running, tenant(context));
        try {
          const validation = await validateSelection(application, context);
          if (!validation.result.ok) {
            throw new DeveloperApplicationError(
              "developer application resource selection is invalid",
              422,
              "RESOURCE_SELECTION_INVALID",
              {
                issues: validation.result.issues,
              },
            );
          }
          const previous = application.latestReadySdkVersion
            ? await store.getVersion(
                namespace,
                applicationId,
                application.latestReadySdkVersion,
                tenant(context),
              )
            : ((
                await store.listVersions(
                  namespace,
                  applicationId,
                  1,
                  tenant(context),
                )
              )[0] ?? null);
          const manifest = buildManifest(
            application,
            requestedSemver,
            validation,
            now(),
          );
          const compatibility = compatibilityReport(previous, manifest);
          assertCompatibleVersion(
            previous,
            requestedSemver,
            compatibility.requiredBump,
          );
          const generated = generateOsdkPackage(manifest);
          const generatedPython = generatePythonOsdkPackage(manifest);
          const generatedJava = generateJavaOsdkPackage(manifest);
          assertOsdkArtifactSize(generated.artifact.length, "TypeScript");
          assertOsdkArtifactSize(generatedPython.artifact.length, "Python");
          assertOsdkArtifactSize(generatedJava.artifact.length, "Java");
          const blob = await blobStore.write({
            collection: "osdk-artifacts",
            content: generated.artifact,
            fileName: generated.fileName,
            mediaType: "application/gzip",
            metadata: {
              applicationId,
              projectId: application.projectId,
              semver: requestedSemver,
              manifestSha256: generated.manifestSha256,
            },
          });
          if (
            blob.sha256 !== generated.artifactSha256 ||
            blob.sizeBytes !== generated.artifact.length
          ) {
            throw new DeveloperApplicationError(
              "stored SDK artifact failed integrity verification",
              500,
              "ARTIFACT_INTEGRITY_FAILED",
            );
          }
          const pythonBlob = await blobStore.write({
            collection: "osdk-artifacts",
            content: generatedPython.artifact,
            fileName: generatedPython.fileName,
            mediaType: "application/zip",
            metadata: {
              applicationId,
              projectId: application.projectId,
              semver: requestedSemver,
              language: "python",
              manifestSha256: generatedPython.manifestSha256,
            },
          });
          if (
            pythonBlob.sha256 !== generatedPython.artifactSha256 ||
            pythonBlob.sizeBytes !== generatedPython.artifact.length
          ) {
            throw new DeveloperApplicationError(
              "stored Python SDK artifact failed integrity verification",
              500,
              "ARTIFACT_INTEGRITY_FAILED",
            );
          }
          const javaBlob = await blobStore.write({
            collection: "osdk-artifacts",
            content: generatedJava.artifact,
            fileName: generatedJava.fileName,
            mediaType: "application/zip",
            metadata: {
              applicationId,
              projectId: application.projectId,
              semver: requestedSemver,
              language: "java",
              manifestSha256: generatedJava.manifestSha256,
            },
          });
          if (
            javaBlob.sha256 !== generatedJava.artifactSha256 ||
            javaBlob.sizeBytes !== generatedJava.artifact.length
          ) {
            throw new DeveloperApplicationError(
              "stored Java SDK artifact failed integrity verification",
              500,
              "ARTIFACT_INTEGRITY_FAILED",
            );
          }
          const createdAt = now();
          const typescriptArtifact: OsdkArtifactReference = {
            backend: blob.backend,
            blobRef: blob.blobRef,
            fileName: generated.fileName,
            mimeType: "application/gzip",
            sha256: blob.sha256,
            bytes: blob.sizeBytes,
          };
          const typescriptDistribution = {
            registry: "foundry-internal" as const,
            packageId: osdkRegistryPackageId(applicationId),
            integrity: sha256Integrity(blob.sha256),
            publishedAt: createdAt,
            publishedBy: context.actor,
          };
          const pythonArtifact: OsdkArtifactReference = {
            backend: pythonBlob.backend,
            blobRef: pythonBlob.blobRef,
            fileName: generatedPython.fileName,
            mimeType: "application/zip",
            sha256: pythonBlob.sha256,
            bytes: pythonBlob.sizeBytes,
          };
          const javaArtifact: OsdkArtifactReference = {
            backend: javaBlob.backend,
            blobRef: javaBlob.blobRef,
            fileName: generatedJava.fileName,
            mimeType: "application/zip",
            sha256: javaBlob.sha256,
            bytes: javaBlob.sizeBytes,
          };
          const version: OsdkVersionRecord = {
            versionId: `osdk-version-${randomUUID()}`,
            applicationId,
            projectId: application.projectId,
            packageName: manifest.packageName,
            semver: requestedSemver,
            status: "ready",
            generatorVersion: OSDK_GENERATOR_VERSION,
            resourceManifest: manifest,
            sourceVersions: manifest.sourceVersions,
            snapshotSha256: osdkManifestSha256(manifest),
            artifact: typescriptArtifact,
            distribution: typescriptDistribution,
            artifacts: [
              {
                language: "typescript",
                ecosystem: "npm",
                packageName: generated.packageName,
                artifact: typescriptArtifact,
                distribution: typescriptDistribution,
              },
              {
                language: "python",
                ecosystem: "pypi",
                packageName: generatedPython.packageName,
                artifact: pythonArtifact,
                distribution: {
                  registry: "foundry-internal",
                  packageId: osdkRegistryPackageId(applicationId, "python"),
                  integrity: sha256Integrity(pythonBlob.sha256),
                  publishedAt: createdAt,
                  publishedBy: context.actor,
                },
              },
              {
                language: "java",
                ecosystem: "maven",
                packageName: generatedJava.packageName,
                artifact: javaArtifact,
                distribution: {
                  registry: "foundry-internal",
                  packageId: osdkRegistryPackageId(applicationId, "java"),
                  integrity: sha256Integrity(javaBlob.sha256),
                  publishedAt: createdAt,
                  publishedBy: context.actor,
                },
              },
            ],
            compatibility,
            createdAt,
            createdBy: context.actor,
          };
          const succeeded: OsdkGenerationRecord = {
            ...running,
            status: "succeeded",
            finishedAt: createdAt,
            version,
            diagnostics: validation.result.issues
              .filter((issue) => issue.severity === "warning")
              .map((issue) => issue.message),
          };
          const updatedApplication: DeveloperApplicationRecord = {
            ...application,
            latestReadySdkVersion: requestedSemver,
            status: "active",
            revision: application.revision + 1,
            updatedAt: createdAt,
            updatedBy: context.actor,
          };
          await store.commitGenerationSuccess(
            namespace,
            {
              application: updatedApplication,
              generation: succeeded,
              version,
            },
            auditEvent("osdk.generation.succeeded", applicationId, context, {
              artifactSha256: version.artifact.sha256,
              artifactLanguages: version.artifacts?.map(
                (entry) => entry.language,
              ),
              generationId: running.generationId,
              manifestSha256: version.snapshotSha256,
              semver: requestedSemver,
            }),
            tenant(context),
          );
          return succeeded;
        } catch (error) {
          // Artifacts are content-addressed and can be shared by other immutable
          // SDK versions. A failed generation cannot safely delete a blob without
          // proving that no persisted version references it; leave reclamation to
          // a reachability-aware artifact GC.
          const finishedAt = now();
          const failed: OsdkGenerationRecord = {
            ...running,
            status: "failed",
            finishedAt,
            diagnostics: [
              error instanceof Error ? error.message : String(error),
            ],
            problemCode: errorCode(error),
          };
          await store.commitGenerationFailure(
            namespace,
            failed,
            auditEvent("osdk.generation.failed", applicationId, context, {
              generationId: running.generationId,
              problemCode: failed.problemCode,
              semver: requestedSemver,
            }),
            tenant(context),
          );
          if (error instanceof DeveloperApplicationError) {
            throw new DeveloperApplicationError(
              error.message,
              error.status,
              String(error.details.code ?? "GENERATION_FAILED"),
              {
                ...error.details,
                generationId: running.generationId,
              },
            );
          }
          throw new DeveloperApplicationError(
            "OSDK generation failed",
            500,
            "GENERATION_FAILED",
            {
              generationId: running.generationId,
            },
          );
        }
      }),
    getGeneration: async (generationId, context) => {
      const generation = await store.getGeneration(
        namespace,
        requiredSafeId(generationId, "generation id"),
        tenant(context),
      );
      return generation && contextAllowsProject(generation.projectId, context)
        ? generation
        : null;
    },
    listVersions: async (applicationId, limit, context) => {
      await requireApplication(applicationId, context);
      return store.listVersions(
        namespace,
        applicationId,
        boundedLimit(limit),
        tenant(context),
      );
    },
    getVersion: async (applicationId, semver, context) => {
      await requireApplication(applicationId, context);
      return store.getVersion(
        namespace,
        applicationId,
        requiredSemver(semver),
        tenant(context),
      );
    },
    auditCompatibility: async (applicationId, semver, context) => {
      const application = await requireApplication(
        applicationId,
        context,
        "edit",
      );
      const normalizedSemver = requiredSemver(semver);
      const version = await store.getVersion(
        namespace,
        applicationId,
        normalizedSemver,
        tenant(context),
      );
      if (!version)
        throw new DeveloperApplicationError(
          "SDK version not found",
          404,
          "SDK_VERSION_NOT_FOUND",
        );
      const auditedAt = now();
      const validation = await validateSelection(
        {
          ...application,
          projectId: version.projectId,
          resourceSelection: version.resourceManifest.selection,
        },
        context,
      );
      const currentManifest = buildManifest(
        application,
        normalizedSemver,
        validation,
        auditedAt,
      );
      const compatibility = compatibilityReport(version, currentManifest);
      const sourceVersionDrift =
        canonicalJson(version.sourceVersions) !==
        canonicalJson(validation.result.sourceVersions);
      const hasBreakingChange = compatibility.changes.some(
        (change) => change.breaking,
      );
      const hasValidationError = validation.result.issues.some(
        (entry) => entry.severity === "error",
      );
      const status =
        hasBreakingChange || hasValidationError
          ? ("incompatible" as const)
          : sourceVersionDrift ||
              compatibility.changes.length ||
              validation.result.issues.length
            ? ("degraded" as const)
            : ("compatible" as const);
      const audit: OsdkCompatibilityAuditRecord = {
        auditId: `osdk-compatibility-audit-${randomUUID()}`,
        applicationId,
        projectId: version.projectId,
        versionId: version.versionId,
        semver: normalizedSemver,
        status,
        sourceVersions: {
          packaged: version.sourceVersions,
          current: validation.result.sourceVersions,
        },
        compatibility,
        validationIssues: validation.result.issues,
        auditedAt,
        auditedBy: context.actor,
      };
      await store.commitCompatibilityAudit(
        namespace,
        audit,
        auditEvent("osdk.compatibility-audited", applicationId, context, {
          auditId: audit.auditId,
          changeCount: compatibility.changes.length,
          semver: normalizedSemver,
          status,
        }),
        tenant(context),
      );
      return audit;
    },
    listCompatibilityAudits: async (applicationId, semver, limit, context) => {
      await requireApplication(applicationId, context);
      return store.listCompatibilityAudits(
        namespace,
        applicationId,
        semver ? requiredSemver(semver) : undefined,
        boundedLimit(limit),
        tenant(context),
      );
    },
    updateVersionStatus: (applicationId, semver, status, context) =>
      withApplicationLock(applicationId, context, async () => {
        await requireApplication(applicationId, context, "edit");
        const normalizedSemver = requiredSemver(semver);
        const existing = await store.getVersion(
          namespace,
          applicationId,
          normalizedSemver,
          tenant(context),
        );
        if (!existing)
          throw new DeveloperApplicationError(
            "SDK version not found",
            404,
            "SDK_VERSION_NOT_FOUND",
          );
        if (
          existing.status === "revoked" ||
          (existing.status === "deprecated" && status === "deprecated")
        )
          return existing;
        return store.commitVersionStatusMutation(
          namespace,
          existing,
          status,
          context.actor,
          auditEvent(`osdk.version.${status}`, applicationId, context, {
            semver: normalizedSemver,
          }),
          tenant(context),
        );
      }),
    issueToken: async (applicationId, request, context) => {
      const application = await requireApplication(
        applicationId,
        context,
        "edit",
      );
      if (application.authorizationProfile.mode === "service_principal") {
        throw new DeveloperApplicationError(
          "service-principal applications require a confidential authorization client exchange",
          409,
          "AUTHORIZATION_CLIENT_REQUIRED",
        );
      }
      const publicClient = (
        await store.listAllAuthorizationClients(
          namespace,
          applicationId,
          tenant(context),
        )
      ).find(
        (client) =>
          client.clientType === "public" && client.status === "active",
      );
      return issueBoundToken(application, request, context, publicClient);
    },
    listLongLivedTokens: async (applicationId, limit, context) => {
      await requireApplication(applicationId, context);
      const tokens = await store.listLongLivedTokens(
        namespace,
        applicationId,
        boundedLimit(limit),
        tenant(context),
      );
      return tokens.map(publicLongLivedToken);
    },
    createLongLivedToken: (applicationId, request, context) =>
      withApplicationLock(applicationId, context, async () => {
        const application = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        if (application.status !== "active") {
          throw new DeveloperApplicationError(
            "developer application is not active",
            409,
            "APPLICATION_NOT_ACTIVE",
          );
        }
        if (application.authorizationProfile.mode === "service_principal") {
          throw new DeveloperApplicationError(
            "service-principal applications must use a confidential authorization client",
            409,
            "AUTHORIZATION_CLIENT_REQUIRED",
          );
        }
        const displayName = requiredText(request.displayName, "displayName");
        const semver = request.semver
          ? requiredSemver(request.semver)
          : application.latestReadySdkVersion;
        if (!semver)
          throw new DeveloperApplicationError(
            "developer application has no ready SDK version",
            409,
            "SDK_VERSION_NOT_READY",
          );
        const version = await store.getVersion(
          namespace,
          applicationId,
          semver,
          tenant(context),
        );
        if (!version)
          throw new DeveloperApplicationError(
            "SDK version not found",
            404,
            "SDK_VERSION_NOT_FOUND",
          );
        if (version.status === "revoked")
          throw new DeveloperApplicationError(
            "SDK version is revoked",
            403,
            "SDK_VERSION_REVOKED",
          );
        const expiresInDays =
          request.expiresInDays ?? DEFAULT_LONG_LIVED_TOKEN_DAYS;
        if (
          !Number.isInteger(expiresInDays) ||
          expiresInDays < 1 ||
          expiresInDays > MAX_LONG_LIVED_TOKEN_DAYS
        ) {
          throw new DeveloperApplicationError(
            `long-lived token expiry must be between 1 and ${MAX_LONG_LIVED_TOKEN_DAYS} days`,
            422,
            "INVALID_LONG_LIVED_TOKEN_EXPIRY",
          );
        }
        const issuedAt = now();
        const tokenId = randomUUID();
        const credential = [
          LONG_LIVED_TOKEN_PREFIX,
          Buffer.from(applicationId, "utf8").toString("base64url"),
          Buffer.from(tokenId, "utf8").toString("base64url"),
          randomBytes(32).toString("base64url"),
        ].join(".");
        const scope = tenant(context);
        const stored: StoredDeveloperApplicationLongLivedToken = {
          tokenId,
          displayName,
          applicationId,
          projectId: application.projectId,
          versionId: version.versionId,
          semver: version.semver,
          manifestSha256: version.snapshotSha256,
          actor: context.actor,
          status: "active",
          issuedAt,
          expiresAt: new Date(
            new Date(issuedAt).getTime() + expiresInDays * 86_400_000,
          ).toISOString(),
          createdBy: context.actor,
          tokenHash: createHash("sha256").update(credential).digest("hex"),
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          authorizationMode: application.authorizationProfile.mode,
        };
        await store.commitLongLivedTokenMutation(
          namespace,
          stored,
          auditEvent(
            "developer-application.long-lived-token.created",
            applicationId,
            context,
            {
              tokenId,
              displayName,
              semver: version.semver,
              expiresAt: stored.expiresAt,
            },
          ),
          { ...tenant(context), createOnly: true },
        );
        return {
          token: publicLongLivedToken(stored),
          applicationToken: credential,
        };
      }),
    revokeLongLivedToken: (applicationId, tokenId, context) =>
      withApplicationLock(applicationId, context, async () => {
        await requireApplication(applicationId, context, "edit");
        const stored = await store.getLongLivedToken(
          namespace,
          applicationId,
          requiredSafeId(tokenId, "token id"),
          tenant(context),
        );
        if (!stored)
          throw new DeveloperApplicationError(
            "long-lived application token not found",
            404,
            "LONG_LIVED_TOKEN_NOT_FOUND",
          );
        if (stored.status === "revoked") return publicLongLivedToken(stored);
        const revoked: StoredDeveloperApplicationLongLivedToken = {
          ...stored,
          status: "revoked",
          revokedAt: now(),
          revokedBy: context.actor,
        };
        await store.commitLongLivedTokenMutation(
          namespace,
          revoked,
          auditEvent(
            "developer-application.long-lived-token.revoked",
            applicationId,
            context,
            { tokenId: stored.tokenId },
          ),
          tenant(context),
        );
        return publicLongLivedToken(revoked);
      }),
    listHostingAssets: async (applicationId, limit, context) => {
      await requireApplication(applicationId, context);
      return (
        await store.listHostingAssets(
          namespace,
          applicationId,
          boundedLimit(limit),
          tenant(context),
        )
      ).map(publicHostingAsset);
    },
    exportMarketplacePackage: async (applicationId, context) => {
      const application = await requireApplication(
        applicationId,
        context,
        "edit",
      );
      const clients = (
        await store.listAllAuthorizationClients(
          namespace,
          applicationId,
          tenant(context),
        )
      )
        .filter((client) => client.status === "active")
        .map((client) => ({
          displayName: client.displayName,
          clientType: client.clientType,
          redirectUris: [...client.redirectUris],
          corsOrigins: [...client.corsOrigins],
        }));
      const assets = await store.listHostingAssets(
        namespace,
        applicationId,
        10_000,
        tenant(context),
      );
      const asset = application.hosting?.productionAssetId
        ? assets.find(
            (candidate) =>
              candidate.assetId === application.hosting?.productionAssetId,
          )
        : [...assets].sort((left, right) => right.version - left.version)[0];
      const content = asset ? await blobStore.read(asset.blobRef) : undefined;
      return {
        schemaVersion: 1,
        exportedAt: now(),
        sourceApplicationId: application.applicationId,
        application: {
          slug: application.slug,
          displayName: application.displayName,
          description: application.description,
          icon: application.icon,
          iconColor: application.iconColor,
          applicationType: application.applicationType,
          authorizationProfile: {
            ...application.authorizationProfile,
            redirectUris: [...application.authorizationProfile.redirectUris],
            corsOrigins: [...application.authorizationProfile.corsOrigins],
            sharedOrganizationIds: [],
            sharedPrincipalIds: [],
            sharedPrincipalRoles: {},
          },
          resourceSelection: normalizeSelection(application.resourceSelection),
        },
        authorizationClients: clients,
        ...(application.hosting
          ? {
              website: {
                domainType: application.hosting.domainType,
                ...(application.hosting.contentSecurityPolicy
                  ? {
                      contentSecurityPolicy:
                        application.hosting.contentSecurityPolicy,
                    }
                  : {}),
                ...(asset && content
                  ? {
                      asset: {
                        fileName: asset.fileName,
                        mediaType: "application/zip" as const,
                        sha256: asset.sha256,
                        contentBase64: content.toString("base64"),
                      },
                    }
                  : {}),
              },
            }
          : {}),
      };
    },
    installMarketplacePackage: async (request, context) => {
      const projectId = requiredSafeId(request.projectId, "project id");
      if (!contextAllowsProject(projectId, context))
        throw new DeveloperApplicationError(
          "marketplace target project is forbidden",
          403,
          "APPLICATION_PROJECT_FORBIDDEN",
        );
      const installationId = requiredSafeId(
        request.installationId,
        "installation id",
      );
      const packaged = request.package;
      if (packaged?.schemaVersion !== 1)
        throw new DeveloperApplicationError(
          "unsupported Developer Application package schema",
          400,
          "MARKETPLACE_APPLICATION_PACKAGE_INVALID",
        );
      const stableSlug = normalizeSlug(
        `${packaged.application.slug}-${sha256Hex(Buffer.from(installationId)).slice(0, 8)}`,
      );
      const targeted = request.targetApplicationId
        ? await requireApplication(request.targetApplicationId, { ...context, projectId }, "edit")
        : undefined;
      if (targeted && targeted.projectId !== projectId) {
        throw new DeveloperApplicationError(
          "Marketplace upgrade target is outside the installation project",
          403,
          "MARKETPLACE_APPLICATION_PROJECT_CONFLICT",
        );
      }
      const existing = targeted ?? await store.findActiveApplicationBySlug(
          namespace,
          projectId,
          stableSlug,
          tenant(context),
        );
      const targetHostingDomain = packaged.website
        ? packaged.website.domainType === "custom_domain"
          ? {
              customDomain: requiredHostingInstallDomain(
                request.customDomain,
                "customDomain",
              ),
            }
          : {
              subdomain: requiredHostingInstallDomain(
                request.subdomain,
                "subdomain",
              ),
            }
        : undefined;
      const targetHostingUrl = targetHostingDomain
        ? `https://${"customDomain" in targetHostingDomain ? targetHostingDomain.customDomain : `${targetHostingDomain.subdomain}.foundry.local`}`
        : undefined;
      if (existing && existing.applicationType !== packaged.application.applicationType) {
        throw new DeveloperApplicationError(
          "a Marketplace upgrade cannot change the Developer Application type",
          409,
          "MARKETPLACE_APPLICATION_TYPE_CONFLICT",
        );
      }
      let application = existing
        ? await service.update(
            existing.applicationId,
            {
              expectedRevision: existing.revision,
              ...(request.parentFolderId ? { parentFolderId: request.parentFolderId } : {}),
              ...(request.ontologyId ? { ontologyId: request.ontologyId } : {}),
              ...(request.securityMarkingIds
                ? { securityMarkingIds: request.securityMarkingIds }
                : {}),
              displayName: packaged.application.displayName,
              description: packaged.application.description,
              icon: packaged.application.icon,
              iconColor: packaged.application.iconColor,
              authorizationProfile: {
                ...packaged.application.authorizationProfile,
                redirectUris: targetHostingUrl
                  ? [`${targetHostingUrl}/auth/callback`]
                  : packaged.application.authorizationProfile.redirectUris,
                corsOrigins: targetHostingUrl
                  ? [targetHostingUrl]
                  : packaged.application.authorizationProfile.corsOrigins,
                sharedOrganizationIds: [tenant(context).organizationId],
                sharedPrincipalIds: [context.actor],
                sharedPrincipalRoles: { [context.actor]: "owner" },
              },
            },
            { ...context, projectId },
          )
        : await service.create(
        {
          projectId,
          ...(request.parentFolderId ? { parentFolderId: request.parentFolderId } : {}),
          ...(request.ontologyId ? { ontologyId: request.ontologyId } : {}),
          ...(request.securityMarkingIds
            ? { securityMarkingIds: request.securityMarkingIds }
            : {}),
          slug: stableSlug,
          displayName: packaged.application.displayName,
          description: packaged.application.description,
          icon: packaged.application.icon,
          iconColor: packaged.application.iconColor,
          applicationType: packaged.application.applicationType,
          authorizationProfile: {
            ...packaged.application.authorizationProfile,
            redirectUris: targetHostingUrl
              ? [`${targetHostingUrl}/auth/callback`]
              : packaged.application.authorizationProfile.redirectUris,
            corsOrigins: targetHostingUrl
              ? [targetHostingUrl]
              : packaged.application.authorizationProfile.corsOrigins,
            sharedOrganizationIds: [tenant(context).organizationId],
            sharedPrincipalIds: [context.actor],
            sharedPrincipalRoles: { [context.actor]: "owner" },
          },
        },
        { ...context, projectId },
      );
      application = await service.replaceResources(
        application.applicationId,
        {
          expectedRevision: application.revision,
          resources: packaged.application.resourceSelection,
        },
        { ...context, projectId },
      );
      const installedClients: DeveloperApplicationAuthorizationClientRecord[] =
        [];
      const currentClients = existing
        ? await store.listAllAuthorizationClients(namespace, application.applicationId, tenant(context))
        : [];
      for (const client of packaged.authorizationClients) {
        const redirectUris = targetHostingUrl && client.clientType === "public"
          ? [`${targetHostingUrl}/auth/callback`]
          : client.redirectUris;
        const corsOrigins = targetHostingUrl && client.clientType === "public"
          ? [targetHostingUrl]
          : client.corsOrigins;
        const matching = currentClients.find((candidate) =>
          candidate.status === "active"
          && candidate.displayName === client.displayName
          && candidate.clientType === client.clientType
          && JSON.stringify(candidate.redirectUris) === JSON.stringify(redirectUris)
          && JSON.stringify(candidate.corsOrigins) === JSON.stringify(corsOrigins)
        );
        if (matching) {
          installedClients.push(matching);
          continue;
        }
        for (const stale of currentClients.filter((candidate) =>
          candidate.status === "active"
          && candidate.displayName === client.displayName
          && candidate.clientType === client.clientType
        )) {
          await service.revokeAuthorizationClient(
            application.applicationId,
            stale.clientId,
            { ...context, projectId },
          );
        }
        const created = await service.createAuthorizationClient(
          application.applicationId,
          {
            displayName: client.displayName,
            ...(client.clientType === "confidential"
              ? { principalId: context.actor }
              : {}),
            redirectUris,
            corsOrigins,
          },
          { ...context, projectId },
        );
        installedClients.push(created.client);
      }
      if (packaged.website) {
        application = await service.update(
          application.applicationId,
          {
            expectedRevision: application.revision,
            hosting: {
              ...targetHostingDomain,
              contentSecurityPolicy: packaged.website.contentSecurityPolicy,
            },
          },
          { ...context, projectId },
        );
        if (packaged.website.asset) {
          const sourceBytes = Buffer.from(
            packaged.website.asset.contentBase64,
            "base64",
          );
          if (sha256Hex(sourceBytes) !== packaged.website.asset.sha256)
            throw new DeveloperApplicationError(
              "packaged website asset failed integrity verification",
              422,
              "MARKETPLACE_APPLICATION_ASSET_INVALID",
            );
          const bytes = await remapMarketplaceWebsiteAsset(sourceBytes, {
            clientId: installedClients[0]?.clientId,
            foundryUrl: "https://foundry.local",
            ontologyRid: `ri.ontology.main.ontology.${projectId}`,
            redirectUrl: `${targetHostingUrl}/auth/callback`,
          });
          // The asset is validated and persisted now, but cannot become production until the target domain is approved.
          const entries = await inspectHostingArchive(bytes);
          const assetId = `hosting-asset-${randomUUID()}`;
          const blob = await blobStore.write({
            collection: "developer-application-hosting-assets",
            content: bytes,
            fileName: safeHostingFileName(packaged.website.asset.fileName),
            mediaType: "application/zip",
            metadata: {
              applicationId: application.applicationId,
              assetId,
              projectId,
            },
          });
          const existingAssets = await store.listHostingAssets(
            namespace,
            application.applicationId,
            10_000,
            tenant(context),
          );
          await store.commitHostingAssetMutation(
            namespace,
            {
              assetId,
              applicationId: application.applicationId,
              projectId,
              version: Math.max(0, ...existingAssets.map((candidate) => candidate.version)) + 1,
              fileName: safeHostingFileName(packaged.website.asset.fileName),
              mediaType: "application/zip",
              sha256: blob.sha256,
              bytes: blob.sizeBytes,
              entryCount: entries.length,
              status: "uploaded",
              uploadedAt: now(),
              uploadedBy: context.actor,
              blobRef: blob.blobRef,
              entries,
            },
            auditEvent(
              "developer-application.marketplace-hosting-asset.installed",
              application.applicationId,
              context,
              { installationId, assetId },
            ),
            { ...tenant(context), createOnly: true },
          );
        }
      }
      await appendAudit(
        "developer-application.marketplace-installed",
        application.applicationId,
        context,
        { installationId, sourceApplicationId: packaged.sourceApplicationId },
      );
      return {
        ok: true,
        kind: "developer_application_marketplace_installation",
        generatedAt: now(),
        application,
        authorizationClients: installedClients,
        domainApprovalRequired:
          application.hosting?.status === "pending_approval",
      };
    },
    uploadHostingAsset: (applicationId, input, context) =>
      withApplicationLock(applicationId, context, async () => {
        const application = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertMutable(application);
        if (application.applicationType !== "client") {
          throw new DeveloperApplicationError(
            "website hosting is only available for client-facing applications",
            409,
            "HOSTING_CLIENT_APPLICATION_REQUIRED",
          );
        }
        if (!application.hosting || application.hosting.status !== "ready") {
          throw new DeveloperApplicationError(
            "an approved application domain is required before uploading website assets",
            409,
            "HOSTING_DOMAIN_REQUIRED",
          );
        }
        if (
          input.mediaType !== "application/zip" &&
          input.mediaType !== "application/x-zip-compressed"
        ) {
          throw new DeveloperApplicationError(
            "website asset must be a ZIP archive",
            415,
            "HOSTING_ARCHIVE_MEDIA_TYPE_INVALID",
          );
        }
        if (
          !input.content.length ||
          input.content.length > MAX_HOSTING_ARCHIVE_BYTES
        ) {
          throw new DeveloperApplicationError(
            "website asset archive exceeds the 64 MiB limit",
            413,
            "HOSTING_ARCHIVE_TOO_LARGE",
          );
        }
        const entries = await inspectHostingArchive(input.content);
        const existing = await store.listHostingAssets(
          namespace,
          applicationId,
          10_000,
          tenant(context),
        );
        const uploadedAt = now();
        const assetId = `hosting-asset-${randomUUID()}`;
        const blob = await blobStore.write({
          collection: "developer-application-hosting-assets",
          content: input.content,
          fileName: safeHostingFileName(input.fileName),
          mediaType: "application/zip",
          metadata: {
            applicationId,
            assetId,
            projectId: application.projectId,
          },
        });
        const asset: StoredDeveloperApplicationHostingAsset = {
          assetId,
          applicationId,
          projectId: application.projectId,
          version: Math.max(0, ...existing.map((entry) => entry.version)) + 1,
          fileName: safeHostingFileName(input.fileName),
          mediaType: "application/zip",
          sha256: blob.sha256,
          bytes: blob.sizeBytes,
          entryCount: entries.length,
          status: "uploaded",
          uploadedAt,
          uploadedBy: context.actor,
          blobRef: blob.blobRef,
          entries,
        };
        await store.commitHostingAssetMutation(
          namespace,
          asset,
          auditEvent(
            "developer-application.hosting-asset.uploaded",
            applicationId,
            context,
            {
              assetId,
              bytes: asset.bytes,
              entryCount: asset.entryCount,
              sha256: asset.sha256,
              version: asset.version,
            },
          ),
          { ...tenant(context), createOnly: true },
        );
        return publicHostingAsset(asset);
      }),
    deployHostingAsset: (applicationId, assetId, context) =>
      withApplicationLock(applicationId, context, async () => {
        const application = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertMutable(application);
        if (!application.hosting)
          throw new DeveloperApplicationError(
            "application hosting is not configured",
            409,
            "HOSTING_DOMAIN_REQUIRED",
          );
        const asset = await store.getHostingAsset(
          namespace,
          applicationId,
          requiredSafeId(assetId, "hosting asset id"),
          tenant(context),
        );
        if (!asset)
          throw new DeveloperApplicationError(
            "hosting asset not found",
            404,
            "HOSTING_ASSET_NOT_FOUND",
          );
        if (
          application.hosting.productionAssetId === asset.assetId &&
          asset.status === "deployed"
        )
          return publicHostingAsset(asset);
        const deployedAt = now();
        const deployed: StoredDeveloperApplicationHostingAsset = {
          ...asset,
          status: "deployed",
          deployedAt,
          deployedBy: context.actor,
        };
        await store.commitHostingAssetMutation(
          namespace,
          deployed,
          auditEvent(
            "developer-application.hosting-asset.deployed",
            applicationId,
            context,
            {
              assetId: asset.assetId,
              version: asset.version,
            },
          ),
          tenant(context),
        );
        const updated: DeveloperApplicationRecord = {
          ...application,
          hosting: { ...application.hosting, productionAssetId: asset.assetId },
          revision: application.revision + 1,
          updatedAt: deployedAt,
          updatedBy: context.actor,
        };
        await store.commitApplicationMutation(
          namespace,
          updated,
          auditEvent(
            "developer-application.hosting-production.updated",
            applicationId,
            context,
            {
              assetId: asset.assetId,
              version: asset.version,
              revision: updated.revision,
            },
          ),
          tenant(context),
        );
        return publicHostingAsset(deployed);
      }),
    approveHostingDomain: (applicationId, context) =>
      withApplicationLock(applicationId, context, async () => {
        const application = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertMutable(application);
        if (
          !context.actorPermissions?.includes(
            "third-party-application:approve-domain",
          )
        ) {
          throw new DeveloperApplicationError(
            "information security approval permission is required",
            403,
            "HOSTING_DOMAIN_APPROVAL_FORBIDDEN",
          );
        }
        if (!application.hosting)
          throw new DeveloperApplicationError(
            "application domain request not found",
            404,
            "HOSTING_DOMAIN_NOT_FOUND",
          );
        if (application.hosting.status === "ready") return application;
        const approvedAt = now();
        const updated: DeveloperApplicationRecord = {
          ...application,
          hosting: {
            ...application.hosting,
            status: "ready",
            approvedAt,
            approvedBy: context.actor,
          },
          revision: application.revision + 1,
          updatedAt: approvedAt,
          updatedBy: context.actor,
        };
        await store.commitApplicationMutation(
          namespace,
          updated,
          auditEvent(
            "developer-application.hosting-domain.approved",
            applicationId,
            context,
            {
              hostname: updated.hosting?.hostname,
              revision: updated.revision,
            },
          ),
          tenant(context),
        );
        return updated;
      }),
    readHostingAssetFile: async (applicationId, assetId, path, context) => {
      const application = await requireApplication(applicationId, context);
      const resolvedAssetId =
        assetId === "production"
          ? application.hosting?.productionAssetId
          : assetId;
      if (!resolvedAssetId)
        throw new DeveloperApplicationError(
          "application has no deployed website asset",
          404,
          "HOSTING_ASSET_NOT_DEPLOYED",
        );
      const asset = await store.getHostingAsset(
        namespace,
        applicationId,
        requiredSafeId(resolvedAssetId, "hosting asset id"),
        tenant(context),
      );
      if (!asset)
        throw new DeveloperApplicationError(
          "hosting asset not found",
          404,
          "HOSTING_ASSET_NOT_FOUND",
        );
      const archive = await blobStore.read(asset.blobRef);
      const zip = await JSZip.loadAsync(archive);
      const requestedPath = safeHostingAssetPath(path || "index.html");
      let entry = zip.file(requestedPath);
      let servedPath = requestedPath;
      if (!entry && assetId === "production" && !zip.file("404.html")) {
        entry = zip.file("index.html");
        servedPath = "index.html";
      }
      if (!entry || entry.dir)
        throw new DeveloperApplicationError(
          "hosted website file not found",
          404,
          "HOSTING_FILE_NOT_FOUND",
        );
      return {
        content: await entry.async("nodebuffer"),
        ...(application.hosting?.contentSecurityPolicy
          ? { contentSecurityPolicy: application.hosting.contentSecurityPolicy }
          : {}),
        mediaType: hostingMediaType(servedPath),
        path: servedPath,
      };
    },
    authorizeToken: async (token, requirement, context) => {
      const authorizationStartedAt = performance.now();
      let longLivedToken: StoredDeveloperApplicationLongLivedToken | undefined;
      let claims: DeveloperApplicationTokenClaims;
      if (token.startsWith(`${LONG_LIVED_TOKEN_PREFIX}.`)) {
        const resolved = await resolveLongLivedToken(token, context);
        claims = resolved.claims;
        longLivedToken = resolved.stored;
      } else {
        const verified = verifyDeveloperApplicationToken(
          token,
          signingSecret(),
          new Date(now()),
        );
        if (!verified.ok) {
          throw new DeveloperApplicationError(
            verified.reason,
            401,
            "APPLICATION_TOKEN_INVALID",
          );
        }
        claims = verified.claims;
      }
      try {
        const scope = tenant(context);
        if (
          claims.actor !== context.actor ||
          claims.organizationId !== scope.organizationId ||
          claims.spaceId !== scope.spaceId
        ) {
          throw new DeveloperApplicationError(
            "application token identity binding mismatch",
            403,
            "APPLICATION_TOKEN_IDENTITY_MISMATCH",
          );
        }
        if (
          claims.primaryCredentialSource &&
          claims.primaryCredentialSource !==
            verifiedCredentialSource(context.principalSource)
        ) {
          throw new DeveloperApplicationError(
            "application token primary credential binding mismatch",
            403,
            "APPLICATION_TOKEN_CREDENTIAL_SOURCE_MISMATCH",
          );
        }
        if (!requirement.projectId) {
          throw new DeveloperApplicationError(
            "application token requests require explicit project scope",
            403,
            "APPLICATION_TOKEN_PROJECT_REQUIRED",
          );
        }
        if (
          (context.projectId && claims.projectId !== context.projectId) ||
          (requirement.projectId && claims.projectId !== requirement.projectId)
        ) {
          throw new DeveloperApplicationError(
            "application token project binding mismatch",
            403,
            "APPLICATION_TOKEN_PROJECT_MISMATCH",
          );
        }
        const boundContext = { ...context, projectId: claims.projectId };
        const application = await requireApplication(
          claims.applicationId,
          boundContext,
        );
        if (
          application.authorizationProfile.sharedOrganizationIds?.length &&
          !application.authorizationProfile.sharedOrganizationIds.includes(
            scope.organizationId,
          )
        ) {
          throw new DeveloperApplicationError(
            "application is not shared with this organization",
            403,
            "APPLICATION_ORGANIZATION_FORBIDDEN",
          );
        }
        if (
          application.authorizationProfile.sharedPrincipalIds?.length &&
          !application.authorizationProfile.sharedPrincipalIds.some(
            (principalId) =>
              principalId === context.actor ||
              context.actorGroups?.includes(principalId),
          )
        ) {
          throw new DeveloperApplicationError(
            "application is not shared with this principal",
            403,
            "APPLICATION_PRINCIPAL_FORBIDDEN",
          );
        }
        if (application.status !== "active") {
          throw new DeveloperApplicationError(
            "developer application is not active",
            403,
            "APPLICATION_NOT_ACTIVE",
          );
        }
        if (claims.authorizationClientId) {
          const authorizationClient = await store.getAuthorizationClient(
            namespace,
            claims.applicationId,
            claims.authorizationClientId,
            tenant(context),
          );
          if (!authorizationClient || authorizationClient.status !== "active") {
            throw new DeveloperApplicationError(
              "authorization client is revoked or missing",
              403,
              "AUTHORIZATION_CLIENT_REVOKED",
            );
          }
          if (
            authorizationClient.credentialVersion !==
              claims.authorizationClientCredentialVersion ||
            (authorizationClient.clientType === "confidential" &&
              authorizationClient.principalId !== claims.actor)
          ) {
            throw new DeveloperApplicationError(
              "application token authorization client binding is stale",
              403,
              "AUTHORIZATION_CLIENT_BINDING_STALE",
            );
          }
        }
        const version = await store.getVersion(
          namespace,
          claims.applicationId,
          claims.semver,
          tenant(context),
        );
        if (
          !version ||
          version.versionId !== claims.versionId ||
          version.snapshotSha256 !== claims.manifestSha256
        ) {
          throw new DeveloperApplicationError(
            "application token SDK binding is invalid",
            403,
            "APPLICATION_TOKEN_VERSION_MISMATCH",
          );
        }
        if (version.status === "revoked") {
          throw new DeveloperApplicationError(
            "SDK version is revoked",
            403,
            "SDK_VERSION_REVOKED",
          );
        }
        if (
          application.authorizationProfile.restrictionMode === "restricted" &&
          (!application.resourceSelection.platformOperations.includes(
            requirement.operation,
          ) ||
            !version.resourceManifest.selection.platformOperations.includes(
              requirement.operation,
            ))
        ) {
          throw new DeveloperApplicationError(
            "application token operation is not allowed",
            403,
            "APPLICATION_OPERATION_FORBIDDEN",
            {
              operation: requirement.operation,
            },
          );
        }
        for (const resource of requirement.resources ?? []) {
          if (
            application.authorizationProfile.restrictionMode === "restricted" &&
            (!applicationSelectionIncludesResource(
              application.resourceSelection,
              version.resourceManifest,
              resource.kind,
              resource.id,
            ) ||
              !manifestIncludesResource(
                version.resourceManifest,
                resource.kind,
                resource.id,
              ))
          ) {
            throw new DeveloperApplicationError(
              "application token resource is not allowed",
              403,
              "APPLICATION_RESOURCE_FORBIDDEN",
              {
                resourceId: resource.id,
                resourceKind: resource.kind,
              },
            );
          }
        }
        await appendAudit(
          "developer-application.token-authorized",
          claims.applicationId,
          boundContext,
          {
            operation: requirement.operation,
            resources: requirement.resources ?? [],
            semver: claims.semver,
            tokenId: claims.tokenId,
            versionId: claims.versionId,
          },
        );
        await saveUsage(
          "authorized",
          claims,
          requirement,
          boundContext,
          undefined,
          performance.now() - authorizationStartedAt,
        );
        if (longLivedToken) {
          await store.commitLongLivedTokenMutation(
            namespace,
            { ...longLivedToken, lastUsedAt: now() },
            auditEvent(
              "developer-application.long-lived-token.used",
              claims.applicationId,
              boundContext,
              {
                tokenId: claims.tokenId,
                operation: requirement.operation,
              },
            ),
            tenant(boundContext),
          );
        }
        return {
          applicationId: claims.applicationId,
          projectId: claims.projectId,
          versionId: claims.versionId,
          semver: claims.semver,
          manifestSha256: claims.manifestSha256,
          tokenId: claims.tokenId,
          actor: claims.actor,
          ...(claims.authorizationClientId
            ? { authorizationClientId: claims.authorizationClientId }
            : {}),
          ...(claims.primaryCredentialSource
            ? { primaryCredentialSource: claims.primaryCredentialSource }
            : {}),
          authorizationMode: claims.authorizationMode,
          expiresAt: new Date(claims.expiresAt * 1000).toISOString(),
        };
      } catch (error) {
        const reasonCode =
          errorCode(error) ?? "APPLICATION_AUTHORIZATION_FAILED";
        await Promise.allSettled([
          saveUsage(
            "denied",
            claims,
            requirement,
            { ...context, projectId: claims.projectId },
            reasonCode,
            performance.now() - authorizationStartedAt,
          ),
          appendAudit(
            "developer-application.token-denied",
            claims.applicationId,
            { ...context, projectId: claims.projectId },
            {
              operation: requirement.operation,
              reasonCode,
              resources: requirement.resources ?? [],
              semver: claims.semver,
              tokenId: claims.tokenId,
              versionId: claims.versionId,
            },
          ),
        ]);
        throw error;
      }
    },
    usage: async (applicationId, limit, context) => {
      const application = await requireApplication(applicationId, context);
      const records = await store.listUsage(
        namespace,
        applicationId,
        boundedLimit(limit),
        tenant(context),
      );
      return usageSummary(
        application,
        records.filter((record) => Boolean(record.authorizationClientId)),
        now(),
      );
    },
    listBindings: async (applicationId, limit, context) => {
      await requireApplication(applicationId, context);
      return store.listBindings(
        namespace,
        applicationId,
        boundedLimit(limit),
        tenant(context),
      );
    },
    createBinding: (applicationId, request, context) =>
      withApplicationLock(applicationId, context, async () => {
        const application = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertMutable(application);
        if (!projectResources) {
          throw new DeveloperApplicationError(
            "project resource persistence is required for application bindings",
            503,
            "APPLICATION_BINDING_STORE_UNAVAILABLE",
          );
        }
        const kind = requiredBindingKind(request.kind);
        const targetResourceId = requiredSafeId(
          request.targetResourceId,
          "target resource id",
        );
        const target = await projectResources.getResource(
          namespace,
          application.projectId,
          targetResourceId,
          tenant(context),
        );
        if (!target || target.projectId !== application.projectId) {
          throw new DeveloperApplicationError(
            "application binding target was not found in the project",
            404,
            "APPLICATION_BINDING_TARGET_NOT_FOUND",
          );
        }
        const expectedType =
          kind === "code_repository" ? "code-repository" : "runtime-workshop";
        if (target.resourceType !== expectedType) {
          throw new DeveloperApplicationError(
            "application binding target has an incompatible resource type",
            409,
            "APPLICATION_BINDING_TARGET_TYPE_MISMATCH",
            {
              actualResourceType: target.resourceType,
              expectedResourceType: expectedType,
            },
          );
        }
        if (target.status === "archived" || target.status === "deleted") {
          throw new DeveloperApplicationError(
            "application binding target is not active",
            409,
            "APPLICATION_BINDING_TARGET_INACTIVE",
          );
        }
        const bindingId = `binding-${kind}-${sha256Hex(Buffer.from(target.resourceId)).slice(0, 16)}`;
        const existing = await store.getBinding(
          namespace,
          applicationId,
          bindingId,
          tenant(context),
        );
        if (existing?.status === "active") return existing;
        const at = now();
        const binding: DeveloperApplicationBindingRecord = {
          bindingId,
          applicationId,
          projectId: application.projectId,
          kind,
          targetResourceId: target.resourceId,
          targetResourceType: target.resourceType,
          targetResourceName: target.name,
          status: "active",
          createdAt: existing?.createdAt ?? at,
          createdBy: existing?.createdBy ?? context.actor,
          updatedAt: at,
          updatedBy: context.actor,
        };
        await store.commitBindingMutation(
          namespace,
          binding,
          auditEvent(
            "developer-application.binding.created",
            applicationId,
            context,
            {
              bindingId,
              bindingKind: kind,
              targetResourceId: target.resourceId,
              targetResourceType: target.resourceType,
            },
          ),
          tenant(context),
        );
        return binding;
      }),
    removeBinding: (applicationId, bindingId, context) =>
      withApplicationLock(applicationId, context, async () => {
        await requireApplication(applicationId, context, "edit");
        const normalizedBindingId = requiredSafeId(bindingId, "binding id");
        const existing = await store.getBinding(
          namespace,
          applicationId,
          normalizedBindingId,
          tenant(context),
        );
        if (!existing)
          throw new DeveloperApplicationError(
            "application binding not found",
            404,
            "APPLICATION_BINDING_NOT_FOUND",
          );
        const removed = await store.commitBindingRemoval(
          namespace,
          applicationId,
          normalizedBindingId,
          context.actor,
          now(),
          auditEvent(
            "developer-application.binding.removed",
            applicationId,
            context,
            {
              bindingId: normalizedBindingId,
              bindingKind: existing.kind,
              targetResourceId: existing.targetResourceId,
            },
          ),
          tenant(context),
        );
        if (!removed)
          throw new DeveloperApplicationError(
            "application binding not found",
            404,
            "APPLICATION_BINDING_NOT_FOUND",
          );
        return removed;
      }),
    listRegistryPackages: async (projectId, limit, context) => {
      const normalizedProjectId = requiredSafeId(projectId, "project id");
      if (!contextAllowsProject(normalizedProjectId, context)) return [];
      const applications = await store.listApplications(
        namespace,
        normalizedProjectId,
        boundedLimit(limit),
        tenant(context),
      );
      const packages = await Promise.all(
        applications.map((application) =>
          registryPackageFor(application, context),
        ),
      );
      return packages
        .filter((entry): entry is OsdkRegistryPackageRecord => entry !== null)
        .sort(
          (left, right) =>
            left.packageName.localeCompare(right.packageName) ||
            left.applicationId.localeCompare(right.applicationId),
        );
    },
    getRegistryPackage: async (applicationId, context) => {
      const application = await store.getApplication(
        namespace,
        requiredSafeId(applicationId, "application id"),
        tenant(context),
      );
      if (!application || !contextAllowsProject(application.projectId, context))
        return null;
      return registryPackageFor(application, context);
    },
    readArtifact: async (
      applicationId,
      semver,
      context,
      language = "typescript",
    ) => {
      await requireApplication(applicationId, context);
      const version = await store.getVersion(
        namespace,
        applicationId,
        requiredSemver(semver),
        tenant(context),
      );
      if (!version)
        throw new DeveloperApplicationError(
          "SDK version not found",
          404,
          "SDK_VERSION_NOT_FOUND",
        );
      const selected = osdkPackageArtifacts(version).find(
        (entry) => entry.language === language,
      );
      if (!selected)
        throw new DeveloperApplicationError(
          "SDK language artifact not found",
          404,
          "SDK_ARTIFACT_NOT_FOUND",
          { language },
        );
      assertOsdkArtifactSize(selected.artifact.bytes, language);
      const content = await readExactOsdkArtifact(
        blobStore.stream(selected.artifact.blobRef),
        selected.artifact.bytes,
      );
      if (
        content.length !== selected.artifact.bytes ||
        sha256Hex(content) !== selected.artifact.sha256
      ) {
        throw new DeveloperApplicationError(
          "SDK artifact integrity verification failed",
          500,
          "ARTIFACT_INTEGRITY_FAILED",
        );
      }
      await appendAudit("osdk.artifact.downloaded", applicationId, context, {
        artifactSha256: selected.artifact.sha256,
        language,
        semver: version.semver,
      });
      return { version, artifact: selected.artifact, content };
    },
  };
  return service;
}

interface ValidationSnapshot {
  result: DeveloperApplicationValidationResult;
  ontology: OntologyRegistryResponse;
  actions: ActionTypeRegistryResponse;
  logicFunctions: LogicFunctionDefinition[];
}

function resourceSelectionIssues(
  application: DeveloperApplicationRecord,
  selection: DeveloperApplicationResourceSelection,
  ontology: OntologyRegistryResponse,
  actions: ActionTypeRegistryResponse,
  logic: LogicRegistryResponse,
  visibleLogicFunctions: LogicFunctionDefinition[],
): DeveloperApplicationValidationIssue[] {
  const issues: DeveloperApplicationValidationIssue[] = [];
  if (!ontology.ok || !actions.ok || !logic.ok) {
    issues.push(
      issue(
        "error",
        "registry_invalid",
        "registry",
        "One or more source registries are invalid.",
      ),
    );
  }
  if (
    !selection.objectTypeIds.length &&
    !selection.interfaceTypeIds.length &&
    !selection.linkTypeIds.length &&
    !selection.actionTypeIds.length &&
    !selection.logicFunctionIds.length &&
    !selection.platformOperations.length
  ) {
    issues.push(
      issue(
        "error",
        "selection_empty",
        "registry",
        "At least one application resource or platform operation must be selected.",
      ),
    );
  }
  const objectTypes = byId(ontology.objectTypes);
  const interfaceTypes = byId(ontology.interfaces ?? []);
  const links = byId(ontology.links);
  const actionTypes = byId(actions.actionTypes);
  const logicFunctions = byId(visibleLogicFunctions);
  selectedResourceIssues(
    selection.objectTypeIds,
    objectTypes,
    "objectTypeIds",
    application.projectId,
    issues,
  );
  selectedResourceIssues(
    selection.interfaceTypeIds,
    interfaceTypes,
    "interfaceTypeIds",
    application.projectId,
    issues,
  );
  selectedResourceIssues(
    selection.linkTypeIds,
    links,
    "linkTypeIds",
    application.projectId,
    issues,
  );
  selectedResourceIssues(
    selection.actionTypeIds,
    actionTypes,
    "actionTypeIds",
    application.projectId,
    issues,
  );
  selectedResourceIssues(
    selection.logicFunctionIds,
    logicFunctions,
    "logicFunctionIds",
    application.projectId,
    issues,
  );

  const selectedObjects = new Set(selection.objectTypeIds);
  const selectedInterfaces = new Set(selection.interfaceTypeIds);
  const selectedActions = new Set(selection.actionTypeIds);
  const selectedLinks = new Set(selection.linkTypeIds);
  const selectedOperations = new Set(selection.platformOperations);
  for (const interfaceId of selection.interfaceTypeIds) {
    const interfaceType = interfaceTypes.get(interfaceId);
    if (!interfaceType) continue;
    for (const dependency of interfaceType.extendsInterfaceIds ?? []) {
      requireDependency(
        selectedInterfaces,
        dependency,
        "interfaceTypeIds",
        interfaceId,
        issues,
      );
    }
  }
  for (const linkId of selection.linkTypeIds) {
    const link = links.get(linkId);
    if (!link) continue;
    requireDependency(
      selectedObjects,
      link.from,
      "linkTypeIds",
      linkId,
      issues,
    );
    requireDependency(selectedObjects, link.to, "linkTypeIds", linkId, issues);
  }
  for (const actionId of selection.actionTypeIds) {
    const action = actionTypes.get(actionId);
    if (!action) continue;
    const dependencies = unique([
      ...action.objectTypes,
      action.ontology.primaryObjectType,
      ...action.ontology.affectedObjectTypes,
      ...action.ontology.effectObjectTypes,
      ...action.parameters
        .map((parameter) => parameter.objectType)
        .filter(isString),
      ...action.effects.map((effect) => effect.target),
    ]);
    for (const dependency of dependencies)
      requireDependency(
        selectedObjects,
        dependency,
        "actionTypeIds",
        actionId,
        issues,
      );
  }
  for (const functionId of selection.logicFunctionIds) {
    const fn = logicFunctions.get(functionId);
    if (!fn) continue;
    for (const dependency of fn.ontologyBinding.objectTypeIds) {
      requireDependency(
        selectedObjects,
        dependency,
        "logicFunctionIds",
        functionId,
        issues,
      );
    }
    for (const dependency of fn.ontologyBinding.linkTypeIds ?? []) {
      requireDependency(
        selectedLinks,
        dependency,
        "logicFunctionIds",
        functionId,
        issues,
      );
    }
    for (const binding of fn.actionBindings) {
      requireDependency(
        selectedActions,
        binding.actionTypeId,
        "logicFunctionIds",
        functionId,
        issues,
      );
    }
  }
  if (selection.objectTypeIds.length || selection.interfaceTypeIds.length) {
    requireOperation(
      selectedOperations,
      "objects.query",
      "objectTypeIds",
      issues,
    );
    requireOperation(
      selectedOperations,
      "objects.read",
      "objectTypeIds",
      issues,
    );
  }
  if (selection.linkTypeIds.length)
    requireOperation(
      selectedOperations,
      "objects.traverse",
      "linkTypeIds",
      issues,
    );
  if (selection.actionTypeIds.length) {
    requireOperation(
      selectedOperations,
      "actions.validate",
      "actionTypeIds",
      issues,
    );
    requireOperation(
      selectedOperations,
      "actions.propose",
      "actionTypeIds",
      issues,
    );
  }
  if (selection.logicFunctionIds.length)
    requireOperation(
      selectedOperations,
      "logic.run",
      "logicFunctionIds",
      issues,
    );
  return uniqueIssues(issues);
}

function selectedResourceIssues<T extends { id: string; projectId?: string }>(
  ids: string[],
  resources: Map<string, T>,
  field: keyof DeveloperApplicationResourceSelection,
  projectId: string,
  issues: DeveloperApplicationValidationIssue[],
): void {
  for (const id of ids) {
    const resource = resources.get(id);
    if (!resource) {
      issues.push(
        issue(
          "error",
          "resource_not_found",
          field,
          `Selected resource '${id}' was not found in the scoped registry.`,
          id,
        ),
      );
    } else if (resource.projectId && resource.projectId !== projectId) {
      issues.push(
        issue(
          "error",
          "resource_outside_project_scope",
          field,
          `Selected resource '${id}' belongs to another project.`,
          id,
        ),
      );
    }
  }
}

function requireDependency(
  selected: Set<string>,
  dependencyId: string,
  field: keyof DeveloperApplicationResourceSelection,
  resourceId: string,
  issues: DeveloperApplicationValidationIssue[],
): void {
  if (selected.has(dependencyId)) return;
  issues.push(
    issue(
      "error",
      "resource_dependency_missing",
      field,
      `Selected resource '${resourceId}' requires '${dependencyId}', which is not explicitly selected.`,
      resourceId,
      dependencyId,
    ),
  );
}

function requireOperation(
  selected: Set<PlatformSdkOperationId>,
  operation: PlatformSdkOperationId,
  field: keyof DeveloperApplicationResourceSelection,
  issues: DeveloperApplicationValidationIssue[],
): void {
  if (selected.has(operation)) return;
  issues.push(
    issue(
      "error",
      "resource_dependency_missing",
      field,
      `Selected resources require platform operation '${operation}'.`,
      undefined,
      operation,
    ),
  );
}

function buildManifest(
  application: DeveloperApplicationRecord,
  semver: string,
  validation: ValidationSnapshot,
  generatedAt: string,
): OsdkResourceManifest {
  const selection = validation.result.normalizedSelection;
  const objects = byId(validation.ontology.objectTypes);
  const interfaces = byId(validation.ontology.interfaces ?? []);
  const links = byId(validation.ontology.links);
  const actions = byId(validation.actions.actionTypes);
  const functions = byId(validation.logicFunctions);
  return {
    schemaVersion: 1,
    applicationId: application.applicationId,
    projectId: application.projectId,
    packageName: `@foundry-platform/osdk-${application.slug}`,
    packageVersion: semver,
    generatorVersion: OSDK_GENERATOR_VERSION,
    selection,
    sourceVersions: validation.result.sourceVersions,
    objectTypes: selectedDefinitions(selection.objectTypeIds, objects),
    interfaceTypes: selectedDefinitions(selection.interfaceTypeIds, interfaces),
    links: selectedDefinitions(selection.linkTypeIds, links),
    actionTypes: selectedDefinitions(selection.actionTypeIds, actions),
    logicFunctions: selectedDefinitions(selection.logicFunctionIds, functions),
    generatedAt,
  };
}

function compatibilityReport(
  previous: OsdkVersionRecord | null,
  manifest: OsdkResourceManifest,
): OsdkCompatibilityReport {
  if (!previous)
    return { level: "initial", requiredBump: "initial", changes: [] };
  const changes: OsdkCompatibilityChange[] = [
    ...definitionChanges(
      "object_type",
      previous.resourceManifest.objectTypes,
      manifest.objectTypes,
    ),
    ...definitionChanges(
      "interface_type",
      previous.resourceManifest.interfaceTypes ?? [],
      manifest.interfaceTypes ?? [],
    ),
    ...definitionChanges(
      "link_type",
      previous.resourceManifest.links,
      manifest.links,
    ),
    ...definitionChanges(
      "action_type",
      previous.resourceManifest.actionTypes,
      manifest.actionTypes,
    ),
    ...definitionChanges(
      "logic_function",
      previous.resourceManifest.logicFunctions,
      manifest.logicFunctions,
    ),
    ...stringResourceChanges(
      "platform_operation",
      previous.resourceManifest.selection.platformOperations,
      manifest.selection.platformOperations,
    ),
  ];
  const requiredBump: OsdkCompatibilityLevel = changes.some(
    (change) => change.breaking,
  )
    ? "major"
    : changes.some((change) => change.kind === "added")
      ? "minor"
      : "patch";
  return {
    level: requiredBump,
    requiredBump,
    previousVersion: previous.semver,
    changes,
  };
}

function definitionChanges(
  resourceKind: OsdkCompatibilityChange["resourceKind"],
  previous: Array<{ id: string }>,
  current: Array<{ id: string }>,
): OsdkCompatibilityChange[] {
  const previousMap = byId(previous);
  const currentMap = byId(current);
  const changes: OsdkCompatibilityChange[] = [];
  for (const [id, definition] of previousMap) {
    const next = currentMap.get(id);
    if (!next)
      changes.push({
        kind: "removed",
        resourceKind,
        resourceId: id,
        detail: "Resource removed from manifest.",
        breaking: true,
      });
    else if (canonicalJson(definition) !== canonicalJson(next)) {
      changes.push({
        kind: "changed",
        resourceKind,
        resourceId: id,
        detail: "Resource definition changed.",
        breaking: true,
      });
    }
  }
  for (const id of currentMap.keys()) {
    if (!previousMap.has(id))
      changes.push({
        kind: "added",
        resourceKind,
        resourceId: id,
        detail: "Resource added to manifest.",
        breaking: false,
      });
  }
  return changes.sort(changeSort);
}

function stringResourceChanges(
  resourceKind: OsdkCompatibilityChange["resourceKind"],
  previous: string[],
  current: string[],
): OsdkCompatibilityChange[] {
  const before = new Set(previous);
  const after = new Set(current);
  return [
    ...previous
      .filter((id) => !after.has(id))
      .map((id): OsdkCompatibilityChange => ({
        kind: "removed",
        resourceKind,
        resourceId: id,
        detail: "Operation removed from manifest.",
        breaking: true,
      })),
    ...current
      .filter((id) => !before.has(id))
      .map((id): OsdkCompatibilityChange => ({
        kind: "added",
        resourceKind,
        resourceId: id,
        detail: "Operation added to manifest.",
        breaking: false,
      })),
  ].sort(changeSort);
}

function assertCompatibleVersion(
  previous: OsdkVersionRecord | null,
  requested: string,
  requiredBump: OsdkCompatibilityLevel,
): void {
  if (!previous) return;
  const before = parseSemver(previous.semver);
  const after = parseSemver(requested);
  if (compareSemver(after, before) <= 0) {
    throw new DeveloperApplicationError(
      "SDK version must be greater than the latest ready version",
      409,
      "SDK_VERSION_NOT_INCREASING",
      {
        previousVersion: previous.semver,
        requestedVersion: requested,
      },
    );
  }
  const satisfies =
    requiredBump === "major"
      ? after.major > before.major
      : requiredBump === "minor"
        ? after.major > before.major ||
          (after.major === before.major && after.minor > before.minor)
        : true;
  if (!satisfies) {
    throw new DeveloperApplicationError(
      `SDK changes require a ${requiredBump} version bump`,
      409,
      "SDK_VERSION_BUMP_REQUIRED",
      {
        previousVersion: previous.semver,
        requestedVersion: requested,
        requiredBump,
      },
    );
  }
}

function normalizeSelection(
  value: Partial<DeveloperApplicationResourceSelection> | undefined,
): DeveloperApplicationResourceSelection {
  const operations = uniqueStrings(value?.platformOperations).filter(
    (operation): operation is PlatformSdkOperationId =>
      ALL_PLATFORM_OPERATIONS.includes(operation as PlatformSdkOperationId),
  );
  return {
    scope: "project",
    objectTypeIds: uniqueStrings(value?.objectTypeIds),
    interfaceTypeIds: uniqueStrings(value?.interfaceTypeIds),
    linkTypeIds: uniqueStrings(value?.linkTypeIds),
    actionTypeIds: uniqueStrings(value?.actionTypeIds),
    logicFunctionIds: uniqueStrings(value?.logicFunctionIds),
    platformOperations: operations,
  };
}

function emptySelection(): DeveloperApplicationResourceSelection {
  return normalizeSelection(undefined);
}

function assertSelectionWithinLimit(
  selection: DeveloperApplicationResourceSelection,
): void {
  const count =
    selection.objectTypeIds.length +
    selection.interfaceTypeIds.length +
    selection.linkTypeIds.length +
    selection.actionTypeIds.length +
    selection.logicFunctionIds.length;
  if (count <= DEVELOPER_APPLICATION_RESOURCE_LIMIT) return;
  throw new DeveloperApplicationError(
    `A Developer Application can select at most ${DEVELOPER_APPLICATION_RESOURCE_LIMIT} Ontology resources.`,
    400,
    "RESOURCE_SELECTION_LIMIT_EXCEEDED",
    { count, limit: DEVELOPER_APPLICATION_RESOURCE_LIMIT },
  );
}

function selectionIncludesResource(
  selection: DeveloperApplicationResourceSelection,
  kind: NonNullable<
    DeveloperApplicationRestrictionRequirement["resources"]
  >[number]["kind"],
  id: string,
): boolean {
  if (kind === "object_type") return selection.objectTypeIds.includes(id);
  if (kind === "interface_type") return selection.interfaceTypeIds.includes(id);
  if (kind === "link_type") return selection.linkTypeIds.includes(id);
  if (kind === "action_type") return selection.actionTypeIds.includes(id);
  return selection.logicFunctionIds.includes(id);
}

function normalizeAuthorizationProfile(
  value: Partial<DeveloperApplicationAuthorizationProfile> | undefined,
  applicationType: DeveloperApplicationRecord["applicationType"],
): DeveloperApplicationAuthorizationProfile {
  const supportedModes: DeveloperApplicationAuthorizationProfile["mode"][] =
    applicationType === "client"
      ? ["user_delegated"]
      : applicationType === "backend_service"
        ? ["service_principal"]
        : ["user_delegated", "service_principal"];
  const requestedModes = Array.isArray(value?.modes)
    ? value.modes.filter(
        (
          candidate,
        ): candidate is DeveloperApplicationAuthorizationProfile["mode"] =>
          supportedModes.includes(candidate),
      )
    : [];
  const modes = Array.from(
    new Set(requestedModes.length ? requestedModes : supportedModes),
  );
  const defaultMode =
    applicationType === "client" ? "user_delegated" : "service_principal";
  const mode = modes.includes(value?.mode ?? defaultMode)
    ? (value?.mode ?? defaultMode)
    : modes[0]!;
  return {
    mode,
    modes,
    restrictionMode:
      value?.restrictionMode === "unrestricted" ? "unrestricted" : "restricted",
    redirectUris: normalizeUrls(value?.redirectUris, false),
    corsOrigins: normalizeUrls(value?.corsOrigins, true),
    sharedOrganizationIds: normalizeSafeIds(value?.sharedOrganizationIds),
    sharedPrincipalIds: normalizeSafeIds(value?.sharedPrincipalIds),
    sharedPrincipalRoles: normalizeSharingRoles(value?.sharedPrincipalRoles),
  };
}

function normalizeSharingRoles(
  value: unknown,
): Record<string, DeveloperApplicationSharingRole> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([principalId, role]) =>
      SAFE_ID_RE.test(principalId.trim()) &&
      (role === "owner" || role === "editor" || role === "viewer")
        ? [[principalId.trim(), role]]
        : [],
    ),
  );
}

function normalizeSafeIds(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return unique(
    values.flatMap((value) =>
      typeof value === "string" && SAFE_ID_RE.test(value.trim())
        ? [value.trim()]
        : [],
    ),
  );
}

function requiredHostingDomain(value: {
  subdomain?: string;
  customDomain?: string;
}):
  | { domainType: "enrollment_subdomain"; subdomain: string }
  | { domainType: "custom_domain"; customDomain: string } {
  if (value.subdomain && value.customDomain) {
    throw new DeveloperApplicationError(
      "choose either an enrollment subdomain or a custom domain",
      422,
      "HOSTING_DOMAIN_TYPE_CONFLICT",
    );
  }
  if (value.customDomain) {
    const customDomain = value.customDomain.trim().toLowerCase();
    if (
      customDomain.length > 253 ||
      !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
        customDomain,
      )
    ) {
      throw new DeveloperApplicationError(
        "invalid custom hosting domain",
        422,
        "INVALID_CUSTOM_HOSTING_DOMAIN",
      );
    }
    return { domainType: "custom_domain", customDomain };
  }
  const subdomain = requiredText(value.subdomain, "subdomain").toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(subdomain)) {
    throw new DeveloperApplicationError(
      "invalid hosted application subdomain",
      422,
      "INVALID_HOSTING_SUBDOMAIN",
    );
  }
  return { domainType: "enrollment_subdomain", subdomain };
}

function boundedCsp(value: string): string {
  const csp = value.trim();
  if (csp.length > 8_192 || /[\r\n\0]/.test(csp)) {
    throw new DeveloperApplicationError(
      "content security policy is invalid",
      422,
      "INVALID_HOSTING_CSP",
    );
  }
  return csp;
}

function requiredHostingInstallDomain(
  value: string | undefined,
  field: "subdomain" | "customDomain",
): string {
  const normalized = value?.trim().toLowerCase();
  if (!normalized)
    throw new DeveloperApplicationError(
      `Marketplace installation requires ${field}`,
      422,
      "MARKETPLACE_APPLICATION_DOMAIN_REQUIRED",
      { field },
    );
  return normalized;
}

function normalizeLoadedApplication(
  application: DeveloperApplicationRecord,
): DeveloperApplicationRecord {
  const normalizedAuthorizationProfile = normalizeAuthorizationProfile(
    application.authorizationProfile,
    application.applicationType,
  );
  return {
    ...application,
    icon: applicationIcon(application.icon),
    iconColor: applicationIconColor(application.iconColor),
    resourceSelection: normalizeSelection(application.resourceSelection),
    authorizationProfile: {
      ...normalizedAuthorizationProfile,
      restrictionMode:
        application.authorizationProfile.restrictionMode ?? "restricted",
      sharedPrincipalRoles: normalizeSharingRoles(
        application.authorizationProfile.sharedPrincipalRoles,
      ),
    },
  };
}

function applicationIcon(value: string | undefined): string {
  const icon = value?.trim().toLowerCase();
  return icon && /^[a-z0-9][a-z0-9-]{0,63}$/.test(icon) ? icon : "media";
}

function applicationIconColor(value: string | undefined): string {
  const color = value?.trim().toLowerCase();
  return color && /^#[0-9a-f]{6}$/.test(color) ? color : "#4c90d9";
}

function normalizeUrls(values: unknown, originsOnly: boolean): string[] {
  if (!Array.isArray(values)) return [];
  return unique(
    values.flatMap((value): string[] => {
      if (typeof value !== "string" || !value.trim()) return [];
      try {
        const url = new URL(value.trim());
        if (url.protocol !== "http:" && url.protocol !== "https:") return [];
        return [originsOnly ? url.origin : url.toString()];
      } catch {
        return [];
      }
    }),
  );
}

function normalizeSlug(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  if (!SLUG_RE.test(slug))
    throw new DeveloperApplicationError(
      "invalid developer application slug",
      400,
      "INVALID_APPLICATION_SLUG",
    );
  return slug;
}

function assertRevision(
  application: DeveloperApplicationRecord,
  expected: number,
): void {
  if (!Number.isInteger(expected) || expected !== application.revision) {
    throw new DeveloperApplicationError(
      "developer application revision conflict",
      409,
      "APPLICATION_REVISION_CONFLICT",
      {
        actualRevision: application.revision,
        expectedRevision: expected,
      },
    );
  }
}

function assertMutable(application: DeveloperApplicationRecord): void {
  if (application.status === "archived")
    throw new DeveloperApplicationError(
      "developer application is archived",
      410,
      "APPLICATION_ARCHIVED",
    );
}

function issue(
  severity: DeveloperApplicationValidationIssue["severity"],
  code: DeveloperApplicationValidationIssue["code"],
  field: DeveloperApplicationValidationIssue["field"],
  message: string,
  resourceId?: string,
  dependencyId?: string,
): DeveloperApplicationValidationIssue {
  return {
    severity,
    code,
    field,
    message,
    ...(resourceId ? { resourceId } : {}),
    ...(dependencyId ? { dependencyId } : {}),
  };
}

function uniqueIssues(
  issues: DeveloperApplicationValidationIssue[],
): DeveloperApplicationValidationIssue[] {
  const seen = new Set<string>();
  return issues.filter((entry) => {
    const key = `${entry.severity}\0${entry.code}\0${entry.field}\0${entry.resourceId ?? ""}\0${entry.dependencyId ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function byId<T extends { id: string }>(values: T[]): Map<string, T> {
  return new Map(values.map((value) => [value.id, value]));
}

function selectedDefinitions<T>(
  ids: string[],
  definitions: Map<string, T>,
): T[] {
  return ids
    .map((id) => definitions.get(id))
    .filter((value): value is T => value !== undefined);
}

function uniqueStrings(value: unknown): string[] {
  return Array.isArray(value) ? unique(value.filter(isString)).sort() : [];
}

function unique(values: string[]): string[] {
  return Array.from(
    new Set(values.map((value) => value.trim()).filter(Boolean)),
  );
}

function authorizedSecurityMarkings(
  requested: unknown,
  context: DeveloperApplicationAccessContext,
): string[] {
  const markings = uniqueStrings(requested);
  const granted = new Set(uniqueStrings(context.actorMarkingIds));
  const forbidden = markings.filter((markingId) => !granted.has(markingId));
  if (forbidden.length) {
    throw new DeveloperApplicationError(
      `developer application security markings are not granted to the acting principal: ${forbidden.join(", ")}`,
      403,
      "APPLICATION_SECURITY_MARKING_FORBIDDEN",
      { markingIds: forbidden },
    );
  }
  return markings;
}

function isString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

function requiredText(value: unknown, field: string): string {
  const normalized = text(value);
  if (!normalized)
    throw new DeveloperApplicationError(
      `${field} is required`,
      400,
      "INVALID_REQUEST",
      { field },
    );
  return normalized;
}

function assertSafeId(value: string, label: string): void {
  if (!value || !SAFE_ID_RE.test(value))
    throw new DeveloperApplicationError(
      `invalid ${label}`,
      400,
      "INVALID_IDENTIFIER",
      { label },
    );
}

function requiredSafeId(value: unknown, label: string): string {
  const normalized = requiredText(value, label);
  assertSafeId(normalized, label);
  return normalized;
}

function requiredIdempotencyKey(value: unknown): string {
  const normalized = requiredText(value, "idempotencyKey");
  if (!IDEMPOTENCY_KEY_RE.test(normalized)) {
    throw new DeveloperApplicationError(
      "invalid idempotency key",
      400,
      "INVALID_IDEMPOTENCY_KEY",
    );
  }
  return normalized;
}

function requiredSemver(value: unknown): string {
  const normalized = requiredText(value, "semver");
  if (!SEMVER_RE.test(normalized))
    throw new DeveloperApplicationError(
      "invalid semantic version",
      400,
      "INVALID_SEMVER",
    );
  return normalized;
}

function parseSemver(value: string): {
  major: number;
  minor: number;
  patch: number;
  prerelease?: string;
} {
  const match = SEMVER_RE.exec(value);
  if (!match)
    throw new DeveloperApplicationError(
      "invalid semantic version",
      400,
      "INVALID_SEMVER",
    );
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    ...(match[4] ? { prerelease: match[4] } : {}),
  };
}

function compareSemver(
  left: ReturnType<typeof parseSemver>,
  right: ReturnType<typeof parseSemver>,
): number {
  return (
    left.major - right.major ||
    left.minor - right.minor ||
    left.patch - right.patch ||
    (left.prerelease === right.prerelease ? 0 : left.prerelease ? -1 : 1)
  );
}

function boundedLimit(value: number): number {
  return Math.max(
    1,
    Math.min(Number.isFinite(value) ? Math.floor(value) : 100, 500),
  );
}

function requiredBindingKind(
  value: unknown,
): DeveloperApplicationBindingRecord["kind"] {
  if (value === "code_repository" || value === "hosted_application")
    return value;
  throw new DeveloperApplicationError(
    "invalid developer application binding kind",
    400,
    "INVALID_APPLICATION_BINDING_KIND",
  );
}

function usageSummary(
  application: DeveloperApplicationRecord,
  records: DeveloperApplicationUsageRecord[],
  generatedAt: string,
): DeveloperApplicationUsageSummary {
  const summarize = (
    ids: string[],
    idForRecord: (
      record: DeveloperApplicationUsageRecord,
    ) => string | undefined,
  ) =>
    Array.from(new Set(ids))
      .sort()
      .map((id) => {
        const matching = records.filter((record) => idForRecord(record) === id);
        const authorized = matching.filter(
          (record) => record.decision === "authorized",
        ).length;
        const denied = matching.length - authorized;
        return { id, authorized, denied, total: matching.length };
      });
  const authorized = records.filter(
    (record) => record.decision === "authorized",
  ).length;
  return {
    applicationId: application.applicationId,
    projectId: application.projectId,
    generatedAt,
    authorized,
    denied: records.length - authorized,
    total: records.length,
    byOperation: summarize(
      records.map((record) => record.operation),
      (record) => record.operation,
    ),
    byReason: summarize(
      records.flatMap((record) =>
        record.reasonCode ? [record.reasonCode] : [],
      ),
      (record) => record.reasonCode,
    ),
    records,
  };
}

function contextAllowsProject(
  projectId: string,
  context: DeveloperApplicationAccessContext,
): boolean {
  return !context.projectId || context.projectId === projectId;
}

function manifestIncludesResource(
  manifest: OsdkResourceManifest,
  kind: DeveloperApplicationRestrictedResourceKind,
  resourceId: string,
): boolean {
  switch (kind) {
    case "object_type":
      return (
        manifest.selection.objectTypeIds.includes(resourceId) ||
        (manifest.interfaceTypes ?? []).some(
          (interfaceType) =>
            (manifest.selection.interfaceTypeIds ?? []).includes(
              interfaceType.id,
            ) && interfaceType.implementedBy.includes(resourceId),
        )
      );
    case "interface_type":
      return (manifest.selection.interfaceTypeIds ?? []).includes(resourceId);
    case "link_type":
      return manifest.selection.linkTypeIds.includes(resourceId);
    case "action_type":
      return manifest.selection.actionTypeIds.includes(resourceId);
    case "logic_function":
      return manifest.selection.logicFunctionIds.includes(resourceId);
  }
}

function applicationSelectionIncludesResource(
  selection: DeveloperApplicationResourceSelection,
  manifest: OsdkResourceManifest,
  kind: DeveloperApplicationRestrictedResourceKind,
  resourceId: string,
): boolean {
  if (selectionIncludesResource(selection, kind, resourceId)) return true;
  return (
    kind === "object_type" &&
    (manifest.interfaceTypes ?? []).some(
      (interfaceType) =>
        selection.interfaceTypeIds.includes(interfaceType.id) &&
        interfaceType.implementedBy.includes(resourceId),
    )
  );
}

function changeSort(
  left: OsdkCompatibilityChange,
  right: OsdkCompatibilityChange,
): number {
  return (
    left.resourceKind.localeCompare(right.resourceKind) ||
    left.resourceId.localeCompare(right.resourceId) ||
    left.kind.localeCompare(right.kind)
  );
}

function errorCode(error: unknown): string {
  const code =
    error && typeof error === "object" && "details" in error
      ? (error as { details?: { code?: unknown } }).details?.code
      : undefined;
  return typeof code === "string" ? code : "GENERATION_FAILED";
}

function sha256Hex(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

function assertOsdkArtifactSize(bytes: number, language: string): void {
  if (
    !Number.isSafeInteger(bytes) ||
    bytes < 0 ||
    bytes > MAX_OSDK_ARTIFACT_BYTES
  ) {
    throw new DeveloperApplicationError(
      `${language} SDK artifact exceeds the ${MAX_OSDK_ARTIFACT_BYTES}-byte limit`,
      413,
      "ARTIFACT_SIZE_LIMIT_EXCEEDED",
    );
  }
}

async function readExactOsdkArtifact(
  stream: AsyncIterable<Buffer>,
  expectedBytes: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of stream) {
    totalBytes += chunk.byteLength;
    if (totalBytes > expectedBytes || totalBytes > MAX_OSDK_ARTIFACT_BYTES) {
      throw new DeveloperApplicationError(
        "SDK artifact content size does not match its persisted metadata",
        500,
        "ARTIFACT_INTEGRITY_FAILED",
      );
    }
    chunks.push(chunk);
  }
  if (totalBytes !== expectedBytes) {
    throw new DeveloperApplicationError(
      "SDK artifact content size does not match its persisted metadata",
      500,
      "ARTIFACT_INTEGRITY_FAILED",
    );
  }
  return Buffer.concat(chunks, totalBytes);
}

function publicAuthorizationClient(
  client: StoredDeveloperApplicationAuthorizationClient,
): DeveloperApplicationAuthorizationClientRecord {
  const { secretRef: _secretRef, ...publicClient } = client;
  return publicClient;
}

function publicLongLivedToken(
  token: StoredDeveloperApplicationLongLivedToken,
): DeveloperApplicationLongLivedTokenSummary {
  const {
    tokenHash: _tokenHash,
    organizationId: _organizationId,
    spaceId: _spaceId,
    authorizationMode: _authorizationMode,
    ...summary
  } = token;
  return summary;
}

function publicHostingAsset(
  asset: StoredDeveloperApplicationHostingAsset,
): DeveloperApplicationHostingAssetSummary {
  const { blobRef: _blobRef, entries: _entries, ...summary } = asset;
  return summary;
}

async function inspectHostingArchive(
  content: Buffer,
): Promise<Array<{ path: string; bytes: number }>> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(content, { checkCRC32: true });
  } catch {
    throw new DeveloperApplicationError(
      "website asset is not a valid ZIP archive",
      422,
      "HOSTING_ARCHIVE_INVALID",
    );
  }
  const entries: Array<{ path: string; bytes: number }> = [];
  let expandedBytes = 0;
  for (const [rawPath, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    const path = safeHostingAssetPath(rawPath);
    const bytes =
      (entry as unknown as { _data?: { uncompressedSize?: number } })._data
        ?.uncompressedSize ?? 0;
    expandedBytes += bytes;
    entries.push({ path, bytes });
    if (
      entries.length > MAX_HOSTING_ARCHIVE_ENTRIES ||
      expandedBytes > MAX_HOSTING_EXPANDED_BYTES
    ) {
      throw new DeveloperApplicationError(
        "website asset expands beyond the supported limits",
        413,
        "HOSTING_ARCHIVE_EXPANDED_LIMIT",
      );
    }
  }
  if (!entries.some((entry) => entry.path === "index.html")) {
    throw new DeveloperApplicationError(
      "website asset must contain index.html at the archive root",
      422,
      "HOSTING_INDEX_REQUIRED",
    );
  }
  return entries.sort((left, right) => left.path.localeCompare(right.path));
}

async function remapMarketplaceWebsiteAsset(
  content: Buffer,
  values: {
    clientId?: string;
    foundryUrl: string;
    ontologyRid: string;
    redirectUrl: string;
  },
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(content, { checkCRC32: true });
  const index = zip.file("index.html");
  if (!index)
    throw new DeveloperApplicationError(
      "website asset must contain index.html at the archive root",
      422,
      "HOSTING_INDEX_REQUIRED",
    );
  let html = await index.async("string");
  const mappings = [
    ...(values.clientId
      ? [
          {
            metaName: "osdk-clientId",
            placeholder: "%VITE_FOUNDRY_CLIENT_ID%",
            value: values.clientId,
          },
        ]
      : []),
    {
      metaName: "osdk-redirectUrl",
      placeholder: "%VITE_FOUNDRY_REDIRECT_URL%",
      value: values.redirectUrl,
    },
    {
      metaName: "osdk-foundryUrl",
      placeholder: "%VITE_FOUNDRY_API_URL%",
      value: values.foundryUrl,
    },
    {
      metaName: "osdk-ontologyRid",
      placeholder: "%VITE_FOUNDRY_ONTOLOGY_RID%",
      value: values.ontologyRid,
    },
  ];
  for (const mapping of mappings) {
    html = html.replaceAll(mapping.placeholder, mapping.value);
    html = html.replace(/<meta\b[^>]*>/gi, (tag) => {
      const name = tag.match(/\bname\s*=\s*(["'])(.*?)\1/i)?.[2];
      if (name !== mapping.metaName) return tag;
      const escaped = escapeHtmlAttribute(mapping.value);
      return /\bcontent\s*=\s*(["']).*?\1/i.test(tag)
        ? tag.replace(/\bcontent\s*=\s*(["']).*?\1/i, `content="${escaped}"`)
        : tag.replace(/\s*\/?>$/, ` content="${escaped}">`);
    });
  }
  zip.file("index.html", html);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function safeHostingFileName(value: string): string {
  const fileName =
    value.trim().replace(/[/\\]/g, "_").slice(0, 180) || "website.zip";
  return fileName.toLowerCase().endsWith(".zip") ? fileName : `${fileName}.zip`;
}

function safeHostingAssetPath(value: string): string {
  const normalized = value.replace(/\\/g, "/").replace(/^\/+/, "");
  if (
    !normalized ||
    normalized.includes("\0") ||
    normalized
      .split("/")
      .some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new DeveloperApplicationError(
      "invalid hosted website file path",
      400,
      "HOSTING_FILE_PATH_INVALID",
    );
  }
  return normalized;
}

function hostingMediaType(path: string): string {
  const extension = path.split(".").pop()?.toLowerCase();
  return (
    (
      {
        css: "text/css; charset=utf-8",
        gif: "image/gif",
        html: "text/html; charset=utf-8",
        ico: "image/x-icon",
        jpeg: "image/jpeg",
        jpg: "image/jpeg",
        js: "text/javascript; charset=utf-8",
        json: "application/json; charset=utf-8",
        png: "image/png",
        svg: "image/svg+xml; charset=utf-8",
        txt: "text/plain; charset=utf-8",
        webp: "image/webp",
        woff: "font/woff",
        woff2: "font/woff2",
      } as Record<string, string>
    )[extension ?? ""] ?? "application/octet-stream"
  );
}

function authorizationClientAllowlist(
  requested: string[] | undefined,
  allowed: string[],
  label: "redirect URI" | "CORS origin",
): string[] {
  if (requested === undefined) return [...allowed];
  const normalized = normalizeUrls(requested, label === "CORS origin");
  if (
    normalized.length !== requested.length ||
    normalized.some((value) => !allowed.includes(value))
  ) {
    throw new DeveloperApplicationError(
      `authorization client ${label} must be an exact entry in the application allowlist`,
      422,
      "AUTHORIZATION_CLIENT_ALLOWLIST_VIOLATION",
      { field: label === "redirect URI" ? "redirectUris" : "corsOrigins" },
    );
  }
  return normalized;
}

function generateAuthorizationClientSecret(clientId: string): string {
  return `fdcs1.${createHash("sha256").update(clientId).digest("hex").slice(0, 12)}.${randomBytes(32).toString("base64url")}`;
}

function authorizationClientSecretRef(
  applicationId: string,
  clientId: string,
): string {
  return safeSecretRefSegment(
    `developer-application:${applicationId}:authorization-client:${clientId}:secret`,
  );
}

function constantTimeTextEqual(left: string, right: string): boolean {
  const leftDigest = createHash("sha256").update(left).digest();
  const rightDigest = createHash("sha256").update(right).digest();
  return timingSafeEqual(leftDigest, rightDigest);
}

function verifiedCredentialSource(
  source: PlatformPrincipalSource | undefined,
): "api_key" | "verified_session" | undefined {
  return source === "api_key" || source === "verified_session"
    ? source
    : undefined;
}

function osdkPackageArtifacts(
  version: OsdkVersionRecord,
): NonNullable<OsdkVersionRecord["artifacts"]> {
  if (version.artifacts?.length) return version.artifacts;
  const distribution = version.distribution ?? {
    registry: "foundry-internal" as const,
    packageId: osdkRegistryPackageId(version.applicationId),
    integrity: sha256Integrity(version.artifact.sha256),
    publishedAt: version.createdAt,
    publishedBy: version.createdBy,
  };
  return [
    {
      language: "typescript",
      ecosystem: "npm",
      packageName: version.packageName,
      artifact: version.artifact,
      distribution,
    },
  ];
}

function osdkRegistryPackageId(
  applicationId: string,
  language: OsdkArtifactLanguage = "typescript",
): string {
  return language === "typescript"
    ? `osdk-package:${applicationId}`
    : `osdk-package:${applicationId}:${language}`;
}

function osdkRegistryArtifactPath(
  application: Pick<DeveloperApplicationRecord, "applicationId" | "projectId">,
  semver: string,
  language?: OsdkArtifactLanguage,
): string {
  const suffix = language
    ? `/artifacts/${encodeURIComponent(language)}`
    : "/artifact";
  return `/api/osdk-registry/packages/${encodeURIComponent(application.applicationId)}/versions/${encodeURIComponent(semver)}${suffix}?projectId=${encodeURIComponent(application.projectId)}`;
}

function sha256Integrity(hexDigest: string): string {
  return `sha256-${Buffer.from(hexDigest, "hex").toString("base64")}`;
}
