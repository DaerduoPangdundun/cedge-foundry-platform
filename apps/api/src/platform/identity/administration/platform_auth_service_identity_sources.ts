import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";
import {
  createPlatformSecretStore,
  safeSecretRefSegment,
  withCompensatedPlatformSecretDelete,
  withCompensatedPlatformSecretPut
} from "../../secrets/platform_secret_store.js";
import type {
  PlatformProjectPrincipalDirectoryResponse,
  PlatformProjectPrincipalRecord
} from "#shared/projects";
import {
  normalizeList,
  nowIso,
  PlatformAuthError,
  principalForUser,
  publicSessionRecord,
  publicUser,
  validateDisplayName,
  type PlatformAuthStoredIdentitySource,
  type PlatformAuthStoredSession,
  type PlatformAuthStoredUser,
  type PlatformAuthUser
} from "../model/platform_auth_model.js";
import type { PlatformAuthRepository } from "../repositories/platform_auth_repository.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { platformSystemTenantScope } from "../../tenancy/platform_tenant_scope.js";
import {
  cleanOptionalString,
  createStoredPlatformAuthIdentitySource,
  listPlatformAuthUserGroups,
  normalizeEmailDomains,
  sessionTenantScope
} from "../service/platform_auth_service_helpers.js";
import {
  platformAuthHttpUrl,
  platformAuthExternalRequest,
  readPlatformAuthJsonObject
} from "../login/platform_auth_external_http.js";

const GOOGLE_IDENTITY_SOURCE_ID = "google";
const GOOGLE_OIDC_ISSUER = "https://accounts.google.com";
const GOOGLE_OIDC_AUTHORIZATION_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_OIDC_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_OIDC_JWKS_URI = "https://www.googleapis.com/oauth2/v3/certs";
const IDENTITY_SOURCE_COUNT_CONCURRENCY = 8;

function claimString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function configuredAbsoluteUrl(value: string | undefined, message: string): URL {
  const cleaned = cleanOptionalString(value);
  if (!cleaned) throw new PlatformAuthError(message, 409);
  return platformAuthHttpUrl(cleaned, message);
}

export type OidcDiscoveryMetadata = Record<string, unknown> & {
  issuer?: unknown;
  authorization_endpoint?: unknown;
  token_endpoint?: unknown;
  jwks_uri?: unknown;
  scopes_supported?: unknown;
};

export async function withOidcDiscovery(
  source: PlatformAuthStoredIdentitySource,
  httpFetch: typeof fetch,
  options: { forceDiscovery?: boolean } = {}
): Promise<PlatformAuthStoredIdentitySource> {
  if (source.type !== "oidc" && source.type !== "adfs") return source;
  if (!source.issuer && !source.discoveryUrl) return source;
  const needsDiscovery = options.forceDiscovery ||
    !source.issuer ||
    !source.authorizationEndpoint ||
    !source.tokenEndpoint ||
    !source.jwksUri;
  if (!needsDiscovery) return source;
  const metadata = await fetchOidcDiscoveryMetadata(source, httpFetch);
  const discoveredIssuer = claimString(metadata.issuer);
  if (!discoveredIssuer) throw new PlatformAuthError("OIDC discovery metadata is missing issuer", 400);
  if (source.issuer && source.issuer !== discoveredIssuer) {
    throw new PlatformAuthError("OIDC discovery issuer does not match identity source issuer", 400);
  }
  const authorizationEndpoint = claimString(metadata.authorization_endpoint);
  const tokenEndpoint = claimString(metadata.token_endpoint);
  const jwksUri = claimString(metadata.jwks_uri);
  if (!authorizationEndpoint || !tokenEndpoint || !jwksUri) {
    throw new PlatformAuthError("OIDC discovery metadata is missing authorization, token, or JWKS endpoint", 400);
  }
  return {
    ...source,
    issuer: discoveredIssuer,
    discoveryUrl: source.discoveryUrl ?? oidcDiscoveryUrl(source),
    authorizationEndpoint,
    tokenEndpoint,
    jwksUri,
    scopes: source.scopes?.length ? source.scopes : discoveredScopes(metadata.scopes_supported),
    updatedAt: nowIso()
  };
}

