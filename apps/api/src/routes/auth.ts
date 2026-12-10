import {bodylessMutationRequestSchema} from "../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformAuthExternalLoginCallbackRequest,
  PlatformAuthExternalLoginCallbackResponse,
  PlatformAuthExternalLoginStartResponse,
  PlatformAuthLoginOptionsResponse,
  PlatformAuthLoginResponse,
  PlatformAuthRegistrationResponse,
  PlatformAuthLogoutResponse,
  PlatformAuthNativeTokenResponse,
  PlatformAuthPasswordChangeResponse,
  PlatformAuthPasswordRecoveryQuestionResponse,
  PlatformAuthPasswordRecoveryResetResponse,
  PlatformAuthSessionResponse,
  PlatformAuthSessionStartResponse,
  PlatformAuthStatusResponse,
  PlatformAuthWebAuthnAuthenticationOptionsResponse
} from "#shared/identity";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import { readBody, sendJson } from "../http/http.js";
import {
  createPlatformAuthCsrfToken,
  platformAuthClearCsrfCookie,
  platformAuthClearCookie,
  platformAuthCsrfCookie,
  platformAuthCookie,
  platformAuthRequestContext,
  PlatformAuthError,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import { cookieValue, PLATFORM_AUTH_CSRF_COOKIE } from "../platform/identity/sessions/platform_auth_session_model.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  sendRouteError
} from "../http/route_helpers.js";
import {
  platformAuthBootstrapRequestSchema,
  platformAuthChangePasswordRequestSchema,
  platformAuthExternalLoginStartRequestSchema,
  platformAuthLoginOptionsRequestSchema,
  platformAuthLoginRequestSchema,
  platformAuthNativeLoginRequestSchema,
  platformAuthNativeRefreshRequestSchema,
  platformAuthNativeSsoExchangeRequestSchema,
  platformAuthNativeSsoStartRequestSchema,
  platformAuthPasswordRecoveryQuestionRequestSchema,
  platformAuthPasswordRecoveryResetRequestSchema,
  platformAuthRegisterRequestSchema,
  platformAuthWebAuthnCompleteAuthenticationRequestSchema,
  platformAuthWebAuthnStartAuthenticationRequestSchema
} from "./auth/auth_request_schemas.js";
import {
  readRouteSessionResponse,
  routeSessionHasVerifiedIdentity
} from "./route_auth.js";
import { handleAuthAdministrationRoutes } from "./auth/auth_administration.js";
import { handleAuthAccountSecurityRoutes } from "./auth/auth_account_security_routes.js";
import { handleAuthAccountUsageRoutes } from "./auth/auth_account_usage_routes.js";
import { envValue, PLATFORM_PUBLIC_ORIGIN_ENV_FLAG } from "../core/runtime/runtime_env.js";

interface AuthRouteContext {
  auth: PlatformAuthService;
  persistence?: PlatformPersistenceService;
  accountUsageReadPermissions?: readonly string[];
}

function setSessionCookie(response: ServerResponse, token: string): void {
  setAuthCookies(response, [
    platformAuthCookie(token),
    platformAuthCsrfCookie(createPlatformAuthCsrfToken())
  ]);
}

function clearSessionCookie(response: ServerResponse): void {
  setAuthCookies(response, [
    platformAuthClearCookie(),
    platformAuthClearCsrfCookie()
  ]);
}

function ensureCsrfCookie(request: IncomingMessage, response: ServerResponse): void {
  let current: string | undefined;
  try {
    current = cookieValue(request, PLATFORM_AUTH_CSRF_COOKIE);
  } catch {
    // Replace an unreadable CSRF cookie for this verified session.
  }
  if (/^[A-Za-z0-9_-]{43}$/u.test(current ?? "")) return;
  setAuthCookies(response, [platformAuthCsrfCookie(createPlatformAuthCsrfToken())]);
}

