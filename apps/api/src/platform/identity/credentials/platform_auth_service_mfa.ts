import type {
  AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
  VerifiedAuthenticationResponse,
  VerifiedRegistrationResponse,
  verifyAuthenticationResponse,
  verifyRegistrationResponse
} from "@simplewebauthn/server";
import {
  assertActiveUser,
  nextUpdatedAt,
  nowIso,
  PlatformAuthError,
  publicMfaSummary,
  publicUser,
  type PlatformAuthService,
  type PlatformAuthStoredUser
} from "../model/platform_auth_model.js";
import type { PlatformAuthRepository } from "../repositories/platform_auth_repository.js";
import {
  cleanOptionalString
} from "../service/platform_auth_service_helpers.js";
import { preparePlatformAuthSessionForUser } from "../sessions/platform_auth_service_sessions.js";
import {
  assertAuthenticationResponse,
  assertRegistrationResponse,
  createTotpSetup,
  loginIdentifier,
  normalizeStoredMfa,
  requireStoredActor,
  storedWebAuthnCredential,
  webAuthnCredential,
  webAuthnRelyingParty
} from "../sessions/platform_auth_service_session_helpers.js";
import { matchingTotpCounter, verifyTotpCode } from "./platform_auth_totp.js";
import {
  encryptPlatformAuthTotpSecret,
  protectPlatformAuthTotpState,
  readPlatformAuthTotpSecret
} from "./platform_auth_totp_protection.js";
import { loginRequestTenantScope } from "../login/platform_auth_service_external_login.js";

export interface PlatformWebAuthnAdapters {
  generateRegistrationOptions(options: Parameters<typeof generateRegistrationOptions>[0]): Promise<PublicKeyCredentialCreationOptionsJSON>;
  verifyRegistrationResponse(options: Parameters<typeof verifyRegistrationResponse>[0]): Promise<VerifiedRegistrationResponse>;
  generateAuthenticationOptions(options: Parameters<typeof generateAuthenticationOptions>[0]): Promise<PublicKeyCredentialRequestOptionsJSON>;
  verifyAuthenticationResponse(options: Parameters<typeof verifyAuthenticationResponse>[0]): Promise<VerifiedAuthenticationResponse>;
}

type PlatformAuthMfaOperationName =
  | "mfaStatus"
  | "setupTotp"
  | "enableTotp"
  | "disableTotp"
  | "startWebAuthnRegistration"
  | "completeWebAuthnRegistration"
  | "deleteWebAuthnCredential"
  | "startWebAuthnAuthentication"
  | "completeWebAuthnAuthentication";

export type PlatformAuthMfaOperations = Pick<PlatformAuthService, PlatformAuthMfaOperationName>;

async function updateMfaUserWithAudit(options: {
  repository: PlatformAuthRepository;
  updated: PlatformAuthStoredUser;
  event: Parameters<PlatformAuthRepository["appendEvent"]>[0];
  expectedUpdatedAt?: string;
}): Promise<void> {
  const { repository, updated, event, expectedUpdatedAt } = options;
  await repository.commitUserSecurityMutation(updated, undefined, event, expectedUpdatedAt);
}

