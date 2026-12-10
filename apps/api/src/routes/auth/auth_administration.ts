import {bodylessMutationRequestSchema} from "../../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformAuthAdminSessionsResponse,
  PlatformAuthAuditEventsResponse,
  PlatformAuthAuthorizationModelResponse,
  PlatformAuthGroupDeleteResponse,
  PlatformAuthGrantCatalogResponse,
  PlatformAuthGroupResponse,
  PlatformAuthGroupsResponse,
  PlatformAuthIdentitySourceDeleteResponse,
  PlatformAuthIdentitySourceResponse,
  PlatformAuthIdentitySourcesResponse,
  PlatformAuthPasswordResetResponse,
  PlatformAuthSessionRevokeResponse,
  PlatformAuthUserDeleteResponse,
  PlatformAuthUserResponse,
  PlatformAuthUsersResponse,
} from "#shared/identity";
import { sendJson } from "../../http/http.js";
import { currentPlatformHttpRequestContext } from "../../http/platform_http_observability.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readOptionalPositiveIntegerQueryParam,
  sendRouteError
} from "../../http/route_helpers.js";
import {
  platformAuthClearCookie,
  platformAuthClearCsrfCookie,
  PlatformAuthError,
  PLATFORM_PERMISSION_AUTH_AUDIT_READ,
  PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE,
  PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE,
  PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE,
  PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import {
  requireRouteSessionUser,
  requireRouteUser,
  requireStrongInteractiveAuthentication,
  requireStrongRoutePermission,
  requireStrongRouteSessionPermission,
  sessionHasPlatformPermission
} from "../route_auth.js";
import { handleAuthServiceAccountRoutes } from "./auth_service_account_routes.js";
import {
  platformAuthCreateGroupRequestSchema,
  platformAuthCreateIdentitySourceRequestSchema,
  platformAuthCreateUserRequestSchema,
  platformAuthResetPasswordRequestSchema,
  platformAuthUpdateGroupRequestSchema,
  platformAuthUpdateIdentitySourceRequestSchema,
  platformAuthUpdateUserRequestSchema,
  platformAuthVersionedMutationRequestSchema
} from "./auth_request_schemas.js";

/**
 * Platform identity administration routes.
 *
 * These resources are deliberately separate from personal sign-in security and
 * from AIP model credentials. Service-account API keys authenticate machine
 * principals to the platform; they are not provider keys for LLMs or embeddings.
 */
export async function handleAuthAdministrationRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  auth: PlatformAuthService
): Promise<boolean> {
  if (await handleAuthServiceAccountRoutes(request, response, url, auth)) return true;

  if (
    request.method === "GET"
    && url.pathname === "/api/auth/admin/sessions"
  ) {
    try {
      const session = await requireAuthManagementSession(request, auth, PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE);
      const body: PlatformAuthAdminSessionsResponse = await auth.listSessions(
        session.user,
        session.session?.sessionId,
        readAdminSessionListQuery(url)
      );
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const sessionRoute = matchRoutePath(url, "/api/auth/admin/sessions/:sessionId");
  if (request.method === "DELETE" && sessionRoute) {
    try {
      const session = await requireAuthManagementSession(request, auth, PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const responseBody: PlatformAuthSessionRevokeResponse = await auth.revokeSession(
        sessionRoute.sessionId,
        session.user,
        session.session?.sessionId
      );
      if (session.session?.sessionId === sessionRoute.sessionId) {
        clearAuthSessionCookies(response);
      }
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/auth/authorization-model") {
    try {
      const actor = await requireRouteUser(request, auth);
      const body: PlatformAuthAuthorizationModelResponse = await auth.authorizationModel(actor);
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/auth/grant-catalog") {
    try {
      const actor = await requireAuthGrantCatalogUser(request, auth);
      const body: PlatformAuthGrantCatalogResponse = await auth.grantCatalog(actor);
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/auth/events") {
    try {
      const actor = await requireAuthManagementUser(request, auth, PLATFORM_PERMISSION_AUTH_AUDIT_READ);
      const body: PlatformAuthAuditEventsResponse = await auth.listEvents(actor, readAuditEventDirectoryQuery(url));
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/auth/users") {
    try {
      const actor = await requireAuthManagementUser(request, auth);
      const body: PlatformAuthUsersResponse = await auth.listUsers(actor, readUserDirectoryQuery(url));
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/users") {
    try {
      const actor = await requireAuthManagementUser(request, auth);
      const body = await readJsonBodyWithSchema(request, platformAuthCreateUserRequestSchema);
      const responseBody: PlatformAuthUserResponse = await auth.createUser(body, actor);
      sendJson(response, responseBody, 201);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/auth/groups") {
    try {
      const actor = await requireAuthManagementUser(request, auth);
      const body: PlatformAuthGroupsResponse = await auth.listGroups(actor, readGroupDirectoryQuery(url));
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/groups") {
    try {
      const actor = await requireAuthManagementUser(request, auth);
      const body = await readJsonBodyWithSchema(request, platformAuthCreateGroupRequestSchema);
      const responseBody: PlatformAuthGroupResponse = await auth.createGroup(body, actor);
      sendJson(response, responseBody, 201);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/auth/identity-sources") {
    try {
      const actor = await requireAuthManagementUser(request, auth, PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE);
      const body: PlatformAuthIdentitySourcesResponse = await auth.listIdentitySources(actor, readIdentitySourceDirectoryQuery(url));
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/identity-sources") {
    try {
      const actor = await requireAuthManagementUser(request, auth, PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE);
      const body = await readJsonBodyWithSchema(request, platformAuthCreateIdentitySourceRequestSchema);
      const responseBody: PlatformAuthIdentitySourceResponse = await auth.createIdentitySource(body, actor);
      sendJson(response, responseBody, 201);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const identitySourceRoute = matchRoutePath(url, "/api/auth/identity-sources/:sourceId");
  if (request.method === "PATCH" && identitySourceRoute) {
    try {
      const actor = await requireAuthManagementUser(request, auth, PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE);
      const body = await readJsonBodyWithSchema(request, platformAuthUpdateIdentitySourceRequestSchema);
      const responseBody: PlatformAuthIdentitySourceResponse = await auth.updateIdentitySource(
        identitySourceRoute.sourceId,
        body,
        actor
      );
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "DELETE" && identitySourceRoute) {
    try {
      const actor = await requireAuthManagementUser(request, auth, PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE);
      const body = await readJsonBodyWithSchema(request, platformAuthVersionedMutationRequestSchema);
      const responseBody: PlatformAuthIdentitySourceDeleteResponse = await auth.deleteIdentitySource(
        identitySourceRoute.sourceId,
        body,
        actor
      );
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const groupRoute = matchRoutePath(url, "/api/auth/groups/:groupId");
  if (request.method === "PATCH" && groupRoute) {
    try {
      const actor = await requireAuthManagementUser(request, auth);
      const body = await readJsonBodyWithSchema(request, platformAuthUpdateGroupRequestSchema);
      const responseBody: PlatformAuthGroupResponse = await auth.updateGroup(groupRoute.groupId, body, actor);
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "DELETE" && groupRoute) {
    try {
      const actor = await requireAuthManagementUser(request, auth);
      const body = await readJsonBodyWithSchema(request, platformAuthVersionedMutationRequestSchema);
      const responseBody: PlatformAuthGroupDeleteResponse = await auth.deleteGroup(groupRoute.groupId, body, actor);
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const userPasswordRoute = matchRoutePath(url, "/api/auth/users/:userId/password");
  if (request.method === "POST" && userPasswordRoute) {
    try {
      const actor = await requireAuthManagementUser(request, auth);
      const body = await readJsonBodyWithSchema(request, platformAuthResetPasswordRequestSchema);
      const responseBody: PlatformAuthPasswordResetResponse = await auth.resetUserPassword(
        userPasswordRoute.userId,
        body,
        actor
      );
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const userRoute = matchRoutePath(url, "/api/auth/users/:userId");
  if (request.method === "PATCH" && userRoute) {
    try {
      const actor = await requireAuthManagementUser(request, auth);
      const body = await readJsonBodyWithSchema(request, platformAuthUpdateUserRequestSchema);
      const responseBody: PlatformAuthUserResponse = await auth.updateUser(userRoute.userId, body, actor);
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "DELETE" && userRoute) {
    try {
      const actor = await requireAuthManagementUser(request, auth);
      const body = await readJsonBodyWithSchema(request, platformAuthVersionedMutationRequestSchema);
      const responseBody: PlatformAuthUserDeleteResponse = await auth.deleteUser(userRoute.userId, body, actor);
      sendJson(response, responseBody);
    } catch (error) {
      if (error instanceof PlatformAuthError && error.details?.code === "AUTH_STRIPE_BILLING_OPEN") {
        const context = currentPlatformHttpRequestContext();
        context?.logger.info({ event: "auth_user_deletion_billing_blocked", requestId: context.requestId,
          traceId: context.traceId, statusCode: error.status, code: error.details.code }, "Account deletion is awaiting Stripe reconciliation");
      }
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}

function readAdminSessionListQuery(url: URL) {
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

function readAuditEventDirectoryQuery(url: URL) {
  const limit = readOptionalPositiveIntegerQueryParam(url, "limit");
  const cursorCreatedAt = cleanQueryValue(url.searchParams.get("cursorCreatedAt"));
  const cursorEventId = cleanQueryValue(url.searchParams.get("cursorEventId"));
  if (Boolean(cursorCreatedAt) !== Boolean(cursorEventId)) {
    throw new HttpRouteError("cursorCreatedAt and cursorEventId must be provided together", 400);
  }
  if (cursorCreatedAt && !Number.isFinite(Date.parse(cursorCreatedAt))) {
    throw new HttpRouteError("cursorCreatedAt must be an ISO timestamp", 400);
  }
  const userId = cleanQueryValue(url.searchParams.get("userId"));
  const actorUserId = cleanQueryValue(url.searchParams.get("actorUserId"));
  const eventType = cleanQueryValue(url.searchParams.get("eventType"));
  return {
    ...(limit ? { limit } : {}),
    ...(cursorCreatedAt && cursorEventId ? { cursorCreatedAt, cursorEventId } : {}),
    ...(userId ? { userId } : {}),
    ...(actorUserId ? { actorUserId } : {}),
    ...(eventType ? { eventType } : {})
  };
}

function readUserDirectoryQuery(url: URL) {
  const limit = readOptionalPositiveIntegerQueryParam(url, "limit");
  const cursorUsername = cleanQueryValue(url.searchParams.get("cursorUsername"));
  const cursorUserId = cleanQueryValue(url.searchParams.get("cursorUserId"));
  if (Boolean(cursorUsername) !== Boolean(cursorUserId)) {
    throw new HttpRouteError("cursorUsername and cursorUserId must be provided together", 400);
  }
  return {
    ...(limit ? { limit } : {}),
    ...(cursorUsername && cursorUserId ? { cursorUsername, cursorUserId } : {})
  };
}

function readGroupDirectoryQuery(url: URL) {
  const limit = readOptionalPositiveIntegerQueryParam(url, "limit");
  const cursorName = cleanQueryValue(url.searchParams.get("cursorName"));
  const cursorGroupId = cleanQueryValue(url.searchParams.get("cursorGroupId"));
  if (Boolean(cursorName) !== Boolean(cursorGroupId)) {
    throw new HttpRouteError("cursorName and cursorGroupId must be provided together", 400);
  }
  return {
    ...(limit ? { limit } : {}),
    ...(cursorName && cursorGroupId ? { cursorName, cursorGroupId } : {})
  };
}

function readIdentitySourceDirectoryQuery(url: URL) {
  const limit = readOptionalPositiveIntegerQueryParam(url, "limit");
  const cursorName = cleanQueryValue(url.searchParams.get("cursorName"));
  const cursorSourceId = cleanQueryValue(url.searchParams.get("cursorSourceId"));
  if (Boolean(cursorName) !== Boolean(cursorSourceId)) {
    throw new HttpRouteError("cursorName and cursorSourceId must be provided together", 400);
  }
  return {
    ...(limit ? { limit } : {}),
    ...(cursorName && cursorSourceId ? { cursorName, cursorSourceId } : {})
  };
}

function requireAuthManagementUser(
  request: IncomingMessage,
  auth: PlatformAuthService,
  permission = PLATFORM_PERMISSION_AUTH_USERS_MANAGE
) {
  return requireStrongRoutePermission(
    request,
    auth,
    permission,
    `${permission} permission is required`
  );
}

async function requireAuthGrantCatalogUser(request: IncomingMessage, auth: PlatformAuthService) {
  const session = await requireRouteSessionUser(request, auth);
  requireStrongInteractiveAuthentication(session);
  if (
    !sessionHasPlatformPermission(session, PLATFORM_PERMISSION_AUTH_USERS_MANAGE)
    && !sessionHasPlatformPermission(session, PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE)
  ) {
    throw new HttpRouteError("auth grant catalog permission is required", 403);
  }
  return session.user;
}

async function requireAuthManagementSession(
  request: IncomingMessage,
  auth: PlatformAuthService,
  permission: string
) {
  return requireStrongRouteSessionPermission(
    request,
    auth,
    permission,
    `${permission} permission is required`
  );
}

function clearAuthSessionCookies(response: ServerResponse): void {
  const existing = response.getHeader("Set-Cookie");
  const values = Array.isArray(existing)
    ? existing.map(String)
    : typeof existing === "string"
      ? [existing]
      : [];
  response.setHeader("Set-Cookie", [
    ...values,
    platformAuthClearCookie(),
    platformAuthClearCsrfCookie()
  ]);
}

function cleanQueryValue(value: string | null): string | undefined {
  const clean = value?.trim();
  return clean || undefined;
}
