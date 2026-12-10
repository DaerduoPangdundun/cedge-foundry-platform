import { SIMULATION_WORKER_JOB_ENQUEUE_ROUTE } from "#shared/simulation";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { HttpRouteError, matchRoutePath } from "../../http/route_helpers.js";
import type { RouteProjectAccessMode } from "../access/route_project_access.js";

export interface SimulationWorkerJobEnqueueRouteContract {
  accessMode: RouteProjectAccessMode;
  area: "simulation";
  params: {
    runId: string;
  };
  scope: PlatformProjectContextFilters;
}

export function matchSimulationWorkerJobEnqueueRoute(
  method: string,
  url: URL
): SimulationWorkerJobEnqueueRouteContract | null {
  const match = matchRoutePath(url, SIMULATION_WORKER_JOB_ENQUEUE_ROUTE);
  if (!match) return null;
  if (method !== "POST") {
    throw new HttpRouteError("simulation worker job enqueue requires POST", 405);
  }
  return {
    accessMode: "write",
    area: "simulation",
    params: {
      runId: match.runId
    },
    scope: projectContextFiltersFromUrl(url)
  };
}
