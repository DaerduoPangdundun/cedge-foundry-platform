import type {
  PlatformObjectAggregationGroupBy,
  PlatformObjectFilterExpression
} from "#shared/objects";
import { useEffect, useMemo, useState } from "react";
import { mapLayerObjectSetFilterExpression } from "../../model/layers/mapLayers";
import type { MapLayerState } from "../../model/shared/mapTypes";
import type {
  MapTimeBinding,
  MapTimeExtent,
  MapTimelineBucket
} from "../../model/time/mapTime";
import {
  aggregateMapObjects
} from "../services/mapService";
import type { MapProjectScope } from "../services/mapObjectRecordService";
import { mapMapRuntimeQueries } from "../services/mapRuntimeQueryScheduler";

const MAP_TIMELINE_TARGET_BUCKETS = 120;
const MAP_TIMELINE_BUCKET_LIMIT = 240;

type MapTimelineAggregationSource = {
  bindingId: string;
  layerId: string;
  objectTypeId: string;
  propertyId: string;
  valueType: "date" | "timestamp";
  color: string;
  filterExpression?: PlatformObjectFilterExpression;
};

export type MapTimelineAggregationState = {
  buckets: MapTimelineBucket[];
  error: string | null;
  loading: boolean;
};

export function useMapTimelineAggregationRuntime(options: {
  bindings: MapTimeBinding[];
  enabled: boolean;
  extent: MapTimeExtent | null;
  layers: MapLayerState[];
  scope: MapProjectScope;
}): MapTimelineAggregationState {
  const sources = useMemo(
    () => mapTimelineAggregationSources(options.bindings, options.layers),
    [options.bindings, options.layers]
  );
  const dependencyKey = JSON.stringify({
    enabled: options.enabled,
    extent: options.extent,
    projectId: options.scope.projectId,
    sources
  });
  const [state, setState] = useState<MapTimelineAggregationState>({
    buckets: [],
    error: null,
    loading: false
  });

  useEffect(() => {
    if (!options.enabled || !options.extent || !sources.length) {
      setState({ buckets: [], error: null, loading: false });
      return;
    }
    const controller = new AbortController();
    let active = true;
    setState((current) => ({ ...current, error: null, loading: true }));
    void mapMapRuntimeQueries(sources, (source) => loadTimelineBuckets(
      source,
      options.extent!,
      options.scope,
      controller.signal
    )).then((buckets) => {
      if (active) setState({ buckets: buckets.flat(), error: null, loading: false });
    }).catch((error: unknown) => {
      if (!active || controller.signal.aborted) return;
      setState({
        buckets: [],
        error: error instanceof Error ? error.message : String(error),
        loading: false
      });
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [dependencyKey, options.enabled, options.extent, options.scope]);

  return state;
}

export function mapTimelineAggregationSources(
  bindings: MapTimeBinding[],
  layers: MapLayerState[]
): MapTimelineAggregationSource[] {
  const layersById = new Map(layers.map((layer) => [layer.id, layer]));
  return bindings.flatMap<MapTimelineAggregationSource>((binding) => {
    if (binding.shape === "track") return [];
    const layer = layersById.get(binding.layerId);
    if (!layer || layer.objectRecordsStatus !== "deferred" || !layer.visible) return [];
    const property = binding.shape === "diamond"
      ? binding.timeProperty
      : binding.startProperty;
    const valueType = property.type.trim().toLowerCase() === "date"
      ? "date"
      : "timestamp";
    const filterExpression = mapLayerObjectSetFilterExpression(layer);
    return [{
      bindingId: binding.id,
      layerId: binding.layerId,
      objectTypeId: binding.objectTypeId,
      propertyId: property.id,
      valueType,
      color: layer.color,
      ...(filterExpression ? { filterExpression } : {})
    }];
  });
}

export function mapTimelineTemporalGrouping(
  propertyId: string,
  valueType: "date" | "timestamp",
  extent: MapTimeExtent
): Extract<PlatformObjectAggregationGroupBy, { kind: "temporal" }> {
  const duration = Math.max(1, extent.end - extent.start);
  const day = 86_400_000;
  if (valueType === "date") {
    if (duration <= 180 * day) return temporalGrouping(propertyId, valueType, "day", bucketSize(duration, day));
    if (duration <= 3 * 365 * day) return temporalGrouping(propertyId, valueType, "week", 1);
    if (duration <= 12 * 365 * day) return temporalGrouping(propertyId, valueType, "month", 1);
    if (duration <= 40 * 365 * day) return temporalGrouping(propertyId, valueType, "quarter", 1);
    return temporalGrouping(propertyId, valueType, "year", 1);
  }
  if (duration <= 2 * 60_000) return temporalGrouping(propertyId, valueType, "second", bucketSize(duration, 1_000));
  if (duration <= 2 * 3_600_000) return temporalGrouping(propertyId, valueType, "minute", bucketSize(duration, 60_000));
  if (duration <= 14 * day) return temporalGrouping(propertyId, valueType, "hour", bucketSize(duration, 3_600_000));
  if (duration <= 180 * day) return temporalGrouping(propertyId, valueType, "day", bucketSize(duration, day));
  if (duration <= 3 * 365 * day) return temporalGrouping(propertyId, valueType, "week", 1);
  if (duration <= 12 * 365 * day) return temporalGrouping(propertyId, valueType, "month", 1);
  if (duration <= 40 * 365 * day) return temporalGrouping(propertyId, valueType, "quarter", 1);
  return temporalGrouping(propertyId, valueType, "year", 1);
}

async function loadTimelineBuckets(
  source: MapTimelineAggregationSource,
  extent: MapTimeExtent,
  scope: MapProjectScope,
  signal: AbortSignal
): Promise<MapTimelineBucket[]> {
  const response = await aggregateMapObjects({
    objectTypeId: source.objectTypeId,
    groupBy: mapTimelineTemporalGrouping(source.propertyId, source.valueType, extent),
    metric: { operation: "count" },
    ...(source.filterExpression ? { filterExpression: source.filterExpression } : {}),
    limit: MAP_TIMELINE_BUCKET_LIMIT
  }, scope, signal);
  return response.buckets.flatMap((bucket, index) => {
    const range = temporalBucketRange(bucket.key);
    if (!range || bucket.objectCount < 1) return [];
    return [{
      id: `${source.bindingId}:bucket:${index}:${range.start}`,
      bindingId: source.bindingId,
      layerId: source.layerId,
      objectTypeId: source.objectTypeId,
      start: range.start,
      end: range.end,
      count: bucket.objectCount,
      color: source.color
    }];
  });
}

function temporalGrouping(
  propertyId: string,
  valueType: "date" | "timestamp",
  unit: Extract<PlatformObjectAggregationGroupBy, { kind: "temporal" }>["unit"],
  size: number
): Extract<PlatformObjectAggregationGroupBy, { kind: "temporal" }> {
  return {
    kind: "temporal",
    propertyId,
    valueType,
    unit,
    ...(size === 1 ? {} : { size })
  };
}

function bucketSize(duration: number, unitMilliseconds: number): number {
  return Math.max(
    1,
    Math.min(10_000, Math.ceil(duration / MAP_TIMELINE_TARGET_BUCKETS / unitMilliseconds))
  );
}

function temporalBucketRange(value: unknown): MapTimeExtent | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.min !== "string" || typeof record.max !== "string") return null;
  const start = Date.parse(record.min);
  const end = Date.parse(record.max);
  return Number.isFinite(start) && Number.isFinite(end) && start < end
    ? { start, end }
    : null;
}
