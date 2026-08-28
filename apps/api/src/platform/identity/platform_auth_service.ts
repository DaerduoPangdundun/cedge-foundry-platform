import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse
} from "@simplewebauthn/server";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformRateLimitService } from "../../core/limits/platform_rate_limit.js";
import { isPublicPlatformMapRoute } from "../maps/platform_map_public_routes.js";
import { configurePlatformAuthSessionSecret } from "./platform_auth_session_model.js";
import { createPlatformAuthExternalFetch } from "./platform_auth_external_http.js";
import {
  PlatformAuthError,
  principalForUser,
  publicGroup,
  publicUser,
  type PlatformAuthService,
  type PlatformAuthStoredIdentitySource
} from "./platform_auth_model.js";
import {
  createPlatformAuthRepository,
  type PlatformAuthRepository
} from "./platform_auth_repository.js";
import { createPlatformAuthSessionOperations } from "./platform_auth_service_sessions.js";

import { validateSamlLoginResponse } from "./platform_auth_service_external_login.js";
import { createPlatformAuthServiceAccountOperations } from "./platform_auth_service_service_accounts.js";
import {
  createPlatformAuthPrincipalOperations
} from "./platform_auth_service_principals.js";
import type { PlatformObjectSecurityReferenceUsageResolver } from "./platform_auth_object_security_lifecycle.js";
import { createPlatformAuthPasswordOperations } from "./platform_auth_service_passwords.js";
import {
  createPlatformAuthMfaOperations,
  type PlatformWebAuthnAdapters
} from "./platform_auth_service_mfa.js";
import { createPlatformAuthIdentitySourceOperations } from "./platform_auth_service_identity_source_operations.js";
import { createPlatformAuthRegistrationOperations } from "./platform_auth_service_registration.js";
import { createPlatformAuthExternalLoginOperations } from "./platform_auth_service_external_login_operations.js";
import { createPlatformAuthLocalLoginOperations } from "./platform_auth_service_local_login.js";
import { createPlatformAuthAccessOperations } from "./platform_auth_service_access.js";
import { createPlatformAuthInitializationOperations } from "./platform_auth_service_initialization.js";
import type { PlatformAuthGrantApprovalResolver } from "./platform_auth_grant_approval.js";

export { platformAuthRequestContext } from "./platform_auth_service_session_helpers.js";

export interface PlatformAuthServiceOptions {
  repository?: PlatformAuthRepository;
  fetch?: typeof fetch;
  rateLimits?: PlatformRateLimitService;
  objectSecurityReferenceUsage?: PlatformObjectSecurityReferenceUsageResolver;
  grantApprovals?: PlatformAuthGrantApprovalResolver;
  webauthn?: Partial<PlatformWebAuthnAdapters>;
  samlResponseValidator?: (
    source: PlatformAuthStoredIdentitySource,
    request: { samlResponse?: string; relayState?: string; state?: string },
    callbackUrl: string
  ) => Promise<Record<string, unknown>>;
}

