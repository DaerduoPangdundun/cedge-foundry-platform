import {
  PLATFORM_AUTH_PASSWORD_RECOVERY_QUESTION_IDS,
  type PlatformAuthBootstrapRequest,
  type PlatformAuthChangePasswordRequest,
  type PlatformAuthCreateApiKeyRequest,
  type PlatformAuthCreateGroupRequest,
  type PlatformAuthCreateIdentitySourceRequest,
  type PlatformAuthCreateServiceAccountRequest,
  type PlatformAuthCreateUserRequest,
  type PlatformAuthExternalLoginStartRequest,
  type PlatformAuthLoginOptionsRequest,
  type PlatformAuthLoginRequest,
  type PlatformAuthNativeLoginRequest,
  type PlatformAuthNativeRefreshRequest,
  type PlatformAuthNativeSsoExchangeRequest,
  type PlatformAuthNativeSsoStartRequest,
  type PlatformAuthPasswordRecoveryQuestionRequest,
  type PlatformAuthPasswordRecoveryResetRequest,
  type PlatformAuthRegisterRequest,
  type PlatformAuthResetPasswordRequest,
  type PlatformAuthTotpDisableRequest,
  type PlatformAuthTotpEnableRequest,
  type PlatformAuthUpdateGroupRequest,
  type PlatformAuthUpdateIdentitySourceRequest,
  type PlatformAuthUpdateServiceAccountRequest,
  type PlatformAuthUpdateUserRequest,
  type PlatformAuthVersionedMutationRequest,
  type PlatformAuthWebAuthnRegistrationVerifyRequest,
  type PlatformAuthWebAuthnCompleteAuthenticationRequest,
  type PlatformAuthWebAuthnStartAuthenticationRequest
} from "#shared/identity";
import type {
  PlatformSubscriptionCheckoutRequest,
  PlatformSubscriptionManualActivationRequest
} from "#shared";
import { z } from "zod";

const boundedId = z.string().trim().min(1).max(160);
const boundedIdentifier = z.string().trim().min(1).max(320);
const boundedDisplayName = z.string().trim().min(1).max(512);
const boundedPassword = z.string().min(1).max(4_096);
const boundedLocale = z.string().trim().min(1).max(64);
const boundedText = z.string().trim().max(4_096);
const boundedSecret = z.string().min(1).max(1_048_576);
const boundedStringList = z.array(boundedId).max(10_000);
const isoTimestamp = z.string().trim().min(1).max(64).refine(
  (value) => Number.isFinite(Date.parse(value)),
  "expected an ISO timestamp"
);
const optionalHttpUrl = z.string().trim().url().max(2_048).optional();
const optionalHttpOrRelativeUrl = z.string().trim().max(2_048).refine((value) => {
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}, "expected an HTTP(S) URL or root-relative path").optional();
const principalAttributeScalar = z.union([z.string().max(4_096), z.number().finite(), z.boolean(), z.null()]);
const principalAttributeValue = z.union([principalAttributeScalar, z.array(principalAttributeScalar).max(1_000)]);
const principalAttributes = z.record(z.string().min(1).max(320), principalAttributeValue);

const principalAssignments = {
  roles: boundedStringList.optional(),
  groups: boundedStringList.optional(),
  permissions: boundedStringList.optional()
};

const governedPrincipalAssignments = {
  ...principalAssignments,
  organizationIds: boundedStringList.optional(),
  markingIds: boundedStringList.optional(),
  classificationIds: boundedStringList.optional(),
  attributes: principalAttributes.optional()
};

const versionedMutation = {
  expectedUpdatedAt: isoTimestamp
};

