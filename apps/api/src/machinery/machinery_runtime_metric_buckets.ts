import type { MachineryRuntimeActionMetric } from "#shared/machinery";
import type {
  PlatformObjectAggregationBucket,
  PlatformObjectAggregationResponse
} from "#shared/objects";

interface MachineryRuntimeStateMetricAccumulator {
  processObjectId: string;
  state: string;
  historicalCount: number;
  currentCount: number;
  historicalDurationMillis: number | null;
  currentDurationMillis: number | null;
}

interface MachineryRuntimeTransitionMetricAccumulator {
  processObjectId: string;
  oldState: string;
  newState: string;
  count: number;
  medianDurationMillis: number | null;
}

export function numericBuckets(buckets: PlatformObjectAggregationBucket[]): Map<string, number> {
  return new Map(buckets.flatMap((bucket) => {
    const key = scalarText(bucket.key);
    const value = finiteMetricValue(bucket.metricValue);
    return key === null || value === null ? [] : [[key, value] as const];
  }));
}

export function mergeStateMetricBuckets(
  metrics: Map<string, MachineryRuntimeStateMetricAccumulator>,
  processObjectId: string,
  buckets: PlatformObjectAggregationBucket[],
  field: "historicalCount" | "historicalDurationMillis",
): void {
  for (const bucket of buckets) {
    const state = scalarText(bucket.key);
    const value = finiteMetricValue(bucket.metricValue);
    if (state === null || value === null) continue;
    const key = stateMetricKey(processObjectId, state);
    const metric = metrics.get(key) ?? {
      processObjectId,
      state,
      historicalCount: 0,
      currentCount: 0,
      historicalDurationMillis: null,
      currentDurationMillis: null,
    };
    metric[field] = value;
    metrics.set(key, metric);
  }
}

export function mergeCurrentDurationBuckets(
  metrics: Map<string, MachineryRuntimeStateMetricAccumulator>,
  processObjectId: string,
  response: PlatformObjectAggregationResponse,
): void {
  const generatedAt = Date.parse(response.generatedAt);
  if (!Number.isFinite(generatedAt)) return;
  for (const bucket of response.buckets) {
    const state = scalarText(bucket.key);
    const enteredAt = typeof bucket.metricValue === "string"
      ? Date.parse(bucket.metricValue)
      : Number.NaN;
    if (state === null || !Number.isFinite(enteredAt)) continue;
    const key = stateMetricKey(processObjectId, state);
    const metric = metrics.get(key) ?? {
      processObjectId,
      state,
      historicalCount: 0,
      currentCount: 0,
      historicalDurationMillis: null,
      currentDurationMillis: null,
    };
    metric.currentDurationMillis = Math.max(0, generatedAt - enteredAt);
    metrics.set(key, metric);
  }
}

export function mergeTransitionMetricBuckets(
  metrics: Map<string, MachineryRuntimeTransitionMetricAccumulator>,
  processObjectId: string,
  buckets: PlatformObjectAggregationBucket[],
  field: "count" | "medianDurationMillis",
): void {
  for (const bucket of buckets) {
    const oldState = scalarText(bucket.key);
    if (oldState === null) continue;
    for (const segment of bucket.segments ?? []) {
      const newState = scalarText(segment.key);
      const value = finiteMetricValue(segment.metricValue);
      if (newState === null || value === null) continue;
      const key = transitionKey(processObjectId, oldState, newState);
      const metric = metrics.get(key) ?? {
        processObjectId,
        oldState,
        newState,
        count: 0,
        medianDurationMillis: null,
      };
      metric[field] = value;
      metrics.set(key, metric);
    }
  }
}

export function mergeActionMetricBuckets(
  metrics: Map<string, MachineryRuntimeActionMetric>,
  processObjectId: string,
  buckets: PlatformObjectAggregationBucket[],
  field: "count" | "medianDurationMillis",
): void {
  for (const bucket of buckets) {
    const actionTypeRid = scalarText(bucket.key);
    const value = finiteMetricValue(bucket.metricValue);
    if (actionTypeRid === null || value === null) continue;
    const key = `${processObjectId}\0${actionTypeRid}`;
    const metric = metrics.get(key) ?? {
      processObjectId,
      actionTypeRid,
      count: 0,
      medianDurationMillis: null,
    };
    metric[field] = value;
    metrics.set(key, metric);
  }
}

export function scalarText(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

export function finiteMetricValue(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

export function stateMetricKey(processObjectId: string, state: string): string {
  return `${processObjectId}\0${state}`;
}

export function transitionKey(processObjectId: string, oldState: string, newState: string): string {
  return `${processObjectId}\0${oldState}\0${newState}`;
}
