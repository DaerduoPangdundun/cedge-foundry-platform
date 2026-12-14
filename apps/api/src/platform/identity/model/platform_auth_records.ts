import type {
  PlatformAuthApiKey,
  PlatformAuthApiKeyListCursor,
  PlatformAuthApiKeySummary,
  PlatformAuthAuditEvent,
  PlatformAuthExternalIdentity,
  PlatformAuthGroup,
  PlatformAuthIdentitySource,
  PlatformAuthMfaSummary,
  PlatformAuthPasskeySummary,
  PlatformAuthPasswordRecoveryQuestionId,
  PlatformAuthPasswordRecoverySummary,
  PlatformAuthPasswordRisk,
  PlatformAuthServiceAccount,
  PlatformAuthSession,
  PlatformAuthSessionRecord,
  PlatformAuthUser
} from "#shared/identity";

export const DEFAULT_PLATFORM_AUTH_REALM_ID = "internal";
export const DEFAULT_PLATFORM_ORGANIZATION_ID = "platform";
export const DEFAULT_PLATFORM_SPACE_ID = "platform-default";

export interface PlatformAuthStoredMfaTotpState {
  enabled: boolean;
  encryptedSecret?: string;
  encryptedPendingSecret?: string;
  /** Legacy stored values are protected after successful authentication or enrollment. */
  secret?: string;
  pendingSecret?: string;
  lastUsedCounter?: number;
  enabledAt?: string;
  updatedAt?: string;
}

export interface PlatformAuthStoredWebAuthnCredential extends PlatformAuthPasskeySummary {
  publicKey: string;
  counter: number;
  transports?: string[];
}

export interface PlatformAuthStoredWebAuthnState {
  credentials: PlatformAuthStoredWebAuthnCredential[];
  registrationChallenge?: string;
  authenticationChallenge?: string;
  authenticationUserId?: string;
  updatedAt?: string;
}

export interface PlatformAuthStoredMfaState extends PlatformAuthMfaSummary {
  totp?: PlatformAuthStoredMfaTotpState;
  webauthn?: PlatformAuthStoredWebAuthnState;
}

export interface PlatformAuthStoredPasswordRecovery extends PlatformAuthPasswordRecoverySummary {
  configured: true;
  question: PlatformAuthPasswordRecoveryQuestionId;
  answerHash: string;
  answerAlgorithm: string;
  updatedAt: string;
}

export interface PlatformAuthStoredPasswordRecoveryCode {
  digest: string;
  issuedAt: string;
}

export interface PlatformAuthStoredUser extends Omit<PlatformAuthUser, "passwordRecovery"> {
  usernameNormalized: string;
  emailNormalized?: string;
  realmId: string;
  externalIdentities: PlatformAuthExternalIdentity[];
  mfa: PlatformAuthStoredMfaState;
  passwordRecovery?: PlatformAuthStoredPasswordRecovery;
  passwordRecoveryCode?: PlatformAuthStoredPasswordRecoveryCode;
  passwordHash: string;
  passwordAlgorithm: string;
  passwordUpdatedAt: string;
}

export interface PlatformAuthStoredGroup extends PlatformAuthGroup {
  nameNormalized: string;
  realmId: string;
}

export interface PlatformAuthStoredIdentitySource extends Omit<PlatformAuthIdentitySource, "userCount" | "groupCount"> {}

export interface PlatformAuthStoredSession extends PlatformAuthSession {
  tokenHash: string;
  refreshTokenHash?: string;
  refreshExpiresAt?: string;
  refreshGeneration?: number;
  nativeActivitySinceMs?: number;
  usageLedgerSinceMs?: number;
}

export interface PlatformAuthStoredEvent extends PlatformAuthAuditEvent {}

export interface PlatformAuthStoredApiKey extends Omit<PlatformAuthApiKey, "status"> {
  userId: string;
  organizationId: string;
  spaceId: string;
  tokenHash: string;
  status: "active" | "revoked";
}

export interface PlatformAuthStoredServiceAccount extends Omit<PlatformAuthServiceAccount, "apiKeys" | "apiKeySummary" | "apiKeyPage" | "roles" | "groups" | "permissions" | "organizationId" | "defaultSpaceId"> {
  nameNormalized: string;
  organizationId: string;
  defaultSpaceId: string;
}

export interface PlatformAuthStoreSnapshot {
  users: PlatformAuthStoredUser[];
  groups: PlatformAuthStoredGroup[];
  serviceAccounts: PlatformAuthStoredServiceAccount[];
  apiKeys: PlatformAuthStoredApiKey[];
  identitySources: PlatformAuthStoredIdentitySource[];
  sessions: PlatformAuthStoredSession[];
}

