import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformAuthExternalLoginCallbackRequest,
  PlatformAuthExternalLoginCallbackResponse,
  PlatformAuthExternalLoginStartResponse,
  PlatformAuthLoginOptionsResponse,
  PlatformAuthLoginResponse,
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
import type {
  PlatformCurrentSubscriptionResponse,
  PlatformSubscriptionCheckoutIntentResponse,
  PlatformSubscriptionManualActivationResponse,
  PlatformSubscriptionPlanListResponse,
  PlatformSubscriptionWebhookResponse
} from "#shared";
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
  PLATFORM_PERMISSION_BILLING_MANAGE,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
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
  platformSubscriptionCheckoutRequestSchema,
  platformSubscriptionManualActivationRequestSchema,
  platformAuthWebAuthnCompleteAuthenticationRequestSchema,
  platformAuthWebAuthnStartAuthenticationRequestSchema
} from "./auth_request_schemas.js";
import { readRouteSession, requireRoutePermission, routeSessionHasVerifiedIdentity } from "./route_auth.js";
import { handleAuthAdministrationRoutes } from "./auth_administration.js";
import { handleAuthAccountSecurityRoutes } from "./auth_account_security_routes.js";
import {
  createPlatformSubscriptionService,
  type PlatformSubscriptionService
} from "../platform/subscriptions/platform_subscription_service.js";
import { envValue, PLATFORM_PUBLIC_ORIGIN_ENV_FLAG } from "../core/runtime/runtime_env.js";

interface AuthRouteContext {
  auth: PlatformAuthService;
  persistence?: PlatformPersistenceService;
  subscriptions?: PlatformSubscriptionService;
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

function refreshCsrfCookie(response: ServerResponse): void {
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
  const subscriptions = context.subscriptions ?? createPlatformSubscriptionService({
    persistence: context.persistence
  });

  if (request.method === "GET" && url.pathname === "/api/auth/status") {
    const body: PlatformAuthStatusResponse = await auth.status();
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/auth/session") {
    const body: PlatformAuthSessionResponse = await readRouteSession(request, auth);
    if (routeSessionHasVerifiedIdentity(body) && body.session?.credentialSource === "cookie") {
      refreshCsrfCookie(response);
    }
    sendJson(response, body);
    return true;
  }

  if (await handleAuthAdministrationRoutes(request, response, url, auth)) {
    return true;
  }

  if (await handleAuthAccountSecurityRoutes(request, response, url, auth, {
    requestOrigin: platformAuthRequestOrigin,
    clearSessionCookie
  })) {
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/auth/subscription-plans") {
    const body: PlatformSubscriptionPlanListResponse = subscriptions.plans();
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/auth/subscription") {
    try {
      const session = await readRouteSession(request, auth);
      if (!routeSessionHasVerifiedIdentity(session)) {
        sendJson(response, { error: "authentication required" }, 401);
        return true;
      }
      const body: PlatformCurrentSubscriptionResponse = {
        ok: true,
        kind: "platform_current_subscription",
        generatedAt: new Date().toISOString(),
        subscription: await subscriptions.current(session.user),
        billing: subscriptions.plans().billing
      };
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/subscription/checkout") {
    try {
      const session = await readRouteSession(request, auth);
      if (!routeSessionHasVerifiedIdentity(session)) {
        sendJson(response, { error: "authentication required" }, 401);
        return true;
      }
      const body = await readJsonBodyWithSchema(request, platformSubscriptionCheckoutRequestSchema);
      const responseBody: PlatformSubscriptionCheckoutIntentResponse = await subscriptions.createCheckoutIntent(
        session.user,
        body
      );
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/subscription/manual-activation") {
    try {
      const actor = await requireRoutePermission(
        request,
        auth,
        PLATFORM_PERMISSION_BILLING_MANAGE,
        "billing.manage permission is required"
      );
      const body = await readJsonBodyWithSchema(request, platformSubscriptionManualActivationRequestSchema);
      const responseBody: PlatformSubscriptionManualActivationResponse = await subscriptions.activateManualSubscription(
        actor,
        body
      );
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/subscription/stripe-webhook") {
    try {
      const rawBody = await readBody(request);
      const responseBody: PlatformSubscriptionWebhookResponse = await subscriptions.handleStripeWebhook(
        rawBody,
        headerValue(request, "stripe-signature")
      );
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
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
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthRegisterRequestSchema);
      const result = await auth.register(body, platformAuthRequestContext(request));
      setSessionCookie(response, result.token);
      const responseBody: PlatformAuthSessionStartResponse = authSessionStartResponse(result);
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
    try {
      const body = await readJsonBodyWithSchema(request, platformAuthPasswordRecoveryResetRequestSchema);
      const responseBody: PlatformAuthPasswordRecoveryResetResponse = await auth.resetPasswordWithRecovery(
        body,
        platformAuthRequestContext(request)
      );
      clearSessionCookie(response);
      sendJson(response, responseBody);
    } catch (error) {
      clearSessionCookie(response);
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
