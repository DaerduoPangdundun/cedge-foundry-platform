import type {
  PlatformObjectAggregationResponse,
  PlatformObjectFilterExpression
} from "#shared/objects";
import { useEffect, useMemo, useState } from "react";
import { mapWithConcurrency } from "../../../../shared/mapWithConcurrency";
import type {
  MapHistogramBinning,
  MapHistogramFilter,
  MapHistogramRow,
  MapHistogramSection
} from "../../model/histogram/mapHistogram";
import {
  mapHistogramDefaultBinning,
  mapHistogramFilterExpression,
  mapHistogramGrouping,
  mapHistogramSources,
  mapHistogramSectionFromBuckets,
  mapLayerHistogramSelections
} from "../../model/histogram/mapHistogramSystem";
import {
  histogramValueKey,
  mapHistogramRecordVisible,
  mapHistogramTimeSeriesSelection,
  mapSelectionKey
} from "../../model/histogram/mapHistogram";
import { mapLayerScopedFilterExpression } from "../../model/layers/mapLayers";
import type { MapLayerState, MapSelection } from "../../model/shared/mapTypes";
import type { MapTimeExtent } from "../../model/time/mapTime";
import {
  aggregateMapObjects
} from "../services/mapService";
import type { MapProjectScope } from "../services/mapObjectRecordService";

const MAP_HISTOGRAM_LAYER_CONCURRENCY = 3;
const MAP_HISTOGRAM_PROPERTY_CONCURRENCY = 4;

export type MapHistogramRuntimeState = {
  requestKey: string | null;
  sections: MapHistogramSection[];
  loading: boolean;
  error: string | null;
};

