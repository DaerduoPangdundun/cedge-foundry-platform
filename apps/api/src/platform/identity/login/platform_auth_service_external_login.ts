import type { IncomingMessage } from "node:http";
import { createHmac, createPublicKey, createVerify, randomBytes, randomUUID } from "node:crypto";
type CryptoJsonWebKey = JsonWebKey & Record<string, unknown> & { kid?: string };
import {
  SAML,
  ValidateInResponseTo,
  type CacheItem as SamlCacheItem,
  type CacheProvider as SamlCacheProvider,
  type Profile as SamlProfile
} from "@node-saml/node-saml";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  type VerifiedAuthenticationResponse,
  type VerifiedRegistrationResponse,
  type WebAuthnCredential
} from "@simplewebauthn/server";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformRateLimitService } from "../../../core/limits/platform_rate_limit.js";
import {
  decodeBoundedBase64Url,
  decodeBoundedBase64UrlJson,
  PLATFORM_EXTERNAL_ID_TOKEN_MAX_ENCODED_CHARS,
  PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS
} from "../../../core/limits/platform_bounded_encoding.js";
import {
  envFlag,
  envValue,
  PLATFORM_AUTH_DEV_ADMIN_BYPASS_ENV_FLAG,
  PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME_ENV_FLAG,
  PLATFORM_AUTH_DEV_ADMIN_EMAIL_ENV_FLAG,
  PLATFORM_AUTH_DEV_ADMIN_PASSWORD_ENV_FLAG,
  PLATFORM_AUTH_DEV_ADMIN_USERNAME_ENV_FLAG
} from "../../../core/runtime/runtime_env.js";
import {
  createPlatformSecretStore,
  safeSecretRefSegment
} from "../../secrets/platform_secret_store.js";
import {
  configurePlatformAuthSessionSecret,
  constantTimeStringEqual,
  headerText,
  requestIp,
  sessionCredentialFromRequest,
  verifySessionToken
} from "../sessions/platform_auth_session_model.js";
import type {
  PlatformProjectPrincipalDirectoryResponse,
  PlatformProjectPrincipalRecord
} from "#shared/projects";
import {
  assertActiveUser,
  assertPlatformPermission,
  defaultPlatformAuthIdentitySource,
  DEFAULT_PLATFORM_AUTH_REALM_ID,
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  hasPlatformPermission,
  nextUpdatedAt,
  normalizeId,
  normalizeList,
  nowIso,
  PASSWORD_ALGORITHM,
  PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  PlatformAuthError,
  publicApiKey,
  platformAuthAuthorizationModel,
  publicGroup,
  publicIdentitySource,
  publicMfaSummary,
  publicSessionRecord,
  publicServiceAccount,
  publicUser,
  validateDisplayName,
  validateEmail,
  validateServiceAccountName,
  validateUsername,
  type PlatformAuthAuthorizationModelResponse,
  type PlatformAuthExternalIdentity,
  type PlatformAuthExternalLoginCallbackResponse,
  type PlatformAuthExternalLoginStartResponse,
  type PlatformAuthLoginOptionsResponse,
  type PlatformAuthRequestContext,
  type PlatformAuthService,
  type PlatformAuthStoredGroup,
  type PlatformAuthStoredApiKey,
  type PlatformAuthStoredIdentitySource,
  type PlatformAuthStoredMfaState,
  type PlatformAuthStoredSession,
  type PlatformAuthStoredServiceAccount,
  type PlatformAuthStoredWebAuthnCredential,
  type PlatformAuthStoredUser,
  type PlatformAuthUser
} from "../model/platform_auth_model.js";
import { createPlatformAuthApiKeyMaterial } from "../credentials/platform_auth_api_keys.js";
import {
  platformAuthHttpUrl,
  platformAuthExternalRequest,
  readPlatformAuthJsonObject
} from "./platform_auth_external_http.js";
import {
  createPlatformAuthRepository,
  type PlatformAuthRepository
} from "../repositories/platform_auth_repository.js";
import {
  hashPlatformAuthPassword as hashPassword,
  platformAuthPasswordPolicyRisk,
  verifyPlatformAuthPassword as verifyPassword
} from "../credentials/platform_auth_password.js";
import {
  createTotpSecret,
  totpOtpauthUrl,
  verifyTotpCode
} from "../credentials/platform_auth_totp.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { listScopedIdentitySources } from "../administration/platform_auth_identity_source_reads.js";
import { sealNativeSsoRequest } from "./platform_auth_native_sso.js";
import type { PlatformAuthNativeSsoStartRequest } from "#shared/identity";
import {
  cleanOptionalString,
  createStoredPlatformAuthGroup,
  createStoredPlatformAuthIdentitySource,
  createStoredPlatformAuthUser,
  identitySourceTenantScope,
  normalizeEmailDomains,
  normalizeGroupDescription,
  platformAuthStatus,
  resolvePlatformAuthRequest,
  sessionTenantScope,
  userTenantScope
} from "../service/platform_auth_service_helpers.js";

