import type { IncomingMessage } from "node:http";
import { PLATFORM_AUTH_PASSWORD_MIN_LENGTH } from "#shared/identity";
import { MARKETPLACE_OPERATION } from "#shared/marketplace";
import { platformRoleDescription, platformRoleLabel } from "../access/platform_auth_role_metadata.js";
import type {
  PlatformAuthBootstrapRequest,
  PlatformAuthChangePasswordRequest,
  PlatformAuthCreateGroupRequest,
  PlatformAuthCreateIdentitySourceRequest,
  PlatformAuthCreateApiKeyRequest,
  PlatformAuthCreateServiceAccountRequest,
  PlatformAuthCreateUserRequest,
  PlatformAuthApiKey,
  PlatformAuthApiKeyListCursor,
  PlatformAuthApiKeySummary,
  PlatformAuthApiKeysResponse,
  PlatformAuthApiKeyCreateResponse,
  PlatformAuthApiKeyRevokeResponse,
  PlatformAuthAdminSessionsResponse,
  PlatformAuthAuditEvent,
  PlatformAuthAuditEventsResponse,
  PlatformAuthAuthorizationModelResponse,
  PlatformAuthEffectiveAccess,
  PlatformAuthExternalIdentity,
  PlatformAuthExternalLoginCallbackRequest,
  PlatformAuthExternalLoginCallbackResponse,
  PlatformAuthGroup,
  PlatformAuthGrantCatalogResponse,
  PlatformAuthGroupDeleteResponse,
  PlatformAuthGroupResponse,
  PlatformAuthGroupsResponse,
  PlatformAuthExternalLoginStartRequest,
  PlatformAuthExternalLoginStartResponse,
  PlatformAuthIdentitySource,
  PlatformAuthIdentitySourceDeleteResponse,
  PlatformAuthIdentitySourceResponse,
  PlatformAuthIdentitySourcesResponse,
  PlatformAuthLoginOptionsRequest,
  PlatformAuthLoginOptionsResponse,
  PlatformAuthLoginRequest,
  PlatformAuthLoginResponse,
  PlatformAuthNativeSsoExchangeRequest,
  PlatformAuthNativeSsoStartRequest,
  PlatformAuthNativeRefreshRequest,
  PlatformAuthLogoutResponse,
  PlatformAuthMfaSummary,
  PlatformAuthMfaStatusResponse,
  PlatformAuthPasskeySummary,
  PlatformAuthPasswordRecoveryCodeRequest,
  PlatformAuthPermissionDescriptor,
  PlatformAuthPasswordRecoveryCodeResponse,
  PlatformAuthPasswordRecoveryQuestionId,
  PlatformAuthPasswordRecoveryQuestionRequest,
  PlatformAuthPasswordRecoveryQuestionResponse,
  PlatformAuthPasswordRecoveryResetRequest,
  PlatformAuthPasswordRecoveryResetResponse,
  PlatformAuthPasswordRecoverySummary,
  PlatformAuthPasswordRisk,
  PlatformAuthPasswordRiskReason,
  PlatformAuthPasswordChangeResponse,
  PlatformAuthPasswordResetResponse,
  PlatformAuthResetPasswordRequest,
  PlatformAuthRegisterRequest,
  PlatformAuthSession,
  PlatformAuthSessionRecord,
  PlatformAuthSessionRevokeResponse,
  PlatformAuthOtherSessionsRevokeResponse,
  PlatformObjectSecurityReferenceCatalogResponse,
  PlatformObjectSecurityReferenceValidationRequest,
  PlatformObjectSecurityReferenceValidationResponse,
  PlatformAuthSessionResponse,
  PlatformAuthSessionsResponse,
  PlatformAuthOwnSessionsResponse,
  PlatformAuthStatusResponse,
  PlatformAuthTotpDisableRequest,
  PlatformAuthTotpDisableResponse,
  PlatformAuthTotpEnableRequest,
  PlatformAuthTotpEnableResponse,
  PlatformAuthTotpSetupResponse,
  PlatformAuthWebAuthnAuthenticationOptionsResponse,
  PlatformAuthWebAuthnCompleteAuthenticationRequest,
  PlatformAuthWebAuthnRegistrationOptionsResponse,
  PlatformAuthWebAuthnRegistrationVerifyRequest,
  PlatformAuthWebAuthnRegistrationVerifyResponse,
  PlatformAuthWebAuthnCredentialDeleteResponse,
  PlatformAuthWebAuthnStartAuthenticationRequest,
  PlatformAuthServiceAccount,
  PlatformAuthServiceAccountDeleteResponse,
  PlatformAuthServiceAccountResponse,
  PlatformAuthServiceAccountsResponse,
  PlatformAuthServiceAccountStatus,
  PlatformAuthUpdateGroupRequest,
  PlatformAuthUpdateIdentitySourceRequest,
  PlatformAuthUpdateServiceAccountRequest,
  PlatformAuthUpdateUserRequest,
  PlatformAuthVersionedMutationRequest,
  PlatformAuthUser,
  PlatformAuthUserDeleteResponse,
  PlatformAuthUserResponse,
  PlatformAuthUsersResponse,
  PlatformPrincipal
} from "#shared/identity";

export type { PlatformAuthAdminSessionsResponse };
import type {
  PlatformProjectPrincipalDirectoryResponse,
  PlatformProjectPrincipalDirectoryQuery,
  PlatformProjectPrincipalRecord
} from "#shared/projects";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type {
  PlatformAuthAuthorization,
  PlatformAuthRequestContext,
  PlatformAuthRouteSession
} from "./platform_auth_request_model.js";
export type {
  PlatformAuthAuthorization,
  PlatformAuthRequestContext,
  PlatformAuthRequestResolution,
  PlatformAuthRouteSession
} from "./platform_auth_request_model.js";

export const AUTH_AREA = "auth";
export const PASSWORD_ALGORITHM = "scrypt_sha256_v2";
export const PASSWORD_MIN_LENGTH = PLATFORM_AUTH_PASSWORD_MIN_LENGTH;
export const PLATFORM_PERMISSION_PLATFORM_ADMIN = "platform.admin";
export const PLATFORM_PERMISSION_AUTH_USERS_MANAGE = "auth.users.manage";
export const PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE = "auth.identity-sources.manage";
export const PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE = "auth.service-accounts.manage";
export const PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE = "auth.sessions.manage";
export const PLATFORM_PERMISSION_AUTH_AUDIT_READ = "auth.audit.read";
export const PLATFORM_PERMISSION_AIP_CONTROL_MANAGE = "aip-control.manage";
export const PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_USER = "aip-control.credential.write.user";
export const PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM = "aip-control.credential.write.platform";
export const PLATFORM_PERMISSION_LOGIC_RUN = "logic.run";
export const PLATFORM_PERMISSION_LOGIC_MANAGE = "logic.manage";
export const PLATFORM_PERMISSION_AGENT_RUN = "agent.run";
export const PLATFORM_PERMISSION_AGENT_MANAGE = "agent.manage";
export const PLATFORM_PERMISSION_AGENT_SESSION_LOG_EXPORT = "agent.session-logs.export";
export const PLATFORM_PERMISSION_AGENT_SESSION_LOG_CONFIGURE = "agent.session-logs.configure";
export const PLATFORM_PERMISSION_PROJECT_CREATE = "project.create";
export const PLATFORM_PERMISSION_PROJECT_MANAGE = "project.manage";
export const PLATFORM_PERMISSION_WORKFLOW_LINEAGE_WRITE = "workflow-lineage.write";
export const PLATFORM_PERMISSION_MARKETPLACE_READ_LOCAL = MARKETPLACE_OPERATION.readLocalStore;
export const PLATFORM_PERMISSION_MARKETPLACE_LINK_TO_LOCAL = MARKETPLACE_OPERATION.linkToLocalStore;
export const PLATFORM_PERMISSION_MARKETPLACE_INSTALL_FROM_LOCAL = MARKETPLACE_OPERATION.installFromLocalStore;
export const PLATFORM_PERMISSION_MARKETPLACE_USE_RESOURCE_AS_INPUT = MARKETPLACE_OPERATION.useResourceAsInput;
export const PLATFORM_PERMISSION_MARKETPLACE_INSTALL_IN = MARKETPLACE_OPERATION.installIn;
export const PLATFORM_PERMISSION_MARKETPLACE_CREATE_LOCAL = MARKETPLACE_OPERATION.createLocalStore;
export const PLATFORM_PERMISSION_MARKETPLACE_CREATE_BLOCK = MARKETPLACE_OPERATION.createProduct;
export const PLATFORM_PERMISSION_MARKETPLACE_EDIT_BLOCK_SET = MARKETPLACE_OPERATION.editProduct;
export const PLATFORM_PERMISSION_MARKETPLACE_UPLOAD_ATTACHMENT = MARKETPLACE_OPERATION.uploadAttachment;
export const PLATFORM_PERMISSION_MARKETPLACE_EXPORT_BLOCK_SET = MARKETPLACE_OPERATION.exportProduct;
export const PLATFORM_PERMISSION_MARKETPLACE_IMPORT_WITH_PROVENANCE = MARKETPLACE_OPERATION.importProduct;
export const PLATFORM_PERMISSION_MARKETPLACE_EDIT_LOCAL = MARKETPLACE_OPERATION.editLocalStore;
export const PLATFORM_PERMISSION_MARKETPLACE_FINALIZE_BLOCK_SET = MARKETPLACE_OPERATION.finalizeProduct;
export const PLATFORM_PERMISSION_MARKETPLACE_MANAGE_FOUNDRY_PRODUCTS = MARKETPLACE_OPERATION.manageFoundryProducts;
export const PLATFORM_PERMISSION_FOUNDRY_DATA_GET_FILES = MARKETPLACE_OPERATION.getResourceFiles;
export const PLATFORM_PERMISSION_ONTOLOGY_EDIT = "ontology.edit";
export const PLATFORM_PERMISSION_ONTOLOGY_REVIEW = "ontology.review";
export const PLATFORM_PERMISSION_ONTOLOGY_PUBLISH = "ontology.publish";
export const PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE = "ontology.object-security.manage";
export const PLATFORM_PERMISSION_OBJECT_SET_POLICY_MANAGE = "object-sets:policy:write";
export const PLATFORM_PERMISSION_SQL_PREVIEW = "foundry-sql-server:preview";
export const PLATFORM_PERMISSION_SQL_READ = "foundry-sql-server:read";
export const PLATFORM_PERMISSION_SQL_DOWNLOAD = "foundry-sql-server:frontend-download";
export const PLATFORM_PERMISSION_SQL_WORKSHEET_READ = "foundry-sql-server:read-worksheet";
export const PLATFORM_PERMISSION_SQL_WORKSHEET_WRITE = "foundry-sql-server:write-worksheet";
export const PLATFORM_PERMISSION_BILLING_READ = "billing.read";
export const PLATFORM_PERMISSION_GOVERNED_TASK_WORKER = "runtime.governed-tasks.worker";
export const PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE = "simulation.worker-fleet-sampler.coordinate";
export const PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE = "simulation.worker-fleet-telemetry.write";
export const PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE = "simulation.worker-runtime.execute";
export const DEFAULT_PLATFORM_AUTH_REALM_ID = "internal";
export const DEFAULT_PLATFORM_ORGANIZATION_ID = "platform";
export const DEFAULT_PLATFORM_SPACE_ID = "platform-default";
export const DEFAULT_PLATFORM_AUTH_USER_ROLES: readonly string[] = ["operator"];

