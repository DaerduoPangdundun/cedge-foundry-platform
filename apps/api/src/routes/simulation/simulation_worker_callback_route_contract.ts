import type { SimulationWorkerCallbackRouteParams } from "../../platform/simulation/workers/process/simulation_worker_callback_contract.js";
import { SIMULATION_WORKER_CALLBACK_ROUTE } from "#shared/simulation";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { HttpRouteError, matchRoutePath } from "../../http/route_helpers.js";
import type { RouteProjectAccessMode } from "../access/route_project_access.js";

export interface SimulationWorkerCallbackRouteContract {
  accessMode: RouteProjectAccessMode;
  area: "simulation";
  params: SimulationWorkerCallbackRouteParams;
  scope: PlatformProjectContextFilters;
}

export function matchSimulationWorkerCallbackRoute(
  method: string,
  url: URL
): SimulationWorkerCallbackRouteContract | null {
  const match = matchRoutePath(url, SIMULATION_WORKER_CALLBACK_ROUTE);
  if (!match) return null;
  if (method !== "POST") {
    throw new HttpRouteError("simulation worker callback requires POST", 405);
  }
  return {
    accessMode: "write",
    area: "simulation",
    params: {
      jobId: match.jobId,
      runId: match.runId,
      tickIndex: match.tickIndex
    },
    scope: projectContextFiltersFromUrl(url)
  };
}

export function simulationWorkerCallbackProjectScope(
  url: URL,
  authEnabled: boolean
): PlatformProjectContextFilters {
  const scope = projectContextFiltersFromUrl(url);
  if (authEnabled && !scope.projectId) {
    throw new HttpRouteError("simulation write access requires projectId", 400);
  }
  return scope;
}