export function createPlatformAuthMfaOperations(options: {
  repository: PlatformAuthRepository;
  sessionSecret: string;
  webauthn: PlatformWebAuthnAdapters;
}): PlatformAuthMfaOperations {
  const { repository, sessionSecret, webauthn } = options;

  return {
    mfaStatus: async (actor) => {
      const existing = await requireStoredActor(repository, actor);
      return { ok: true, mfa: publicMfaSummary(existing.mfa) };
    },
    setupTotp: async (actor) => {
      const existing = await requireStoredActor(repository, actor);
      const setup = createTotpSetup(existing);
      const now = nextUpdatedAt(existing.updatedAt);
      const totp = protectPlatformAuthTotpState(existing.userId, existing.mfa.totp ?? { enabled: false }, sessionSecret);
      const updated: PlatformAuthStoredUser = {
        ...existing,
        mfa: {
          ...existing.mfa,
          totp: {
            ...totp,
            encryptedPendingSecret: encryptPlatformAuthTotpSecret(existing.userId, "pending", setup.secret, sessionSecret),
            updatedAt: now
          }
        },
        updatedAt: now
      };
      await updateMfaUserWithAudit({
        repository,
        updated,
        expectedUpdatedAt: existing.updatedAt,
        event: {
          eventType: "auth.mfa_totp_setup_started",
          userId: updated.userId,
          organizationId: updated.organizationId,
          spaceId: updated.defaultSpaceId,
          payload: { alreadyEnabled: Boolean(existing.mfa?.totp?.enabled) }
        }
      });
      return { ok: true, secret: setup.secret, otpauthUrl: setup.otpauthUrl };
    },
    enableTotp: async (actor, request) => {
      const existing = await requireStoredActor(repository, actor);
      const pendingSecret = readPlatformAuthTotpSecret(existing, "pending", sessionSecret);
      if (!pendingSecret || !verifyTotpCode(pendingSecret, request.code)) {
        throw new PlatformAuthError("multi-factor authentication code is invalid", 401);
      }
      const now = nextUpdatedAt(existing.updatedAt);
      const updated: PlatformAuthStoredUser = {
        ...existing,
        mfa: {
          ...existing.mfa,
          totpEnabled: true,
          enabledAt: existing.mfa?.totp?.enabledAt ?? now,
          totp: {
            enabled: true,
            encryptedSecret: encryptPlatformAuthTotpSecret(existing.userId, "active", pendingSecret, sessionSecret),
            enabledAt: existing.mfa?.totp?.enabledAt ?? now,
            updatedAt: now
          }
        },
        updatedAt: now
      };
      await updateMfaUserWithAudit({
        repository,
        updated,
        expectedUpdatedAt: existing.updatedAt,
        event: {
          eventType: "auth.mfa_totp_enabled",
          userId: updated.userId,
          organizationId: updated.organizationId,
          spaceId: updated.defaultSpaceId
        }
      });
      return { ok: true, mfa: publicMfaSummary(updated.mfa) };
    },
    disableTotp: async (actor, request) => {
      const existing = await requireStoredActor(repository, actor);
      const secretValue = existing.mfa?.totp?.enabled ? readPlatformAuthTotpSecret(existing, "active", sessionSecret) : undefined;
      const counter = secretValue ? matchingTotpCounter(secretValue, request.code) : null;
      if (!secretValue || counter === null || counter <= (existing.mfa?.totp?.lastUsedCounter ?? -1)) {
        throw new PlatformAuthError("multi-factor authentication code is invalid", 401);
      }
      const now = nextUpdatedAt(existing.updatedAt);
      const updated: PlatformAuthStoredUser = {
        ...existing,
        mfa: {
          ...existing.mfa,
          totpEnabled: false,
          totp: {
            enabled: false,
            updatedAt: now
          }
        },
        updatedAt: now
      };
      await updateMfaUserWithAudit({
        repository,
        updated,
        expectedUpdatedAt: existing.updatedAt,
        event: {
          eventType: "auth.mfa_totp_disabled",
          userId: updated.userId,
          organizationId: updated.organizationId,
          spaceId: updated.defaultSpaceId
        }
      });
      return { ok: true, mfa: publicMfaSummary(updated.mfa) };
    },
    startWebAuthnRegistration: async (actor, _context, origin) => {
      const existing = await requireStoredActor(repository, actor);
      const rp = webAuthnRelyingParty(origin);
      const credentials = existing.mfa?.webauthn?.credentials ?? [];
      const registrationOptions = await webauthn.generateRegistrationOptions({
        rpName: "Foundry Platform",
        rpID: rp.rpID,
        userName: existing.email || existing.username,
        userID: Buffer.from(existing.userId),
        userDisplayName: existing.displayName,
        attestationType: "none",
        excludeCredentials: credentials.map((credential) => ({
          id: credential.credentialId,
          ...(credential.transports?.length ? { transports: credential.transports as never } : {})
        })),
        authenticatorSelection: {
          residentKey: "preferred",
          userVerification: "preferred"
        }
      });
      const now = nowIso();
      const updated: PlatformAuthStoredUser = {
        ...existing,
        mfa: normalizeStoredMfa({
          ...existing.mfa,
          webauthn: {
            credentials,
            registrationChallenge: registrationOptions.challenge,
            updatedAt: now
          }
        }),
        updatedAt: now
      };
      await updateMfaUserWithAudit({
        repository,
        updated,
        event: {
          eventType: "auth.webauthn_registration_started",
          userId: updated.userId,
          organizationId: updated.organizationId,
          spaceId: updated.defaultSpaceId
        }
      });
      return { ok: true, options: registrationOptions };
    },
    completeWebAuthnRegistration: async (actor, request, context, origin) => {
      const existing = await requireStoredActor(repository, actor);
      const challenge = existing.mfa?.webauthn?.registrationChallenge;
      if (!challenge) throw new PlatformAuthError("passkey registration was not started", 409);
      const rp = webAuthnRelyingParty(origin);
      const verification = await webauthn.verifyRegistrationResponse({
        response: assertRegistrationResponse(request.response as RegistrationResponseJSON),
        expectedChallenge: challenge,
        expectedOrigin: rp.origin,
        expectedRPID: rp.rpID,
        requireUserVerification: false
      });
      if (!verification.verified) throw new PlatformAuthError("passkey registration could not be verified", 401);
      const credential = storedWebAuthnCredential(verification.registrationInfo.credential, {
        label: cleanOptionalString(request.label),
        createdAt: nowIso(),
        deviceType: verification.registrationInfo.credentialDeviceType,
        backedUp: verification.registrationInfo.credentialBackedUp
      });
      const credentials = [
        ...(existing.mfa?.webauthn?.credentials ?? []).filter((item) => item.credentialId !== credential.credentialId),
        credential
      ];
      const now = nowIso();
      const updated: PlatformAuthStoredUser = {
        ...existing,
        mfa: normalizeStoredMfa({
          ...existing.mfa,
          webauthn: {
            credentials,
            updatedAt: now
          }
        }),
        updatedAt: now
      };
      await updateMfaUserWithAudit({
        repository,
        updated,
        event: {
          eventType: "auth.webauthn_registered",
          userId: updated.userId,
          organizationId: updated.organizationId,
          spaceId: updated.defaultSpaceId,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
          payload: { credentialId: credential.credentialId, deviceType: credential.deviceType, backedUp: credential.backedUp }
        }
      });
      return { ok: true, mfa: publicMfaSummary(updated.mfa) };
    },
    deleteWebAuthnCredential: async (actor, credentialId, context) => {
      const existing = await requireStoredActor(repository, actor);
      const credentials = existing.mfa?.webauthn?.credentials ?? [];
      const credential = credentials.find((item) => item.credentialId === credentialId);
      if (!credential) throw new PlatformAuthError("passkey not found", 404);
      const now = nowIso();
      const updated: PlatformAuthStoredUser = {
        ...existing,
        mfa: normalizeStoredMfa({
          ...existing.mfa,
          webauthn: {
            ...existing.mfa?.webauthn,
            credentials: credentials.filter((item) => item.credentialId !== credentialId),
            registrationChallenge: undefined,
            authenticationChallenge: undefined,
            authenticationUserId: undefined,
            updatedAt: now
          }
        }),
        updatedAt: now
      };
      await updateMfaUserWithAudit({
        repository,
        updated,
        event: {
          eventType: "auth.webauthn_deleted",
          userId: updated.userId,
          actorUserId: actor.userId,
          organizationId: updated.organizationId,
          spaceId: updated.defaultSpaceId,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
          payload: { credentialId, label: credential.label }
        }
      });
      return { ok: true, credentialId, mfa: publicMfaSummary(updated.mfa) };
    },
    startWebAuthnAuthentication: async (request, _context, origin) => {
      const login = loginIdentifier(request);
      if (!login) throw new PlatformAuthError("username/email is required", 400);
      const loginScope = loginRequestTenantScope(request);
      const user = await repository.findUser(login, loginScope);
      assertActiveUser(user);
      const credentials = user.mfa?.webauthn?.credentials ?? [];
      if (!credentials.length) throw new PlatformAuthError("passkey is not registered for this account", 404);
      const rp = webAuthnRelyingParty(origin);
      const authenticationOptions = await webauthn.generateAuthenticationOptions({
        rpID: rp.rpID,
        allowCredentials: credentials.map((credential) => ({
          id: credential.credentialId,
          ...(credential.transports?.length ? { transports: credential.transports as never } : {})
        })),
        userVerification: "preferred"
      });
      const now = nowIso();
      await repository.commitUserSecurityMutation({
        ...user,
        mfa: normalizeStoredMfa({
          ...user.mfa,
          webauthn: {
            credentials,
            authenticationChallenge: authenticationOptions.challenge,
            authenticationUserId: user.userId,
            updatedAt: now
          }
        }),
        updatedAt: now
      }, undefined, {
        eventType: "auth.webauthn_authentication_started"
      });
      return { ok: true, options: authenticationOptions };
    },
    completeWebAuthnAuthentication: async (request, context, origin) => {
      const login = loginIdentifier(request);
      if (!login) throw new PlatformAuthError("username/email is required", 400);
      const loginScope = loginRequestTenantScope(request);
      const user = await repository.findUser(login, loginScope);
      assertActiveUser(user);
      const webauthnState = user.mfa?.webauthn;
      if (!webauthnState?.authenticationChallenge || webauthnState.authenticationUserId !== user.userId) {
        throw new PlatformAuthError("passkey authentication was not started", 409);
      }
      const response = assertAuthenticationResponse(request.response as AuthenticationResponseJSON);
      const credential = webauthnState.credentials.find((item) => item.credentialId === response.id);
      if (!credential) throw new PlatformAuthError("passkey is not registered for this account", 404);
      const rp = webAuthnRelyingParty(origin);
      const verification = await webauthn.verifyAuthenticationResponse({
        response,
        expectedChallenge: webauthnState.authenticationChallenge,
        expectedOrigin: rp.origin,
        expectedRPID: rp.rpID,
        credential: webAuthnCredential(credential),
        requireUserVerification: false
      });
      if (!verification.verified) throw new PlatformAuthError("passkey authentication could not be verified", 401);
      const now = nextUpdatedAt(user.updatedAt);
      const totp = user.mfa.totp;
      const credentials = webauthnState.credentials.map((item) =>
        item.credentialId === credential.credentialId
          ? {
            ...item,
            counter: verification.authenticationInfo.newCounter,
            lastUsedAt: now,
            backedUp: verification.authenticationInfo.credentialBackedUp,
            deviceType: verification.authenticationInfo.credentialDeviceType
          }
          : item
      );
      const updated: PlatformAuthStoredUser = {
        ...user,
        mfa: normalizeStoredMfa({
          ...user.mfa,
          ...(totp?.secret || totp?.pendingSecret ? {
            totp: protectPlatformAuthTotpState(user.userId, totp, sessionSecret)
          } : {}),
          webauthn: {
            credentials,
            updatedAt: now
          }
        }),
        updatedAt: now
      };
      const preparedLogin = await preparePlatformAuthSessionForUser(repository, sessionSecret, updated, context, [], {
        methods: ["passkey"],
        assurance: "phishing_resistant"
      });
      const committedUser = {
        ...updated,
        lastLoginAt: preparedLogin.session.issuedAt
      };
      await repository.commitProvisionedLogin({
        user: committedUser,
        userOperation: "update",
        createdGroups: [],
        session: preparedLogin.session,
        expectedUserUpdatedAt: user.updatedAt,
        events: [
          {
            eventType: "auth.login",
            userId: updated.userId,
            sessionId: preparedLogin.session.sessionId,
            organizationId: preparedLogin.session.organizationId,
            spaceId: preparedLogin.session.spaceId,
            ipAddress: context.ipAddress,
            userAgent: context.userAgent
          },
          {
            eventType: "auth.webauthn_login",
            userId: updated.userId,
            sessionId: preparedLogin.session.sessionId,
            organizationId: preparedLogin.session.organizationId,
            spaceId: preparedLogin.session.spaceId,
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
            payload: { credentialId: credential.credentialId }
          }
        ]
      });
      return { ...preparedLogin.response, user: publicUser(committedUser) };
    }
  };
}