export function publicUser(user: PlatformAuthStoredUser): PlatformAuthUser {
  return {
    userId: user.userId,
    username: user.username,
    ...(user.email ? { email: user.email } : {}),
    displayName: user.displayName,
    realmId: user.realmId || DEFAULT_PLATFORM_AUTH_REALM_ID,
    organizationId: user.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: user.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
    ...(user.externalIdentities.length ? { externalIdentities: user.externalIdentities } : {}),
    status: user.status,
    roles: user.roles,
    groups: user.groups,
    permissions: user.permissions,
    ...(user.organizationIds?.length ? { organizationIds: user.organizationIds } : {}),
    ...(user.markingIds?.length ? { markingIds: user.markingIds } : {}),
    ...(user.classificationIds?.length ? { classificationIds: user.classificationIds } : {}),
    ...(user.attributes && Object.keys(user.attributes).length ? { attributes: user.attributes } : {}),
    ...(user.locale ? { locale: user.locale } : {}),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    ...(user.lastLoginAt ? { lastLoginAt: user.lastLoginAt } : {}),
    ...(user.disabledAt ? { disabledAt: user.disabledAt } : {}),
    mfa: publicMfaSummary(user.mfa),
    ...(publicPasswordRisk(user.passwordRisk) ? { passwordRisk: publicPasswordRisk(user.passwordRisk) } : {}),
    ...(user.passwordRecoveryCode ? {
      passwordRecovery: {
        configured: true,
        updatedAt: user.passwordRecoveryCode.issuedAt
      }
    } : {})
  };
}

export function publicPasswordRisk(risk: PlatformAuthPasswordRisk | undefined): PlatformAuthPasswordRisk | undefined {
  if (!risk?.changeRequired || risk.reason !== "legacy_weak_password") return undefined;
  return {
    changeRequired: true,
    reason: risk.reason,
    message: risk.message,
    detectedAt: risk.detectedAt
  };
}

export function publicMfaSummary(mfa: PlatformAuthStoredMfaState | undefined): NonNullable<PlatformAuthUser["mfa"]> {
  return {
    totpEnabled: mfa?.totp?.enabled === true || mfa?.totpEnabled === true,
    ...(mfa?.totp?.enabledAt ? { enabledAt: mfa.totp.enabledAt } : {}),
    ...(mfa?.webauthn?.credentials?.length ? {
      passkeys: mfa.webauthn.credentials.map((credential) => ({
        credentialId: credential.credentialId,
        ...(credential.label ? { label: credential.label } : {}),
        createdAt: credential.createdAt,
        ...(credential.lastUsedAt ? { lastUsedAt: credential.lastUsedAt } : {}),
        ...(credential.backedUp !== undefined ? { backedUp: credential.backedUp } : {}),
        ...(credential.deviceType ? { deviceType: credential.deviceType } : {})
      }))
    } : {})
  };
}

export function publicGroup(group: PlatformAuthStoredGroup): PlatformAuthGroup {
  return {
    groupId: group.groupId,
    name: group.name,
    displayName: group.displayName,
    ...(group.description ? { description: group.description } : {}),
    realmId: group.realmId || DEFAULT_PLATFORM_AUTH_REALM_ID,
    organizationId: group.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: group.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
    status: group.status,
    roles: group.roles,
    permissions: group.permissions,
    ...(group.organizationIds?.length ? { organizationIds: group.organizationIds } : {}),
    ...(group.markingIds?.length ? { markingIds: group.markingIds } : {}),
    ...(group.classificationIds?.length ? { classificationIds: group.classificationIds } : {}),
    ...(group.attributes && Object.keys(group.attributes).length ? { attributes: group.attributes } : {}),
    createdAt: group.createdAt,
    updatedAt: group.updatedAt,
    ...(group.disabledAt ? { disabledAt: group.disabledAt } : {})
  };
}

export function publicApiKey(key: PlatformAuthStoredApiKey, now = Date.now()): PlatformAuthApiKey {
  const expired = key.expiresAt ? Date.parse(key.expiresAt) <= now : false;
  return {
    apiKeyId: key.apiKeyId,
    serviceAccountId: key.serviceAccountId,
    name: key.name,
    tokenPrefix: key.tokenPrefix,
    status: key.status === "revoked" ? "revoked" : expired ? "expired" : "active",
    ...(key.createdBy ? { createdBy: key.createdBy } : {}),
    createdAt: key.createdAt,
    updatedAt: key.updatedAt,
    ...(key.expiresAt ? { expiresAt: key.expiresAt } : {}),
    ...(key.lastUsedAt ? { lastUsedAt: key.lastUsedAt } : {}),
    ...(key.revokedAt ? { revokedAt: key.revokedAt } : {}),
    ...(key.revokedBy ? { revokedBy: key.revokedBy } : {}),
    ...(key.revokedReason ? { revokedReason: key.revokedReason } : {})
  };
}

