import {
  headerText,
  requestIp
} from "../sessions/platform_auth_session_model.js";
import {
  assertActiveUser,
  assertPlatformPermission,
  nowIso,
  PASSWORD_ALGORITHM,
  nextUpdatedAt,
  PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
  PlatformAuthError,
  publicUser,
  requiredExpectedUpdatedAt,
  type PlatformAuthAuthorizationModelResponse,
  type PlatformAuthService,
  type PlatformAuthStoredUser
} from "../model/platform_auth_model.js";
import {
  hashPlatformAuthPassword,
  verifyPlatformAuthPassword
} from "./platform_auth_password.js";
import type { PlatformAuthRepository } from "../repositories/platform_auth_repository.js";
import {
  listPlatformAuthUserGroups,
  resolvePlatformAuthRequest,
  userTenantScope
} from "../service/platform_auth_service_helpers.js";
import { withoutPasswordRisk } from "../sessions/platform_auth_service_session_helpers.js";

type PlatformAuthPasswordOperationName = "changePassword" | "resetUserPassword";

export type PlatformAuthPasswordOperations = Pick<
  PlatformAuthService,
  PlatformAuthPasswordOperationName
>;

export function createPlatformAuthPasswordOperations(options: {
  repository: PlatformAuthRepository;
  sessionSecret: string;
  requireAuthorizationModel: () => Promise<PlatformAuthAuthorizationModelResponse>;
}): PlatformAuthPasswordOperations {
  const { repository, sessionSecret, requireAuthorizationModel } = options;

  return {
    changePassword: async (request, body) => {
      const resolution = await resolvePlatformAuthRequest(repository, sessionSecret, request);
      if (!resolution.user) throw new PlatformAuthError("authentication required", 401);
      const userScope = userTenantScope(resolution.user);
      const existing = await repository.getUser(resolution.user.userId, userScope);
      assertActiveUser(existing);
      if (!body.currentPassword || !(await verifyPlatformAuthPassword(body.currentPassword, existing.passwordHash))) {
        throw new PlatformAuthError("current password is invalid", 401);
      }
      const updated: PlatformAuthStoredUser = {
        ...withoutPasswordRisk(existing),
        passwordHash: await hashPlatformAuthPassword(body.newPassword ?? ""),
        passwordAlgorithm: PASSWORD_ALGORITHM,
        passwordUpdatedAt: nowIso(),
        updatedAt: nextUpdatedAt(existing.updatedAt)
      };
      await repository.commitUserSecurityMutation(updated, {
        reason: "password_changed",
        exceptSessionId: resolution.session?.sessionId,
      }, {
        eventType: "auth.password_changed",
        sessionId: resolution.session?.sessionId,
        ipAddress: requestIp(request),
        userAgent: headerText(request, "user-agent")
      }, existing.updatedAt);
      return { ok: true };
    },
    resetUserPassword: async (userId, body, actor) => {
      const actorScope = userTenantScope(actor);
      const groups = await listPlatformAuthUserGroups(repository, actor);
      const authorizationModel = await requireAuthorizationModel();
      assertPlatformPermission(actor, PLATFORM_PERMISSION_AUTH_USERS_MANAGE, "user management permission is required", groups, authorizationModel);
      if (userId === actor.userId) {
        throw new PlatformAuthError("use change-password for your own account", 409);
      }
      const existing = await repository.getUser(userId, actorScope);
      if (!existing) throw new PlatformAuthError("user not found", 404);
      const expectedUpdatedAt = requiredExpectedUpdatedAt(body.expectedUpdatedAt, "user");
      if (existing.updatedAt !== expectedUpdatedAt) {
        throw new PlatformAuthError("user changed since it was loaded; refresh before saving", 409);
      }
      const updated: PlatformAuthStoredUser = {
        ...withoutPasswordRisk(existing),
        passwordHash: await hashPlatformAuthPassword(body.newPassword ?? ""),
        passwordAlgorithm: PASSWORD_ALGORITHM,
        passwordUpdatedAt: nowIso(),
        updatedAt: nextUpdatedAt(existing.updatedAt)
      };
      const revokedSessions = await repository.commitUserSecurityMutation(updated, {
        reason: "password_reset"
      }, {
        eventType: "auth.password_reset",
        actorUserId: actor.userId
      }, expectedUpdatedAt);
      return { ok: true, user: publicUser(updated), revokedSessions };
    }
  };
}
