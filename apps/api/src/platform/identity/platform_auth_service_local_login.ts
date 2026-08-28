import { createHash } from "node:crypto";
import {
  createInMemoryPlatformRateLimitService,
  type PlatformRateLimitService
} from "../../core/limits/platform_rate_limit.js";
import {
  PLATFORM_AUTH_PASSWORD_RECOVERY_QUESTION_IDS,
  type PlatformAuthPasswordRecoveryQuestionId
} from "#shared/identity";
import {
  defaultPlatformAuthIdentitySource,
  normalizePasswordRecoveryAnswer,
  nowIso,
  PASSWORD_ALGORITHM,
  PlatformAuthError,
  publicUser,
  type PlatformAuthService,
  type PlatformAuthStoredUser
} from "./platform_auth_model.js";
import {
  hashPlatformAuthPassword,
  verifyPlatformAuthPassword,
  verifyPlatformAuthRecoveryAnswer
} from "./platform_auth_password.js";
import type { PlatformAuthRepository } from "./platform_auth_repository.js";
import {
  clearLoginFailures,
  consumeLoginAttempt,
  devAdminBypassUser,
  loginIdentifier,
  loginThrottleKeys,
  userWithCurrentPasswordRisk,
  withoutPasswordRisk
} from "./platform_auth_service_session_helpers.js";
import { loginRequestTenantScope } from "./platform_auth_service_external_login.js";
import { preparePlatformAuthSessionForUser } from "./platform_auth_service_sessions.js";
import { matchingTotpCounter } from "./platform_auth_totp.js";

type PlatformAuthLocalLoginOperations = Pick<
  PlatformAuthService,
  "login" | "passwordRecoveryQuestion" | "resetPasswordWithRecovery"
>;

function decoyPasswordRecoveryQuestion(login: string): PlatformAuthPasswordRecoveryQuestionId {
  const digest = createHash("sha256").update(`password-recovery:${login}`).digest();
  return PLATFORM_AUTH_PASSWORD_RECOVERY_QUESTION_IDS[digest[0]! % PLATFORM_AUTH_PASSWORD_RECOVERY_QUESTION_IDS.length];
}

export function createPlatformAuthLocalLoginOperations({
  repository,
  sessionSecret,
  rateLimits
}: {
  repository: PlatformAuthRepository;
  sessionSecret: string;
  rateLimits?: PlatformRateLimitService;
}): PlatformAuthLocalLoginOperations {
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
      let authenticatedUser = user;
      if (user.mfa?.totp?.enabled) {
        const counter = matchingTotpCounter(user.mfa.totp.secret ?? "", request.totpCode);
        if (counter === null || counter <= (user.mfa.totp.lastUsedCounter ?? -1)) {
          return rejectLogin({
            eventType: "auth.login_failed",
            userId: user.userId,
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
            payload: { reason: counter === null ? "totp_invalid" : "totp_replayed" }
          }, new PlatformAuthError("multi-factor authentication code is required", 401));
        }
        authenticatedUser = {
          ...user,
          mfa: {
            ...user.mfa,
            totp: { ...user.mfa.totp, lastUsedCounter: counter, updatedAt: nowIso() }
          },
          updatedAt: nowIso()
        };
      }
      await clearLoginFailures(rateLimits, fallbackRateLimits, throttleKeys);
      const loginUser = userWithCurrentPasswordRisk(authenticatedUser, request.password);
      return commitLocalLogin(loginUser, "update", context, undefined, user.mfa?.totp?.enabled ? user.updatedAt : undefined);
    },
    passwordRecoveryQuestion: async (request, context) => {
      const login = loginIdentifier(request);
      if (!login) throw new PlatformAuthError("username/email is required", 400);
      const loginScope = loginRequestTenantScope(request);
      const throttleKeys = loginThrottleKeys(`recovery:${login}`, loginScope, context);
      await consumeLoginAttempt(rateLimits, fallbackRateLimits, throttleKeys);
      const user = await repository.findUser(login, loginScope);
      if (user?.status === "active" && user.passwordRecovery?.question) {
        const source = await repository.getIdentitySource(user.realmId, loginScope) ?? defaultPlatformAuthIdentitySource();
        if (source.authenticationMode !== "local_password" || source.type !== "internal" || source.status !== "active" || !source.loginEnabled) {
          throw new PlatformAuthError("use your organization single sign-on", 409);
        }
        return { ok: true, identifier: login, question: user.passwordRecovery.question };
      }
      // Anti-enumeration: unknown, disabled, and recovery-unconfigured accounts
      // receive a deterministic decoy challenge instead of a distinguishable
      // error; the reset step rejects them with the same generic invalid-answer
      // failure as a wrong answer for a real account.
      return { ok: true, identifier: login, question: decoyPasswordRecoveryQuestion(login) };
    },
    resetPasswordWithRecovery: async (request, context) => {
      const login = loginIdentifier(request);
      if (!login) throw new PlatformAuthError("username/email is required", 400);
      const answer = normalizePasswordRecoveryAnswer(request.answer ?? "");
      if (!answer) throw new PlatformAuthError("password recovery answer is required", 400);
      const loginScope = loginRequestTenantScope(request);
      const throttleKeys = loginThrottleKeys(`recovery:${login}`, loginScope, context);
      await consumeLoginAttempt(rateLimits, fallbackRateLimits, throttleKeys);
      const existing = await repository.findUser(login, loginScope);
      if (!existing || existing.status !== "active" || !existing.passwordRecovery?.answerHash) {
        throw new PlatformAuthError("password recovery answer is invalid", 401);
      }
      const source = await repository.getIdentitySource(existing.realmId, loginScope) ?? defaultPlatformAuthIdentitySource();
      if (source.authenticationMode !== "local_password" || source.type !== "internal" || source.status !== "active" || !source.loginEnabled) {
        throw new PlatformAuthError("use your organization single sign-on", 409);
      }
      if (!(await verifyPlatformAuthRecoveryAnswer(answer, existing.passwordRecovery.answerHash))) {
        return rejectLogin({
          eventType: "auth.password_recovery_failed",
          userId: existing.userId,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent
        }, new PlatformAuthError("password recovery answer is invalid", 401));
      }
      const now = nowIso();
      const updated: PlatformAuthStoredUser = {
        ...withoutPasswordRisk(existing),
        passwordHash: await hashPlatformAuthPassword(request.newPassword ?? ""),
        passwordAlgorithm: PASSWORD_ALGORITHM,
        passwordUpdatedAt: now,
        updatedAt: now
      };
      const revokedSessions = await repository.commitUserSecurityMutation(updated, {
        reason: "password_recovered"
      }, {
        eventType: "auth.password_reset",
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
        payload: { method: "recovery_question" }
      });
      await clearLoginFailures(rateLimits, fallbackRateLimits, throttleKeys);
      return { ok: true, revokedSessions };
    }
  };
}
