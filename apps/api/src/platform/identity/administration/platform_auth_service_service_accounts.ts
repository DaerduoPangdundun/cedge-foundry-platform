import { randomUUID } from "node:crypto";
import {
  assertPlatformPermission,
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  normalizeList,
  nextUpdatedAt,
  nowIso,
  PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE,
  PlatformAuthError,
  publicApiKey,
  publicServiceAccount,
  requiredExpectedUpdatedAt,
  validateDisplayName,
  type PlatformAuthAuthorizationModelResponse,
  type PlatformAuthApiKeyDirectoryQuery,
  type PlatformAuthServiceAccountDirectoryQuery,
  type PlatformAuthService,
  type PlatformAuthStoredApiKey,
  type PlatformAuthStoredServiceAccount,
  type PlatformAuthStoredUser
} from "../model/platform_auth_model.js";
import { createPlatformAuthApiKeyMaterial } from "../credentials/platform_auth_api_keys.js";
import type { PlatformAuthRepository } from "../repositories/platform_auth_repository.js";
import {
  cleanOptionalString,
  listPlatformAuthReferencedGroups,
  listPlatformAuthUserGroups,
  userTenantScope
} from "../service/platform_auth_service_helpers.js";
import {
  assertGrantableAuthGrants,
  createStoredServiceAccount,
  createStoredServiceAccountUser,
  normalizeApiKeyExpiry,
  normalizeRequestedGroupRefs,
  publicServiceAccounts,
  validateApiKeyName
} from "../sessions/platform_auth_service_session_helpers.js";
import {
  assertPrincipalNotReferencedByObjectSecurity,
  type PlatformObjectSecurityReferenceUsageResolver
} from "../access/platform_auth_object_security_lifecycle.js";
import {
  assertNoHighRiskGrantsAtCreation,
  requireApprovedHighRiskGrantChange,
  type PlatformAuthGrantApprovalResolver
} from "./platform_auth_grant_approval.js";

type PlatformAuthServiceAccountOperationName =
  | "listServiceAccounts"
  | "listServiceAccountApiKeys"
  | "createServiceAccount"
  | "updateServiceAccount"
  | "deleteServiceAccount"
  | "createServiceAccountApiKey"
  | "revokeServiceAccountApiKey";

export type PlatformAuthServiceAccountOperations = Pick<
  PlatformAuthService,
  PlatformAuthServiceAccountOperationName
>;

const SERVICE_ACCOUNT_DIRECTORY_DEFAULT_LIMIT = 100;
const SERVICE_ACCOUNT_DIRECTORY_MAX_LIMIT = 100;
const API_KEY_DIRECTORY_DEFAULT_LIMIT = 100;
const API_KEY_DIRECTORY_MAX_LIMIT = 100;

function directoryLimit(value: number | undefined, defaultLimit: number, maxLimit: number): number {
  return Math.max(1, Math.min(maxLimit, Math.floor(value ?? defaultLimit)));
}

