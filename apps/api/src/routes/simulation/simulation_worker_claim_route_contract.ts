import { SIMULATION_WORKER_CLAIM_ROUTE } from "#shared/simulation";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { HttpRouteError, matchRoutePath } from "../../http/route_helpers.js";
import type { RouteProjectAccessMode } from "../access/route_project_access.js";

export interface SimulationWorkerClaimRouteContract {
  accessMode: RouteProjectAccessMode;
  area: "simulation";
  scope: PlatformProjectContextFilters;
}

export function matchSimulationWorkerClaimRoute(
  method: string,
  url: URL
): SimulationWorkerClaimRouteContract | null {
  const match = matchRoutePath(url, SIMULATION_WORKER_CLAIM_ROUTE);
  if (!match) return null;
  if (method !== "POST") {
    throw new HttpRouteError("simulation worker claim requires POST", 405);
  }
  return {
    accessMode: "write",
    area: "simulation",
    scope: projectContextFiltersFromUrl(url)
  };
}
