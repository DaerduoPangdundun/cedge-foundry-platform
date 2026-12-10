import {simulationRouteObjectSetAccessRequest} from "../capabilities/simulation_source_access.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  SimulationEventsQuery,
  SimulationMetricRollupAggregation,
  SimulationMetricsQuery,
  SimulationStateQuery,
  SimulationTickAdvanceRequest
} from "#shared/simulation";
import {
  SIMULATION_RUN_ROUTE,
  SIMULATION_RUN_SHADOW_COMPARE_ROUTE,
  SIMULATION_RUN_TICK_PREVIEW_ROUTE,
  SIMULATION_RUN_TICKS_ROUTE
} from "#shared/simulation";
import {sendSimulationJson as sendJson} from "../capabilities/simulation_public_response.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readOptionalPositiveIntegerQueryParam,
  readPositiveIntegerQueryParam,
  sendRouteError
} from "../../http/route_helpers.js";
import { requestIdSchema, requestIsoTimestampSchema, requestPositiveIntegerSchema, requestStrictObject } from "../../http/request_schema.js";
import type { PlatformSimulationService } from "../../core/runtime/platform_runtime_services.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type {
  RouteProjectAccessMode,
  RouteProjectAccessResult
} from "../access/route_project_access.js";
import type { SimulationWorkerLifecycleRouteContext } from "./simulation_worker_lifecycle_routes.js";
import { matchSimulationMetricRollupQueryRoute } from "./simulation_metric_rollup_query_route_contract.js";
import { matchSimulationMetricSeriesQueryRoute } from "./simulation_metric_series_query_route_contract.js";

export interface SimulationRunRouteContext extends SimulationWorkerLifecycleRouteContext {
  simulation: PlatformSimulationService;
  projects?: PlatformProjectService;
}

export interface SimulationRunRouteDependencies {
  requireProjectAccess: (
    request: IncomingMessage,
    url: URL,
    mode: RouteProjectAccessMode
  ) => Promise<RouteProjectAccessResult>;
}

const simulationShadowComparisonRequestSchema = requestStrictObject({
  baselineRunId: requestIdSchema,
  comparisonMode: z.literal("scenario_delta"),
  identityDimensionKeys: z.array(requestIdSchema).max(1_000).optional(),
  metricKeys: z.array(requestIdSchema).max(1_000).optional(),
  limit: requestPositiveIntegerSchema.max(10_000).optional()
});

const simulationTickAdvanceRequestSchema = requestStrictObject({
  tickIndex: requestPositiveIntegerSchema.optional(),
  simTime: requestIsoTimestampSchema.optional(),
  actor: requestIdSchema.optional(),
  intents: z.array(z.record(z.string(), z.json())).max(100_000).optional(),
  events: z.array(z.record(z.string(), z.json())).max(100_000).optional(),
  metrics: z.array(z.record(z.string(), z.json())).max(100_000).optional(),
  statePatches: z.array(z.record(z.string(), z.json())).max(100_000).optional()
});

