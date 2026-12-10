import { randomUUID } from "node:crypto";
import {
  DEFAULT_PLATFORM_AUTH_REALM_ID,
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  defaultPlatformAuthIdentitySource,
  normalizeId,
  nowIso,
  PlatformAuthError,
  publicPasswordRisk,
  type PlatformAuthStoredApiKey,
  type PlatformAuthAuditEventQuery,
  type PlatformAuthAuthorizationModelResponse,
  type PlatformAuthStoredEvent,
  type PlatformAuthStoredGroup,
  type PlatformAuthStoredIdentitySource,
  type PlatformAuthStoredSession,
  type PlatformAuthStoredServiceAccount,
  type PlatformAuthStoredUser
} from "../model/platform_auth_model.js";
import type {
  PlatformAuthGroupDirectoryOptions,
  PlatformAuthProvisionedLoginCommit,
  PlatformAuthProjectPrincipalDirectoryOptions,
  PlatformAuthProjectPrincipalRecord,
  PlatformAuthRepository,
  PlatformAuthSessionListOptions,
  PlatformAuthUserDirectoryOptions
} from "./platform_auth_repository.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";

function projectPrincipalSortKey(principal: PlatformAuthProjectPrincipalRecord): [number, number, string, string] {
  return [
    principal.status === "active" ? 0 : 1,
    principal.principalType === "user" ? 0 : 1,
    principal.displayName.toLowerCase(),
    principal.principalId
  ];
}

function compareProjectPrincipalKeys(
  left: [number, number, string, string],
  right: [number, number, string, string]
): number {
  for (let index = 0; index < left.length; index += 1) {
    if (left[index]! < right[index]!) return -1;
    if (left[index]! > right[index]!) return 1;
  }
  return 0;
}

function compareProjectPrincipals(
  left: PlatformAuthProjectPrincipalRecord,
  right: PlatformAuthProjectPrincipalRecord
): number {
  return compareProjectPrincipalKeys(projectPrincipalSortKey(left), projectPrincipalSortKey(right));
}

function projectPrincipalAfterCursor(
  principal: PlatformAuthProjectPrincipalRecord,
  options: PlatformAuthProjectPrincipalDirectoryOptions
): boolean {
  if (
    options.cursorStatusRank === undefined ||
    options.cursorTypeRank === undefined ||
    options.cursorDisplayName === undefined ||
    options.cursorPrincipalId === undefined
  ) return true;
  return compareProjectPrincipalKeys(projectPrincipalSortKey(principal), [
    options.cursorStatusRank,
    options.cursorTypeRank,
    options.cursorDisplayName,
    options.cursorPrincipalId
  ]) > 0;
}

export class MemoryPlatformAuthRepository implements PlatformAuthRepository {
  readonly backend = "memory" as const;
  private authorizationModel: PlatformAuthAuthorizationModelResponse | null = null;
  private users: PlatformAuthStoredUser[] = [];
  private groups: PlatformAuthStoredGroup[] = [];
  private serviceAccounts: PlatformAuthStoredServiceAccount[] = [];
  private apiKeys: PlatformAuthStoredApiKey[] = [];
  private identitySources: PlatformAuthStoredIdentitySource[] = [defaultPlatformAuthIdentitySource()];
  private sessions: PlatformAuthStoredSession[] = [];
  private events: PlatformAuthStoredEvent[] = [];

  async ready(): Promise<void> {}

  async readAuthorizationModel(): Promise<PlatformAuthAuthorizationModelResponse | null> {
    return this.authorizationModel;
  }

  async upsertAuthorizationModel(model: PlatformAuthAuthorizationModelResponse): Promise<void> {
    this.authorizationModel = model;
  }

  async countUsers(scope: PlatformTenantScope = {}): Promise<number> {
    return (await this.listUsers(scope)).length;
  }

  async countUsersByStatus(scope: PlatformTenantScope = {}) {
    const users = await this.listUsers(scope);
    const active = users.filter((user) => user.status === "active").length;
    return {
      active,
      disabled: users.length - active,
      total: users.length,
      withEmail: users.filter((user) => Boolean(user.email)).length,
      withExternalIdentity: users.filter((user) => Boolean(user.externalIdentities.length)).length
    };
  }

  async countUsersByRealm(realmId: string, scope: PlatformTenantScope = {}): Promise<number> {
    const tenant = platformTenantScope(scope);
    return this.users.filter((user) =>
      user.organizationId === tenant.organizationId &&
      user.realmId === realmId
    ).length;
  }

  async countUsersByGroup(groupId: string, scope: PlatformTenantScope = {}): Promise<number> {
    const tenant = platformTenantScope(scope);
    return this.users.filter((user) =>
      user.organizationId === tenant.organizationId &&
      user.groups.includes(groupId)
    ).length;
  }

