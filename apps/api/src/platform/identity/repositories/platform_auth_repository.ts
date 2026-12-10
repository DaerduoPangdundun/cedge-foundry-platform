import { platformDatabaseUrl } from "../../../core/persistence/postgres/platform_persistence_postgres.js";
import type {
  PlatformAuthAuthorizationModelResponse,
  PlatformAuthStoredSession,
  PlatformAuthAuditEventQuery,
  PlatformAuthStoredApiKey,
  PlatformAuthStoredEvent,
  PlatformAuthStoredGroup,
  PlatformAuthStoredIdentitySource,
  PlatformAuthStoredServiceAccount,
  PlatformAuthStoredUser
} from "../model/platform_auth_model.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { PlatformProjectRecord } from "../../projects/platform_project_contract.js";
import { PostgresPlatformAuthRepository, type PlatformAuthRegistrationTransactionHook } from "./platform_auth_postgres_repository.js";
import { MemoryPlatformAuthRepository } from "./platform_auth_memory_repository.js";

export interface PlatformAuthSessionListOptions {
  activeOnly?: boolean;
  cursorIssuedAt?: string;
  cursorSessionId?: string;
  limit?: number;
}

export interface PlatformAuthSessionCounts {
  active: number;
  total: number;
}

export interface PlatformAuthUserDirectoryOptions {
  cursorUsername?: string;
  cursorUserId?: string;
  limit: number;
}

export interface PlatformAuthUserCounts {
  active: number;
  disabled: number;
  total: number;
  withEmail: number;
  withExternalIdentity: number;
}

export interface PlatformAuthGroupDirectoryOptions {
  cursorName?: string;
  cursorGroupId?: string;
  limit: number;
}

export interface PlatformAuthGroupCounts {
  active: number;
  disabled: number;
  total: number;
}

export interface PlatformAuthProjectPrincipalRecord {
  principalId: string;
  principalType: "user" | "group";
  displayName: string;
  status: "active" | "disabled";
}

export interface PlatformAuthProjectPrincipalDirectoryOptions {
  limit: number;
  search?: string;
  principalType?: PlatformAuthProjectPrincipalRecord["principalType"];
  status?: PlatformAuthProjectPrincipalRecord["status"];
  cursorStatusRank?: number;
  cursorTypeRank?: number;
  cursorDisplayName?: string;
  cursorPrincipalId?: string;
}

export interface PlatformAuthIdentitySourceDirectoryOptions {
  cursorName?: string;
  cursorSourceId?: string;
  limit: number;
}

export interface PlatformAuthIdentitySourceCounts {
  active: number;
  disabled: number;
  external: number;
  loginEnabled: number;
  total: number;
}

export interface PlatformAuthServiceAccountDirectoryOptions {
  cursorName?: string;
  cursorServiceAccountId?: string;
  limit: number;
}

export interface PlatformAuthServiceAccountCounts {
  active: number;
  disabled: number;
  total: number;
}

export interface PlatformAuthApiKeyDirectoryOptions {
  cursorCreatedAt?: string;
  cursorApiKeyId?: string;
  limit: number;
}

export interface PlatformAuthApiKeyCounts {
  active: number;
  expired: number;
  revoked: number;
  total: number;
}

export interface PlatformAuthEventCounts {
  total: number;
  byEventType: Record<string, number>;
}

export interface PlatformAuthEventAppend {
  eventType: string;
  userId?: string;
  actorUserId?: string;
  sessionId?: string;
  organizationId?: string;
  spaceId?: string;
  ipAddress?: string;
  userAgent?: string;
  payload?: Record<string, unknown>;
}

export interface PlatformAuthProvisionedLoginCommit {
  user: PlatformAuthStoredUser;
  userOperation: "create" | "update";
  createdGroups: PlatformAuthStoredGroup[];
  session: PlatformAuthStoredSession;
  events: PlatformAuthEventAppend[];
  requireNoExistingUsers?: boolean;
  expectedUserUpdatedAt?: string;
  starterProject?: PlatformProjectRecord;
  publicRegistration?: boolean;
}

