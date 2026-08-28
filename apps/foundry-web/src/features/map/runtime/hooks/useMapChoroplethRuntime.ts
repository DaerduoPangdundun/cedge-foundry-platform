import type {
  PlatformMapChoroplethRequest,
  PlatformMapChoroplethResponse
} from "#shared/map-choropleth";
import maplibregl from "maplibre-gl";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject
} from "react";
import {
  isMapChoroplethDisplay,
  type MapResolvedChoroplethDisplay
} from "../../model/displays/mapDisplays";
import { mapLayerObjectSetFilterExpression } from "../../model/layers/mapLayers";
import { resolvedMapLayerStyle } from "../../model/layers/mapLayerStyle";
import type {
  MapLayerState,
  MapLoadState,
  MapSelection
} from "../../model/shared/mapTypes";
import {
  mapChoroplethRuntimePrefix,
  reconcileMapChoroplethDisplay
} from "../displays/mapChoroplethDisplayRuntime";
import {
  loadMapChoropleth
} from "../services/mapService";
import type { MapProjectScope } from "../services/mapObjectRecordService";
import { settleMapRuntimeQueries } from "../services/mapRuntimeQueryScheduler";

export type MapChoroplethRuntimeSource = {
  key: string;
  layer: MapLayerState;
  display: MapResolvedChoroplethDisplay;
  request: PlatformMapChoroplethRequest;
};

type RuntimeEntry = MapChoroplethRuntimeSource & {
  response: PlatformMapChoroplethResponse;
};

export type MapChoroplethLegend = {
  displayId: string;
  startColor: string;
  endColor: string;
  noDataColor: string;
  metricDomain: PlatformMapChoroplethResponse["metricDomain"];
  matchedRegions: number;
  unmatchedRegions: number;
};

type LayerHandler = {
  click: (event: maplibregl.MapLayerMouseEvent) => void;
  mouseenter: () => void;
  mouseleave: () => void;
};

export function useMapChoroplethRuntime(options: {
  layers: MapLayerState[];
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  scope: MapProjectScope;
  selections: MapSelection[];
  onSelect: (selection: MapSelection, additive: boolean) => void;
}): {
  error: string | null;
  legendsByLayerId: Readonly<Record<string, MapChoroplethLegend[]>>;
} {
  const [entries, setEntries] = useState<RuntimeEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const handlersRef = useRef(new Map<string, LayerHandler>());
  const onSelectRef = useRef(options.onSelect);
  onSelectRef.current = options.onSelect;
  const sources = useMemo(
    () => mapChoroplethSourcesForLayers(options.layers),
    [options.layers]
  );
  const signature = JSON.stringify(sources.map((source) => ({
    key: source.key,
    request: source.request,
    visible: source.layer.visible && source.display.visible
  })));

  useEffect(() => {
    const controller = new AbortController();
    if (!sources.length) {
      setEntries([]);
      setError(null);
      return () => controller.abort();
    }
    void settleMapRuntimeQueries(sources, async (source) => ({
      ...source,
      response: await loadMapChoropleth(
        source.request,
        options.scope,
        controller.signal
      )
    })).then((results) => {
      if (controller.signal.aborted) return;
      setEntries(results.flatMap((result) => (
        result.status === "fulfilled" ? [result.value] : []
      )));
      setError(joinRejectedErrors(results));
    });
    return () => controller.abort();
  }, [options.scope.projectId, signature]);

  useEffect(() => {
    const map = options.mapRef.current;
    if (!map || options.loadState !== "ready") return;
    const selectedKeys = new Set(options.selections.map((selection) => (
      `${selection.objectTypeId}:${selection.objectId}:${selection.bindingId}`
    )));
    const expected = new Set<string>();
    for (const entry of entries) {
      const style = resolvedMapLayerStyle(entry.layer.style);
      const ids = reconcileMapChoroplethDisplay(
        map,
        entry.layer,
        entry.display,
        entry.response,
        style.opacity,
        selectedKeys
      );
      Object.values(ids).forEach((id) => expected.add(id));
      bindSelectionHandler(map, ids.fill, handlersRef.current, onSelectRef);
      bindSelectionHandler(map, ids.line, handlersRef.current, onSelectRef);
    }
    removeStaleChoroplethRuntime(map, expected, handlersRef.current);
  }, [entries, options.loadState, options.mapRef, options.selections]);

  const legendsByLayerId = useMemo(() => entries.reduce<Record<string, MapChoroplethLegend[]>>(
    (result, entry) => {
      const legend: MapChoroplethLegend = {
        displayId: entry.display.id,
        startColor: entry.display.startColor,
        endColor: entry.display.endColor,
        noDataColor: entry.display.noDataColor,
        metricDomain: entry.response.metricDomain,
        matchedRegions: entry.response.regions.length,
        unmatchedRegions: entry.response.unmatchedRegionKeys.length
      };
      result[entry.layer.id] = [...(result[entry.layer.id] ?? []), legend];
      return result;
    },
    {}
  ), [entries]);
  return { error, legendsByLayerId };
}

