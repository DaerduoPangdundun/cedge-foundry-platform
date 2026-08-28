import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import {
  isMapGeoshapeDisplay,
  isMapPointDisplay
} from "../../model/displays/mapDisplays";
import {
  mapObjectTileBindingIds as mapObjectTileBindingIdsFromModel
} from "../../model/layers/mapLoadingMethod";
import { mapLayerScopedFilterExpression } from "../../model/layers/mapLayers";
import { resolvedMapLayerStyle } from "../../model/layers/mapLayerStyle";
import type { MapLayerState } from "../../model/shared/mapTypes";
import {
  createMapObjectTileProvider
} from "../services/mapService";
import type { MapProjectScope } from "../services/mapObjectRecordService";

const MAP_OBJECT_TILE_PROVIDER_CONCURRENCY = 4;

type MapObjectTileProviderCandidate = {
  layer: MapLayerState;
  bindingIds: string[];
  filterExpression: ReturnType<typeof mapLayerScopedFilterExpression>;
  providerRequestKey: string;
};

export function useMapObjectTileProviders(options: {
  autoThreshold: number;
  layers: MapLayerState[];
  scope: MapProjectScope;
  setLayers: Dispatch<SetStateAction<MapLayerState[]>>;
}): void {
  const [refreshRevision, setRefreshRevision] = useState(0);
  const refreshKey = options.layers.map((layer) => {
    const provider = layer.objectTileProvider;
    return provider
      ? `${layer.id}:${provider.objectSetGeneratedAt}:${provider.refreshAfterSeconds}`
      : "";
  }).join("\0");

  useEffect(() => {
    const refreshDelayMs = mapObjectTileProviderRefreshDelayMs(options.layers);
    if (refreshDelayMs === null) return;
    const timer = window.setTimeout(
      () => setRefreshRevision((current) => current + 1),
      refreshDelayMs
    );
    return () => window.clearTimeout(timer);
  }, [refreshKey]);

  const requestKey = JSON.stringify({
    autoThreshold: options.autoThreshold,
    projectId: options.scope.projectId,
    refreshRevision,
    layers: options.layers.map((layer) => ({
      id: layer.id,
      objectTypeId: layer.objectType.id,
      bindingIds: mapObjectTileBindingIds(layer),
      membershipMode: layer.membershipMode,
      excludedObjectIds: layer.excludedObjectIds,
      explicitObjectIds: layer.membershipMode === "all"
        ? undefined
        : layer.records.map((record) => record.objectId),
      loadingMethods: tileDisplays(layer)
        .map((display) => display.loadingMethod)
    }))
  });

  useEffect(() => {
    const controller = new AbortController();
    const candidates = options.layers.flatMap((layer) => {
      const bindingIds = mapObjectTileBindingIds(layer);
      if (!bindingIds.length) return [];
      const filterExpression = mapLayerScopedFilterExpression(layer);
      const providerRequestKey = JSON.stringify({
        projectId: options.scope.projectId,
        refreshRevision,
        objectTypeId: layer.objectType.id,
        bindingIds,
        filterExpression
      });
      return [{
        layer,
        bindingIds,
        filterExpression,
        providerRequestKey
      } satisfies MapObjectTileProviderCandidate];
    });
    const candidateIds = new Set(candidates.map(({ layer }) => layer.id));
    const candidateById = new Map(candidates.map((candidate) => [
      candidate.layer.id,
      candidate
    ]));
    const requests = candidates.filter(({ layer, providerRequestKey }) => !(
      layer.objectTileProviderRequestKey === providerRequestKey
      && (
        layer.objectTileProviderStatus === "loading"
        || layer.objectTileProviderStatus === "ready"
      )
    ));
    options.setLayers((current) => current.map((layer) => {
      if (!candidateIds.has(layer.id)) {
        if (
          !layer.objectTileProvider
          && !layer.objectTileProviderStatus
          && layer.objectTileAutoThreshold === options.autoThreshold
        ) return layer;
        const {
          objectTileProvider: _provider,
          objectTileProviderStatus: _status,
          objectTileProviderError: _error,
          objectTileProviderRequestKey: _requestKey,
          ...rest
        } = layer;
        return { ...rest, objectTileAutoThreshold: options.autoThreshold };
      }
      const candidate = candidateById.get(layer.id)!;
      if (
        layer.objectTileProviderRequestKey === candidate.providerRequestKey
        && (
          layer.objectTileProviderStatus === "loading"
          || layer.objectTileProviderStatus === "ready"
        )
        && layer.objectTileAutoThreshold === options.autoThreshold
      ) return layer;
      return {
        ...layer,
        objectTileAutoThreshold: options.autoThreshold,
        objectTileProviderStatus: layer.objectTileProvider ? "ready" : "loading",
        objectTileProviderError: undefined,
        objectTileProviderRequestKey: candidate.providerRequestKey
      };
    }));
    void loadTileProviders(requests, options, controller.signal);
    return () => controller.abort();
  }, [requestKey, options.scope.projectId, options.setLayers]);
}

function tileDisplays(layer: MapLayerState) {
  return resolvedMapLayerStyle(layer.style).displays.filter(
    (display) => isMapPointDisplay(display) || isMapGeoshapeDisplay(display)
  );
}

export function mapObjectTileBindingIds(layer: MapLayerState): string[] {
  return mapObjectTileBindingIdsFromModel(layer);
}

export function mapObjectTileProviderRefreshDelayMs(
  layers: readonly MapLayerState[]
): number | null {
  const refreshAfterSeconds = layers.flatMap((layer) => {
    const provider = layer.objectTileProvider;
    return provider ? [provider.refreshAfterSeconds] : [];
  });
  if (!refreshAfterSeconds.length) return null;
  return Math.max(1, Math.min(...refreshAfterSeconds)) * 1_000;
}

async function loadTileProviders(
  candidates: MapObjectTileProviderCandidate[],
  options: Parameters<typeof useMapObjectTileProviders>[0],
  signal: AbortSignal
): Promise<void> {
  let cursor = 0;
  const workers = Array.from(
    {
      length: Math.min(
        MAP_OBJECT_TILE_PROVIDER_CONCURRENCY,
        candidates.length
      )
    },
    async () => {
      while (!signal.aborted) {
        const candidate = candidates[cursor++];
        if (!candidate) return;
        try {
          const response = await createMapObjectTileProvider({
            query: {
              objectTypeId: candidate.layer.objectType.id,
              ...(candidate.filterExpression
                ? { filterExpression: candidate.filterExpression }
                : {})
            },
            bindingIds: candidate.bindingIds
          }, options.scope, signal);
          if (signal.aborted) return;
          options.setLayers((current) => current.map((layer) => (
            layer.id === candidate.layer.id
              && layer.objectTileProviderRequestKey === candidate.providerRequestKey
              ? {
                  ...layer,
                  objectTileProvider: response.provider,
                  objectTileProviderStatus: "ready",
                  objectTileProviderError: undefined,
                  objectTileAutoThreshold: options.autoThreshold
                }
              : layer
          )));
        } catch (error) {
          if (signal.aborted) return;
          options.setLayers((current) => current.map((layer) => (
            layer.id === candidate.layer.id
              && layer.objectTileProviderRequestKey === candidate.providerRequestKey
              ? {
                  ...layer,
                  objectTileProvider: undefined,
                  objectTileProviderStatus: "error",
                  objectTileProviderError: error instanceof Error
                    ? error.message
                    : String(error),
                  objectTileAutoThreshold: options.autoThreshold
                }
              : layer
          )));
        }
      }
    }
  );
  await Promise.all(workers);
}
