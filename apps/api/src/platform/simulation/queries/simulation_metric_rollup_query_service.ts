import type {
  SimulationMetric,
  SimulationMetricRollupAggregation,
  SimulationMetricRollupPoint,
  SimulationMetricRollupQueryRequest,
  SimulationMetricRollupQueryResult,
  SimulationMetricSeriesQueryRequest,
  SimulationMetricSeriesQueryResult,
  SimulationMetricsQuery,
  SimulationProjectScope,
} from "#shared/simulation";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import type { SimulationStore } from "../stores/simulation_store.js";

export const DEFAULT_SIMULATION_METRIC_ROLLUP_SOURCE_LIMIT = 1000;
export const MAX_SIMULATION_METRIC_ROLLUP_SOURCE_LIMIT = 10000;

export interface SimulationMetricRollupQueryServiceOptions {
  metrics: Pick<SimulationStore, "listMetrics">;
}

type InternalSimulationMetricRollupQueryRequest = SimulationMetricRollupQueryRequest & {
  scope?: SimulationProjectScope;
};

type InternalSimulationMetricSeriesQueryRequest = SimulationMetricSeriesQueryRequest & {
  scope?: SimulationProjectScope;
};

export interface SimulationMetricRollupQueryService {
  rollup(request: InternalSimulationMetricRollupQueryRequest): Promise<SimulationMetricRollupQueryResult>;
  series(request: InternalSimulationMetricSeriesQueryRequest): Promise<SimulationMetricSeriesQueryResult>;
}

export function createSimulationMetricRollupQueryService(
  options: SimulationMetricRollupQueryServiceOptions
): SimulationMetricRollupQueryService {
  return {
    async rollup(request) {
      return metricQueryResult(options, "simulation_metric_rollup", request);
    },
    async series(request) {
      return metricQueryResult(options, "simulation_metric_series", request);
    }
  };
}

async function metricQueryResult<TKind extends "simulation_metric_rollup" | "simulation_metric_series">(
  options: SimulationMetricRollupQueryServiceOptions,
  kind: TKind,
  request: InternalSimulationMetricRollupQueryRequest
): Promise<TKind extends "simulation_metric_rollup" ? SimulationMetricRollupQueryResult : SimulationMetricSeriesQueryResult> {
  const operation = kind === "simulation_metric_rollup" ? "simulation metric rollup" : "simulation metric series";
  const normalized = normalizeRequest(request, operation);
  const sourceMetrics = await options.metrics.listMetrics(
    normalized.runId,
    rawMetricQuery(normalized),
    normalized.sourceLimit + 1,
    normalized.scope
  );
  const sourceTruncated = sourceMetrics.length > normalized.sourceLimit;
  const metrics = sourceTruncated ? sourceMetrics.slice(0, normalized.sourceLimit) : sourceMetrics;
  return {
    aggregation: normalized.aggregation,
    bucketSizeTicks: normalized.bucketSizeTicks,
    kind,
    metricKey: normalized.metricKey,
    points: rollupMetrics(metrics, normalized),
    runId: normalized.runId,
    sourceLimit: normalized.sourceLimit,
    sourceMetricCount: metrics.length,
    sourceTruncated
  } as TKind extends "simulation_metric_rollup" ? SimulationMetricRollupQueryResult : SimulationMetricSeriesQueryResult;
}

interface NormalizedRollupRequest extends Required<Pick<
  SimulationMetricRollupQueryRequest,
  "aggregation" | "bucketSizeTicks" | "metricKey" | "runId"
>> {
  fromTick?: number;
  scope?: SimulationProjectScope;
  scopeId?: string;
  scopeType?: string;
  sourceLimit: number;
  toTick?: number;
}

function normalizeRequest(request: InternalSimulationMetricRollupQueryRequest, operation: string): NormalizedRollupRequest {
  const runId = requiredText(request.runId, "runId", operation);
  const metricKey = requiredText(request.metricKey, "metricKey", operation);
  const bucketSizeTicks = positiveInteger(request.bucketSizeTicks, "bucketSizeTicks", operation);
  const sourceLimit = sourceLimitValue(request.limit, operation);
  const fromTick = optionalNonNegativeInteger(request.fromTick, "fromTick", operation);
  const toTick = optionalNonNegativeInteger(request.toTick, "toTick", operation);
  const scopeId = optionalText(request.scopeId);
  const scopeType = optionalText(request.scopeType);
  if (fromTick !== undefined && toTick !== undefined && fromTick > toTick) {
    throw new SimulationServiceError(`${operation} fromTick cannot be greater than toTick`, 400);
  }
  if (scopeId !== undefined && scopeType === undefined) {
    throw new SimulationServiceError(`${operation} scopeType is required when scopeId is provided`, 400);
  }
  return {
    aggregation: aggregationValue(request.aggregation, operation),
    bucketSizeTicks,
    ...(fromTick === undefined ? {} : { fromTick }),
    metricKey,
    runId,
    ...(request.scope ? { scope: request.scope } : {}),
    ...(scopeId === undefined ? {} : { scopeId }),
    ...(scopeType === undefined ? {} : { scopeType }),
    sourceLimit,
    ...(toTick === undefined ? {} : { toTick })
  };
}