export function loginRequestTenantScope(request: object): PlatformTenantScope {
  const candidate = request as { organizationId?: unknown; spaceId?: unknown };
  const organizationId = typeof candidate.organizationId === "string" ? candidate.organizationId.trim() : "";
  const spaceId = typeof candidate.spaceId === "string" ? candidate.spaceId.trim() : "";
  if (!organizationId || !spaceId) {
    throw new PlatformAuthError("organizationId and spaceId are required for login routing", 400);
  }
  return { organizationId, spaceId };
}

export async function resolveLoginIdentitySource(
  repository: PlatformAuthRepository,
  login: string,
  scope: PlatformTenantScope
): Promise<PlatformAuthStoredIdentitySource> {
  const tenant = platformTenantScope(scope);
  const [sources, user] = await Promise.all([
    listScopedIdentitySources(repository, tenant),
    repository.findUser(login, tenant)
  ]);
  const internal = sources.find((source) => source.realmId === "internal" || source.type === "internal")
    ?? defaultPlatformAuthIdentitySource();
  if (user) {
    return sources.find((source) => source.realmId === user.realmId) ?? internal;
  }
  const domain = emailDomain(login);
  if (!domain) return internal;
  return sources.find((source) =>
    source.status === "active" &&
    source.loginEnabled &&
    source.authenticationMode === "external_sso" &&
    source.type !== "internal" &&
    source.organizationId === tenant.organizationId &&
    source.defaultSpaceId === tenant.spaceId &&
    matchesIdentitySourceDomain(source, domain)
  ) ?? internal;
}


export function loginOptionsResponse(
  identifier: string,
  source: PlatformAuthStoredIdentitySource,
  scope: PlatformTenantScope
): PlatformAuthLoginOptionsResponse {
  const tenant = platformTenantScope(scope);
  const external = source.authenticationMode === "external_sso" && source.type !== "internal" && source.status === "active" && source.loginEnabled;
  const localPassword = source.authenticationMode === "local_password" && source.type === "internal" && source.status === "active" && source.loginEnabled;
  return {
    ok: true,
    identifier,
    method: external ? "external_sso" : "local_password",
    passwordLoginEnabled: localPassword,
    externalLoginEnabled: external,
    identitySource: loginOptionsIdentitySource(source),
    ...(external ? { externalLoginUrl: externalLoginStartPath(source, tenant, identifier) } : {})
  };
}

export function loginOptionsIdentitySource(source: PlatformAuthStoredIdentitySource): PlatformAuthLoginOptionsResponse["identitySource"] {
  return {
    sourceId: source.sourceId,
    realmId: source.realmId,
    displayName: source.displayName,
    type: source.type,
    authenticationMode: source.authenticationMode
  };
}

export function externalLoginStartPath(
  source: PlatformAuthStoredIdentitySource,
  scope: PlatformTenantScope,
  loginHint?: string
): string {
  const tenant = platformTenantScope(scope);
  const params = new URLSearchParams({
    organizationId: tenant.organizationId,
    spaceId: tenant.spaceId
  });
  const hint = cleanOptionalString(loginHint);
  if (hint) params.set("login_hint", hint);
  const query = params.toString();
  return `/api/auth/sso/${encodeURIComponent(source.sourceId)}/start${query ? `?${query}` : ""}`;
}

export function assertExternalLoginSource(source: PlatformAuthStoredIdentitySource): void {
  if (source.type === "internal" || source.authenticationMode !== "external_sso") {
    throw new PlatformAuthError("identity source does not support external login", 409);
  }
  if (source.status !== "active" || !source.loginEnabled) {
    throw new PlatformAuthError("identity source login is disabled", 409);
  }
  if ((source.type === "oidc" || source.type === "adfs") && (
    !source.authorizationEndpoint ||
    !source.tokenEndpoint ||
    !source.jwksUri ||
    !source.clientId
  )) {
    throw new PlatformAuthError("OIDC identity source requires authorization, token, and JWKS endpoints plus a client id", 409);
  }
  if (source.type === "oidc" || source.type === "adfs") {
    configuredAbsoluteUrl(source.authorizationEndpoint, "OIDC authorization endpoint is invalid");
    configuredAbsoluteUrl(source.tokenEndpoint, "OIDC token endpoint is invalid");
    configuredAbsoluteUrl(source.jwksUri, "OIDC JWKS URI is invalid");
  }
  if (source.type === "saml" && (!source.ssoUrl || !source.x509Certificate)) {
    throw new PlatformAuthError("SAML identity source requires an SSO URL and IdP signing certificate", 409);
  }
  if (source.type === "saml") configuredAbsoluteUrl(source.ssoUrl, "SAML SSO URL is invalid");
}

