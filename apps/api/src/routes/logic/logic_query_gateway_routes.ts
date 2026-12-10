import { once } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  LogicFunctionDefinition,
  LogicFunctionRunRequest
} from "#shared/logic";
import type {
  PlatformCodeService,
  PlatformLogicService,
  PlatformObjectService
} from "../../core/runtime/platform_runtime_services.js";
import type { DeveloperApplicationService } from "../../platform/developer-applications/developer_application_service.js";
import {
  PLATFORM_PERMISSION_LOGIC_RUN,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import { LogicServiceError } from "../../platform/logic/platform_logic.js";
import { assertOntologyQueryDefinition } from "../../platform/logic/functions/platform_logic_function_model.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  projectContextFiltersFromUrl,
  type PlatformProjectContextFilters
} from "../../platform/projects/access/project_context_filtering.js";
import { sendJson } from "../../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, routeErrorBody } from "../../http/route_helpers.js";
import { requestJsonObjectSchema, requestStrictObject } from "../../http/request_schema.js";
import { requireApplicationRestriction } from "../applications/application_restrictions.js";
import { requireRoutePermission } from "../route_auth.js";
import type { RouteProjectAccessResult } from "../access/route_project_access.js";

interface LogicQueryGatewayContext {
  logic: PlatformLogicService;
  code?: PlatformCodeService;
  objects?: PlatformObjectService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
  developerApplications?: DeveloperApplicationService;
}

type RoutedRunRequest = LogicFunctionRunRequest & {
  actor?: string;
  organizationId?: string;
  spaceId?: string;
};

export interface LogicQueryGatewayDependencies {
  requireProjectAccess: (
    request: IncomingMessage,
    context: LogicQueryGatewayContext,
    filters: PlatformProjectContextFilters,
    mode: "read" | "write"
  ) => Promise<RouteProjectAccessResult>;
  withCurrentActor: (
    request: IncomingMessage,
    auth: PlatformAuthService | undefined,
    body: RoutedRunRequest
  ) => Promise<RoutedRunRequest>;
  functionRunOptions: (
    request: IncomingMessage,
    context: LogicQueryGatewayContext,
    definition: LogicFunctionDefinition,
    url: URL
  ) => Promise<Parameters<PlatformLogicService["runFunction"]>[1]>;
  routeErrorStatus: (error: unknown) => number;
  functionVisibleInScope: (
    definition: LogicFunctionDefinition,
    filters: PlatformProjectContextFilters
  ) => boolean;
}

const logicQueryExecutionRequestSchema = requestStrictObject({
  parameters: requestJsonObjectSchema
}) satisfies z.ZodType<{ parameters: Record<string, unknown> }>;

export async function handleLogicQueryGatewayRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: LogicQueryGatewayContext,
  dependencies: LogicQueryGatewayDependencies
): Promise<boolean> {
  const queryRoute = matchRoutePath(
    url,
    "/api/v2/ontologies/:ontologySpaceId/queries/:apiName/execute"
  );
  const streamingRoute = matchRoutePath(
    url,
    "/api/v2/ontologies/:ontologySpaceId/queries/:apiName/executeStreaming"
  );
  const route = streamingRoute ?? queryRoute;
  if (request.method !== "POST" || !route) return false;

  const streaming = Boolean(streamingRoute);
  try {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_LOGIC_RUN,
      "Ontology query execution requires logic run permission"
    );
    const ontologySpaceId = decodeURIComponent(route.ontologySpaceId);
    const apiName = decodeURIComponent(route.apiName);
    if (!/^[a-z][A-Za-z0-9]{0,98}$/.test(apiName)) {
      throw new LogicServiceError("query apiName must be lowerCamelCase and under 100 characters", 400);
    }
    const body = await readJsonBodyWithSchema(request, logicQueryExecutionRequestSchema);
    const filters = projectContextFiltersFromUrl(url);
    const access = await dependencies.requireProjectAccess(request, context, filters, "read");
    const registry = await context.logic.registry({
      ...filters,
      organizationId: access.organizationId,
      spaceId: access.spaceId
    });
    const matches = registry.functions.filter((definition) =>
      definition.apiName === apiName
      && definition.publication?.ontologySpaceId === ontologySpaceId
      && definition.publication.surfaces.includes("api")
      && dependencies.functionVisibleInScope(definition, filters)
    );
    if (!matches.length) throw new LogicServiceError("published Ontology query not found", 404);
    if (matches.length > 1) throw new LogicServiceError("published Ontology query apiName is not unique", 409);
    const definition = matches[0]!;
    assertOntologyQueryDefinition(definition);
    if (streaming && !definition.streaming) {
      throw new LogicServiceError("published Ontology query is not a streaming Function", 409);
    }
    if (!streaming && definition.streaming) {
      throw new LogicServiceError("streaming Ontology query must be called through executeStreaming", 409);
    }
    await requireApplicationRestriction(request, {
      operation: "logic.run",
      projectId: filters.projectId,
      resources: [{ kind: "logic_function", id: definition.id }]
    }, context);
    const gatewayRequest: RoutedRunRequest = {
      functionId: definition.id,
      input: body.parameters,
      mode: "read_only"
    };
    const routed = await dependencies.withCurrentActor(request, context.auth, gatewayRequest);
    const runOptions = await dependencies.functionRunOptions(request, context, definition, url);
    if (streaming) {
      await streamQuery(request, response, context, definition, routed, runOptions, apiName, ontologySpaceId);
      return true;
    }
    const result = await context.logic.runFunction(
      routed,
      runOptions
    );
    if (result.run.status !== "completed") {
      const message = result.run.problems.find((problem) => problem.severity === "error")?.message
        ?? "Ontology query execution failed";
      throw new LogicServiceError(message, 422);
    }
    const outputIds = definition.outputs.map((output) => output.id);
    sendJson(response, {
      value: outputIds.length === 1 ? result.run.outputs[outputIds[0]!] : result.run.outputs,
      query: {
        apiName,
        ontologySpaceId,
        functionId: definition.id,
        functionVersion: definition.version,
        runId: result.run.runId
      }
    });
  } catch (error) {
    sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
  }
  return true;
}

async function streamQuery(
  request: IncomingMessage,
  response: ServerResponse,
  context: LogicQueryGatewayContext,
  definition: LogicFunctionDefinition,
  routed: RoutedRunRequest,
  runOptions: Parameters<PlatformLogicService["runFunction"]>[1],
  apiName: string,
  ontologySpaceId: string
): Promise<void> {
  const abortController = new AbortController();
  const abort = () => abortController.abort();
  request.once("aborted", abort);
  response.once("close", abort);
  response.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-store",
    connection: "keep-alive",
    "x-content-type-options": "nosniff"
  });
  response.flushHeaders();
  const writeEvent = async (event: string, data: unknown) => {
    if (response.destroyed || response.writableEnded) {
      throw new LogicServiceError("streaming query client disconnected", 499);
    }
    if (!response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)) {
      await once(response, "drain");
    }
  };
  try {
    const result = await context.logic.runFunction(routed, {
      signal: abortController.signal,
      onStreamChunk: (chunk) => writeEvent("chunk", chunk),
      ...runOptions
    });
    if (result.run.status !== "completed") {
      const message = result.run.problems.find((problem) => problem.severity === "error")?.message
        ?? "Streaming Ontology query execution failed";
      throw new LogicServiceError(message, 422);
    }
    await writeEvent("complete", {
      query: {
        apiName,
        ontologySpaceId,
        functionId: definition.id,
        functionVersion: definition.version,
        runId: result.run.runId
      }
    });
  } catch (error) {
    if (!response.destroyed && !response.writableEnded) {
      await writeEvent("error", routeErrorBody(error)).catch(() => undefined);
    }
  } finally {
    request.off("aborted", abort);
    response.off("close", abort);
    if (!response.destroyed && !response.writableEnded) response.end();
  }
}
