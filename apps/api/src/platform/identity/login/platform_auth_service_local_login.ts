import {
  createInMemoryPlatformRateLimitService,
  type PlatformRateLimitService
} from "../../../core/limits/platform_rate_limit.js";
import {
  defaultPlatformAuthIdentitySource,
  nextUpdatedAt,
  PASSWORD_ALGORITHM,
  PlatformAuthError,
  publicUser,
  type PlatformAuthService,
  type PlatformAuthStoredUser
} from "../model/platform_auth_model.js";
import {
  hashPlatformAuthPassword,
  platformAuthPasswordNeedsRehash,
  verifyPlatformAuthPassword
} from "../credentials/platform_auth_password.js";
import type { PlatformAuthRepository } from "../repositories/platform_auth_repository.js";
import {
  clearLoginFailures,
  consumeLoginAttempt,
  devAdminBypassUser,
  loginIdentifier,
  loginThrottleKeys,
  userWithCurrentPasswordRisk
} from "../sessions/platform_auth_service_session_helpers.js";
import { loginRequestTenantScope } from "./platform_auth_service_external_login.js";
import { preparePlatformAuthSessionForUser } from "../sessions/platform_auth_service_sessions.js";
import { matchingTotpCounter } from "../credentials/platform_auth_totp.js";
import {
  encryptPlatformAuthTotpSecret,
  protectPlatformAuthTotpState,
  readPlatformAuthTotpSecret
} from "../credentials/platform_auth_totp_protection.js";

export function createPlatformAuthLocalLoginOperations({
  repository,
  sessionSecret,
  rateLimits
}: {
  repository: PlatformAuthRepository;
  sessionSecret: string;
  rateLimits?: PlatformRateLimitService;
}): Pick<PlatformAuthService, "login"> {
  const fallbackRateLimits = createInMemoryPlatformRateLimitService();

  async function commitLocalLogin(
    user: PlatformAuthStoredUser,
    userOperation: "create" | "update",
    context: Parameters<PlatformAuthService["login"]>[1],
    lifecycleEventType?: "auth.dev_admin_bypass_created" | "auth.dev_admin_bypass_login",
    expectedUserUpdatedAt?: string
  ) {
    const totpEnabled = user.mfa?.totp?.enabled === true;
    const prepared = await preparePlatformAuthSessionForUser(repository, sessionSecret, user, context, [], {
      methods: totpEnabled ? ["password", "totp"] : ["password"],
      assurance: totpEnabled ? "multi_factor" : "single_factor",
      mfaEnrollmentRequired: !totpEnabled
    });
    const committedUser = {
      ...user,
      lastLoginAt: !user.lastLoginAt || Date.parse(prepared.session.issuedAt) > Date.parse(user.lastLoginAt)
        ? prepared.session.issuedAt
        : user.lastLoginAt
    };
    await repository.commitProvisionedLogin({
      user: committedUser,
      userOperation,
      createdGroups: [],
      session: prepared.session,
      events: [
        {
          eventType: "auth.login",
          userId: user.userId,
          sessionId: prepared.session.sessionId,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent
        },
        ...(lifecycleEventType ? [{
          eventType: lifecycleEventType,
          userId: user.userId,
          sessionId: prepared.session.sessionId,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent
        }] : [])
      ],
      ...(expectedUserUpdatedAt ? { expectedUserUpdatedAt } : {})
    });
    return { ...prepared.response, user: publicUser(committedUser) };
  }

  async function rejectLogin(
    event: Parameters<PlatformAuthRepository["appendEvent"]>[0],
    error: PlatformAuthError
  ): Promise<never> {
    try {
      await repository.appendEvent(event);
    } catch {
      // Authentication rejection and throttling must remain available when audit storage is unavailable.
    }
    throw error;
  }

  return {
    login: async (request, context) => {
      const login = loginIdentifier(request);
      if (!login || !request.password) throw new PlatformAuthError("username/email and password are required", 400);
      const loginScope = loginRequestTenantScope(request);
      const throttleKeys = loginThrottleKeys(login, loginScope, context);
      await consumeLoginAttempt(rateLimits, fallbackRateLimits, throttleKeys);
      // The dev-admin bypass must stay behind the shared login throttle so it
      // cannot be used for unlimited password guessing.
      const devAdmin = await devAdminBypassUser(repository, login, request.password, loginScope);
      if (devAdmin) return commitLocalLogin(devAdmin.user, devAdmin.userOperation, context, devAdmin.eventType);
      const user = await repository.findUser(login, loginScope);
      if (!user || user.status !== "active") {
        throw new PlatformAuthError("invalid username or password", 401);
      }
      const source = await repository.getIdentitySource(user.realmId, loginScope) ?? defaultPlatformAuthIdentitySource();
      if (source.authenticationMode !== "local_password" || source.type !== "internal" || source.status !== "active" || !source.loginEnabled) {
        return rejectLogin({
          eventType: "auth.login_failed",
          userId: user.userId,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
          payload: {
            reason: "local_password_not_available",
            realmId: source.realmId,
            identitySource: source.sourceId
          }
        }, new PlatformAuthError("use your organization single sign-on", 409));
      }
      if (!(await verifyPlatformAuthPassword(request.password, user.passwordHash))) {
        return rejectLogin({
          eventType: "auth.login_failed",
          userId: user.userId,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent
        }, new PlatformAuthError("invalid username or password", 401));
      }
      const totp = user.mfa.totp;
      let verifiedTotp: { secret: string; counter: number } | undefined;
      if (totp?.enabled || user.mfa.totpEnabled) {
        const secret = readPlatformAuthTotpSecret(user, "active", sessionSecret);
        const counter = secret ? matchingTotpCounter(secret, request.totpCode) : null;
        if (!secret || counter === null || counter <= (totp?.lastUsedCounter ?? -1)) {
          return rejectLogin({
            eventType: "auth.login_failed",
            userId: user.userId,
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
            payload: { reason: counter === null ? "totp_invalid" : "totp_replayed" }
          }, new PlatformAuthError("multi-factor authentication code is required", 401, { code: "AUTH_TOTP_REQUIRED" }));
        }
        verifiedTotp = { secret, counter };
      }
      const updatedAt = nextUpdatedAt(user.updatedAt);
      let loginUser = userWithCurrentPasswordRisk(user, request.password);
      if (totp && (verifiedTotp || totp.secret || totp.pendingSecret)) {
        const protectedState = protectPlatformAuthTotpState(user.userId, {
          ...totp,
          ...(verifiedTotp ? {
            encryptedSecret: encryptPlatformAuthTotpSecret(user.userId, "active", verifiedTotp.secret, sessionSecret),
            lastUsedCounter: verifiedTotp.counter,
            updatedAt
          } : {})
        }, sessionSecret);
        loginUser = {
          ...loginUser,
          mfa: {
            ...user.mfa,
            totp: protectedState
          }
        };
      }
      if (platformAuthPasswordNeedsRehash(user.passwordHash)) {
        loginUser = {
          ...loginUser,
          passwordHash: await hashPlatformAuthPassword(request.password, { allowWeak: true }),
          passwordAlgorithm: PASSWORD_ALGORITHM
        };
      }
      if (loginUser !== user) loginUser = { ...loginUser, updatedAt };
      const result = await commitLocalLogin(loginUser, "update", context, undefined, user.updatedAt);
      await clearLoginFailures(rateLimits, fallbackRateLimits, throttleKeys);
      return result;
    }
  };
}