export async function externalLoginStartResponse(
  source: PlatformAuthStoredIdentitySource,
  request: {
    organizationId: string;
    spaceId: string;
    usernameOrEmail?: string;
    loginHint?: string;
    returnTo?: string;
    native?: PlatformAuthNativeSsoStartRequest;
  },
  origin: string,
  secret: string
): Promise<PlatformAuthExternalLoginStartResponse> {
  const tenant = loginRequestTenantScope(request);
  if (source.organizationId !== tenant.organizationId || source.defaultSpaceId !== tenant.spaceId) {
    throw new PlatformAuthError("identity source not found", 404);
  }
  const protocol = source.type === "saml" ? "saml" : "oidc";
  const callbackUrl = `${origin}/api/auth/sso/${encodeURIComponent(source.sourceId)}/callback`;
  const loginHint = cleanOptionalString(request.loginHint) ?? cleanOptionalString(request.usernameOrEmail);
  const statePayload = {
    version: 2,
    stateId: randomBytes(18).toString("base64url"),
    sourceId: source.sourceId,
    realmId: source.realmId,
    organizationId: tenant.organizationId,
    spaceId: tenant.spaceId,
    nonce: randomBytes(18).toString("base64url"),
    ...(request.native ? { nativeRequest: sealNativeSsoRequest(request.native, secret) } : {}),
    ...(cleanReturnTo(request.returnTo) ? { returnTo: cleanReturnTo(request.returnTo) } : {}),
    issuedAt: nowIso(),
    expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString()
  };
  const state = signExternalLoginState(statePayload, secret);
  const redirectUrl = protocol === "saml"
    ? await samlRedirectUrl(source, callbackUrl, state)
    : oidcRedirectUrl(source, callbackUrl, state, statePayload.nonce, loginHint);
  return {
    ok: true,
    protocol,
    identitySource: {
      sourceId: source.sourceId,
      realmId: source.realmId,
      displayName: source.displayName,
      type: source.type,
      authenticationMode: source.authenticationMode
    },
    redirectUrl,
    callbackUrl,
    state,
    nonce: statePayload.nonce,
    expiresAt: statePayload.expiresAt
  };
}

export function oidcRedirectUrl(
  source: PlatformAuthStoredIdentitySource,
  callbackUrl: string,
  state: string,
  nonce: string,
  loginHint?: string
): string {
  const url = configuredAbsoluteUrl(source.authorizationEndpoint, "OIDC authorization endpoint is invalid");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", source.clientId ?? "");
  url.searchParams.set("redirect_uri", callbackUrl);
  url.searchParams.set("scope", source.scopes?.length ? source.scopes.join(" ") : "openid profile email");
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  if (loginHint) url.searchParams.set("login_hint", loginHint);
  return url.toString();
}

export async function samlRedirectUrl(source: PlatformAuthStoredIdentitySource, callbackUrl: string, state: string): Promise<string> {
  return samlClient(source, callbackUrl).getAuthorizeUrlAsync(state, undefined, {});
}

const SAML_REQUEST_ID_TTL_MS = 10 * 60 * 1000;
const SAML_REQUEST_ID_CACHE_LIMIT = 1_000;
const SAML_REQUEST_CACHE_REGISTRY_LIMIT = 1_000;
const samlRequestCaches = new Map<string, BoundedSamlRequestCache>();

export function samlClient(source: PlatformAuthStoredIdentitySource, callbackUrl: string): SAML {
  const entryPoint = configuredAbsoluteUrl(source.ssoUrl, "SAML SSO URL is invalid").toString();
  const issuer = cleanOptionalString(source.entityId) ?? callbackUrl;
  return new SAML({
    callbackUrl,
    entryPoint,
    issuer,
    audience: issuer,
    idpCert: samlIdpCertificate(source),
    ...(source.issuer ? { idpIssuer: source.issuer } : {}),
    validateInResponseTo: ValidateInResponseTo.always,
    requestIdExpirationPeriodMs: SAML_REQUEST_ID_TTL_MS,
    cacheProvider: samlRequestCache(source, callbackUrl),
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: true,
    acceptedClockSkewMs: 120000,
    signatureAlgorithm: "sha256",
    digestAlgorithm: "sha256"
  });
}

function samlRequestCache(source: PlatformAuthStoredIdentitySource, callbackUrl: string): SamlCacheProvider {
  const key = JSON.stringify([
    source.organizationId ?? "",
    source.defaultSpaceId ?? "",
    source.sourceId,
    callbackUrl
  ]);
  let cache = samlRequestCaches.get(key);
  if (!cache) {
    if (samlRequestCaches.size >= SAML_REQUEST_CACHE_REGISTRY_LIMIT) {
      for (const [candidateKey, candidate] of samlRequestCaches) {
        if (candidate.reclaimable()) samlRequestCaches.delete(candidateKey);
      }
    }
    if (samlRequestCaches.size >= SAML_REQUEST_CACHE_REGISTRY_LIMIT) {
      throw new Error("SAML request cache registry capacity exceeded");
    }
    cache = new BoundedSamlRequestCache(SAML_REQUEST_ID_TTL_MS, SAML_REQUEST_ID_CACHE_LIMIT);
    samlRequestCaches.set(key, cache);
  }
  return cache;
}

class BoundedSamlRequestCache implements SamlCacheProvider {
  private readonly entries = new Map<string, SamlCacheItem>();
  private lastAccessedAt = Date.now();

  constructor(private readonly ttlMs: number, private readonly limit: number) {}