export function createPlatformAuthServiceAccountOperations(options: {
  repository: PlatformAuthRepository;
  requireAuthorizationModel: () => Promise<PlatformAuthAuthorizationModelResponse>;
  objectSecurityReferenceUsage?: PlatformObjectSecurityReferenceUsageResolver;
  grantApprovals?: PlatformAuthGrantApprovalResolver;
}): PlatformAuthServiceAccountOperations {
  const { repository, requireAuthorizationModel, objectSecurityReferenceUsage, grantApprovals } = options;

  async function requireManager(actor: Parameters<PlatformAuthService["listServiceAccounts"]>[0]) {
    const actorScope = userTenantScope(actor);
    const groups = await listPlatformAuthUserGroups(repository, actor);
    const authorizationModel = await requireAuthorizationModel();
    assertPlatformPermission(actor, PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE, "service account management permission is required", groups, authorizationModel);
    return { actorScope, groups, authorizationModel };
  }

  async function publicAccount(
    account: PlatformAuthStoredServiceAccount,
    user: PlatformAuthStoredUser,
    actorScope: ReturnType<typeof userTenantScope>
  ) {
    return (await publicServiceAccounts(repository, actorScope, [account], API_KEY_DIRECTORY_DEFAULT_LIMIT))[0]
      ?? publicServiceAccount(account, user, []);
  }

  return {
    listServiceAccounts: async (actor, query: PlatformAuthServiceAccountDirectoryQuery = {}) => {
      const { actorScope } = await requireManager(actor);
      const limit = directoryLimit(query.limit, SERVICE_ACCOUNT_DIRECTORY_DEFAULT_LIMIT, SERVICE_ACCOUNT_DIRECTORY_MAX_LIMIT);
      const [storedAccounts, accountSummary, apiKeySummary] = await Promise.all([
        repository.listServiceAccountDirectory(actorScope, {
          cursorName: query.cursorName,
          cursorServiceAccountId: query.cursorServiceAccountId,
          limit: limit + 1
        }),
        repository.countServiceAccounts(actorScope),
        repository.countApiKeys(actorScope)
      ]);
      const truncated = storedAccounts.length > limit;
      const pageAccounts = storedAccounts.slice(0, limit);
      const last = pageAccounts.at(-1);
      return {
        ok: true,
        items: await publicServiceAccounts(repository, actorScope, pageAccounts, API_KEY_DIRECTORY_DEFAULT_LIMIT),
        summary: { ...accountSummary, apiKeys: apiKeySummary },
        page: {
          limit,
          nextCursor: truncated && last
            ? { name: last.name, serviceAccountId: last.serviceAccountId }
            : null
        }
      };
    },
    listServiceAccountApiKeys: async (serviceAccountId, actor, query: PlatformAuthApiKeyDirectoryQuery = {}) => {
      const { actorScope } = await requireManager(actor);
      const account = await repository.getServiceAccount(serviceAccountId, actorScope);
      if (!account) throw new PlatformAuthError("service account not found", 404);
      const limit = directoryLimit(query.limit, API_KEY_DIRECTORY_DEFAULT_LIMIT, API_KEY_DIRECTORY_MAX_LIMIT);
      const [storedKeys, summary] = await Promise.all([
        repository.listApiKeyDirectory(serviceAccountId, actorScope, {
          cursorCreatedAt: query.cursorCreatedAt,
          cursorApiKeyId: query.cursorApiKeyId,
          limit: limit + 1
        }),
        repository.countApiKeys(actorScope, serviceAccountId)
      ]);
      const truncated = storedKeys.length > limit;
      const pageKeys = storedKeys.slice(0, limit);
      const last = pageKeys.at(-1);
      return {
        ok: true,
        serviceAccountId: account.serviceAccountId,
        items: pageKeys.map(publicApiKey),
        summary,
        page: {
          limit,
          nextCursor: truncated && last
            ? { createdAt: last.createdAt, apiKeyId: last.apiKeyId }
            : null
        }
      };
    },
    createServiceAccount: async (request, actor) => {
      const actorScope = userTenantScope(actor);
      const groups = await listPlatformAuthReferencedGroups(repository, actor, request.groups);
      const authorizationModel = await requireAuthorizationModel();
      assertPlatformPermission(actor, PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE, "service account management permission is required", groups, authorizationModel);
      assertGrantableAuthGrants(actor, groups, authorizationModel, request);
      assertNoHighRiskGrantsAtCreation(request, groups, authorizationModel);
      const account = await createStoredServiceAccount(request, actor);
      const user = await createStoredServiceAccountUser(account, request, groups);
      await repository.commitServiceAccountLifecycle(account, user, "create", {
          eventType: "auth.service_account_created",
          actorUserId: actor.userId,
          payload: {
            serviceAccountId: account.serviceAccountId,
            name: account.name,
            roles: user.roles,
            groups: user.groups,
            permissions: user.permissions
          }
      });
      return { ok: true, serviceAccount: await publicAccount(account, user, actorScope) };
    },
    updateServiceAccount: async (serviceAccountId, request, actor) => {
      const { actorScope, authorizationModel } = await requireManager(actor);
      const existing = await repository.getServiceAccount(serviceAccountId, actorScope);
      if (!existing) throw new PlatformAuthError("service account not found", 404);
      const expectedUpdatedAt = requiredExpectedUpdatedAt(request.expectedUpdatedAt, "service account");
      if (existing.updatedAt !== expectedUpdatedAt) {
        throw new PlatformAuthError("service account changed since it was loaded; refresh before saving", 409);
      }
      const user = await repository.getUser(existing.userId, actorScope);
      if (!user) throw new PlatformAuthError("service account user not found", 404);
      const groups = request.groups === undefined
        ? await listPlatformAuthReferencedGroups(repository, actor, user.groups)
        : await listPlatformAuthReferencedGroups(repository, actor, [...new Set([...user.groups, ...request.groups])]);
      assertGrantableAuthGrants(actor, groups, authorizationModel, request, user);
      const statusValue = request.status ?? existing.status;
      const description = request.description === undefined
        ? existing.description
        : cleanOptionalString(request.description);
      const updatedAccount: PlatformAuthStoredServiceAccount = {
        ...existing,
        displayName: request.displayName === undefined ? existing.displayName : validateDisplayName(request.displayName, existing.name),
        ...(description ? { description } : { description: undefined }),
        status: statusValue,
        updatedAt: nextUpdatedAt(existing.updatedAt),
        disabledAt: statusValue === "disabled" ? existing.disabledAt ?? nowIso() : undefined
      };
      const updatedUser: PlatformAuthStoredUser = {
        ...user,
        displayName: updatedAccount.displayName,
        status: statusValue,
        roles: request.roles === undefined ? user.roles : normalizeList(request.roles),
        groups: request.groups === undefined ? user.groups : normalizeRequestedGroupRefs(request.groups, groups),
        permissions: request.permissions === undefined ? user.permissions : normalizeList(request.permissions),
        updatedAt: nextUpdatedAt(user.updatedAt),
        disabledAt: statusValue === "disabled" ? user.disabledAt ?? nowIso() : undefined
      };
      const approvalConsumption = await requireApprovedHighRiskGrantChange({
        targetKind: "service_account",
        targetId: existing.serviceAccountId,
        expectedUpdatedAt,
        approvalId: request.approvalId,
        existing: user,
        desired: updatedUser,
        groups,
        model: authorizationModel,
        actor,
        tenant: actorScope,
        approvals: grantApprovals
      });
      await repository.commitServiceAccountLifecycle(updatedAccount, updatedUser, "update", {
          eventType: "auth.service_account_updated",
          actorUserId: actor.userId,
          payload: {
            serviceAccountId: updatedAccount.serviceAccountId,
            status: updatedAccount.status,
            roles: updatedUser.roles,
            groups: updatedUser.groups,
            permissions: updatedUser.permissions
          }
      }, expectedUpdatedAt, user.updatedAt);
      await approvalConsumption?.complete();
      return { ok: true, serviceAccount: await publicAccount(updatedAccount, updatedUser, actorScope) };
    },
    deleteServiceAccount: async (serviceAccountId, request, actor) => {
      const { actorScope } = await requireManager(actor);
      const existing = await repository.getServiceAccount(serviceAccountId, actorScope);
      if (!existing) throw new PlatformAuthError("service account not found", 404);
      const expectedUpdatedAt = requiredExpectedUpdatedAt(request.expectedUpdatedAt, "service account");
      if (existing.updatedAt !== expectedUpdatedAt) {
        throw new PlatformAuthError("service account changed since it was loaded; refresh before saving", 409);
      }
      const user = await repository.getUser(existing.userId, actorScope);
      if (!user) throw new PlatformAuthError("service account user not found", 404);
      await assertPrincipalNotReferencedByObjectSecurity(objectSecurityReferenceUsage, {
        userIds: [existing.userId],
        groupIds: [],
        roleIds: [],
        permissionIds: []
      }, actorScope, "service account");
      const apiKeyCount = await repository.commitServiceAccountDeletion(existing, user, {
        eventType: "auth.service_account_deleted",
        actorUserId: actor.userId,
        payload: {
          serviceAccountId: existing.serviceAccountId,
          name: existing.name,
          displayName: existing.displayName
        }
      }, expectedUpdatedAt, user.updatedAt);
      return {
        ok: true,
        serviceAccountId: existing.serviceAccountId,
        userId: existing.userId,
        apiKeyCount
      };
    },
    createServiceAccountApiKey: async (serviceAccountId, request, actor) => {
      const { actorScope } = await requireManager(actor);
      const account = await repository.getServiceAccount(serviceAccountId, actorScope);
      if (!account) throw new PlatformAuthError("service account not found", 404);
      if (account.status !== "active") throw new PlatformAuthError("service account is disabled", 409);
      const user = await repository.getUser(account.userId, actorScope);
      if (!user || user.status !== "active") throw new PlatformAuthError("service account user is disabled or missing", 409);
      const apiKeyId = `apikey_${randomUUID()}`;
      const createdAt = nowIso();
      const material = createPlatformAuthApiKeyMaterial({
        apiKeyId,
        organizationId: account.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
        spaceId: account.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID
      });
      const expiresAt = normalizeApiKeyExpiry(request.expiresAt);
      const apiKey: PlatformAuthStoredApiKey = {
        apiKeyId,
        serviceAccountId: account.serviceAccountId,
        userId: account.userId,
        name: validateApiKeyName(request.name),
        tokenHash: material.tokenHash,
        tokenPrefix: material.tokenPrefix,
        status: "active",
        organizationId: account.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
        spaceId: account.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
        createdBy: actor.userId,
        createdAt,
        updatedAt: createdAt,
        ...(expiresAt ? { expiresAt } : {})
      };
      await repository.commitApiKeyLifecycle(apiKey, "create", {
          eventType: "auth.service_account_api_key_created",
          actorUserId: actor.userId,
          payload: {
            serviceAccountId: account.serviceAccountId,
            apiKeyId: apiKey.apiKeyId,
            name: apiKey.name,
            expiresAt: apiKey.expiresAt ?? null
          }
      });
      return {
        ok: true,
        serviceAccount: await publicAccount(account, user, actorScope),
        apiKey: publicApiKey(apiKey),
        token: material.token
      };
    },
    revokeServiceAccountApiKey: async (serviceAccountId, apiKeyId, request, actor) => {
      const { actorScope } = await requireManager(actor);
      const account = await repository.getServiceAccount(serviceAccountId, actorScope);
      if (!account) throw new PlatformAuthError("service account not found", 404);
      const apiKey = await repository.getApiKey(apiKeyId, actorScope);
      if (!apiKey || apiKey.serviceAccountId !== account.serviceAccountId) throw new PlatformAuthError("api key not found", 404);
      const expectedUpdatedAt = requiredExpectedUpdatedAt(request.expectedUpdatedAt, "api key");
      if (apiKey.updatedAt !== expectedUpdatedAt) {
        throw new PlatformAuthError("api key changed since it was loaded; refresh before saving", 409);
      }
      if (apiKey.status === "revoked") throw new PlatformAuthError("api key is already revoked", 409);
      const revokedAt = nowIso();
      const revokedApiKey: PlatformAuthStoredApiKey = {
        ...apiKey,
        status: "revoked",
        updatedAt: nextUpdatedAt(apiKey.updatedAt, revokedAt),
        revokedAt,
        revokedBy: actor.userId,
        revokedReason: "admin_revoked"
      };
      const user = await repository.getUser(account.userId, actorScope);
      if (!user) throw new PlatformAuthError("service account user not found", 404);
      await repository.commitApiKeyLifecycle(revokedApiKey, "revoke", {
          eventType: "auth.service_account_api_key_revoked",
          actorUserId: actor.userId,
          payload: {
            serviceAccountId: account.serviceAccountId,
            apiKeyId: apiKey.apiKeyId,
            name: apiKey.name
          }
      }, expectedUpdatedAt);
      return {
        ok: true,
        serviceAccount: await publicAccount(account, user, actorScope),
        apiKey: publicApiKey(revokedApiKey)
      };
    }
  };
}
