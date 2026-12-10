import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type {
  PlatformAuthExternalLoginStartRequest,
  PlatformAuthNativeSsoStartRequest
} from "#shared/identity";
import {
  PlatformAuthError,
  publicUser,
  type PlatformAuthService,
  type PlatformAuthStoredIdentitySource
} from "../model/platform_auth_model.js";
import type { PlatformAuthRepository } from "../repositories/platform_auth_repository.js";
import {
  assertExternalLoginSource,
  claimString,
  claimStringList,
  cleanReturnTo,
  externalLoginStartResponse,
  findOrProvisionExternalUser,
  loginOptionsIdentitySource,
  loginOptionsResponse,
  loginRequestTenantScope,
  normalizedOrigin,
  oidcClaimsFromCallback,
  resolveLoginIdentitySource,
  verifyExternalLoginState,
  type OidcClaims
} from "./platform_auth_service_external_login.js";
import { loginIdentifier } from "../sessions/platform_auth_service_session_helpers.js";
import {
  preparePlatformAuthSessionForUser
} from "../sessions/platform_auth_service_sessions.js";
import {
  exchangeNativeAuthorizationCode,
  nativeSsoCallbackRedirect,
  openNativeSsoRequest,
  sealNativeAuthorizationCode
} from "./platform_auth_native_sso.js";

type PlatformAuthExternalLoginOperations = Pick<
  PlatformAuthService,
  "loginOptions" | "startExternalLogin" | "startNativeExternalLogin" | "completeExternalLogin" | "exchangeNativeExternalLogin"
>;

export type PlatformSamlResponseValidator = (
  source: PlatformAuthStoredIdentitySource,
  request: { samlResponse?: string; relayState?: string; state?: string },
  callbackUrl: string
) => Promise<Record<string, unknown>>;