  async saveAsync(key: string, value: string): Promise<SamlCacheItem | null> {
    this.lastAccessedAt = Date.now();
    this.prune();
    if (this.entries.has(key)) return null;
    if (this.entries.size >= this.limit) throw new Error("SAML request ID cache capacity exceeded");
    const item = { value, createdAt: Date.now() };
    this.entries.set(key, item);
    return item;
  }

  async getAsync(key: string): Promise<string | null> {
    this.lastAccessedAt = Date.now();
    this.prune();
    return this.entries.get(key)?.value ?? null;
  }

  async removeAsync(key: string | null): Promise<string | null> {
    this.lastAccessedAt = Date.now();
    if (!key || !this.entries.delete(key)) return null;
    return key;
  }

  reclaimable(now = Date.now()): boolean {
    this.prune(now);
    return this.entries.size === 0 && now - this.lastAccessedAt >= this.ttlMs;
  }

  private prune(now = Date.now()): void {
    const cutoff = now - this.ttlMs;
    for (const [key, item] of this.entries) {
      if (item.createdAt <= cutoff) this.entries.delete(key);
    }
  }
}

export function samlIdpCertificate(source: PlatformAuthStoredIdentitySource): string {
  const certificate = cleanOptionalString(source.x509Certificate);
  if (!certificate) throw new PlatformAuthError("SAML identity source requires an IdP signing certificate", 409);
  return certificate.replace(/\\n/g, "\n");
}

export function configuredAbsoluteUrl(value: string | undefined, message: string): URL {
  return platformAuthHttpUrl(value, message);
}

