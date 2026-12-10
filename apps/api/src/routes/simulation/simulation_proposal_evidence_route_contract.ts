import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { matchRoutePath } from "../../http/route_helpers.js";
import type { RouteProjectAccessMode } from "../access/route_project_access.js";

export const SIMULATION_PROPOSAL_EVIDENCE_ROUTE = "/api/simulation-runs/:runId/proposal-evidence";

export interface SimulationProposalEvidenceRouteContract {
  accessMode: RouteProjectAccessMode;
  area: "simulation";
  kind: "proposal_evidence";
  params: {
    runId: string;
  };
  scope: PlatformProjectContextFilters;
}

export function matchSimulationProposalEvidenceRoute(
  method: string,
  url: URL
): SimulationProposalEvidenceRouteContract | null {
  if (method !== "GET") return null;
  const match = matchRoutePath(url, SIMULATION_PROPOSAL_EVIDENCE_ROUTE);
  if (!match) return null;
  return {
    accessMode: "read",
    area: "simulation",
    kind: "proposal_evidence",
    params: {
      runId: match.runId
    },
    scope: projectContextFiltersFromUrl(url)
  };
}
