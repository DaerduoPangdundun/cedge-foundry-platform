import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import {
  PLATFORM_AUTH_API_KEY_LAST_USED_WRITE_INTERVAL_MS,
  PLATFORM_AUTH_API_KEY_ACCEPTED_HEADERS,
  apiKeyCredentialFromRequest,
  inspectPlatformAuthApiKeyToken,
  platformAuthApiKeyTokenHash,
  shouldPersistPlatformAuthApiKeyLastUsed
} from "./platform_auth_api_keys.js";
import {
  isPlatformFunctionRuntimeToken,
  verifyPlatformFunctionRuntimeToken
} from "./platform_function_runtime_token.js";
import { PLATFORM_IDENTITY_SESSION_COOKIE } from "./platform_identity.js";
import {
  cookieSecure,
  latestPlatformAuthSessionLastSeen,
  nativeAccessTtlSeconds,
  nativeRefreshTtlSeconds,
  sessionAudience,
  sessionCredentialFromRequest,
  sessionIssuer,
  sessionTtlSeconds,
  shouldPersistPlatformAuthSessionLastSeen,
  signSessionToken,
  constantTimeStringEqual,
  tokenHash,
  verifySessionToken,
  type PlatformSignedSessionPayload
} from "./platform_auth_session_model.js";
import type { PlatformAuthRepository } from "./platform_auth_repository.js";
import {
  hashPlatformAuthPassword as hashPassword,
  hashPlatformAuthRecoveryAnswer,
  platformAuthPasswordPolicyRisk
} from "./platform_auth_password.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import { platformSystemTenantScope, platformTenantScope } from "../tenancy/platform_tenant_scope.js";
import {
  DEFAULT_PLATFORM_AUTH_REALM_ID,
  DEFAULT_PLATFORM_AUTH_USER_ROLES,
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  effectiveAccessForUser,
  loginRequired,
  normalizeId,
  normalizeList,
  normalizePrincipalAttributes,
  nowIso,
  PASSWORD_ALGORITHM,
  PlatformAuthError,
  principalForUser,
  publicApiKey,
  publicSession,
  publicUser,
  validateDisplayName,
  validateEmail,
  validateGroupName,
  validateIdentitySourceName,
  validatePasswordRecoveryQuestion,
  normalizePasswordRecoveryAnswer,
  validateUsername,
  type PlatformAuthCreateGroupRequest,
  type PlatformAuthCreateIdentitySourceRequest,
  type PlatformAuthCreateUserRequest,
  type PlatformAuthLoginResponse,
  type PlatformAuthRequestContext,
  type PlatformAuthRequestResolution,
  type PlatformAuthStatusResponse,
  type PlatformAuthStoredGroup,
  type PlatformAuthStoredIdentitySource,
  type PlatformAuthStoredSession,
  type PlatformAuthStoredUser,
  type PlatformAuthUser
} from "./platform_auth_model.js";
import { listScopedIdentitySources } from "./platform_auth_identity_source_reads.js";

interface PlatformAuthApiKeyLastUsedWriteState {
  persistedAtMs: number;
  inFlight?: Promise<void>;
}

const PLATFORM_AUTH_API_KEY_LAST_USED_LOCAL_STATE_LIMIT = 10_000;
const platformAuthApiKeyLastUsedStates = new WeakMap<
  PlatformAuthRepository,
  Map<string, PlatformAuthApiKeyLastUsedWriteState>
>();