export function signExternalLoginState(payload: Record<string, unknown>, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${signature}`;
}

export interface ExternalLoginStatePayload {
  version: 2;
  stateId: string;
  sourceId: string;
  realmId: string;
  organizationId: string;
  spaceId: string;
  nonce: string;
  returnTo?: string;
  nativeRequest?: string;
  issuedAt: string;
  expiresAt: string;
}

export interface OidcTokenSet {
  idToken: string;
  accessToken?: string;
  tokenType?: string;
  expiresIn?: number;
}

export type OidcClaims = Record<string, unknown> & {
  sub?: unknown;
  email?: unknown;
  email_verified?: unknown;
  preferred_username?: unknown;
  name?: unknown;
  given_name?: unknown;
  family_name?: unknown;
  iss?: unknown;
  aud?: unknown;
  exp?: unknown;
  nonce?: unknown;
};

export function verifyExternalLoginState(stateInput: unknown, secret: string): ExternalLoginStatePayload {
  const state = cleanOptionalString(stateInput);
  if (!state) throw new PlatformAuthError("external login state is required", 400);
  if (state.length > PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS) {
    throw new PlatformAuthError("external login state is invalid", 401);
  }
  const parts = state.split(".");
  if (parts.length !== 2) throw new PlatformAuthError("external login state is invalid", 401);
  const [body, signature] = parts;
  if (!body || !signature) throw new PlatformAuthError("external login state is invalid", 401);
  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  if (!constantTimeStringEqual(signature, expected)) {
    throw new PlatformAuthError("external login state signature is invalid", 401);
  }
  let payload: Record<string, unknown>;
  try {
    payload = decodeBoundedBase64UrlJson(
      body,
      PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS,
      "external login state payload"
    ) as Record<string, unknown>;
  } catch {
    throw new PlatformAuthError("external login state payload is invalid", 401);
  }
  const parsed = externalLoginStatePayload(payload);
  if (Date.parse(parsed.expiresAt) <= Date.now()) {
    throw new PlatformAuthError("external login state has expired", 401);
  }
  return parsed;
}

export function externalLoginStatePayload(payload: Record<string, unknown>): ExternalLoginStatePayload {
  const stateId = claimString(payload.stateId);
  const sourceId = claimString(payload.sourceId);
  const realmId = claimString(payload.realmId);
  const organizationId = claimString(payload.organizationId);
  const spaceId = claimString(payload.spaceId);
  const nonce = claimString(payload.nonce);
  const issuedAt = claimString(payload.issuedAt);
  const expiresAt = claimString(payload.expiresAt);
  if (
    payload.version !== 2
    || !stateId
    || !sourceId
    || !realmId
    || !organizationId
    || !spaceId
    || !nonce
    || !issuedAt
    || !expiresAt
  ) {
    throw new PlatformAuthError("external login state payload is invalid", 401);
  }
  return {
    version: 2,
    stateId,
    sourceId,
    realmId,
    organizationId,
    spaceId,
    nonce,
    issuedAt,
    expiresAt,
    ...(claimString(payload.nativeRequest) ? { nativeRequest: claimString(payload.nativeRequest) } : {}),
    ...(cleanReturnTo(payload.returnTo) ? { returnTo: cleanReturnTo(payload.returnTo) } : {})
  };
}

export async function validateSamlLoginResponse(
  source: PlatformAuthStoredIdentitySource,
  request: { samlResponse?: string; relayState?: string; state?: string },
  callbackUrl: string
): Promise<OidcClaims> {
  const samlResponse = cleanOptionalString(request.samlResponse);
  if (!samlResponse) throw new PlatformAuthError("SAMLResponse is required", 400);
  try {
    const result = await samlClient(source, callbackUrl).validatePostResponseAsync({
      SAMLResponse: samlResponse,
      ...(request.relayState ?? request.state ? { RelayState: request.relayState ?? request.state ?? "" } : {})
    });
    if (result.loggedOut || !result.profile) {
      throw new PlatformAuthError("SAML response did not contain an authenticated profile", 401);
    }
    return samlProfileClaims(source, result.profile);
  } catch (error) {
    if (error instanceof PlatformAuthError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new PlatformAuthError(`SAML response validation failed: ${message}`, 401);
  }
}

export function samlProfileClaims(source: PlatformAuthStoredIdentitySource, profile: SamlProfile): OidcClaims {
  const subject = claimString(profile.nameID);
  if (!subject) throw new PlatformAuthError("SAML subject is required", 401);
  const issuer = claimString(profile.issuer);
  if (source.issuer && issuer !== source.issuer) throw new PlatformAuthError("SAML issuer mismatch", 401);
  const claims: OidcClaims = {
    ...profile,
    sub: subject,
    ...(issuer ? { iss: issuer } : {})
  };
  const email = firstProfileClaim(profile, [
    "email",
    "mail",
    "emailAddress",
    "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress"
  ]);
  if (email) claims.email = email;
  const preferredUsername = firstProfileClaim(profile, [
    "preferred_username",
    "username",
    "uid",
    "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name"
  ]);
  if (preferredUsername) claims.preferred_username = preferredUsername;
  const displayName = firstProfileClaim(profile, [
    "name",
    "displayName",
    "cn",
    "http://schemas.microsoft.com/identity/claims/displayname"
  ]);
  if (displayName) claims.name = displayName;
  if (claims.groups === undefined) {
    const groups = profile.groups
      ?? profile.Groups
      ?? profile.memberOf
      ?? profile["http://schemas.microsoft.com/ws/2008/06/identity/claims/groups"];
    if (groups !== undefined) claims.groups = groups;
  }
  return claims;
}

export function firstProfileClaim(profile: SamlProfile, names: string[]): string | undefined {
  for (const name of names) {
    const value = profile[name];
    const text = Array.isArray(value) ? claimString(value[0]) : claimString(value);
    if (text) return text;
  }
  return undefined;
}

export async function oidcClaimsFromCallback(
  source: PlatformAuthStoredIdentitySource,
  codeValue: unknown,
  nonce: string,
  callbackUrl: string,
  appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  httpFetch: typeof fetch
): Promise<OidcClaims> {
  const code = cleanOptionalString(codeValue);
  if (!code) throw new PlatformAuthError("authorization code is required", 400);
  const tokenSet = await exchangeOidcAuthorizationCode(source, code, callbackUrl, appRoot, storage, persistence, httpFetch);
  return verifyOidcIdToken(source, tokenSet.idToken, nonce, httpFetch);
}

export async function exchangeOidcAuthorizationCode(
  source: PlatformAuthStoredIdentitySource,
  code: string,
  callbackUrl: string,
  appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  httpFetch: typeof fetch
): Promise<OidcTokenSet> {
  if (!source.tokenEndpoint) throw new PlatformAuthError("OIDC identity source requires token endpoint", 409);
  const params = new URLSearchParams();
  params.set("grant_type", "authorization_code");
  params.set("code", code);
  params.set("redirect_uri", callbackUrl);
  params.set("client_id", source.clientId ?? "");
  const clientSecret = source.clientSecretRef
    ? await createPlatformSecretStore(appRoot, storage, persistence).getSecret(source.clientSecretRef, {
        organizationId: source.organizationId,
        spaceId: source.defaultSpaceId
      })
    : null;
  if (clientSecret) params.set("client_secret", clientSecret);
  const response = await httpFetch(source.tokenEndpoint, platformAuthExternalRequest({
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json"
    },
    body: params.toString()
  }));
  const body = await readPlatformAuthJsonObject(response, "OIDC token exchange");
  if (!response.ok) {
    throw new PlatformAuthError(`OIDC token exchange failed: ${claimString(body.error_description) ?? claimString(body.error) ?? response.status}`, 401);
  }
  const idToken = claimString(body.id_token);
  if (!idToken) throw new PlatformAuthError("OIDC token response did not include id_token", 401);
  return {
    idToken,
    ...(claimString(body.access_token) ? { accessToken: claimString(body.access_token) } : {}),
    ...(claimString(body.token_type) ? { tokenType: claimString(body.token_type) } : {}),
    ...(typeof body.expires_in === "number" ? { expiresIn: body.expires_in } : {})
  };
}

export async function verifyOidcIdToken(
  source: PlatformAuthStoredIdentitySource,
  idToken: string,
  nonce: string,
  httpFetch: typeof fetch
): Promise<OidcClaims> {
  if (idToken.length > PLATFORM_EXTERNAL_ID_TOKEN_MAX_ENCODED_CHARS) {
    throw new PlatformAuthError("OIDC id_token is invalid", 401);
  }
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new PlatformAuthError("OIDC id_token is invalid", 401);
  const [headerPart, payloadPart, signaturePart] = parts;
  const header = decodeJwtObject(headerPart);
  const claims = decodeJwtObject(payloadPart) as OidcClaims;
  if (header.alg !== "RS256") throw new PlatformAuthError("OIDC id_token must use RS256", 401);
  if (source.issuer && claimString(claims.iss) !== source.issuer) throw new PlatformAuthError("OIDC issuer mismatch", 401);
  if (!audienceMatches(claims.aud, source.clientId)) throw new PlatformAuthError("OIDC audience mismatch", 401);
  if (claimString(claims.nonce) !== nonce) throw new PlatformAuthError("OIDC nonce mismatch", 401);
  const exp = typeof claims.exp === "number" ? claims.exp : Number(claims.exp);
  if (!Number.isFinite(exp) || exp * 1000 <= Date.now()) throw new PlatformAuthError("OIDC id_token has expired", 401);
  if (!source.jwksUri) throw new PlatformAuthError("OIDC identity source requires JWKS URI", 409);
  const jwk = await oidcSigningJwk(source.jwksUri, claimString(header.kid), httpFetch);
  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${headerPart}.${payloadPart}`);
  verifier.end();
  const key = createPublicKey({ key: jwk, format: "jwk" });
  let signature: Buffer;
  try {
    signature = decodeBoundedBase64Url(
      signaturePart,
      PLATFORM_EXTERNAL_ID_TOKEN_MAX_ENCODED_CHARS,
      "OIDC id_token signature"
    );
  } catch {
    throw new PlatformAuthError("OIDC id_token is invalid", 401);
  }
  if (!verifier.verify(key, signature)) {
    throw new PlatformAuthError("OIDC id_token signature is invalid", 401);
  }
  if (!claimString(claims.sub)) throw new PlatformAuthError("OIDC id_token is missing subject", 401);
  return claims;
}