export function createPlatformAuthExternalLoginOperations({
  repository,
  sessionSecret,
  appRoot,
  storage,
  persistence,
  httpFetch,
  samlResponseValidator,
  refreshNativeSession
}: {
  repository: PlatformAuthRepository;
  sessionSecret: string;
  appRoot: string;
  storage: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  httpFetch: typeof fetch;
  samlResponseValidator: PlatformSamlResponseValidator;
  refreshNativeSession: PlatformAuthService["refreshNativeSession"];
}): PlatformAuthExternalLoginOperations {
  async function startLogin(
    sourceId: string,
    request: PlatformAuthExternalLoginStartRequest & { native?: PlatformAuthNativeSsoStartRequest },
    context: Parameters<PlatformAuthService["startExternalLogin"]>[2],
    origin: string
  ) {
    const loginScope = loginRequestTenantScope(request);
    const source = await repository.getIdentitySource(sourceId, loginScope);
    if (!source) throw new PlatformAuthError("identity source not found", 404);
    assertExternalLoginSource(source);
    const start = await externalLoginStartResponse(source, request, normalizedOrigin(origin), sessionSecret);
    await repository.appendEvent({
      eventType: "auth.external_login_started",
      organizationId: source.organizationId,
      spaceId: source.defaultSpaceId,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      payload: {
        sourceId: source.sourceId,
        realmId: source.realmId,
        type: source.type,
        channel: request.native ? "native_pkce" : "browser_cookie",
        hasLoginHint: Boolean(loginIdentifier({ usernameOrEmail: request.usernameOrEmail, email: request.loginHint })),
        returnTo: request.native ? undefined : cleanReturnTo(request.returnTo)
      }
    });
    return start;
  }
  return {
    loginOptions: async (request) => {
      const login = loginIdentifier(request);
      if (!login) throw new PlatformAuthError("username/email is required", 400);
      const loginScope = loginRequestTenantScope(request);
      const source = await resolveLoginIdentitySource(repository, login, loginScope);
      return loginOptionsResponse(login, source, loginScope);
    },
    startExternalLogin: startLogin,
    startNativeExternalLogin: async (sourceId, request, context, origin) => startLogin(
      sourceId,
      { ...request, native: request },
      context,
      origin
    ),
    completeExternalLogin: async (sourceId, request, context, origin) => {
      const state = verifyExternalLoginState(
        request.relayState ?? request.state,
        sessionSecret
      );
      const nativeRequest = state.nativeRequest
        ? openNativeSsoRequest(state.nativeRequest, sessionSecret)
        : undefined;
      const source = await repository.getIdentitySource(sourceId, {
        organizationId: state.organizationId,
        spaceId: state.spaceId
      });
      if (!source) throw new PlatformAuthError("identity source not found", 404);
      assertExternalLoginSource(source);
      if (state.sourceId !== source.sourceId || state.realmId !== source.realmId) {
        throw new PlatformAuthError("external login state does not match identity source", 401);
      }
      if (request.error) {
        throw new PlatformAuthError(`external login failed: ${request.errorDescription ?? request.error}`, 401);
      }
      const callbackUrl = `${normalizedOrigin(origin)}/api/auth/sso/${encodeURIComponent(source.sourceId)}/callback`;
      const claims = source.type === "saml"
        ? await samlResponseValidator(source, request, callbackUrl) as OidcClaims
        : await oidcClaimsFromCallback(
            source,
            request.code,
            state.nonce,
            callbackUrl,
            appRoot,
            storage,
            persistence,
            httpFetch
          );
      const provisioning = await findOrProvisionExternalUser(repository, source, claims);
      const user = provisioning.user;
      const externalAmr = claimStringList(claims.amr)?.map((value) => value.toLowerCase()) ?? [];
      const externalAcr = claimString(claims.acr)?.toLowerCase() ?? "";
      const externalMfaVerified = externalAmr.some((value) => ["mfa", "otp", "totp", "hwk", "fido", "webauthn"].includes(value))
        || externalAcr.includes("mfa")
        || externalAcr.includes("multiple");
      const preparedLogin = await preparePlatformAuthSessionForUser(
        repository,
        sessionSecret,
        user,
        nativeRequest ? {
          ...context,
          credentialSource: "bearer",
          nativeDevice: nativeRequest.device
        } : context,
        provisioning.createdGroups,
        {
          methods: [source.type === "saml" ? "saml" : "oidc"],
          assurance: externalMfaVerified ? "multi_factor" : "federated",
          mfaEnrollmentRequired: !externalMfaVerified
        }
      );
      const persistedUser = {
        ...user,
        lastLoginAt: !user.lastLoginAt || Date.parse(preparedLogin.session.issuedAt) > Date.parse(user.lastLoginAt)
          ? preparedLogin.session.issuedAt
          : user.lastLoginAt
      };
      const groupEvents = provisioning.createdGroups.map((group) => ({
        eventType: "auth.external_group_created",
        userId: group.groupId,
        organizationId: group.organizationId,
        spaceId: group.defaultSpaceId,
        payload: {
          sourceId: source.sourceId,
          realmId: source.realmId,
          groupName: group.name
        }
      }));
      await repository.commitProvisionedLogin({
        user: persistedUser,
        userOperation: provisioning.userOperation,
        expectedUserUpdatedAt: provisioning.expectedUserUpdatedAt,
        createdGroups: provisioning.createdGroups,
        session: preparedLogin.session,
        events: [
          ...groupEvents,
          {
            eventType: provisioning.userOperation === "create" ? "auth.external_user_created" : "auth.external_user_updated",
            userId: user.userId,
            organizationId: user.organizationId,
            spaceId: user.defaultSpaceId,
            payload: {
              sourceId: source.sourceId,
              realmId: source.realmId,
              subject: provisioning.subject
            }
          },
          {
            eventType: "auth.login",
            userId: user.userId,
            sessionId: preparedLogin.session.sessionId,
            organizationId: preparedLogin.session.organizationId,
            spaceId: preparedLogin.session.spaceId,
            ipAddress: context.ipAddress,
            userAgent: context.userAgent
          },
          {
          eventType: "auth.external_login_completed",
          userId: user.userId,
          sessionId: preparedLogin.session.sessionId,
          organizationId: preparedLogin.session.organizationId,
          spaceId: preparedLogin.session.spaceId,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
          payload: {
            sourceId: source.sourceId,
            realmId: source.realmId,
            subject: claimString(claims.sub)
          }
        }
        ]
      });
      const nativeAuthorizationCode = nativeRequest && preparedLogin.response.refreshToken
        ? sealNativeAuthorizationCode(preparedLogin.response.refreshToken, nativeRequest, sessionSecret)
        : undefined;
      return {
        ...preparedLogin.response,
        user: publicUser(persistedUser),
        identitySource: loginOptionsIdentitySource(source),
        returnTo: nativeRequest && nativeAuthorizationCode
          ? nativeSsoCallbackRedirect(nativeRequest.redirectUri, nativeAuthorizationCode, state.stateId)
          : state.returnTo ?? "/foundry/"
      };
    },
    exchangeNativeExternalLogin: async (request, context) => {
      const material = exchangeNativeAuthorizationCode(
        request.authorizationCode,
        request.codeVerifier,
        sessionSecret
      );
      return refreshNativeSession({
        refreshToken: material.refreshToken,
        deviceId: material.deviceId
      }, {
        ...context,
        credentialSource: "bearer"
      });
    }
  };
}