export async function platformAuthStatus(repository: PlatformAuthRepository): Promise<PlatformAuthStatusResponse> {
  await repository.ready();
  const bootstrapTenant = platformSystemTenantScope();
  const [userCounts, identitySources, activeSessions, activeApiKeys] = await Promise.all([
    repository.countUsersByStatus(bootstrapTenant),
    listScopedIdentitySources(repository, bootstrapTenant),
    repository.countActiveSessions(bootstrapTenant),
    repository.countActiveApiKeys(bootstrapTenant)
  ]);
  const externalProviders = identitySources.filter((source) =>
    source.status === "active" &&
    source.loginEnabled &&
    source.authenticationMode === "external_sso" &&
    source.type !== "internal"
  );
  const defaultProvider = externalProviders.length === 1 ? externalProviders[0] : undefined;
  const localPasswordEnabled = identitySources.some((source) =>
    source.status === "active" &&
    source.loginEnabled &&
    source.type === "internal" &&
    source.authenticationMode === "local_password"
  );
  return {
    ok: true,
    kind: "platform_auth_status",
    generatedAt: nowIso(),
    enabled: true,
    requireLogin: loginRequired(),
    bootstrapRequired: loginRequired() && userCounts.total === 0,
    loginPolicy: {
      passwordlessPreferred: true,
      selfRegistration: true,
      accountRecovery: "security_question",
      localPasswordEnabled,
      ...(defaultProvider ? { defaultProviderId: defaultProvider.sourceId } : {})
    },
    users: {
      total: userCounts.total,
      active: userCounts.active,
      disabled: userCounts.disabled
    },
    sessions: {
      active: activeSessions
    },
    persistence: {
      backend: repository.backend
    },
    cookie: {
      name: PLATFORM_IDENTITY_SESSION_COOKIE,
      secure: cookieSecure(),
      sameSite: "Lax",
      httpOnly: true,
      maxAgeSeconds: sessionTtlSeconds()
    },
    apiKeys: {
      enabled: true,
      managed: true,
      active: activeApiKeys,
      credentialSources: ["api_key"],
      acceptedRequestHeaders: [...PLATFORM_AUTH_API_KEY_ACCEPTED_HEADERS]
    },
    nativeSessions: {
      enabled: true,
      tokenType: "Bearer",
      accessTtlSeconds: nativeAccessTtlSeconds(),
      refreshTtlSeconds: nativeRefreshTtlSeconds(),
      refreshRotation: "required",
      deviceBinding: "required",
      acceptedRequestHeaders: ["Authorization"]
    },
    externalProviders: externalProviders.map((source) => ({
        sourceId: source.sourceId,
        realmId: source.realmId,
        displayName: source.displayName,
        type: source.type,
        ...(source.sourceId === defaultProvider?.sourceId ? { default: true } : {})
      }))
  };
}

export async function resolvePlatformAuthRequest(
  repository: PlatformAuthRepository,
  secret: string,
  request: IncomingMessage
): Promise<PlatformAuthRequestResolution> {
  const credential = sessionCredentialFromRequest(request);
  if (!credential) {
    return resolvePlatformBearerRequest(repository, secret, request);
  }
  const verified = verifySessionToken(credential.token, secret);
  if (!verified.ok) return { authenticated: false, warning: verified.warning };
  const scope = tenantScopeFromSessionPayload(verified.payload);
  const session = await repository.getSession(verified.payload.sid, scope);
  if (!session) return { authenticated: false, warning: "session not found" };
  if (session.tokenHash !== tokenHash(credential.token)) return { authenticated: false, warning: "session token does not match stored session" };
  if (session.revokedAt) return { authenticated: false, warning: "session revoked" };
  if (Date.parse(session.expiresAt) <= Date.now()) return { authenticated: false, warning: "session expired" };
  const storedUser = await repository.getUser(session.userId, sessionTenantScope(session));
  if (!storedUser || storedUser.status !== "active") return { authenticated: false, warning: "user disabled or missing" };
  const seenAt = nowIso();
  const nextLastSeenAt = latestPlatformAuthSessionLastSeen(session.lastSeenAt, seenAt);
  if (shouldPersistPlatformAuthSessionLastSeen(session.lastSeenAt, nextLastSeenAt)) {
    await repository.updateSessionSeen(session.sessionId, nextLastSeenAt, sessionTenantScope(session));
  }
  const nextSession = { ...session, lastSeenAt: nextLastSeenAt };
  const user = publicUser(storedUser);
  const groups = await listPlatformAuthUserGroups(repository, storedUser);
  const authorizationModel = await requireAuthorizationModel(repository);
  return {
    authenticated: true,
    user,
    principal: principalForUser(user, groups, authorizationModel),
    access: effectiveAccessForUser(user, groups, authorizationModel),
    session: {
      ...publicSession(nextSession),
      ...(verified.payload.amr ? { authenticationMethods: verified.payload.amr } : {}),
      ...(verified.payload.acr ? { assurance: verified.payload.acr } : {}),
      ...(verified.payload.mfaEnrollmentRequired
        ? { mfaEnrollmentRequired: true }
        : {})
    },
    token: credential.token
  };
}

