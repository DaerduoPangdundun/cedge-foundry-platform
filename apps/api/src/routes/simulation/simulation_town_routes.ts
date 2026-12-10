import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  SimulationRunCreateRequest,
  SimulationScenarioCreateRequest,
  SimulationTickAdvanceRequest,
  SimulationTownAdvanceResponse,
  SimulationTownBackgroundAdvanceResponse,
  SimulationTownBootstrapRequest,
  SimulationTownDraftPreviewRequest,
  SimulationTownDraftPreviewResponse,
  SimulationTownResidentDetailResponse,
  SimulationTownWorldResponse,
  SimulationWorkerJobEnqueueRequest,
  SimulationWorkerJobEnqueueResponse
} from "#shared/simulation";
import {
  SIMULATION_SCENARIO_ROUTE,
  SIMULATION_SCENARIO_RUNS_ROUTE,
  SIMULATION_SCENARIOS_ROUTE,
  SIMULATION_TOWN_ADVANCE_ROUTE,
  SIMULATION_TOWN_BACKGROUND_ADVANCE_ROUTE,
  SIMULATION_TOWN_BOOTSTRAP_ROUTE,
  SIMULATION_TOWN_DRAFT_PREVIEW_ROUTE,
  SIMULATION_TOWN_RESIDENT_DETAIL_ROUTE,
  SIMULATION_TOWN_RESIDENTS_ROUTE,
  SIMULATION_TOWN_SNAPSHOT_ROUTE,
  SIMULATION_TOWN_STATUS_ROUTE,
  SIMULATION_TOWN_WORLD_ROUTE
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
import type {
  PlatformObjectService,
  PlatformSimulationService,
  SimulationProjectContext
} from "../../core/runtime/services/platform_runtime_object_services.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import {
  projectContextFiltersFromUrl,
  type PlatformProjectContextFilters
} from "../../platform/projects/access/project_context_filtering.js";
import type { RouteProjectAccessMode, RouteProjectAccessResult } from "../access/route_project_access.js";
import { simulationRouteObjectSetAccessRequest as routeObjectSetAccessRequest } from "../capabilities/simulation_source_access.js";
import { bootstrapTownSimulationRun } from "../../platform/simulation/runtime/town_simulation_bootstrap.js";
import {
  loadTownResidentDetail
} from "../../platform/simulation/town/town_resident_detail_service.js";
import { loadTownResidents } from "../../platform/simulation/town/town_residents_service.js";
import { loadTownSnapshot } from "../../platform/simulation/town/town_snapshot_service.js";
import { loadTownStatus } from "../../platform/simulation/town/town_status_service.js";
import type { TownStatusWorkerJobQueries } from "../../platform/simulation/town/town_status_service.js";
import { loadTownWorld, townWorldFromSnapshot } from "../../platform/simulation/town/town_world_service.js";
import {
  materializeTownOntologySimulationDraft,
  type TownOntologySimulationDraft
} from "../../platform/simulation/snapshot-adapters/town_ontology_snapshot_adapter.js";
import {
  simulationRunCreateRequestBodySchema,
  simulationScenarioCreateRequestBodySchema,
  simulationTownBootstrapRequestBodySchema,
  simulationTownDraftPreviewRequestBodySchema,
  simulationTickAdvanceRequestBodySchema,
  simulationWorkerJobEnqueueRequestBodySchema
} from "./simulation_town_request_schemas.js";

interface SimulationTownRouteContext {
  simulation: PlatformSimulationService;
  objects?: Pick<PlatformObjectService, "getSavedObjectSet"> & Partial<Pick<PlatformObjectService, "get" | "query">>;
  workerJobEnqueues?: {
    enqueueNextTickJob(input: {
      actor?: string;
      runId: string;
      scope: SimulationProjectContext;
      body: SimulationWorkerJobEnqueueRequest;
    }): Promise<SimulationWorkerJobEnqueueResponse>;
  };
  workerJobQueries?: TownStatusWorkerJobQueries;
  auth?: PlatformAuthService;
}

