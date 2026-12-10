import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformAuthApiKeyCreateResponse,
  PlatformAuthApiKeysResponse,
  PlatformAuthApiKeyRevokeResponse,
  PlatformAuthServiceAccountDeleteResponse,
  PlatformAuthServiceAccountResponse,
  PlatformAuthServiceAccountsResponse,
} from "#shared/identity";
import { sendJson } from "../../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readOptionalPositiveIntegerQueryParam,
  sendRouteError
} from "../../http/route_helpers.js";
import {
  PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import { requireStrongRoutePermission } from "../route_auth.js";
import {
  platformAuthCreateApiKeyRequestSchema,
  platformAuthCreateServiceAccountRequestSchema,
  platformAuthUpdateServiceAccountRequestSchema,
  platformAuthVersionedMutationRequestSchema
} from "./auth_request_schemas.js";

export async function handleAuthServiceAccountRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  auth: PlatformAuthService
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/auth/service-accounts")) return false;

  if (request.method === "GET" && url.pathname === "/api/auth/service-accounts") {
    try {
      const actor = await requireAuthServiceAccountManagementUser(request, auth);
      const body: PlatformAuthServiceAccountsResponse = await auth.listServiceAccounts(
        actor,
        readServiceAccountDirectoryQuery(url)
      );
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/auth/service-accounts") {
    try {
      const actor = await requireAuthServiceAccountManagementUser(request, auth);
      const body = await readJsonBodyWithSchema(request, platformAuthCreateServiceAccountRequestSchema);
      const responseBody: PlatformAuthServiceAccountResponse = await auth.createServiceAccount(body, actor);
      sendJson(response, responseBody, 201);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const serviceAccountRoute = matchRoutePath(url, "/api/auth/service-accounts/:serviceAccountId");
  if (request.method === "PATCH" && serviceAccountRoute) {
    try {
      const actor = await requireAuthServiceAccountManagementUser(request, auth);
      const body = await readJsonBodyWithSchema(request, platformAuthUpdateServiceAccountRequestSchema);
      const responseBody: PlatformAuthServiceAccountResponse = await auth.updateServiceAccount(
        serviceAccountRoute.serviceAccountId,
        body,
        actor
      );
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "DELETE" && serviceAccountRoute) {
    try {
      const actor = await requireAuthServiceAccountManagementUser(request, auth);
      const body = await readJsonBodyWithSchema(request, platformAuthVersionedMutationRequestSchema);
      const responseBody: PlatformAuthServiceAccountDeleteResponse = await auth.deleteServiceAccount(
        serviceAccountRoute.serviceAccountId,
        body,
        actor
      );
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const serviceAccountApiKeysRoute = matchRoutePath(
    url,
    "/api/auth/service-accounts/:serviceAccountId/api-keys"
  );
  if (request.method === "GET" && serviceAccountApiKeysRoute) {
    try {
      const actor = await requireAuthServiceAccountManagementUser(request, auth);
      const responseBody: PlatformAuthApiKeysResponse = await auth.listServiceAccountApiKeys(
        serviceAccountApiKeysRoute.serviceAccountId,
        actor,
        readApiKeyDirectoryQuery(url)
      );
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }
  if (request.method === "POST" && serviceAccountApiKeysRoute) {
    try {
      const actor = await requireAuthServiceAccountManagementUser(request, auth);
      const body = await readJsonBodyWithSchema(request, platformAuthCreateApiKeyRequestSchema);
      const responseBody: PlatformAuthApiKeyCreateResponse = await auth.createServiceAccountApiKey(
        serviceAccountApiKeysRoute.serviceAccountId,
        body,
        actor
      );
      sendJson(response, responseBody, 201);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const serviceAccountApiKeyRoute = matchRoutePath(
    url,
    "/api/auth/service-accounts/:serviceAccountId/api-keys/:apiKeyId"
  );
  if (request.method === "DELETE" && serviceAccountApiKeyRoute) {
    try {
      const actor = await requireAuthServiceAccountManagementUser(request, auth);
      const body = await readJsonBodyWithSchema(request, platformAuthVersionedMutationRequestSchema);
      const responseBody: PlatformAuthApiKeyRevokeResponse = await auth.revokeServiceAccountApiKey(
        serviceAccountApiKeyRoute.serviceAccountId,
        serviceAccountApiKeyRoute.apiKeyId,
        body,
        actor
      );
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}

function requireAuthServiceAccountManagementUser(request: IncomingMessage, auth: PlatformAuthService) {
  return requireStrongRoutePermission(
    request,
    auth,
    PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE,
    `${PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE} permission is required`
  );
}

function readServiceAccountDirectoryQuery(url: URL) {
  const limit = readOptionalPositiveIntegerQueryParam(url, "limit");
  const cursorName = cleanQueryValue(url.searchParams.get("cursorName"));
  const cursorServiceAccountId = cleanQueryValue(url.searchParams.get("cursorServiceAccountId"));
  if (Boolean(cursorName) !== Boolean(cursorServiceAccountId)) {
    throw new HttpRouteError("cursorName and cursorServiceAccountId must be provided together", 400);
  }
  return {
    ...(limit ? { limit } : {}),
    ...(cursorName && cursorServiceAccountId ? { cursorName, cursorServiceAccountId } : {})
  };
}

function readApiKeyDirectoryQuery(url: URL) {
  const limit = readOptionalPositiveIntegerQueryParam(url, "limit");
  const cursorCreatedAt = cleanQueryValue(url.searchParams.get("cursorCreatedAt"));
  const cursorApiKeyId = cleanQueryValue(url.searchParams.get("cursorApiKeyId"));
  if (Boolean(cursorCreatedAt) !== Boolean(cursorApiKeyId)) {
    throw new HttpRouteError("cursorCreatedAt and cursorApiKeyId must be provided together", 400);
  }
  if (cursorCreatedAt && !Number.isFinite(Date.parse(cursorCreatedAt))) {
    throw new HttpRouteError("cursorCreatedAt must be an ISO timestamp", 400);
  }
  return {
    ...(limit ? { limit } : {}),
    ...(cursorCreatedAt && cursorApiKeyId ? { cursorCreatedAt, cursorApiKeyId } : {})
  };
}

function cleanQueryValue(value: string | null): string | undefined {
  const clean = value?.trim();
  return clean || undefined;
}
