import type { IncomingMessage } from "node:http";
import { createHmac, createPublicKey, createVerify, randomBytes, randomUUID } from "node:crypto";
import { SAML, ValidateInResponseTo, type Profile as SamlProfile } from "@node-saml/node-saml";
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
} from "./platform_auth_session_model.js";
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
import { normalizedOrigin } from "../login/platform_auth_service_external_login.js";

const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_FAILURE_MAX_ATTEMPTS = 5;
const LOGIN_RATE_LIMIT_BACKOFF_MS = 60 * 1000;
let loginRateLimitsUnavailableUntil = 0;

export interface PlatformAuthDevAdminBypassPlan {
  user: PlatformAuthStoredUser;
  userOperation: "create" | "update";
  eventType: "auth.dev_admin_bypass_created" | "auth.dev_admin_bypass_login";
}

function devAdminBypassPermittedForRuntime(): boolean {
  return process.env.NODE_ENV?.trim().toLowerCase() !== "production";
}

export async function devAdminBypassUser(
  repository: PlatformAuthRepository,
  login: string,
  password: string,
  scope: PlatformTenantScope
): Promise<PlatformAuthDevAdminBypassPlan | null> {
  if (!envFlag(PLATFORM_AUTH_DEV_ADMIN_BYPASS_ENV_FLAG) || !devAdminBypassPermittedForRuntime()) return null;
  const tenant = platformTenantScope(scope);
  if (
    tenant.organizationId !== DEFAULT_PLATFORM_ORGANIZATION_ID
    || tenant.spaceId !== DEFAULT_PLATFORM_SPACE_ID
  ) return null;
  const username = envValue(PLATFORM_AUTH_DEV_ADMIN_USERNAME_ENV_FLAG) ?? "admin";
  const email = envValue(PLATFORM_AUTH_DEV_ADMIN_EMAIL_ENV_FLAG);
  const expectedPassword = envValue(PLATFORM_AUTH_DEV_ADMIN_PASSWORD_ENV_FLAG);
  if (!expectedPassword || !constantTimeStringEqual(password, expectedPassword)) return null;
  const normalizedLogin = login.trim().toLowerCase();
  if (normalizedLogin !== username.trim().toLowerCase() && (!email || normalizedLogin !== email.trim().toLowerCase())) {
    return null;
  }
  const existing = await repository.findUser(username, tenant) ?? (email ? await repository.findUser(email, tenant) : null);
  const displayName = envValue(PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME_ENV_FLAG) ?? "Platform Admin";
  if (!existing) {
    const next = await createStoredPlatformAuthUser({
      username,
      email,
      displayName,
      password: expectedPassword
    }, { admin: true });
    return { user: next, userOperation: "create", eventType: "auth.dev_admin_bypass_created" };
  }
  const updated: PlatformAuthStoredUser = {
    ...existing,
    displayName,
    status: "active",
    roles: Array.from(new Set([...(existing.roles ?? []), "platform-admin"])),
    updatedAt: nowIso()
  };
  return { user: updated, userOperation: "update", eventType: "auth.dev_admin_bypass_login" };
}

export function platformAuthRequestContext(request: IncomingMessage): PlatformAuthRequestContext {
  return {
    userAgent: headerText(request, "user-agent"),
    ipAddress: requestIp(request)
  };
}

export function normalizeRequestedGroupRefs(value: unknown, groups: PlatformAuthStoredGroup[]): string[] {
  const requested = normalizeList(value);
  if (!requested.length) return [];
  const groupsByRef = new Map<string, PlatformAuthStoredGroup>();
  for (const group of groups) {
    groupsByRef.set(normalizeId(group.groupId), group);
    groupsByRef.set(group.nameNormalized, group);
  }
  return requested.map((ref) => {
    const group = groupsByRef.get(normalizeId(ref));
    if (!group) throw new PlatformAuthError(`unknown auth group: ${ref}`, 400);
    return group.groupId;
  });
}

export function assertGrantableAuthGrants(
  actor: PlatformAuthUser,
  groups: PlatformAuthStoredGroup[],
  authorizationModel: PlatformAuthAuthorizationModelResponse,
  request: { roles?: string[]; groups?: string[]; permissions?: string[] },
  existing?: { roles?: string[]; groups?: string[]; permissions?: string[] }
): void {
  const desired = {
    roles: request.roles === undefined ? existing?.roles : request.roles,
    groups: request.groups === undefined ? existing?.groups : request.groups,
    permissions: request.permissions === undefined ? existing?.permissions : request.permissions
  };
  assertKnownAndAssignableAuthGrants(desired, existing, authorizationModel);
  if (hasPlatformPermission(actor, PLATFORM_PERMISSION_PLATFORM_ADMIN, groups, authorizationModel)) return;

  const requestedPermissions = requestedGrantPermissions(desired, groups, authorizationModel);
  const existingPermissions = existing
    ? requestedGrantPermissions(existing, groups, authorizationModel)
    : new Set<string>();
  for (const permission of requestedPermissions) {
    if (existingPermissions.has(permission)) continue;
    if (!hasPlatformPermission(actor, permission, groups, authorizationModel)) {
      throw new PlatformAuthError("cannot grant permissions you do not have", 403);
    }
  }
}

