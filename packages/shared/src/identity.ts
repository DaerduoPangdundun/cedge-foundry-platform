import type { PlatformSecretRef } from "./secrets.js";
import type { PageEnvelope, PageInfo } from "./pagination.js";

export const PLATFORM_AUTH_PASSWORD_MIN_LENGTH = 10;

export type PlatformPrincipalSource =
  | "system"
  | "api_key"
  | "mcp_oauth"
  | "function_runtime"
  | "verified_session"
  | "unknown";
export type PlatformIdentityProviderMode = "verified_session";
export type PlatformIdentityCredentialSource =
  | "cookie"
  | "bearer"
  | "none";
export type PlatformIdentitySessionTokenFormat = "platform_hmac_v1" | "external";

export type PlatformPrincipalAttributeScalar = string | number | boolean | null;
export type PlatformPrincipalAttributeValue = PlatformPrincipalAttributeScalar | PlatformPrincipalAttributeScalar[];

export interface PlatformPrincipal {
  id?: string;
  displayName?: string;
  roles?: string[];
  groups?: string[];
  permissions?: string[];
  /** Organizations whose mandatory controls the principal satisfies. */
  organizationIds?: string[];
  /** Security markings currently granted to the principal. */
  markingIds?: string[];
  /** Classification controls currently granted to the principal. */
  classificationIds?: string[];
  /** Verified identity-provider attributes available to granular policies. */
  attributes?: Record<string, PlatformPrincipalAttributeValue>;
  source?: PlatformPrincipalSource;
}

export type PlatformAuthUserStatus = "active" | "disabled";
export type PlatformAuthGroupStatus = "active" | "disabled";
export type PlatformAuthIdentitySourceStatus = "active" | "disabled";
export type PlatformAuthServiceAccountStatus = "active" | "disabled";
export type PlatformAuthApiKeyStatus = "active" | "revoked" | "expired";
export type PlatformAuthIdentitySourceType = "internal" | "saml" | "oidc" | "adfs";
export type PlatformAuthIdentitySourceAuthenticationMode = "local_password" | "external_sso";
export type PlatformAuthIdentitySourceProvisioningMode = "platform_managed" | "external_managed" | "just_in_time";

export interface PlatformAuthExternalIdentity {
  sourceId: string;
  realmId: string;
  subject: string;
  issuer?: string;
  email?: string;
  linkedAt: string;
  lastLoginAt?: string;
}

export interface PlatformAuthMfaSummary {
  totpEnabled: boolean;
  enabledAt?: string;
  passkeys?: PlatformAuthPasskeySummary[];
}

export interface PlatformAuthPasskeySummary {
  credentialId: string;
  label?: string;
  createdAt: string;
  lastUsedAt?: string;
  backedUp?: boolean;
  deviceType?: "singleDevice" | "multiDevice";
}

export type PlatformAuthPasswordRiskReason = "legacy_weak_password";

export interface PlatformAuthPasswordRisk {
  changeRequired: boolean;
  reason: PlatformAuthPasswordRiskReason;
  message: string;
  detectedAt: string;
}

export const PLATFORM_AUTH_PASSWORD_RECOVERY_QUESTION_IDS = [
  "first_project",
  "first_pet",
  "childhood_nickname",
  "birth_city",
  "favorite_teacher",
  "first_company"
] as const;

export type PlatformAuthPasswordRecoveryQuestionId = (typeof PLATFORM_AUTH_PASSWORD_RECOVERY_QUESTION_IDS)[number];

export interface PlatformAuthPasswordRecoverySummary {
  configured: boolean;
  question?: PlatformAuthPasswordRecoveryQuestionId;
  updatedAt?: string;
}