async function resolvePlatformBearerRequest(
  repository: PlatformAuthRepository,
  secret: string,
  request: IncomingMessage
): Promise<PlatformAuthRequestResolution> {
  const credential = apiKeyCredentialFromRequest(request);
  if (credential && isPlatformFunctionRuntimeToken(credential.token)) {
    const verified = verifyPlatformFunctionRuntimeToken(credential.token, secret);
    if (!verified.ok) return { authenticated: false, warning: verified.warning };
    const claims = verified.claims;
    const storedUser = await repository.getUser(claims.sub, {
      organizationId: claims.org,
      spaceId: claims.space
    });
    if (!storedUser || storedUser.status !== "active") {
      return { authenticated: false, warning: "Function runtime principal disabled or missing" };
    }
    const user = publicUser(storedUser);
    const groups = await listPlatformAuthUserGroups(repository, storedUser);
    const authorizationModel = await requireAuthorizationModel(repository);
    const principal = principalForUser(user, groups, authorizationModel);
    const allowed = new Set(claims.permissions);
    const access = effectiveAccessForUser(user, groups, authorizationModel);
    const projectPrincipal = claims.projectScope
      ? {
          id: claims.projectScope.principalId,
          displayName: `${claims.projectScope.projectId} project runtime`,
          roles: [],
          groups: [],
          permissions: [],
          organizationIds: [claims.org],
          markingIds: [],
          classificationIds: [],
          attributes: {
            organizationId: claims.org,
            spaceId: claims.space,
            projectId: claims.projectScope.projectId,
            authority: "project_scope"
          },
          source: "function_runtime" as const
        }
      : undefined;
    return {
      authenticated: true,
      user,
      principal: projectPrincipal ?? {
        ...principal,
        permissions: (principal.permissions ?? []).filter((permission) => allowed.has(permission)),
        source: "function_runtime"
      },
      access: projectPrincipal
        ? { roles: [], groups: [], permissions: [] }
        : {
            ...access,
            permissions: access.permissions.filter((permission) => allowed.has(permission.id))
          }
    };
  }
  return resolvePlatformAuthApiKeyRequest(repository, request);
}

async function resolvePlatformAuthApiKeyRequest(
  repository: PlatformAuthRepository,
  request: IncomingMessage
): Promise<PlatformAuthRequestResolution> {
  const credential = apiKeyCredentialFromRequest(request);
  if (!credential) return { authenticated: false, warning: "missing session" };
  const inspection = inspectPlatformAuthApiKeyToken(credential.token);
  if (inspection.kind === "invalid") return { authenticated: false, warning: "invalid api key" };
  const locator = inspection.locator;
  const scope = {
    organizationId: locator.organizationId,
    spaceId: locator.spaceId
  };
  const apiKey = await repository.getApiKey(locator.apiKeyId, scope);
  if (!apiKey || !constantTimeStringEqual(apiKey.tokenHash, platformAuthApiKeyTokenHash(credential.token))) {
    return { authenticated: false, warning: "invalid api key" };
  }
  const publicKey = publicApiKey(apiKey);
  if (publicKey.status !== "active") {
    return { authenticated: false, warning: `api key ${publicKey.status}` };
  }
  const serviceAccount = await repository.getServiceAccount(apiKey.serviceAccountId, scope);
  if (!serviceAccount || serviceAccount.status !== "active") {
    return { authenticated: false, warning: "service account disabled or missing" };
  }
  const storedUser = await repository.getUser(apiKey.userId, scope);
  if (!storedUser || storedUser.status !== "active") {
    return { authenticated: false, warning: "service account user disabled or missing" };
  }

  const seenAt = nowIso();
  await persistPlatformAuthApiKeyLastUsed(repository, apiKey, seenAt, scope);
  const user = publicUser(storedUser);
  const groups = await listPlatformAuthUserGroups(repository, storedUser);
  const authorizationModel = await requireAuthorizationModel(repository);
  return {
    authenticated: true,
    user,
    principal: {
      ...principalForUser(user, groups, authorizationModel),
      source: "api_key"
    },
    access: effectiveAccessForUser(user, groups, authorizationModel)
  };
}