/** One fresh repository read; never a cached authorization decision. */
export interface PlatformAuthObjectSecurityPrincipalInputs {
  user: PlatformAuthStoredUser | null;
  groups: PlatformAuthStoredGroup[];
  authorizationModel: PlatformAuthAuthorizationModelResponse | null;
}

/** Server-only, actor/tenant-bound read capability. No SQL or PoolClient escapes. */
export interface PlatformAuthHumanExecutionReadPorts {
  readonly readServiceAccount: () => Promise<PlatformAuthStoredServiceAccount | null>;
  readonly readPrincipalInputs: () => Promise<PlatformAuthObjectSecurityPrincipalInputs>;
}

export interface PlatformAuthRepository {
  backend: "postgres" | "memory";
  ready(): Promise<void>;
  readAuthorizationModel(): Promise<PlatformAuthAuthorizationModelResponse | null>;
  withHumanExecutionReadScope?<T>(userId: string, scope: PlatformTenantScope,
    work: (ports: PlatformAuthHumanExecutionReadPorts) => Promise<T>): Promise<T>;
  readObjectSecurityPrincipalInputs?(userId: string, scope?: PlatformTenantScope): Promise<PlatformAuthObjectSecurityPrincipalInputs>;
  upsertAuthorizationModel(model: PlatformAuthAuthorizationModelResponse): Promise<void>;
  countUsers(scope?: PlatformTenantScope): Promise<number>;
  countUsersByStatus(scope?: PlatformTenantScope): Promise<PlatformAuthUserCounts>;
  countUsersByRealm(realmId: string, scope?: PlatformTenantScope): Promise<number>;
  countUsersByGroup(groupId: string, scope?: PlatformTenantScope): Promise<number>;
  listUsers(scope?: PlatformTenantScope): Promise<PlatformAuthStoredUser[]>;
  listUserDirectory(scope: PlatformTenantScope | undefined, options: PlatformAuthUserDirectoryOptions): Promise<PlatformAuthStoredUser[]>;
  listUsersByIds(userIds: string[], scope?: PlatformTenantScope): Promise<PlatformAuthStoredUser[]>;
  getUser(userId: string, scope?: PlatformTenantScope): Promise<PlatformAuthStoredUser | null>;
  findUser(login: string, scope?: PlatformTenantScope): Promise<PlatformAuthStoredUser | null>;
  findUserByExternalIdentity(sourceId: string, subject: string, scope?: PlatformTenantScope): Promise<PlatformAuthStoredUser | null>;
  createUser(user: PlatformAuthStoredUser): Promise<void>;
  commitUserCreation(
    user: PlatformAuthStoredUser,
    event: Omit<PlatformAuthEventAppend, "userId" | "organizationId" | "spaceId">
  ): Promise<void>;
  updateUser(user: PlatformAuthStoredUser): Promise<void>;
  commitUserSecurityMutation(
    user: PlatformAuthStoredUser,
    sessionRevocation: { reason: string; exceptSessionId?: string } | undefined,
    event: Omit<PlatformAuthEventAppend, "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string
  ): Promise<number>;
  commitUserDeletion(
    user: PlatformAuthStoredUser,
    event: Omit<PlatformAuthEventAppend, "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string
  ): Promise<number>;
  deleteUser(userId: string, scope?: PlatformTenantScope): Promise<void>;
  listIdentitySources(): Promise<PlatformAuthStoredIdentitySource[]>;
  listIdentitySourceDirectory(scope: PlatformTenantScope | undefined, options: PlatformAuthIdentitySourceDirectoryOptions): Promise<PlatformAuthStoredIdentitySource[]>;
  countIdentitySources(scope?: PlatformTenantScope): Promise<PlatformAuthIdentitySourceCounts>;
  getIdentitySource(sourceIdOrRealm: string, scope: PlatformTenantScope): Promise<PlatformAuthStoredIdentitySource | null>;
  createIdentitySource(source: PlatformAuthStoredIdentitySource): Promise<void>;
  updateIdentitySource(source: PlatformAuthStoredIdentitySource): Promise<void>;
  deleteIdentitySource(sourceId: string, scope?: PlatformTenantScope): Promise<void>;
  commitIdentitySourceLifecycle(
    source: PlatformAuthStoredIdentitySource,
    operation: "create" | "update" | "delete",
    event: Omit<PlatformAuthEventAppend, "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string
  ): Promise<void>;
  countActiveApiKeys(scope?: PlatformTenantScope): Promise<number>;
  listServiceAccounts(scope?: PlatformTenantScope): Promise<PlatformAuthStoredServiceAccount[]>;
  listServiceAccountDirectory(scope: PlatformTenantScope | undefined, options: PlatformAuthServiceAccountDirectoryOptions): Promise<PlatformAuthStoredServiceAccount[]>;
  countServiceAccounts(scope?: PlatformTenantScope): Promise<PlatformAuthServiceAccountCounts>;
  getServiceAccount(serviceAccountId: string, scope?: PlatformTenantScope): Promise<PlatformAuthStoredServiceAccount | null>;
  getServiceAccountByUserId?(userId: string, scope?: PlatformTenantScope): Promise<PlatformAuthStoredServiceAccount | null>;
  createServiceAccount(account: PlatformAuthStoredServiceAccount): Promise<void>;
  updateServiceAccount(account: PlatformAuthStoredServiceAccount): Promise<void>;
  commitServiceAccountLifecycle(
    account: PlatformAuthStoredServiceAccount,
    user: PlatformAuthStoredUser,
    operation: "create" | "update",
    event: Omit<PlatformAuthEventAppend, "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string,
    expectedUserUpdatedAt?: string
  ): Promise<void>;
  deleteServiceAccount(serviceAccountId: string, scope?: PlatformTenantScope): Promise<void>;
  commitServiceAccountDeletion(
    account: PlatformAuthStoredServiceAccount,
    user: PlatformAuthStoredUser,
    event: Omit<PlatformAuthEventAppend, "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string,
    expectedUserUpdatedAt?: string
  ): Promise<number>;
  listApiKeys(serviceAccountId: string, scope?: PlatformTenantScope): Promise<PlatformAuthStoredApiKey[]>;
  listApiKeyDirectory(serviceAccountId: string, scope: PlatformTenantScope | undefined, options: PlatformAuthApiKeyDirectoryOptions): Promise<PlatformAuthStoredApiKey[]>;
  countApiKeys(scope?: PlatformTenantScope, serviceAccountId?: string): Promise<PlatformAuthApiKeyCounts>;
  getApiKey(apiKeyId: string, scope?: PlatformTenantScope): Promise<PlatformAuthStoredApiKey | null>;
  createApiKey(apiKey: PlatformAuthStoredApiKey): Promise<void>;
  commitApiKeyLifecycle(
    apiKey: PlatformAuthStoredApiKey,
    operation: "create" | "revoke",
    event: Omit<PlatformAuthEventAppend, "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string
  ): Promise<void>;
  deleteUncommittedApiKey(apiKeyId: string, scope?: PlatformTenantScope): Promise<void>;
  restoreApiKey(apiKey: PlatformAuthStoredApiKey): Promise<void>;
  updateApiKeyLastUsed(apiKeyId: string, at: string, scope?: PlatformTenantScope): Promise<void>;
  revokeApiKey(apiKeyId: string, revokedBy: string, reason: string, scope?: PlatformTenantScope): Promise<boolean>;
  countGroupsByRealm(realmId: string, scope?: PlatformTenantScope): Promise<number>;
  countGroupsByStatus(scope?: PlatformTenantScope): Promise<PlatformAuthGroupCounts>;
  listGroups(scope?: PlatformTenantScope): Promise<PlatformAuthStoredGroup[]>;
  listProjectPrincipalDirectory(scope: PlatformTenantScope | undefined, options: PlatformAuthProjectPrincipalDirectoryOptions): Promise<PlatformAuthProjectPrincipalRecord[]>;
  countProjectPrincipals(scope?: PlatformTenantScope, options?: Pick<PlatformAuthProjectPrincipalDirectoryOptions, "search" | "principalType" | "status">): Promise<number>;
  listGroupsByIds?(groupIdsOrNames: string[], scope?: PlatformTenantScope): Promise<PlatformAuthStoredGroup[]>;
  listGroupDirectory(scope: PlatformTenantScope | undefined, options: PlatformAuthGroupDirectoryOptions): Promise<PlatformAuthStoredGroup[]>;
  getGroup(groupIdOrName: string, scope?: PlatformTenantScope): Promise<PlatformAuthStoredGroup | null>;
  createGroup(group: PlatformAuthStoredGroup): Promise<void>;
  updateGroup(group: PlatformAuthStoredGroup): Promise<void>;
  deleteGroup(groupId: string, scope?: PlatformTenantScope): Promise<void>;
  commitGroupLifecycle(
    group: PlatformAuthStoredGroup,
    operation: "create" | "update" | "delete",
    event: Omit<PlatformAuthEventAppend, "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string
  ): Promise<void>;
  recordLogin(userId: string, at: string, scope?: PlatformTenantScope): Promise<void>;
  createSession(session: PlatformAuthStoredSession): Promise<void>;
  commitLogin(
    session: PlatformAuthStoredSession,
    event: Omit<PlatformAuthEventAppend, "userId" | "sessionId" | "organizationId" | "spaceId">
  ): Promise<void>;
  commitProvisionedLogin(commit: PlatformAuthProvisionedLoginCommit): Promise<void>;
  listSessions(userId?: string, scope?: PlatformTenantScope, options?: PlatformAuthSessionListOptions): Promise<PlatformAuthStoredSession[]>;
  countSessions(scope?: PlatformTenantScope, userId?: string): Promise<PlatformAuthSessionCounts>;
  getSession(sessionId: string, scope?: PlatformTenantScope): Promise<PlatformAuthStoredSession | null>;
  countActiveSessions(scope?: PlatformTenantScope): Promise<number>;
  updateSessionSeen(sessionId: string, at: string, scope?: PlatformTenantScope): Promise<void>;
  rotateNativeSession(
    current: PlatformAuthStoredSession,
    next: PlatformAuthStoredSession,
    expectedRefreshTokenHash: string,
    event: Omit<PlatformAuthEventAppend, "userId" | "sessionId" | "organizationId" | "spaceId">
  ): Promise<boolean>;
  revokeSession(sessionId: string, reason: string, scope?: PlatformTenantScope): Promise<void>;
  commitSessionRevocation(
    session: PlatformAuthStoredSession,
    reason: string,
    event: Omit<PlatformAuthEventAppend, "userId" | "sessionId" | "organizationId" | "spaceId">
  ): Promise<void>;
  restoreSession(session: PlatformAuthStoredSession): Promise<void>;
  deleteSession(sessionId: string, scope?: PlatformTenantScope): Promise<void>;
  revokeUserSessions(userId: string, reason: string, exceptSessionId?: string, scope?: PlatformTenantScope): Promise<number>;
  commitOtherSessionRevocations(
    userId: string,
    reason: string,
    currentSessionId: string,
    scope: PlatformTenantScope,
    event: Omit<PlatformAuthEventAppend, "userId" | "sessionId" | "organizationId" | "spaceId">
  ): Promise<number>;
  listEvents(query?: PlatformAuthAuditEventQuery, scope?: PlatformTenantScope): Promise<PlatformAuthStoredEvent[]>;
  countEvents(query?: PlatformAuthAuditEventQuery, scope?: PlatformTenantScope): Promise<PlatformAuthEventCounts>;
  appendEvent(event: PlatformAuthEventAppend): Promise<void>;
}

export function createPlatformAuthRepository(
  appRoot: string,
  onRegistrationTransaction?: PlatformAuthRegistrationTransactionHook
): PlatformAuthRepository {
  if (process.env.PLATFORM_PERSISTENCE_MODE?.trim().toLowerCase() === "memory") {
    return new MemoryPlatformAuthRepository();
  }
  const databaseUrl = platformDatabaseUrl();
  if (!databaseUrl) {
    throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required for platform auth");
  }
  return new PostgresPlatformAuthRepository(databaseUrl, onRegistrationTransaction);
}
