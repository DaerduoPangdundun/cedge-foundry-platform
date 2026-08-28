import type { SimulationProposalEvidenceResponse } from "#shared/simulation";
import { isSimulationProposalEvidenceResponse } from "#shared/simulation";
import { apiGet } from "../../../shared/api";
import {
  setOptionalNumber,
  setOptionalText,
  type ScopedSimulationUrl
} from "./simulationClientUrl";

export interface SimulationProposalEvidenceClientQuery {
  eventType?: string;
  limit?: number;
  metricKey?: string;
  objectId?: string;
  objectTypeId?: string;
}

export class SimulationProposalEvidenceClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimulationProposalEvidenceClientError";
  }
}

export async function loadSimulationProposalEvidence(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  query: SimulationProposalEvidenceClientQuery = {}
): Promise<SimulationProposalEvidenceResponse> {
  const path = scopedSimulationUrl(simulationProposalEvidencePath(runId, query));
  return proposalEvidenceResponse(await apiGet<SimulationProposalEvidenceResponse>(path), path);
}

export function simulationProposalEvidencePath(
  runId: string,
  query: SimulationProposalEvidenceClientQuery = {}
): string {
  const params = new URLSearchParams();
  setOptionalText(params, "eventType", query.eventType);
  setOptionalText(params, "metricKey", query.metricKey);
  setOptionalText(params, "objectTypeId", query.objectTypeId);
  setOptionalText(params, "objectId", query.objectId);
  setOptionalNumber(params, "limit", query.limit);
  const suffix = params.toString();
  return `/api/simulation-runs/${encodeURIComponent(runId)}/proposal-evidence${suffix ? `?${suffix}` : ""}`;
}

function proposalEvidenceResponse(
  response: SimulationProposalEvidenceResponse,
  path: string
): SimulationProposalEvidenceResponse {
  if (!isSimulationProposalEvidenceResponse(response)) {
    throw new SimulationProposalEvidenceClientError(`simulation proposal evidence client received invalid response: ${path}`);
  }
  return response;
}
