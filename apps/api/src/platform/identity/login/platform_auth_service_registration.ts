import {
  createInMemoryPlatformRateLimitService,
  type PlatformRateLimitService
} from "../../../core/limits/platform_rate_limit.js";
import {
  PlatformAuthError,
  publicUser,
  type PlatformAuthRequestContext,
  type PlatformAuthService
} from "../model/platform_auth_model.js";
import type { PlatformAuthRepository } from "../repositories/platform_auth_repository.js";
import { createStoredPlatformAuthUser } from "../service/platform_auth_service_helpers.js";
import { preparePlatformAuthSessionForUser } from "../sessions/platform_auth_service_sessions.js";
import { platformSystemTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { issuePlatformAuthRecoveryCode } from "../credentials/platform_auth_service_recovery.js";
import { buildProjectRecord } from "../../projects/model/platform_project_model.js";

type PlatformAuthRegistrationOperations = Pick<PlatformAuthService, "bootstrap" | "register">;

const PUBLIC_REGISTRATION_LIMIT = 5;
const PUBLIC_REGISTRATION_WINDOW_SECONDS = 15 * 60;

export function createPlatformAuthRegistrationOperations({
  repository,
  sessionSecret,
  rateLimits
}: {
  repository: PlatformAuthRepository;
  sessionSecret: string;
  rateLimits?: PlatformRateLimitService;
}): PlatformAuthRegistrationOperations {
  const fallbackRateLimits = createInMemoryPlatformRateLimitService();

  async function consumeRegistrationLimit(
    context: PlatformAuthRequestContext,
    username: string | undefined,
    email: string | undefined
  ): Promise<void> {
    const identifiers = [
      context.ipAddress ? `ip:${context.ipAddress}` : "ip:unknown",
      username?.trim().toLowerCase() ? `username:${username.trim().toLowerCase()}` : undefined,
      email?.trim().toLowerCase() ? `email:${email.trim().toLowerCase()}` : undefined
    ].filter((value): value is string => Boolean(value));
    for (const identifier of identifiers) {
      let decision;
      try {
        decision = await (rateLimits ?? fallbackRateLimits).consume(
          `auth-registration:${identifier}`,
          { limit: PUBLIC_REGISTRATION_LIMIT, windowSeconds: PUBLIC_REGISTRATION_WINDOW_SECONDS }
        );
      } catch {
        decision = await fallbackRateLimits.consume(
          `auth-registration:${identifier}`,
          { limit: PUBLIC_REGISTRATION_LIMIT, windowSeconds: PUBLIC_REGISTRATION_WINDOW_SECONDS }
        );
      }
      if (!decision.allowed) throw new PlatformAuthError("too many registration attempts; try again later", 429);
    }
  }

  async function commitAccount(
    operation: "bootstrap" | "registration",
    user: Awaited<ReturnType<typeof createStoredPlatformAuthUser>>,
    context: PlatformAuthRequestContext
  ) {
    const preparedLogin = await preparePlatformAuthSessionForUser(repository, sessionSecret, user, context);
    const persistedUser = {
      ...user,
      lastLoginAt: preparedLogin.session.issuedAt,
      updatedAt: preparedLogin.session.issuedAt
    };
    const starterProject = operation === "registration"
      ? {
          ...buildProjectRecord({ name: "My project", actor: user.userId }),
          projectId: `project-starter-${user.userId}`
        }
      : undefined;
    await repository.commitProvisionedLogin({
      user: persistedUser,
      userOperation: "create",
      createdGroups: [],
      session: preparedLogin.session,
      requireNoExistingUsers: operation === "bootstrap",
      ...(starterProject ? { starterProject, publicRegistration: true } : {}),
      events: [
        {
          eventType: "auth.login",
          userId: user.userId,
          sessionId: preparedLogin.session.sessionId,
          organizationId: user.organizationId,
          spaceId: user.defaultSpaceId,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent
        },
        {
          eventType: operation === "bootstrap" ? "auth.bootstrap" : "auth.user_registered",
          userId: user.userId,
          organizationId: user.organizationId,
          spaceId: user.defaultSpaceId,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
          ...(operation === "registration" ? {
            payload: {
              audience: "public",
              emailConfigured: Boolean(user.email),
              recoveryCodeConfigured: Boolean(user.passwordRecoveryCode)
            }
          } : {})
        }
      ]
    });
    return { ...preparedLogin.response, user: publicUser(persistedUser) };
  }

  return {
    bootstrap: async (request, context) => {
      if (await repository.countUsers(platformSystemTenantScope())) {
        throw new PlatformAuthError("bootstrap is only allowed before the first user exists", 409);
      }
      const user = await createStoredPlatformAuthUser({
        username: request.username,
        email: request.email,
        displayName: request.displayName,
        password: request.password
      }, { admin: true });
      return commitAccount("bootstrap", user, context);
    },
    register: async (request, context) => {
      if (!(await repository.countUsers(platformSystemTenantScope()))) {
        throw new PlatformAuthError("create the first administrator before opening public registration", 409);
      }
      await consumeRegistrationLimit(context, request.username, request.email);
      if (!request.email?.trim()) throw new PlatformAuthError("email is required for public registration", 400);
      const user = await createStoredPlatformAuthUser({
        username: request.username,
        email: request.email,
        displayName: request.displayName,
        password: request.password,
        locale: request.locale,
        realmId: "accounts",
        roles: ["account-user"],
        attributes: {
          audience: "public",
          selfRegistered: true
        }
      }, { admin: false });
      const registrationGroupId = process.env.PLATFORM_AUTH_PUBLIC_REGISTRATION_GROUP_ID?.trim();
      if (registrationGroupId) {
        const group = await repository.getGroup(registrationGroupId, {
          organizationId: user.organizationId!, spaceId: user.defaultSpaceId!
        });
        // Default onboarding groups may carry project ACL membership, never platform grants.
        if (!group || group.groupId !== registrationGroupId || group.status !== "active"
          || group.roles.length || group.permissions.length || group.organizationIds?.length
          || group.markingIds?.length || group.classificationIds?.length || Object.keys(group.attributes ?? {}).length) {
          throw new PlatformAuthError("public registration group is unavailable or has platform privileges", 503);
        }
        user.groups = [group.groupId];
      }
      const { code, stored } = issuePlatformAuthRecoveryCode(user.userId);
      const login = await commitAccount("registration", { ...user, passwordRecoveryCode: stored }, context);
      return { ...login, recoveryCode: code };
    }
  };
}