export interface SimulationTownRouteDependencies {
  requireProjectAccess: (
    request: IncomingMessage,
    url: URL,
    mode: RouteProjectAccessMode
  ) => Promise<RouteProjectAccessResult>;
}

export async function handleSimulationTownRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: SimulationTownRouteContext,
  dependencies: SimulationTownRouteDependencies
): Promise<boolean> {
  const { simulation } = context;

  if (request.method === "POST" && url.pathname === SIMULATION_TOWN_DRAFT_PREVIEW_ROUTE) {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      const body = await readJsonBodyWithSchema(request, simulationTownDraftPreviewRequestBodySchema) as SimulationTownDraftPreviewRequest & Record<string, unknown>;
      rejectSimulationTownFields(body, "draft preview", ["requireReady", "runId", "scenarioId", "snapshotId"]);
      const savedObjectSetId =
        optionalSimulationTownText(body, "draft preview", "savedObjectSetId") ??
        optionalSimulationTownText(body, "draft preview", "sourceSavedObjectSetId");
      const objectSetAccess = savedObjectSetId
        ? await routeObjectSetAccessRequest(request, url, "use", context)
        : undefined;
      const draft = await materializeTownOntologySimulationDraft({
        objects: context.objects,
        objectSetAccess,
        ontologyVersion: optionalSimulationTownText(body, "draft preview", "ontologyVersion"),
        savedObjectSetId,
        scope: {
          ...projectContextFiltersFromUrl(url),
          ...access.accessOptions
        }
      });
      sendJson(response, townDraftPreviewResponse(draft));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === SIMULATION_TOWN_BOOTSTRAP_ROUTE) {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "write");
      const body = await readJsonBodyWithSchema(request, simulationTownBootstrapRequestBodySchema) as SimulationTownBootstrapRequest & Record<string, unknown>;
      const savedObjectSetId =
        optionalSimulationTownText(body, "bootstrap", "savedObjectSetId") ??
        optionalSimulationTownText(body, "bootstrap", "sourceSavedObjectSetId");
      const objectSetAccess = savedObjectSetId
        ? await routeObjectSetAccessRequest(request, url, "use", context)
        : undefined;
      sendJson(response, await bootstrapTownSimulationRun(context.simulation, {
        actor: access.actor,
        ontologyVersion: optionalSimulationTownText(body, "bootstrap", "ontologyVersion"),
        requireReady: optionalSimulationTownBoolean(body, "bootstrap", "requireReady"),
        scenarioId: optionalSimulationTownText(body, "bootstrap", "scenarioId"),
        runId: optionalSimulationTownText(body, "bootstrap", "runId"),
        objects: context.objects,
        savedObjectSetId,
        snapshotId: optionalSimulationTownText(body, "bootstrap", "snapshotId"),
        scope: {
          ...projectContextFiltersFromUrl(url),
          ...access.accessOptions,
          ...(objectSetAccess ? { objectSetAccess } : {})
        }
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === SIMULATION_SCENARIOS_ROUTE) {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      sendJson(response, await simulation.listScenarios(readPositiveIntegerQueryParam(url, "limit", 50), {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === SIMULATION_SCENARIOS_ROUTE) {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "write");
      const body = await readJsonBodyWithSchema(request, simulationScenarioCreateRequestBodySchema) as SimulationScenarioCreateRequest;
      sendJson(response, await simulation.createScenario({
        ...body,
        createdBy: access.actor
      }, {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const scenarioMatch = matchRoutePath(url, SIMULATION_SCENARIO_ROUTE);
  if (scenarioMatch && request.method === "GET") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      const result = await simulation.getScenario(scenarioMatch.scenarioId, {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions
      });
      if (!result) {
        sendJson(response, { error: "simulation scenario not found" }, 404);
      } else {
        sendJson(response, result);
      }
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const scenarioRunsMatch = matchRoutePath(url, SIMULATION_SCENARIO_RUNS_ROUTE);
  if (scenarioRunsMatch && request.method === "GET") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      sendJson(response, await simulation.listRuns(
        scenarioRunsMatch.scenarioId,
        readPositiveIntegerQueryParam(url, "limit", 50),
        {
          ...projectContextFiltersFromUrl(url),
          ...access.accessOptions
        }
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (scenarioRunsMatch && request.method === "POST") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "write");
      const body = await readJsonBodyWithSchema(request, simulationRunCreateRequestBodySchema) as SimulationRunCreateRequest;
      const runScope = {
        ...projectContextFiltersFromUrl(url),
        ...access.accessOptions,
        objectSetAccess: await routeObjectSetAccessRequest(request, url, "use", context)
      };
      sendJson(response, await simulation.createRun(scenarioRunsMatch.scenarioId, {
        ...body,
        createdBy: access.actor
      }, runScope));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const townSnapshotMatch = matchRoutePath(url, SIMULATION_TOWN_SNAPSHOT_ROUTE);
  if (townSnapshotMatch && request.method === "GET") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      const scope = { ...projectContextFiltersFromUrl(url), ...access.accessOptions };
      const run = await simulation.getRun(townSnapshotMatch.runId, scope);
      if (!run) {
        sendJson(response, { error: "simulation run not found" }, 404);
      } else {
        const townSnapshot = await loadTownSnapshot(simulation, run, scope, {
          residents: { limit: townStatusLimit(url, "residentLimit", 200) },
          status: {
            eventLimit: townStatusLimit(url, "eventLimit", 50),
            metricLimit: townStatusLimit(url, "metricLimit", 200),
            recommendationLimit: townStatusLimit(url, "recommendationLimit", 20),
            stateLimit: townStatusLimit(url, "stateLimit", 200),
            workerJobQueries: context.workerJobQueries
          }
        });
        sendJson(response, { ...townSnapshot, townWorld: townWorldFromSnapshot(townSnapshot) });
      }
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const townWorldMatch = matchRoutePath(url, SIMULATION_TOWN_WORLD_ROUTE);
  if (townWorldMatch && request.method === "GET") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      const scope = { ...projectContextFiltersFromUrl(url), ...access.accessOptions };
      const run = await simulation.getRun(townWorldMatch.runId, scope);
      if (!run) {
        sendJson(response, { error: "simulation run not found" }, 404);
      } else {
        const result: SimulationTownWorldResponse = await loadTownWorld(simulation, run, scope, {
          residents: { limit: townStatusLimit(url, "residentLimit", 200) },
          status: {
            eventLimit: townStatusLimit(url, "eventLimit", 50),
            metricLimit: townStatusLimit(url, "metricLimit", 200),
            recommendationLimit: townStatusLimit(url, "recommendationLimit", 20),
            stateLimit: townStatusLimit(url, "stateLimit", 200),
            workerJobQueries: context.workerJobQueries
          }
        });
        sendJson(response, result);
      }
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const townStatusMatch = matchRoutePath(url, SIMULATION_TOWN_STATUS_ROUTE);
  if (townStatusMatch && request.method === "GET") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      const scope = { ...projectContextFiltersFromUrl(url), ...access.accessOptions };
      const run = await simulation.getRun(townStatusMatch.runId, scope);
      if (!run) {
        sendJson(response, { error: "simulation run not found" }, 404);
      } else {
        sendJson(response, await loadTownStatus(simulation, run, scope, {
          eventLimit: townStatusLimit(url, "eventLimit", 50),
          metricLimit: townStatusLimit(url, "metricLimit", 200),
          recommendationLimit: townStatusLimit(url, "recommendationLimit", 20),
          stateLimit: townStatusLimit(url, "stateLimit", 200),
          workerJobQueries: context.workerJobQueries
        }));
      }
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const townResidentDetailMatch = matchRoutePath(url, SIMULATION_TOWN_RESIDENT_DETAIL_ROUTE);
  if (townResidentDetailMatch && request.method === "GET") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      const scope = { ...projectContextFiltersFromUrl(url), ...access.accessOptions };
      const run = await simulation.getRun(townResidentDetailMatch.runId, scope);
      if (!run) {
        sendJson(response, { error: "simulation run not found" }, 404);
      } else {
        const result: SimulationTownResidentDetailResponse = await loadTownResidentDetail(
          simulation,
          run,
          scope,
          townResidentDetailMatch.residentId,
          {
            eventLimit: townStatusLimit(url, "eventLimit", 20),
            residents: { limit: townStatusLimit(url, "residentLimit", 200) },
            status: {
              eventLimit: townStatusLimit(url, "eventLimit", 50),
              metricLimit: townStatusLimit(url, "metricLimit", 200),
              recommendationLimit: townStatusLimit(url, "recommendationLimit", 20),
              stateLimit: townStatusLimit(url, "stateLimit", 200),
              workerJobQueries: context.workerJobQueries
            }
          }
        );
        sendJson(response, result);
      }
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const townResidentsMatch = matchRoutePath(url, SIMULATION_TOWN_RESIDENTS_ROUTE);
  if (townResidentsMatch && request.method === "GET") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      const scope = { ...projectContextFiltersFromUrl(url), ...access.accessOptions };
      const run = await simulation.getRun(townResidentsMatch.runId, scope);
      if (!run) {
        sendJson(response, { error: "simulation run not found" }, 404);
      } else {
        sendJson(response, await loadTownResidents(simulation, run, scope, {
          limit: townStatusLimit(url, "limit", 200)
        }));
      }
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const townAdvanceMatch = matchRoutePath(url, SIMULATION_TOWN_ADVANCE_ROUTE);
  if (townAdvanceMatch && request.method === "POST") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "write");
      const scope = { ...projectContextFiltersFromUrl(url), ...access.accessOptions };
      const body = await readJsonBodyWithSchema(request, simulationTickAdvanceRequestBodySchema) as SimulationTickAdvanceRequest;
      const tick = await simulation.advanceRunTick(townAdvanceMatch.runId, body, scope);
      const run = await simulation.getRun(tick.run.runId, scope);
      if (!run) throw publicRouteError("simulation run not found after town advance", 500);
      const townSnapshot = await loadTownSnapshot(simulation, run, scope, {
        status: { workerJobQueries: context.workerJobQueries }
      });
      const townWorld = townWorldFromSnapshot(townSnapshot);
      const result: SimulationTownAdvanceResponse = {
        ok: true,
        kind: "simulation_town_advance",
        generatedAt: new Date().toISOString(),
        tick,
        townSnapshot,
        townResidents: townSnapshot.townResidents,
        townStatus: townSnapshot.townStatus,
        townWorld
      };
      sendJson(response, result);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const townBackgroundAdvanceMatch = matchRoutePath(url, SIMULATION_TOWN_BACKGROUND_ADVANCE_ROUTE);
  if (townBackgroundAdvanceMatch && request.method === "POST") {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "write");
      if (!context.workerJobEnqueues) {
        throw publicRouteError("simulation town background advance requires worker job enqueue handler", 501);
      }
      const scope = { ...projectContextFiltersFromUrl(url), ...access.accessOptions };
      const body = normalizeWorkerJobEnqueueBody(await readJsonBodyWithSchema(request, simulationWorkerJobEnqueueRequestBodySchema));
      const job = await context.workerJobEnqueues.enqueueNextTickJob({
        actor: access.actor,
        body,
        runId: townBackgroundAdvanceMatch.runId,
        scope
      });
      const run = await simulation.getRun(townBackgroundAdvanceMatch.runId, scope);
      if (!run) throw publicRouteError("simulation run not found after town background advance enqueue", 500);
      const townSnapshot = await loadTownSnapshot(simulation, run, scope, {
        status: { workerJobQueries: context.workerJobQueries }
      });
      const townWorld = townWorldFromSnapshot(townSnapshot);
      const result: SimulationTownBackgroundAdvanceResponse = {
        ok: true,
        kind: "simulation_town_background_advance",
        generatedAt: new Date().toISOString(),
        job,
        townSnapshot,
        townResidents: townSnapshot.townResidents,
        townStatus: townSnapshot.townStatus,
        townWorld
      };
      sendJson(response, result);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}

function townDraftPreviewResponse(draft: TownOntologySimulationDraft): SimulationTownDraftPreviewResponse {
  return {
    ok: true,
    kind: "simulation_town_draft_preview",
    generatedAt: new Date().toISOString(),
    draft: {
      kind: draft.kind,
      ontologyVersion: draft.ontologyVersion,
      sourceSavedObjectSetId: draft.sourceSavedObjectSetId,
      lineage: draft.lineage,
      mapping: draft.mapping,
      readiness: draft.readiness,
      summary: draft.summary,
      residents: draft.residents.map((resident) => ({
        id: resident.id,
        label: resident.label,
        kind: resident.kind,
        cohortId: resident.cohortId,
        currentRegionId: resident.currentRegionId,
        homeRegionId: resident.homeRegionId,
        identityReadiness: resident.identityReadiness,
        ontologyTypeId: resident.ontologyTypeId
      })),
      resourceNetwork: {
        regions: draft.resourceNetworkScenario.regions.map((region) => ({
          id: region.id,
          label: region.label,
          demandCount: region.demands.length,
          activityCount: region.activities.length,
          resourceIds: Object.keys(region.initialInventory).sort()
        })),
        routes: draft.resourceNetworkScenario.routes.map((route) => ({
          id: route.id,
          fromRegionId: route.fromRegionId,
          toRegionId: route.toRegionId,
          resourceId: route.resourceId,
          capacity: route.capacity
        }))
      }
    }
  };
}

function townStatusLimit(url: URL, name: string, fallback: number): number {
  return readOptionalPositiveIntegerQueryParam(url, name) ?? fallback;
}

function publicRouteError(message: string, status: number): HttpRouteError & { publicMessage: string } {
  return Object.assign(new HttpRouteError(message, status), { publicMessage: message });
}

function normalizeWorkerJobEnqueueBody(body: Record<string, unknown>): SimulationWorkerJobEnqueueRequest {
  return {
    inputHash: optionalBodyText(body, "inputHash"),
    jobId: optionalBodyText(body, "jobId"),
    maxAttempts: optionalBodyPositiveInteger(body, "maxAttempts"),
    rulePackId: optionalBodyText(body, "rulePackId"),
    tickIndex: optionalBodyPositiveInteger(body, "tickIndex")
  };
}

function optionalSimulationTownText(body: Record<string, unknown>, operation: string, field: string): string | undefined {
  const value = body[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new HttpRouteError(`simulation town ${operation} ${field} must be a string`, 400);
  }
  return value.trim() || undefined;
}

function optionalSimulationTownBoolean(body: Record<string, unknown>, operation: string, field: string): boolean | undefined {
  const value = body[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") {
    throw new HttpRouteError(`simulation town ${operation} ${field} must be a boolean`, 400);
  }
  return value;
}

function rejectSimulationTownFields(body: Record<string, unknown>, operation: string, fields: readonly string[]): void {
  for (const field of fields) {
    if (body[field] !== undefined && body[field] !== null) {
      throw new HttpRouteError(`simulation town ${operation} ${field} is not supported`, 400);
    }
  }
}

function optionalBodyText(body: Record<string, unknown>, field: string): string | undefined {
  const value = body[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new HttpRouteError(`simulation worker job enqueue ${field} must be a string`, 400);
  }
  return value.trim() || undefined;
}

function optionalBodyPositiveInteger(body: Record<string, unknown>, field: string): number | undefined {
  const value = body[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new HttpRouteError(`simulation worker job enqueue ${field} must be a positive integer`, 400);
  }
  return value;
}