export function assertKnownAndAssignableAuthGrants(
  desired: { roles?: string[]; permissions?: string[] },
  existing: { roles?: string[]; permissions?: string[] } | undefined,
  authorizationModel: PlatformAuthAuthorizationModelResponse
): void {
  const existingRoles = new Set(normalizeList(existing?.roles).map((role) => role.toLowerCase()));
  for (const role of normalizeList(desired.roles)) {
    const normalizedRole = role.toLowerCase();
    const descriptor = authorizationModel.roles.find((item) => item.id.toLowerCase() === normalizedRole);
    if (!descriptor) {
      if (normalizedRole === "admin") {
        throw new PlatformAuthError("removed auth role: admin; use platform-admin", 400);
      }
      if (existingRoles.has(normalizedRole)) continue;
      throw new PlatformAuthError(`unknown auth role: ${role}`, 400);
    }
    if (descriptor.assignable === false && !existingRoles.has(normalizedRole)) {
      throw new PlatformAuthError(`auth role cannot be assigned: ${descriptor.id}`, 400);
    }
  }

  const knownPermissions = new Set(authorizationModel.permissions.map((permission) => permission.id.toLowerCase()));
  const existingPermissions = new Set(normalizeList(existing?.permissions).map((permission) => permission.toLowerCase()));
  for (const permission of normalizeList(desired.permissions)) {
    const normalizedPermission = permission.toLowerCase();
    if (!knownPermissions.has(normalizedPermission) && !existingPermissions.has(normalizedPermission)) {
      throw new PlatformAuthError(`unknown auth permission: ${permission}`, 400);
    }
  }
}

export function requestedGrantPermissions(
  request: { roles?: string[]; groups?: string[]; permissions?: string[] },
  groups: PlatformAuthStoredGroup[],
  authorizationModel: PlatformAuthAuthorizationModelResponse
): Set<string> {
  const permissions = new Set<string>();
  addRoleGrantPermissions(permissions, request.roles, authorizationModel);
  for (const permission of normalizeList(request.permissions)) {
    permissions.add(permission.toLowerCase());
  }
  for (const groupId of normalizeRequestedGroupRefs(request.groups, groups)) {
    const group = groups.find((item) => item.groupId === groupId);
    if (!group) continue;
    addRoleGrantPermissions(permissions, group.roles, authorizationModel);
    for (const permission of group.permissions) {
      permissions.add(permission.toLowerCase());
    }
  }
  return permissions;
}

export function addRoleGrantPermissions(
  permissions: Set<string>,
  roles: string[] | undefined,
  authorizationModel: PlatformAuthAuthorizationModelResponse
): void {
  for (const role of normalizeList(roles)) {
    const roleDefinition = authorizationModel.roles.find((item) => item.id.toLowerCase() === role.toLowerCase());
    for (const permission of roleDefinition?.permissions ?? []) {
      permissions.add(permission.toLowerCase());
    }
  }
}

export async function publicServiceAccounts(
  repository: PlatformAuthRepository,
  scope: PlatformTenantScope,
  accounts?: PlatformAuthStoredServiceAccount[],
  apiKeyLimit = 100
) {
  const selectedAccounts = accounts ?? await repository.listServiceAccounts(scope);
  const result = [];
  for (const account of selectedAccounts) {
    const user = await repository.getUser(account.userId, scope);
    if (!user) continue;
    const [storedApiKeys, summary] = await Promise.all([
      repository.listApiKeyDirectory(account.serviceAccountId, scope, { limit: apiKeyLimit + 1 }),
      repository.countApiKeys(scope, account.serviceAccountId)
    ]);
    const truncated = storedApiKeys.length > apiKeyLimit;
    const apiKeys = storedApiKeys.slice(0, apiKeyLimit);
    const last = apiKeys.at(-1);
    result.push(publicServiceAccount(account, user, apiKeys, {
      summary,
      limit: apiKeyLimit,
      nextCursor: truncated && last
        ? { createdAt: last.createdAt, apiKeyId: last.apiKeyId }
        : null
    }));
  }
  return result;
}

