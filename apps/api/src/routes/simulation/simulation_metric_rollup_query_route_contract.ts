import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { matchRoutePath } from "../../http/route_helpers.js";
import type { RouteProjectAccessMode } from "../access/route_project_access.js";

export const SIMULATION_METRIC_ROLLUP_QUERY_ROUTE = "/api/simulation-runs/:runId/metrics/rollup";

export interface SimulationMetricRollupQueryRouteContract {
  accessMode: RouteProjectAccessMode;
  area: "simulation";
  kind: "rollup";
  params: {
    runId: string;
  };
  scope: PlatformProjectContextFilters;
}

export function matchSimulationMetricRollupQueryRoute(
  method: string,
  url: URL
): SimulationMetricRollupQueryRouteContract | null {
  if (method !== "GET") return null;
  const match = matchRoutePath(url, SIMULATION_METRIC_ROLLUP_QUERY_ROUTE);
  if (!match) return null;
  return {
    accessMode: "read",
    area: "simulation",
    kind: "rollup",
    params: {
      runId: match.runId
    },
    scope: projectContextFiltersFromUrl(url)
  };
}
