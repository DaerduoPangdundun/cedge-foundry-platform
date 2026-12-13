import type { PlatformPrincipal } from "#shared/identity";
import { signedHttpCallbackForRequest, type PlatformSignedHttpCallback } from "../../../http/signed_http_callbacks.js";
import type { PlatformAuthRegistrationTransactionHook } from "../repositories/platform_auth_postgres_repository.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse
} from "@simplewebauthn/server";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformRateLimitService } from "../../../core/limits/platform_rate_limit.js";
import { isPublicPlatformMapRoute } from "../../maps/platform_map_public_routes.js";
import { validatePlatformSecretWrappingConfiguration } from "../../secrets/platform_secret_store.js";
import {platformTenantScope} from "../../tenancy/platform_tenant_scope.js";
import { configurePlatformAuthSessionSecret, validatePlatformAuthCookieConfiguration } from "../sessions/platform_auth_session_model.js";
import { createPlatformAuthExternalFetch } from "../login/platform_auth_external_http.js";
import {
  PlatformAuthError,
  principalForUser,
  publicGroup,
  publicUser,
  type PlatformAuthService,
  type PlatformAuthStoredIdentitySource,
  type PlatformAuthStoredUser,
  type PlatformAuthStoredGroup,
  type PlatformAuthPermissionContribution,
  type PlatformAuthAuthorizationModelResponse
} from "../model/platform_auth_model.js";
import {
  createPlatformAuthRepository,
  type PlatformAuthRepository
} from "../repositories/platform_auth_repository.js";
import { createPlatformAuthSessionOperations } from "../sessions/platform_auth_service_sessions.js";

import { SERVICE_ACCOUNT_USER_ID_PREFIX } from "../sessions/platform_auth_service_session_helpers.js";
import { userTenantScope } from "./platform_auth_service_helpers.js";

import { validateSamlLoginResponse } from "../login/platform_auth_service_external_login.js";
import { createPlatformAuthServiceAccountOperations } from "../administration/platform_auth_service_service_accounts.js";
import {
  createPlatformAuthPrincipalOperations
} from "../administration/platform_auth_service_principals.js";
import type { PlatformObjectSecurityReferenceUsageResolver } from "../access/platform_auth_object_security_lifecycle.js";
import { createPlatformAuthPasswordOperations } from "../credentials/platform_auth_service_passwords.js";
import {
  createPlatformAuthMfaOperations,
  type PlatformWebAuthnAdapters
} from "../credentials/platform_auth_service_mfa.js";
import { createPlatformAuthIdentitySourceOperations } from "../administration/platform_auth_service_identity_source_operations.js";
import { createPlatformAuthRegistrationOperations } from "../login/platform_auth_service_registration.js";
import { createPlatformAuthExternalLoginOperations } from "../login/platform_auth_service_external_login_operations.js";
import { createPlatformAuthLocalLoginOperations } from "../login/platform_auth_service_local_login.js";
import { createPlatformAuthRecoveryOperations } from "../credentials/platform_auth_service_recovery.js";
import { createPlatformAuthAccessOperations } from "../access/platform_auth_service_access.js";
import { createPlatformAuthInitializationOperations } from "../administration/platform_auth_service_initialization.js";
import type { PlatformAuthGrantApprovalResolver } from "../administration/platform_auth_grant_approval.js";

export { platformAuthRequestContext } from "../sessions/platform_auth_service_session_helpers.js";

