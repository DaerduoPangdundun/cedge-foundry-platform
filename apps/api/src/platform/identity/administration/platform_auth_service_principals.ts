import {
  assertPlatformPermission,
  hasPlatformPermission,
  normalizeId,
  normalizeList,
  normalizePrincipalAttributes,
  nextUpdatedAt,
  nowIso,
  PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
  PlatformAuthError,
  publicGroup,
  publicUser,
  requiredExpectedUpdatedAt,
  validateDisplayName,
  validateEmail,
  type PlatformAuthAuthorizationModelResponse,
  type PlatformPrincipalGroupDirectoryQuery,
  type PlatformAuthService,
  type PlatformAuthStoredGroup,
  type PlatformAuthStoredUser,
  type PlatformPrincipalUserDirectoryQuery
} from "../model/platform_auth_model.js";
import type { PlatformAuthRepository } from "../repositories/platform_auth_repository.js";
import {
  assertPrincipalNotReferencedByObjectSecurity,
  type PlatformObjectSecurityReferenceUsageResolver
} from "../access/platform_auth_object_security_lifecycle.js";
import {
  createStoredPlatformAuthGroup,
  createStoredPlatformAuthUser,
  listPlatformAuthReferencedGroups,
  listPlatformAuthUserGroups,
  normalizeGroupDescription,
  userTenantScope
} from "../service/platform_auth_service_helpers.js";
import {
  assertGrantableAuthGrants,
  normalizeRequestedGroupRefs
} from "../sessions/platform_auth_service_session_helpers.js";
import {
  assertNoHighRiskGrantsAtCreation,
  requireApprovedHighRiskGrantChange,
  type PlatformAuthGrantApprovalResolver
} from "./platform_auth_grant_approval.js";

type PlatformAuthPrincipalOperationName =
  | "listUsers"
  | "createUser"
  | "updateUser"
  | "deleteUser"
  | "listGroups"
  | "createGroup"
  | "updateGroup"
  | "deleteGroup";

export type PlatformAuthPrincipalOperations = Pick<
  PlatformAuthService,
  PlatformAuthPrincipalOperationName
>;

const PRINCIPAL_DIRECTORY_DEFAULT_LIMIT = 100;
const PRINCIPAL_DIRECTORY_MAX_LIMIT = 100;

function principalDirectoryLimit(value: number | undefined): number {
  return Math.max(1, Math.min(PRINCIPAL_DIRECTORY_MAX_LIMIT, Math.floor(value ?? PRINCIPAL_DIRECTORY_DEFAULT_LIMIT)));
}

async function requireManagedUser(repository: PlatformAuthRepository, user: PlatformAuthStoredUser, operation: "updated" | "deleted") {
  // User lookup is organization-wide, while service-account ownership is visible only in the user's home space.
  const home = userTenantScope(user);
  const account = repository.getServiceAccountByUserId
    ? await repository.getServiceAccountByUserId(user.userId, home)
    : (await repository.listServiceAccounts(home)).find(item => item.userId === user.userId);
  if (account) throw new PlatformAuthError(`service-account users must be ${operation} through service-account management`, 409);
}