const identitySourceFields = {
  displayName: boundedDisplayName.optional(),
  description: boundedText.optional(),
  status: z.enum(["active", "disabled"]).optional(),
  authenticationMode: z.enum(["local_password", "external_sso"]).optional(),
  userProvisioning: z.enum(["platform_managed", "external_managed", "just_in_time"]).optional(),
  groupProvisioning: z.enum(["platform_managed", "external_managed", "just_in_time"]).optional(),
  managedInPlatform: z.boolean().optional(),
  loginEnabled: z.boolean().optional(),
  emailDomains: z.array(boundedIdentifier).max(1_000).optional(),
  discoveryUrl: optionalHttpUrl,
  issuer: z.string().trim().min(1).max(2_048).optional(),
  clientId: boundedIdentifier.optional(),
  clientSecret: boundedSecret.optional(),
  authorizationEndpoint: optionalHttpUrl,
  tokenEndpoint: optionalHttpUrl,
  jwksUri: optionalHttpUrl,
  scopes: boundedStringList.optional(),
  groupClaim: boundedIdentifier.optional(),
  ssoUrl: optionalHttpUrl,
  entityId: z.string().trim().min(1).max(2_048).optional(),
  x509Certificate: boundedSecret.optional(),
  x509CertificateFingerprint: z.string().trim().min(1).max(512).optional()
};

const loginTenantScope = z.strictObject({
  organizationId: boundedId,
  spaceId: boundedId
});

const loginIdentity = {
  email: boundedIdentifier.optional(),
  username: boundedIdentifier.optional(),
  usernameOrEmail: boundedIdentifier.optional()
};

export const platformAuthBootstrapRequestSchema = z.strictObject({
  displayName: boundedDisplayName.optional(),
  email: boundedIdentifier.optional(),
  password: boundedPassword.optional(),
  username: boundedIdentifier.optional()
}) satisfies z.ZodType<PlatformAuthBootstrapRequest>;

export const platformAuthRegisterRequestSchema = z.strictObject({
  displayName: boundedDisplayName.optional(),
  email: boundedIdentifier.optional(),
  locale: boundedLocale.optional(),
  password: boundedPassword.optional(),
  passwordRecoveryAnswer: z.string().min(1).max(4_096).optional(),
  passwordRecoveryQuestion: z.enum(PLATFORM_AUTH_PASSWORD_RECOVERY_QUESTION_IDS).optional(),
  username: boundedIdentifier.optional()
}) satisfies z.ZodType<PlatformAuthRegisterRequest>;

export const platformAuthLoginRequestSchema = loginTenantScope.extend({
  ...loginIdentity,
  password: boundedPassword.optional(),
  totpCode: z.string().trim().min(1).max(64).optional()
}).strict() satisfies z.ZodType<PlatformAuthLoginRequest>;

const platformAuthNativeDeviceSchema = z.strictObject({
  deviceId: boundedId,
  deviceName: z.string().trim().min(1).max(200).optional(),
  platform: z.enum(["android", "ios", "windows", "macos", "linux", "unknown"]),
  appId: boundedId.optional(),
  appVersion: z.string().trim().min(1).max(100).optional()
});

export const platformAuthNativeLoginRequestSchema = platformAuthLoginRequestSchema.extend({
  device: platformAuthNativeDeviceSchema
}).strict() satisfies z.ZodType<PlatformAuthNativeLoginRequest>;

export const platformAuthNativeRefreshRequestSchema = z.strictObject({
  refreshToken: z.string().trim().min(1).max(16_384),
  deviceId: boundedId
}) satisfies z.ZodType<PlatformAuthNativeRefreshRequest>;

export const platformAuthNativeSsoStartRequestSchema = loginTenantScope.extend({
  usernameOrEmail: boundedIdentifier.optional(),
  loginHint: boundedIdentifier.optional(),
  redirectUri: z.string().trim().min(1).max(2_048),
  codeChallenge: z.string().trim().length(43).regex(/^[A-Za-z0-9_-]+$/u),
  codeChallengeMethod: z.literal("S256"),
  device: platformAuthNativeDeviceSchema
}).strict() satisfies z.ZodType<PlatformAuthNativeSsoStartRequest>;

export const platformAuthNativeSsoExchangeRequestSchema = z.strictObject({
  authorizationCode: z.string().trim().min(1).max(16_384),
  codeVerifier: z.string().trim().min(43).max(128).regex(/^[A-Za-z0-9._~-]+$/u)
}) satisfies z.ZodType<PlatformAuthNativeSsoExchangeRequest>;