async function persistPlatformAuthApiKeyLastUsed(
  repository: PlatformAuthRepository,
  apiKey: { apiKeyId: string; lastUsedAt?: string },
  seenAt: string,
  scope: { organizationId: string; spaceId: string }
): Promise<void> {
  if (!shouldPersistPlatformAuthApiKeyLastUsed(apiKey.lastUsedAt, seenAt)) return;
  const candidateMs = Date.parse(seenAt);
  if (!Number.isFinite(candidateMs)) return;

  let states = platformAuthApiKeyLastUsedStates.get(repository);
  if (!states) {
    states = new Map();
    platformAuthApiKeyLastUsedStates.set(repository, states);
  }
  const stateKey = JSON.stringify([scope.organizationId, scope.spaceId, apiKey.apiKeyId]);
  const existing = states.get(stateKey);
  if (existing?.inFlight) {
    await existing.inFlight;
    return;
  }
  if (existing && candidateMs - existing.persistedAtMs < PLATFORM_AUTH_API_KEY_LAST_USED_WRITE_INTERVAL_MS) {
    return;
  }

  const write = repository.updateApiKeyLastUsed(apiKey.apiKeyId, seenAt, scope);
  const state: PlatformAuthApiKeyLastUsedWriteState = { persistedAtMs: candidateMs, inFlight: write };
  states.delete(stateKey);
  states.set(stateKey, state);
  evictPlatformAuthApiKeyLastUsedStates(states, stateKey);
  try {
    await write;
  } catch (error) {
    if (states.get(stateKey) === state) states.delete(stateKey);
    throw error;
  } finally {
    if (states.get(stateKey) === state) delete state.inFlight;
  }
}

function evictPlatformAuthApiKeyLastUsedStates(
  states: Map<string, PlatformAuthApiKeyLastUsedWriteState>,
  protectedKey: string
): void {
  while (states.size > PLATFORM_AUTH_API_KEY_LAST_USED_LOCAL_STATE_LIMIT) {
    const evictable = Array.from(states.entries()).find(([key, state]) => key !== protectedKey && !state.inFlight);
    if (!evictable) return;
    states.delete(evictable[0]);
  }
}

async function requireAuthorizationModel(repository: PlatformAuthRepository) {
  const model = await repository.readAuthorizationModel();
  if (!model) throw new PlatformAuthError("authorization model is not configured", 503);
  return model;
}

export async function listPlatformAuthUserGroups(
  repository: Pick<PlatformAuthRepository, "listGroups" | "listGroupsByIds">,
  user: Pick<PlatformAuthStoredUser, "groups" | "organizationId" | "defaultSpaceId">
): Promise<PlatformAuthStoredGroup[]> {
  return listPlatformAuthReferencedGroups(repository, user);
}

export async function listPlatformAuthReferencedGroups(
  repository: Pick<PlatformAuthRepository, "listGroups" | "listGroupsByIds">,
  user: Pick<PlatformAuthStoredUser, "groups" | "organizationId" | "defaultSpaceId">,
  groupRefs: unknown = []
): Promise<PlatformAuthStoredGroup[]> {
  const refs = Array.from(new Set([...user.groups, ...normalizeList(groupRefs)]));
  if (!refs.length) return [];
  const scope = userTenantScope(user);
  if (repository.listGroupsByIds) return repository.listGroupsByIds(refs, scope);
  const memberships = new Set(refs.map(normalizeId));
  return (await repository.listGroups(scope)).filter((group) =>
    memberships.has(normalizeId(group.groupId)) || memberships.has(normalizeId(group.name))
  );
}

export async function createStoredPlatformAuthUser(
  request: PlatformAuthCreateUserRequest,
  options: { admin: boolean; actor?: PlatformAuthUser } = { admin: false }
): Promise<PlatformAuthStoredUser> {
  const username = validateUsername(request.username);
  const email = validateEmail(request.email);
  const now = nowIso();
  const roles = options.admin ? ["platform-admin"] : normalizeList(request.roles, [...DEFAULT_PLATFORM_AUTH_USER_ROLES]);
  const permissions = options.admin ? [] : normalizeList(request.permissions);
  const tenant = options.actor ? userTenantScope(options.actor) : undefined;
  const recoveryQuestion = validatePasswordRecoveryQuestion(
    request.passwordRecoveryQuestion,
    request.passwordRecoveryAnswer
  );
  const recoveryAnswer = recoveryQuestion
    ? normalizePasswordRecoveryAnswer(request.passwordRecoveryAnswer ?? "")
    : undefined;
  const password = request.password ?? "";
  const passwordRisk = options.admin ? platformAuthPasswordPolicyRisk(password, now) : undefined;
  return {
    userId: `user_${randomUUID()}`,
    username,
    usernameNormalized: normalizeId(username),
    ...(email ? { email, emailNormalized: normalizeId(email) } : {}),
    displayName: validateDisplayName(request.displayName, username),
    realmId: request.realmId?.trim() || DEFAULT_PLATFORM_AUTH_REALM_ID,
    organizationId: tenant?.organizationId ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: tenant?.spaceId ?? DEFAULT_PLATFORM_SPACE_ID,
    externalIdentities: [],
    mfa: { totpEnabled: false },
    ...(recoveryQuestion && recoveryAnswer ? {
      passwordRecovery: {
        configured: true as const,
        question: recoveryQuestion,
        answerHash: await hashPlatformAuthRecoveryAnswer(recoveryAnswer),
        answerAlgorithm: PASSWORD_ALGORITHM,
        updatedAt: now
      }
    } : {}),
    passwordHash: await hashPassword(password, { allowWeak: options.admin }),
    passwordAlgorithm: PASSWORD_ALGORITHM,
    passwordUpdatedAt: now,
    ...(passwordRisk ? { passwordRisk } : {}),
    status: "active",
    roles,
    groups: normalizeList(request.groups),
    permissions,
    organizationIds: normalizeList(request.organizationIds),
    markingIds: normalizeList(request.markingIds),
    classificationIds: normalizeList(request.classificationIds),
    attributes: normalizePrincipalAttributes(request.attributes),
    ...(request.locale ? { locale: request.locale } : {}),
    createdAt: now,
    updatedAt: now
  };
}

