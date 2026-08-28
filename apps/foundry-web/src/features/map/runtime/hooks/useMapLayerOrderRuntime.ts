import maplibregl from "maplibre-gl";
import { useEffect, type MutableRefObject } from "react";
import { mapLayerRuntimeId } from "../../model/data/mapData";
import type { MapOverlayState } from "../../model/overlays/mapOverlays";
import type { MapLayerState, MapLoadState } from "../../model/shared/mapTypes";
import { mapOverlayRuntimePrefix } from "../overlays/mapOverlayRuntime";

type StyleLayer = maplibregl.StyleSpecification["layers"][number];

/**
 * Reconciles MapLibre's physical layer stack with the saved Map panel order.
 * The panel is top-first, while MapLibre's style is bottom-first.
 */
export function useMapLayerOrderRuntime(options: {
  layers: readonly MapLayerState[];
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  overlays: readonly MapOverlayState[];
}): void {
  useEffect(() => {
    const map = options.mapRef.current;
    if (!map || options.loadState !== "ready") return;
    reconcileMapLayerOrder(map, options.layers, options.overlays);
  }, [
    options.layers,
    options.loadState,
    options.mapRef,
    options.overlays
  ]);
}

export function reconcileMapLayerOrder(
  map: Pick<maplibregl.Map, "getLayer" | "getStyle" | "moveLayer">,
  layers: readonly MapLayerState[],
  overlays: readonly MapOverlayState[]
): void {
  const styleLayers = map.getStyle().layers ?? [];
  const desired = savedMapLibreLayerOrder(styleLayers, layers, overlays);
  if (desired.length < 2) return;
  const managed = new Set(desired);
  const topmostManagedIndex = styleLayers.reduce(
    (last, layer, index) => managed.has(layer.id) ? index : last,
    -1
  );
  const beforeId = styleLayers
    .slice(topmostManagedIndex + 1)
    .find((layer) => !managed.has(layer.id))
    ?.id;
  for (const layerId of desired) {
    if (map.getLayer(layerId)) map.moveLayer(layerId, beforeId);
  }
}

export function savedMapLibreLayerOrder(
  styleLayers: readonly StyleLayer[],
  layers: readonly MapLayerState[],
  overlays: readonly MapOverlayState[]
): string[] {
  const objectGroups = new Map(layers.map((layer) => [layer.id, [] as string[]]));
  const overlayGroups = new Map(overlays.map((overlay) => [
    overlay.resourceId,
    [] as string[]
  ]));
  const overlayPrefixes = overlays.map((overlay) => ({
    resourceId: overlay.resourceId,
    prefix: mapOverlayRuntimePrefix(overlay.resourceId)
  }));

  for (const styleLayer of styleLayers) {
    const overlay = overlayPrefixes.find(({ prefix }) => styleLayer.id.startsWith(prefix));
    if (overlay) {
      overlayGroups.get(overlay.resourceId)?.push(styleLayer.id);
      continue;
    }
    const metadataLayerId = platformMapLayerId(styleLayer);
    const layer = metadataLayerId
      ? layers.find((candidate) => candidate.id === metadataLayerId)
      : layers.find((candidate) => mapStyleLayerBelongsToLayer(styleLayer.id, candidate.id));
    if (layer) objectGroups.get(layer.id)?.push(styleLayer.id);
  }

  return [
    ...[...overlays].reverse().flatMap(
      (overlay) => overlayGroups.get(overlay.resourceId) ?? []
    ),
    ...[...layers].reverse().flatMap(
      (layer) => objectGroups.get(layer.id) ?? []
    )
  ];
}

function platformMapLayerId(layer: StyleLayer): string | undefined {
  const metadata = layer.metadata;
  if (!metadata || typeof metadata !== "object") return undefined;
  const layerId = (metadata as Record<string, unknown>).platformMapLayerId;
  return typeof layerId === "string" ? layerId : undefined;
}

function mapStyleLayerBelongsToLayer(styleLayerId: string, layerId: string): boolean {
  const part = runtimePart(layerId);
  const objectPrefix = mapLayerRuntimeId(layerId, "source").replace(/-source$/, "-");
  return styleLayerId.startsWith(objectPrefix)
    || styleLayerId.startsWith(`map-object-tile-${part}-`)
    || styleLayerId.startsWith(`map-choropleth-${part}-`)
    || styleLayerId.startsWith(`map-geoshape-${part}-`)
    || styleLayerId.startsWith(`map-heatmap-${part}-`)
    || styleLayerId.startsWith(`map-display-${part}-`)
    || styleLayerId.startsWith(`map-track-${part}-`);
}

function runtimePart(value: string): string {
  return value.toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "runtime";
}