export const platformAuthLoginOptionsRequestSchema = loginTenantScope.extend(loginIdentity).strict() satisfies z.ZodType<PlatformAuthLoginOptionsRequest>;

export const platformAuthPasswordRecoveryQuestionRequestSchema = loginTenantScope.extend(loginIdentity).strict() satisfies z.ZodType<PlatformAuthPasswordRecoveryQuestionRequest>;

export const platformAuthPasswordRecoveryResetRequestSchema = loginTenantScope.extend({
  ...loginIdentity,
  answer: z.string().min(1).max(4_096).optional(),
  newPassword: boundedPassword.optional()
}).strict() satisfies z.ZodType<PlatformAuthPasswordRecoveryResetRequest>;

export const platformAuthWebAuthnStartAuthenticationRequestSchema = loginTenantScope.extend(loginIdentity).strict() satisfies z.ZodType<PlatformAuthWebAuthnStartAuthenticationRequest>;

export const platformAuthWebAuthnCompleteAuthenticationRequestSchema = loginTenantScope.extend({
  ...loginIdentity,
  response: z.record(z.string(), z.unknown()).optional()
}).strict() satisfies z.ZodType<PlatformAuthWebAuthnCompleteAuthenticationRequest>;

export const platformAuthExternalLoginStartRequestSchema = loginTenantScope.extend({
  loginHint: boundedIdentifier.optional(),
  returnTo: z.string().trim().min(1).max(2_048).optional(),
  usernameOrEmail: boundedIdentifier.optional()
}).strict() satisfies z.ZodType<PlatformAuthExternalLoginStartRequest>;

export const platformAuthChangePasswordRequestSchema = z.strictObject({
  currentPassword: boundedPassword.optional(),
  newPassword: boundedPassword.optional()
}) satisfies z.ZodType<PlatformAuthChangePasswordRequest>;

export const platformAuthCreateUserRequestSchema = z.strictObject({
  username: boundedIdentifier.optional(),
  email: boundedIdentifier.optional(),
  displayName: boundedDisplayName.optional(),
  password: boundedPassword.optional(),
  passwordRecoveryQuestion: z.enum(PLATFORM_AUTH_PASSWORD_RECOVERY_QUESTION_IDS).optional(),
  passwordRecoveryAnswer: z.string().min(1).max(4_096).optional(),
  realmId: boundedId.optional(),
  ...governedPrincipalAssignments,
  locale: boundedLocale.optional()
}) satisfies z.ZodType<PlatformAuthCreateUserRequest>;

export const platformAuthVersionedMutationRequestSchema = z.strictObject(versionedMutation) satisfies
  z.ZodType<PlatformAuthVersionedMutationRequest>;

export const platformAuthUpdateUserRequestSchema = z.strictObject({
  ...versionedMutation,
  approvalId: boundedId.optional(),
  email: boundedIdentifier.optional(),
  displayName: boundedDisplayName.optional(),
  status: z.enum(["active", "disabled"]).optional(),
  ...governedPrincipalAssignments,
  locale: boundedLocale.optional()
}) satisfies z.ZodType<PlatformAuthUpdateUserRequest>;

export const platformAuthCreateGroupRequestSchema = z.strictObject({
  name: boundedId.optional(),
  displayName: boundedDisplayName.optional(),
  description: boundedText.optional(),
  realmId: boundedId.optional(),
  ...governedPrincipalAssignments
}) satisfies z.ZodType<PlatformAuthCreateGroupRequest>;

export const platformAuthUpdateGroupRequestSchema = z.strictObject({
  ...versionedMutation,
  approvalId: boundedId.optional(),
  displayName: boundedDisplayName.optional(),
  description: boundedText.optional(),
  status: z.enum(["active", "disabled"]).optional(),
  ...governedPrincipalAssignments
}) satisfies z.ZodType<PlatformAuthUpdateGroupRequest>;