export interface PlatformAuthIdentitySource {
  sourceId: string;
  realmId: string;
  name: string;
  displayName: string;
  description?: string;
  organizationId?: string;
  defaultSpaceId?: string;
  type: PlatformAuthIdentitySourceType;
  status: PlatformAuthIdentitySourceStatus;
  authenticationMode: PlatformAuthIdentitySourceAuthenticationMode;
  userProvisioning: PlatformAuthIdentitySourceProvisioningMode;
  groupProvisioning: PlatformAuthIdentitySourceProvisioningMode;
  managedInPlatform: boolean;
  loginEnabled: boolean;
  emailDomains?: string[];
  clientId?: string;
  clientSecretRef?: PlatformSecretRef;
  userCount: number;
  groupCount: number;
  createdAt: string;
  updatedAt: string;
  discoveryUrl?: string;
  issuer?: string;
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

/** Account-level management access policy; does not upgrade session authentication assurance. */
export function platformAccountMeetsAccessPolicy(session: Pick<PlatformAuthSessionResponse, "authenticated" | "principal" | "user" | "session"> | null | undefined): boolean {
  if (!session?.authenticated || session.principal?.source !== "verified_session" || session.user?.status !== "active") return false;
  return Boolean(session.user.mfa?.passkeys?.length)
    || (session.session?.authenticationMethods?.includes("password") === true && !session.user.passwordRisk?.changeRequired);
}

export interface PlatformAuthUser {
  userId: string;
  username: string;
  email?: string;
  displayName: string;
  realmId?: string;
  organizationId?: string;
  defaultSpaceId?: string;
  externalIdentities?: PlatformAuthExternalIdentity[];
  status: PlatformAuthUserStatus;
  roles: string[];
  groups: string[];
  permissions: string[];
  organizationIds?: string[];
  markingIds?: string[];
  classificationIds?: string[];
  attributes?: Record<string, PlatformPrincipalAttributeValue>;
  locale?: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
  disabledAt?: string;
  mfa?: PlatformAuthMfaSummary;
  passwordRisk?: PlatformAuthPasswordRisk;
  passwordRecovery?: PlatformAuthPasswordRecoverySummary;
}

export interface PlatformAuthGroup {
  groupId: string;
  name: string;
  displayName: string;
  description?: string;
  realmId?: string;
  organizationId?: string;
  defaultSpaceId?: string;
  status: PlatformAuthGroupStatus;
  roles: string[];
  permissions: string[];
  organizationIds?: string[];
  markingIds?: string[];
  classificationIds?: string[];
  attributes?: Record<string, PlatformPrincipalAttributeValue>;
  createdAt: string;
  updatedAt: string;
  disabledAt?: string;
}

export interface PlatformAuthApiKey {
  apiKeyId: string;
  serviceAccountId: string;
  name: string;
  tokenPrefix: string;
  status: PlatformAuthApiKeyStatus;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
  lastUsedAt?: string;
  revokedAt?: string;
  revokedBy?: string;
  revokedReason?: string;
}

export interface PlatformAuthServiceAccount {
  serviceAccountId: string;
  userId: string;
  name: string;
  displayName: string;
  description?: string;
  organizationId?: string;
  defaultSpaceId?: string;
  status: PlatformAuthServiceAccountStatus;
  roles: string[];
  groups: string[];
  permissions: string[];
  apiKeys: PlatformAuthApiKey[];
  apiKeySummary: PlatformAuthApiKeySummary;
  apiKeyPage: PageInfo<PlatformAuthApiKeyListCursor>;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  disabledAt?: string;
}

export interface PlatformIdentitySessionDescriptor {
  sessionId?: string;
  issuer?: string;
  audience?: string;
  issuedAt?: string;
  expiresAt?: string;
  credentialSource?: PlatformIdentityCredentialSource;
  tokenFormat?: PlatformIdentitySessionTokenFormat;
}

export interface PlatformPrincipalResolutionInput {
  principal: PlatformPrincipal;
  source?: PlatformPrincipalSource;
  authenticated?: boolean;
  session?: PlatformIdentitySessionDescriptor;
  warnings?: string[];
}

export interface PlatformIdentityStatusResponse {
  ok: true;
  kind: "platform_identity_status";
  generatedAt: string;
  mode: PlatformIdentityProviderMode;
  productionReady: boolean;
  acceptedRequestHeaders: string[];
  verifiedSession: {
    enabled: boolean;
    tokenFormat?: PlatformIdentitySessionTokenFormat;
    credentialSources: PlatformIdentityCredentialSource[];
    requireVerifiedPrincipal: boolean;
    acceptsUnverifiedRequestContext: boolean;
    issuer?: string;
    audience?: string;
  };
  notes: string[];
  nextActions: string[];
}

export type PlatformAuthCredentialSource = "cookie" | "bearer" | "api_key";
export type PlatformAuthAuthenticationMethod = "password" | "totp" | "passkey" | "oidc" | "saml";
export type PlatformAuthAssuranceLevel = "single_factor" | "multi_factor" | "phishing_resistant" | "federated";
export type PlatformAuthNativeDevicePlatform = "android" | "ios" | "windows" | "macos" | "linux" | "unknown";

export interface PlatformAuthNativeDevice {
  deviceId: string;
  deviceName?: string;
  platform: PlatformAuthNativeDevicePlatform;
  appId?: string;
  appVersion?: string;
}

export interface PlatformAuthSession {
  sessionId: string;
  userId: string;
  organizationId?: string;
  spaceId?: string;
  issuedAt: string;
  expiresAt: string;
  lastSeenAt: string;
  revokedAt?: string;
  revokedReason?: string;
  credentialSource: PlatformAuthCredentialSource;
  authenticationMethods?: PlatformAuthAuthenticationMethod[];
  assurance?: PlatformAuthAssuranceLevel;
  /** Low-assurance interactive sessions must enroll before protected mutations. */
  mfaEnrollmentRequired?: boolean;
  userAgent?: string;
  ipAddress?: string;
  nativeDevice?: PlatformAuthNativeDevice;
}

export interface PlatformAuthSessionUserSummary {
  userId: string;
  username: string;
  displayName: string;
  status: PlatformAuthUserStatus;
}

export {
  createPlatformAccountActivityObserver,
  PLATFORM_ACCOUNT_USAGE_HEARTBEAT_INTERVAL_MS,
  type PlatformAccountActivityObserver,
  type PlatformAccountUsageHeartbeatRequest,
  type PlatformAccountUsageHeartbeatResponse
} from "./identity_activity.js";

export interface PlatformAccountUsageSummary {
  ok: true;
  kind: "platform_account_usage_summary";
  month: string;
  timeZone: "UTC";
  activeMilliseconds: number;
  days: Array<{ date: string; activeMilliseconds: number }>;
}

export interface PlatformAccountUsageReportEntry {
  userId: string;
  activeMilliseconds: number;
  activeDays: number;
}

export interface PlatformAccountUsageMonthReport {
  ok: true;
  kind: "platform_account_usage_month_report";
  organizationId: string;
  spaceId: string;
  month: string;
  timeZone: "UTC";
  generatedAt: string;
  accounts: PlatformAccountUsageReportEntry[];
  nextAfterUserId?: string;
}

export interface PlatformAuthSessionRecord extends PlatformAuthSession {
  active: boolean;
  refreshable?: boolean;
  current?: boolean;
  user?: PlatformAuthSessionUserSummary;
}

export interface PlatformAuthExternalProviderSummary {
  sourceId: string;
  realmId: string;
  displayName: string;
  type: PlatformAuthIdentitySourceType;
  default?: boolean;
}

export interface PlatformAuthAuditEvent {
  eventId: string;
  eventType: string;
  userId?: string;
  actorUserId?: string;
  sessionId?: string;
  organizationId?: string;
  spaceId?: string;
  ipAddress?: string;
  userAgent?: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface PlatformAuthStatusResponse {
  ok: true;
  kind: "platform_auth_status";
  generatedAt: string;
  enabled: boolean;
  requireLogin: boolean;
  bootstrapRequired: boolean;
  loginPolicy?: {
    passwordlessPreferred: true;
    selfRegistration: boolean;
    accountRecovery: "administrator" | "security_question";
    localPasswordEnabled: boolean;
    defaultProviderId?: string;
  };
  users: {
    total: number;
    active: number;
    disabled: number;
  };
  sessions: {
    active: number;
  };
  persistence: {
    backend: "postgres" | "memory";
  };
  cookie: {
    name: string;
    secure: boolean;
    sameSite: "Lax";
    httpOnly: true;
    maxAgeSeconds: number;
  };
  apiKeys?: {
    enabled: boolean;
    managed: true;
    active: number;
    credentialSources: PlatformAuthCredentialSource[];
    acceptedRequestHeaders: string[];
  };
  nativeSessions?: {
    enabled: true;
    tokenType: "Bearer";
    accessTtlSeconds: number;
    refreshTtlSeconds: number;
    refreshRotation: "required";
    deviceBinding: "required";
    acceptedRequestHeaders: ["Authorization"];
  };
  externalProviders?: PlatformAuthExternalProviderSummary[];
}

export interface PlatformAuthSessionResponse {
  ok: true;
  authenticated: boolean;
  warning?: string;
  user?: PlatformAuthUser;
  principal?: PlatformPrincipal;
  session?: PlatformAuthSession;
  access?: PlatformAuthEffectiveAccess;
  auth: PlatformAuthStatusResponse;
}

export interface PlatformAuthLoginTenantScope {
  organizationId: string;
  spaceId: string;
}

export interface PlatformAuthLoginRequest extends PlatformAuthLoginTenantScope {
  usernameOrEmail?: string;
  username?: string;
  email?: string;
  password?: string;
  totpCode?: string;
}

export interface PlatformAuthNativeLoginRequest extends PlatformAuthLoginRequest {
  device: PlatformAuthNativeDevice;
}

export interface PlatformAuthNativeRefreshRequest {
  refreshToken: string;
  deviceId: string;
}

export interface PlatformAuthNativeSsoStartRequest extends PlatformAuthLoginTenantScope {
  usernameOrEmail?: string;
  loginHint?: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: "S256";
  device: PlatformAuthNativeDevice;
}

export interface PlatformAuthNativeSsoExchangeRequest {
  authorizationCode: string;
  codeVerifier: string;
}

export interface PlatformAuthWebAuthnStartAuthenticationRequest extends PlatformAuthLoginTenantScope {
  usernameOrEmail?: string;
  username?: string;
  email?: string;
}

export interface PlatformAuthWebAuthnCompleteAuthenticationRequest extends PlatformAuthLoginTenantScope {
  usernameOrEmail?: string;
  username?: string;
  email?: string;
  response?: unknown;
}

export interface PlatformAuthLoginOptionsRequest extends PlatformAuthLoginTenantScope {
  usernameOrEmail?: string;
  username?: string;
  email?: string;
}

export interface PlatformAuthLoginOptionsIdentitySource {
  sourceId: string;
  realmId: string;
  displayName: string;
  type: PlatformAuthIdentitySourceType;
  authenticationMode: PlatformAuthIdentitySourceAuthenticationMode;
}

export interface PlatformAuthLoginOptionsResponse {
  ok: true;
  identifier: string;
  method: PlatformAuthIdentitySourceAuthenticationMode;
  passwordLoginEnabled: boolean;
  externalLoginEnabled: boolean;
  identitySource: PlatformAuthLoginOptionsIdentitySource;
  externalLoginUrl?: string;
}

export type PlatformAuthExternalLoginProtocol = "oidc" | "saml";

export interface PlatformAuthExternalLoginStartRequest extends PlatformAuthLoginTenantScope {
  usernameOrEmail?: string;
  loginHint?: string;
  returnTo?: string;
}

export interface PlatformAuthExternalLoginStartResponse {
  ok: true;
  protocol: PlatformAuthExternalLoginProtocol;
  identitySource: PlatformAuthLoginOptionsIdentitySource;
  redirectUrl: string;
  callbackUrl: string;
  state: string;
  nonce: string;
  expiresAt: string;
}

export interface PlatformAuthExternalLoginCallbackRequest {
  code?: string;
  state?: string;
  samlResponse?: string;
  relayState?: string;
  error?: string;
  errorDescription?: string;
}

export interface PlatformAuthBootstrapRequest {
  username?: string;
  email?: string;
  displayName?: string;
  password?: string;
}

export interface PlatformAuthRegisterRequest {
  username?: string;
  email?: string;
  displayName?: string;
  password?: string;
  passwordRecoveryQuestion?: PlatformAuthPasswordRecoveryQuestionId;
  passwordRecoveryAnswer?: string;
  locale?: string;
}

export interface PlatformAuthCreateUserRequest {
  username?: string;
  email?: string;
  displayName?: string;
  password?: string;
  passwordRecoveryQuestion?: PlatformAuthPasswordRecoveryQuestionId;
  passwordRecoveryAnswer?: string;
  realmId?: string;
  roles?: string[];
  groups?: string[];
  permissions?: string[];
  organizationIds?: string[];
  markingIds?: string[];
  classificationIds?: string[];
  attributes?: Record<string, PlatformPrincipalAttributeValue>;
  locale?: string;
}

export interface PlatformAuthVersionedMutationRequest {
  expectedUpdatedAt: string;
}

export interface PlatformAuthUpdateUserRequest extends PlatformAuthVersionedMutationRequest {
  approvalId?: string;
  email?: string;
  displayName?: string;
  status?: PlatformAuthUserStatus;
  roles?: string[];
  groups?: string[];
  permissions?: string[];
  organizationIds?: string[];
  markingIds?: string[];
  classificationIds?: string[];
  attributes?: Record<string, PlatformPrincipalAttributeValue>;
  locale?: string;
}

export interface PlatformAuthCreateGroupRequest {
  name?: string;
  displayName?: string;
  description?: string;
  realmId?: string;
  roles?: string[];
  permissions?: string[];
  organizationIds?: string[];
  markingIds?: string[];
  classificationIds?: string[];
  attributes?: Record<string, PlatformPrincipalAttributeValue>;
}

export interface PlatformAuthCreateIdentitySourceRequest {
  name?: string;
  realmId?: string;
  displayName?: string;
  description?: string;
  type?: PlatformAuthIdentitySourceType;
  status?: PlatformAuthIdentitySourceStatus;
  authenticationMode?: PlatformAuthIdentitySourceAuthenticationMode;
  userProvisioning?: PlatformAuthIdentitySourceProvisioningMode;
  groupProvisioning?: PlatformAuthIdentitySourceProvisioningMode;
  managedInPlatform?: boolean;
  loginEnabled?: boolean;
  emailDomains?: string[];
  discoveryUrl?: string;
  issuer?: string;
  clientId?: string;
  clientSecret?: string;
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

export interface PlatformAuthUpdateGroupRequest extends PlatformAuthVersionedMutationRequest {
  approvalId?: string;
  displayName?: string;
  description?: string;
  status?: PlatformAuthGroupStatus;
  roles?: string[];
  permissions?: string[];
  organizationIds?: string[];
  markingIds?: string[];
  classificationIds?: string[];
  attributes?: Record<string, PlatformPrincipalAttributeValue>;
}

export interface PlatformAuthUpdateIdentitySourceRequest extends PlatformAuthVersionedMutationRequest {
  displayName?: string;
  description?: string;
  status?: PlatformAuthIdentitySourceStatus;
  authenticationMode?: PlatformAuthIdentitySourceAuthenticationMode;
  userProvisioning?: PlatformAuthIdentitySourceProvisioningMode;
  groupProvisioning?: PlatformAuthIdentitySourceProvisioningMode;
  managedInPlatform?: boolean;
  loginEnabled?: boolean;
  emailDomains?: string[];
  discoveryUrl?: string;
  issuer?: string;
  clientId?: string;
  clientSecret?: string;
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

export interface PlatformAuthCreateServiceAccountRequest {
  name?: string;
  displayName?: string;
  description?: string;
  roles?: string[];
  groups?: string[];
  permissions?: string[];
}

export interface PlatformAuthUpdateServiceAccountRequest extends PlatformAuthVersionedMutationRequest {
  approvalId?: string;
  displayName?: string;
  description?: string;
  status?: PlatformAuthServiceAccountStatus;
  roles?: string[];
  groups?: string[];
  permissions?: string[];
}

export interface PlatformAuthCreateApiKeyRequest {
  name?: string;
  expiresAt?: string;
}

export interface PlatformAuthChangePasswordRequest {
  currentPassword?: string;
  newPassword?: string;
}

export interface PlatformAuthResetPasswordRequest extends PlatformAuthVersionedMutationRequest {
  newPassword?: string;
}

export interface PlatformAuthPasswordRecoveryQuestionRequest extends PlatformAuthLoginTenantScope {
  usernameOrEmail?: string;
  username?: string;
  email?: string;
}

export interface PlatformAuthPasswordRecoveryQuestionResponse {
  ok: true;
  identifier: string;
  question: PlatformAuthPasswordRecoveryQuestionId;
}

export interface PlatformAuthPasswordRecoveryResetRequest extends PlatformAuthLoginTenantScope {
  usernameOrEmail?: string;
  username?: string;
  email?: string;
  recoveryCode: string;
  newPassword?: string;
}

export interface PlatformAuthPasswordRecoveryResetResponse {
  ok: true;
  revokedSessions: number;
}

export interface PlatformAuthPasswordRecoveryCodeRequest {
  currentPassword: string;
}

export interface PlatformAuthPasswordRecoveryCodeResponse {
  ok: true;
  recoveryCode: string;
}

export interface PlatformAuthMfaStatusResponse {
  ok: true;
  mfa: PlatformAuthMfaSummary;
}

export interface PlatformAuthTotpSetupResponse {
  ok: true;
  secret: string;
  otpauthUrl: string;
}

export interface PlatformAuthTotpEnableRequest {
  code?: string;
}

export interface PlatformAuthTotpEnableResponse {
  ok: true;
  mfa: PlatformAuthMfaSummary;
}

export interface PlatformAuthTotpDisableRequest {
  code?: string;
}

export interface PlatformAuthTotpDisableResponse {
  ok: true;
  mfa: PlatformAuthMfaSummary;
}

export interface PlatformAuthWebAuthnRegistrationOptionsResponse {
  ok: true;
  options: unknown;
}

export interface PlatformAuthWebAuthnRegistrationVerifyRequest {
  label?: string;
  response?: unknown;
}

export interface PlatformAuthWebAuthnRegistrationVerifyResponse {
  ok: true;
  mfa: PlatformAuthMfaSummary;
}

export interface PlatformAuthWebAuthnCredentialDeleteResponse {
  ok: true;
  mfa: PlatformAuthMfaSummary;
  credentialId: string;
}

export interface PlatformAuthWebAuthnAuthenticationOptionsResponse {
  ok: true;
  options: unknown;
}

export interface PlatformAuthLoginResponse {
  ok: true;
  user: PlatformAuthUser;
  principal: PlatformPrincipal;
  session: PlatformAuthSession;
  access?: PlatformAuthEffectiveAccess;
  token: string;
  expiresAt: string;
  refreshToken?: string;
  refreshExpiresAt?: string;
  expiresIn?: number;
}

export interface PlatformAuthNativeTokenResponse {
  ok: true;
  tokenType: "Bearer";
  accessToken: string;
  expiresIn: number;
  expiresAt: string;
  refreshToken: string;
  refreshExpiresAt: string;
  user: PlatformAuthUser;
  principal: PlatformPrincipal;
  session: PlatformAuthSession;
  access?: PlatformAuthEffectiveAccess;
}

export interface PlatformAuthExternalLoginCallbackResponse extends PlatformAuthLoginResponse {
  identitySource: PlatformAuthLoginOptionsIdentitySource;
  returnTo: string;
}

export interface PlatformAuthSessionStartResponse {
  ok: true;
  user: PlatformAuthUser;
  principal: PlatformPrincipal;
  session: PlatformAuthSession;
  access?: PlatformAuthEffectiveAccess;
  expiresAt: string;
}

export interface PlatformAuthRegistrationResponse extends PlatformAuthSessionStartResponse {
  recoveryCode: string;
}

export interface PlatformAuthLogoutResponse {
  ok: true;
}

export interface PlatformAuthPasswordChangeResponse {
  ok: true;
}

export interface PlatformAuthPasswordResetResponse {
  ok: true;
  user: PlatformAuthUser;
  revokedSessions: number;
}

export interface PlatformAuthSessionsResponse {
  ok: true;
  sessions: PlatformAuthSessionRecord[];
}

export interface PlatformAuthAdminSessionListSummary {
  active: number;
  inactive: number;
  total: number;
}

export interface PlatformAuthAdminSessionListCursor {
  issuedAt: string;
  sessionId: string;
}

export interface PlatformAuthAdminSessionsResponse
  extends PageEnvelope<PlatformAuthSessionRecord, PlatformAuthAdminSessionListCursor> {
  ok: true;
  summary: PlatformAuthAdminSessionListSummary;
}

/** Bounded session directory for the currently authenticated principal only. */
export interface PlatformAuthOwnSessionsResponse
  extends PageEnvelope<PlatformAuthSessionRecord, PlatformAuthAdminSessionListCursor> {
  ok: true;
  summary: PlatformAuthAdminSessionListSummary;
}

export interface PlatformAuthSessionRevokeResponse {
  ok: true;
  session: PlatformAuthSessionRecord;
}

export interface PlatformAuthOtherSessionsRevokeResponse {
  ok: true;
  revokedSessions: number;
}

export interface PlatformAuthAuditEventsResponse
  extends PageEnvelope<PlatformAuthAuditEvent, { createdAt: string; eventId: string }> {
  ok: true;
  summary: {
    total: number;
    byEventType: Record<string, number>;
  };
}

export interface PlatformAuthUsersResponse
  extends PageEnvelope<PlatformAuthUser, { username: string; userId: string }> {
  ok: true;
  summary: {
    active: number;
    disabled: number;
    total: number;
    withEmail: number;
    withExternalIdentity: number;
  };
}

export interface PlatformAuthIdentitySourcesResponse
  extends PageEnvelope<PlatformAuthIdentitySource, { name: string; sourceId: string }> {
  ok: true;
  summary: {
    active: number;
    disabled: number;
    external: number;
    loginEnabled: number;
    total: number;
  };
}

export interface PlatformAuthIdentitySourceResponse {
  ok: true;
  source: PlatformAuthIdentitySource;
}

export interface PlatformAuthIdentitySourceDeleteResponse {
  ok: true;
  sourceId: string;
  realmId: string;
  userCount: number;
  groupCount: number;
}

export interface PlatformAuthUserResponse {
  ok: true;
  user: PlatformAuthUser;
}

export interface PlatformAuthUserDeleteResponse {
  ok: true;
  userId: string;
  revokedSessions: number;
}

export interface PlatformAuthGroupsResponse
  extends PageEnvelope<PlatformAuthGroup, { name: string; groupId: string }> {
  ok: true;
  summary: {
    active: number;
    disabled: number;
    total: number;
  };
}

export interface PlatformAuthGroupResponse {
  ok: true;
  group: PlatformAuthGroup;
}

export interface PlatformAuthGroupDeleteResponse {
  ok: true;
  groupId: string;
  userCount: number;
}

export interface PlatformAuthServiceAccountsResponse
  extends PageEnvelope<PlatformAuthServiceAccount, { name: string; serviceAccountId: string }> {
  ok: true;
  summary: {
    active: number;
    disabled: number;
    total: number;
    apiKeys: PlatformAuthApiKeySummary;
  };
}

export interface PlatformAuthApiKeySummary {
  active: number;
  expired: number;
  revoked: number;
  total: number;
}

export interface PlatformAuthApiKeyListCursor {
  createdAt: string;
  apiKeyId: string;
}

export interface PlatformAuthApiKeysResponse
  extends PageEnvelope<PlatformAuthApiKey, PlatformAuthApiKeyListCursor> {
  ok: true;
  serviceAccountId: string;
  summary: PlatformAuthApiKeySummary;
}

export interface PlatformAuthServiceAccountResponse {
  ok: true;
  serviceAccount: PlatformAuthServiceAccount;
}

export interface PlatformAuthServiceAccountDeleteResponse {
  ok: true;
  serviceAccountId: string;
  userId: string;
  apiKeyCount: number;
}

export interface PlatformAuthApiKeyCreateResponse {
  ok: true;
  serviceAccount: PlatformAuthServiceAccount;
  apiKey: PlatformAuthApiKey;
  token: string;
}

export interface PlatformAuthApiKeyRevokeResponse {
  ok: true;
  serviceAccount: PlatformAuthServiceAccount;
  apiKey: PlatformAuthApiKey;
}

export interface PlatformAuthPermissionDescriptor {
  id: string;
  label: string;
  description: string;
  category: string;
  grantsAll?: boolean;
  builtIn?: boolean;
}

export interface PlatformAuthRoleDescriptor {
  id: string;
  label: string;
  description: string;
  permissions: string[];
  builtIn: boolean;
  assignable?: boolean;
  defaultForNewUsers?: boolean;
}

export interface PlatformAuthEffectiveAccessGroup {
  groupId: string;
  name: string;
  displayName: string;
}

export interface PlatformAuthEffectiveAccess {
  roles: PlatformAuthRoleDescriptor[];
  groups: PlatformAuthEffectiveAccessGroup[];
  permissions: PlatformAuthPermissionDescriptor[];
}

export interface PlatformAuthRoleSetColumn {
  id: string;
  label: string;
  description: string;
  permissions: string[];
  includes?: string[];
}

export interface PlatformAuthRoleSetOperation {
  id: string;
  label: string;
  description?: string;
  grants: string[];
}

export interface PlatformAuthRoleSetOperationGroup {
  id: string;
  label: string;
  operations: PlatformAuthRoleSetOperation[];
}

export interface PlatformAuthRoleSetDescriptor {
  id: string;
  scope: "platform" | "project";
  label: string;
  description: string;
  builtIn?: boolean;
  columns: PlatformAuthRoleSetColumn[];
  operationGroups: PlatformAuthRoleSetOperationGroup[];
}

export interface PlatformAuthAuthorizationModelResponse {
  ok: true;
  kind: "platform_auth_authorization_model";
  generatedAt: string;
  permissions: PlatformAuthPermissionDescriptor[];
  roles: PlatformAuthRoleDescriptor[];
  roleSets: PlatformAuthRoleSetDescriptor[];
}

export interface PlatformAuthGrantCatalogResponse {
  ok: true;
  kind: "platform_auth_grant_catalog";
  generatedAt: string;
  roles: PlatformAuthRoleDescriptor[];
  permissions: PlatformAuthPermissionDescriptor[];
  groups: PlatformAuthGroup[];
}

export interface PlatformObjectSecurityReferenceCatalogResponse {
  ok: true;
  kind: "platform_object_security_reference_catalog";
  generatedAt: string;
  roles: PlatformAuthRoleDescriptor[];
  permissions: PlatformAuthPermissionDescriptor[];
}

export interface PlatformObjectSecurityReferenceValidationRequest {
  userIds: string[];
  groupIds: string[];
  roleIds: string[];
  permissionIds: string[];
}

export interface PlatformObjectSecurityReferenceValidationResponse {
  ok: true;
  kind: "platform_object_security_reference_validation";
  generatedAt: string;
  unknownUserIds: string[];
  disabledUserIds: string[];
  unknownGroupIds: string[];
  disabledGroupIds: string[];
  unknownRoleIds: string[];
  unknownPermissionIds: string[];
}

export interface PlatformObjectSecurityReferenceUsageRecord {
  objectTypeId: string;
  policyId: string;
  layer: "object" | "property";
  projectId?: string;
}

export interface PlatformObjectSecurityReferenceUsageResponse {
  total: number;
  usages: PlatformObjectSecurityReferenceUsageRecord[];
}

export interface PlatformPrincipalResponse {
  ok: true;
  kind: "platform_principal";
  generatedAt: string;
  mode: PlatformIdentityProviderMode;
  productionReady: boolean;
  authenticated: boolean;
  principal: PlatformPrincipal;
  session?: PlatformIdentitySessionDescriptor;
  diagnostics: {
    source?: PlatformPrincipalSource;
    credentialSource?: PlatformIdentityCredentialSource;
    acceptedRequestHeaders: string[];
    warnings: string[];
  };
  nextActions: string[];
}