export async function handleSimulationRunRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: SimulationRunRouteContext,
  dependencies: SimulationRunRouteDependencies
): Promise<boolean> {
  const runMatch = matchRoutePath(url, SIMULATION_RUN_ROUTE);
  if (runMatch && request.method === "GET") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      const result = await context.simulation.getRun(runMatch.runId, {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions
      });
      if (!result) {
        sendJson(response, { error: "simulation run not found" }, 404);
      } else {
        sendJson(response, result);
      }
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const tickMatch = matchRoutePath(url, SIMULATION_RUN_TICKS_ROUTE);
  if (tickMatch && request.method === "POST") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "write");
      const body = await readJsonBodyWithSchema(request, simulationTickAdvanceRequestSchema) as SimulationTickAdvanceRequest;
      sendJson(response, await context.simulation.advanceRunTick(tickMatch.runId, body, {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions,
        objectSetAccess: await simulationRouteObjectSetAccessRequest(request,url,"use",context)
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const tickPreviewMatch = matchRoutePath(url, SIMULATION_RUN_TICK_PREVIEW_ROUTE);
  if (tickPreviewMatch && request.method === "POST") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      const body = await readJsonBodyWithSchema(request, simulationTickAdvanceRequestSchema) as SimulationTickAdvanceRequest;
      sendJson(response, await context.simulation.previewRunTick(tickPreviewMatch.runId, body, {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions,
        objectSetAccess: await simulationRouteObjectSetAccessRequest(request,url,"use",context)
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const eventsMatch = matchRoutePath(url, "/api/simulation-runs/:runId/events");
  if (eventsMatch && request.method === "GET") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      sendJson(response, await context.simulation.listEvents(eventsMatch.runId, simulationEventsQuery(url), {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  let metricRollupMatch: ReturnType<typeof matchSimulationMetricRollupQueryRoute> | null = null;
  try {
    metricRollupMatch = matchSimulationMetricRollupQueryRoute(request.method ?? "", url);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
  if (metricRollupMatch) {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      sendJson(response, await context.simulation.rollupMetrics(
        simulationMetricRollupQuery(url, metricRollupMatch.params.runId),
        {
          ...metricRollupMatch.scope,
          ...access.accessOptions
        }
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  let metricSeriesMatch: ReturnType<typeof matchSimulationMetricSeriesQueryRoute> | null = null;
  try {
    metricSeriesMatch = matchSimulationMetricSeriesQueryRoute(request.method ?? "", url);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
  if (metricSeriesMatch) {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      sendJson(response, await context.simulation.metricSeries(
        simulationMetricRollupQuery(url, metricSeriesMatch.params.runId),
        {
          ...metricSeriesMatch.scope,
          ...access.accessOptions
        }
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const metricsMatch = matchRoutePath(url, "/api/simulation-runs/:runId/metrics");
  if (metricsMatch && request.method === "GET") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      sendJson(response, await context.simulation.listMetrics(metricsMatch.runId, simulationMetricsQuery(url), {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const shadowCompareMatch = matchRoutePath(url, SIMULATION_RUN_SHADOW_COMPARE_ROUTE);
  if (shadowCompareMatch && request.method === "POST") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      const body = await readJsonBodyWithSchema(request, simulationShadowComparisonRequestSchema);
      sendJson(response, await context.simulation.compareShadow({
        runId: shadowCompareMatch.runId,
        baselineRunId: body.baselineRunId,
        comparisonMode: body.comparisonMode,
        ...(body.identityDimensionKeys ? { identityDimensionKeys: body.identityDimensionKeys } : {}),
        ...(body.metricKeys ? { metricKeys: body.metricKeys } : {}),
        ...(body.limit !== undefined ? { limit: body.limit } : {})
      }, {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const stateMatch = matchRoutePath(url, "/api/simulation-runs/:runId/state");
  if (stateMatch && request.method === "GET") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      sendJson(response, await context.simulation.listState(stateMatch.runId, simulationStateQuery(url), {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}

function optionalNonNegativeInteger(url: URL, name: string): number | undefined {
  const value = url.searchParams.get(name);
  if (value === null || value.trim() === "") return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new HttpRouteError(`${name} must be a non-negative integer`, 400);
  }
  return parsed;
}

function optionalStringParam(url: URL, name: string): string | undefined {
  const value = url.searchParams.get(name);
  return value?.trim() || undefined;
}

function simulationEventsQuery(url: URL): SimulationEventsQuery {
  return {
    fromTick: optionalNonNegativeInteger(url, "fromTick"),
    toTick: optionalNonNegativeInteger(url, "toTick"),
    limit: readPositiveIntegerQueryParam(url, "limit", 50),
    eventType: optionalStringParam(url, "eventType")
  };
}

function simulationMetricsQuery(url: URL): SimulationMetricsQuery {
  return {
    fromTick: optionalNonNegativeInteger(url, "fromTick"),
    toTick: optionalNonNegativeInteger(url, "toTick"),
    limit: readPositiveIntegerQueryParam(url, "limit", 50),
    metricKey: optionalStringParam(url, "metricKey"),
    scopeType: optionalStringParam(url, "scopeType"),
    scopeId: optionalStringParam(url, "scopeId")
  };
}

function simulationMetricRollupQuery(url: URL, runId: string) {
  return {
    aggregation: requiredMetricRollupAggregation(url),
    bucketSizeTicks: requiredPositiveIntegerParam(url, "bucketSizeTicks"),
    fromTick: optionalNonNegativeInteger(url, "fromTick"),
    limit: readOptionalPositiveIntegerQueryParam(url, "limit"),
    metricKey: requiredStringParam(url, "metricKey"),
    runId,
    scopeType: optionalStringParam(url, "scopeType"),
    scopeId: optionalStringParam(url, "scopeId"),
    toTick: optionalNonNegativeInteger(url, "toTick")
  };
}

const SIMULATION_METRIC_ROLLUP_AGGREGATIONS = new Set<SimulationMetricRollupAggregation>([
  "avg",
  "count",
  "latest",
  "max",
  "min",
  "sum"
]);

function requiredMetricRollupAggregation(url: URL): SimulationMetricRollupAggregation {
  const value = requiredStringParam(url, "aggregation");
  if (!SIMULATION_METRIC_ROLLUP_AGGREGATIONS.has(value as SimulationMetricRollupAggregation)) {
    throw new HttpRouteError("simulation metric rollup aggregation is invalid", 400);
  }
  return value as SimulationMetricRollupAggregation;
}

function requiredPositiveIntegerParam(url: URL, name: string): number {
  const value = url.searchParams.get(name);
  if (value === null || value.trim() === "") {
    throw new HttpRouteError(`${name} is required`, 400);
  }
  return readPositiveIntegerQueryParam(url, name, 1);
}

function requiredStringParam(url: URL, name: string): string {
  const value = optionalStringParam(url, name);
  if (!value) {
    throw new HttpRouteError(`${name} is required`, 400);
  }
  return value;
}

function simulationStateQuery(url: URL): SimulationStateQuery {
  return {
    objectTypeId: optionalStringParam(url, "objectTypeId"),
    objectId: optionalStringParam(url, "objectId"),
    limit: readPositiveIntegerQueryParam(url, "limit", 50)
  };
}