export function canonicalizeLegacyPlatformAdminUser(
  user: PlatformAuthStoredUser,
  updatedAt = nowIso()
): PlatformAuthStoredUser | null {
  const normalizedRoles = user.roles.map((role) => role.toLowerCase());
  if (!normalizedRoles.includes("admin")) return null;

  const nextRoles = normalizeList(user.roles
    .filter((role) => role.toLowerCase() !== "admin" && role.toLowerCase() !== "operator")
    .concat("platform-admin"));
  const nextPermissions = normalizeList(user.permissions
    .filter((permission) => permission.toLowerCase() !== "platform.admin"));
  return {
    ...user,
    roles: nextRoles,
    permissions: nextPermissions,
    updatedAt
  };
}

export function canonicalizeLegacyPlatformAdminGroup(
  group: PlatformAuthStoredGroup,
  updatedAt = nowIso()
): PlatformAuthStoredGroup | null {
  if (!group.roles.some((role) => role.toLowerCase() === "admin")) return null;

  return {
    ...group,
    roles: normalizeList(group.roles
      .filter((role) => role.toLowerCase() !== "admin" && role.toLowerCase() !== "operator")
      .concat("platform-admin")),
    permissions: normalizeList(group.permissions
      .filter((permission) => permission.toLowerCase() !== "platform.admin")),
    updatedAt
  };
}

export function createStoredPlatformAuthGroup(
  request: PlatformAuthCreateGroupRequest,
  options: { actor?: PlatformAuthUser } = {}
): PlatformAuthStoredGroup {
  const name = validateGroupName(request.name);
  const now = nowIso();
  const tenant = options.actor ? userTenantScope(options.actor) : undefined;
  return {
    groupId: `group_${randomUUID()}`,
    name,
    nameNormalized: normalizeId(name),
    displayName: validateDisplayName(request.displayName, name),
    ...(cleanOptionalString(request.description) ? { description: cleanOptionalString(request.description) } : {}),
    realmId: request.realmId?.trim() || DEFAULT_PLATFORM_AUTH_REALM_ID,
    organizationId: tenant?.organizationId ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: tenant?.spaceId ?? DEFAULT_PLATFORM_SPACE_ID,
    status: "active",
    roles: normalizeList(request.roles),
    permissions: normalizeList(request.permissions),
    organizationIds: normalizeList(request.organizationIds),
    markingIds: normalizeList(request.markingIds),
    classificationIds: normalizeList(request.classificationIds),
    attributes: normalizePrincipalAttributes(request.attributes),
    createdAt: now,
    updatedAt: now
  };
}