export function publicServiceAccount(
  account: PlatformAuthStoredServiceAccount,
  user: PlatformAuthStoredUser,
  apiKeys: PlatformAuthStoredApiKey[],
  options: {
    summary?: PlatformAuthApiKeySummary;
    limit?: number;
    nextCursor?: PlatformAuthApiKeyListCursor | null;
  } = {}
): PlatformAuthServiceAccount {
  const now = Date.now();
  const summary = options.summary ?? {
    active: apiKeys.filter((key) => key.status === "active" && (!key.expiresAt || Date.parse(key.expiresAt) > now)).length,
    expired: apiKeys.filter((key) => key.status === "active" && Boolean(key.expiresAt) && Date.parse(key.expiresAt!) <= now).length,
    revoked: apiKeys.filter((key) => key.status === "revoked").length,
    total: apiKeys.length
  };
  return {
    serviceAccountId: account.serviceAccountId,
    userId: account.userId,
    name: account.name,
    displayName: account.displayName,
    ...(account.description ? { description: account.description } : {}),
    organizationId: account.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: account.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
    status: account.status,
    roles: user.roles,
    groups: user.groups,
    permissions: user.permissions,
    apiKeys: apiKeys.map((key) => publicApiKey(key, now)),
    apiKeySummary: summary,
    apiKeyPage: {
      limit: options.limit ?? apiKeys.length,
      nextCursor: options.nextCursor ?? null
    },
    ...(account.createdBy ? { createdBy: account.createdBy } : {}),
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    ...(account.disabledAt ? { disabledAt: account.disabledAt } : {})
  };
}

export function publicIdentitySource(
  source: PlatformAuthStoredIdentitySource,
  counts: { users: number; groups: number } = { users: 0, groups: 0 }
): PlatformAuthIdentitySource {
  return {
    sourceId: source.sourceId,
    realmId: source.realmId,
    name: source.name,
    displayName: source.displayName,
    ...(source.description ? { description: source.description } : {}),
    organizationId: source.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: source.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
    type: source.type,
    status: source.status,
    authenticationMode: source.authenticationMode,
    userProvisioning: source.userProvisioning,
    groupProvisioning: source.groupProvisioning,
    managedInPlatform: source.managedInPlatform,
    loginEnabled: source.loginEnabled,
    ...(source.emailDomains?.length ? { emailDomains: source.emailDomains } : {}),
    ...(source.clientId ? { clientId: source.clientId } : {}),
    ...(source.clientSecretRef ? { clientSecretRef: source.clientSecretRef } : {}),
    ...(source.discoveryUrl ? { discoveryUrl: source.discoveryUrl } : {}),
    ...(source.issuer ? { issuer: source.issuer } : {}),
    ...(source.authorizationEndpoint ? { authorizationEndpoint: source.authorizationEndpoint } : {}),
    ...(source.tokenEndpoint ? { tokenEndpoint: source.tokenEndpoint } : {}),
    ...(source.jwksUri ? { jwksUri: source.jwksUri } : {}),
    ...(source.scopes?.length ? { scopes: source.scopes } : {}),
    ...(source.groupClaim ? { groupClaim: source.groupClaim } : {}),
    ...(source.ssoUrl ? { ssoUrl: source.ssoUrl } : {}),
    ...(source.entityId ? { entityId: source.entityId } : {}),
    ...(source.x509Certificate ? { x509Certificate: source.x509Certificate } : {}),
    ...(source.x509CertificateFingerprint ? { x509CertificateFingerprint: source.x509CertificateFingerprint } : {}),
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
    userCount: counts.users,
    groupCount: counts.groups
  };
}

export function publicSession(session: PlatformAuthStoredSession): PlatformAuthSession {
  return {
    sessionId: session.sessionId,
    userId: session.userId,
    ...(session.organizationId ? { organizationId: session.organizationId } : {}),
    ...(session.spaceId ? { spaceId: session.spaceId } : {}),
    issuedAt: session.issuedAt,
    expiresAt: session.expiresAt,
    lastSeenAt: session.lastSeenAt,
    ...(session.revokedAt ? { revokedAt: session.revokedAt } : {}),
    ...(session.revokedReason ? { revokedReason: session.revokedReason } : {}),
    credentialSource: session.credentialSource,
    ...(session.userAgent ? { userAgent: session.userAgent } : {}),
    ...(session.ipAddress ? { ipAddress: session.ipAddress } : {}),
    ...(session.nativeDevice ? { nativeDevice: session.nativeDevice } : {})
  };
}

export function publicSessionRecord(
  session: PlatformAuthStoredSession,
  user?: PlatformAuthUser,
  currentSessionId?: string
): PlatformAuthSessionRecord {
  const now = Date.now();
  return {
    ...publicSession(session),
    active: !session.revokedAt && Date.parse(session.expiresAt) > now,
    ...(session.refreshExpiresAt ? {
      refreshable: !session.revokedAt && Date.parse(session.refreshExpiresAt) > now
    } : {}),
    ...(session.sessionId === currentSessionId ? { current: true } : {}),
    ...(user ? {
      user: {
        userId: user.userId,
        username: user.username,
        displayName: user.displayName,
        status: user.status
      }
    } : {})
  };
}