export async function fetchOidcDiscoveryMetadata(
  source: PlatformAuthStoredIdentitySource,
  httpFetch: typeof fetch
): Promise<OidcDiscoveryMetadata> {
  const response = await httpFetch(oidcDiscoveryUrl(source), platformAuthExternalRequest({
    method: "GET",
    headers: { Accept: "application/json" }
  }));
  const body = await readPlatformAuthJsonObject(response, "OIDC discovery");
  if (!response.ok) {
    throw new PlatformAuthError(`OIDC discovery failed: ${claimString(body.error_description) ?? claimString(body.error) ?? response.status}`, 400);
  }
  return body as OidcDiscoveryMetadata;
}

export function oidcDiscoveryUrl(source: PlatformAuthStoredIdentitySource): string {
  const configured = cleanOptionalString(source.discoveryUrl);
  if (configured) return configuredAbsoluteUrl(configured, "OIDC discovery URL is invalid").toString();
  const issuer = configuredAbsoluteUrl(source.issuer, "OIDC issuer URL is invalid");
  issuer.pathname = `${issuer.pathname.replace(/\/+$/, "")}/.well-known/openid-configuration`;
  issuer.search = "";
  issuer.hash = "";
  return issuer.toString();
}

export function discoveredScopes(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const scopes = normalizeList(value);
  return scopes.includes("openid") ? scopes : undefined;
}

export function projectPrincipalDirectoryResponse(
  principals: PlatformProjectPrincipalRecord[],
  total = principals.length,
  nextCursor?: string,
  limit = 100
): PlatformProjectPrincipalDirectoryResponse {
  return {
    ok: true,
    kind: "platform_project_principals",
    generatedAt: nowIso(),
    total,
    items: principals,
    page: { limit, nextCursor: nextCursor ?? null }
  };
}

export async function resolveProjectPrincipal(
  repository: PlatformAuthRepository,
  principalId: string,
  scope?: Parameters<PlatformAuthRepository["listUsers"]>[0]
): Promise<PlatformProjectPrincipalRecord> {
  const ref = principalId.trim();
  if (!ref) throw new PlatformAuthError("project principal is required", 400);
  const user = await resolveProjectPrincipalUser(repository, ref, scope);
  if (user) {
    const groups = await listPlatformAuthUserGroups(repository, user);
    const principal = principalForUser(user, groups);
    return {
      principalId: user.userId,
      principalType: "user",
      displayName: user.displayName,
      status: user.status,
      groups: principal.groups,
      permissions: principal.permissions
    };
  }
  const group = await repository.getGroup(ref, scope);
  if (group) {
    return {
      principalId: group.groupId,
      principalType: "group",
      displayName: group.displayName,
      status: group.status
    };
  }
  throw new PlatformAuthError("project principal not found", 404);
}

export async function resolveProjectPrincipalUser(
  repository: PlatformAuthRepository,
  ref: string,
  scope?: Parameters<PlatformAuthRepository["listUsers"]>[0]
): Promise<PlatformAuthStoredUser | null> {
  const directUser = await repository.getUser(ref, scope);
  if (directUser) return directUser;
  return repository.findUser(ref, scope);
}

export async function identitySourceCountsByRealm(
  repository: PlatformAuthRepository,
  sources: PlatformAuthStoredIdentitySource[],
  scope: PlatformTenantScope
): Promise<Map<string, { users: number; groups: number }>> {
  const entries = await mapWithConcurrency(
    sources,
    IDENTITY_SOURCE_COUNT_CONCURRENCY,
    async (source) => [
      source.realmId,
      await identitySourceCounts(repository, source.realmId, scope)
    ] as const
  );
  return new Map(entries);
}

export async function identitySourceCounts(
  repository: PlatformAuthRepository,
  realmId: string,
  scope: PlatformTenantScope
): Promise<{ users: number; groups: number }> {
  const [users, groups] = await Promise.all([
    repository.countUsersByRealm(realmId, scope),
    repository.countGroupsByRealm(realmId, scope)
  ]);
  return { users, groups };
}

export async function publicSessionRecords(
  repository: PlatformAuthRepository,
  sessions: PlatformAuthStoredSession[],
  currentSessionId?: string,
  scope = sessions[0] ? sessionTenantScope(sessions[0]) : undefined
) {
  const usersById = new Map(
    (await repository.listUsersByIds(sessions.map((session) => session.userId), scope))
      .map((user) => [user.userId, publicUser(user)])
  );
  return sessions.map((session) => publicSessionRecord(session, usersById.get(session.userId), currentSessionId));
}