export function createStoredPlatformAuthIdentitySource(
  request: PlatformAuthCreateIdentitySourceRequest,
  options: { actor?: PlatformAuthUser } = {}
): PlatformAuthStoredIdentitySource {
  const name = validateIdentitySourceName(request.name);
  const sourceType = normalizeIdentitySourceType(request.type);
  if (sourceType === "internal") {
    throw new PlatformAuthError("internal identity source is managed by the platform", 409);
  }
  const now = nowIso();
  const realmId = normalizeId(request.realmId?.trim() || name);
  const tenant = options.actor ? userTenantScope(options.actor) : undefined;
  return {
    sourceId: `source_${randomUUID()}`,
    realmId,
    name,
    displayName: validateDisplayName(request.displayName, name),
    ...(cleanOptionalString(request.description) ? { description: cleanOptionalString(request.description) } : {}),
    organizationId: tenant?.organizationId ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: tenant?.spaceId ?? DEFAULT_PLATFORM_SPACE_ID,
    type: sourceType,
    status: request.status === "active" ? "active" : "disabled",
    authenticationMode: request.authenticationMode === "local_password" ? "local_password" : "external_sso",
    userProvisioning: normalizeIdentityProvisioning(request.userProvisioning, "just_in_time"),
    groupProvisioning: normalizeIdentityProvisioning(request.groupProvisioning, "external_managed"),
    managedInPlatform: request.managedInPlatform === true,
    loginEnabled: request.loginEnabled === true,
    ...(normalizeEmailDomains(request.emailDomains).length ? { emailDomains: normalizeEmailDomains(request.emailDomains) } : {}),
    ...(cleanOptionalString(request.discoveryUrl) ? { discoveryUrl: cleanOptionalString(request.discoveryUrl) } : {}),
    ...(cleanOptionalString(request.issuer) ? { issuer: cleanOptionalString(request.issuer) } : {}),
    ...(cleanOptionalString(request.clientId) ? { clientId: cleanOptionalString(request.clientId) } : {}),
    ...(cleanOptionalString(request.authorizationEndpoint) ? { authorizationEndpoint: cleanOptionalString(request.authorizationEndpoint) } : {}),
    ...(cleanOptionalString(request.tokenEndpoint) ? { tokenEndpoint: cleanOptionalString(request.tokenEndpoint) } : {}),
    ...(cleanOptionalString(request.jwksUri) ? { jwksUri: cleanOptionalString(request.jwksUri) } : {}),
    ...(normalizeList(request.scopes).length ? { scopes: normalizeList(request.scopes) } : {}),
    ...(cleanOptionalString(request.groupClaim) ? { groupClaim: cleanOptionalString(request.groupClaim) } : {}),
    ...(cleanOptionalString(request.ssoUrl) ? { ssoUrl: cleanOptionalString(request.ssoUrl) } : {}),
    ...(cleanOptionalString(request.entityId) ? { entityId: cleanOptionalString(request.entityId) } : {}),
    ...(cleanOptionalString(request.x509Certificate) ? { x509Certificate: cleanOptionalString(request.x509Certificate) } : {}),
    ...(cleanOptionalString(request.x509CertificateFingerprint) ? { x509CertificateFingerprint: cleanOptionalString(request.x509CertificateFingerprint) } : {}),
    createdAt: now,
    updatedAt: now
  };
}

export function normalizeGroupDescription(value: unknown): string | undefined {
  return cleanOptionalString(value);
}

function normalizeIdentitySourceType(value: unknown): PlatformAuthStoredIdentitySource["type"] {
  return value === "saml" || value === "adfs" || value === "internal" ? value : "oidc";
}

function normalizeIdentityProvisioning(
  value: unknown,
  fallback: PlatformAuthStoredIdentitySource["userProvisioning"]
): PlatformAuthStoredIdentitySource["userProvisioning"] {
  return value === "platform_managed" || value === "external_managed" || value === "just_in_time" ? value : fallback;
}

export function normalizeEmailDomains(value: unknown): string[] {
  return normalizeList(value)
    .map((item) => item.toLowerCase().replace(/^@/, ""))
    .filter((item) => /^[a-z0-9*.-]+\.[a-z0-9.-]+$/.test(item));
}

export function userTenantScope(user: Pick<PlatformAuthUser, "organizationId" | "defaultSpaceId">): PlatformTenantScope {
  return platformTenantScope({ organizationId: user.organizationId, spaceId: user.defaultSpaceId });
}

export function identitySourceTenantScope(
  source: Pick<PlatformAuthStoredIdentitySource, "organizationId" | "defaultSpaceId">
): PlatformTenantScope {
  return platformTenantScope({ organizationId: source.organizationId, spaceId: source.defaultSpaceId });
}

export function sessionTenantScope(session: Pick<PlatformAuthStoredSession, "organizationId" | "spaceId">): PlatformTenantScope {
  return platformTenantScope({ organizationId: session.organizationId, spaceId: session.spaceId });
}

function tenantScopeFromSessionPayload(payload: PlatformSignedSessionPayload): PlatformTenantScope {
  return platformTenantScope({ organizationId: payload.org, spaceId: payload.space });
}

export function cleanOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
