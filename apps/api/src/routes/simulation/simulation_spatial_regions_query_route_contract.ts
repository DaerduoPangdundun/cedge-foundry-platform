import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { matchRoutePath } from "../../http/route_helpers.js";
import type { RouteProjectAccessMode } from "../access/route_project_access.js";

export const SIMULATION_SPATIAL_REGIONS_QUERY_ROUTE =
  "/api/simulation-runs/:runId/spatial/regions";

export interface SimulationSpatialRegionsQueryRouteContract {
  accessMode: RouteProjectAccessMode;
  area: "simulation";
  kind: "spatial_regions";
  params: {
    runId: string;
  };
  scope: PlatformProjectContextFilters;
}

export function matchSimulationSpatialRegionsQueryRoute(
  method: string,
  url: URL
): SimulationSpatialRegionsQueryRouteContract | null {
  if (method !== "GET") return null;
  const match = matchRoutePath(url, SIMULATION_SPATIAL_REGIONS_QUERY_ROUTE);
  if (!match) return null;
  return {
    accessMode: "read",
    area: "simulation",
    kind: "spatial_regions",
    params: {
      runId: match.runId
    },
    scope: projectContextFiltersFromUrl(url)
  };
}