export function normalizeAuthEventLimit(limit: number | undefined): number {
  if (!Number.isFinite(limit) || !limit) return 100;
  return Math.max(1, Math.min(Math.floor(limit), 500));
}

export function updateStoredIdentitySource(
  existing: PlatformAuthStoredIdentitySource,
  request: {
    displayName?: string;
    description?: string;
    status?: PlatformAuthStoredIdentitySource["status"];
    authenticationMode?: PlatformAuthStoredIdentitySource["authenticationMode"];
    userProvisioning?: PlatformAuthStoredIdentitySource["userProvisioning"];
    groupProvisioning?: PlatformAuthStoredIdentitySource["groupProvisioning"];
    managedInPlatform?: boolean;
    loginEnabled?: boolean;
    emailDomains?: string[];
    discoveryUrl?: string;
    issuer?: string;
    clientId?: string;
    authorizationEndpoint?: string;
    tokenEndpoint?: string;
    jwksUri?: string;
    scopes?: string[];
    groupClaim?: string;
    ssoUrl?: string;
    entityId?: string;
    x509Certificate?: string;
    x509CertificateFingerprint?: string;
  }
): PlatformAuthStoredIdentitySource {
  const description = request.description === undefined ? existing.description : cleanOptionalString(request.description);
  const scopes = request.scopes === undefined ? existing.scopes : normalizeList(request.scopes);
  const discoveryUrl = request.discoveryUrl === undefined
    ? request.issuer === undefined ? existing.discoveryUrl : undefined
    : cleanOptionalString(request.discoveryUrl);
  return {
    ...existing,
    displayName: request.displayName === undefined ? existing.displayName : validateDisplayName(request.displayName, existing.name),
    ...(description ? { description } : { description: undefined }),
    status: request.status === "active" || request.status === "disabled" ? request.status : existing.status,
    authenticationMode: request.authenticationMode === "local_password" || request.authenticationMode === "external_sso"
      ? request.authenticationMode
      : existing.authenticationMode,
    userProvisioning: normalizeIdentityProvisioning(request.userProvisioning, existing.userProvisioning),
    groupProvisioning: normalizeIdentityProvisioning(request.groupProvisioning, existing.groupProvisioning),
    managedInPlatform: request.managedInPlatform === undefined ? existing.managedInPlatform : request.managedInPlatform,
    loginEnabled: request.loginEnabled === undefined ? existing.loginEnabled : request.loginEnabled,
    emailDomains: request.emailDomains === undefined ? existing.emailDomains : normalizeEmailDomains(request.emailDomains),
    ...(discoveryUrl ? { discoveryUrl } : { discoveryUrl: undefined }),
    ...optionalSourceField("issuer", request.issuer, existing.issuer),
    ...optionalSourceField("clientId", request.clientId, existing.clientId),
    ...(existing.clientSecretRef ? { clientSecretRef: existing.clientSecretRef } : {}),
    ...optionalSourceField("authorizationEndpoint", request.authorizationEndpoint, existing.authorizationEndpoint),
    ...optionalSourceField("tokenEndpoint", request.tokenEndpoint, existing.tokenEndpoint),
    ...optionalSourceField("jwksUri", request.jwksUri, existing.jwksUri),
    ...(scopes?.length ? { scopes } : { scopes: undefined }),
    ...optionalSourceField("groupClaim", request.groupClaim, existing.groupClaim),
    ...optionalSourceField("ssoUrl", request.ssoUrl, existing.ssoUrl),
    ...optionalSourceField("entityId", request.entityId, existing.entityId),
    ...optionalSourceField("x509Certificate", request.x509Certificate, existing.x509Certificate),
    ...optionalSourceField("x509CertificateFingerprint", request.x509CertificateFingerprint, existing.x509CertificateFingerprint),
    updatedAt: nowIso()
  };
}