export interface PlatformAuthServiceOptions {
  repository?: PlatformAuthRepository;
  signedCallbacks?: readonly PlatformSignedHttpCallback[];
  isPublicExtensionRoute?: (method: string | undefined, pathname: string) => boolean;
  onRegistrationTransaction?: PlatformAuthRegistrationTransactionHook;
  permissionContributions?: readonly PlatformAuthPermissionContribution[];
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
  validatePlatformAuthCookieConfiguration();
  const secret = configurePlatformAuthSessionSecret();
  if (process.env.NODE_ENV === "production") validatePlatformSecretWrappingConfiguration();
  const repository: PlatformAuthRepository = options.repository ?? createPlatformAuthRepository(appRoot, options.onRegistrationTransaction);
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
    isPublicRoute: (method, pathname) => isPlatformAuthPublicRoute(method, pathname, options.signedCallbacks)
      || options.isPublicExtensionRoute?.(method, pathname) === true
  });
  const initializationOperations = createPlatformAuthInitializationOperations({
    repository,
    appRoot,
    storage,
    persistence,
    httpFetch,
    permissionContributions: options.permissionContributions
  });

  function executionPermissions(principal: PlatformPrincipal, model: PlatformAuthAuthorizationModelResponse, expand: boolean): PlatformPrincipal {
    if (!expand) return principal;
    const permissions = new Set(principal.permissions ?? []);
    if (model.permissions.some(permission => permission.grantsAll && permissions.has(permission.id))) for (const permission of model.permissions) permissions.add(permission.id);
    return { ...principal, permissions: [...permissions] };
  }
  async function readSecurityPrincipalSnapshot(userId: string, scope: PlatformTenantScope, nativeOnly = false, scopedRead?: () => Promise<import("../repositories/platform_auth_repository.js").PlatformAuthObjectSecurityPrincipalInputs>) {
    const readInputs = repository.readObjectSecurityPrincipalInputs;
    if (readInputs !== undefined) {
      if (typeof readInputs !== "function") throw new PlatformAuthError("principal input service is unavailable", 503);
      const resolved = platformTenantScope(scope === undefined ? {} : {...scope});
      const expectedUserId = userId, expectedOrganizationId = resolved.organizationId, expectedSpaceId = resolved.spaceId;
      const value: unknown = scopedRead ? await scopedRead() : await readInputs.call(repository, expectedUserId,
        {organizationId: expectedOrganizationId, spaceId: expectedSpaceId});
      if (!value || typeof value !== "object" || Array.isArray(value) || !("user" in value))
        throw new PlatformAuthError("principal input response is invalid", 503);
      const captured = structuredClone(value) as {user: unknown; groups?: unknown; authorizationModel?: unknown};
      if (captured.user === null) return null;
      if (!captured.user || typeof captured.user !== "object" || Array.isArray(captured.user))
        throw new PlatformAuthError("principal user response is invalid", 503);
      const user = captured.user as Record<string, unknown>;
      if (user.userId !== expectedUserId || user.organizationId !== expectedOrganizationId
        || (user.status !== "active" && user.status !== "disabled"))
        throw new PlatformAuthError("principal user response is invalid", 503);
      if (user.status !== "active") return null;
      const strings = (items: unknown): items is string[] => Array.isArray(items) && items.every(item => typeof item === "string");
      if (!strings(user.roles) || !strings(user.groups) || !strings(user.permissions) || !Array.isArray(user.externalIdentities)
        || !Array.isArray(captured.groups) || captured.groups.some(group => !group || typeof group !== "object" || Array.isArray(group)
          || typeof group.groupId !== "string" || typeof group.name !== "string" || group.organizationId !== expectedOrganizationId
          || (group.status !== "active" && group.status !== "disabled")
          || !strings(group.roles) || !strings(group.permissions)))
        throw new PlatformAuthError("principal inputs are invalid", 503);
      if (captured.authorizationModel === null) throw new PlatformAuthError("authorization model is not configured", 503);
      const model = captured.authorizationModel as PlatformAuthAuthorizationModelResponse | undefined;
      if (!model || typeof model !== "object" || Array.isArray(model) || model.ok !== true
        || !Array.isArray(model.permissions) || !Array.isArray(model.roles) || !Array.isArray(model.roleSets))
        throw new PlatformAuthError("authorization model catalog response is invalid", 503);
      const storedUser = user as unknown as PlatformAuthStoredUser;
      return {storedUser, model, principal: principalForUser(publicUser(storedUser),
        captured.groups.map(group => publicGroup(group as PlatformAuthStoredGroup)), model)};
    }
    if (nativeOnly) throw new PlatformAuthError("native principal input service is unavailable", 503);
    const storedUser = await repository.getUser(userId, scope);
    if (!storedUser || storedUser.status !== "active") return null;
    const [storedGroups, authorizationModel] = await Promise.all([
      repository.listGroups(scope),
      requireAuthorizationModel()
    ]);
    return {storedUser, model: authorizationModel, principal: principalForUser(publicUser(storedUser), storedGroups.map(publicGroup), authorizationModel)};
  }
  async function resolveSecurityPrincipal(userId: string, scope: PlatformTenantScope, expand = false): Promise<PlatformPrincipal | null> {
    const snapshot = await readSecurityPrincipalSnapshot(userId, scope);
    return snapshot ? executionPermissions(snapshot.principal, snapshot.model, expand) : null;
  }

  const service: PlatformAuthService = {
    ...initializationOperations,
    ...accessOperations,
    ...registrationOperations,
    ...externalLoginOperations,
    ...localLoginOperations,
    ...createPlatformAuthRecoveryOperations({ repository, rateLimits }),
    ...sessionOperations,
    ...identitySourceOperations,
    ...serviceAccountOperations,
    ...principalOperations,
    ...passwordOperations,
    ...mfaOperations,
    ...(repository.readObjectSecurityPrincipalInputs !== undefined ? {resolveHumanExecutionActor: async (userId: string, scope: PlatformTenantScope) => {
      const tenant = platformTenantScope({...scope}), actor = userId;
      const classify = repository.getServiceAccountByUserId;
      if (typeof classify !== "function") throw new PlatformAuthError("Service identity classification is unavailable", 503);
      // A tenant-bound checkpoint cannot see another space's service-account table.
      if (actor.startsWith(SERVICE_ACCOUNT_USER_ID_PREFIX)) return null;
      const resolve = async (ports?: import("../repositories/platform_auth_repository.js").PlatformAuthHumanExecutionReadPorts) => {
      const isService = async () => {
        const value: unknown = ports ? await ports.readServiceAccount() : await classify.call(repository, actor, {...tenant});
        if (value === null) return false;
        if (!value || typeof value !== "object" || Array.isArray(value))
          throw new PlatformAuthError("Service identity classification is invalid", 503);
        return true;
      };
      if (await isService()) return null;
      const snapshot = await readSecurityPrincipalSnapshot(actor, tenant, true, ports ? () => ports.readPrincipalInputs() : undefined);
      // Every SELECT is fresh; the final classification still follows input IO.
      if (await isService()) return null;
      if (!snapshot) return null;
      const current = executionPermissions(snapshot.principal, snapshot.model, true), stored = snapshot.storedUser;
      return {user: {...publicUser(stored), roles: [...(current.roles ?? [])],
        groups: stored.groups.filter(group => current.groups?.includes(group)), permissions: [...new Set(current.permissions ?? [])],
        markingIds: [...(current.markingIds ?? [])]}, principal: structuredClone(snapshot.principal)};
      };
      const scoped = repository.withHumanExecutionReadScope;
      if (scoped === undefined) return resolve();
      if (typeof scoped !== "function") throw new PlatformAuthError("Human identity checkpoint service is unavailable", 503);
      let entered = false, completed = false;let result!: Awaited<ReturnType<typeof resolve>>;
      const returned = await scoped.call(repository, actor, {...tenant}, async ports => {
        if (entered || !ports || typeof ports !== "object" || typeof ports.readServiceAccount !== "function" || typeof ports.readPrincipalInputs !== "function")
          throw new PlatformAuthError("Human identity checkpoint reader is invalid", 503);
        entered = true;result = await resolve(ports);completed = true;return result;
      });
      if (!completed || returned !== result) throw new PlatformAuthError("Human identity checkpoint response is invalid", 503);
      return result;
    }} : {}),
    resolveExecutionActor: async (userId, scope) => {
      const tenant = platformTenantScope(scope);
      const stored = await repository.getUser(userId, tenant);
      if (!stored || stored.status !== "active" || stored.userId !== userId || stored.organizationId !== tenant.organizationId) return null;
      const principal = await resolveSecurityPrincipal(userId, tenant, true);
      if (!principal || principal.id !== userId || !principal.source || principal.source === "unknown") return null;
      const current = structuredClone(principal), permissions = new Set(current.permissions ?? []);
      return { user: { ...publicUser(stored), roles: [...(current.roles ?? [])], groups: stored.groups.filter(group => current.groups?.includes(group)), permissions: [...permissions], markingIds: [...(current.markingIds ?? [])] }, principal: current };
    },
    resolveObjectSecurityPrincipal: (userId, scope) => resolveSecurityPrincipal(userId, scope),
    resolveHumanObjectSecurityPrincipal: async (userId, scope) => {
      if (!repository.getServiceAccountByUserId) throw new Error("Service identity classification is unavailable");
      const storedUser = await repository.getUser(userId, scope);
      if (!storedUser || storedUser.status !== "active") return null;
      const service = await repository.getServiceAccountByUserId(userId, userTenantScope(storedUser));
      if (service) return null;
      const [storedGroups, authorizationModel] = await Promise.all([repository.listGroups(scope),requireAuthorizationModel()]);
      return principalForUser(publicUser(storedUser),storedGroups.map(publicGroup),authorizationModel);
    },
  };
  return service;
}

