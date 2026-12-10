import { createHash, randomBytes } from "node:crypto";
import {
  createInMemoryPlatformRateLimitService,
  type PlatformRateLimitService
} from "../../../core/limits/platform_rate_limit.js";
import { loginRequestTenantScope } from "../login/platform_auth_service_external_login.js";
import {
  defaultPlatformAuthIdentitySource,
  nextUpdatedAt,
  nowIso,
  PASSWORD_ALGORITHM,
  PlatformAuthError,
  type PlatformAuthService,
  type PlatformAuthStoredPasswordRecoveryCode
} from "../model/platform_auth_model.js";
import type { PlatformAuthRepository } from "../repositories/platform_auth_repository.js";
import { userTenantScope } from "../service/platform_auth_service_helpers.js";
import { constantTimeStringEqual } from "../sessions/platform_auth_session_model.js";
import {
  clearLoginFailures,
  consumeLoginAttempt,
  loginIdentifier,
  loginThrottleKeys,
  requireStoredActor,
  withoutPasswordRisk
} from "../sessions/platform_auth_service_session_helpers.js";
import { hashPlatformAuthPassword, verifyPlatformAuthPassword } from "./platform_auth_password.js";

function recoveryCodeDigest(userId: string, code: string): string {
  return createHash("sha256").update("foundry-password-recovery-code-v1\0").update(userId).update("\0").update(code).digest("hex");
}

export function issuePlatformAuthRecoveryCode(userId: string, issuedAt = nowIso()): {
  code: string;
  stored: PlatformAuthStoredPasswordRecoveryCode;
} {
  const raw = randomBytes(16).toString("hex");
  const code = [raw.slice(0, 8), raw.slice(8, 16), raw.slice(16, 24), raw.slice(24)].join("-");
  return { code, stored: { digest: recoveryCodeDigest(userId, raw), issuedAt } };
}

export function createPlatformAuthRecoveryOperations({
  repository, rateLimits
}: {
  repository: PlatformAuthRepository;
  rateLimits?: PlatformRateLimitService;
}): Pick<PlatformAuthService, "passwordRecoveryQuestion" | "rotatePasswordRecoveryCode" | "resetPasswordWithRecovery"> {
  const fallbackRateLimits = createInMemoryPlatformRateLimitService();

  return {
    passwordRecoveryQuestion: async () => {
      throw new PlatformAuthError("security question recovery has been retired; use a recovery code", 410);
    },
    rotatePasswordRecoveryCode: async (session, request, context) => {
      if (!session.authenticated || session.principal?.source !== "verified_session" || !session.session?.sessionId) {
        throw new PlatformAuthError("a verified personal session is required", 401);
      }
      const user = await requireStoredActor(repository, session.user);
      const scope = userTenantScope(user);
      const source = await repository.getIdentitySource(user.realmId, scope) ?? defaultPlatformAuthIdentitySource();
      if (source.authenticationMode !== "local_password" || source.type !== "internal" || source.status !== "active" || !source.loginEnabled) {
        throw new PlatformAuthError("manage this account through your organization sign-in provider", 409);
      }
      const hasFactor = user.mfa.totpEnabled || user.mfa.totp?.enabled || user.mfa.webauthn?.credentials.length;
      if (hasFactor && session.session.assurance !== "multi_factor" && session.session.assurance !== "phishing_resistant") {
        throw new PlatformAuthError("sign in with your authenticator or passkey to generate a recovery code", 403);
      }
      const throttleKeys = loginThrottleKeys("recovery-enrollment:" + user.userId, scope, context);
      await consumeLoginAttempt(rateLimits, fallbackRateLimits, throttleKeys);
      if (!(await verifyPlatformAuthPassword(request.currentPassword, user.passwordHash))) {
        throw new PlatformAuthError("current password is invalid", 401);
      }
      const updatedAt = nextUpdatedAt(user.updatedAt);
      const { code, stored } = issuePlatformAuthRecoveryCode(user.userId, updatedAt);
      const { passwordRecovery: _legacy, ...updated } = user;
      await repository.commitUserSecurityMutation({ ...updated, passwordRecoveryCode: stored, updatedAt }, undefined, {
        eventType: "auth.password_recovery_code_rotated",
        sessionId: session.session.sessionId,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent
      }, user.updatedAt);
      await clearLoginFailures(rateLimits, fallbackRateLimits, throttleKeys);
      return { ok: true, recoveryCode: code };
    },
    resetPasswordWithRecovery: async (request, context) => {
      const login = loginIdentifier(request);
      if (!login) throw new PlatformAuthError("username/email is required", 400);
      const scope = loginRequestTenantScope(request);
      const throttleKeys = loginThrottleKeys("recovery-reset:" + login, scope, context);
      await consumeLoginAttempt(rateLimits, fallbackRateLimits, throttleKeys);
      const rawCode = request.recoveryCode?.replace(/[\s-]/gu, "").toLowerCase() ?? "";
      const user = await repository.findUser(login, scope);
      const invalidCode = () => new PlatformAuthError("account or recovery code is invalid", 401);
      if (!user || user.status !== "active" || !user.passwordRecoveryCode) throw invalidCode();
      if (!/^[0-9a-f]{32}$/u.test(rawCode)
        || !constantTimeStringEqual(recoveryCodeDigest(user.userId, rawCode), user.passwordRecoveryCode.digest)) {
        throw invalidCode();
      }
      const source = await repository.getIdentitySource(user.realmId, scope) ?? defaultPlatformAuthIdentitySource();
      if (source.authenticationMode !== "local_password" || source.type !== "internal" || source.status !== "active" || !source.loginEnabled) {
        throw invalidCode();
      }
      const updatedAt = nextUpdatedAt(user.updatedAt);
      const { passwordRecovery: _legacy, passwordRecoveryCode: _consumed, ...remaining } = withoutPasswordRisk(user);
      const revokedSessions = await repository.commitUserSecurityMutation({
        ...remaining,
        passwordHash: await hashPlatformAuthPassword(request.newPassword ?? ""),
        passwordAlgorithm: PASSWORD_ALGORITHM,
        passwordUpdatedAt: updatedAt,
        updatedAt
      }, { reason: "password_recovered" }, {
        eventType: "auth.password_reset",
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
        payload: { method: "recovery_code" }
      }, user.updatedAt);
      await clearLoginFailures(rateLimits, fallbackRateLimits, throttleKeys);
      return { ok: true, revokedSessions };
    }
  };
}
