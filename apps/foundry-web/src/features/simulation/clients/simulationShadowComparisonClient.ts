import type { SimulationShadowComparisonResponse } from "#shared/simulation";
import {
  isSimulationShadowComparisonResponse,
  simulationRunShadowComparePath
} from "#shared/simulation";
import { apiPost } from "../../../shared/api";
import type { ScopedSimulationUrl } from "./simulationClientUrl";

export interface SimulationShadowComparisonClientRequest {
  baselineRunId: string;
  comparisonMode: "scenario_delta";
  metricKeys?: string[];
  limit?: number;
}

export class SimulationShadowComparisonClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimulationShadowComparisonClientError";
  }
}

export async function loadSimulationShadowComparison(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  request: SimulationShadowComparisonClientRequest
): Promise<SimulationShadowComparisonResponse> {
  const path = scopedSimulationUrl(simulationShadowComparisonPath(runId));
  const response = await apiPost<SimulationShadowComparisonResponse>(path, request);
  if (!isSimulationShadowComparisonResponse(response)) {
    throw new SimulationShadowComparisonClientError(`simulation shadow comparison client received invalid response: ${path}`);
  }
  return response;
}

export function simulationShadowComparisonPath(runId: string): string {
  return simulationRunShadowComparePath(runId);
}