export function useMapHistogramRuntime(options: {
  enabled: boolean;
  binningBySection: Record<string, MapHistogramBinning>;
  filters: MapHistogramFilter[];
  layers: MapLayerState[];
  locale: string;
  objectTypePropertyLabel: string;
  objectTypeLabel: (layer: MapLayerState) => string;
  propertyLabel: (layer: MapLayerState, propertyId: string) => string;
  query: string;
  scope: MapProjectScope;
  selections: MapSelection[];
  selectedTime?: number | null;
  timeRange?: MapTimeExtent | null;
  timeSeriesPropertyLabel?: string;
}): MapHistogramRuntimeState {
  const [state, setState] = useState<MapHistogramRuntimeState>({
    requestKey: null,
    sections: [],
    loading: false,
    error: null
  });
  const dependencies = mapHistogramAggregationDependencyKey(options);

  useEffect(() => {
    if (!options.enabled) return;
    const controller = new AbortController();
    let active = true;
    setState((current) => ({
      ...current,
      loading: true,
      error: null,
      requestKey: dependencies
    }));
    void loadMapHistogramSections(options, controller.signal)
      .then((sections) => {
        if (active) setState({ requestKey: dependencies, sections, loading: false, error: null });
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return;
        setState({
          requestKey: dependencies,
          sections: [],
          loading: false,
          error: error instanceof Error ? error.message : String(error)
        });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [dependencies, options.enabled]);

  const sections = useMemo(
    () => projectMapHistogramSelection(state.sections, options.selections),
    [options.selections, state.sections]
  );
  const loading = options.enabled && (state.loading || state.requestKey !== dependencies);
  const projected = sections === state.sections ? state : { ...state, sections };
  return loading === projected.loading ? projected : { ...projected, loading };
}

export function mapHistogramAggregationDependencyKey(
  options: Parameters<typeof useMapHistogramRuntime>[0]
): string {
  return JSON.stringify({
    binningBySection: options.binningBySection,
    filters: options.filters,
    layerRevisions: options.layers.map((layer) => ({
      id: layer.id,
      objectTypeId: layer.objectType.id,
      membershipMode: layer.membershipMode ?? "explicit",
      objectIds: layer.membershipMode === "all"
        ? layer.excludedObjectIds
        : layer.records.map((record) => record.objectId),
      status: layer.status,
      visible: layer.visible
    })),
    locale: options.locale,
    projectId: options.scope.projectId,
    query: options.query,
    selectedTime: options.selectedTime,
    timeRange: options.timeRange
  });
}

export function projectMapHistogramSelection(
  sections: MapHistogramSection[],
  selections: readonly MapSelection[]
): MapHistogramSection[] {
  const selectedKeys = new Set(selections.map(mapSelectionKey));
  let sectionsChanged = false;
  const projected = sections.map((section) => {
    let rowsChanged = false;
    const rows = section.rows.map((row) => {
      let selectedCount = 0;
      for (const selection of row.selections) {
        if (selectedKeys.has(mapSelectionKey(selection))) selectedCount += 1;
      }
      if (selectedCount === row.selectedCount) return row;
      rowsChanged = true;
      return { ...row, selectedCount };
    });
    if (!rowsChanged) return section;
    sectionsChanged = true;
    return { ...section, rows };
  });
  return sectionsChanged ? projected : sections;
}

export async function loadMapHistogramSections(
  options: Parameters<typeof useMapHistogramRuntime>[0],
  signal: AbortSignal
): Promise<MapHistogramSection[]> {
  const normalizedQuery = options.query.trim().toLocaleLowerCase();
  const timeSeriesSelection = mapHistogramTimeSeriesSelection(
    options.selectedTime ?? null,
    options.timeRange ?? null
  );
  const readyLayers = options.layers.filter((layer) => layer.visible && layer.status === "ready");
  const results = await mapWithConcurrency(
    readyLayers,
    MAP_HISTOGRAM_LAYER_CONCURRENCY,
    async (layer) => {
      const histogramFilter = mapHistogramFilterExpression(
        layer.objectType,
        options.filters,
        timeSeriesSelection
      );
      if (histogramFilter === null) return { layer, total: 0, sections: [] };
      const filterExpression = mapLayerScopedFilterExpression(layer, histogramFilter);
      const selections = mapLayerHistogramSelections(layer)
        .filter((selection) => mapSelectionPassesFilters(
          layer,
          selection,
          options.filters,
          timeSeriesSelection
        ));
      const totalResponse = await aggregateCount(
        layer.objectType.id,
        filterExpression,
        options.scope,
        signal
      );
      const propertyRequests = mapHistogramSources(layer).flatMap(
        (source): Array<Parameters<typeof loadPropertySection>[0]> => {
          if (source.timeSeries && !timeSeriesSelection) return [];
          const propertyId = source.propertyId;
          const property = layer.objectType.properties.find((candidate) => candidate.id === propertyId);
          const basePropertyLabel = options.propertyLabel(layer, propertyId);
          const propertyLabel = source.timeSeries && options.timeSeriesPropertyLabel
            ? `${basePropertyLabel} · ${options.timeSeriesPropertyLabel}`
            : basePropertyLabel;
          const objectTypeLabel = options.objectTypeLabel(layer);
          if (
            normalizedQuery
            && !propertyLabel.toLocaleLowerCase().includes(normalizedQuery)
            && !propertyId.toLocaleLowerCase().includes(normalizedQuery)
            && !objectTypeLabel.toLocaleLowerCase().includes(normalizedQuery)
          ) {
            return [];
          }
          const sectionId = `${layer.objectType.id}:${propertyId}${source.timeSeries ? ":time-series" : ""}`;
          const binning = mapHistogramDefaultBinning(
            source.propertyType,
            options.binningBySection[sectionId]
          );
          return [{
            binning,
            filterExpression,
            layer,
            locale: options.locale,
            objectTypeLabel,
            propertyId,
            propertyLabel,
            scope: options.scope,
            selections,
            signal,
            timeSeries: source.timeSeries,
            timeSeriesSelection
          }];
        }
      );
      const propertySections = await mapWithConcurrency(
        propertyRequests,
        MAP_HISTOGRAM_PROPERTY_CONCURRENCY,
        (propertyRequest) => loadPropertySection(propertyRequest)
      );
      return {
        layer,
        total: totalResponse.totalObjects,
        sections: propertySections.filter((section) => section.rows.length)
      };
    }
  );
  const sections = results.flatMap((result) => result.sections);
  if (
    results.some((result) => result.total > 0)
    && (!normalizedQuery
      || options.objectTypePropertyLabel.toLocaleLowerCase().includes(normalizedQuery))
  ) {
    sections.unshift({
      id: "__objectType",
      objectTypeId: "*",
      objectTypeLabel: "",
      propertyId: "__objectType",
      propertyLabel: options.objectTypePropertyLabel,
      rows: results.filter((result) => result.total > 0).map((result) => {
        const valueKey = histogramValueKey(result.layer.objectType.id);
        const selections = mapLayerHistogramSelections(result.layer)
          .filter((selection) => mapSelectionPassesFilters(
            result.layer,
            selection,
            options.filters,
            timeSeriesSelection
          ));
        const row: MapHistogramRow = {
          id: `__objectType:${valueKey}`,
          sectionId: "__objectType",
          objectTypeId: result.layer.objectType.id,
          propertyId: "__objectType",
          propertyLabel: options.objectTypePropertyLabel,
          valueKey,
          valueLabel: options.objectTypeLabel(result.layer),
          sortValue: options.objectTypeLabel(result.layer),
          match: { kind: "exact", valueKey },
          count: result.total,
          selectedCount: 0,
          selections
        };
        return row;
      })
    });
  }
  return sections;
}

async function loadPropertySection(options: {
  binning: MapHistogramBinning;
  filterExpression?: PlatformObjectFilterExpression;
  layer: MapLayerState;
  locale: string;
  objectTypeLabel: string;
  propertyId: string;
  propertyLabel: string;
  scope: MapProjectScope;
  selections: MapSelection[];
  signal: AbortSignal;
  timeSeries: boolean;
  timeSeriesSelection?: NonNullable<Parameters<typeof mapHistogramGrouping>[4]>;
}): Promise<MapHistogramSection> {
  let bounds: { min: number; max: number } | undefined;
  if (options.binning === "equal-size" || options.binning === "logarithmic") {
    const [minimum, maximum] = await Promise.all([
      aggregateScalar(options, "min"),
      aggregateScalar(options, "max")
    ]);
    if (typeof minimum.value === "number" && typeof maximum.value === "number") {
      bounds = { min: minimum.value, max: maximum.value };
    }
  }
  const response = await aggregateMapObjects({
    objectTypeId: options.layer.objectType.id,
    groupBy: mapHistogramGrouping(
      options.layer.objectType,
      options.propertyId,
      options.binning,
      bounds,
      options.timeSeriesSelection
    ),
    metric: { operation: "count" },
    ...(options.filterExpression ? { filterExpression: options.filterExpression } : {}),
    limit: 1_000
  }, options.scope, options.signal);
  return mapHistogramSectionFromBuckets({
    ...options,
    selectedKeys: new Set<string>(),
    buckets: response.buckets
  });
}

function aggregateScalar(
  options: Parameters<typeof loadPropertySection>[0],
  operation: "min" | "max"
): Promise<PlatformObjectAggregationResponse> {
  return aggregateMapObjects({
    objectTypeId: options.layer.objectType.id,
    metric: { operation, propertyId: options.propertyId },
    ...(options.timeSeriesSelection ? {
      metric: { operation, propertyId: options.propertyId, timeSeries: options.timeSeriesSelection }
    } : {}),
    ...(options.filterExpression ? { filterExpression: options.filterExpression } : {})
  }, options.scope, options.signal);
}

function aggregateCount(
  objectTypeId: string,
  filterExpression: PlatformObjectFilterExpression | undefined,
  scope: MapProjectScope,
  signal: AbortSignal
): Promise<PlatformObjectAggregationResponse> {
  return aggregateMapObjects({
    objectTypeId,
    metric: { operation: "count" },
    ...(filterExpression ? { filterExpression } : {})
  }, scope, signal);
}

function mapSelectionPassesFilters(
  layer: MapLayerState,
  selection: MapSelection,
  filters: MapHistogramFilter[],
  timeSeriesSelection?: NonNullable<Parameters<typeof mapHistogramGrouping>[4]>
): boolean {
  return filters.every((filter) => {
    if (filter.propertyId === "__selectedObject") {
      const key = histogramValueKey(`${selection.objectTypeId}:${selection.objectId}`);
      const contains = filter.values.includes(key);
      return filter.mode === "include" ? contains : !contains;
    }
    if (filter.propertyId === "__objectType") {
      const contains = filter.values.includes(histogramValueKey(layer.objectType.id));
      return filter.mode === "include" ? contains : !contains;
    }
    if (filter.objectTypeId !== "*" && filter.objectTypeId !== layer.objectType.id) return true;
    return mapHistogramRecordVisible(
      layer.objectType.id,
      selection.record,
      [filter],
      timeSeriesSelection
    );
  });
}
