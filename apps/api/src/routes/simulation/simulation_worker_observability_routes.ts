import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { SimulationWorkerFleetCapacityHandoffRequest } from "#shared/simulation";
import {
  SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
  SIMULATION_WORKER_FLEET_CAPACITY_HANDOFF_ROUTE,
  SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_ROUTE,
  SIMULATION_WORKER_FLEET_SCALING_EVALUATIONS_ROUTE,
  SIMULATION_WORKER_FLEET_SCALING_PROPOSAL_DRAFT_ROUTE,
  SIMULATION_WORKER_FLEET_SCALING_RECOMMENDATION_ROUTE,
  SIMULATION_WORKER_METRICS_ROUTE,
  SIMULATION_WORKER_OPERATIONS_ROUTE,
  SIMULATION_WORKER_TELEMETRY_ALERT_EVENTS_ROUTE,
  SIMULATION_WORKER_TELEMETRY_OBSERVATIONS_ROUTE
} from "#shared/simulation";
import { sendJson, sendOpenMetrics } from "../../http/http.js";
import { simulationWorkerFleetOpenMetrics } from "../../platform/simulation/workers/fleet/simulation_worker_fleet_openmetrics.js";
import {
  HttpRouteError,
  readJsonBodyWithSchema,
  readOptionalPositiveIntegerQueryParam,
  sendRouteError
} from "../../http/route_helpers.js";
import {
  requestIsoTimestampSchema,
  requestNonNegativeIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject
} from "../../http/request_schema.js";
import {
  PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE,
  PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import {
  projectContextFiltersFromUrl,
  type PlatformProjectContextFilters
} from "../../platform/projects/access/project_context_filtering.js";
import {
  requireRoutePermission
} from "../route_auth.js";
import type { RouteProjectAccessMode } from "../access/route_project_access.js";
import type { SimulationWorkerFleetCapacityHandoffService } from "../../platform/simulation/workers/fleet/simulation_worker_fleet_capacity_handoff_service.js";
import type { SimulationWorkerFleetSamplerCoordinationService } from "../../platform/simulation/workers/fleet/simulation_worker_fleet_sampler_coordination_service.js";
import type { SimulationWorkerFleetScalingService } from "../../platform/simulation/workers/fleet/simulation_worker_fleet_scaling_service.js";
import type { SimulationWorkerMetricsService } from "../../platform/simulation/workers/services/simulation_worker_metrics_service.js";
import type { SimulationWorkerOperationsService } from "../../platform/simulation/workers/services/simulation_worker_operations_service.js";
import type { SimulationWorkerTelemetryService } from "../../platform/simulation/workers/services/simulation_worker_telemetry_service.js";

export interface SimulationWorkerObservabilityRouteContext {
  auth?: PlatformAuthService;
  workerMetrics?: SimulationWorkerMetricsService;
  workerTelemetry?: SimulationWorkerTelemetryService;
  workerSamplerCoordination?: SimulationWorkerFleetSamplerCoordinationService;
  workerOperations?: SimulationWorkerOperationsService;
  workerFleetScaling?: SimulationWorkerFleetScalingService;
  workerFleetCapacityHandoffs?: SimulationWorkerFleetCapacityHandoffService;
}

export interface SimulationWorkerProjectAccess {
  accessOptions: PlatformProjectAccessOptions;
  actor?: string;
}

export type SimulationWorkerProjectAccessResolver = (
  request: IncomingMessage,
  url: URL,
  mode: RouteProjectAccessMode
) => Promise<SimulationWorkerProjectAccess>;

const simulationWorkerSamplerCoordinationRequestBodySchema = z.discriminatedUnion("action", [
  requestStrictObject({
    schemaVersion: z.literal(SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION),
    action: z.literal("acquire"),
    intervalMs: z.number().int().min(10_000).max(900_000),
    leaseMs: z.number().int().min(10_000).max(900_000),
    now: requestIsoTimestampSchema,
    ownerId: requestRequiredTextSchema.max(200)
  }).refine((value) => value.intervalMs <= value.leaseMs, "intervalMs must not exceed leaseMs"),
  requestStrictObject({
    schemaVersion: z.literal(SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION),
    action: z.literal("complete"),
    completedAt: requestIsoTimestampSchema,
    failedProjectCount: requestNonNegativeIntegerSchema.max(1_000),
    leaseToken: requestRequiredTextSchema.max(200),
    sampledProjectCount: requestNonNegativeIntegerSchema.max(1_000)
  }),
  requestStrictObject({
    schemaVersion: z.literal(SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION),
    action: z.literal("fail"),
    error: requestRequiredTextSchema.max(500),
    failedAt: requestIsoTimestampSchema,
    leaseToken: requestRequiredTextSchema.max(200)
  })
]);
const simulationWorkerFleetCapacityHandoffRequestBodySchema = requestStrictObject({
  proposalId: requestRequiredTextSchema.max(320)
});

export async function handleSimulationWorkerObservabilityRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: SimulationWorkerObservabilityRouteContext,
  requireProjectAccess: SimulationWorkerProjectAccessResolver
): Promise<boolean> {
  if (url.pathname === SIMULATION_WORKER_METRICS_ROUTE) {
    try {
      if (request.method !== "GET") {
        throw new HttpRouteError("simulation worker metrics require GET", 405);
      }
      const access = await requireProjectAccess(request, url, "read");
      if (!context.workerMetrics) {
        throw publicRouteError("simulation worker metrics are not configured", 501);
      }
      const format = optionalStringParam(url, "format");
      if (format && format !== "openmetrics") {
        throw new HttpRouteError("simulation worker metrics format must be openmetrics", 400);
      }
      const metrics = await context.workerMetrics.metrics({
        scope: { ...projectContextFiltersFromUrl(url), ...access.accessOptions }
      });
      if (format === "openmetrics") sendOpenMetrics(response, simulationWorkerFleetOpenMetrics(metrics));
      else sendJson(response, metrics);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === SIMULATION_WORKER_TELEMETRY_OBSERVATIONS_ROUTE) {
    try {
      if (request.method !== "GET" && request.method !== "POST") {
        throw new HttpRouteError("simulation worker telemetry observations require GET or POST", 405);
      }
      const access = await requireProjectAccess(
        request,
        url,
        request.method === "POST" ? "write" : "read"
      );
      if (request.method === "POST") {
        await requireRoutePermission(
          request,
          context.auth,
          PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE,
          "simulation worker fleet telemetry write permission is required"
        );
      }
      if (!context.workerTelemetry) {
        throw publicRouteError("simulation worker telemetry is not configured", 501);
      }
      const scope = { ...projectContextFiltersFromUrl(url), ...access.accessOptions };
      sendJson(response, request.method === "POST"
        ? await context.workerTelemetry.record({
            idempotencyKey: requiredHeaderText(request, "idempotency-key", "simulation worker telemetry requires Idempotency-Key"),
            scope
          })
        : await context.workerTelemetry.observationHistory({
            limit: readOptionalPositiveIntegerQueryParam(url, "limit"),
            beforeObservedAt: optionalStringParam(url, "beforeObservedAt"),
            beforeObservationId: optionalStringParam(url, "beforeObservationId"),
            scope
          }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_ROUTE) {
    try {
      if (request.method !== "GET" && request.method !== "POST") {
        throw new HttpRouteError("simulation worker fleet sampler coordination requires GET or POST", 405);
      }
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE,
        "simulation worker fleet sampler coordination permission is required"
      );
      await requireProjectAccess(
        request,
        url,
        request.method === "POST" ? "write" : "read"
      );
      if (!context.workerSamplerCoordination) {
        throw publicRouteError("simulation worker fleet sampler coordination is not configured", 501);
      }
      sendJson(response, request.method === "POST"
        ? await context.workerSamplerCoordination.coordinate(await readJsonBodyWithSchema(request, simulationWorkerSamplerCoordinationRequestBodySchema))
        : await context.workerSamplerCoordination.status());
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === SIMULATION_WORKER_TELEMETRY_ALERT_EVENTS_ROUTE) {
    try {
      if (request.method !== "GET") {
        throw new HttpRouteError("simulation worker telemetry alert events require GET", 405);
      }
      const access = await requireProjectAccess(request, url, "read");
      if (!context.workerTelemetry) {
        throw publicRouteError("simulation worker telemetry is not configured", 501);
      }
      sendJson(response, await context.workerTelemetry.alertTransitionHistory({
        limit: readOptionalPositiveIntegerQueryParam(url, "limit"),
        beforeTimestamp: optionalStringParam(url, "beforeTimestamp"),
        beforeEventId: optionalStringParam(url, "beforeEventId"),
        scope: { ...projectContextFiltersFromUrl(url), ...access.accessOptions }
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === SIMULATION_WORKER_OPERATIONS_ROUTE) {
    try {
      if (request.method !== "GET") {
        throw new HttpRouteError("simulation worker operations require GET", 405);
      }
      const access = await requireProjectAccess(request, url, "read");
      if (!context.workerOperations) {
        throw publicRouteError("simulation worker operations are not configured", 501);
      }
      sendJson(response, await context.workerOperations.operations({
        afterWorkerId: optionalStringParam(url, "afterWorkerId"),
        limit: readOptionalPositiveIntegerQueryParam(url, "limit"),
        scope: { ...projectContextFiltersFromUrl(url), ...access.accessOptions }
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === SIMULATION_WORKER_FLEET_SCALING_RECOMMENDATION_ROUTE) {
    try {
      if (request.method !== "GET") {
        throw new HttpRouteError("simulation worker fleet scaling recommendation requires GET", 405);
      }
      const access = await requireProjectAccess(request, url, "read");
      if (!context.workerFleetScaling) {
        throw publicRouteError("simulation worker fleet scaling recommendation is not configured", 501);
      }
      sendJson(response, await context.workerFleetScaling.recommendation({
        scope: { ...projectContextFiltersFromUrl(url), ...access.accessOptions }
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === SIMULATION_WORKER_FLEET_SCALING_EVALUATIONS_ROUTE) {
    try {
      if (request.method !== "GET") {
        throw new HttpRouteError("simulation worker fleet scaling evaluations require GET", 405);
      }
      const access = await requireProjectAccess(request, url, "read");
      if (!context.workerFleetScaling) {
        throw publicRouteError("simulation worker fleet scaling evaluations are not configured", 501);
      }
      sendJson(response, await context.workerFleetScaling.evaluationHistory({
        beforeObservedAt: optionalStringParam(url, "beforeObservedAt"),
        beforeObservationId: optionalStringParam(url, "beforeObservationId"),
        limit: readOptionalPositiveIntegerQueryParam(url, "limit"),
        scope: { ...projectContextFiltersFromUrl(url), ...access.accessOptions }
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === SIMULATION_WORKER_FLEET_SCALING_PROPOSAL_DRAFT_ROUTE) {
    try {
      if (request.method !== "GET") {
        throw new HttpRouteError("simulation worker fleet scaling proposal draft requires GET", 405);
      }
      const access = await requireProjectAccess(request, url, "read");
      if (!context.workerFleetScaling) {
        throw publicRouteError("simulation worker fleet scaling proposal draft is not configured", 501);
      }
      sendJson(response, await context.workerFleetScaling.proposalDraft({
        scope: { ...projectContextFiltersFromUrl(url), ...access.accessOptions }
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === SIMULATION_WORKER_FLEET_CAPACITY_HANDOFF_ROUTE) {
    try {
      if (request.method !== "POST") {
        throw new HttpRouteError("simulation worker fleet capacity handoff requires POST", 405);
      }
      const access = await requireProjectAccess(request, url, "write");
      if (!context.workerFleetCapacityHandoffs) {
        throw publicRouteError("simulation worker fleet capacity handoff is not configured", 501);
      }
      const body = await readJsonBodyWithSchema(request, simulationWorkerFleetCapacityHandoffRequestBodySchema) as SimulationWorkerFleetCapacityHandoffRequest;
      sendJson(response, await context.workerFleetCapacityHandoffs.handoff({
        proposalId: body.proposalId,
        scope: {
          ...projectContextFiltersFromUrl(url),
          ...access.accessOptions,
          ...(access.actor ? { actor: access.actor } : {})
        }
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}

function publicRouteError(message: string, status: number): HttpRouteError & { publicMessage: string } {
  return Object.assign(new HttpRouteError(message, status), { publicMessage: message });
}

function optionalStringParam(url: URL, name: string): string | undefined {
  const value = url.searchParams.get(name);
  return value?.trim() || undefined;
}

function requiredHeaderText(request: IncomingMessage, name: string, message: string): string {
  const value = request.headers[name];
  const header = Array.isArray(value) ? value[0] : value;
  const text = header?.trim();
  if (!text) throw new HttpRouteError(message, 400);
  return text;
}
