import {
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  iso,
  type PlatformAuthStoredApiKey,
  type PlatformAuthStoredGroup,
  type PlatformAuthStoredIdentitySource,
  type PlatformAuthStoredMfaState,
  type PlatformAuthStoredServiceAccount,
  type PlatformAuthStoredSession,
  type PlatformAuthStoredUser,
  type PlatformAuthStoredWebAuthnCredential
} from "../model/platform_auth_model.js";
import type { PlatformAuthRepository } from "./platform_auth_repository.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export function userTenantScope(user: Pick<PlatformAuthStoredUser, "organizationId" | "defaultSpaceId">): PlatformTenantScope {
  return {
    organizationId: user.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: user.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID
  };
}

export function groupTenantScope(group: Pick<PlatformAuthStoredGroup, "organizationId" | "defaultSpaceId">): PlatformTenantScope {
  return {
    organizationId: group.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: group.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID
  };
}

export function serviceAccountTenantScope(account: Pick<PlatformAuthStoredServiceAccount, "organizationId" | "defaultSpaceId">): PlatformTenantScope {
  return {
    organizationId: account.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: account.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID
  };
}

export function apiKeyTenantScope(apiKey: Pick<PlatformAuthStoredApiKey, "organizationId" | "spaceId">): PlatformTenantScope {
  return {
    organizationId: apiKey.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: apiKey.spaceId || DEFAULT_PLATFORM_SPACE_ID
  };
}

export function sessionTenantScope(session: Pick<PlatformAuthStoredSession, "organizationId" | "spaceId">): PlatformTenantScope {
  return {
    organizationId: session.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: session.spaceId || DEFAULT_PLATFORM_SPACE_ID
  };
}

export function eventTenantScope(event: Parameters<PlatformAuthRepository["appendEvent"]>[0]): PlatformTenantScope {
  return {
    organizationId: event.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: event.spaceId || DEFAULT_PLATFORM_SPACE_ID
  };
}

export function normalizeEventLimit(limit: number | undefined): number {
  if (!Number.isFinite(limit) || !limit) return 100;
  return Math.max(1, Math.min(Math.floor(limit), 500));
}

export function normalizeListLimit(limit: number | undefined, fallback: number): number {
  if (!Number.isFinite(limit) || !limit) return fallback;
  return Math.max(1, Math.min(Math.floor(limit), 1000));
}

export function mapProvisioningMode(value: unknown): PlatformAuthStoredIdentitySource["userProvisioning"] {
  return value === "external_managed" || value === "just_in_time" ? value : "platform_managed";
}

export function identitySourceMetadata(source: PlatformAuthStoredIdentitySource): Record<string, unknown> {
  return {
    ...(source.clientId ? { clientId: source.clientId } : {}),
    ...(source.clientSecretRef ? { clientSecretRef: source.clientSecretRef } : {}),
    ...(source.emailDomains?.length ? { emailDomains: source.emailDomains } : {}),
    ...(source.discoveryUrl ? { discoveryUrl: source.discoveryUrl } : {}),
    ...(source.authorizationEndpoint ? { authorizationEndpoint: source.authorizationEndpoint } : {}),
    ...(source.tokenEndpoint ? { tokenEndpoint: source.tokenEndpoint } : {}),
    ...(source.jwksUri ? { jwksUri: source.jwksUri } : {}),
    ...(source.scopes?.length ? { scopes: source.scopes } : {}),
    ...(source.groupClaim ? { groupClaim: source.groupClaim } : {}),
    ...(source.ssoUrl ? { ssoUrl: source.ssoUrl } : {}),
    ...(source.entityId ? { entityId: source.entityId } : {}),
    ...(source.x509Certificate ? { x509Certificate: source.x509Certificate } : {}),
    ...(source.x509CertificateFingerprint ? { x509CertificateFingerprint: source.x509CertificateFingerprint } : {})
  };
}

export function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function textArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String).filter(Boolean) : [];
}

export function passwordRiskJson(risk: PlatformAuthStoredUser["passwordRisk"]): string {
  return JSON.stringify(risk?.changeRequired ? risk : null);
}

export function userMetadata(user: PlatformAuthStoredUser): Record<string, unknown> {
  return {
    ...(user.passwordRisk?.changeRequired ? { passwordRisk: user.passwordRisk } : {}),
    ...(user.passwordRecovery ? { passwordRecovery: user.passwordRecovery } : {}),
    ...(user.passwordRecoveryCode ? { passwordRecoveryCode: user.passwordRecoveryCode } : {}),
    ...principalSecurityMetadata(user)
  };
}

export function groupMetadata(group: PlatformAuthStoredGroup): Record<string, unknown> {
  return principalSecurityMetadata(group);
}

export function mapPrincipalSecurityMetadata(value: unknown): Pick<
  PlatformAuthStoredUser,
  "organizationIds" | "markingIds" | "classificationIds" | "attributes"