export const SERVICE_ACCOUNT_USER_ID_PREFIX = "svcuser_";

export async function createStoredServiceAccount(
  request: {
    name?: string;
    displayName?: string;
    description?: string;
  },
  actor: Pick<PlatformAuthStoredUser, "userId" | "organizationId" | "defaultSpaceId"> | { userId: string; organizationId?: string; defaultSpaceId?: string }
): Promise<PlatformAuthStoredServiceAccount> {
  const name = validateServiceAccountName(request.name);
  const now = nowIso();
  const serviceAccountId = `svcacct_${randomUUID()}`;
  return {
    serviceAccountId,
    userId: `${SERVICE_ACCOUNT_USER_ID_PREFIX}${randomUUID()}`,
    name,
    nameNormalized: normalizeId(name),
    displayName: validateDisplayName(request.displayName, name),
    ...(cleanOptionalString(request.description) ? { description: cleanOptionalString(request.description) } : {}),
    status: "active",
    organizationId: actor.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: actor.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
    createdBy: actor.userId,
    createdAt: now,
    updatedAt: now
  };
}

export async function createStoredServiceAccountUser(
  account: PlatformAuthStoredServiceAccount,
  request: {
    roles?: string[];
    groups?: string[];
    permissions?: string[];
  },
  groups: PlatformAuthStoredGroup[]
): Promise<PlatformAuthStoredUser> {
  const now = nowIso();
  const suffix = account.serviceAccountId.slice(-8).toLowerCase().replace(/[^a-z0-9]/g, "0");
  const username = validateUsername(`svc_${account.name.slice(0, 40)}_${suffix}`);
  return {
    userId: account.userId,
    username,
    usernameNormalized: normalizeId(username),
    displayName: account.displayName,
    realmId: DEFAULT_PLATFORM_AUTH_REALM_ID,
    organizationId: account.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: account.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
    externalIdentities: [],
    mfa: { totpEnabled: false },
    passwordHash: await hashPassword(`service-account-${randomBytes(32).toString("base64url")}`),
    passwordAlgorithm: PASSWORD_ALGORITHM,
    passwordUpdatedAt: now,
    status: "active",
    roles: normalizeList(request.roles),
    groups: normalizeRequestedGroupRefs(request.groups, groups),
    permissions: normalizeList(request.permissions),
    createdAt: now,
    updatedAt: now
  };
}

export function validateApiKeyName(name: string | undefined): string {
  const value = name?.trim() || "Default key";
  if (value.length > 80) throw new PlatformAuthError("api key name is too long", 400);
  return value;
}

export function normalizeApiKeyExpiry(expiresAt: string | undefined): string | undefined {
  const value = cleanOptionalString(expiresAt);
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new PlatformAuthError("api key expiresAt is invalid", 400);
  if (date.getTime() <= Date.now()) throw new PlatformAuthError("api key expiresAt must be in the future", 400);
  return date.toISOString();
}

export function loginIdentifier(request: { usernameOrEmail?: string; username?: string; email?: string }): string {
  return request.usernameOrEmail?.trim() || request.username?.trim() || request.email?.trim() || "";
}

export async function requireStoredActor(
  repository: PlatformAuthRepository,
  actor: PlatformAuthUser
): Promise<PlatformAuthStoredUser> {
  const existing = await repository.getUser(actor.userId, userTenantScope(actor));
  assertActiveUser(existing);
  return existing;
}

export function createTotpSetup(user: PlatformAuthStoredUser): { secret: string; otpauthUrl: string } {
  const secretValue = createTotpSecret();
  return {
    secret: secretValue,
    otpauthUrl: totpOtpauthUrl({
      issuer: "Foundry Platform",
      accountName: user.email || user.username,
      secret: secretValue
    })
  };
}

export function webAuthnRelyingParty(origin: string): { origin: string; rpID: string } {
  const url = new URL(normalizedOrigin(origin));
  return {
    origin: `${url.protocol}//${url.host}`,
    rpID: url.hostname
  };
}

export function assertRegistrationResponse(value: unknown): RegistrationResponseJSON {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new PlatformAuthError("passkey registration response is required", 400);
  }
  return value as RegistrationResponseJSON;
}

export function assertAuthenticationResponse(value: unknown): AuthenticationResponseJSON {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new PlatformAuthError("passkey authentication response is required", 400);
  }
  return value as AuthenticationResponseJSON;
}