export function optionalSourceField<T extends string>(
  field: T,
  requested: unknown,
  existing: string | undefined
): Partial<Record<T, string | undefined>> {
  if (requested === undefined) return existing ? { [field]: existing } as Partial<Record<T, string>> : {};
  const value = cleanOptionalString(requested);
  return { [field]: value } as Partial<Record<T, string | undefined>>;
}

export function normalizeIdentityProvisioning(
  value: unknown,
  fallback: PlatformAuthStoredIdentitySource["userProvisioning"]
): PlatformAuthStoredIdentitySource["userProvisioning"] {
  return value === "platform_managed" || value === "external_managed" || value === "just_in_time" ? value : fallback;
}

export async function persistIdentitySourceWithClientSecret(
  source: PlatformAuthStoredIdentitySource,
  clientSecret: unknown,
  actor: { userId?: string; username?: string; displayName?: string },
  appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  persistSource: (source: PlatformAuthStoredIdentitySource) => Promise<void>,
  options: { label?: string } = {}
): Promise<PlatformAuthStoredIdentitySource> {
  const value = cleanOptionalString(clientSecret);
  if (!value) {
    await persistSource(source);
    return source;
  }
  const ref = identitySourceClientSecretRef(source);
  const persistWithCompensation = () => withCompensatedPlatformSecretPut(
    createPlatformSecretStore(appRoot, storage, persistence),
    {
      ref,
      scope: "platform",
      purpose: "identity_source_client_secret",
      value,
      label: options.label ?? `${source.displayName} client secret`,
      actor
    },
    async (credentialRef) => {
      const sourceWithSecret = {
        ...source,
        clientSecretRef: credentialRef,
        updatedAt: nowIso()
      };
      await persistSource(sourceWithSecret);
      return sourceWithSecret;
    },
    { actor, tenant: { organizationId: source.organizationId, spaceId: source.defaultSpaceId } }
  );
  return persistence?.withAdvisoryLock
    ? persistence.withAdvisoryLock(`identity-source-client-secret:${ref}`, persistWithCompensation)
    : persistWithCompensation();
}

export async function deleteIdentitySourceWithClientSecret(
  source: PlatformAuthStoredIdentitySource,
  actor: { userId?: string; username?: string; displayName?: string },
  appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  deleteSource: () => Promise<void>
): Promise<boolean> {
  if (!source.clientSecretRef) {
    await deleteSource();
    return false;
  }
  const ref = source.clientSecretRef.ref;
  const deleteWithCompensation = () => withCompensatedPlatformSecretDelete(
    createPlatformSecretStore(appRoot, storage, persistence),
    source.clientSecretRef!,
    async () => {
      await deleteSource();
      return true;
    },
    { actor, tenant: { organizationId: source.organizationId, spaceId: source.defaultSpaceId } }
  );
  return persistence?.withAdvisoryLock
    ? persistence.withAdvisoryLock(`identity-source-client-secret:${ref}`, deleteWithCompensation)
    : deleteWithCompensation();
}