function setAuthCookies(response: ServerResponse, cookies: string[]): void {
  const existing = response.getHeader("Set-Cookie");
  const values = Array.isArray(existing)
    ? existing.map(String)
    : typeof existing === "string"
      ? [existing]
      : [];
  response.setHeader("Set-Cookie", [...values, ...cookies]);
}

function authSessionStartResponse(result: PlatformAuthLoginResponse): PlatformAuthSessionStartResponse {
  return {
    ok: true,
    user: result.user,
    principal: result.principal,
    session: result.session,
    ...(result.access ? { access: result.access } : {}),
    expiresAt: result.expiresAt
  };
}

function authNativeTokenResponse(result: PlatformAuthLoginResponse): PlatformAuthNativeTokenResponse {
  if (!result.refreshToken || !result.refreshExpiresAt || !result.expiresIn) {
    throw new PlatformAuthError("native session token material is unavailable", 503);
  }
  return {
    ok: true,
    tokenType: "Bearer",
    accessToken: result.token,
    expiresIn: result.expiresIn,
    expiresAt: result.expiresAt,
    refreshToken: result.refreshToken,
    refreshExpiresAt: result.refreshExpiresAt,
    user: result.user,
    principal: result.principal,
    session: result.session,
    ...(result.access ? { access: result.access } : {})
  };
}

function preventAuthResponseCaching(response: ServerResponse): void {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Pragma", "no-cache");
}

export function platformAuthRequestOrigin(request: IncomingMessage): string {
  const configured = envValue(PLATFORM_PUBLIC_ORIGIN_ENV_FLAG);
  if (configured) return strictPublicOrigin(configured);

  const host = headerValue(request, "host");
  if (!host) {
    throw new HttpRouteError("request host is required for external authentication", 400);
  }
  const protocol = (request.socket as { encrypted?: boolean }).encrypted ? "https:" : "http:";
  let candidate: URL;
  try {
    candidate = new URL(`${protocol}//${host}`);
  } catch {
    throw new HttpRouteError("request host is invalid for external authentication", 400);
  }
  if (!isLoopbackHostname(candidate.hostname)) {
    throw new HttpRouteError("PLATFORM_PUBLIC_ORIGIN is required for external authentication on non-loopback hosts", 503);
  }
  return candidate.origin;
}

function strictPublicOrigin(value: string): string {
  let origin: URL;
  try {
    origin = new URL(value);
  } catch {
    throw new HttpRouteError("PLATFORM_PUBLIC_ORIGIN must be an absolute HTTP(S) origin", 503);
  }
  if (
    !["http:", "https:"].includes(origin.protocol)
    || origin.username
    || origin.password
    || origin.pathname !== "/"
    || origin.search
    || origin.hash
    || (origin.protocol !== "https:" && !isLoopbackHostname(origin.hostname))
  ) {
    throw new HttpRouteError("PLATFORM_PUBLIC_ORIGIN must be a secure HTTP(S) origin without credentials, path, query, or fragment", 503);
  }
  return origin.origin;
}

function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/gu, "");
  return normalized === "localhost" || normalized.endsWith(".localhost") || normalized === "127.0.0.1" || normalized === "::1";
}

async function readSamlPostBody(request: IncomingMessage): Promise<PlatformAuthExternalLoginCallbackRequest> {
  const raw = await readBody(request);
  const form = new URLSearchParams(raw);
  return {
    samlResponse: form.get("SAMLResponse") ?? undefined,
    relayState: form.get("RelayState") ?? undefined,
    state: form.get("RelayState") ?? undefined
  };
}

