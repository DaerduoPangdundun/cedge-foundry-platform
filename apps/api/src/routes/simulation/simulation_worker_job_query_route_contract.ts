import {
  SIMULATION_WORKER_JOB_GET_ROUTE,
  SIMULATION_WORKER_JOB_LIST_ROUTE
} from "#shared/simulation";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { matchRoutePath } from "../../http/route_helpers.js";
import type { RouteProjectAccessMode } from "../access/route_project_access.js";

export type SimulationWorkerJobQueryRouteKind = "list" | "get";

export interface SimulationWorkerJobQueryRouteContract {
  accessMode: RouteProjectAccessMode;
  area: "simulation";
  kind: SimulationWorkerJobQueryRouteKind;
  params: {
    jobId?: string;
    runId: string;
  };
  scope: PlatformProjectContextFilters;
}

export function matchSimulationWorkerJobQueryRoute(
  method: string,
  url: URL
): SimulationWorkerJobQueryRouteContract | null {
  if (method !== "GET") return null;

  const getMatch = matchRoutePath(url, SIMULATION_WORKER_JOB_GET_ROUTE);
  if (getMatch) return queryRoute(url, "get", getMatch.runId, getMatch.jobId);

  const listMatch = matchRoutePath(url, SIMULATION_WORKER_JOB_LIST_ROUTE);
  if (listMatch) return queryRoute(url, "list", listMatch.runId);

  return null;
}

function queryRoute(
  url: URL,
  kind: SimulationWorkerJobQueryRouteKind,
  runId: string,
  jobId?: string
): SimulationWorkerJobQueryRouteContract {
  return {
    accessMode: "read",
    area: "simulation",
    kind,
    params: {
      ...(jobId ? { jobId } : {}),
      runId
    },
    scope: projectContextFiltersFromUrl(url)
  };
}
