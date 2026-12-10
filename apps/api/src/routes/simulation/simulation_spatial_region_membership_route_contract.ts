import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { matchRoutePath } from "../../http/route_helpers.js";
import type { RouteProjectAccessMode } from "../access/route_project_access.js";

export const SIMULATION_SPATIAL_REGION_MEMBERSHIP_ROUTE =
  "/api/simulation-runs/:runId/spatial/regions/:regionId/members";

export interface SimulationSpatialRegionMembershipRouteContract {
  accessMode: RouteProjectAccessMode;
  area: "simulation";
  kind: "region_membership";
  params: {
    regionId: string;
    runId: string;
  };
  scope: PlatformProjectContextFilters;
}

export function matchSimulationSpatialRegionMembershipRoute(
  method: string,
  url: URL
): SimulationSpatialRegionMembershipRouteContract | null {
  if (method !== "GET") return null;
  const match = matchRoutePath(url, SIMULATION_SPATIAL_REGION_MEMBERSHIP_ROUTE);
  if (!match) return null;
  return {
    accessMode: "read",
    area: "simulation",
    kind: "region_membership",
    params: {
      regionId: match.regionId,
      runId: match.runId
    },
    scope: projectContextFiltersFromUrl(url)
  };
}