export function mapChoroplethSourcesForLayers(
  layers: readonly MapLayerState[]
): MapChoroplethRuntimeSource[] {
  return layers.flatMap((layer) => {
    if (
      !layer.visible
      || layer.status !== "ready"
      || layer.membershipMode !== "all" && !layer.records.length
    ) return [];
    const factFilterExpression = mapLayerObjectSetFilterExpression(layer);
    return resolvedMapLayerStyle(layer.style).displays
      .filter(isMapChoroplethDisplay)
      .filter((display) => display.visible)
      .map((display) => ({
        key: `${layer.id}:${display.id}`,
        layer,
        display,
        request: {
          factObjectTypeId: layer.objectType.id,
          ...(factFilterExpression ? { factFilterExpression } : {}),
          regionPropertyId: display.regionPropertyId,
          regionObjectTypeId: display.regionObjectTypeId,
          regionIdentityPropertyId: display.regionIdentityPropertyId,
          regionShapeBindingId: display.regionShapeBindingId,
          value: display.value,
          limit: 100
        }
      }));
  });
}

function bindSelectionHandler(
  map: maplibregl.Map,
  layerId: string,
  handlers: Map<string, LayerHandler>,
  onSelectRef: MutableRefObject<(selection: MapSelection, additive: boolean) => void>
): void {
  if (handlers.has(layerId)) return;
  const handler: LayerHandler = {
    click: (event) => {
      const feature = event.features?.[0];
      const properties = feature?.properties;
      const objectTypeId = textProperty(properties?.objectTypeId);
      const objectId = textProperty(properties?.objectId);
      const displayName = textProperty(properties?.displayName) ?? objectId;
      const bindingId = textProperty(properties?.bindingId);
      if (!objectTypeId || !objectId || !displayName || !bindingId) return;
      onSelectRef.current({
        objectTypeId,
        objectId,
        displayName,
        bindingId,
        renderSource: "choropleth",
        point: {
          id: `choropleth:${objectTypeId}:${objectId}:${bindingId}`,
          objectTypeId,
          objectId,
          displayName,
          bindingId,
          longitude: event.lngLat.lng,
          latitude: event.lngLat.lat
        }
      }, event.originalEvent.ctrlKey || event.originalEvent.metaKey);
    },
    mouseenter: () => {
      map.getCanvas().style.cursor = "pointer";
    },
    mouseleave: () => {
      map.getCanvas().style.cursor = "";
    }
  };
  map.on("click", layerId, handler.click);
  map.on("mouseenter", layerId, handler.mouseenter);
  map.on("mouseleave", layerId, handler.mouseleave);
  handlers.set(layerId, handler);
}

function removeStaleChoroplethRuntime(
  map: maplibregl.Map,
  expected: ReadonlySet<string>,
  handlers: Map<string, LayerHandler>
): void {
  const prefix = mapChoroplethRuntimePrefix();
  for (const layer of map.getStyle().layers ?? []) {
    if (!layer.id.startsWith(prefix) || expected.has(layer.id)) continue;
    const handler = handlers.get(layer.id);
    if (handler) {
      map.off("click", layer.id, handler.click);
      map.off("mouseenter", layer.id, handler.mouseenter);
      map.off("mouseleave", layer.id, handler.mouseleave);
      handlers.delete(layer.id);
    }
    if (map.getLayer(layer.id)) map.removeLayer(layer.id);
  }
  for (const sourceId of Object.keys(map.getStyle().sources ?? {})) {
    if (
      sourceId.startsWith(prefix)
      && !expected.has(sourceId)
      && map.getSource(sourceId)
    ) map.removeSource(sourceId);
  }
}

function textProperty(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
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