function rawMetricQuery(request: NormalizedRollupRequest): SimulationMetricsQuery {
  return {
    fromTick: request.fromTick,
    metricKey: request.metricKey,
    scopeId: request.scopeId,
    scopeType: request.scopeType,
    toTick: request.toTick
  };
}

function rollupMetrics(
  metrics: SimulationMetric[],
  request: NormalizedRollupRequest
): SimulationMetricRollupPoint[] {
  const buckets = new Map<number, SimulationMetric[]>();
  for (const metric of metrics.slice().sort(compareMetricForLatest)) {
    const bucketStartTick = bucketStart(metric.tickIndex, request.bucketSizeTicks);
    const bucket = buckets.get(bucketStartTick) ?? [];
    bucket.push(metric);
    buckets.set(bucketStartTick, bucket);
  }
  return Array.from(buckets.entries())
    .sort(([left], [right]) => left - right)
    .map(([bucketStartTick, bucket]) => rollupBucket(bucketStartTick, bucket, request));
}

function rollupBucket(
  bucketStartTick: number,
  bucket: SimulationMetric[],
  request: NormalizedRollupRequest
): SimulationMetricRollupPoint {
  const values = bucket.map((metric) => metric.metricValue);
  return {
    bucketEndTick: bucketStartTick + request.bucketSizeTicks - 1,
    bucketStartTick,
    count: bucket.length,
    ...(bucket[0]?.scopeId ? { scopeId: bucket[0].scopeId } : {}),
    scopeType: bucket[0]?.scopeType,
    ...(bucket[0]?.unit ? { unit: bucket[0].unit } : {}),
    value: aggregate(values, bucket[bucket.length - 1]!, request.aggregation)
  };
}

function aggregate(
  values: number[],
  latest: SimulationMetric,
  aggregation: SimulationMetricRollupAggregation
): number {
  if (aggregation === "count") return values.length;
  if (aggregation === "latest") return latest.metricValue;
  if (aggregation === "sum" || aggregation === "avg") {
    const sum = values.reduce((total, value) => total + value, 0);
    return aggregation === "sum" ? sum : sum / values.length;
  }
  return aggregation === "min" ? Math.min(...values) : Math.max(...values);
}

function bucketStart(tickIndex: number, bucketSizeTicks: number): number {
  return Math.floor((tickIndex - 1) / bucketSizeTicks) * bucketSizeTicks + 1;
}

function compareMetricForLatest(left: SimulationMetric, right: SimulationMetric): number {
  return left.tickIndex - right.tickIndex
    || left.createdAt.localeCompare(right.createdAt)
    || left.metricId.localeCompare(right.metricId);
}

function aggregationValue(value: SimulationMetricRollupAggregation, operation: string): SimulationMetricRollupAggregation {
  if (["avg", "count", "latest", "max", "min", "sum"].includes(value)) return value;
  throw new SimulationServiceError(`${operation} aggregation is invalid`, 400);
}

function sourceLimitValue(value: number | undefined, operation: string): number {
  if (value === undefined) return DEFAULT_SIMULATION_METRIC_ROLLUP_SOURCE_LIMIT;
  return Math.min(positiveInteger(value, "limit", operation), MAX_SIMULATION_METRIC_ROLLUP_SOURCE_LIMIT);
}

function positiveInteger(value: number, field: string, operation: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new SimulationServiceError(`${operation} ${field} must be a positive integer`, 400);
  }
  return value;
}

function optionalNonNegativeInteger(value: number | undefined, field: string, operation: string): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new SimulationServiceError(`${operation} ${field} must be a non-negative integer`, 400);
  }
  return value;
}

function requiredText(value: string | undefined, field: string, operation: string): string {
  const text = optionalText(value);
  if (!text) {
    throw new SimulationServiceError(`${operation} ${field} is required`, 400);
  }
  return text;
}

function optionalText(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}
