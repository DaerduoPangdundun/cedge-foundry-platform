import type {
  SimulationMetricRollupAggregation,
  SimulationMetricSeriesQueryResult
} from "#shared/simulation";
import { isSimulationMetricSeriesQueryResult } from "#shared/simulation";
import { apiGet } from "../../../shared/api";
import {
  setOptionalNumber,
  setOptionalText,
  type ScopedSimulationUrl
} from "./simulationClientUrl";

export interface SimulationMetricSeriesClientQuery {
  aggregation: SimulationMetricRollupAggregation;
  bucketSizeTicks: number;
  fromTick?: number;
  limit?: number;
  metricKey: string;
  scopeId?: string;
  scopeType?: string;
  toTick?: number;
}

export class SimulationMetricSeriesClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimulationMetricSeriesClientError";
  }
}

export async function loadSimulationMetricSeries(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  query: SimulationMetricSeriesClientQuery
): Promise<SimulationMetricSeriesQueryResult> {
  const path = scopedSimulationUrl(simulationMetricSeriesPath(runId, query));
  return metricSeriesResponse(await apiGet<SimulationMetricSeriesQueryResult>(path), path);
}

export function simulationMetricSeriesPath(
  runId: string,
  query: SimulationMetricSeriesClientQuery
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
  return `/api/simulation-runs/${encodeURIComponent(runId)}/metric-series?${params.toString()}`;
}

function metricSeriesResponse(
  response: SimulationMetricSeriesQueryResult,
  path: string
): SimulationMetricSeriesQueryResult {
  if (!isSimulationMetricSeriesQueryResult(response)) {
    throw new SimulationMetricSeriesClientError(`simulation metric series client received invalid response: ${path}`);
  }
  return response;
}
