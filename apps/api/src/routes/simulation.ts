import {handleSimulationReadProjection} from "./capabilities/simulation_read_projection.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  SimulationExchangeJobRequest,
  SimulationPreviewExchangeRequest
} from "#shared/simulation";
import {sendSimulationJson as sendJson} from "./capabilities/simulation_public_response.js";
import {
  HttpRouteError,
  readJsonBodyWithSchema,
  readOptionalPositiveIntegerQueryParam,
  sendRouteError
} from "../http/route_helpers.js";
import { requestIdSchema, requestPositiveIntegerSchema, requestRequiredTextSchema, requestStrictObject, requestStringListSchema, requestTextSchema } from "../http/request_schema.js";
import type {
  PlatformObjectService,
  PlatformSimulationService
} from "../core/runtime/platform_runtime_services.js";
import { projectContextFiltersFromUrl } from "../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import {
  requireRouteProjectAccess,
  type RouteProjectAccessMode
} from "./access/route_project_access.js";
import { simulationRouteObjectSetAccessRequest as routeObjectSetAccessRequest } from "./capabilities/simulation_source_access.js";
import {
  bootstrapMaritimePortCallSimulationRun,
  previewMaritimePortCallSimulationRun
} from "../platform/simulation/capabilities/maritime-port-call/maritime_port_call_bootstrap.js";
import type { MaritimePortCallScenarioPerturbations } from "../platform/simulation/capabilities/maritime-port-call/maritime_port_call_ontology_materializer.js";
import {
  SimulationPreviewExchangeDispatcher
} from "../platform/simulation/services/simulation_preview_exchange_dispatcher.js";
import {
  createMaritimePortCallPreviewExchangeAdapter
} from "../platform/simulation/capabilities/maritime-port-call/maritime_port_call_exchange_adapter.js";
import {
  createOrRestoreSimulationExchangeJob,
  createOrRestoreSimulationExchangeRun
} from "../platform/simulation/services/simulation_exchange_run_service.js";
import type { SimulationWorkerOperationsService } from "../platform/simulation/workers/services/simulation_worker_operations_service.js";
import type { SimulationWorkerMetricsService } from "../platform/simulation/workers/services/simulation_worker_metrics_service.js";
import type { SimulationWorkerTelemetryService } from "../platform/simulation/workers/services/simulation_worker_telemetry_service.js";

const simulationExchangeBindingSchema = requestStrictObject({
  schemaVersion: z.literal("platform.simulation-profile-binding/v1"),
  profileId: requestIdSchema,
  profileVersion: requestRequiredTextSchema,
  manifestDigest: requestRequiredTextSchema,
  inputSchemaVersion: requestRequiredTextSchema,
  acceptedProjectionSchemaVersions: requestStringListSchema,
  actionTypeIds: requestStringListSchema
});

const simulationPreviewExchangeRequestSchema = requestStrictObject({
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  schemaVersion: z.literal("platform.simulation-preview-exchange/v1"),
  simulationBinding: simulationExchangeBindingSchema,
  exchangeId: requestIdSchema,
  scenarioId: requestIdSchema.optional(),
  runId: requestIdSchema.optional(),
  snapshotId: requestIdSchema.optional(),
  source: requestStrictObject({
    kind: z.literal("saved_object_set"),
    savedObjectSetId: requestIdSchema,
    selectedObjects: z.array(requestStrictObject({
      objectTypeId: requestIdSchema,
      objectId: requestIdSchema
    })).max(100_000)
  }),
  scenario: requestStrictObject({
    scenarioSetId: requestIdSchema,
    profileId: requestIdSchema,
    inputSchemaVersion: requestRequiredTextSchema,
    horizonMinutes: requestPositiveIntegerSchema,
    deterministicSeed: requestRequiredTextSchema,
    assumptions: z.record(z.string(), z.json()),
    objectiveIds: requestStringListSchema
  }),
  governance: requestStrictObject({
    mode: z.enum(["preview", "shadow"]),
    externalWrites: z.literal(false)
  })
});

const simulationExchangeJobRequestSchema = requestStrictObject({
  schemaVersion: z.literal("platform.simulation-exchange-job/v1"),
  exchange: simulationPreviewExchangeRequestSchema,
  execution: requestStrictObject({
    jobId: requestIdSchema.optional(),
    maxAttempts: requestPositiveIntegerSchema.max(100).optional()
  }).optional()
});