> {
  const metadata = objectRecord(value);
  const attributes = objectRecord(metadata.securityAttributes);
  return {
    organizationIds: textArray(metadata.securityOrganizationIds),
    markingIds: textArray(metadata.securityMarkingIds),
    classificationIds: textArray(metadata.securityClassificationIds),
    attributes: Object.fromEntries(Object.entries(attributes).filter(([, attribute]) => (
      attribute === null
      || ["string", "number", "boolean"].includes(typeof attribute)
      || (Array.isArray(attribute) && attribute.every((item) => item === null || ["string", "number", "boolean"].includes(typeof item)))
    ))) as NonNullable<PlatformAuthStoredUser["attributes"]>
  };
}

function principalSecurityMetadata(subject: Pick<
  PlatformAuthStoredUser,
  "organizationIds" | "markingIds" | "classificationIds" | "attributes"
>): Record<string, unknown> {
  return {
    ...(subject.organizationIds?.length ? { securityOrganizationIds: subject.organizationIds } : {}),
    ...(subject.markingIds?.length ? { securityMarkingIds: subject.markingIds } : {}),
    ...(subject.classificationIds?.length ? { securityClassificationIds: subject.classificationIds } : {}),
    ...(subject.attributes && Object.keys(subject.attributes).length ? { securityAttributes: subject.attributes } : {})
  };
}

export function mapPasswordRisk(value: unknown): PlatformAuthStoredUser["passwordRisk"] | undefined {
  const metadata = objectRecord(value);
  const risk = objectRecord(metadata.passwordRisk);
  if (risk.changeRequired !== true || risk.reason !== "legacy_weak_password") return undefined;
  const message = typeof risk.message === "string" && risk.message.trim()
    ? risk.message.trim()
    : "This account signed in with a password that no longer meets the platform password policy.";
  const detectedAt = typeof risk.detectedAt === "string" && risk.detectedAt.trim()
    ? iso(risk.detectedAt)
    : new Date(0).toISOString();
  return {
    changeRequired: true,
    reason: "legacy_weak_password",
    message,
    detectedAt
  };
}

export function mapPasswordRecovery(value: unknown): PlatformAuthStoredUser["passwordRecovery"] | undefined {
  const metadata = objectRecord(value);
  const recovery = objectRecord(metadata.passwordRecovery);
  const question = typeof recovery.question === "string" && recovery.question.trim()
    ? recovery.question.trim()
    : undefined;
  const answerHash = typeof recovery.answerHash === "string" && recovery.answerHash.trim()
    ? recovery.answerHash.trim()
    : undefined;
  const answerAlgorithm = typeof recovery.answerAlgorithm === "string" && recovery.answerAlgorithm.trim()
    ? recovery.answerAlgorithm.trim()
    : undefined;
  if (!question || !answerHash || !answerAlgorithm) return undefined;
  if (!["first_project", "first_pet", "childhood_nickname", "birth_city", "favorite_teacher", "first_company"].includes(question)) {
    return undefined;
  }
  const updatedAt = typeof recovery.updatedAt === "string" && recovery.updatedAt.trim()
    ? iso(recovery.updatedAt)
    : new Date(0).toISOString();
  return {
    configured: true,
    question: question as NonNullable<PlatformAuthStoredUser["passwordRecovery"]>["question"],
    answerHash,
    answerAlgorithm,
    updatedAt
  };
}

export function mapPasswordRecoveryCode(value: unknown): PlatformAuthStoredUser["passwordRecoveryCode"] {
  const code = objectRecord(objectRecord(value).passwordRecoveryCode);
  if (typeof code.digest !== "string" || !/^[0-9a-f]{64}$/u.test(code.digest)
    || typeof code.issuedAt !== "string" || !Number.isFinite(Date.parse(code.issuedAt))) return undefined;
  return { digest: code.digest, issuedAt: iso(code.issuedAt) };
}