export async function ensureGoogleIdentitySource(
  repository: PlatformAuthRepository,
  appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  httpFetch: typeof fetch
): Promise<void> {
  const config = googleIdentitySourceConfig();
  if (!config) return;
  const googleTenant = platformSystemTenantScope();
  const existing = await repository.getIdentitySource(GOOGLE_IDENTITY_SOURCE_ID, googleTenant);
  const actor: PlatformAuthUser = {
    userId: "system:google-oidc",
    username: "system",
    displayName: "System",
    organizationId: googleTenant.organizationId,
    defaultSpaceId: googleTenant.spaceId,
    status: "active",
    roles: [],
    groups: [],
    permissions: [],
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
  const source = existing && existing.type !== "internal"
    ? googleIdentitySourceFromExisting(existing, config)
    : createStoredPlatformAuthIdentitySource({
        name: GOOGLE_IDENTITY_SOURCE_ID,
        realmId: GOOGLE_IDENTITY_SOURCE_ID,
        displayName: "Google",
        description: "Google OAuth / OIDC sign-in",
        type: "oidc",
        status: "active",
        authenticationMode: "external_sso",
        userProvisioning: "just_in_time",
        groupProvisioning: "external_managed",
        managedInPlatform: true,
        loginEnabled: true,
        issuer: GOOGLE_OIDC_ISSUER,
        discoveryUrl: `${GOOGLE_OIDC_ISSUER}/.well-known/openid-configuration`,
        clientId: config.clientId,
        authorizationEndpoint: GOOGLE_OIDC_AUTHORIZATION_ENDPOINT,
        tokenEndpoint: GOOGLE_OIDC_TOKEN_ENDPOINT,
        jwksUri: GOOGLE_OIDC_JWKS_URI,
        scopes: ["openid", "email", "profile"],
        ...(config.emailDomains.length ? { emailDomains: config.emailDomains } : {})
      }, { actor });
  const stableSource = {
    ...source,
    sourceId: existing?.sourceId ?? GOOGLE_IDENTITY_SOURCE_ID,
    realmId: GOOGLE_IDENTITY_SOURCE_ID
  };
  const prepared = await withOidcDiscovery(stableSource, httpFetch);
  if (existing && existing.type !== "internal") {
    await persistIdentitySourceWithClientSecret(
      prepared,
      config.clientSecret,
      actor,
      appRoot,
      storage,
      persistence,
      (candidate) => repository.updateIdentitySource(candidate),
      { label: "Google client secret" }
    );
    return;
  }
  try {
    await persistIdentitySourceWithClientSecret(
      prepared,
      config.clientSecret,
      actor,
      appRoot,
      storage,
      persistence,
      (candidate) => repository.createIdentitySource(candidate),
      { label: "Google client secret" }
    );
  } catch (error) {
    if (!(error instanceof PlatformAuthError) || error.status !== 409) throw error;
    const raced = await repository.getIdentitySource(GOOGLE_IDENTITY_SOURCE_ID, googleTenant);
    if (!raced || raced.type === "internal") throw error;
    await persistIdentitySourceWithClientSecret(
      await withOidcDiscovery(googleIdentitySourceFromExisting(raced, config), httpFetch),
      config.clientSecret,
      actor,
      appRoot,
      storage,
      persistence,
      (candidate) => repository.updateIdentitySource(candidate),
      { label: "Google client secret" }
    );
  }
}

export function googleIdentitySourceFromExisting(
  existing: PlatformAuthStoredIdentitySource,
  config: { clientId: string; emailDomains: string[] }
): PlatformAuthStoredIdentitySource {
  return {
    ...existing,
    sourceId: existing.sourceId,
    realmId: GOOGLE_IDENTITY_SOURCE_ID,
    name: existing.name || GOOGLE_IDENTITY_SOURCE_ID,
    displayName: existing.displayName || "Google",
    description: existing.description || "Google OAuth / OIDC sign-in",
    type: "oidc",
    status: "active",
    authenticationMode: "external_sso",
    userProvisioning: "just_in_time",
    groupProvisioning: existing.groupProvisioning || "external_managed",
    managedInPlatform: true,
    loginEnabled: true,
    issuer: GOOGLE_OIDC_ISSUER,
    discoveryUrl: `${GOOGLE_OIDC_ISSUER}/.well-known/openid-configuration`,
    clientId: config.clientId,
    authorizationEndpoint: GOOGLE_OIDC_AUTHORIZATION_ENDPOINT,
    tokenEndpoint: GOOGLE_OIDC_TOKEN_ENDPOINT,
    jwksUri: GOOGLE_OIDC_JWKS_URI,
    scopes: ["openid", "email", "profile"],
    ...(config.emailDomains.length ? { emailDomains: config.emailDomains } : { emailDomains: undefined }),
    updatedAt: nowIso()
  };
}

export function googleIdentitySourceConfig(): { clientId: string; clientSecret: string; emailDomains: string[] } | null {
  const clientId = cleanOptionalString(process.env.GOOGLE_OAUTH_CLIENT_ID);
  const clientSecret = cleanOptionalString(process.env.GOOGLE_OAUTH_CLIENT_SECRET);
  if (!clientId || !clientSecret) return null;
  return {
    clientId,
    clientSecret,
    emailDomains: normalizeEmailDomains(process.env.GOOGLE_OAUTH_ALLOWED_DOMAINS?.split(",") ?? [])
  };
}

export function identitySourceClientSecretRef(source: Pick<PlatformAuthStoredIdentitySource, "sourceId" | "realmId">): string {
  return safeSecretRefSegment(`auth:identity-source:${source.sourceId || source.realmId}:client-secret`);
}