export function decodeJwtObject(part: string): Record<string, unknown> {
  try {
    const value = decodeBoundedBase64UrlJson(
      part,
      PLATFORM_EXTERNAL_ID_TOKEN_MAX_ENCODED_CHARS,
      "OIDC id_token part"
    );
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch {
    throw new PlatformAuthError("OIDC id_token is invalid", 401);
  }
}

export function audienceMatches(aud: unknown, clientId: string | undefined): boolean {
  if (!clientId) return false;
  if (typeof aud === "string") return aud === clientId;
  return Array.isArray(aud) && aud.some((item) => item === clientId);
}

export async function oidcSigningJwk(jwksUri: string, kid: string | undefined, httpFetch: typeof fetch): Promise<CryptoJsonWebKey> {
  const response = await httpFetch(jwksUri, platformAuthExternalRequest({
    method: "GET",
    headers: { Accept: "application/json" }
  }));
  const body = await readPlatformAuthJsonObject(response, "OIDC JWKS");
  if (!response.ok) throw new PlatformAuthError(`OIDC JWKS fetch failed: ${response.status}`, 401);
  const keys = Array.isArray(body.keys) ? body.keys.filter((item): item is CryptoJsonWebKey => Boolean(item && typeof item === "object")) : [];
  const key = kid
    ? keys.find((item) => item.kid === kid)
    : keys.length === 1 ? keys[0] : undefined;
  if (!key) throw new PlatformAuthError("OIDC signing key was not found", 401);
  return key;
}

export interface PlatformAuthExternalUserProvisioningResult {
  user: PlatformAuthStoredUser;
  userOperation: "create" | "update";
  expectedUserUpdatedAt?: string;
  createdGroups: PlatformAuthStoredGroup[];
  subject: string;
}

export async function findOrProvisionExternalUser(
  repository: PlatformAuthRepository,
  source: PlatformAuthStoredIdentitySource,
  claims: OidcClaims
): Promise<PlatformAuthExternalUserProvisioningResult> {
  const subject = claimString(claims.sub);
  if (!subject) throw new PlatformAuthError("OIDC subject is required", 401);
  const email = claimString(claims.email);
  const externalIdentity = externalIdentityForClaims(source, claims);
  const sourceScope = identitySourceTenantScope(source);
  const createdGroups: PlatformAuthStoredGroup[] = [];
  const externalGroupRefs = await externalGroupRefsForClaims(repository, source, claims, createdGroups);
  const existingByExternalIdentity = await repository.findUserByExternalIdentity(source.sourceId, subject, sourceScope);
  if (existingByExternalIdentity) {
    if (existingByExternalIdentity.realmId !== source.realmId) {
      throw new PlatformAuthError("external user belongs to another identity source", 409);
    }
    return updateExistingExternalUser(existingByExternalIdentity, source, claims, externalIdentity, externalGroupRefs, createdGroups, subject);
  }

  const existing = email ? await repository.findUser(email, sourceScope) : null;
  if (existing) {
    if (existing.realmId !== source.realmId) throw new PlatformAuthError("external user email belongs to another identity source", 409);
    return updateExistingExternalUser(existing, source, claims, externalIdentity, externalGroupRefs, createdGroups, subject);
  }
  if (source.userProvisioning !== "just_in_time") {
    throw new PlatformAuthError("user is not provisioned for this identity source", 403);
  }
  const username = await availableExternalUsername(repository, claims, source);
  const user = await createStoredPlatformAuthUser({
    username,
    ...(email ? { email } : {}),
    displayName: externalDisplayName(claims, username),
    password: `external-${randomBytes(18).toString("base64url")}`,
    realmId: source.realmId,
    roles: ["operator"],
    ...(externalGroupRefs !== undefined ? { groups: externalGroupRefs } : {}),
    permissions: []
  }, {
    admin: false,
    actor: {
      userId: `identity-source:${source.sourceId}`,
      username: source.name,
      displayName: source.displayName,
      realmId: source.realmId,
      organizationId: source.organizationId,
      defaultSpaceId: source.defaultSpaceId,
      status: "active",
      roles: [],
      groups: [],
      permissions: [],
      createdAt: source.createdAt,
      updatedAt: source.updatedAt
    }
  });
  user.externalIdentities = [externalIdentity];
  return {
    user,
    userOperation: "create",
    createdGroups,
    subject
  };
}

async function updateExistingExternalUser(
  existing: PlatformAuthStoredUser,
  source: PlatformAuthStoredIdentitySource,
  claims: OidcClaims,
  externalIdentity: PlatformAuthExternalIdentity,
  externalGroupRefs: string[] | undefined,
  createdGroups: PlatformAuthStoredGroup[],
  subject: string
): Promise<PlatformAuthExternalUserProvisioningResult> {
  const updated = updateExternalUserFromClaims(existing, source, claims, externalIdentity, externalGroupRefs);
  return {
    user: updated,
    userOperation: "update",
    expectedUserUpdatedAt: existing.updatedAt,
    createdGroups,
    subject
  };
}

export function externalIdentityForClaims(
  source: PlatformAuthStoredIdentitySource,
  claims: OidcClaims
): PlatformAuthExternalIdentity {
  const subject = claimString(claims.sub);
  if (!subject) throw new PlatformAuthError("OIDC subject is required", 401);
  const now = nowIso();
  return {
    sourceId: source.sourceId,
    realmId: source.realmId,
    subject,
    ...(source.issuer ? { issuer: source.issuer } : {}),
    ...(claimString(claims.email) ? { email: claimString(claims.email) } : {}),
    linkedAt: now,
    lastLoginAt: now
  };
}

export function updateExternalUserFromClaims(
  existing: PlatformAuthStoredUser,
  source: PlatformAuthStoredIdentitySource,
  claims: OidcClaims,
  identity: PlatformAuthExternalIdentity,
  externalGroupRefs: string[] | undefined
): PlatformAuthStoredUser {
  assertActiveUser(existing);
  const email = claimString(claims.email);
  const now = nowIso();
  return {
    ...existing,
    ...(email ? { email, emailNormalized: normalizeId(email) } : {}),
    displayName: externalDisplayName(claims, existing.displayName),
    realmId: source.realmId,
    externalIdentities: mergeExternalIdentity(existing.externalIdentities, identity, now),
    groups: externalGroupRefs === undefined ? existing.groups : externalGroupRefs,
    updatedAt: nextUpdatedAt(existing.updatedAt, now)
  };
}

export async function externalGroupRefsForClaims(
  repository: PlatformAuthRepository,
  source: PlatformAuthStoredIdentitySource,
  claims: OidcClaims,
  createdGroups: PlatformAuthStoredGroup[] = []
): Promise<string[] | undefined> {
  if (source.groupProvisioning === "platform_managed") return undefined;
  const claimName = source.groupClaim ?? "groups";
  const groupValues = claimStringList(claims[claimName]);
  if (groupValues === undefined) return undefined;

  const scope = identitySourceTenantScope(source);
  const candidateNames = groupValues.flatMap((value) => externalGroupCandidateNames(source, value));
  const groups = repository.listGroupsByIds
    ? await repository.listGroupsByIds(candidateNames, scope)
    : await repository.listGroups(scope);
  const refs: string[] = [];
  for (const value of groupValues) {
    const names = externalGroupCandidateNames(source, value);
    let group = groups.find((item) =>
      item.realmId === source.realmId &&
      names.some((name) => item.nameNormalized === normalizeId(name))
    );
    if (!group && source.groupProvisioning === "just_in_time") {
      group = createStoredPlatformAuthGroup({
        name: names[0],
        displayName: value.slice(0, 120),
        realmId: source.realmId
      }, {
        actor: {
          userId: `identity-source:${source.sourceId}`,
          username: source.name,
          displayName: source.displayName,
          realmId: source.realmId,
          organizationId: source.organizationId,
          defaultSpaceId: source.defaultSpaceId,
          status: "active",
          roles: [],
          groups: [],
          permissions: [],
          createdAt: source.createdAt,
          updatedAt: source.updatedAt
        }
      });
      createdGroups.push(group);
      groups.push(group);
    }
    if (group?.status === "active" && !refs.includes(group.groupId)) refs.push(group.groupId);
  }
  return refs;
}

export function claimStringList(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  const values = Array.isArray(value) ? value : [value];
  return Array.from(new Set(values.flatMap((item) => {
    const text = claimString(item);
    return text ? [text] : [];
  })));
}

export function externalGroupCandidateNames(source: PlatformAuthStoredIdentitySource, rawGroup: string): string[] {
  return Array.from(new Set([
    safeExternalGroupName(source, rawGroup),
    safeGroupName(rawGroup)
  ]));
}

export function safeExternalGroupName(source: PlatformAuthStoredIdentitySource, rawGroup: string): string {
  const realm = safeGroupSegment(source.realmId || source.sourceId || "external").slice(0, 24);
  const group = safeGroupSegment(rawGroup);
  const candidate = `${realm}-${group}`;
  if (candidate.length <= 64) return candidate;
  const digest = createHmac("sha256", source.sourceId).update(rawGroup).digest("hex").slice(0, 10);
  const maxGroupLength = Math.max(3, 64 - realm.length - digest.length - 2);
  return `${realm}-${group.slice(0, maxGroupLength)}-${digest}`;
}

export function safeGroupName(value: string): string {
  return safeGroupSegment(value).slice(0, 64);
}

export function safeGroupSegment(value: string): string {
  const cleaned = value.trim().replace(/[^A-Za-z0-9_.-]+/g, "-").replace(/^-+|-+$/g, "");
  if (cleaned.length >= 3) return cleaned;
  return `group-${cleaned || "external"}`;
}

export function mergeExternalIdentity(
  identities: PlatformAuthExternalIdentity[],
  incoming: PlatformAuthExternalIdentity,
  lastLoginAt: string
): PlatformAuthExternalIdentity[] {
  const existing = identities.find((identity) =>
    identity.sourceId === incoming.sourceId && identity.subject === incoming.subject
  );
  if (!existing) return [...identities, { ...incoming, lastLoginAt }];
  return identities.map((identity) =>
    identity === existing
      ? {
        ...identity,
        realmId: incoming.realmId,
        ...(incoming.issuer ? { issuer: incoming.issuer } : {}),
        ...(incoming.email ? { email: incoming.email } : identity.email ? { email: identity.email } : {}),
        lastLoginAt
      }
      : identity
  );
}

export async function availableExternalUsername(
  repository: PlatformAuthRepository,
  claims: OidcClaims,
  source: PlatformAuthStoredIdentitySource
): Promise<string> {
  const preferred = claimString(claims.preferred_username)
    ?? claimString(claims.email)?.split("@")[0]
    ?? claimString(claims.sub)
    ?? "external-user";
  const base = safeUsername(preferred);
  if (!(await repository.findUser(base, identitySourceTenantScope(source)))) return base;
  const suffix = createHmac("sha256", source.sourceId).update(claimString(claims.sub) ?? base).digest("hex").slice(0, 10);
  const withSuffix = `${base.slice(0, Math.max(3, 53))}-${suffix}`;
  return safeUsername(withSuffix);
}

export function identitySourceVisibleToScope(
  source: PlatformAuthStoredIdentitySource,
  scope: ReturnType<typeof userTenantScope>
): boolean {
  if (source.type === "internal") return true;
  const sourceScope = identitySourceTenantScope(source);
  return sourceScope.organizationId === scope.organizationId && sourceScope.spaceId === scope.spaceId;
}

export function safeUsername(value: string): string {
  const cleaned = value.trim().replace(/@.*/, "").replace(/[^A-Za-z0-9_.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
  if (cleaned.length >= 3) return cleaned;
  return `user-${cleaned || randomBytes(3).toString("hex")}`.slice(0, 64);
}

export function externalDisplayName(claims: OidcClaims, fallback: string): string {
  const fullName = [claimString(claims.given_name), claimString(claims.family_name)].filter(Boolean).join(" ").trim();
  for (const candidate of [
    claimString(claims.name),
    fullName,
    claimString(claims.preferred_username),
    claimString(claims.email),
    fallback
  ]) {
    if (candidate) return candidate;
  }
  return fallback;
}

export function claimString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function normalizedOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new PlatformAuthError("external authentication origin must be an absolute HTTP(S) origin", 400);
  }
  if (
    !["http:", "https:"].includes(url.protocol)
    || url.username
    || url.password
    || url.pathname !== "/"
    || url.search
    || url.hash
  ) {
    throw new PlatformAuthError("external authentication origin must be an absolute HTTP(S) origin", 400);
  }
  return url.origin;
}

export function cleanReturnTo(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || !trimmed.startsWith("/") || trimmed.startsWith("//")) return undefined;
  return trimmed.slice(0, 512);
}

export function emailDomain(login: string): string | null {
  const parts = login.trim().toLowerCase().split("@");
  return parts.length === 2 && parts[1] ? parts[1] : null;
}

export function matchesIdentitySourceDomain(source: PlatformAuthStoredIdentitySource, domain: string): boolean {
  return normalizeEmailDomains(source.emailDomains).some((rule) => {
    if (rule.startsWith("*.")) {
      const suffix = rule.slice(2);
      return domain === suffix || domain.endsWith(`.${suffix}`);
    }
    return domain === rule;
  });
}