export function mapMfa(value: unknown): PlatformAuthStoredMfaState {
  const mfa = objectRecord(value);
  const totp = objectRecord(mfa.totp);
  const webauthn = objectRecord(mfa.webauthn);
  const credentials = mapWebAuthnCredentials(webauthn.credentials);
  const secret = typeof totp.secret === "string" && totp.secret.trim() ? totp.secret.trim() : undefined;
  const pendingSecret = typeof totp.pendingSecret === "string" && totp.pendingSecret.trim() ? totp.pendingSecret.trim() : undefined;
  const encryptedSecret = typeof totp.encryptedSecret === "string" ? totp.encryptedSecret : undefined;
  const encryptedPendingSecret = typeof totp.encryptedPendingSecret === "string" ? totp.encryptedPendingSecret : undefined;
  const enabled = totp.enabled === true || mfa.totpEnabled === true;
  const hasTotpState = enabled || secret !== undefined || pendingSecret !== undefined
    || encryptedSecret !== undefined || encryptedPendingSecret !== undefined;
  const hasWebAuthnState = credentials.length > 0
    || typeof webauthn.registrationChallenge === "string"
    || typeof webauthn.authenticationChallenge === "string";
  // The first registration has no credential yet: its pending challenge is
  // nevertheless durable security state needed by the verification request.
  if (!hasTotpState && !hasWebAuthnState) return { totpEnabled: false };
  return {
    totpEnabled: enabled,
    ...(enabled && typeof totp.enabledAt === "string" ? { enabledAt: iso(totp.enabledAt) } : {}),
    ...(credentials.length ? {
      passkeys: credentials.map((credential) => ({
        credentialId: credential.credentialId,
        ...(credential.label ? { label: credential.label } : {}),
        createdAt: credential.createdAt,
        ...(credential.lastUsedAt ? { lastUsedAt: credential.lastUsedAt } : {}),
        ...(credential.backedUp !== undefined ? { backedUp: credential.backedUp } : {}),
        ...(credential.deviceType ? { deviceType: credential.deviceType } : {})
      }))
    } : {}),
    ...(hasTotpState ? { totp: {
      enabled,
      ...(secret ? { secret } : {}),
      ...(pendingSecret ? { pendingSecret } : {}),
      ...(encryptedSecret === undefined ? {} : { encryptedSecret }),
      ...(encryptedPendingSecret === undefined ? {} : { encryptedPendingSecret }),
      ...(typeof totp.enabledAt === "string" ? { enabledAt: iso(totp.enabledAt) } : {}),
      ...(typeof totp.lastUsedCounter === "number" && Number.isSafeInteger(totp.lastUsedCounter)
        ? { lastUsedCounter: totp.lastUsedCounter }
        : {}),
      ...(typeof totp.updatedAt === "string" ? { updatedAt: iso(totp.updatedAt) } : {})
    } } : {}),
    ...(hasWebAuthnState ? {
      webauthn: {
        credentials,
        ...(typeof webauthn.registrationChallenge === "string" ? { registrationChallenge: webauthn.registrationChallenge } : {}),
        ...(typeof webauthn.authenticationChallenge === "string" ? { authenticationChallenge: webauthn.authenticationChallenge } : {}),
        ...(typeof webauthn.authenticationUserId === "string" ? { authenticationUserId: webauthn.authenticationUserId } : {}),
        ...(typeof webauthn.updatedAt === "string" ? { updatedAt: iso(webauthn.updatedAt) } : {})
      }
    } : {})
  };
}

function mapWebAuthnCredentials(value: unknown): PlatformAuthStoredWebAuthnCredential[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const credential = objectRecord(item);
    const credentialId = typeof credential.credentialId === "string" ? credential.credentialId : "";
    const publicKey = typeof credential.publicKey === "string" ? credential.publicKey : "";
    const createdAt = typeof credential.createdAt === "string" ? credential.createdAt : "";
    if (!credentialId || !publicKey || !createdAt) return [];
    return [{
      credentialId,
      publicKey,
      counter: typeof credential.counter === "number" && Number.isFinite(credential.counter) ? credential.counter : 0,
      ...(typeof credential.label === "string" && credential.label.trim() ? { label: credential.label.trim() } : {}),
      createdAt: iso(createdAt),
      ...(typeof credential.lastUsedAt === "string" ? { lastUsedAt: iso(credential.lastUsedAt) } : {}),
      ...(credential.backedUp !== undefined ? { backedUp: credential.backedUp === true } : {}),
      ...(credential.deviceType === "singleDevice" || credential.deviceType === "multiDevice" ? { deviceType: credential.deviceType } : {}),
      ...(Array.isArray(credential.transports) ? { transports: credential.transports.map(String).filter(Boolean) } : {})
    }];
  });
}

export function mapExternalIdentities(value: unknown): PlatformAuthStoredUser["externalIdentities"] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const identity = objectRecord(item);
    const sourceId = typeof identity.sourceId === "string" ? identity.sourceId : "";
    const realmId = typeof identity.realmId === "string" ? identity.realmId : "";
    const subject = typeof identity.subject === "string" ? identity.subject : "";
    const linkedAt = typeof identity.linkedAt === "string" ? identity.linkedAt : "";
    if (!sourceId || !realmId || !subject || !linkedAt) return [];
    return [{
      sourceId,
      realmId,
      subject,
      ...(typeof identity.issuer === "string" ? { issuer: identity.issuer } : {}),
      ...(typeof identity.email === "string" ? { email: identity.email } : {}),
      linkedAt: iso(linkedAt),
      ...(typeof identity.lastLoginAt === "string" ? { lastLoginAt: iso(identity.lastLoginAt) } : {})
    }];
  });
}

export function isPlatformSecretRef(value: unknown): value is PlatformAuthStoredIdentitySource["clientSecretRef"] {
  if (!value || typeof value !== "object") return false;
  const ref = value as Partial<NonNullable<PlatformAuthStoredIdentitySource["clientSecretRef"]>>;
  return ref.kind === "platform_secret_ref" && typeof ref.ref === "string" && (ref.scope === "platform" || ref.scope === "user");
}