export function createPlatformAuthService(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  options: PlatformAuthServiceOptions = {}
): PlatformAuthService {
  const secret = configurePlatformAuthSessionSecret();
  const repository: PlatformAuthRepository = options.repository ?? createPlatformAuthRepository(appRoot);
  const httpFetch = options.fetch ?? createPlatformAuthExternalFetch();
  const rateLimits = options.rateLimits;
  const webauthn = {
    generateRegistrationOptions,
    verifyRegistrationResponse,
    generateAuthenticationOptions,
    verifyAuthenticationResponse,
    ...options.webauthn
  };
  const samlResponseValidator = options.samlResponseValidator ?? validateSamlLoginResponse;
  async function requireAuthorizationModel() {
    const model = await repository.readAuthorizationModel();
    if (!model) throw new PlatformAuthError("authorization model is not configured", 503);
    return model;
  }

  const serviceAccountOperations = createPlatformAuthServiceAccountOperations({
    repository,
    requireAuthorizationModel,
    objectSecurityReferenceUsage: options.objectSecurityReferenceUsage,
    grantApprovals: options.grantApprovals
  });
  const principalOperations = createPlatformAuthPrincipalOperations({
    repository,
    requireAuthorizationModel,
    objectSecurityReferenceUsage: options.objectSecurityReferenceUsage,
    grantApprovals: options.grantApprovals
  });
  const passwordOperations = createPlatformAuthPasswordOperations({
    repository,
    sessionSecret: secret,
    requireAuthorizationModel
  });
  const mfaOperations = createPlatformAuthMfaOperations({
    repository,
    sessionSecret: secret,
    webauthn
  });
  const sessionOperations = createPlatformAuthSessionOperations({
    repository,
    secret,
    requireAuthorizationModel
  });
  const identitySourceOperations = createPlatformAuthIdentitySourceOperations({
    repository,
    appRoot,
    storage,
    persistence,
    httpFetch,
    requireAuthorizationModel
  });
  const registrationOperations = createPlatformAuthRegistrationOperations({
    repository,
    sessionSecret: secret,
    rateLimits
  });
  const externalLoginOperations = createPlatformAuthExternalLoginOperations({
    repository,
    sessionSecret: secret,
    appRoot,
    storage,
    persistence,
    httpFetch,
    samlResponseValidator,
    refreshNativeSession: sessionOperations.refreshNativeSession
  });
  const localLoginOperations = createPlatformAuthLocalLoginOperations({
    repository,
    sessionSecret: secret,
    rateLimits
  });
  const accessOperations = createPlatformAuthAccessOperations({
    repository,
    sessionSecret: secret,
    requireAuthorizationModel,
    isPublicRoute: isPlatformAuthPublicRoute
  });
  const initializationOperations = createPlatformAuthInitializationOperations({
    repository,
    appRoot,
    storage,
    persistence,
    httpFetch
  });

  return {
    ...initializationOperations,
    ...accessOperations,
    ...registrationOperations,
    ...externalLoginOperations,
    ...localLoginOperations,
    ...sessionOperations,
    ...identitySourceOperations,
    ...serviceAccountOperations,
    ...principalOperations,
    ...passwordOperations,
    ...mfaOperations,
    resolveObjectSecurityPrincipal: async (userId, scope) => {
      const storedUser = await repository.getUser(userId, scope);
      if (!storedUser || storedUser.status !== "active") return null;
      const [storedGroups, authorizationModel] = await Promise.all([
        repository.listGroups(scope),
        requireAuthorizationModel()
      ]);
      return principalForUser(
        publicUser(storedUser),
        storedGroups.map(publicGroup),
        authorizationModel
      );
    },
  };
}

// NOTE: only the enumerated pre-authentication surfaces below bypass
// router-level authorization: bootstrap, login, recovery, SSO callbacks,
// WebAuthn authentication, MFA/WebAuthn enrollment, password repair, and
// personal session management for sessions carrying an MFA enrollment
// recommendation, plus the signature-authenticated Stripe webhook.
// Each of these account-security routes resolves and verifies its own session.
// Everything else under /api/auth/*
// (admin users/groups/identity-sources/service-accounts/events/authorization
// model and subscription management) requires a resolved
// principal at the router gate. New endpoints cannot rely on the router for
// fine-grained authz - add the path here only when it must be reachable
// before strong authentication completes.
const PUBLIC_PLATFORM_AUTH_PATHNAMES = new Set([
  "/api/auth/status",
  "/api/auth/session",
  "/api/auth/bootstrap",
  "/api/auth/register",
  "/api/auth/login",
  "/api/auth/native/login",
  "/api/auth/native/refresh",
  "/api/auth/native/sso/exchange",
  "/api/auth/login-options",
  "/api/auth/logout",
  "/api/auth/change-password",
  "/api/auth/password-recovery/question",
  "/api/auth/password-recovery/reset",
  "/api/auth/webauthn/authenticate",
  "/api/auth/webauthn/authenticate/options",
  "/api/auth/subscription-plans",
  "/api/auth/subscription/stripe-webhook"
]);

export function isPlatformAuthPublicRoute(method: string | undefined, pathname: string): boolean {
  return method === "OPTIONS"
    || pathname === "/api/health"
    || pathname === "/api/ready"
    || isPublicPlatformMapRoute(method, pathname)
    || PUBLIC_PLATFORM_AUTH_PATHNAMES.has(pathname)
    || pathname.startsWith("/api/auth/mfa")
    || pathname.startsWith("/api/auth/webauthn/register")
    || pathname.startsWith("/api/auth/webauthn/credentials/")
    || pathname.startsWith("/api/auth/me/sessions")
    || pathname.startsWith("/api/auth/sso/")
    || (method === "POST" && /^\/api\/auth\/native\/sso\/[^/]+\/start$/u.test(pathname))
    || pathname === "/api/support/admin-contact"
    || pathname === "/api/public/agent-lite"
    || pathname.startsWith("/api/public/agent-lite/");
}
