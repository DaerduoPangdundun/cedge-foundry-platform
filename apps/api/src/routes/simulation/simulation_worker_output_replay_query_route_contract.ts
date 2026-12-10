import { SIMULATION_WORKER_OUTPUT_REPLAY_GET_ROUTE } from "#shared/simulation";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { matchRoutePath } from "../../http/route_helpers.js";
import type { RouteProjectAccessMode } from "../access/route_project_access.js";

export interface SimulationWorkerOutputReplayQueryRouteContract {
  accessMode: RouteProjectAccessMode;
  area: "simulation";
  kind: "get";
  params: {
    resultId: string;
    runId: string;
  };
  scope: PlatformProjectContextFilters;
}

export function matchSimulationWorkerOutputReplayQueryRoute(
  method: string,
  url: URL
): SimulationWorkerOutputReplayQueryRouteContract | null {
  if (method !== "GET") return null;
  const match = matchRoutePath(url, SIMULATION_WORKER_OUTPUT_REPLAY_GET_ROUTE);
  if (!match) return null;
  return {
    accessMode: "read",
    area: "simulation",
    kind: "get",
    params: {
      resultId: match.resultId,
      runId: match.runId
    },
    scope: projectContextFiltersFromUrl(url)
  };
}