export function createPlatformAuthPrincipalOperations(options: {
  repository: PlatformAuthRepository;
  requireAuthorizationModel: () => Promise<PlatformAuthAuthorizationModelResponse>;
  objectSecurityReferenceUsage?: PlatformObjectSecurityReferenceUsageResolver;
  grantApprovals?: PlatformAuthGrantApprovalResolver;
}): PlatformAuthPrincipalOperations {
  const { repository, requireAuthorizationModel, objectSecurityReferenceUsage, grantApprovals } = options;

  return {
    listUsers: async (actor, query: PlatformPrincipalUserDirectoryQuery = {}) => {
      const actorScope = userTenantScope(actor);
      const groups = await listPlatformAuthUserGroups(repository, actor);
      const authorizationModel = await requireAuthorizationModel();
      assertPlatformPermission(actor, PLATFORM_PERMISSION_AUTH_USERS_MANAGE, "user management permission is required", groups, authorizationModel);
      const limit = principalDirectoryLimit(query.limit);
      const [storedUsers, summary] = await Promise.all([
        repository.listUserDirectory(actorScope, {
          cursorUsername: query.cursorUsername,
          cursorUserId: query.cursorUserId,
          limit: limit + 1
        }),
        repository.countUsersByStatus(actorScope)
      ]);
      const truncated = storedUsers.length > limit;
      const pageUsers = storedUsers.slice(0, limit);
      const last = pageUsers.at(-1);
      return {
        ok: true,
        items: pageUsers.map(publicUser),
        summary,
        page: {
          limit,
          nextCursor: truncated && last
            ? { username: last.username, userId: last.userId }
            : null
        }
      };
    },
    createUser: async (request, actor) => {
      const groups = await listPlatformAuthReferencedGroups(repository, actor, request.groups);
      const authorizationModel = await requireAuthorizationModel();
      assertPlatformPermission(actor, PLATFORM_PERMISSION_AUTH_USERS_MANAGE, "user management permission is required", groups, authorizationModel);
      assertGrantableAuthGrants(actor, groups, authorizationModel, request);
      assertNoHighRiskGrantsAtCreation(request, groups, authorizationModel);
      const user = await createStoredPlatformAuthUser({
        ...request,
        groups: normalizeRequestedGroupRefs(request.groups, groups)
      }, { admin: false, actor });
      await repository.commitUserCreation(user, {
          eventType: "auth.user_created",
          actorUserId: actor.userId
      });
      return { ok: true, user: publicUser(user) };
    },
    updateUser: async (userId, request, actor) => {
      const actorScope = userTenantScope(actor);
      const actorGroups = await listPlatformAuthUserGroups(repository, actor);
      const authorizationModel = await requireAuthorizationModel();
      assertPlatformPermission(actor, PLATFORM_PERMISSION_AUTH_USERS_MANAGE, "user management permission is required", actorGroups, authorizationModel);
      const existing = await repository.getUser(userId, actorScope);
      if (!existing) throw new PlatformAuthError("user not found", 404);
      const expectedUpdatedAt = requiredExpectedUpdatedAt(request.expectedUpdatedAt, "user");
      if (existing.updatedAt !== expectedUpdatedAt) {
        throw new PlatformAuthError("user changed since it was loaded; refresh before saving", 409);
      }
      await requireManagedUser(repository, existing, "updated");
      const groups = await listPlatformAuthReferencedGroups(
        repository,
        actor,
        [...existing.groups, ...(request.groups ?? [])]
      );
      assertGrantableAuthGrants(actor, groups, authorizationModel, request, existing);
      const email = request.email === undefined ? existing.email : validateEmail(request.email);
      const statusValue = request.status ?? existing.status;
      const updated: PlatformAuthStoredUser = {
        ...existing,
        ...(email ? { email, emailNormalized: normalizeId(email) } : { email: undefined, emailNormalized: undefined }),
        displayName: request.displayName === undefined ? existing.displayName : validateDisplayName(request.displayName, existing.username),
        status: statusValue,
        roles: request.roles === undefined ? existing.roles : normalizeList(request.roles),
        groups: request.groups === undefined ? existing.groups : normalizeRequestedGroupRefs(request.groups, groups),
        permissions: request.permissions === undefined ? existing.permissions : normalizeList(request.permissions),
        organizationIds: request.organizationIds === undefined ? existing.organizationIds : normalizeList(request.organizationIds),
        markingIds: request.markingIds === undefined ? existing.markingIds : normalizeList(request.markingIds),
        classificationIds: request.classificationIds === undefined ? existing.classificationIds : normalizeList(request.classificationIds),
        attributes: normalizePrincipalAttributes(request.attributes, existing.attributes),
        ...(request.locale === undefined ? (existing.locale ? { locale: existing.locale } : {}) : request.locale ? { locale: request.locale } : {}),
        updatedAt: nextUpdatedAt(existing.updatedAt),
        disabledAt: statusValue === "disabled" ? existing.disabledAt ?? nowIso() : undefined
      };
      if (updated.userId === actor.userId && !hasPlatformPermission(publicUser(updated), PLATFORM_PERMISSION_AUTH_USERS_MANAGE, groups, authorizationModel)) {
        throw new PlatformAuthError("cannot remove your own user management access", 409);
      }
      const approvalConsumption = await requireApprovedHighRiskGrantChange({
        targetKind: "user",
        targetId: updated.userId,
        expectedUpdatedAt,
        approvalId: request.approvalId,
        existing,
        desired: updated,
        groups,
        model: authorizationModel,
        actor,
        tenant: actorScope,
        approvals: grantApprovals
      });
      await repository.commitUserSecurityMutation(
        updated,
        statusValue === "disabled" ? { reason: "user_disabled" } : undefined,
        {
          eventType: "auth.user_updated",
          actorUserId: actor.userId,
          payload: { status: updated.status, roles: updated.roles, permissions: updated.permissions }
        },
        expectedUpdatedAt
      );
      await approvalConsumption?.complete();
      return { ok: true, user: publicUser(updated) };
    },
    deleteUser: async (userId, request, actor) => {
      const actorScope = userTenantScope(actor);
      const groups = await listPlatformAuthUserGroups(repository, actor);
      const authorizationModel = await requireAuthorizationModel();
      assertPlatformPermission(actor, PLATFORM_PERMISSION_AUTH_USERS_MANAGE, "user management permission is required", groups, authorizationModel);
      const existing = await repository.getUser(userId, actorScope);
      if (!existing) throw new PlatformAuthError("user not found", 404);
      if (existing.userId === actor.userId) {
        throw new PlatformAuthError("cannot delete your own user", 409);
      }
      const expectedUpdatedAt = requiredExpectedUpdatedAt(request.expectedUpdatedAt, "user");
      if (existing.updatedAt !== expectedUpdatedAt) {
        throw new PlatformAuthError("user changed since it was loaded; refresh before saving", 409);
      }
      await requireManagedUser(repository, existing, "deleted");
      await assertPrincipalNotReferencedByObjectSecurity(objectSecurityReferenceUsage, {
        userIds: [existing.userId],
        groupIds: [],
        roleIds: [],
        permissionIds: []
      }, actorScope, "user");
      const revokedSessions = await repository.commitUserDeletion(existing, {
        eventType: "auth.user_deleted",
        actorUserId: actor.userId,
        payload: {
          username: existing.username,
          roles: existing.roles,
          groups: existing.groups
        }
      }, expectedUpdatedAt);
      return { ok: true, userId: existing.userId, revokedSessions };
    },
    listGroups: async (actor, query: PlatformPrincipalGroupDirectoryQuery = {}) => {
      const actorScope = userTenantScope(actor);
      const groups = await listPlatformAuthUserGroups(repository, actor);
      const authorizationModel = await requireAuthorizationModel();
      assertPlatformPermission(actor, PLATFORM_PERMISSION_AUTH_USERS_MANAGE, "group management permission is required", groups, authorizationModel);
      const limit = principalDirectoryLimit(query.limit);
      const [storedGroups, summary] = await Promise.all([
        repository.listGroupDirectory(actorScope, {
          cursorName: query.cursorName,
          cursorGroupId: query.cursorGroupId,
          limit: limit + 1
        }),
        repository.countGroupsByStatus(actorScope)
      ]);
      const truncated = storedGroups.length > limit;
      const pageGroups = storedGroups.slice(0, limit);
      const last = pageGroups.at(-1);
      return {
        ok: true,
        items: pageGroups.map(publicGroup),
        summary,
        page: {
          limit,
          nextCursor: truncated && last
            ? { name: last.name, groupId: last.groupId }
            : null
        }
      };
    },
    createGroup: async (request, actor) => {
      const groups = await listPlatformAuthUserGroups(repository, actor);
      const authorizationModel = await requireAuthorizationModel();
      assertPlatformPermission(actor, PLATFORM_PERMISSION_AUTH_USERS_MANAGE, "group management permission is required", groups, authorizationModel);
      assertGrantableAuthGrants(actor, groups, authorizationModel, request);
      assertNoHighRiskGrantsAtCreation(request, groups, authorizationModel);
      const group = createStoredPlatformAuthGroup(request, { actor });
      await repository.commitGroupLifecycle(group, "create", {
          eventType: "auth.group_created",
          actorUserId: actor.userId,
          payload: { name: group.name, roles: group.roles, permissions: group.permissions }
      });
      return { ok: true, group: publicGroup(group) };
    },
    updateGroup: async (groupId, request, actor) => {
      const actorScope = userTenantScope(actor);
      const groups = await listPlatformAuthUserGroups(repository, actor);
      const authorizationModel = await requireAuthorizationModel();
      assertPlatformPermission(actor, PLATFORM_PERMISSION_AUTH_USERS_MANAGE, "group management permission is required", groups, authorizationModel);
      const existing = await repository.getGroup(groupId, actorScope);
      if (!existing) throw new PlatformAuthError("group not found", 404);
      const expectedUpdatedAt = requiredExpectedUpdatedAt(request.expectedUpdatedAt, "group");
      if (existing.updatedAt !== expectedUpdatedAt) {
        throw new PlatformAuthError("group changed since it was loaded; refresh before saving", 409);
      }
      assertGrantableAuthGrants(actor, groups, authorizationModel, request, existing);
      const statusValue = request.status ?? existing.status;
      const description = request.description === undefined
        ? existing.description
        : normalizeGroupDescription(request.description);
      const updated: PlatformAuthStoredGroup = {
        ...existing,
        displayName: request.displayName === undefined ? existing.displayName : validateDisplayName(request.displayName, existing.name),
        ...(description ? { description } : { description: undefined }),
        status: statusValue,
        roles: request.roles === undefined ? existing.roles : normalizeList(request.roles),
        permissions: request.permissions === undefined ? existing.permissions : normalizeList(request.permissions),
        organizationIds: request.organizationIds === undefined ? existing.organizationIds : normalizeList(request.organizationIds),
        markingIds: request.markingIds === undefined ? existing.markingIds : normalizeList(request.markingIds),
        classificationIds: request.classificationIds === undefined ? existing.classificationIds : normalizeList(request.classificationIds),
        attributes: normalizePrincipalAttributes(request.attributes, existing.attributes),
        updatedAt: nextUpdatedAt(existing.updatedAt),
        disabledAt: statusValue === "disabled" ? existing.disabledAt ?? nowIso() : undefined
      };
      const nextGroups = groups.map((group) => group.groupId === updated.groupId ? updated : group);
      if (!hasPlatformPermission(actor, PLATFORM_PERMISSION_AUTH_USERS_MANAGE, nextGroups, authorizationModel)) {
        throw new PlatformAuthError("cannot remove your own user management access", 409);
      }
      const approvalConsumption = await requireApprovedHighRiskGrantChange({
        targetKind: "group",
        targetId: updated.groupId,
        expectedUpdatedAt,
        approvalId: request.approvalId,
        existing,
        desired: updated,
        groups,
        model: authorizationModel,
        actor,
        tenant: actorScope,
        approvals: grantApprovals
      });
      await repository.commitGroupLifecycle(updated, "update", {
          eventType: "auth.group_updated",
          actorUserId: actor.userId,
          payload: { status: updated.status, roles: updated.roles, permissions: updated.permissions }
      }, expectedUpdatedAt);
      await approvalConsumption?.complete();
      return { ok: true, group: publicGroup(updated) };
    },
    deleteGroup: async (groupId, request, actor) => {
      const actorScope = userTenantScope(actor);
      const groups = await listPlatformAuthUserGroups(repository, actor);
      const authorizationModel = await requireAuthorizationModel();
      assertPlatformPermission(actor, PLATFORM_PERMISSION_AUTH_USERS_MANAGE, "group management permission is required", groups, authorizationModel);
      const existing = await repository.getGroup(groupId, actorScope);
      if (!existing) throw new PlatformAuthError("group not found", 404);
      const expectedUpdatedAt = requiredExpectedUpdatedAt(request.expectedUpdatedAt, "group");
      if (existing.updatedAt !== expectedUpdatedAt) {
        throw new PlatformAuthError("group changed since it was loaded; refresh before saving", 409);
      }
      const userCount = await repository.countUsersByGroup(existing.groupId, actorScope);
      if (userCount) {
        throw new PlatformAuthError("group still has users", 409);
      }
      const nextGroups = groups.filter((group) => group.groupId !== existing.groupId);
      if (!hasPlatformPermission(actor, PLATFORM_PERMISSION_AUTH_USERS_MANAGE, nextGroups, authorizationModel)) {
        throw new PlatformAuthError("cannot remove your own user management access", 409);
      }
      await assertPrincipalNotReferencedByObjectSecurity(objectSecurityReferenceUsage, {
        userIds: [],
        groupIds: [existing.groupId, existing.name],
        roleIds: [],
        permissionIds: []
      }, actorScope, "group");
      await repository.commitGroupLifecycle(existing, "delete", {
          eventType: "auth.group_deleted",
          actorUserId: actor.userId,
          payload: {
            name: existing.name,
            roles: existing.roles,
            permissions: existing.permissions
          }
      }, expectedUpdatedAt);
      return { ok: true, groupId: existing.groupId, userCount };
    }
  };
}