const maritimeSimulationBootstrapRequestSchema = requestStrictObject({
  portCallId: requestIdSchema,
  savedObjectSetId: requestIdSchema,
  perturbations: z.record(z.string(), z.json()),
  ontologyBindings: z.record(z.string(), z.json()).optional(),
  simulationBinding: z.record(z.string(), z.json()).optional(),
  evidenceBindings: z.json().optional(),
  scenarioName: requestTextSchema.optional(),
  scenarioDescription: requestTextSchema.optional(),
  scenarioId: requestIdSchema.optional(),
  runId: requestIdSchema.optional(),
  snapshotId: requestIdSchema.optional()
});
import type { SimulationWorkerFleetSamplerCoordinationService } from "../platform/simulation/workers/fleet/simulation_worker_fleet_sampler_coordination_service.js";
import type { SimulationWorkerFleetScalingService } from "../platform/simulation/workers/fleet/simulation_worker_fleet_scaling_service.js";
import type { SimulationWorkerFleetCapacityHandoffService } from "../platform/simulation/workers/fleet/simulation_worker_fleet_capacity_handoff_service.js";
import { matchSimulationProposalEvidenceRoute } from "./simulation/simulation_proposal_evidence_route_contract.js";
import { matchSimulationSpatialRegionMembershipRoute } from "./simulation/simulation_spatial_region_membership_route_contract.js";
import { matchSimulationSpatialRegionsQueryRoute } from "./simulation/simulation_spatial_regions_query_route_contract.js";
import { handleSimulationRunRoutes } from "./simulation/simulation_run_routes.js";
import { handleSimulationWorkerObservabilityRoutes } from "./simulation/simulation_worker_observability_routes.js";
import {
  handleSimulationWorkerLifecycleRoutes,
  type SimulationWorkerLifecycleRouteContext
} from "./simulation/simulation_worker_lifecycle_routes.js";
import { handleSimulationTownRoutes } from "./simulation/simulation_town_routes.js";

export type {
  SimulationWorkerCallbackRouteService,
  SimulationWorkerClaimRouteService,
  SimulationWorkerJobEnqueueRouteService,
  SimulationWorkerJobQueryRouteService,
  SimulationWorkerOutputReplayQueryRouteService,
  SimulationWorkerResultQueryRouteService
} from "./simulation/simulation_worker_lifecycle_routes.js";

interface SimulationRouteContext extends SimulationWorkerLifecycleRouteContext {
  simulation: PlatformSimulationService;
  objects?: Pick<PlatformObjectService, "getSavedObjectSet"> & Partial<Pick<PlatformObjectService, "get" | "query">>;
  workerOperations?: SimulationWorkerOperationsService;
  workerMetrics?: SimulationWorkerMetricsService;
  workerTelemetry?: SimulationWorkerTelemetryService;
  workerSamplerCoordination?: SimulationWorkerFleetSamplerCoordinationService;
  workerFleetScaling?: SimulationWorkerFleetScalingService;
  workerFleetCapacityHandoffs?: SimulationWorkerFleetCapacityHandoffService;
  projects?: PlatformProjectService;
}

function platformCoreSimulationExchangeDispatcher(): SimulationPreviewExchangeDispatcher {
  return new SimulationPreviewExchangeDispatcher([
    createMaritimePortCallPreviewExchangeAdapter()
  ]);
}