function headerValue(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

export async function handleAuthRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AuthRouteContext
): Promise<boolean> {
  const { auth } = context;

  if (request.method === "GET" && url.pathname === "/api/auth/status") {
    const body: PlatformAuthStatusResponse = await auth.status();
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/auth/session") {
    response.setHeader("Cache-Control", "private, no-store");
    const body: PlatformAuthSessionResponse = await readRouteSessionResponse(request, auth);
    if (routeSessionHasVerifiedIdentity(body) && body.session?.credentialSource === "cookie") {
      ensureCsrfCookie(request, response);
    }
    sendJson(response, body);
    return true;
  }

  if (await handleAuthAdministrationRoutes(request, response, url, auth)) {
    return true;
  }

  if (await handleAuthAccountUsageRoutes(request, response, url, auth,
    context.persistence?.accountUsage, context.accountUsageReadPermissions)) {
    return true;
  }

  if (await handleAuthAccountSecurityRoutes(request, response, url, auth, {
    requestOrigin: platformAuthRequestOrigin,
    clearSessionCookie
  })) {
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/bootstrap") {
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthBootstrapRequestSchema);
      const result = await auth.bootstrap(body, platformAuthRequestContext(request));
      setSessionCookie(response, result.token);
      const responseBody: PlatformAuthSessionStartResponse = authSessionStartResponse(result);
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/register") {
    preventAuthResponseCaching(response);
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthRegisterRequestSchema);
      const result = await auth.register(body, platformAuthRequestContext(request));
      setSessionCookie(response, result.token);
      const responseBody: PlatformAuthRegistrationResponse = {
        ...authSessionStartResponse(result),
        recoveryCode: result.recoveryCode
      };
      sendJson(response, responseBody, 201);
    } catch (error) {
      clearSessionCookie(response);
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/login") {
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthLoginRequestSchema);
      const result = await auth.login(body, platformAuthRequestContext(request));
      setSessionCookie(response, result.token);
      const responseBody: PlatformAuthSessionStartResponse = authSessionStartResponse(result);
      sendJson(response, responseBody);
    } catch (error) {
      clearSessionCookie(response);
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/native/login") {
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthNativeLoginRequestSchema);
      const { device, ...loginRequest } = body;
      const result = await auth.login(loginRequest, {
        ...platformAuthRequestContext(request),
        credentialSource: "bearer",
        nativeDevice: device
      });
      preventAuthResponseCaching(response);
      sendJson(response, authNativeTokenResponse(result));
    } catch (error) {
      preventAuthResponseCaching(response);
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/native/refresh") {
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthNativeRefreshRequestSchema);
      const result = await auth.refreshNativeSession(body, {
        ...platformAuthRequestContext(request),
        credentialSource: "bearer"
      });
      preventAuthResponseCaching(response);
      sendJson(response, authNativeTokenResponse(result));
    } catch (error) {
      preventAuthResponseCaching(response);
      sendRouteError(response, error);
    }
    return true;
  }

  const nativeExternalLoginStartRoute = matchRoutePath(url, "/api/auth/native/sso/:sourceId/start");
  if (nativeExternalLoginStartRoute && request.method === "POST") {
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthNativeSsoStartRequestSchema);
      const responseBody = await auth.startNativeExternalLogin(
        nativeExternalLoginStartRoute.sourceId,
        body,
        platformAuthRequestContext(request),
        platformAuthRequestOrigin(request)
      );
      preventAuthResponseCaching(response);
      sendJson(response, responseBody);
    } catch (error) {
      preventAuthResponseCaching(response);
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/native/sso/exchange") {
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthNativeSsoExchangeRequestSchema);
      const result = await auth.exchangeNativeExternalLogin(body, platformAuthRequestContext(request));
      preventAuthResponseCaching(response);
      sendJson(response, authNativeTokenResponse(result));
    } catch (error) {
      preventAuthResponseCaching(response);
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/login-options") {
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthLoginOptionsRequestSchema);
      const responseBody: PlatformAuthLoginOptionsResponse = await auth.loginOptions(body);
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/password-recovery/question") {
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthPasswordRecoveryQuestionRequestSchema);
      const responseBody: PlatformAuthPasswordRecoveryQuestionResponse = await auth.passwordRecoveryQuestion(
        body,
        platformAuthRequestContext(request)
      );
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/password-recovery/reset") {
    preventAuthResponseCaching(response);
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthPasswordRecoveryResetRequestSchema);
      const responseBody: PlatformAuthPasswordRecoveryResetResponse = await auth.resetPasswordWithRecovery(
        body,
        platformAuthRequestContext(request)
      );
      clearSessionCookie(response);
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/webauthn/authenticate/options") {
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthWebAuthnStartAuthenticationRequestSchema);
      const responseBody: PlatformAuthWebAuthnAuthenticationOptionsResponse = await auth.startWebAuthnAuthentication(
        body,
        platformAuthRequestContext(request),
        platformAuthRequestOrigin(request)
      );
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/webauthn/authenticate") {
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthWebAuthnCompleteAuthenticationRequestSchema);
      const result = await auth.completeWebAuthnAuthentication(
        body,
        platformAuthRequestContext(request),
        platformAuthRequestOrigin(request)
      );
      if (result.session.credentialSource === "cookie") setSessionCookie(response, result.token);
      sendJson(response, authSessionStartResponse(result));
    } catch (error) {
      clearSessionCookie(response);
      sendRouteError(response, error);
    }
    return true;
  }

  const externalLoginStartRoute = matchRoutePath(url, "/api/auth/sso/:sourceId/start");
  if (externalLoginStartRoute && request.method === "GET") {
    try {
      const responseBody = await auth.startExternalLogin(
        externalLoginStartRoute.sourceId,
        {
          organizationId: url.searchParams.get("organizationId") ?? "",
          spaceId: url.searchParams.get("spaceId") ?? "",
          usernameOrEmail: url.searchParams.get("login_hint") ?? undefined,
          returnTo: url.searchParams.get("return_to") ?? undefined
        },
        platformAuthRequestContext(request),
        platformAuthRequestOrigin(request)
      );
      response.writeHead(302, {
        Location: responseBody.redirectUrl,
        "Cache-Control": "no-store"
      });
      response.end();
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (externalLoginStartRoute && request.method === "POST") {
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthExternalLoginStartRequestSchema);
      const responseBody: PlatformAuthExternalLoginStartResponse = await auth.startExternalLogin(
        externalLoginStartRoute.sourceId,
        body,
        platformAuthRequestContext(request),
        platformAuthRequestOrigin(request)
      );
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const externalLoginCallbackRoute = matchRoutePath(url, "/api/auth/sso/:sourceId/callback");
  if (externalLoginCallbackRoute && request.method === "GET") {
    try {
      const body: PlatformAuthExternalLoginCallbackRequest = {
        code: url.searchParams.get("code") ?? undefined,
        state: url.searchParams.get("state") ?? undefined,
        error: url.searchParams.get("error") ?? undefined,
        errorDescription: url.searchParams.get("error_description") ?? undefined
      };
      const result: PlatformAuthExternalLoginCallbackResponse = await auth.completeExternalLogin(
        externalLoginCallbackRoute.sourceId,
        body,
        platformAuthRequestContext(request),
        platformAuthRequestOrigin(request)
      );
      if (result.session.credentialSource === "cookie") setSessionCookie(response, result.token);
      response.writeHead(302, {
        Location: result.returnTo,
        "Cache-Control": "no-store"
      });
      response.end();
    } catch (error) {
      clearSessionCookie(response);
      sendRouteError(response, error);
    }
    return true;
  }

  if (externalLoginCallbackRoute && request.method === "POST") {
    try {
      const body = await readSamlPostBody(request);
      const result: PlatformAuthExternalLoginCallbackResponse = await auth.completeExternalLogin(
        externalLoginCallbackRoute.sourceId,
        body,
        platformAuthRequestContext(request),
        platformAuthRequestOrigin(request)
      );
      if (result.session.credentialSource === "cookie") setSessionCookie(response, result.token);
      response.writeHead(302, {
        Location: result.returnTo,
        "Cache-Control": "no-store"
      });
      response.end();
    } catch (error) {
      clearSessionCookie(response);
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/logout") {
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    const body: PlatformAuthLogoutResponse = await auth.logout(request);
    clearSessionCookie(response);
    sendJson(response, body);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/change-password") {
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthChangePasswordRequestSchema);
      const responseBody: PlatformAuthPasswordChangeResponse = await auth.changePassword(request, body);
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}