export type PlatformPermission =
  | typeof PLATFORM_PERMISSION_PLATFORM_ADMIN
  | typeof PLATFORM_PERMISSION_AUTH_USERS_MANAGE
  | typeof PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE
  | typeof PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE
  | typeof PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE
  | typeof PLATFORM_PERMISSION_AUTH_AUDIT_READ
  | typeof PLATFORM_PERMISSION_AIP_CONTROL_MANAGE
  | typeof PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_USER
  | typeof PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM
  | typeof PLATFORM_PERMISSION_LOGIC_RUN
  | typeof PLATFORM_PERMISSION_LOGIC_MANAGE
  | typeof PLATFORM_PERMISSION_AGENT_RUN
  | typeof PLATFORM_PERMISSION_AGENT_MANAGE
  | typeof PLATFORM_PERMISSION_AGENT_SESSION_LOG_EXPORT
  | typeof PLATFORM_PERMISSION_AGENT_SESSION_LOG_CONFIGURE
  | typeof PLATFORM_PERMISSION_PROJECT_CREATE
  | typeof PLATFORM_PERMISSION_PROJECT_MANAGE
  | typeof PLATFORM_PERMISSION_WORKFLOW_LINEAGE_WRITE
  | typeof PLATFORM_PERMISSION_MARKETPLACE_READ_LOCAL
  | typeof PLATFORM_PERMISSION_MARKETPLACE_LINK_TO_LOCAL
  | typeof PLATFORM_PERMISSION_MARKETPLACE_INSTALL_FROM_LOCAL
  | typeof PLATFORM_PERMISSION_MARKETPLACE_USE_RESOURCE_AS_INPUT
  | typeof PLATFORM_PERMISSION_MARKETPLACE_INSTALL_IN
  | typeof PLATFORM_PERMISSION_MARKETPLACE_CREATE_LOCAL
  | typeof PLATFORM_PERMISSION_MARKETPLACE_CREATE_BLOCK
  | typeof PLATFORM_PERMISSION_MARKETPLACE_EDIT_BLOCK_SET
  | typeof PLATFORM_PERMISSION_MARKETPLACE_UPLOAD_ATTACHMENT
  | typeof PLATFORM_PERMISSION_MARKETPLACE_EXPORT_BLOCK_SET
  | typeof PLATFORM_PERMISSION_MARKETPLACE_IMPORT_WITH_PROVENANCE
  | typeof PLATFORM_PERMISSION_MARKETPLACE_EDIT_LOCAL
  | typeof PLATFORM_PERMISSION_MARKETPLACE_FINALIZE_BLOCK_SET
  | typeof PLATFORM_PERMISSION_MARKETPLACE_MANAGE_FOUNDRY_PRODUCTS
  | typeof PLATFORM_PERMISSION_FOUNDRY_DATA_GET_FILES
  | typeof PLATFORM_PERMISSION_ONTOLOGY_EDIT
  | typeof PLATFORM_PERMISSION_ONTOLOGY_REVIEW
  | typeof PLATFORM_PERMISSION_ONTOLOGY_PUBLISH
  | typeof PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE
  | typeof PLATFORM_PERMISSION_OBJECT_SET_POLICY_MANAGE
  | typeof PLATFORM_PERMISSION_SQL_PREVIEW
  | typeof PLATFORM_PERMISSION_SQL_READ
  | typeof PLATFORM_PERMISSION_SQL_DOWNLOAD
  | typeof PLATFORM_PERMISSION_SQL_WORKSHEET_READ
  | typeof PLATFORM_PERMISSION_SQL_WORKSHEET_WRITE
  | typeof PLATFORM_PERMISSION_BILLING_READ
  | typeof PLATFORM_PERMISSION_GOVERNED_TASK_WORKER
  | typeof PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE
  | typeof PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE
  | typeof PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE;

const ROLE_PERMISSIONS: Record<string, PlatformPermission[]> = {
  "platform-admin": [
    PLATFORM_PERMISSION_PLATFORM_ADMIN,
    PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
    PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE,
    PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE,
    PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE,
    PLATFORM_PERMISSION_AUTH_AUDIT_READ,
    PLATFORM_PERMISSION_AIP_CONTROL_MANAGE,
    PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_USER,
    PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM,
    PLATFORM_PERMISSION_LOGIC_RUN,
    PLATFORM_PERMISSION_LOGIC_MANAGE,
    PLATFORM_PERMISSION_AGENT_RUN,
    PLATFORM_PERMISSION_AGENT_MANAGE,
    PLATFORM_PERMISSION_AGENT_SESSION_LOG_EXPORT,
    PLATFORM_PERMISSION_AGENT_SESSION_LOG_CONFIGURE,
    PLATFORM_PERMISSION_PROJECT_CREATE,
    PLATFORM_PERMISSION_PROJECT_MANAGE,
    PLATFORM_PERMISSION_WORKFLOW_LINEAGE_WRITE,
    PLATFORM_PERMISSION_MARKETPLACE_READ_LOCAL,
    PLATFORM_PERMISSION_MARKETPLACE_LINK_TO_LOCAL,
    PLATFORM_PERMISSION_MARKETPLACE_INSTALL_FROM_LOCAL,
    PLATFORM_PERMISSION_MARKETPLACE_USE_RESOURCE_AS_INPUT,
    PLATFORM_PERMISSION_MARKETPLACE_INSTALL_IN,
    PLATFORM_PERMISSION_MARKETPLACE_CREATE_LOCAL,
    PLATFORM_PERMISSION_MARKETPLACE_CREATE_BLOCK,
    PLATFORM_PERMISSION_MARKETPLACE_EDIT_BLOCK_SET,
    PLATFORM_PERMISSION_MARKETPLACE_UPLOAD_ATTACHMENT,
    PLATFORM_PERMISSION_MARKETPLACE_EXPORT_BLOCK_SET,
    PLATFORM_PERMISSION_MARKETPLACE_IMPORT_WITH_PROVENANCE,
    PLATFORM_PERMISSION_MARKETPLACE_EDIT_LOCAL,
    PLATFORM_PERMISSION_MARKETPLACE_FINALIZE_BLOCK_SET,
    PLATFORM_PERMISSION_MARKETPLACE_MANAGE_FOUNDRY_PRODUCTS,
    PLATFORM_PERMISSION_FOUNDRY_DATA_GET_FILES,
    PLATFORM_PERMISSION_ONTOLOGY_EDIT,
    PLATFORM_PERMISSION_ONTOLOGY_REVIEW,
    PLATFORM_PERMISSION_ONTOLOGY_PUBLISH,
    PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE,
    PLATFORM_PERMISSION_OBJECT_SET_POLICY_MANAGE,
    PLATFORM_PERMISSION_SQL_PREVIEW,
    PLATFORM_PERMISSION_SQL_READ,
    PLATFORM_PERMISSION_SQL_DOWNLOAD,
    PLATFORM_PERMISSION_SQL_WORKSHEET_READ,
    PLATFORM_PERMISSION_SQL_WORKSHEET_WRITE,
    PLATFORM_PERMISSION_BILLING_READ,
    PLATFORM_PERMISSION_GOVERNED_TASK_WORKER,
    PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE,
    PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE,
    PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE
  ],
  operator: [
    PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_USER,
    PLATFORM_PERMISSION_LOGIC_RUN,
    PLATFORM_PERMISSION_AGENT_RUN,
    PLATFORM_PERMISSION_PROJECT_CREATE,
    PLATFORM_PERMISSION_MARKETPLACE_READ_LOCAL,
    PLATFORM_PERMISSION_MARKETPLACE_LINK_TO_LOCAL,
    PLATFORM_PERMISSION_MARKETPLACE_INSTALL_FROM_LOCAL,
    PLATFORM_PERMISSION_MARKETPLACE_USE_RESOURCE_AS_INPUT,
    PLATFORM_PERMISSION_FOUNDRY_DATA_GET_FILES,
    PLATFORM_PERMISSION_SQL_PREVIEW,
    PLATFORM_PERMISSION_SQL_READ,
    PLATFORM_PERMISSION_SQL_DOWNLOAD,
    PLATFORM_PERMISSION_SQL_WORKSHEET_READ,
    PLATFORM_PERMISSION_SQL_WORKSHEET_WRITE
  ],
  "account-user": [PLATFORM_PERMISSION_PROJECT_CREATE],
  "logic-author": [
    PLATFORM_PERMISSION_LOGIC_RUN,
    PLATFORM_PERMISSION_LOGIC_MANAGE
  ],
  "agent-author": [
    PLATFORM_PERMISSION_AGENT_RUN,
    PLATFORM_PERMISSION_AGENT_MANAGE,
    PLATFORM_PERMISSION_AGENT_SESSION_LOG_EXPORT
  ],
  "project-manager": [
    PLATFORM_PERMISSION_PROJECT_CREATE,
    PLATFORM_PERMISSION_PROJECT_MANAGE
  ],
  "governed-task-worker": [
    PLATFORM_PERMISSION_GOVERNED_TASK_WORKER
  ],
  "simulation-fleet-sampler": [
    PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE,
    PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE
  ],
  "simulation-worker-runtime": [
    PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE
  ]
};

