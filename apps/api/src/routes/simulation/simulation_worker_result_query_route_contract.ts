import {
  SIMULATION_WORKER_RESULT_GET_ROUTE,
  SIMULATION_WORKER_RESULT_LIST_FOR_JOB_ROUTE,
  SIMULATION_WORKER_RESULT_LIST_FOR_TICK_ROUTE
} from "#shared/simulation";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { matchRoutePath } from "../../http/route_helpers.js";
import type { RouteProjectAccessMode } from "../access/route_project_access.js";

export type SimulationWorkerResultQueryRouteKind = "list_job" | "list_tick" | "get";

export interface SimulationWorkerResultQueryRouteContract {
  accessMode: RouteProjectAccessMode;
  area: "simulation";
  kind: SimulationWorkerResultQueryRouteKind;
  params: {
    jobId?: string;
    resultId?: string;
    runId: string;
    tickIndex?: number;
  };
  scope: PlatformProjectContextFilters;
}

export function matchSimulationWorkerResultQueryRoute(
  method: string,
  url: URL
): SimulationWorkerResultQueryRouteContract | null {
  if (method !== "GET") return null;

  const getMatch = matchRoutePath(url, SIMULATION_WORKER_RESULT_GET_ROUTE);
  if (getMatch) return resultRoute(url, "get", getMatch.runId, { resultId: getMatch.resultId });

  const listForJobMatch = matchRoutePath(url, SIMULATION_WORKER_RESULT_LIST_FOR_JOB_ROUTE);
  if (listForJobMatch) {
    return resultRoute(url, "list_job", listForJobMatch.runId, { jobId: listForJobMatch.jobId });
  }

  const listForTickMatch = matchRoutePath(url, SIMULATION_WORKER_RESULT_LIST_FOR_TICK_ROUTE);
  if (listForTickMatch) {
    return resultRoute(url, "list_tick", listForTickMatch.runId, {
      tickIndex: routeTickIndex(listForTickMatch.tickIndex)
    });
  }

  return null;
}

function resultRoute(
  url: URL,
  kind: SimulationWorkerResultQueryRouteKind,
  runId: string,
  params: { jobId?: string; resultId?: string; tickIndex?: number }
): SimulationWorkerResultQueryRouteContract {
  return {
    accessMode: "read",
    area: "simulation",
    kind,
    params: {
      ...params,
      runId
    },
    scope: projectContextFiltersFromUrl(url)
  };
}

function routeTickIndex(value: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    return Number.NaN;
  }
  return parsed;
}
