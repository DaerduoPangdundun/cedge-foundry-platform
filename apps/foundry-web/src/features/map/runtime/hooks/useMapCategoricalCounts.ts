import { useEffect, useMemo, useState } from "react";
import type { PlatformObjectFilterExpression } from "#shared/objects";
import { mapLayerObjectSetFilterExpression } from "../../model/layers/mapLayers";
import { resolvedMapLayerStyle } from "../../model/layers/mapLayerStyle";
import type { MapLayerState } from "../../model/shared/mapTypes";
import {
  loadMapCategoricalPropertyCounts
} from "../services/mapService";
import type { MapProjectScope } from "../services/mapObjectRecordService";
import { settleMapRuntimeQueries } from "../services/mapRuntimeQueryScheduler";

export type MapCategoricalCountSource = {
  layerId: string;
  objectTypeId: string;
  propertyId: string;
  filterExpression?: PlatformObjectFilterExpression;
};

export type MapCategoricalCountsState = {
  countsByLayerId: Readonly<
    Record<string, Readonly<Record<string, number>>>
  >;
  error: string | null;
  loading: boolean;
};

export function mapCategoricalCountSources(
  layers: readonly MapLayerState[]
): MapCategoricalCountSource[] {
  return layers.flatMap((layer) => {
    if (layer.status !== "ready") return [];
    const color = resolvedMapLayerStyle(layer.style).color;
    if (color.mode !== "categorical" || color.valueSource.type !== "property") {
      return [];
    }
    const filterExpression = mapLayerObjectSetFilterExpression(layer);
    return [{
          layerId: layer.id,
          objectTypeId: layer.objectType.id,
          propertyId: color.valueSource.propertyId,
          ...(filterExpression ? { filterExpression } : {})
        }];
  });
}

export function useMapCategoricalCounts(
  layers: readonly MapLayerState[],
  scope: MapProjectScope
): MapCategoricalCountsState {
  const sources = useMemo(() => mapCategoricalCountSources(layers), [layers]);
  const sourcesKey = JSON.stringify({ projectId: scope.projectId, sources });
  const [state, setState] = useState<MapCategoricalCountsState>({
    countsByLayerId: {},
    error: null,
    loading: false
  });

  useEffect(() => {
    if (!sources.length) {
      setState({ countsByLayerId: {}, error: null, loading: false });
      return;
    }
    const controller = new AbortController();
    let active = true;
    setState((current) => ({ ...current, error: null, loading: true }));
    const requestSources = [...new Map(sources.map((source) => [
      categoricalCountRequestKey(source),
      source
    ])).values()];
    void settleMapRuntimeQueries(requestSources, async (source) => ({
      requestKey: categoricalCountRequestKey(source),
      counts: await loadMapCategoricalPropertyCounts(
          source.objectTypeId,
          source.propertyId,
          scope,
          source.filterExpression,
          controller.signal
      )
    })).then((settled) => {
      if (!active) return;
      const resolved = settled.flatMap((result) => (
        result.status === "fulfilled" ? [result.value] : []
      ));
      const countsByRequestKey = new Map(resolved.map(({ counts, requestKey }) => (
        [requestKey, counts] as const
      )));
      setState({
        countsByLayerId: Object.fromEntries(
          sources.flatMap((source) => {
            const counts = countsByRequestKey.get(categoricalCountRequestKey(source));
            return counts ? [[source.layerId, counts]] : [];
          })
        ),
        error: joinRejectedErrors(settled),
        loading: false
      });
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [sourcesKey]);

  return state;
}

function joinRejectedErrors(
  results: readonly PromiseSettledResult<unknown>[]
): string | null {
  const messages = results.flatMap((result) => (
    result.status === "rejected"
      ? [result.reason instanceof Error ? result.reason.message : String(result.reason)]
      : []
  ));
  return [...new Set(messages)].join("; ") || null;
}

function categoricalCountRequestKey(source: MapCategoricalCountSource): string {
  return [
    source.objectTypeId,
    source.propertyId,
    JSON.stringify(source.filterExpression ?? null)
  ].join("\u0000");
}