export type {
  PlatformAuthBootstrapRequest,
  PlatformAuthChangePasswordRequest,
  PlatformAuthCreateGroupRequest,
  PlatformAuthCreateIdentitySourceRequest,
  PlatformAuthCreateApiKeyRequest,
  PlatformAuthCreateServiceAccountRequest,
  PlatformAuthCreateUserRequest,
  PlatformAuthApiKey,
  PlatformAuthApiKeyCreateResponse,
  PlatformAuthApiKeyRevokeResponse,
  PlatformAuthAuditEvent,
  PlatformAuthAuditEventsResponse,
  PlatformAuthAuthorizationModelResponse,
  PlatformAuthEffectiveAccess,
  PlatformAuthExternalIdentity,
  PlatformAuthExternalLoginCallbackRequest,
  PlatformAuthExternalLoginCallbackResponse,
  PlatformAuthGroup,
  PlatformAuthGroupDeleteResponse,
  PlatformAuthGroupResponse,
  PlatformAuthGroupsResponse,
  PlatformAuthGrantCatalogResponse,
  PlatformObjectSecurityReferenceCatalogResponse,
  PlatformObjectSecurityReferenceValidationRequest,
  PlatformObjectSecurityReferenceValidationResponse,
  PlatformAuthExternalLoginStartRequest,
  PlatformAuthExternalLoginStartResponse,
  PlatformAuthIdentitySource,
  PlatformAuthIdentitySourceDeleteResponse,
  PlatformAuthIdentitySourceResponse,
  PlatformAuthIdentitySourcesResponse,
  PlatformAuthLoginOptionsRequest,
  PlatformAuthLoginOptionsResponse,
  PlatformAuthLoginRequest,
  PlatformAuthLoginResponse,
  PlatformAuthLogoutResponse,
  PlatformAuthMfaSummary,
  PlatformAuthMfaStatusResponse,
  PlatformAuthPasskeySummary,
  PlatformAuthPasswordRecoveryQuestionId,
  PlatformAuthPasswordRecoveryQuestionRequest,
  PlatformAuthPasswordRecoveryQuestionResponse,
  PlatformAuthPasswordRecoveryResetRequest,
  PlatformAuthPasswordRecoveryResetResponse,
  PlatformAuthPasswordRecoverySummary,
  PlatformAuthPasswordRisk,
  PlatformAuthPasswordRiskReason,
  PlatformAuthPasswordChangeResponse,
  PlatformAuthPasswordResetResponse,
  PlatformAuthResetPasswordRequest,
  PlatformAuthRegisterRequest,
  PlatformAuthSession,
  PlatformAuthSessionRecord,
  PlatformAuthSessionRevokeResponse,
  PlatformAuthSessionResponse,
  PlatformAuthSessionsResponse,
  PlatformAuthStatusResponse,
  PlatformAuthTotpDisableRequest,
  PlatformAuthTotpDisableResponse,
  PlatformAuthTotpEnableRequest,
  PlatformAuthTotpEnableResponse,
  PlatformAuthTotpSetupResponse,
  PlatformAuthWebAuthnAuthenticationOptionsResponse,
  PlatformAuthWebAuthnCompleteAuthenticationRequest,
  PlatformAuthWebAuthnRegistrationOptionsResponse,
  PlatformAuthWebAuthnRegistrationVerifyRequest,
  PlatformAuthWebAuthnRegistrationVerifyResponse,
  PlatformAuthWebAuthnStartAuthenticationRequest,
  PlatformAuthServiceAccount,
  PlatformAuthServiceAccountDeleteResponse,
  PlatformAuthServiceAccountResponse,
  PlatformAuthServiceAccountsResponse,
  PlatformAuthServiceAccountStatus,
  PlatformAuthUpdateGroupRequest,
  PlatformAuthUpdateIdentitySourceRequest,
  PlatformAuthUpdateServiceAccountRequest,
  PlatformAuthUpdateUserRequest,
  PlatformAuthUser,
  PlatformAuthUserDeleteResponse,
  PlatformAuthUserResponse,
  PlatformAuthUsersResponse
} from "#shared/identity";

export interface PlatformAuthStoredMfaTotpState {
  enabled: boolean;
  encryptedSecret?: string;
  encryptedPendingSecret?: string;
  /** Legacy stored values are protected after successful authentication or enrollment. */
  secret?: string;
  pendingSecret?: string;
  lastUsedCounter?: number;
  enabledAt?: string;
  updatedAt?: string;
}

export interface PlatformAuthStoredWebAuthnCredential extends PlatformAuthPasskeySummary {
  publicKey: string;
  counter: number;
  transports?: string[];
}

export interface PlatformAuthStoredWebAuthnState {
  credentials: PlatformAuthStoredWebAuthnCredential[];
  registrationChallenge?: string;
  authenticationChallenge?: string;
  authenticationUserId?: string;
  updatedAt?: string;
}

export interface PlatformAuthStoredMfaState extends PlatformAuthMfaSummary {
  totp?: PlatformAuthStoredMfaTotpState;
  webauthn?: PlatformAuthStoredWebAuthnState;
}

export interface PlatformAuthStoredPasswordRecovery extends PlatformAuthPasswordRecoverySummary {
  configured: true;
  question: PlatformAuthPasswordRecoveryQuestionId;
  answerHash: string;
  answerAlgorithm: string;
  updatedAt: string;
}

export interface PlatformAuthStoredPasswordRecoveryCode {
  digest: string;
  issuedAt: string;
}

export interface PlatformAuthStoredUser extends Omit<PlatformAuthUser, "passwordRecovery"> {
  usernameNormalized: string;
  emailNormalized?: string;
  realmId: string;
  externalIdentities: PlatformAuthExternalIdentity[];
  mfa: PlatformAuthStoredMfaState;
  passwordRecovery?: PlatformAuthStoredPasswordRecovery;
  passwordRecoveryCode?: PlatformAuthStoredPasswordRecoveryCode;
  passwordHash: string;
  passwordAlgorithm: string;
  passwordUpdatedAt: string;
}

export interface PlatformAuthStoredGroup extends PlatformAuthGroup {
  nameNormalized: string;
  realmId: string;
}

export interface PlatformAuthStoredIdentitySource extends Omit<PlatformAuthIdentitySource, "userCount" | "groupCount"> {}

export interface PlatformAuthStoredSession extends PlatformAuthSession {
  tokenHash: string;
  refreshTokenHash?: string;
  refreshExpiresAt?: string;
  refreshGeneration?: number;
  nativeActivitySinceMs?: number;
  usageLedgerSinceMs?: number;
}

export interface PlatformAuthStoredEvent extends PlatformAuthAuditEvent {}

export interface PlatformAuthStoredApiKey extends Omit<PlatformAuthApiKey, "status"> {
  userId: string;
  organizationId: string;
  spaceId: string;
  tokenHash: string;
  status: "active" | "revoked";
}

export interface PlatformAuthStoredServiceAccount extends Omit<PlatformAuthServiceAccount, "apiKeys" | "apiKeySummary" | "apiKeyPage" | "roles" | "groups" | "permissions" | "organizationId" | "defaultSpaceId"> {
  nameNormalized: string;
  organizationId: string;
  defaultSpaceId: string;
}

export interface PlatformAuthStoreSnapshot {
  users: PlatformAuthStoredUser[];
  groups: PlatformAuthStoredGroup[];
  serviceAccounts: PlatformAuthStoredServiceAccount[];
  apiKeys: PlatformAuthStoredApiKey[];
  identitySources: PlatformAuthStoredIdentitySource[];
  sessions: PlatformAuthStoredSession[];
}

export interface PlatformAuthAuditEventQuery {
  limit?: number;
  cursorCreatedAt?: string;
  cursorEventId?: string;
  userId?: string;
  actorUserId?: string;
  eventType?: string;
}

export interface PlatformAuthAdminSessionListQuery {
  cursorIssuedAt?: string;
  cursorSessionId?: string;
  limit?: number;
  status?: "active" | "all";
}

export interface PlatformPrincipalUserDirectoryQuery {
  cursorUsername?: string;
  cursorUserId?: string;
  limit?: number;
}

export interface PlatformPrincipalGroupDirectoryQuery {
  cursorName?: string;
  cursorGroupId?: string;
  limit?: number;
}

export interface PlatformAuthIdentitySourceDirectoryQuery {
  cursorName?: string;
  cursorSourceId?: string;
  limit?: number;
}

export interface PlatformAuthServiceAccountDirectoryQuery {
  cursorName?: string;
  cursorServiceAccountId?: string;
  limit?: number;
}

export interface PlatformAuthApiKeyDirectoryQuery {
  cursorCreatedAt?: string;
  cursorApiKeyId?: string;
  limit?: number;
}