export const platformAuthCreateIdentitySourceRequestSchema = z.strictObject({
  name: boundedId.optional(),
  realmId: boundedId.optional(),
  type: z.enum(["internal", "saml", "oidc", "adfs"]).optional(),
  ...identitySourceFields
}) satisfies z.ZodType<PlatformAuthCreateIdentitySourceRequest>;

export const platformAuthUpdateIdentitySourceRequestSchema = z.strictObject({
  ...versionedMutation,
  ...identitySourceFields
}) satisfies z.ZodType<PlatformAuthUpdateIdentitySourceRequest>;

export const platformAuthResetPasswordRequestSchema = z.strictObject({
  ...versionedMutation,
  newPassword: boundedPassword.optional()
}) satisfies z.ZodType<PlatformAuthResetPasswordRequest>;

export const platformAuthCreateServiceAccountRequestSchema = z.strictObject({
  name: boundedId.optional(),
  displayName: boundedDisplayName.optional(),
  description: boundedText.optional(),
  ...principalAssignments
}) satisfies z.ZodType<PlatformAuthCreateServiceAccountRequest>;

export const platformAuthUpdateServiceAccountRequestSchema = z.strictObject({
  ...versionedMutation,
  approvalId: boundedId.optional(),
  displayName: boundedDisplayName.optional(),
  description: boundedText.optional(),
  status: z.enum(["active", "disabled"]).optional(),
  ...principalAssignments
}) satisfies z.ZodType<PlatformAuthUpdateServiceAccountRequest>;

export const platformAuthCreateApiKeyRequestSchema = z.strictObject({
  name: boundedId.optional(),
  expiresAt: isoTimestamp.optional()
}) satisfies z.ZodType<PlatformAuthCreateApiKeyRequest>;

export const platformAuthTotpEnableRequestSchema = z.strictObject({
  code: z.string().trim().min(1).max(64).optional()
}) satisfies z.ZodType<PlatformAuthTotpEnableRequest>;

export const platformAuthTotpDisableRequestSchema = z.strictObject({
  code: z.string().trim().min(1).max(64).optional()
}) satisfies z.ZodType<PlatformAuthTotpDisableRequest>;

export const platformAuthWebAuthnRegistrationVerifyRequestSchema = z.strictObject({
  label: boundedDisplayName.optional(),
  response: z.record(z.string(), z.unknown()).optional()
}) satisfies z.ZodType<PlatformAuthWebAuthnRegistrationVerifyRequest>;

export const platformSubscriptionCheckoutRequestSchema = z.strictObject({
  planId: z.enum(["starter", "team", "enterprise"]),
  interval: z.enum(["month", "year", "contract"]).optional(),
  idempotencyKey: boundedId.optional(),
  successUrl: optionalHttpOrRelativeUrl,
  cancelUrl: optionalHttpOrRelativeUrl
}) satisfies z.ZodType<PlatformSubscriptionCheckoutRequest>;

const subscriptionEntitlements = z.strictObject({
  storageGb: z.number().finite().nonnegative().optional(),
  aiTokensMonthly: z.number().finite().nonnegative().optional(),
  embeddingAndMultimodal: z.boolean(),
  teamWorkspace: z.boolean(),
  ontologyAndContour: z.boolean(),
  aipLogicAndAgentStudio: z.boolean(),
  auditExport: z.boolean(),
  privateDeployment: z.boolean(),
  sso: z.boolean(),
  scim: z.boolean(),
  support: z.enum(["community", "business", "sla"])
});

export const platformSubscriptionManualActivationRequestSchema = z.strictObject({
  userId: boundedId,
  planId: z.enum(["starter", "team", "enterprise"]),
  status: z.enum(["trialing", "active", "past_due", "canceled", "contact_required"]).optional(),
  currentPeriodEnd: isoTimestamp.optional(),
  entitlements: subscriptionEntitlements.partial().optional(),
  checkoutReferenceId: boundedId.optional()
}) satisfies z.ZodType<PlatformSubscriptionManualActivationRequest>;
