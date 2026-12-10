import {bodylessMutationRequestSchema} from "../../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformAuthMfaStatusResponse,
  PlatformAuthMfaSummary,
  PlatformAuthOtherSessionsRevokeResponse,
  PlatformAuthOwnSessionsResponse,
  PlatformAuthPasswordRecoveryCodeResponse,
  PlatformAuthSessionRevokeResponse,
  PlatformAuthTotpDisableResponse,
  PlatformAuthTotpEnableResponse,
  PlatformAuthTotpSetupResponse,
  PlatformAuthUser,
  PlatformAuthWebAuthnCredentialDeleteResponse,
  PlatformAuthWebAuthnRegistrationOptionsResponse,
  PlatformAuthWebAuthnRegistrationVerifyResponse
} from "#shared/identity";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, readOptionalPositiveIntegerQueryParam, sendRouteError } from "../../http/route_helpers.js";
import {
  platformAuthRequestContext,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import {
  readRouteSession,
  requireStrongInteractiveAuthentication,
  routeSessionHasVerifiedIdentity
} from "../route_auth.js";
import {
  platformAuthPasswordRecoveryCodeRequestSchema,
  platformAuthTotpDisableRequestSchema,
  platformAuthTotpEnableRequestSchema,
  platformAuthWebAuthnRegistrationVerifyRequestSchema
} from "./auth_request_schemas.js";

export interface AuthAccountSecurityRouteDependencies {
  requestOrigin: (request: IncomingMessage) => string;
  clearSessionCookie: (response: ServerResponse) => void;
}

function readOwnSessionListQuery(url: URL) {
  const limit = readOptionalPositiveIntegerQueryParam(url, "limit");
  const statusValue = url.searchParams.get("status")?.trim().toLowerCase();
  if (statusValue && statusValue !== "active" && statusValue !== "all") {
    throw new HttpRouteError("status must be active or all", 400);
  }
  const cursorIssuedAt = url.searchParams.get("cursorIssuedAt")?.trim() || undefined;
  const cursorSessionId = url.searchParams.get("cursorSessionId")?.trim() || undefined;
  if (Boolean(cursorIssuedAt) !== Boolean(cursorSessionId)) {
    throw new HttpRouteError("cursorIssuedAt and cursorSessionId must be provided together", 400);
  }
  if (cursorIssuedAt && !Number.isFinite(Date.parse(cursorIssuedAt))) {
    throw new HttpRouteError("cursorIssuedAt must be an ISO timestamp", 400);
  }
  return {
    ...(limit ? { limit } : {}),
    ...(statusValue ? { status: statusValue as "active" | "all" } : {}),
    ...(cursorIssuedAt && cursorSessionId ? { cursorIssuedAt, cursorSessionId } : {})
  };
}

async function requireVerifiedSession(request: IncomingMessage, auth: PlatformAuthService) {
  const session = await readRouteSession(request, auth);
  if (!routeSessionHasVerifiedIdentity(session)) {
    const error = new Error("authentication required") as Error & { status: number };
    error.status = 401;
    throw error;
  }
  return session;
}

async function requireAuthenticatedUser(request: IncomingMessage, auth: PlatformAuthService, requireStrong = false) {
  const session = await requireVerifiedSession(request, auth);
  if (requireStrong) requireStrongInteractiveAuthentication(session);
  return session.user;
}

function accountHasEnrolledMfaFactor(mfa: PlatformAuthMfaSummary): boolean {
  return Boolean(mfa.totpEnabled || mfa.passkeys?.length);
}

// Enrolling an additional factor on an account that already holds at least one
// factor requires strong authentication, so a stolen single-factor session
// cannot mint a persistent credential. First-factor enrollment stays available
// to ordinary verified sessions.
async function requireFactorEnrollmentActor(
  request: IncomingMessage,
  auth: PlatformAuthService
): Promise<PlatformAuthUser> {
  const session = await requireVerifiedSession(request, auth);
  if (session.principal?.source !== "verified_session" || !session.session) {
    throw new HttpRouteError("a verified personal session is required", 401);
  }
  const status = await auth.mfaStatus(session.user);
  if (accountHasEnrolledMfaFactor(status.mfa)) {
    if (session.session.assurance !== "multi_factor" && session.session.assurance !== "phishing_resistant") {
      throw new HttpRouteError("sign in with your authenticator or passkey before changing security factors", 403);
    }
  }
  return session.user;
}

export async function handleAuthAccountSecurityRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  auth: PlatformAuthService,
  dependencies: AuthAccountSecurityRouteDependencies
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/auth/mfa")
    && !url.pathname.startsWith("/api/auth/webauthn/register")
    && !url.pathname.startsWith("/api/auth/webauthn/credentials/")
    && !url.pathname.startsWith("/api/auth/me/sessions")
    && url.pathname !== "/api/auth/me/recovery-code") {
    return false;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/me/recovery-code") {
    response.setHeader("Cache-Control", "private, no-store");
    try {
      const session = await requireVerifiedSession(request, auth);
      const requestBody = await readJsonBodyWithSchema(request, platformAuthPasswordRecoveryCodeRequestSchema);
      const body: PlatformAuthPasswordRecoveryCodeResponse = await auth.rotatePasswordRecoveryCode(
        session, requestBody, platformAuthRequestContext(request)
      );
      sendJson(response, body, 201);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/auth/mfa") {
    try {
      const actor = await requireAuthenticatedUser(request, auth);
      const body: PlatformAuthMfaStatusResponse = await auth.mfaStatus(actor);
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/mfa/totp/setup") {
    response.setHeader("Cache-Control", "private, no-store");
    try {
      const actor = await requireFactorEnrollmentActor(request, auth);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const body: PlatformAuthTotpSetupResponse = await auth.setupTotp(actor);
      sendJson(response, body, 201);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/mfa/totp/enable") {
    try {
      const actor = await requireFactorEnrollmentActor(request, auth);
      const requestBody = await readJsonBodyWithSchema(request, platformAuthTotpEnableRequestSchema);
      const body: PlatformAuthTotpEnableResponse = await auth.enableTotp(actor, requestBody);
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "DELETE" && url.pathname === "/api/auth/mfa/totp") {
    try {
      const actor = await requireFactorEnrollmentActor(request, auth);
      const requestBody = await readJsonBodyWithSchema(request, platformAuthTotpDisableRequestSchema);
      const body: PlatformAuthTotpDisableResponse = await auth.disableTotp(actor, requestBody);
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/webauthn/register/options") {
    try {
      const actor = await requireFactorEnrollmentActor(request, auth);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const body: PlatformAuthWebAuthnRegistrationOptionsResponse = await auth.startWebAuthnRegistration(
        actor,
        platformAuthRequestContext(request),
        dependencies.requestOrigin(request)
      );
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/webauthn/register") {
    try {
      const actor = await requireFactorEnrollmentActor(request, auth);
      const requestBody = await readJsonBodyWithSchema(request, platformAuthWebAuthnRegistrationVerifyRequestSchema);
      const body: PlatformAuthWebAuthnRegistrationVerifyResponse = await auth.completeWebAuthnRegistration(
        actor,
        requestBody,
        platformAuthRequestContext(request),
        dependencies.requestOrigin(request)
      );
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const webAuthnCredentialRoute = matchRoutePath(url, "/api/auth/webauthn/credentials/:credentialId");
  if (request.method === "DELETE" && webAuthnCredentialRoute) {
    try {
      const actor = await requireAuthenticatedUser(request, auth, true);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const body: PlatformAuthWebAuthnCredentialDeleteResponse = await auth.deleteWebAuthnCredential(
        actor,
        webAuthnCredentialRoute.credentialId,
        platformAuthRequestContext(request)
      );
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/auth/me/sessions") {
    try {
      const session = await readRouteSession(request, auth);
      if (!routeSessionHasVerifiedIdentity(session)) {
        const error = new Error("authentication required") as Error & { status: number };
        error.status = 401;
        throw error;
      }
      const body: PlatformAuthOwnSessionsResponse = await auth.listOwnSessions(
        session.user,
        session.session?.sessionId,
        readOwnSessionListQuery(url)
      );
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/me/sessions/revoke-others") {
    try {
      const session = await readRouteSession(request, auth);
      if (!routeSessionHasVerifiedIdentity(session)) {
        const error = new Error("authentication required") as Error & { status: number };
        error.status = 401;
        throw error;
      }
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const body: PlatformAuthOtherSessionsRevokeResponse = await auth.revokeOtherOwnSessions(
        session.user,
        session.session?.sessionId
      );
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const sessionRoute = matchRoutePath(url, "/api/auth/me/sessions/:sessionId");
  if (request.method === "DELETE" && sessionRoute) {
    try {
      const session = await readRouteSession(request, auth);
      if (!routeSessionHasVerifiedIdentity(session)) {
        const error = new Error("authentication required") as Error & { status: number };
        error.status = 401;
        throw error;
      }
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const responseBody: PlatformAuthSessionRevokeResponse = await auth.revokeOwnSession(
        sessionRoute.sessionId,
        session.user,
        session.session?.sessionId
      );
      if (session.session?.sessionId === sessionRoute.sessionId) {
        dependencies.clearSessionCookie(response);
      }
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}