export interface PlatformAuthService {
  /** Internal background execution boundary; current user and resolved grants. */
  resolveExecutionActor?(userId: string, scope: PlatformTenantScope): Promise<{ user: PlatformAuthUser; principal: PlatformPrincipal } | null>;
  /** One fresh native principal snapshot, fenced by exact service-account classification before and after the read.
   * The principal retains human permission semantics; user permissions retain execution expansion semantics. */
  resolveHumanExecutionActor?(userId: string, scope: PlatformTenantScope): Promise<{ user: PlatformAuthUser; principal: PlatformPrincipal } | null>;
  ready(): Promise<void>;
  status(): Promise<PlatformAuthStatusResponse>;
  authorizationModel(actor: PlatformAuthUser): Promise<PlatformAuthAuthorizationModelResponse>;
  grantCatalog(actor: PlatformAuthUser): Promise<PlatformAuthGrantCatalogResponse>;
  objectSecurityReferenceCatalog?(
    actor: PlatformAuthUser
  ): Promise<PlatformObjectSecurityReferenceCatalogResponse>;
  validateObjectSecurityReferences?(
    request: PlatformObjectSecurityReferenceValidationRequest,
    actor: PlatformAuthUser
  ): Promise<PlatformObjectSecurityReferenceValidationResponse>;
  /** Internal tenant boundary used by authoritative configuration publication. */
  validateObjectSecurityReferencesForTenant?(
    request: PlatformObjectSecurityReferenceValidationRequest,
    scope: PlatformTenantScope
  ): Promise<PlatformObjectSecurityReferenceValidationResponse>;
  currentSession(request: IncomingMessage, options: { includeStatus: false; recordSeen?: false }): Promise<PlatformAuthRouteSession>;
  currentSession(request: IncomingMessage): Promise<PlatformAuthSessionResponse>;
  /** Server-only capture/recheck of canonical credentials for durable model delegation. */
  captureModelAuthorityCredential?(request: IncomingMessage): Promise<import("../credentials/platform_model_authority_credential.js").ModelAuthorityCredentialSnapshot>;
  resolveModelAuthorityCredential?(reference: import("../credentials/platform_model_authority_credential.js").ModelAuthorityCredentialReference): Promise<import("../credentials/platform_model_authority_credential.js").ModelAuthorityCredentialSnapshot>;
  issueFunctionRuntimeToken(
    actor: PlatformAuthUser,
    input: {
      functionId: string;
      runId: string;
      ttlSeconds?: number;
      tenant?: { organizationId: string; spaceId: string };
      /** Server-owned absolute execution ceiling; renewal cannot extend it. */
      notAfter?: string;
      modelPublication?: import("../credentials/platform_function_runtime_token.js").PlatformFunctionRuntimeModelPublication;
      modelAuthority?: import("../../model-resources/platform_function_model_authority_reference.js").FunctionModelAuthorityReference;
      /** Trusted renewal may retain an already signed parent budget reference. */
      modelExecution?: {namespace:string;executionId:string};
      projectScope?: {
        kind: "project_scope";
        projectId: string;
        principalId: string;
      };
    }
  ): { token: string; expiresAt: string; scopes: string[] };
  authorizeRequest(request: IncomingMessage, url: URL): Promise<PlatformAuthAuthorization>;
  /** Internal execution boundary: resolves the current, non-stale security principal. */
  resolveObjectSecurityPrincipal?(
    userId: string,
    scope: PlatformTenantScope
  ): Promise<PlatformPrincipal | null>;
  /** Internal only: active human users, excluding service-account backing users. */
  resolveHumanObjectSecurityPrincipal?(userId:string,scope:PlatformTenantScope):Promise<PlatformPrincipal|null>;
  bootstrap(request: PlatformAuthBootstrapRequest, context: PlatformAuthRequestContext): Promise<PlatformAuthLoginResponse>;
  register(request: PlatformAuthRegisterRequest, context: PlatformAuthRequestContext): Promise<PlatformAuthLoginResponse & {
    recoveryCode: string;
  }>;
  loginOptions(request: PlatformAuthLoginOptionsRequest): Promise<PlatformAuthLoginOptionsResponse>;
  startExternalLogin(sourceId: string, request: PlatformAuthExternalLoginStartRequest, context: PlatformAuthRequestContext, origin: string): Promise<PlatformAuthExternalLoginStartResponse>;
  startNativeExternalLogin(sourceId: string, request: PlatformAuthNativeSsoStartRequest, context: PlatformAuthRequestContext, origin: string): Promise<PlatformAuthExternalLoginStartResponse>;
  exchangeNativeExternalLogin(request: PlatformAuthNativeSsoExchangeRequest, context: PlatformAuthRequestContext): Promise<PlatformAuthLoginResponse>;
  completeExternalLogin(sourceId: string, request: PlatformAuthExternalLoginCallbackRequest, context: PlatformAuthRequestContext, origin: string): Promise<PlatformAuthExternalLoginCallbackResponse>;
  login(request: PlatformAuthLoginRequest, context: PlatformAuthRequestContext): Promise<PlatformAuthLoginResponse>;
  refreshNativeSession(request: PlatformAuthNativeRefreshRequest, context: PlatformAuthRequestContext): Promise<PlatformAuthLoginResponse>;
  passwordRecoveryQuestion(request: PlatformAuthPasswordRecoveryQuestionRequest, context: PlatformAuthRequestContext): Promise<PlatformAuthPasswordRecoveryQuestionResponse>;
  rotatePasswordRecoveryCode(
    session: PlatformAuthRouteSession & { user: PlatformAuthUser },
    request: PlatformAuthPasswordRecoveryCodeRequest,
    context: PlatformAuthRequestContext
  ): Promise<PlatformAuthPasswordRecoveryCodeResponse>;
  resetPasswordWithRecovery(request: PlatformAuthPasswordRecoveryResetRequest, context: PlatformAuthRequestContext): Promise<PlatformAuthPasswordRecoveryResetResponse>;
  logout(request: IncomingMessage): Promise<PlatformAuthLogoutResponse>;
  /** Current principal only, regardless of platform permissions. */
  listOwnSessions(actor: PlatformAuthUser, currentSessionId?: string, query?: PlatformAuthAdminSessionListQuery): Promise<PlatformAuthOwnSessionsResponse>;
  /** Current principal only, regardless of platform permissions. */
  revokeOwnSession(sessionId: string, actor: PlatformAuthUser, currentSessionId?: string): Promise<PlatformAuthSessionRevokeResponse>;
  /** Current principal only; preserves the current verified session. */
  revokeOtherOwnSessions(actor: PlatformAuthUser, currentSessionId?: string): Promise<PlatformAuthOtherSessionsRevokeResponse>;
  /** Tenant-wide administration; requires auth.sessions.manage. */
  listSessions(actor: PlatformAuthUser, currentSessionId?: string, query?: PlatformAuthAdminSessionListQuery): Promise<PlatformAuthAdminSessionsResponse>;
  /** Tenant-wide administration; requires auth.sessions.manage. */
  revokeSession(sessionId: string, actor: PlatformAuthUser, currentSessionId?: string): Promise<PlatformAuthSessionRevokeResponse>;
  listEvents(actor: PlatformAuthUser, query?: PlatformAuthAuditEventQuery): Promise<PlatformAuthAuditEventsResponse>;
  listProjectPrincipals(actor: PlatformAuthUser, query?: PlatformProjectPrincipalDirectoryQuery): Promise<PlatformProjectPrincipalDirectoryResponse>;
  resolveProjectPrincipal(principalId: string, actor: PlatformAuthUser): Promise<PlatformProjectPrincipalRecord>;
  listIdentitySources(actor: PlatformAuthUser, query?: PlatformAuthIdentitySourceDirectoryQuery): Promise<PlatformAuthIdentitySourcesResponse>;
  createIdentitySource(request: PlatformAuthCreateIdentitySourceRequest, actor: PlatformAuthUser): Promise<PlatformAuthIdentitySourceResponse>;
  updateIdentitySource(sourceId: string, request: PlatformAuthUpdateIdentitySourceRequest, actor: PlatformAuthUser): Promise<PlatformAuthIdentitySourceResponse>;
  deleteIdentitySource(sourceId: string, request: PlatformAuthVersionedMutationRequest, actor: PlatformAuthUser): Promise<PlatformAuthIdentitySourceDeleteResponse>;
  listServiceAccounts(actor: PlatformAuthUser, query?: PlatformAuthServiceAccountDirectoryQuery): Promise<PlatformAuthServiceAccountsResponse>;
  listServiceAccountApiKeys(serviceAccountId: string, actor: PlatformAuthUser, query?: PlatformAuthApiKeyDirectoryQuery): Promise<PlatformAuthApiKeysResponse>;
  createServiceAccount(request: PlatformAuthCreateServiceAccountRequest, actor: PlatformAuthUser): Promise<PlatformAuthServiceAccountResponse>;
  updateServiceAccount(serviceAccountId: string, request: PlatformAuthUpdateServiceAccountRequest, actor: PlatformAuthUser): Promise<PlatformAuthServiceAccountResponse>;
  deleteServiceAccount(serviceAccountId: string, request: PlatformAuthVersionedMutationRequest, actor: PlatformAuthUser): Promise<PlatformAuthServiceAccountDeleteResponse>;
  createServiceAccountApiKey(serviceAccountId: string, request: PlatformAuthCreateApiKeyRequest, actor: PlatformAuthUser): Promise<PlatformAuthApiKeyCreateResponse>;
  revokeServiceAccountApiKey(serviceAccountId: string, apiKeyId: string, request: PlatformAuthVersionedMutationRequest, actor: PlatformAuthUser): Promise<PlatformAuthApiKeyRevokeResponse>;
  listUsers(actor: PlatformAuthUser, query?: PlatformPrincipalUserDirectoryQuery): Promise<PlatformAuthUsersResponse>;
  createUser(request: PlatformAuthCreateUserRequest, actor: PlatformAuthUser): Promise<PlatformAuthUserResponse>;
  updateUser(userId: string, request: PlatformAuthUpdateUserRequest, actor: PlatformAuthUser): Promise<PlatformAuthUserResponse>;
  deleteUser(userId: string, request: PlatformAuthVersionedMutationRequest, actor: PlatformAuthUser): Promise<PlatformAuthUserDeleteResponse>;
  listGroups(actor: PlatformAuthUser, query?: PlatformPrincipalGroupDirectoryQuery): Promise<PlatformAuthGroupsResponse>;
  createGroup(request: PlatformAuthCreateGroupRequest, actor: PlatformAuthUser): Promise<PlatformAuthGroupResponse>;
  updateGroup(groupId: string, request: PlatformAuthUpdateGroupRequest, actor: PlatformAuthUser): Promise<PlatformAuthGroupResponse>;
  deleteGroup(groupId: string, request: PlatformAuthVersionedMutationRequest, actor: PlatformAuthUser): Promise<PlatformAuthGroupDeleteResponse>;
  mfaStatus(actor: PlatformAuthUser): Promise<PlatformAuthMfaStatusResponse>;
  setupTotp(actor: PlatformAuthUser): Promise<PlatformAuthTotpSetupResponse>;
  enableTotp(actor: PlatformAuthUser, request: PlatformAuthTotpEnableRequest): Promise<PlatformAuthTotpEnableResponse>;
  disableTotp(actor: PlatformAuthUser, request: PlatformAuthTotpDisableRequest): Promise<PlatformAuthTotpDisableResponse>;
  startWebAuthnRegistration(actor: PlatformAuthUser, context: PlatformAuthRequestContext, origin: string): Promise<PlatformAuthWebAuthnRegistrationOptionsResponse>;
  completeWebAuthnRegistration(actor: PlatformAuthUser, request: PlatformAuthWebAuthnRegistrationVerifyRequest, context: PlatformAuthRequestContext, origin: string): Promise<PlatformAuthWebAuthnRegistrationVerifyResponse>;
  deleteWebAuthnCredential(actor: PlatformAuthUser, credentialId: string, context: PlatformAuthRequestContext): Promise<PlatformAuthWebAuthnCredentialDeleteResponse>;
  startWebAuthnAuthentication(request: PlatformAuthWebAuthnStartAuthenticationRequest, context: PlatformAuthRequestContext, origin: string): Promise<PlatformAuthWebAuthnAuthenticationOptionsResponse>;
  completeWebAuthnAuthentication(request: PlatformAuthWebAuthnCompleteAuthenticationRequest, context: PlatformAuthRequestContext, origin: string): Promise<PlatformAuthLoginResponse>;
  changePassword(request: IncomingMessage, body: PlatformAuthChangePasswordRequest): Promise<PlatformAuthPasswordChangeResponse>;
  resetUserPassword(userId: string, body: PlatformAuthResetPasswordRequest, actor: PlatformAuthUser): Promise<PlatformAuthPasswordResetResponse>;
}