// NOTE: only the enumerated pre-authentication surfaces below bypass
// router-level authorization: bootstrap, login, recovery, SSO callbacks,
// WebAuthn authentication, MFA/WebAuthn enrollment, password repair, and
// personal session management for sessions carrying an MFA enrollment
// recommendation. Registered signed callbacks authenticate in their own handlers.
// Each of these account-security routes resolves and verifies its own session.
// Everything else under /api/auth/*
// (admin users/groups/identity-sources/service-accounts/events/authorization
// model) requires a resolved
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
  "/api/auth/webauthn/authenticate/options"
]);

export function isPlatformAuthPublicRoute(
  method: string | undefined,
  pathname: string,
  signedCallbacks?: readonly PlatformSignedHttpCallback[]
): boolean {
  return method === "OPTIONS"
    || pathname === "/api/health"
    || pathname === "/api/ready"
    || (method === "GET" && pathname === "/api/tourism/catalog")
    || isPublicPlatformMapRoute(method, pathname)
    || Boolean(signedHttpCallbackForRequest(signedCallbacks, method, pathname))
    || PUBLIC_PLATFORM_AUTH_PATHNAMES.has(pathname)
    || pathname.startsWith("/api/auth/mfa")
    || pathname.startsWith("/api/auth/webauthn/register")
    || pathname.startsWith("/api/auth/webauthn/credentials/")
    || pathname.startsWith("/api/auth/me/sessions")
    || pathname.startsWith("/api/auth/sso/")
    || (method === "POST" && /^\/api\/auth\/native\/sso\/[^/]+\/start$/u.test(pathname))
    || pathname === "/api/support/admin-contact"
    || pathname === "/api/public/agent-lite"
    || pathname.startsWith("/api/public/agent-lite/")
    // This one read-only surface verifies its own signed, revocable result capability; no Agent run/upload routes are exposed.
    || (method === "POST" && /^\/api\/public\/result-shares\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\/(?:open|image)$/u.test(pathname))
    || (method === "POST" && /^\/api\/public\/application-shares\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\/(?:open|request)$/u.test(pathname))
    || (method === "GET" && /^\/api\/public\/application-shares\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\/(?:artifact|artifacts\/[^/]+\/\d{1,4})$/u.test(pathname));
}
