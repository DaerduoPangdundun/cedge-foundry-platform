import {bindAssetGraphReadConsumer} from "../asset_graph/platform_asset_graph_legacy_projection.js";
import {requireRouteSessionUser} from "../http/route_session_auth.js";
import {createRouteAipModelAccess} from "../http/route_aip_model_access.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { PlatformAssetGraphVisibilityRequest } from "#shared/asset-graph";
import {
  assetGraphBuildRouteRequest,
  assetGraphLineageRouteRequest,
  assetGraphParameterError,
  assetGraphQueryRouteRequest,
  assetGraphValidationRouteRequest,
  assetGraphVisibilityRequest,
  assetImpactRouteRequest,
  defaultAssetGraphQueryScope,
  validateAssetGraphParams
} from "../asset_graph/route_model.js";
import type { AssetGraphParameterValidation } from "../asset_graph/route_model.js";
import { sendJson } from "../http/http.js";
import type { PlatformAssetGraphService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { projectContextFiltersFromUrl } from "../platform/projects/access/project_context_filtering.js";
import { requireRouteProjectAccess, type RouteProjectAccessMode } from "./access/route_project_access.js";

interface AssetGraphRouteContext {
  assetGraph: PlatformAssetGraphService;
  auth?: PlatformAuthService;
  projects?: PlatformProjectService;
}

function routeVisibilityRequest(url: URL, principal: PlatformAssetGraphVisibilityRequest["principal"]): PlatformAssetGraphVisibilityRequest | undefined {
  return assetGraphVisibilityRequest(url, principal);
}

function sendAssetGraphParameterError(response: ServerResponse, validation: AssetGraphParameterValidation): void {
  sendJson(response, assetGraphParameterError(validation), 400);
}

async function requireAssetGraphProjectAccess(
  request: IncomingMessage,
  url: URL,
  context: AssetGraphRouteContext,
  mode: RouteProjectAccessMode
) {
  const scope = projectContextFiltersFromUrl(url);
  return requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    mode,
    area: "asset graph"
  });
}

export async function handleAssetGraphRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AssetGraphRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/assets")) {
    return false;
  }
  const { assetGraph } = context;
  const session = await requireRouteSessionUser(request, context.auth);
  const visibility = routeVisibilityRequest(url, session.principal);
  const modelConsumer = context.auth ? createRouteAipModelAccess(request, context.auth, session) : undefined;
  const bind = <T extends object>(value: T): T => modelConsumer ? bindAssetGraphReadConsumer(value, modelConsumer) : value;
  const fallbackScope = defaultAssetGraphQueryScope(assetGraph.hasPersistedAssetGraph());

  if (request.method === "GET" && url.pathname === "/api/assets/schema") {
    sendJson(response, assetGraph.schema());
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/assets/graph") {
    const validation = validateAssetGraphParams(url.searchParams, {});
    if (!validation.ok) {
      sendAssetGraphParameterError(response, validation);
      return true;
    }
    const buildRequest = assetGraphBuildRouteRequest(url, visibility);
    const access = await requireAssetGraphProjectAccess(request, url, context, buildRequest.persist ? "write" : "read");
    sendJson(response, await assetGraph.materialize(bind({
      ...buildRequest,
      projectScope: {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions
      }
    })));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/assets/graph/snapshots/latest") {
    const validation = validateAssetGraphParams(url.searchParams, {});
    if (!validation.ok) {
      sendAssetGraphParameterError(response, validation);
      return true;
    }
    const access = await requireAssetGraphProjectAccess(request, url, context, "read");
    const result = await assetGraph.latestSnapshot({
      visibility,
      projectScope: {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions
      }
    });
    sendJson(response, result.body, result.status);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/assets/graph/validate") {
    const validation = validateAssetGraphParams(url.searchParams, {});
    if (!validation.ok) {
      sendAssetGraphParameterError(response, validation);
      return true;
    }
    const access = await requireAssetGraphProjectAccess(request, url, context, "read");
    const result = await assetGraph.validate(bind({
      ...assetGraphValidationRouteRequest(url, visibility),
      projectScope: {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions
      }
    }));
    sendJson(response, result, result.ok ? 200 : 422);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/assets/graph/query") {
    const validation = validateAssetGraphParams(url.searchParams, { nodeKinds: true, edgeKinds: true, sources: true });
    if (!validation.ok) {
      sendAssetGraphParameterError(response, validation);
      return true;
    }
    const access = await requireAssetGraphProjectAccess(request, url, context, "read");
    const query = assetGraphQueryRouteRequest(url, url.searchParams.has("projectId") ? "live" : fallbackScope, visibility);
    sendJson(response, await assetGraph.query(bind({
      ...query,
      projectScope: {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions
      }
    }), url.searchParams.get("locale") ?? undefined));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/assets/graph/lineage") {
    const validation = validateAssetGraphParams(url.searchParams, { edgeKinds: true, direction: true });
    if (!validation.ok) {
      sendAssetGraphParameterError(response, validation);
      return true;
    }
    const lineageRequest = assetGraphLineageRouteRequest(url, url.searchParams.has("projectId") ? "live" : fallbackScope, visibility);
    if (!lineageRequest) {
      sendJson(response, { error: "nodeId query parameter is required" }, 400);
      return true;
    }
    const access = await requireAssetGraphProjectAccess(request, url, context, "read");
    const result = await assetGraph.lineage(bind({
      ...lineageRequest,
      projectScope: {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions
      }
    }), url.searchParams.get("locale") ?? undefined);
    sendJson(response, result, result.root ? 200 : 404);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/assets/graph/impact") {
    const validation = validateAssetGraphParams(url.searchParams, { edgeKinds: true, direction: true });
    if (!validation.ok) {
      sendAssetGraphParameterError(response, validation);
      return true;
    }
    const impactRequest = assetImpactRouteRequest(url, url.searchParams.has("projectId") ? "live" : fallbackScope, visibility);
    if (!impactRequest) {
      sendJson(response, { error: "nodeId query parameter is required" }, 400);
      return true;
    }
    const access = await requireAssetGraphProjectAccess(request, url, context, "read");
    const result = await assetGraph.impact(bind({
      ...impactRequest,
      projectScope: {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions
      }
    }), url.searchParams.get("locale") ?? undefined);
    sendJson(response, result, result.root ? 200 : 404);
    return true;
  }

  sendJson(response, { error: "asset graph endpoint not found" }, 404);
  return true;
}