export class PlatformAuthError extends Error {
  constructor(message: string, readonly status = 400, readonly details?: { code: string }) {
    super(message);
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function nextUpdatedAt(previous: string, candidate = nowIso()): string {
  const previousMs = Date.parse(previous);
  const candidateMs = Date.parse(candidate);
  if (Number.isFinite(previousMs) && Number.isFinite(candidateMs) && candidateMs <= previousMs) {
    return new Date(previousMs + 1).toISOString();
  }
  return candidate;
}

export function requiredExpectedUpdatedAt(value: string | undefined, resource: string): string {
  const expected = value?.trim();
  if (!expected || !Number.isFinite(Date.parse(expected))) {
    throw new PlatformAuthError(`expectedUpdatedAt is required to update a ${resource}`, 400);
  }
  return expected;
}

export function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function normalizeId(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

export function normalizeList(value: unknown, fallback: string[] = []): string[] {
  if (!Array.isArray(value)) return fallback;
  return Array.from(new Set(value.map((item) => String(item).trim()).filter(Boolean)));
}

export function normalizePrincipalAttributes(
  value: unknown,
  fallback: PlatformPrincipal["attributes"] = {}
): NonNullable<PlatformPrincipal["attributes"]> {
  if (value === undefined) return { ...(fallback ?? {}) };
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new PlatformAuthError("security attributes must be an object", 400);
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 200) throw new PlatformAuthError("security attributes support at most 200 keys", 400);
  const normalized: NonNullable<PlatformPrincipal["attributes"]> = {};
  for (const [rawKey, rawValue] of entries) {
    const key = rawKey.trim();
    if (!key || key.length > 200) throw new PlatformAuthError("security attribute keys must contain 1 to 200 characters", 400);
    const values = Array.isArray(rawValue) ? rawValue : [rawValue];
    if (values.length > 500 || values.some((item) => item !== null && !["string", "number", "boolean"].includes(typeof item))) {
      throw new PlatformAuthError(`security attribute '${key}' contains an unsupported value`, 400);
    }
    normalized[key] = Array.isArray(rawValue)
      ? rawValue as NonNullable<PlatformPrincipal["attributes"]>[string]
      : rawValue as NonNullable<PlatformPrincipal["attributes"]>[string];
  }
  return normalized;
}

export function publicUser(user: PlatformAuthStoredUser): PlatformAuthUser {
  return {
    userId: user.userId,
    username: user.username,
    ...(user.email ? { email: user.email } : {}),
    displayName: user.displayName,
    realmId: user.realmId || DEFAULT_PLATFORM_AUTH_REALM_ID,
    organizationId: user.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: user.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
    ...(user.externalIdentities.length ? { externalIdentities: user.externalIdentities } : {}),
    status: user.status,
    roles: user.roles,
    groups: user.groups,
    permissions: user.permissions,
    ...(user.organizationIds?.length ? { organizationIds: user.organizationIds } : {}),
    ...(user.markingIds?.length ? { markingIds: user.markingIds } : {}),
    ...(user.classificationIds?.length ? { classificationIds: user.classificationIds } : {}),
    ...(user.attributes && Object.keys(user.attributes).length ? { attributes: user.attributes } : {}),
    ...(user.locale ? { locale: user.locale } : {}),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    ...(user.lastLoginAt ? { lastLoginAt: user.lastLoginAt } : {}),
    ...(user.disabledAt ? { disabledAt: user.disabledAt } : {}),
    mfa: publicMfaSummary(user.mfa),
    ...(publicPasswordRisk(user.passwordRisk) ? { passwordRisk: publicPasswordRisk(user.passwordRisk) } : {}),
    ...(user.passwordRecoveryCode ? {
      passwordRecovery: {
        configured: true,
        updatedAt: user.passwordRecoveryCode.issuedAt
      }
    } : {})
  };
}

export function publicPasswordRisk(risk: PlatformAuthPasswordRisk | undefined): PlatformAuthPasswordRisk | undefined {
  if (!risk?.changeRequired || risk.reason !== "legacy_weak_password") return undefined;
  return {
    changeRequired: true,
    reason: risk.reason,
    message: risk.message,
    detectedAt: risk.detectedAt
  };
}

export function publicMfaSummary(mfa: PlatformAuthStoredMfaState | undefined): NonNullable<PlatformAuthUser["mfa"]> {
  return {
    totpEnabled: mfa?.totp?.enabled === true || mfa?.totpEnabled === true,
    ...(mfa?.totp?.enabledAt ? { enabledAt: mfa.totp.enabledAt } : {}),
    ...(mfa?.webauthn?.credentials?.length ? {
      passkeys: mfa.webauthn.credentials.map((credential) => ({
        credentialId: credential.credentialId,
        ...(credential.label ? { label: credential.label } : {}),
        createdAt: credential.createdAt,
        ...(credential.lastUsedAt ? { lastUsedAt: credential.lastUsedAt } : {}),
        ...(credential.backedUp !== undefined ? { backedUp: credential.backedUp } : {}),
        ...(credential.deviceType ? { deviceType: credential.deviceType } : {})
      }))
    } : {})
  };
}

export function publicGroup(group: PlatformAuthStoredGroup): PlatformAuthGroup {
  return {
    groupId: group.groupId,
    name: group.name,
    displayName: group.displayName,
    ...(group.description ? { description: group.description } : {}),
    realmId: group.realmId || DEFAULT_PLATFORM_AUTH_REALM_ID,
    organizationId: group.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: group.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
    status: group.status,
    roles: group.roles,
    permissions: group.permissions,
    ...(group.organizationIds?.length ? { organizationIds: group.organizationIds } : {}),
    ...(group.markingIds?.length ? { markingIds: group.markingIds } : {}),
    ...(group.classificationIds?.length ? { classificationIds: group.classificationIds } : {}),
    ...(group.attributes && Object.keys(group.attributes).length ? { attributes: group.attributes } : {}),
    createdAt: group.createdAt,
    updatedAt: group.updatedAt,
    ...(group.disabledAt ? { disabledAt: group.disabledAt } : {})
  };
}

export function publicApiKey(key: PlatformAuthStoredApiKey, now = Date.now()): PlatformAuthApiKey {
  const expired = key.expiresAt ? Date.parse(key.expiresAt) <= now : false;
  return {
    apiKeyId: key.apiKeyId,
    serviceAccountId: key.serviceAccountId,
    name: key.name,
    tokenPrefix: key.tokenPrefix,
    status: key.status === "revoked" ? "revoked" : expired ? "expired" : "active",
    ...(key.createdBy ? { createdBy: key.createdBy } : {}),
    createdAt: key.createdAt,
    updatedAt: key.updatedAt,
    ...(key.expiresAt ? { expiresAt: key.expiresAt } : {}),
    ...(key.lastUsedAt ? { lastUsedAt: key.lastUsedAt } : {}),
    ...(key.revokedAt ? { revokedAt: key.revokedAt } : {}),
    ...(key.revokedBy ? { revokedBy: key.revokedBy } : {}),
    ...(key.revokedReason ? { revokedReason: key.revokedReason } : {})
  };
}

export function publicServiceAccount(
  account: PlatformAuthStoredServiceAccount,
  user: PlatformAuthStoredUser,
  apiKeys: PlatformAuthStoredApiKey[],
  options: {
    summary?: PlatformAuthApiKeySummary;
    limit?: number;
    nextCursor?: PlatformAuthApiKeyListCursor | null;
  } = {}
): PlatformAuthServiceAccount {
  const now = Date.now();
  const summary = options.summary ?? {
    active: apiKeys.filter((key) => key.status === "active" && (!key.expiresAt || Date.parse(key.expiresAt) > now)).length,
    expired: apiKeys.filter((key) => key.status === "active" && Boolean(key.expiresAt) && Date.parse(key.expiresAt!) <= now).length,
    revoked: apiKeys.filter((key) => key.status === "revoked").length,
    total: apiKeys.length
  };
  return {
    serviceAccountId: account.serviceAccountId,
    userId: account.userId,
    name: account.name,
    displayName: account.displayName,
    ...(account.description ? { description: account.description } : {}),
    organizationId: account.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: account.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
    status: account.status,
    roles: user.roles,
    groups: user.groups,
    permissions: user.permissions,
    apiKeys: apiKeys.map((key) => publicApiKey(key)),
    apiKeySummary: summary,
    apiKeyPage: {
      limit: options.limit ?? apiKeys.length,
      nextCursor: options.nextCursor ?? null
    },
    ...(account.createdBy ? { createdBy: account.createdBy } : {}),
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    ...(account.disabledAt ? { disabledAt: account.disabledAt } : {})
  };
}

export function publicIdentitySource(
  source: PlatformAuthStoredIdentitySource,
  counts: { users: number; groups: number } = { users: 0, groups: 0 }
): PlatformAuthIdentitySource {
  return {
    sourceId: source.sourceId,
    realmId: source.realmId,
    name: source.name,
    displayName: source.displayName,
    ...(source.description ? { description: source.description } : {}),
    organizationId: source.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: source.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
    type: source.type,
    status: source.status,
    authenticationMode: source.authenticationMode,
    userProvisioning: source.userProvisioning,
    groupProvisioning: source.groupProvisioning,
    managedInPlatform: source.managedInPlatform,
    loginEnabled: source.loginEnabled,
    ...(source.emailDomains?.length ? { emailDomains: source.emailDomains } : {}),
    ...(source.clientId ? { clientId: source.clientId } : {}),
    ...(source.clientSecretRef ? { clientSecretRef: source.clientSecretRef } : {}),
    ...(source.discoveryUrl ? { discoveryUrl: source.discoveryUrl } : {}),
    ...(source.issuer ? { issuer: source.issuer } : {}),
    ...(source.authorizationEndpoint ? { authorizationEndpoint: source.authorizationEndpoint } : {}),
    ...(source.tokenEndpoint ? { tokenEndpoint: source.tokenEndpoint } : {}),
    ...(source.jwksUri ? { jwksUri: source.jwksUri } : {}),
    ...(source.scopes?.length ? { scopes: source.scopes } : {}),
    ...(source.groupClaim ? { groupClaim: source.groupClaim } : {}),
    ...(source.ssoUrl ? { ssoUrl: source.ssoUrl } : {}),
    ...(source.entityId ? { entityId: source.entityId } : {}),
    ...(source.x509Certificate ? { x509Certificate: source.x509Certificate } : {}),
    ...(source.x509CertificateFingerprint ? { x509CertificateFingerprint: source.x509CertificateFingerprint } : {}),
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
    userCount: counts.users,
    groupCount: counts.groups
  };
}

export function publicSession(session: PlatformAuthStoredSession): PlatformAuthSession {
  return {
    sessionId: session.sessionId,
    userId: session.userId,
    ...(session.organizationId ? { organizationId: session.organizationId } : {}),
    ...(session.spaceId ? { spaceId: session.spaceId } : {}),
    issuedAt: session.issuedAt,
    expiresAt: session.expiresAt,
    lastSeenAt: session.lastSeenAt,
    ...(session.revokedAt ? { revokedAt: session.revokedAt } : {}),
    ...(session.revokedReason ? { revokedReason: session.revokedReason } : {}),
    credentialSource: session.credentialSource,
    ...(session.userAgent ? { userAgent: session.userAgent } : {}),
    ...(session.ipAddress ? { ipAddress: session.ipAddress } : {}),
    ...(session.nativeDevice ? { nativeDevice: session.nativeDevice } : {})
  };
}

export function publicSessionRecord(
  session: PlatformAuthStoredSession,
  user?: PlatformAuthUser,
  currentSessionId?: string
): PlatformAuthSessionRecord {
  return {
    ...publicSession(session),
    active: !session.revokedAt && Date.parse(session.expiresAt) > Date.now(),
    ...(session.refreshExpiresAt ? {
      refreshable: !session.revokedAt && Date.parse(session.refreshExpiresAt) > Date.now()
    } : {}),
    ...(session.sessionId === currentSessionId ? { current: true } : {}),
    ...(user ? {
      user: {
        userId: user.userId,
        username: user.username,
        displayName: user.displayName,
        status: user.status
      }
    } : {})
  };
}

/** Preserve external references, while a known inactive native group revokes ID and name aliases before any grant expansion. */
function effectiveUserGroupMemberships(user: Pick<PlatformAuthUser, "groups">, groups: PlatformAuthGroup[]) {
  const inactiveAliases = new Set(groups.filter(group => group.status !== "active").flatMap(group => [normalizeId(group.groupId), normalizeId(group.name)]));
  const references = user.groups.filter(group => !inactiveAliases.has(normalizeId(group)));
  return {references, memberships: new Set(references.map(normalizeId)), inactiveAliases};
}

export function principalForUser(
  user: PlatformAuthUser,
  groups: PlatformAuthGroup[] = [],
  authorizationModel?: PlatformAuthAuthorizationModelResponse
): PlatformPrincipal {
  const {references, memberships, inactiveAliases} = effectiveUserGroupMemberships(user, groups);
  const principalGroups = new Set(references);
  const principalRoles = new Set(user.roles);
  const organizationIds = new Set([user.organizationId, ...(user.organizationIds ?? [])].filter(Boolean) as string[]);
  const markingIds = new Set(user.markingIds ?? []);
  const classificationIds = new Set(user.classificationIds ?? []);
  const activeGroups: PlatformAuthGroup[] = [];
  for (const group of groups) {
    if (group.status !== "active"
      || (!memberships.has(normalizeId(group.groupId)) && !memberships.has(normalizeId(group.name)))) {
      continue;
    }
    activeGroups.push(group);
    if (!inactiveAliases.has(normalizeId(group.groupId))) principalGroups.add(group.groupId);
    if (!inactiveAliases.has(normalizeId(group.name))) principalGroups.add(group.name);
    for (const role of group.roles) principalRoles.add(role);
    for (const organizationId of group.organizationIds ?? []) organizationIds.add(organizationId);
    for (const markingId of group.markingIds ?? []) markingIds.add(markingId);
    for (const classificationId of group.classificationIds ?? []) classificationIds.add(classificationId);
  }
  const attributes = mergedPrincipalAttributes(user.attributes, activeGroups);
  return {
    id: user.userId,
    displayName: user.displayName || user.username,
    roles: Array.from(principalRoles),
    groups: Array.from(principalGroups),
    permissions: Array.from(platformUserPermissionSet(user, groups, authorizationModel)),
    ...(organizationIds.size ? { organizationIds: Array.from(organizationIds) } : {}),
    ...(markingIds.size ? { markingIds: Array.from(markingIds) } : {}),
    ...(classificationIds.size ? { classificationIds: Array.from(classificationIds) } : {}),
    ...(Object.keys(attributes).length ? { attributes } : {}),
    source: "verified_session"
  };
}

function mergedPrincipalAttributes(
  direct: PlatformPrincipal["attributes"],
  groups: PlatformAuthGroup[]
): NonNullable<PlatformPrincipal["attributes"]> {
  const merged: NonNullable<PlatformPrincipal["attributes"]> = {};
  const conflicting = new Set<string>();
  for (const group of groups) {
    for (const [key, value] of Object.entries(group.attributes ?? {})) {
      if (conflicting.has(key)) continue;
      if (!(key in merged)) {
        merged[key] = value;
        continue;
      }
      if (JSON.stringify(merged[key]) !== JSON.stringify(value)) {
        delete merged[key];
        conflicting.add(key);
      }
    }
  }
  for (const [key, value] of Object.entries(direct ?? {})) merged[key] = value;
  return merged;
}

export function effectiveAccessForUser(
  user: PlatformAuthUser,
  groups: PlatformAuthGroup[] = [],
  authorizationModel: PlatformAuthAuthorizationModelResponse = platformAuthAuthorizationModel()
): PlatformAuthEffectiveAccess {
  const roleDescriptors = new Map(authorizationModel.roles.map((role) => [role.id.toLowerCase(), role]));
  const permissionDescriptors = new Map(
    authorizationModel.permissions.map((permission) => [permission.id.toLowerCase(), permission])
  );
  const canonicalRoleIds = new Set<string>();
  for (const roleId of user.roles) {
    const descriptor = roleDescriptors.get(roleId.toLowerCase());
    canonicalRoleIds.add((descriptor?.id ?? roleId).toLowerCase());
  }

  const roles = Array.from(canonicalRoleIds, (roleId) => roleDescriptors.get(roleId) ?? {
    id: roleId,
    label: roleId,
    description: "Custom role resolved by external policy.",
    permissions: [],
    builtIn: false
  }).sort((left, right) => left.label.localeCompare(right.label));

  const effectivePermissionIds = platformUserPermissionSet(user, groups, authorizationModel);
  const permissions = Array.from(effectivePermissionIds, (permissionId) =>
    permissionDescriptors.get(permissionId.toLowerCase()) ?? {
      id: permissionId,
      label: permissionId,
      description: "Custom permission resolved by external policy.",
      category: "Custom",
      builtIn: false
    }
  ).sort((left, right) => left.category.localeCompare(right.category) || left.label.localeCompare(right.label));

  const {memberships} = effectiveUserGroupMemberships(user, groups);
  const effectiveGroups = groups
    .filter((group) => group.status === "active"
      && (memberships.has(normalizeId(group.groupId)) || memberships.has(normalizeId(group.name))))
    .map((group) => ({ groupId: group.groupId, name: group.name, displayName: group.displayName }))
    .sort((left, right) => left.displayName.localeCompare(right.displayName));

  return { roles, groups: effectiveGroups, permissions };
}

export function authRequired(): boolean {
  return true;
}

export function loginRequired(): boolean {
  return true;
}

export function defaultPlatformAuthIdentitySource(now = nowIso()): PlatformAuthStoredIdentitySource {
  return {
    sourceId: DEFAULT_PLATFORM_AUTH_REALM_ID,
    realmId: DEFAULT_PLATFORM_AUTH_REALM_ID,
    name: DEFAULT_PLATFORM_AUTH_REALM_ID,
    displayName: "Speed 内部身份源",
    description: "平台内置用户名和密码身份源，用户和用户组由 Speed 管理。",
    organizationId: DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: DEFAULT_PLATFORM_SPACE_ID,
    type: "internal",
    status: "active",
    authenticationMode: "local_password",
    userProvisioning: "platform_managed",
    groupProvisioning: "platform_managed",
    managedInPlatform: true,
    loginEnabled: true,
    createdAt: now,
    updatedAt: now
  };
}

export function isAdmin(user: PlatformAuthUser): boolean {
  return hasPlatformPermission(user, PLATFORM_PERMISSION_PLATFORM_ADMIN);
}

export function assertAdmin(user: PlatformAuthUser): void {
  assertPlatformPermission(user, PLATFORM_PERMISSION_PLATFORM_ADMIN, "platform admin permission is required");
}

export function platformUserPermissionSet(
  user: PlatformAuthUser,
  groups: PlatformAuthGroup[] = [],
  authorizationModel?: PlatformAuthAuthorizationModelResponse
): Set<string> {
  const permissions = new Set<string>();
  for (const role of user.roles) {
    addRolePermissions(permissions, role, authorizationModel);
  }
  const {memberships: userGroups} = effectiveUserGroupMemberships(user, groups);
  for (const group of groups) {
    if (group.status !== "active") continue;
    if (!userGroups.has(normalizeId(group.groupId)) && !userGroups.has(normalizeId(group.name))) continue;
    for (const role of group.roles) {
      addRolePermissions(permissions, role, authorizationModel);
    }
    for (const permission of group.permissions) {
      permissions.add(permission.toLowerCase());
    }
  }
  for (const permission of user.permissions) {
    permissions.add(permission.toLowerCase());
  }
  return permissions;
}

export function hasPlatformPermission(
  user: PlatformAuthUser,
  permission: string,
  groups: PlatformAuthGroup[] = [],
  authorizationModel?: PlatformAuthAuthorizationModelResponse
): boolean {
  const normalizedPermission = permission.toLowerCase();
  const permissions = platformUserPermissionSet(user, groups, authorizationModel);
  const grantsAll = authorizationModel
    ? authorizationModel.permissions.filter((item) => item.grantsAll).map((item) => item.id.toLowerCase())
    : [PLATFORM_PERMISSION_PLATFORM_ADMIN];
  return grantsAll.some((item) => permissions.has(item)) || permissions.has(normalizedPermission);
}

export function hasAnyPlatformPermission(
  user: PlatformAuthUser,
  permissions: string[],
  groups: PlatformAuthGroup[] = [],
  authorizationModel?: PlatformAuthAuthorizationModelResponse
): boolean {
  return permissions.some((permission) => hasPlatformPermission(user, permission, groups, authorizationModel));
}

export function assertPlatformPermission(
  user: PlatformAuthUser,
  permission: string,
  message = `${permission} permission is required`,
  groups: PlatformAuthGroup[] = [],
  authorizationModel?: PlatformAuthAuthorizationModelResponse
): void {
  if (!hasPlatformPermission(user, permission, groups, authorizationModel)) {
    throw new PlatformAuthError(message, 403);
  }
}

function addRolePermissions(
  permissions: Set<string>,
  role: string,
  authorizationModel?: PlatformAuthAuthorizationModelResponse
): void {
  const rolePermissions = authorizationModel
    ? authorizationModel.roles.find((item) => item.id.toLowerCase() === role.toLowerCase())?.permissions ?? []
    : ROLE_PERMISSIONS[role.toLowerCase()] ?? [];
  for (const permission of rolePermissions) {
    permissions.add(permission.toLowerCase());
  }
}

/** A fresh immutable projection of the same built-in definitions used by the
 * complete catalog. Never captures a user, group, DB model or permission result. */
export function platformAuthBuiltInRoleFlags(): Readonly<Record<string, Readonly<{
  assignable: boolean; defaultForNewUsers: boolean;
}>>> {
  const flags: Record<string, Readonly<{assignable: boolean; defaultForNewUsers: boolean}>> = Object.create(null);
  for (const id of Object.keys(ROLE_PERMISSIONS)) {
    flags[id] = Object.freeze({assignable: true, defaultForNewUsers: DEFAULT_PLATFORM_AUTH_USER_ROLES.includes(id)});
  }
  return Object.freeze(flags);
}

export interface PlatformAuthPermissionContribution {
  permission: PlatformAuthPermissionDescriptor;
  builtInRoles: readonly string[];
}

export function platformAuthAuthorizationModel(
  contributions: readonly PlatformAuthPermissionContribution[] = []
): PlatformAuthAuthorizationModelResponse {
  const builtInRoleFlags = platformAuthBuiltInRoleFlags();
  const model: PlatformAuthAuthorizationModelResponse = {
    ok: true,
    kind: "platform_auth_authorization_model",
    generatedAt: nowIso(),
    permissions: [
      {
        id: PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
        label: "User and group administration",
        description: "Create users, manage groups, roles, direct permissions, and contact information.",
        category: "Platform security"
      },
      {
        id: PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE,
        label: "Identity source administration",
        description: "Create, configure, enable, and remove OIDC, SAML, and ADFS identity sources.",
        category: "Platform security"
      },
      {
        id: PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE,
        label: "Service account administration",
        description: "Create service accounts and issue or revoke their platform API keys.",
        category: "Platform security"
      },
      {
        id: PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE,
        label: "Tenant session administration",
        description: "List and revoke login sessions across the current tenant.",
        category: "Platform security"
      },
      {
        id: PLATFORM_PERMISSION_AUTH_AUDIT_READ,
        label: "Authentication audit access",
        description: "Review tenant authentication and identity administration events.",
        category: "Platform security"
      },
      {
        id: PLATFORM_PERMISSION_AIP_CONTROL_MANAGE,
        label: "AIP control administration",
        description: "Manage AIP defaults, model provider access, and platform AI configuration.",
        category: "AIP control"
      },
      {
        id: PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_USER,
        label: "User-scoped model credentials",
        description: "Save and update model credentials scoped to the current user.",
        category: "AIP control"
      },
      {
        id: PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM,
        label: "Platform-scoped model credentials",
        description: "Save and update model credentials shared at the platform level.",
        category: "AIP control"
      },
      {
        id: PLATFORM_PERMISSION_LOGIC_RUN,
        label: "Run AIP Logic",
        description: "Execute published AIP Logic workflows.",
        category: "AIP Logic"
      },
      {
        id: PLATFORM_PERMISSION_LOGIC_MANAGE,
        label: "Manage AIP Logic",
        description: "Create, edit, publish, and administer AIP Logic workflows.",
        category: "AIP Logic"
      },
      {
        id: PLATFORM_PERMISSION_AGENT_RUN,
        label: "Run Agents",
        description: "Run configured platform agents.",
        category: "Agents"
      },
      {
        id: PLATFORM_PERMISSION_AGENT_SESSION_LOG_EXPORT,
        label: "Export Agent session logs",
        description: "Export sensitive structured Agent session logs within an authorized project scope.",
        category: "Agents"
      },
      {
        id: PLATFORM_PERMISSION_AGENT_SESSION_LOG_CONFIGURE,
        label: "Configure Agent session log export",
        description: "Configure the organization-level Agent session log export destination and privacy settings.",
        category: "Agents"
      },
      {
        id: PLATFORM_PERMISSION_AGENT_MANAGE,
        label: "Manage Agents",
        description: "Create, edit, publish, and administer platform agents.",
        category: "Agents"
      },
      {
        id: PLATFORM_PERMISSION_PROJECT_CREATE,
        label: "Create projects",
        description: "Create projects and project workspaces.",
        category: "Projects"
      },
      {
        id: PLATFORM_PERMISSION_PROJECT_MANAGE,
        label: "Manage projects",
        description: "Manage project membership, security, and project-scoped resources.",
        category: "Projects"
      },
      {
        id: PLATFORM_PERMISSION_WORKFLOW_LINEAGE_WRITE,
        label: "Edit Workflow Lineage",
        description: "Save workflow names, graphs, and relationships in projects where the user has write access.",
        category: "Projects"
      },
      {
        id: PLATFORM_PERMISSION_MARKETPLACE_READ_LOCAL,
        label: "View local Marketplace stores",
        description: "View local Marketplace stores when their inherited project or folder permissions also allow access.",
        category: "Marketplace"
      },
      {
        id: PLATFORM_PERMISSION_MARKETPLACE_LINK_TO_LOCAL,
        label: "Link local Marketplace stores",
        description: "Allow products in a downstream local store to discover compatible upstream products in configured local stores.",
        category: "Marketplace DevOps"
      },
      {
        id: PLATFORM_PERMISSION_MARKETPLACE_INSTALL_FROM_LOCAL,
        label: "Install Marketplace products",
        description: "Select products from visible local Marketplace stores for installation.",
        category: "Marketplace"
      },
      {
        id: PLATFORM_PERMISSION_MARKETPLACE_USE_RESOURCE_AS_INPUT,
        label: "Use resources as Marketplace inputs",
        description: "Bind readable project resources as inputs to Marketplace installations.",
        category: "Marketplace"
      },
      {
        id: PLATFORM_PERMISSION_MARKETPLACE_INSTALL_IN,
        label: "Install into Marketplace targets",
        description: "Install Marketplace products into writable Spaces, Projects, folders, and Ontologies.",
        category: "Marketplace"
      },
      {
        id: PLATFORM_PERMISSION_MARKETPLACE_CREATE_LOCAL,
        label: "Create local Marketplace stores",
        description: "Create governed local Marketplace stores in writable Projects or folders.",
        category: "Marketplace DevOps"
      },
      {
        id: PLATFORM_PERMISSION_MARKETPLACE_CREATE_BLOCK,
        label: "Create Marketplace products",
        description: "Create governed product definitions in editable local Marketplace stores.",
        category: "Marketplace DevOps"
      },
      {
        id: PLATFORM_PERMISSION_MARKETPLACE_EDIT_BLOCK_SET,
        label: "Edit Marketplace product versions",
        description: "Edit, recall, deprecate, and manage versions in editable local Marketplace stores.",
        category: "Marketplace DevOps"
      },
      {
        id: PLATFORM_PERMISSION_MARKETPLACE_UPLOAD_ATTACHMENT,
        label: "Upload Marketplace attachments",
        description: "Package portable attachments into Marketplace product drafts.",
        category: "Marketplace DevOps"
      },
      {
        id: PLATFORM_PERMISSION_MARKETPLACE_EXPORT_BLOCK_SET,
        label: "Export Marketplace products",
        description: "Export signed product content from owned local Marketplace stores.",
        category: "Marketplace DevOps"
      },
      {
        id: PLATFORM_PERMISSION_MARKETPLACE_IMPORT_WITH_PROVENANCE,
        label: "Import Marketplace products",
        description: "Import signed products with retained provenance into owned local Marketplace stores.",
        category: "Marketplace DevOps"
      },
      {
        id: PLATFORM_PERMISSION_MARKETPLACE_EDIT_LOCAL,
        label: "Edit local Marketplace stores",
        description: "Edit governed local store settings, tag categories, and approval policy.",
        category: "Marketplace DevOps"
      },
      {
        id: PLATFORM_PERMISSION_MARKETPLACE_FINALIZE_BLOCK_SET,
        label: "Finalize Marketplace product versions",
        description: "Approve and publish Marketplace product versions when store policy requires review.",
        category: "Marketplace DevOps"
      },
      {
        id: PLATFORM_PERMISSION_MARKETPLACE_MANAGE_FOUNDRY_PRODUCTS,
        label: "Manage Foundry product installations",
        description: "Allow an external deployment provider to create or upgrade managed cross-enrollment Foundry product installations.",
        category: "Marketplace DevOps"
      },
      {
        id: PLATFORM_PERMISSION_FOUNDRY_DATA_GET_FILES,
        label: "Download resource files for packaging",
        description: "Read underlying resource files when packaging data-bearing Marketplace outputs.",
        category: "Data access"
      },
      {
        id: PLATFORM_PERMISSION_ONTOLOGY_EDIT,
        label: "Edit ontology resources",
        description: "Create and modify ontology branches, drafts, migration plans, and project-scoped ontology maintenance state.",
        category: "Ontology"
      },
      {
        id: PLATFORM_PERMISSION_ONTOLOGY_REVIEW,
        label: "Review ontology changes",
        description: "Approve or reject ontology resource changes in projects where the principal has write access.",
        category: "Ontology"
      },
      {
        id: PLATFORM_PERMISSION_ONTOLOGY_PUBLISH,
        label: "Publish ontology changes",
        description: "Publish reviewed ontology working states in projects where the principal has write access.",
        category: "Ontology"
      },
      {
        id: PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE,
        label: "Manage ontology object security",
        description: "Author object-level and property-level security policies within projects where the principal has write access.",
        category: "Ontology security"
      },
      {
        id: PLATFORM_PERMISSION_OBJECT_SET_POLICY_MANAGE,
        label: "Manage saved ObjectSet policies",
        description: "Create, activate, retire, and assign tenant-scoped saved ObjectSet access policies to identity groups.",
        category: "Ontology security"
      },
      {
        id: PLATFORM_PERMISSION_SQL_PREVIEW,
        label: "Preview datasets using SQL",
        description: "Run SQL previews capped at 1,000 rows inside Foundry.",
        category: "SQL"
      },
      {
        id: PLATFORM_PERMISSION_SQL_READ,
        label: "Query datasets using SQL",
        description: "Run SQL queries and extend SQL Studio previews up to 10,000 rows.",
        category: "SQL"
      },
      {
        id: PLATFORM_PERMISSION_SQL_DOWNLOAD,
        label: "Download SQL results in Foundry",
        description: "Download the rows displayed in a SQL Studio result preview.",
        category: "SQL"
      },
      {
        id: PLATFORM_PERMISSION_SQL_WORKSHEET_READ,
        label: "Read SQL worksheets",
        description: "Open and view saved SQL worksheets.",
        category: "SQL"
      },
      {
        id: PLATFORM_PERMISSION_SQL_WORKSHEET_WRITE,
        label: "Write SQL worksheets",
        description: "Create, edit, stage, and save SQL worksheets.",
        category: "SQL"
      },
      {
        id: PLATFORM_PERMISSION_BILLING_READ,
        label: "Read account usage",
        description: "View account usage within the current workspace.",
        category: "Account usage"
      },
      {
        id: PLATFORM_PERMISSION_GOVERNED_TASK_WORKER,
        label: "Run governed external tasks",
        description: "Register, claim, heartbeat, and complete approval-bound external task leases without platform administration access.",
        category: "Runtime operations"
      },
      {
        id: PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE,
        label: "Coordinate Simulation fleet sampling",
        description: "Acquire and fence the singleton Simulation worker fleet telemetry sampler without platform administration access.",
        category: "Runtime operations"
      },
      {
        id: PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE,
        label: "Write Simulation fleet telemetry",
        description: "Record idempotent Simulation worker fleet observations without broader project mutation authority.",
        category: "Runtime operations"
      },
      {
        id: PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE,
        label: "Execute Simulation worker jobs",
        description: "Register and heartbeat Simulation workers, claim compatible jobs, and submit fenced results.",
        category: "Runtime operations"
      },
      {
        id: PLATFORM_PERMISSION_PLATFORM_ADMIN,
        label: "Full platform access",
        description: "Grants every platform permission. Reserve this direct grant for exceptional administrative access.",
        category: "Platform security",
        grantsAll: true
      }
    ],
    roles: Object.entries(ROLE_PERMISSIONS).map(([id, permissions]) => ({
      id,
      label: platformRoleLabel(id),
      description: platformRoleDescription(id),
      permissions,
      builtIn: true,
      assignable: builtInRoleFlags[id].assignable,
      defaultForNewUsers: builtInRoleFlags[id].defaultForNewUsers
    })),
    roleSets: [
      {
        id: "project-defaults",
        scope: "project",
        label: "Project defaults",
        description: "Standard project role set used by project membership and resource access.",
        columns: [
          {
            id: "discoverer",
            label: "Discoverer",
            description: "Can discover a project's existence and basic metadata.",
            permissions: []
          },
          {
            id: "viewer",
            label: "Viewer",
            description: "Can view project resources, but cannot edit content or security.",
            permissions: [],
            includes: ["discoverer"]
          },
          {
            id: "editor",
            label: "Editor",
            description: "Can create and edit project resources.",
            permissions: [],
            includes: ["discoverer", "viewer"]
          },
          {
            id: "owner",
            label: "Owner",
            description: "Can administer the project and manage membership.",
            permissions: [],
            includes: ["discoverer", "viewer", "editor"]
          }
        ],
        operationGroups: [
          {
            id: "administration",
            label: "Administration",
            operations: [
              {
                id: "project.member.view",
                label: "View project membership",
                grants: ["viewer", "editor", "owner"]
              },
              {
                id: "project.member.manage",
                label: "Manage project membership",
                grants: ["owner"]
              },
              {
                id: "project.administer",
                label: "Administer project",
                grants: ["owner"]
              }
            ]
          },
          {
            id: "resources",
            label: "Resources",
            operations: [
              {
                id: "project.resource.read",
                label: "View project resources",
                grants: ["viewer", "editor", "owner"]
              },
              {
                id: "project.resource.write",
                label: "Create and edit project resources",
                grants: ["editor", "owner"]
              },
              {
                id: "project.resource.register",
                label: "Register datasets, files, and application resources",
                grants: ["editor", "owner"]
              }
            ]
          },
          {
            id: "applications",
            label: "Applications",
            operations: [
              {
                id: "project.application.use",
                label: "Use project applications",
                grants: ["viewer", "editor", "owner"]
              },
              {
                id: "project.application.configure",
                label: "Configure project applications",
                grants: ["editor", "owner"]
              }
            ]
          }
        ]
      }
    ]
  };
  if (!contributions.length) return model;
  const permissionIds = new Set(model.permissions.map((permission) => permission.id.toLowerCase()));
  const roles = new Map(model.roles.map((role) => [role.id, role]));
  for (const { permission, builtInRoles } of contributions) {
    const id = permission.id;
    if (id !== id.trim().toLowerCase() || !id || permission.grantsAll || permissionIds.has(id)) {
      throw new Error(`Invalid or conflicting platform permission contribution: ${id}`);
    }
    permissionIds.add(id);
    model.permissions.push(permission);
    for (const roleId of new Set(builtInRoles)) {
      const role = roles.get(roleId);
      if (!role) throw new Error(`Unknown built-in role for platform permission contribution: ${roleId}`);
      role.permissions = [...role.permissions, id];
    }
  }
  return model;
}

export function validateUsername(username: string | undefined): string {
  const value = username?.trim();
  if (!value) throw new PlatformAuthError("username is required", 400);
  if (!/^[A-Za-z0-9_.-]{3,64}$/.test(value)) {
    throw new PlatformAuthError("username must be 3-64 characters using letters, numbers, dots, underscores, or hyphens", 400);
  }
  return value;
}

export function validateGroupName(name: string | undefined): string {
  const value = name?.trim();
  if (!value) throw new PlatformAuthError("group name is required", 400);
  if (!/^[A-Za-z0-9_.-]{3,64}$/.test(value)) {
    throw new PlatformAuthError("group name must be 3-64 characters using letters, numbers, dots, underscores, or hyphens", 400);
  }
  return value;
}

export function validateIdentitySourceName(name: string | undefined): string {
  const value = name?.trim();
  if (!value) throw new PlatformAuthError("identity source name is required", 400);
  if (!/^[A-Za-z0-9_.-]{3,64}$/.test(value)) {
    throw new PlatformAuthError("identity source name must be 3-64 characters using letters, numbers, dots, underscores, or hyphens", 400);
  }
  return value;
}

export function validateServiceAccountName(name: string | undefined): string {
  const value = name?.trim();
  if (!value) throw new PlatformAuthError("service account name is required", 400);
  if (!/^[A-Za-z0-9_.-]{3,64}$/.test(value)) {
    throw new PlatformAuthError("service account name must be 3-64 characters using letters, numbers, dots, underscores, or hyphens", 400);
  }
  return value;
}

export function validateDisplayName(displayName: string | undefined, fallback: string): string {
  const value = displayName?.trim() || fallback;
  if (value.length > 120) throw new PlatformAuthError("displayName is too long", 400);
  return value;
}

export function validateEmail(email: string | undefined): string | undefined {
  const value = email?.trim();
  if (!value) return undefined;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) throw new PlatformAuthError("email is invalid", 400);
  return value;
}

export function assertActiveUser(user: PlatformAuthStoredUser | null | undefined): asserts user is PlatformAuthStoredUser {
  if (!user || user.status !== "active") {
    throw new PlatformAuthError("invalid username or password", 401);
  }
}