export async function handleSimulationRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: SimulationRouteContext
): Promise<boolean> {
  if (
    !url.pathname.startsWith("/api/simulations")
    && !url.pathname.startsWith("/api/simulation-runs")
    && !url.pathname.startsWith("/api/simulation-workers")
  ) {
    return false;
  }

  if (await handleSimulationReadProjection(request, response, url, context)) return true;

  if (request.method === "GET" && url.pathname === "/api/simulations/capabilities") {
    sendJson(response, context.simulation.capabilities());
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/simulations/exchanges/preview") {
    try {
      await requireSimulationProjectAccess(request, url, context, "read");
      const objects = context.objects;
      if (!objects?.getSavedObjectSet) throw new HttpRouteError("simulation exchange preview requires the platform object service", 501);
      const body = await readJsonBodyWithSchema(request, simulationPreviewExchangeRequestSchema) as unknown as SimulationPreviewExchangeRequest;
      try {
        const access = await routeObjectSetAccessRequest(request, url, "use", context);
        const exchange = await platformCoreSimulationExchangeDispatcher().preview({ request: body, objects, access });
        sendJson(response, exchange);
      } catch (error) {
        throw new HttpRouteError(error instanceof Error ? error.message : "invalid simulation exchange", 400);
      }
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/simulations/exchanges/runs") {
    try {
      const projectAccess = await requireSimulationProjectAccess(request, url, context, "write");
      const objects = context.objects;
      if (!objects?.getSavedObjectSet) throw new HttpRouteError("simulation exchange run requires the platform object service", 501);
      const body = await readJsonBodyWithSchema(request, simulationPreviewExchangeRequestSchema) as unknown as SimulationPreviewExchangeRequest;
      const objectSetAccess = await routeObjectSetAccessRequest(request, url, "use", context);
      try {
        sendJson(response, await createOrRestoreSimulationExchangeRun({
          request: body,
          dispatcher: platformCoreSimulationExchangeDispatcher(),
          simulation: context.simulation,
          objects,
          objectSetAccess,
          actor: projectAccess.actor,
          scope: {
            ...projectContextFiltersFromUrl(url),
            ...projectAccess.accessOptions
          }
        }));
      } catch (error) {
        throw new HttpRouteError(error instanceof Error ? error.message : "invalid Simulation exchange run", 400);
      }
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/simulations/exchanges/jobs") {
    try {
      const projectAccess = await requireSimulationProjectAccess(request, url, context, "write");
      const objects = context.objects;
      if (!objects?.getSavedObjectSet) throw new HttpRouteError("simulation exchange job requires the platform object service", 501);
      if (!context.workerJobEnqueues) throw new HttpRouteError("simulation exchange job requires the durable worker queue", 501);
      const body = await readJsonBodyWithSchema(request, simulationExchangeJobRequestSchema) as unknown as SimulationExchangeJobRequest;
      const objectSetAccess = await routeObjectSetAccessRequest(request, url, "use", context);
      try {
        sendJson(response, await createOrRestoreSimulationExchangeJob({
          request: body,
          dispatcher: platformCoreSimulationExchangeDispatcher(),
          simulation: context.simulation,
          objects,
          objectSetAccess,
          actor: projectAccess.actor,
          scope: {
            ...projectContextFiltersFromUrl(url),
            ...projectAccess.accessOptions
          },
          enqueue: context.workerJobEnqueues
        }));
      } catch (error) {
        throw new HttpRouteError(error instanceof Error ? error.message : "invalid Simulation exchange job", 400);
      }
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const maritimeBootstrapRoute = url.pathname === "/api/simulations/maritime/port-call-bootstrap";
  const maritimeBootstrapPreviewRoute = url.pathname === "/api/simulations/maritime/port-call-bootstrap/preview";
  if (request.method === "POST" && (maritimeBootstrapRoute || maritimeBootstrapPreviewRoute)) {
    try {
      const access = await requireSimulationProjectAccess(request, url, context, maritimeBootstrapPreviewRoute ? "read" : "write");
      const objects = context.objects;
      if (!objects?.query || !objects.getSavedObjectSet || !objects.get) {
        throw publicRouteError("maritime simulation bootstrap requires the platform object service", 501);
      }
      const objectReader = {
        query: objects.query,
        get: objects.get,
        getSavedObjectSet: objects.getSavedObjectSet
      };
      const body = await readJsonBodyWithSchema(request, maritimeSimulationBootstrapRequestSchema);
      const perturbations = body.perturbations;
      if (!perturbations || typeof perturbations !== "object" || Array.isArray(perturbations)) {
        throw new HttpRouteError("maritime simulation bootstrap perturbations are required", 400);
      }
      const objectSetAccess = await routeObjectSetAccessRequest(request, url, "use", context);
      const ontologyBindings = requiredSimulationMaritimeObject(body, "ontologyBindings");
      const simulationBinding = requiredSimulationMaritimeObject(body, "simulationBinding");
      const bootstrapRequest = {
        actor: access.actor,
        objects: objectReader,
        objectSetAccess,
        portCallId: requiredSimulationMaritimeText(body, "portCallId"),
        savedObjectSetId: requiredSimulationMaritimeText(body, "savedObjectSetId"),
        perturbations: perturbations as unknown as MaritimePortCallScenarioPerturbations,
        ontologyBindings,
        simulationBinding,
        evidenceBindings: body.evidenceBindings,
        scenarioName: optionalSimulationMaritimeText(body, "scenarioName"),
        scenarioDescription: optionalSimulationMaritimeText(body, "scenarioDescription"),
        scenarioId: optionalSimulationMaritimeText(body, "scenarioId"),
        runId: optionalSimulationMaritimeText(body, "runId"),
        snapshotId: optionalSimulationMaritimeText(body, "snapshotId"),
        scope: {
          ...projectContextFiltersFromUrl(url),
          ...access.accessOptions
        }
      };
      sendJson(response, maritimeBootstrapPreviewRoute
        ? await previewMaritimePortCallSimulationRun(context.simulation, bootstrapRequest)
        : await bootstrapMaritimePortCallSimulationRun(context.simulation, bootstrapRequest));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (await handleSimulationTownRoutes(request, response, url, context, {
    requireProjectAccess: (accessRequest, accessUrl, mode) =>
      requireSimulationProjectAccess(accessRequest, accessUrl, context, mode)
  })) return true;

  if (await handleSimulationWorkerObservabilityRoutes(
    request,
    response,
    url,
    context,
    (accessRequest, accessUrl, mode) => requireSimulationProjectAccess(accessRequest, accessUrl, context, mode)
  )) return true;

  if (await handleSimulationWorkerLifecycleRoutes(request, response, url, context, {
    requireProjectAccess: (accessRequest, accessUrl, mode) =>
      requireSimulationProjectAccess(accessRequest, accessUrl, context, mode)
  })) return true;

  if (await handleSimulationRunRoutes(request, response, url, context, {
    requireProjectAccess: (accessRequest, accessUrl, mode) =>
      requireSimulationProjectAccess(accessRequest, accessUrl, context, mode)
  })) return true;

  let spatialRegionsMatch: ReturnType<typeof matchSimulationSpatialRegionsQueryRoute> | null = null;
  try {
    spatialRegionsMatch = matchSimulationSpatialRegionsQueryRoute(request.method ?? "", url);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
  if (spatialRegionsMatch) {
    try {
      const access = await requireSimulationProjectAccess(request, url, context, "read");
      sendJson(response, await context.simulation.spatialRegions({
        limit: readOptionalPositiveIntegerQueryParam(url, "limit"),
        objectTypeId: optionalStringParam(url, "objectTypeId"),
        runId: spatialRegionsMatch.params.runId
      }, {
        ...spatialRegionsMatch.scope,
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  let spatialRegionMembershipMatch: ReturnType<typeof matchSimulationSpatialRegionMembershipRoute> | null = null;
  try {
    spatialRegionMembershipMatch = matchSimulationSpatialRegionMembershipRoute(request.method ?? "", url);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
  if (spatialRegionMembershipMatch) {
    try {
      const access = await requireSimulationProjectAccess(request, url, context, "read");
      sendJson(response, await context.simulation.spatialRegionMembership({
        limit: readOptionalPositiveIntegerQueryParam(url, "limit"),
        objectTypeId: optionalStringParam(url, "objectTypeId"),
        regionId: spatialRegionMembershipMatch.params.regionId,
        runId: spatialRegionMembershipMatch.params.runId
      }, {
        ...spatialRegionMembershipMatch.scope,
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  let proposalEvidenceMatch: ReturnType<typeof matchSimulationProposalEvidenceRoute> | null = null;
  try {
    proposalEvidenceMatch = matchSimulationProposalEvidenceRoute(request.method ?? "", url);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
  if (proposalEvidenceMatch) {
    try {
      const access = await requireSimulationProjectAccess(request, url, context, "read");
      sendJson(response, await context.simulation.proposalEvidence({
        eventType: optionalStringParam(url, "eventType"),
        limit: readOptionalPositiveIntegerQueryParam(url, "limit"),
        metricKey: optionalStringParam(url, "metricKey"),
        objectId: optionalStringParam(url, "objectId"),
        objectTypeId: optionalStringParam(url, "objectTypeId"),
        runId: proposalEvidenceMatch.params.runId
      }, {
        ...proposalEvidenceMatch.scope,
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  sendJson(response, { error: "simulation endpoint not found" }, 404);
  return true;
}

function publicRouteError(message: string, status: number): HttpRouteError & { publicMessage: string } {
  return Object.assign(new HttpRouteError(message, status), { publicMessage: message });
}

async function requireSimulationProjectAccess(
  request: IncomingMessage,
  url: URL,
  context: SimulationRouteContext,
  mode: RouteProjectAccessMode
) {
  const scope = projectContextFiltersFromUrl(url);
  if (context.auth && !scope.projectId) {
    throw new HttpRouteError(`simulation ${mode} access requires projectId`, 400);
  }
  return requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    mode,
    area: "simulation"
  });
}

function optionalStringParam(url: URL, name: string): string | undefined {
  const value = url.searchParams.get(name);
  return value?.trim() || undefined;
}

function optionalSimulationMaritimeText(body: Record<string, unknown>, field: string): string | undefined {
  const value = body[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new HttpRouteError(`maritime simulation bootstrap ${field} must be a string`, 400);
  }
  return value.trim() || undefined;
}

function requiredSimulationMaritimeText(body: Record<string, unknown>, field: string): string {
  const value = optionalSimulationMaritimeText(body, field);
  if (!value) throw new HttpRouteError(`maritime simulation bootstrap ${field} is required`, 400);
  return value;
}

function requiredSimulationMaritimeObject(body: Record<string, unknown>, field: string): Record<string, unknown> {
  const value = body[field];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpRouteError(`maritime simulation bootstrap ${field} is required and must be an object`, 400);
  }
  return value as Record<string, unknown>;
}