export function storedWebAuthnCredential(
  credential: WebAuthnCredential,
  metadata: {
    label?: string;
    createdAt: string;
    deviceType?: PlatformAuthStoredWebAuthnCredential["deviceType"];
    backedUp?: boolean;
  }
): PlatformAuthStoredWebAuthnCredential {
  return {
    credentialId: credential.id,
    publicKey: Buffer.from(credential.publicKey).toString("base64url"),
    counter: credential.counter,
    ...(credential.transports?.length ? { transports: credential.transports } : {}),
    ...(metadata.label ? { label: metadata.label } : {}),
    createdAt: metadata.createdAt,
    ...(metadata.deviceType ? { deviceType: metadata.deviceType } : {}),
    ...(metadata.backedUp !== undefined ? { backedUp: metadata.backedUp } : {})
  };
}

export function webAuthnCredential(credential: PlatformAuthStoredWebAuthnCredential): WebAuthnCredential {
  return {
    id: credential.credentialId,
    publicKey: Buffer.from(credential.publicKey, "base64url"),
    counter: credential.counter,
    ...(credential.transports?.length ? { transports: credential.transports as never } : {})
  };
}

export function normalizeStoredMfa(mfa: PlatformAuthStoredMfaState): PlatformAuthStoredMfaState {
  const credentials = mfa.webauthn?.credentials ?? [];
  return {
    ...publicMfaSummary({ ...mfa, webauthn: { ...(mfa.webauthn ?? {}), credentials } }),
    ...(mfa.totp ? { totp: mfa.totp } : {}),
    ...(mfa.webauthn ? { webauthn: { ...mfa.webauthn, credentials } } : {})
  };
}

export function loginThrottleKeys(
  login: string,
  scope: PlatformTenantScope,
  context: PlatformAuthRequestContext
): string[] {
  const tenant = platformTenantScope(scope);
  const normalizedLogin = login.trim().toLowerCase();
  const keys = [`login:${tenant.organizationId}:${tenant.spaceId}:${normalizedLogin}`];
  const ipAddress = context.ipAddress?.trim();
  if (ipAddress) {
    keys.push(`ip:${tenant.organizationId}:${tenant.spaceId}:${ipAddress}`);
  }
  return keys;
}

export function userWithCurrentPasswordRisk(
  user: PlatformAuthStoredUser,
  password: string
): PlatformAuthStoredUser {
  const risk = platformAuthPasswordPolicyRisk(password, nowIso());
  if (risk) {
    if (user.passwordRisk?.changeRequired) return user;
    const updated = { ...user, passwordRisk: risk, updatedAt: nowIso() };
    return updated;
  }
  if (!user.passwordRisk) return user;
  const updated = { ...withoutPasswordRisk(user), updatedAt: nowIso() };
  return updated;
}

export function withoutPasswordRisk(user: PlatformAuthStoredUser): PlatformAuthStoredUser {
  const { passwordRisk: _passwordRisk, ...rest } = user;
  return rest;
}

export async function consumeLoginAttempt(
  rateLimits: PlatformRateLimitService | undefined,
  fallbackRateLimits: PlatformRateLimitService,
  keys: string[]
): Promise<void> {
  if (rateLimits && loginRateLimitsUnavailableUntil <= Date.now()) {
    try {
      await consumeLoginAttemptFrom(rateLimits, keys);
      return;
    } catch (error) {
      if (error instanceof PlatformAuthError) throw error;
      loginRateLimitsUnavailableUntil = Date.now() + LOGIN_RATE_LIMIT_BACKOFF_MS;
    }
  }
  await consumeLoginAttemptFrom(fallbackRateLimits, keys);
}

async function consumeLoginAttemptFrom(rateLimits: PlatformRateLimitService, keys: string[]): Promise<void> {
  for (const key of keys) {
    const decision = await rateLimits.consume(`auth-login:${key}`, {
      limit: LOGIN_FAILURE_MAX_ATTEMPTS,
      windowSeconds: Math.ceil(LOGIN_FAILURE_WINDOW_MS / 1000)
    });
    if (!decision.allowed) {
      throw new PlatformAuthError("too many login attempts; try again later", 429);
    }
  }
}

export async function clearLoginFailures(
  rateLimits: PlatformRateLimitService | undefined,
  fallbackRateLimits: PlatformRateLimitService,
  keys: string[]
): Promise<void> {
  if (rateLimits && loginRateLimitsUnavailableUntil <= Date.now()) {
    await Promise.all(keys.map((key) => rateLimits.reset(`auth-login:${key}`).catch(() => {
      loginRateLimitsUnavailableUntil = Date.now() + LOGIN_RATE_LIMIT_BACKOFF_MS;
      return undefined;
    })));
  }
  await Promise.all(keys.map((key) => fallbackRateLimits.reset(`auth-login:${key}`)));
}
