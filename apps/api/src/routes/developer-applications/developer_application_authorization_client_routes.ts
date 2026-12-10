import {bodylessMutationRequestSchema} from "../../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  DeveloperApplicationAuthorizationClientCreateRequest,
  DeveloperApplicationAuthorizationClientCredentialApiResponse,
  DeveloperApplicationAuthorizationClientResponse,
  DeveloperApplicationAuthorizationClientsResponse,
  DeveloperApplicationAuthorizationClientTokenRequest,
  DeveloperApplicationTokenResponse
} from "#shared/developer-applications";
import { sendJson } from "../../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readPositiveIntegerQueryParam
} from "../../http/route_helpers.js";
import { requestHttpUrlSchema, requestIdSchema, requestPositiveIntegerSchema, requestRequiredTextSchema, requestStrictObject } from "../../http/request_schema.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type {
  DeveloperApplicationAccessContext,
  DeveloperApplicationService
} from "../../platform/developer-applications/developer_application_service.js";

export interface DeveloperApplicationRouteAccessContext {
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

export interface DeveloperApplicationAuthorizationClientRouteContext extends DeveloperApplicationRouteAccessContext {
  developerApplications: DeveloperApplicationService;
}

export interface DeveloperApplicationAuthorizationClientRouteDependencies {
  routeAccess(
    request: IncomingMessage,
    projectId: string,
    mode: "read" | "write",
    context: DeveloperApplicationRouteAccessContext
  ): Promise<DeveloperApplicationAccessContext>;
}

const authorizationClientCreateRequestSchema = requestStrictObject({
  displayName: requestRequiredTextSchema.max(512),
  authorizationMode: z.enum(["user_delegated", "service_principal"]).optional(),
  principalId: requestIdSchema.optional(),
  redirectUris: z.array(requestHttpUrlSchema).max(100).optional(),
  corsOrigins: z.array(requestHttpUrlSchema).max(100).optional()
}) satisfies z.ZodType<DeveloperApplicationAuthorizationClientCreateRequest>;
const authorizationClientTokenRequestSchema = requestStrictObject({
  clientSecret: z.string().min(1).max(4_096),
  semver: requestRequiredTextSchema.max(128).optional(),
  ttlSeconds: requestPositiveIntegerSchema.max(86_400).optional()
}) satisfies z.ZodType<DeveloperApplicationAuthorizationClientTokenRequest>;

export async function handleDeveloperApplicationAuthorizationClientRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: DeveloperApplicationAuthorizationClientRouteContext,
  dependencies: DeveloperApplicationAuthorizationClientRouteDependencies
): Promise<boolean> {
  const { developerApplications } = context;
  const { routeAccess } = dependencies;
  const projectId = () => requiredProjectId(url.searchParams.get("projectId"));

  const authorizationClientCollectionRoute = matchRoutePath(
    url,
    "/api/developer-applications/:applicationId/authorization-clients"
  );
  if (authorizationClientCollectionRoute && request.method === "GET") {
    const access = await routeAccess(request, projectId(), "read", context);
    const clients = await developerApplications.listAuthorizationClients(
      authorizationClientCollectionRoute.applicationId,
      readPositiveIntegerQueryParam(url, "limit", 100),
      access
    );
    const body: DeveloperApplicationAuthorizationClientsResponse = {
      ok: true,
      kind: "developer_application_authorization_clients",
      generatedAt: new Date().toISOString(),
      total: clients.length,
      clients
    };
    sendJson(response, body);
    return true;
  }
  if (authorizationClientCollectionRoute && request.method === "POST") {
    const access = await routeAccess(request, projectId(), "write", context);
    const credential = await developerApplications.createAuthorizationClient(
      authorizationClientCollectionRoute.applicationId,
      await readJsonBodyWithSchema(request, authorizationClientCreateRequestSchema),
      access
    );
    sendJson(response, authorizationClientCredentialResponse(credential), 201);
    return true;
  }

  const authorizationClientRotateRoute = matchRoutePath(
    url,
    "/api/developer-applications/:applicationId/authorization-clients/:clientId/rotate"
  );
  if (authorizationClientRotateRoute && request.method === "POST") {
    const access = await routeAccess(request, projectId(), "write", context);
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    const credential = await developerApplications.rotateAuthorizationClient(
      authorizationClientRotateRoute.applicationId,
      authorizationClientRotateRoute.clientId,
      access
    );
    sendJson(response, authorizationClientCredentialResponse(credential));
    return true;
  }

  const authorizationClientTokenRoute = matchRoutePath(
    url,
    "/api/developer-applications/:applicationId/authorization-clients/:clientId/tokens"
  );
  if (authorizationClientTokenRoute && request.method === "POST") {
    const access = await routeAccess(request, projectId(), "read", context);
    const token = await developerApplications.exchangeAuthorizationClientToken(
      authorizationClientTokenRoute.applicationId,
      authorizationClientTokenRoute.clientId,
      await readJsonBodyWithSchema(request, authorizationClientTokenRequestSchema),
      access
    );
    const body: DeveloperApplicationTokenResponse = {
      ok: true,
      kind: "developer_application_token",
      generatedAt: new Date().toISOString(),
      token
    };
    sendJson(response, body, 201);
    return true;
  }

  const authorizationClientRoute = matchRoutePath(
    url,
    "/api/developer-applications/:applicationId/authorization-clients/:clientId"
  );
  if (authorizationClientRoute && request.method === "DELETE") {
    const access = await routeAccess(request, projectId(), "write", context);
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    const client = await developerApplications.revokeAuthorizationClient(
      authorizationClientRoute.applicationId,
      authorizationClientRoute.clientId,
      access
    );
    const body: DeveloperApplicationAuthorizationClientResponse = {
      ok: true,
      kind: "developer_application_authorization_client",
      generatedAt: new Date().toISOString(),
      client
    };
    sendJson(response, body);
    return true;
  }

  return false;
}

function authorizationClientCredentialResponse(
  credential: DeveloperApplicationAuthorizationClientCredentialApiResponse["credential"]
): DeveloperApplicationAuthorizationClientCredentialApiResponse {
  return {
    ok: true,
    kind: "developer_application_authorization_client_credential",
    generatedAt: new Date().toISOString(),
    credential
  };
}

function requiredProjectId(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new HttpRouteError("projectId is required", 400);
  return value.trim();
}