  async listUsers(scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredUser[]> {
    const tenant = platformTenantScope(scope);
    return this.users
      .filter((user) => user.organizationId === tenant.organizationId)
      .sort((a, b) => a.username.localeCompare(b.username) || a.userId.localeCompare(b.userId));
  }

  async listUserDirectory(
    scope: PlatformTenantScope = {},
    options: PlatformAuthUserDirectoryOptions
  ): Promise<PlatformAuthStoredUser[]> {
    return (await this.listUsers(scope))
      .filter((user) => !options.cursorUsername
        || user.username > options.cursorUsername
        || (user.username === options.cursorUsername && user.userId > (options.cursorUserId ?? "")))
      .slice(0, options.limit);
  }

  async listUsersByIds(userIds: string[], scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredUser[]> {
    const tenant = platformTenantScope(scope);
    const ids = new Set(userIds);
    if (!ids.size) return [];
    return this.users
      .filter((user) => user.organizationId === tenant.organizationId && ids.has(user.userId));
  }

  async getUser(userId: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredUser | null> {
    const tenant = platformTenantScope(scope);
    return this.users.find((user) => user.userId === userId && user.organizationId === tenant.organizationId) ?? null;
  }

  async findUser(login: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredUser | null> {
    const normalized = normalizeId(login);
    const tenant = platformTenantScope(scope);
    return this.users.find((user) =>
      user.organizationId === tenant.organizationId &&
      user.defaultSpaceId === tenant.spaceId &&
      (user.usernameNormalized === normalized || user.emailNormalized === normalized)
    ) ?? null;
  }

  async findUserByExternalIdentity(
    sourceId: string,
    subject: string,
    scope: PlatformTenantScope = {}
  ): Promise<PlatformAuthStoredUser | null> {
    const tenant = platformTenantScope(scope);
    return this.users.find((user) =>
      user.organizationId === tenant.organizationId &&
      user.externalIdentities.some((identity) => identity.sourceId === sourceId && identity.subject === subject)
    ) ?? null;
  }

  async createUser(user: PlatformAuthStoredUser): Promise<void> {
    const stored = normalizeUser(user);
    if (this.users.some((item) =>
      item.organizationId === stored.organizationId && item.usernameNormalized === stored.usernameNormalized
    )) {
      throw new PlatformAuthError("username already exists", 409);
    }
    if (stored.emailNormalized && this.users.some((item) =>
      item.organizationId === stored.organizationId && item.emailNormalized === stored.emailNormalized
    )) {
      throw new PlatformAuthError("email already exists", 409);
    }
    if (this.users.some((item) => item.organizationId === stored.organizationId && hasOverlappingExternalIdentity(item, stored))) {
      throw new PlatformAuthError("external identity already exists", 409);
    }
    this.users.push(stored);
  }

  async commitUserCreation(
    user: PlatformAuthStoredUser,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">
  ): Promise<void> {
    const scope = { organizationId: user.organizationId, spaceId: user.defaultSpaceId };
    await this.createUser(user);
    try {
      await this.appendEvent({
        ...event,
        userId: user.userId,
        organizationId: user.organizationId,
        spaceId: user.defaultSpaceId
      });
    } catch (error) {
      await this.deleteUser(user.userId, scope);
      throw error;
    }
  }

  async updateUser(user: PlatformAuthStoredUser): Promise<void> {
    const stored = normalizeUser(user);
    const index = this.users.findIndex((item) => item.userId === stored.userId && item.organizationId === stored.organizationId);
    if (index < 0) throw new PlatformAuthError("user not found", 404);
    if (stored.emailNormalized && this.users.some((item) =>
      item.userId !== stored.userId &&
      item.organizationId === stored.organizationId &&
      item.emailNormalized === stored.emailNormalized
    )) {
      throw new PlatformAuthError("email already exists", 409);
    }
    if (this.users.some((item) => item.userId !== stored.userId && item.organizationId === stored.organizationId && hasOverlappingExternalIdentity(item, stored))) {
      throw new PlatformAuthError("external identity already exists", 409);
    }
    this.users[index] = stored;
  }

  async commitUserSecurityMutation(
    user: PlatformAuthStoredUser,
    sessionRevocation: { reason: string; exceptSessionId?: string } | undefined,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string
  ): Promise<number> {
    const scope = {
      organizationId: user.organizationId,
      spaceId: user.defaultSpaceId
    };
    const previous = await this.getUser(user.userId, scope);
    if (!previous) throw new PlatformAuthError("user not found", 404);
    if (expectedUpdatedAt !== undefined && previous.updatedAt !== expectedUpdatedAt) {
      throw new PlatformAuthError("user changed since it was loaded; refresh before saving", 409);
    }
    const previousUser = normalizeUser(previous);
    const previousSessions = sessionRevocation
      ? (await this.listSessions(user.userId, scope))
        .filter((session) => !session.revokedAt && session.sessionId !== sessionRevocation.exceptSessionId)
        .map((session) => ({ ...session }))
      : [];
    await this.updateUser(user);
    try {
      const revokedSessions = sessionRevocation
        ? await this.revokeUserSessions(
          user.userId,
          sessionRevocation.reason,
          sessionRevocation.exceptSessionId,
          scope
        )
        : 0;
      await this.appendEvent({
        ...event,
        userId: user.userId,
        organizationId: user.organizationId,
        spaceId: user.defaultSpaceId,
        payload: { ...event.payload, revokedSessions }
      });
      return revokedSessions;
    } catch (error) {
      await this.updateUser(previousUser);
      for (const previousSession of previousSessions) await this.restoreSession(previousSession);
      throw error;
    }
  }

  async commitUserDeletion(
    user: PlatformAuthStoredUser,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string
  ): Promise<number> {
    const scope = {
      organizationId: user.organizationId,
      spaceId: user.defaultSpaceId
    };
    const previousUser = normalizeUser(user);
    const currentUser = await this.getUser(user.userId, scope);
    if (expectedUpdatedAt !== undefined && currentUser?.updatedAt !== expectedUpdatedAt) {
      throw new PlatformAuthError("user changed since it was loaded; refresh before saving", 409);
    }
    const previousSessions = (await this.listSessions(user.userId, scope)).map((session) => ({ ...session }));
    const revokedSessions = previousSessions.filter((session) => !session.revokedAt).length;
    await this.deleteUser(user.userId, scope);
    try {
      await this.appendEvent({
        ...event,
        userId: user.userId,
        organizationId: user.organizationId,
        spaceId: user.defaultSpaceId,
        payload: { ...event.payload, revokedSessions }
      });
    } catch (error) {
      await this.createUser(previousUser);
      for (const previousSession of previousSessions) await this.createSession(previousSession);
      throw error;
    }
    return revokedSessions;
  }

  async deleteUser(userId: string, scope: PlatformTenantScope = {}): Promise<void> {
    const tenant = platformTenantScope(scope);
    const index = this.users.findIndex((user) => user.userId === userId && user.organizationId === tenant.organizationId);
    if (index < 0) throw new PlatformAuthError("user not found", 404);
    this.users.splice(index, 1);
    const serviceAccountIds = this.serviceAccounts
      .filter((account) => account.userId === userId && account.organizationId === tenant.organizationId)
      .map((account) => account.serviceAccountId);
    this.serviceAccounts = this.serviceAccounts.filter((account) => account.userId !== userId || account.organizationId !== tenant.organizationId);
    this.apiKeys = this.apiKeys.filter((key) =>
      key.userId !== userId &&
      !serviceAccountIds.includes(key.serviceAccountId)
    );
    this.sessions = this.sessions.filter((session) =>
      session.userId !== userId || session.organizationId !== tenant.organizationId
    );
  }

  async listIdentitySources(): Promise<PlatformAuthStoredIdentitySource[]> {
    return this.identitySources.slice().sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  async listIdentitySourceDirectory(
    scope: PlatformTenantScope = {},
    options: { cursorName?: string; cursorSourceId?: string; limit: number }
  ): Promise<PlatformAuthStoredIdentitySource[]> {
    const tenant = platformTenantScope(scope);
    return this.identitySources
      .filter((source) =>
        (source.type === "internal" || (
          source.organizationId === tenant.organizationId && source.defaultSpaceId === tenant.spaceId
        )) &&
        (!options.cursorName || source.name > options.cursorName || (
          source.name === options.cursorName && source.sourceId > (options.cursorSourceId ?? "")
        ))
      )
      .sort((a, b) => a.name.localeCompare(b.name) || a.sourceId.localeCompare(b.sourceId))
      .slice(0, options.limit);
  }

  async countIdentitySources(scope: PlatformTenantScope = {}) {
    const tenant = platformTenantScope(scope);
    const sources = this.identitySources.filter((source) =>
      source.type === "internal" || (
        source.organizationId === tenant.organizationId && source.defaultSpaceId === tenant.spaceId
      )
    );
    return {
      active: sources.filter((source) => source.status === "active").length,
      disabled: sources.filter((source) => source.status === "disabled").length,
      external: sources.filter((source) => source.type !== "internal").length,
      loginEnabled: sources.filter((source) => source.loginEnabled).length,
      total: sources.length
    };
  }

  async getIdentitySource(sourceIdOrRealm: string, scope: PlatformTenantScope): Promise<PlatformAuthStoredIdentitySource | null> {
    const normalized = normalizeId(sourceIdOrRealm);
    const tenant = platformTenantScope(scope);
    return this.identitySources.find((source) =>
      source.organizationId === tenant.organizationId &&
      source.defaultSpaceId === tenant.spaceId &&
      (source.sourceId === sourceIdOrRealm ||
        normalizeId(source.realmId) === normalized ||
        normalizeId(source.name) === normalized)
    ) ?? null;
  }

  async createIdentitySource(source: PlatformAuthStoredIdentitySource): Promise<void> {
    const normalizedName = normalizeId(source.name);
    const normalizedRealm = normalizeId(source.realmId);
    if (this.identitySources.some((item) =>
      item.sourceId === source.sourceId ||
      normalizeId(item.name) === normalizedName ||
      normalizeId(item.realmId) === normalizedRealm
    )) {
      throw new PlatformAuthError("identity source already exists", 409);
    }
    this.identitySources.push(normalizeIdentitySource(source));
  }

  async updateIdentitySource(source: PlatformAuthStoredIdentitySource): Promise<void> {
    const index = this.identitySources.findIndex((item) => item.sourceId === source.sourceId);
    if (index < 0) throw new PlatformAuthError("identity source not found", 404);
    this.identitySources[index] = normalizeIdentitySource(source);
  }

  async deleteIdentitySource(sourceId: string, scope: PlatformTenantScope = {}): Promise<void> {
    const tenant = platformTenantScope(scope);
    const index = this.identitySources.findIndex((item) =>
      item.sourceId === sourceId &&
      item.organizationId === tenant.organizationId &&
      item.defaultSpaceId === tenant.spaceId
    );
    if (index < 0) throw new PlatformAuthError("identity source not found", 404);
    this.identitySources.splice(index, 1);
  }

  async commitIdentitySourceLifecycle(
    source: PlatformAuthStoredIdentitySource,
    operation: "create" | "update" | "delete",
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string
  ): Promise<void> {
    const scope = { organizationId: source.organizationId, spaceId: source.defaultSpaceId };
    const previous = await this.getIdentitySource(source.sourceId, scope);
    if (operation !== "create" && expectedUpdatedAt !== undefined && previous?.updatedAt !== expectedUpdatedAt) {
      throw new PlatformAuthError("identity source changed since it was loaded; refresh before saving", 409);
    }
    if (operation === "create") await this.createIdentitySource(source);
    if (operation === "update") await this.updateIdentitySource(source);
    if (operation === "delete") await this.deleteIdentitySource(source.sourceId, scope);
    try {
      await this.appendEvent({
        ...event,
        userId: source.sourceId,
        organizationId: source.organizationId,
        spaceId: source.defaultSpaceId
      });
    } catch (error) {
      if (operation === "create") await this.deleteIdentitySource(source.sourceId, scope);
      if (operation === "update" && previous) await this.updateIdentitySource(previous);
      if (operation === "delete") await this.createIdentitySource(source);
      throw error;
    }
  }

  async countActiveApiKeys(scope: PlatformTenantScope = {}): Promise<number> {
    const now = Date.now();
    return (await this.listServiceAccounts(scope))
      .flatMap((account) => this.apiKeys.filter((key) => key.serviceAccountId === account.serviceAccountId))
      .filter((key) => key.status === "active" && (!key.expiresAt || Date.parse(key.expiresAt) > now)).length;
  }

  async listServiceAccounts(scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredServiceAccount[]> {
    const tenant = platformTenantScope(scope);
    return this.serviceAccounts
      .filter((account) => account.organizationId === tenant.organizationId && account.defaultSpaceId === tenant.spaceId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async listServiceAccountDirectory(
    scope: PlatformTenantScope = {},
    options: { cursorName?: string; cursorServiceAccountId?: string; limit: number }
  ): Promise<PlatformAuthStoredServiceAccount[]> {
    const accounts = await this.listServiceAccounts(scope);
    return accounts
      .filter((account) =>
        !options.cursorName || account.name > options.cursorName || (
          account.name === options.cursorName && account.serviceAccountId > (options.cursorServiceAccountId ?? "")
        )
      )
      .slice(0, options.limit);
  }

  async countServiceAccounts(scope: PlatformTenantScope = {}) {
    const accounts = await this.listServiceAccounts(scope);
    return {
      active: accounts.filter((account) => account.status === "active").length,
      disabled: accounts.filter((account) => account.status === "disabled").length,
      total: accounts.length
    };
  }

  async getServiceAccount(serviceAccountId: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredServiceAccount | null> {
    const tenant = platformTenantScope(scope);
    const normalized = normalizeId(serviceAccountId);
    return this.serviceAccounts.find((account) =>
      account.organizationId === tenant.organizationId &&
      account.defaultSpaceId === tenant.spaceId &&
      (account.serviceAccountId === serviceAccountId || account.nameNormalized === normalized)
    ) ?? null;
  }

  async getServiceAccountByUserId(userId: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredServiceAccount | null> {
    const tenant = platformTenantScope(scope);
    return this.serviceAccounts.find((account) =>
      account.userId === userId &&
      account.organizationId === tenant.organizationId &&
      account.defaultSpaceId === tenant.spaceId
    ) ?? null;
  }

  async createServiceAccount(account: PlatformAuthStoredServiceAccount): Promise<void> {
    const stored = normalizeServiceAccount(account);
    if (this.serviceAccounts.some((item) =>
      item.organizationId === stored.organizationId &&
      item.defaultSpaceId === stored.defaultSpaceId &&
      item.nameNormalized === stored.nameNormalized
    )) {
      throw new PlatformAuthError("service account already exists", 409);
    }
    this.serviceAccounts.push(stored);
  }

  async updateServiceAccount(account: PlatformAuthStoredServiceAccount): Promise<void> {
    const stored = normalizeServiceAccount(account);
    const index = this.serviceAccounts.findIndex((item) =>
      item.serviceAccountId === stored.serviceAccountId &&
      item.organizationId === stored.organizationId &&
      item.defaultSpaceId === stored.defaultSpaceId
    );
    if (index < 0) throw new PlatformAuthError("service account not found", 404);
    this.serviceAccounts[index] = stored;
  }

  async commitServiceAccountLifecycle(
    account: PlatformAuthStoredServiceAccount,
    user: PlatformAuthStoredUser,
    operation: "create" | "update",
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string,
    expectedUserUpdatedAt?: string
  ): Promise<void> {
    const scope = { organizationId: account.organizationId, spaceId: account.defaultSpaceId };
    const previousUser = operation === "update" ? await this.getUser(user.userId, scope) : null;
    const previousAccount = operation === "update" ? await this.getServiceAccount(account.serviceAccountId, scope) : null;
    if (operation === "update" && expectedUpdatedAt !== undefined && previousAccount?.updatedAt !== expectedUpdatedAt) {
      throw new PlatformAuthError("service account changed since it was loaded; refresh before saving", 409);
    }
    if (operation === "update" && expectedUserUpdatedAt !== undefined && previousUser?.updatedAt !== expectedUserUpdatedAt) {
      throw new PlatformAuthError("service account user changed since it was loaded; refresh before saving", 409);
    }
    if (operation === "create") {
      await this.createUser(user);
      try {
        await this.createServiceAccount(account);
      } catch (error) {
        await this.deleteUser(user.userId, scope);
        throw error;
      }
    } else {
      await this.updateUser(user);
      try {
        await this.updateServiceAccount(account);
      } catch (error) {
        if (previousUser) await this.updateUser(previousUser);
        throw error;
      }
    }
    try {
      await this.appendEvent({
        ...event,
        userId: user.userId,
        organizationId: account.organizationId,
        spaceId: account.defaultSpaceId
      });
    } catch (error) {
      if (operation === "create") await this.deleteUser(user.userId, scope);
      if (operation === "update" && previousUser && previousAccount) {
        await this.updateUser(previousUser);
        await this.updateServiceAccount(previousAccount);
      }
      throw error;
    }
  }

  async deleteServiceAccount(serviceAccountId: string, scope: PlatformTenantScope = {}): Promise<void> {
    const tenant = platformTenantScope(scope);
    const index = this.serviceAccounts.findIndex((account) =>
      account.serviceAccountId === serviceAccountId &&
      account.organizationId === tenant.organizationId &&
      account.defaultSpaceId === tenant.spaceId
    );
    if (index < 0) throw new PlatformAuthError("service account not found", 404);
    this.serviceAccounts.splice(index, 1);
    this.apiKeys = this.apiKeys.filter((key) =>
      key.serviceAccountId !== serviceAccountId ||
      key.organizationId !== tenant.organizationId ||
      key.spaceId !== tenant.spaceId
    );
  }

  async commitServiceAccountDeletion(
    account: PlatformAuthStoredServiceAccount,
    user: PlatformAuthStoredUser,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string,
    expectedUserUpdatedAt?: string
  ): Promise<number> {
    const scope = { organizationId: account.organizationId, spaceId: account.defaultSpaceId };
    const previousUser = normalizeUser(user);
    const previousAccount = normalizeServiceAccount(account);
    const currentAccount = await this.getServiceAccount(account.serviceAccountId, scope);
    const currentUser = await this.getUser(user.userId, scope);
    if (expectedUpdatedAt !== undefined && currentAccount?.updatedAt !== expectedUpdatedAt) {
      throw new PlatformAuthError("service account changed since it was loaded; refresh before saving", 409);
    }
    if (expectedUserUpdatedAt !== undefined && currentUser?.updatedAt !== expectedUserUpdatedAt) {
      throw new PlatformAuthError("service account user changed since it was loaded; refresh before saving", 409);
    }
    const previousApiKeys = (await this.listApiKeys(account.serviceAccountId, scope)).map(normalizeApiKey);
    const previousSessions = (await this.listSessions(user.userId, scope)).map(normalizeSession);
    await this.deleteUser(user.userId, scope);
    try {
      await this.appendEvent({
        ...event,
        userId: user.userId,
        organizationId: account.organizationId,
        spaceId: account.defaultSpaceId,
        payload: { ...event.payload, apiKeyCount: previousApiKeys.length }
      });
    } catch (error) {
      await this.createUser(previousUser);
      await this.createServiceAccount(previousAccount);
      for (const apiKey of previousApiKeys) await this.createApiKey(apiKey);
      for (const session of previousSessions) await this.createSession(session);
      throw error;
    }
    return previousApiKeys.length;
  }

  async listApiKeys(serviceAccountId: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredApiKey[]> {
    const tenant = platformTenantScope(scope);
    return this.apiKeys
      .filter((key) =>
        key.organizationId === tenant.organizationId &&
        key.spaceId === tenant.spaceId &&
        key.serviceAccountId === serviceAccountId
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async listApiKeyDirectory(
    serviceAccountId: string,
    scope: PlatformTenantScope = {},
    options: { cursorCreatedAt?: string; cursorApiKeyId?: string; limit: number }
  ): Promise<PlatformAuthStoredApiKey[]> {
    return (await this.listApiKeys(serviceAccountId, scope))
      .filter((key) =>
        !options.cursorCreatedAt || key.createdAt < options.cursorCreatedAt || (
          key.createdAt === options.cursorCreatedAt && key.apiKeyId < (options.cursorApiKeyId ?? "")
        )
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.apiKeyId.localeCompare(a.apiKeyId))
      .slice(0, options.limit);
  }

  async countApiKeys(scope: PlatformTenantScope = {}, serviceAccountId?: string) {
    const tenant = platformTenantScope(scope);
    const now = Date.now();
    const keys = this.apiKeys.filter((key) =>
      key.organizationId === tenant.organizationId &&
      key.spaceId === tenant.spaceId &&
      (!serviceAccountId || key.serviceAccountId === serviceAccountId)
    );
    return {
      active: keys.filter((key) => key.status === "active" && (!key.expiresAt || Date.parse(key.expiresAt) > now)).length,
      expired: keys.filter((key) => key.status === "active" && Boolean(key.expiresAt) && Date.parse(key.expiresAt!) <= now).length,
      revoked: keys.filter((key) => key.status === "revoked").length,
      total: keys.length
    };
  }

  async getApiKey(apiKeyId: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredApiKey | null> {
    const tenant = platformTenantScope(scope);
    return this.apiKeys.find((key) =>
      key.apiKeyId === apiKeyId &&
      key.organizationId === tenant.organizationId &&
      key.spaceId === tenant.spaceId
    ) ?? null;
  }

  async createApiKey(apiKey: PlatformAuthStoredApiKey): Promise<void> {
    if (this.apiKeys.some((item) => item.apiKeyId === apiKey.apiKeyId || item.tokenHash === apiKey.tokenHash)) {
      throw new PlatformAuthError("api key already exists", 409);
    }
    this.apiKeys.push(normalizeApiKey(apiKey));
  }

  async commitApiKeyLifecycle(
    apiKey: PlatformAuthStoredApiKey,
    operation: "create" | "revoke",
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string
  ): Promise<void> {
    const scope = { organizationId: apiKey.organizationId, spaceId: apiKey.spaceId };
    const previous = await this.getApiKey(apiKey.apiKeyId, scope);
    if (operation === "revoke" && expectedUpdatedAt !== undefined && previous?.updatedAt !== expectedUpdatedAt) {
      throw new PlatformAuthError("api key changed since it was loaded; refresh before saving", 409);
    }
    if (operation === "create") await this.createApiKey(apiKey);
    if (operation === "revoke") {
      if (!previous) throw new PlatformAuthError("api key not found", 404);
      if (previous.status === "revoked") throw new PlatformAuthError("api key is already revoked", 409);
      const index = this.apiKeys.findIndex((key) => key.apiKeyId === apiKey.apiKeyId);
      this.apiKeys[index] = normalizeApiKey(apiKey);
    }
    try {
      await this.appendEvent({
        ...event,
        userId: apiKey.userId,
        organizationId: apiKey.organizationId,
        spaceId: apiKey.spaceId
      });
    } catch (error) {
      if (operation === "create") await this.deleteUncommittedApiKey(apiKey.apiKeyId, scope);
      if (operation === "revoke" && previous) {
        const index = this.apiKeys.findIndex((key) => key.apiKeyId === apiKey.apiKeyId);
        this.apiKeys[index] = normalizeApiKey(previous);
      }
      throw error;
    }
  }

  async deleteUncommittedApiKey(apiKeyId: string, scope: PlatformTenantScope = {}): Promise<void> {
    const tenant = platformTenantScope(scope);
    this.apiKeys = this.apiKeys.filter((key) => !(
      key.apiKeyId === apiKeyId
      && key.organizationId === tenant.organizationId
      && key.spaceId === tenant.spaceId
    ));
  }

  async restoreApiKey(apiKey: PlatformAuthStoredApiKey): Promise<void> {
    const index = this.apiKeys.findIndex((key) => key.apiKeyId === apiKey.apiKeyId);
    if (index < 0) throw new PlatformAuthError("api key not found", 404);
    this.apiKeys[index] = normalizeApiKey(apiKey);
  }

  async updateApiKeyLastUsed(apiKeyId: string, at: string, scope: PlatformTenantScope = {}): Promise<void> {
    const key = await this.getApiKey(apiKeyId, scope);
    const previousMs = key?.lastUsedAt ? Date.parse(key.lastUsedAt) : Number.NEGATIVE_INFINITY;
    const candidateMs = Date.parse(at);
    if (key && Number.isFinite(candidateMs) && candidateMs - previousMs >= 5 * 60 * 1000) {
      key.lastUsedAt = at;
    }
  }

  async revokeApiKey(apiKeyId: string, revokedBy: string, reason: string, scope: PlatformTenantScope = {}): Promise<boolean> {
    const key = await this.getApiKey(apiKeyId, scope);
    if (!key) throw new PlatformAuthError("api key not found", 404);
    if (key.status === "revoked") return false;
    key.status = "revoked";
    key.revokedAt = key.revokedAt ?? nowIso();
    key.revokedBy = key.revokedBy ?? revokedBy;
    key.revokedReason = key.revokedReason ?? reason;
    key.updatedAt = nowIso();
    return true;
  }

  async listGroups(scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredGroup[]> {
    const tenant = platformTenantScope(scope);
    return this.groups
      .filter((group) => group.organizationId === tenant.organizationId)
      .sort((a, b) => a.name.localeCompare(b.name) || a.groupId.localeCompare(b.groupId));
  }

  async listProjectPrincipalDirectory(
    scope: PlatformTenantScope = {},
    options: PlatformAuthProjectPrincipalDirectoryOptions
  ): Promise<PlatformAuthProjectPrincipalRecord[]> {
    return this.projectPrincipals(scope, options)
      .filter((principal) => projectPrincipalAfterCursor(principal, options))
      .slice(0, options.limit);
  }

  async countProjectPrincipals(
    scope: PlatformTenantScope = {},
    options: Pick<PlatformAuthProjectPrincipalDirectoryOptions, "search" | "principalType" | "status"> = {}
  ): Promise<number> {
    return this.projectPrincipals(scope, options).length;
  }

  private projectPrincipals(
    scope: PlatformTenantScope,
    options: Pick<PlatformAuthProjectPrincipalDirectoryOptions, "search" | "principalType" | "status">
  ): PlatformAuthProjectPrincipalRecord[] {
    const tenant = platformTenantScope(scope);
    const search = options.search?.trim().toLowerCase();
    return [
      ...this.users
        .filter((user) => user.organizationId === tenant.organizationId)
        .map((user): PlatformAuthProjectPrincipalRecord => ({
          principalId: user.userId,
          principalType: "user",
          displayName: user.displayName,
          status: user.status
        })),
      ...this.groups
        .filter((group) => group.organizationId === tenant.organizationId)
        .map((group): PlatformAuthProjectPrincipalRecord => ({
          principalId: group.groupId,
          principalType: "group",
          displayName: group.displayName,
          status: group.status
        }))
    ]
      .filter((principal) => !options.principalType || principal.principalType === options.principalType)
      .filter((principal) => !options.status || principal.status === options.status)
      .filter((principal) => !search
        || principal.displayName.toLowerCase().includes(search)
        || principal.principalId.toLowerCase().includes(search))
      .sort(compareProjectPrincipals);
  }

  async listGroupsByIds(groupIdsOrNames: string[], scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredGroup[]> {
    const memberships = new Set(groupIdsOrNames.map(normalizeId));
    return (await this.listGroups(scope)).filter((group) =>
      memberships.has(normalizeId(group.groupId)) || memberships.has(normalizeId(group.name))
    );
  }

  async listGroupDirectory(
    scope: PlatformTenantScope = {},
    options: PlatformAuthGroupDirectoryOptions
  ): Promise<PlatformAuthStoredGroup[]> {
    return (await this.listGroups(scope))
      .filter((group) => !options.cursorName
        || group.name > options.cursorName
        || (group.name === options.cursorName && group.groupId > (options.cursorGroupId ?? "")))
      .slice(0, options.limit);
  }

  async countGroupsByStatus(scope: PlatformTenantScope = {}) {
    const groups = await this.listGroups(scope);
    const active = groups.filter((group) => group.status === "active").length;
    return { active, disabled: groups.length - active, total: groups.length };
  }

  async countGroupsByRealm(realmId: string, scope: PlatformTenantScope = {}): Promise<number> {
    const tenant = platformTenantScope(scope);
    return this.groups.filter((group) =>
      group.organizationId === tenant.organizationId &&
      group.realmId === realmId
    ).length;
  }

  async getGroup(groupIdOrName: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredGroup | null> {
    const normalized = normalizeId(groupIdOrName);
    const tenant = platformTenantScope(scope);
    return this.groups.find((group) =>
      group.organizationId === tenant.organizationId &&
      (group.groupId === groupIdOrName || group.nameNormalized === normalized)
    ) ?? null;
  }

  async createGroup(group: PlatformAuthStoredGroup): Promise<void> {
    const stored = normalizeGroup(group);
    if (this.groups.some((item) => item.organizationId === stored.organizationId && item.nameNormalized === stored.nameNormalized)) {
      throw new PlatformAuthError("group name already exists", 409);
    }
    this.groups.push(stored);
  }

  async updateGroup(group: PlatformAuthStoredGroup): Promise<void> {
    const stored = normalizeGroup(group);
    const index = this.groups.findIndex((item) => item.groupId === stored.groupId && item.organizationId === stored.organizationId);
    if (index < 0) throw new PlatformAuthError("group not found", 404);
    this.groups[index] = stored;
  }

  async deleteGroup(groupId: string, scope: PlatformTenantScope = {}): Promise<void> {
    const tenant = platformTenantScope(scope);
    const index = this.groups.findIndex((item) =>
      item.groupId === groupId &&
      item.organizationId === tenant.organizationId &&
      item.defaultSpaceId === tenant.spaceId
    );
    if (index < 0) throw new PlatformAuthError("group not found", 404);
    this.groups.splice(index, 1);
  }

  async commitGroupLifecycle(
    group: PlatformAuthStoredGroup,
    operation: "create" | "update" | "delete",
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string
  ): Promise<void> {
    const scope = { organizationId: group.organizationId, spaceId: group.defaultSpaceId };
    const previous = await this.getGroup(group.groupId, scope);
    if (operation !== "create" && expectedUpdatedAt !== undefined && previous?.updatedAt !== expectedUpdatedAt) {
      throw new PlatformAuthError("group changed since it was loaded; refresh before saving", 409);
    }
    if (operation === "create") await this.createGroup(group);
    if (operation === "update") await this.updateGroup(group);
    if (operation === "delete") await this.deleteGroup(group.groupId, scope);
    try {
      await this.appendEvent({
        ...event,
        userId: group.groupId,
        organizationId: group.organizationId,
        spaceId: group.defaultSpaceId
      });
    } catch (error) {
      if (operation === "create") await this.deleteGroup(group.groupId, scope);
      if (operation === "update" && previous) await this.updateGroup(previous);
      if (operation === "delete") await this.createGroup(group);
      throw error;
    }
  }

  async recordLogin(userId: string, at: string, scope: PlatformTenantScope = {}): Promise<void> {
    const user = await this.getUser(userId, scope);
    if (user && (!user.lastLoginAt || Date.parse(at) > Date.parse(user.lastLoginAt))) {
      user.lastLoginAt = at;
    }
  }

  async createSession(session: PlatformAuthStoredSession): Promise<void> {
    this.sessions.push(normalizeSession(session));
  }

  async commitLogin(
    session: PlatformAuthStoredSession,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "sessionId" | "organizationId" | "spaceId">
  ): Promise<void> {
    const scope = {
      organizationId: session.organizationId,
      spaceId: session.spaceId
    };
    const user = await this.getUser(session.userId, scope);
    if (!user) throw new PlatformAuthError("user not found", 404);
    const previousLastLoginAt = user.lastLoginAt;
    const previousUpdatedAt = user.updatedAt;
    await this.createSession(session);
    try {
      await this.recordLogin(session.userId, session.issuedAt, scope);
      await this.appendEvent({
        ...event,
        userId: session.userId,
        sessionId: session.sessionId,
        organizationId: session.organizationId,
        spaceId: session.spaceId
      });
    } catch (error) {
      user.lastLoginAt = previousLastLoginAt;
      user.updatedAt = previousUpdatedAt;
      await this.deleteSession(session.sessionId, scope);
      throw error;
    }
  }

  async commitProvisionedLogin(commit: PlatformAuthProvisionedLoginCommit): Promise<void> {
    if (commit.requireNoExistingUsers && await this.countUsers({
      organizationId: commit.user.organizationId,
      spaceId: commit.user.defaultSpaceId
    })) {
      throw new PlatformAuthError("bootstrap is only allowed before the first user exists", 409);
    }
    const previousUsers = this.users.map(normalizeUser);
    const previousGroups = this.groups.map(normalizeGroup);
    const previousSessions = this.sessions.map(normalizeSession);
    const previousEvents = this.events.map((event) => ({ ...event, payload: { ...event.payload } }));
    try {
      for (const group of commit.createdGroups) await this.createGroup(group);
      if (commit.userOperation === "create") await this.createUser(commit.user);
      else {
        const current = await this.getUser(commit.user.userId, {
          organizationId: commit.user.organizationId,
          spaceId: commit.user.defaultSpaceId
        });
        if (commit.expectedUserUpdatedAt !== undefined && current?.updatedAt !== commit.expectedUserUpdatedAt) {
          throw new PlatformAuthError("user changed since it was loaded; refresh before saving", 409);
        }
        await this.updateUser({
          ...commit.user,
          ...((current?.lastLoginAt && (!commit.user.lastLoginAt || Date.parse(current.lastLoginAt) > Date.parse(commit.user.lastLoginAt)))
            ? { lastLoginAt: current.lastLoginAt }
            : {}),
          ...(current && Date.parse(current.updatedAt) > Date.parse(commit.user.updatedAt) ? { updatedAt: current.updatedAt } : {})
        });
      }
      await this.createSession(commit.session);
      for (const event of commit.events) await this.appendEvent(event);
    } catch (error) {
      this.users = previousUsers;
      this.groups = previousGroups;
      this.sessions = previousSessions;
      this.events = previousEvents;
      throw error;
    }
  }

  async listSessions(
    userId?: string,
    scope: PlatformTenantScope = {},
    options: PlatformAuthSessionListOptions = {}
  ): Promise<PlatformAuthStoredSession[]> {
    const tenant = platformTenantScope(scope);
    const limit = normalizeListLimit(options.limit, 1000);
    const now = Date.now();
    return this.sessions
      .filter((session) =>
        session.organizationId === tenant.organizationId &&
        session.spaceId === tenant.spaceId &&
        (!userId || session.userId === userId) &&
        (!options.activeOnly || (!session.revokedAt && Date.parse(session.expiresAt) > now)) &&
        (!options.cursorIssuedAt || !options.cursorSessionId ||
          session.issuedAt < options.cursorIssuedAt ||
          (session.issuedAt === options.cursorIssuedAt && session.sessionId < options.cursorSessionId))
      )
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt) || b.sessionId.localeCompare(a.sessionId))
      .slice(0, limit);
  }

  async countSessions(scope: PlatformTenantScope = {}, userId?: string) {
    const tenant = platformTenantScope(scope);
    const now = Date.now();
    const sessions = this.sessions.filter((session) =>
      session.organizationId === tenant.organizationId &&
      session.spaceId === tenant.spaceId &&
      (!userId || session.userId === userId)
    );
    return {
      active: sessions.filter((session) => !session.revokedAt && Date.parse(session.expiresAt) > now).length,
      total: sessions.length
    };
  }

  async getSession(sessionId: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredSession | null> {
    const tenant = platformTenantScope(scope);
    return this.sessions.find((session) =>
      session.sessionId === sessionId &&
      session.organizationId === tenant.organizationId &&
      session.spaceId === tenant.spaceId
    ) ?? null;
  }

  async countActiveSessions(scope: PlatformTenantScope = {}): Promise<number> {
    const now = Date.now();
    return (await this.listSessions(undefined, scope)).filter((session) => !session.revokedAt && Date.parse(session.expiresAt) > now).length;
  }

  async updateSessionSeen(sessionId: string, at: string, scope: PlatformTenantScope = {}): Promise<void> {
    const session = await this.getSession(sessionId, scope);
    if (session) session.lastSeenAt = at;
  }

  async rotateNativeSession(
    current: PlatformAuthStoredSession,
    next: PlatformAuthStoredSession,
    expectedRefreshTokenHash: string,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "sessionId" | "organizationId" | "spaceId">
  ): Promise<boolean> {
    const stored = await this.getSession(current.sessionId, {
      organizationId: current.organizationId,
      spaceId: current.spaceId
    });
    if (!stored || stored.revokedAt || stored.refreshTokenHash !== expectedRefreshTokenHash) return false;
    const previous = normalizeSession(stored);
    await this.restoreSession(next);
    try {
      await this.appendEvent({
        ...event,
        userId: current.userId,
        sessionId: current.sessionId,
        organizationId: current.organizationId,
        spaceId: current.spaceId
      });
      return true;
    } catch (error) {
      await this.restoreSession(previous);
      throw error;
    }
  }

  async revokeSession(sessionId: string, reason: string, scope: PlatformTenantScope = {}): Promise<void> {
    const session = await this.getSession(sessionId, scope);
    if (session && !session.revokedAt) {
      session.revokedAt = nowIso();
      session.revokedReason = reason;
    }
  }

  async commitSessionRevocation(
    session: PlatformAuthStoredSession,
    reason: string,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "sessionId" | "organizationId" | "spaceId">
  ): Promise<void> {
    const scope = {
      organizationId: session.organizationId,
      spaceId: session.spaceId
    };
    const previous = { ...session };
    await this.revokeSession(session.sessionId, reason, scope);
    try {
      await this.appendEvent({
        ...event,
        userId: session.userId,
        sessionId: session.sessionId,
        organizationId: session.organizationId,
        spaceId: session.spaceId
      });
    } catch (error) {
      await this.restoreSession(previous);
      throw error;
    }
  }

  async restoreSession(session: PlatformAuthStoredSession): Promise<void> {
    const tenant = platformTenantScope({
      organizationId: session.organizationId,
      spaceId: session.spaceId
    });
    const index = this.sessions.findIndex((candidate) =>
      candidate.sessionId === session.sessionId &&
      candidate.organizationId === tenant.organizationId &&
      candidate.spaceId === tenant.spaceId
    );
    if (index < 0) throw new PlatformAuthError("session not found", 404);
    this.sessions[index] = normalizeSession(session);
  }

  async deleteSession(sessionId: string, scope: PlatformTenantScope = {}): Promise<void> {
    const tenant = platformTenantScope(scope);
    const index = this.sessions.findIndex((session) =>
      session.sessionId === sessionId &&
      session.organizationId === tenant.organizationId &&
      session.spaceId === tenant.spaceId
    );
    if (index >= 0) this.sessions.splice(index, 1);
  }

  async revokeUserSessions(userId: string, reason: string, exceptSessionId?: string, scope: PlatformTenantScope = {}): Promise<number> {
    const now = nowIso();
    let revoked = 0;
    for (const session of await this.listSessions(userId, scope)) {
      if (session.revokedAt || session.sessionId === exceptSessionId) continue;
      session.revokedAt = now;
      session.revokedReason = reason;
      revoked += 1;
    }
    return revoked;
  }

  async commitOtherSessionRevocations(
    userId: string,
    reason: string,
    currentSessionId: string,
    scope: PlatformTenantScope,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "sessionId" | "organizationId" | "spaceId">
  ): Promise<number> {
    const previousSessions = (await this.listSessions(userId, scope))
      .filter((session) => session.sessionId !== currentSessionId && !session.revokedAt)
      .map((session) => ({ ...session }));
    const revokedSessions = await this.revokeUserSessions(userId, reason, currentSessionId, scope);
    const tenant = platformTenantScope(scope);
    try {
      await this.appendEvent({
        ...event,
        userId,
        sessionId: currentSessionId,
        organizationId: tenant.organizationId,
        spaceId: tenant.spaceId,
        payload: { ...event.payload, revokedSessions }
      });
    } catch (error) {
      for (const previous of previousSessions) await this.restoreSession(previous);
      throw error;
    }
    return revokedSessions;
  }

  async listEvents(query: PlatformAuthAuditEventQuery = {}, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredEvent[]> {
    const tenant = platformTenantScope(scope);
    return this.events
      .filter((event) => event.organizationId === tenant.organizationId && event.spaceId === tenant.spaceId)
      .filter((event) => !query.userId || event.userId === query.userId)
      .filter((event) => !query.actorUserId || event.actorUserId === query.actorUserId)
      .filter((event) => !query.eventType || event.eventType === query.eventType)
      .filter((event) =>
        !query.cursorCreatedAt || event.createdAt < query.cursorCreatedAt || (
          event.createdAt === query.cursorCreatedAt && event.eventId < (query.cursorEventId ?? "")
        )
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.eventId.localeCompare(a.eventId))
      .slice(0, normalizeEventLimit(query.limit));
  }

  async countEvents(query: PlatformAuthAuditEventQuery = {}, scope: PlatformTenantScope = {}) {
    const tenant = platformTenantScope(scope);
    const events = this.events
      .filter((event) => event.organizationId === tenant.organizationId && event.spaceId === tenant.spaceId)
      .filter((event) => !query.userId || event.userId === query.userId)
      .filter((event) => !query.actorUserId || event.actorUserId === query.actorUserId)
      .filter((event) => !query.eventType || event.eventType === query.eventType);
    const byEventType: Record<string, number> = {};
    for (const event of events) byEventType[event.eventType] = (byEventType[event.eventType] ?? 0) + 1;
    return { total: events.length, byEventType };
  }

  async appendEvent(event: Parameters<PlatformAuthRepository["appendEvent"]>[0]): Promise<void> {
    this.events.push({
      eventId: `event_${randomUUID()}`,
      eventType: event.eventType,
      ...(event.userId ? { userId: event.userId } : {}),
      ...(event.actorUserId ? { actorUserId: event.actorUserId } : {}),
      ...(event.sessionId ? { sessionId: event.sessionId } : {}),
      organizationId: event.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
      spaceId: event.spaceId || DEFAULT_PLATFORM_SPACE_ID,
      ...(event.ipAddress ? { ipAddress: event.ipAddress } : {}),
      ...(event.userAgent ? { userAgent: event.userAgent } : {}),
      payload: event.payload ?? {},
      createdAt: nowIso()
    });
    this.events = this.events.slice(-1000);
  }
}

function normalizeUser(user: PlatformAuthStoredUser): PlatformAuthStoredUser {
  return {
    ...user,
    realmId: user.realmId || DEFAULT_PLATFORM_AUTH_REALM_ID,
    organizationId: user.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: user.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
    externalIdentities: Array.isArray(user.externalIdentities) ? user.externalIdentities : [],
    mfa: normalizeMfa(user.mfa),
    ...(publicPasswordRisk(user.passwordRisk) ? { passwordRisk: publicPasswordRisk(user.passwordRisk) } : {})
  };
}

function normalizeMfa(mfa: PlatformAuthStoredUser["mfa"] | undefined): PlatformAuthStoredUser["mfa"] {
  const credentials = Array.isArray(mfa?.webauthn?.credentials) ? mfa.webauthn.credentials : [];
  return {
    totpEnabled: Boolean(mfa?.totp?.enabled && mfa.totp.secret),
    ...(mfa?.totp?.enabledAt ? { enabledAt: mfa.totp.enabledAt } : {}),
    ...(credentials.length ? {
      passkeys: credentials.map((credential) => ({
        credentialId: credential.credentialId,
        ...(credential.label ? { label: credential.label } : {}),
        createdAt: credential.createdAt,
        ...(credential.lastUsedAt ? { lastUsedAt: credential.lastUsedAt } : {}),
        ...(credential.backedUp !== undefined ? { backedUp: credential.backedUp } : {}),
        ...(credential.deviceType ? { deviceType: credential.deviceType } : {})
      }))
    } : {}),
    ...(mfa?.totp ? { totp: mfa.totp } : {}),
    ...(mfa?.webauthn ? { webauthn: { ...mfa.webauthn, credentials } } : {})
  };
}

function normalizeGroup(group: PlatformAuthStoredGroup): PlatformAuthStoredGroup {
  return {
    ...group,
    realmId: group.realmId || DEFAULT_PLATFORM_AUTH_REALM_ID,
    organizationId: group.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: group.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID
  };
}

function normalizeSession(session: PlatformAuthStoredSession): PlatformAuthStoredSession {
  return {
    ...session,
    organizationId: session.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: session.spaceId || DEFAULT_PLATFORM_SPACE_ID
  };
}

function normalizeIdentitySource(source: PlatformAuthStoredIdentitySource): PlatformAuthStoredIdentitySource {
  return {
    ...source,
    realmId: source.realmId || source.sourceId,
    name: source.name || source.sourceId,
    organizationId: source.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: source.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID
  };
}

function normalizeServiceAccount(account: PlatformAuthStoredServiceAccount): PlatformAuthStoredServiceAccount {
  return {
    ...account,
    organizationId: account.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: account.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID
  };
}

function normalizeApiKey(apiKey: PlatformAuthStoredApiKey): PlatformAuthStoredApiKey {
  return {
    ...apiKey,
    organizationId: apiKey.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: apiKey.spaceId || DEFAULT_PLATFORM_SPACE_ID
  };
}

function normalizeEventLimit(limit: number | undefined): number {
  if (!Number.isFinite(limit) || !limit) return 100;
  return Math.max(1, Math.min(Math.floor(limit), 500));
}

function normalizeListLimit(limit: number | undefined, fallback: number): number {
  if (!Number.isFinite(limit) || !limit) return fallback;
  return Math.max(1, Math.min(Math.floor(limit), 1000));
}

function hasOverlappingExternalIdentity(
  existing: PlatformAuthStoredUser,
  candidate: PlatformAuthStoredUser
): boolean {
  return candidate.externalIdentities.some((candidateIdentity) =>
    existing.externalIdentities.some((existingIdentity) =>
      existingIdentity.sourceId === candidateIdentity.sourceId &&
      existingIdentity.subject === candidateIdentity.subject
    )
  );
}
