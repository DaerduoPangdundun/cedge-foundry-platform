import type {
  SimulationMetricRollupAggregation,
  SimulationMetricRollupQueryResult
} from "#shared/simulation";
import { isSimulationMetricRollupQueryResult } from "#shared/simulation";
import { apiGet } from "../../../shared/api";
import {
  setOptionalNumber,
  setOptionalText,
  type ScopedSimulationUrl
} from "./simulationClientUrl";

export interface SimulationMetricRollupClientQuery {
  aggregation: SimulationMetricRollupAggregation;
  bucketSizeTicks: number;
  fromTick?: number;
  limit?: number;
  metricKey: string;
  scopeId?: string;
  scopeType?: string;
  toTick?: number;
}

export class SimulationMetricRollupClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimulationMetricRollupClientError";
  }
}

export async function loadSimulationMetricRollup(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  query: SimulationMetricRollupClientQuery
): Promise<SimulationMetricRollupQueryResult> {
  const path = scopedSimulationUrl(simulationMetricRollupPath(runId, query));
  return metricRollupResponse(await apiGet<SimulationMetricRollupQueryResult>(path), path);
}

export function simulationMetricRollupPath(
  runId: string,
  query: SimulationMetricRollupClientQuery
): string {
  const params = new URLSearchParams();
  params.set("metricKey", query.metricKey);
  params.set("aggregation", query.aggregation);
  params.set("bucketSizeTicks", String(query.bucketSizeTicks));
  setOptionalNumber(params, "fromTick", query.fromTick);
  setOptionalNumber(params, "toTick", query.toTick);
  setOptionalNumber(params, "limit", query.limit);
  setOptionalText(params, "scopeType", query.scopeType);
  setOptionalText(params, "scopeId", query.scopeId);
  return `/api/simulation-runs/${encodeURIComponent(runId)}/metrics/rollup?${params.toString()}`;
}

function metricRollupResponse(
  response: SimulationMetricRollupQueryResult,
  path: string
): SimulationMetricRollupQueryResult {
  if (!isSimulationMetricRollupQueryResult(response)) {
    throw new SimulationMetricRollupClientError(`simulation metric rollup client received invalid response: ${path}`);
  }
  return response;
}
