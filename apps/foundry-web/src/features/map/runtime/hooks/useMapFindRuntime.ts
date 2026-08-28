import type { PlatformObjectFilterExpression } from "#shared/objects";
import { useEffect, useMemo, useState } from "react";
import type { MapFindResult } from "../../model/data/mapData";
import {
  mapFindObjectSetFilterExpression,
  mapFindResultsFromSystemRecords,
  normalizedMapFindQuery
} from "../../model/navigation/mapFindSystem";
import { parseMapCoordinateQuery } from "../../model/navigation/mapNavigation";
import type { MapLayerState } from "../../model/shared/mapTypes";
import {
  queryMapObjectRecords,
  type MapProjectScope
} from "../services/mapObjectRecordService";
import { settleMapRuntimeQueries } from "../services/mapRuntimeQueryScheduler";

export type MapFindRuntimeState = {
  results: MapFindResult[];
  loading: boolean;
  error: string | null;
};

type MapFindSource = {
  layerId: string;
  objectTypeId: string;
  filterExpression: PlatformObjectFilterExpression;
};

export function useMapFindRuntime(
  layers: MapLayerState[],
  query: string,
  scope: MapProjectScope
): MapFindRuntimeState {
  const normalizedQuery = normalizedMapFindQuery(query);
  const sources = useMemo(
    () => mapFindSources(layers, normalizedQuery),
    [layers, normalizedQuery]
  );
  const dependencyKey = JSON.stringify({
    projectId: scope.projectId,
    query: normalizedQuery,
    sources
  });
  const [state, setState] = useState<MapFindRuntimeState>({
    results: [],
    loading: false,
    error: null
  });

  useEffect(() => {
    if (
      !normalizedQuery
      || parseMapCoordinateQuery(normalizedQuery)
      || !sources.length
    ) {
      setState({ results: [], loading: false, error: null });
      return;
    }
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => {
      setState((current) => ({ ...current, loading: true, error: null }));
      void settleMapRuntimeQueries(sources, async (source) => ({
        source,
        response: await queryMapObjectRecords(
          source.objectTypeId,
          scope,
          source.filterExpression,
          controller.signal
        )
      })).then((settled) => {
        if (!active) return;
        const resolved = settled.flatMap((result) => (
          result.status === "fulfilled" ? [result.value] : []
        ));
        const layersById = new Map(layers.map((layer) => [layer.id, layer]));
        const results = new Map<string, MapFindResult>();
        for (const { response, source } of resolved) {
          const layer = layersById.get(source.layerId);
          if (!layer) continue;
          for (const result of mapFindResultsFromSystemRecords(layer, response.items)) {
            results.set(result.point.id, result);
          }
        }
        setState({
          results: [...results.values()],
          loading: false,
          error: joinRejectedErrors(settled)
        });
      });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [dependencyKey]);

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

export function mapFindSources(
  layers: readonly MapLayerState[],
  query: string
): MapFindSource[] {
  return layers.flatMap((layer) => {
    if (layer.status !== "ready") return [];
    const filterExpression = mapFindObjectSetFilterExpression(layer, query);
    return filterExpression
      ? [{
          layerId: layer.id,
          objectTypeId: layer.objectType.id,
          filterExpression
        }]
      : [];
  });
}
