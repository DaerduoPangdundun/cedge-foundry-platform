import maplibregl from "maplibre-gl";
import { useEffect, useRef, type MutableRefObject } from "react";
import type { MapSelection } from "../../model/shared/mapTypes";
import type { MapOverlayState } from "../../model/overlays/mapOverlays";
import type { MapLoadState } from "../../model/shared/mapTypes";
import {
  mapOverlayRuntimeIds,
  mapOverlayRuntimePrefix,
  reconcileMapOverlay
} from "../overlays/mapOverlayRuntime";

export function useMapOverlayRuntime({
  loadState,
  mapRef,
  onSelect,
  overlays,
  selectionEnabled
}: {
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  onSelect: (selection: MapSelection, additive: boolean) => void;
  overlays: MapOverlayState[];
  selectionEnabled: boolean;
}): void {
  const previousIdsRef = useRef(new Set<string>());
  const onSelectRef = useRef(onSelect);
  const selectionEnabledRef = useRef(selectionEnabled);
  onSelectRef.current = onSelect;
  selectionEnabledRef.current = selectionEnabled;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadState !== "ready") return;
    const interactiveLayerIds: string[] = [];
    const clickHandlers: Array<{
      layerId: string;
      handler: (event: maplibregl.MapLayerMouseEvent) => void;
    }> = [];
    const expectedSources = new Set<string>();
    const expectedLayers = new Set<string>();
    overlays.forEach((overlay) => {
      const ids = reconcileMapOverlay(map, overlay);
      ids.sources.forEach((id) => expectedSources.add(id));
      ids.layers.forEach((id) => expectedLayers.add(id));
    });
    const knownResourceIds = new Set([
      ...previousIdsRef.current,
      ...overlays.map((overlay) => overlay.resourceId)
    ]);
    for (const resourceId of knownResourceIds) {
      const prefix = mapOverlayRuntimePrefix(resourceId);
      for (const runtimeLayer of map.getStyle().layers ?? []) {
        if (
          runtimeLayer.id.startsWith(prefix)
          && !expectedLayers.has(runtimeLayer.id)
          && map.getLayer(runtimeLayer.id)
        ) map.removeLayer(runtimeLayer.id);
      }
      for (const sourceId of Object.keys(map.getStyle().sources ?? {})) {
        if (
          sourceId.startsWith(prefix)
          && !expectedSources.has(sourceId)
          && map.getSource(sourceId)
        ) map.removeSource(sourceId);
      }
    }
    previousIdsRef.current = new Set(overlays.map((overlay) => overlay.resourceId));
    overlays.forEach((overlay) => {
      const ids = mapOverlayRuntimeIds(overlay);
      if (!overlay.objectSelection || !overlay.visible) return;
      const runtimeLayers = overlay.source.type === "mapbox"
        ? overlay.source.document.layers
        : overlay.displays;
      runtimeLayers.forEach((layer, index) => {
        if (layer.type === "heatmap" || layer.type === "raster") return;
        const layerId = ids.layers[index];
        if (!layerId || !map.getLayer(layerId)) return;
        const handleClick = (event: maplibregl.MapLayerMouseEvent) => {
          if (!selectionEnabledRef.current) return;
          const selection = mapOverlaySelection(overlay, event);
          if (!selection) return;
          onSelectRef.current(
            selection,
            Boolean(event.originalEvent.ctrlKey || event.originalEvent.metaKey)
          );
        };
        map.on("click", layerId, handleClick);
        clickHandlers.push({ layerId, handler: handleClick });
        interactiveLayerIds.push(layerId);
      });
    });
    const handleMouseEnter = () => {
      if (selectionEnabledRef.current) map.getCanvas().style.cursor = "pointer";
    };
    const handleMouseLeave = () => {
      map.getCanvas().style.cursor = "";
    };
    interactiveLayerIds.forEach((layerId) => {
      map.on("mouseenter", layerId, handleMouseEnter);
      map.on("mouseleave", layerId, handleMouseLeave);
    });
    return () => {
      clickHandlers.forEach(({ layerId, handler }) => {
        map.off("click", layerId, handler);
      });
      interactiveLayerIds.forEach((layerId) => {
        map.off("mouseenter", layerId, handleMouseEnter);
        map.off("mouseleave", layerId, handleMouseLeave);
      });
    };
  }, [loadState, mapRef, overlays]);
}

export function mapOverlaySelection(
  overlay: MapOverlayState,
  event: Pick<maplibregl.MapLayerMouseEvent, "features" | "lngLat">
): MapSelection | null {
  const binding = overlay.objectSelection;
  if (!binding) return null;
  const feature = event.features?.find((candidate) => {
    const properties = candidate.properties;
    return cleanText(properties?.objectTypeId) === binding.objectTypeId
      && Boolean(cleanText(properties?.objectId));
  });
  const properties = feature?.properties;
  const objectId = cleanText(properties?.objectId);
  if (!objectId) return null;
  const record = binding.records.find((candidate) => (
    candidate.objectTypeId === binding.objectTypeId
    && candidate.objectId === objectId
  ));
  if (!record) return null;
  const displayName = cleanText(properties?.displayName)
    || record.displayName?.trim()
    || objectId;
  const point = {
    id: `${overlay.resourceId}:${objectId}:${binding.bindingId}`,
    objectId,
    objectTypeId: binding.objectTypeId,
    displayName,
    bindingId: binding.bindingId,
    longitude: event.lngLat.lng,
    latitude: event.lngLat.lat
  };
  return {
    objectTypeId: binding.objectTypeId,
    objectId,
    displayName,
    bindingId: binding.bindingId,
    point,
    record
  };
}

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
