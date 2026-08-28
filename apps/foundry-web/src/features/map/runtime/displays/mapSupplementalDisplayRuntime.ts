import maplibregl from "maplibre-gl";
import { mapLayerRuntimeId } from "../../model/data/mapData";
import {
  isMapGeorectifiedImageDisplay,
  isMapGeoshapeDisplay,
  isMapH3HexagonDisplay,
  isMapHeatmapDisplay,
  isMapLineSegmentDisplay,
  isMapPointDisplay,
  isMapTrackDisplay
} from "../../model/displays/mapDisplays";
import { resolvedMapLayerStyle } from "../../model/layers/mapLayerStyle";
import type {
  MapFunctionValuesBySource,
  MapLayerState
} from "../../model/shared/mapTypes";
import type { MapTimeExtent } from "../../model/time/mapTime";
import {
  mapClusterRuntimeIds,
  mapClusterRuntimePrefix,
  reconcileMapClusterDisplay
} from "./mapClusterDisplayRuntime";
import {
  mapGeoshapeRuntimeIds,
  mapGeoshapeRuntimePrefix,
  reconcileMapGeoshapeDisplay
} from "./mapGeoshapeDisplayRuntime";
import {
  mapH3HexagonRuntimeIds,
  mapH3HexagonRuntimePrefix,
  reconcileMapH3HexagonDisplay
} from "./mapH3HexagonDisplayRuntime";
import {
  mapGeorectifiedImageDisplayRuntimePrefix,
  mapGeorectifiedImageRuntimePrefix,
  reconcileMapGeorectifiedImageDisplay
} from "./mapGeorectifiedImageDisplayRuntime";
import {
  mapHeatmapRuntimePrefix,
  reconcileMapHeatmapDisplay
} from "./mapHeatmapDisplayRuntime";
import {
  mapLineSegmentRuntimeIds,
  mapLineSegmentRuntimePrefix,
  reconcileMapLineSegmentDisplay
} from "./mapLineSegmentDisplayRuntime";
import {
  mapPointDisplayLayerPrefix,
  mapPointDisplayRuntimeIds
} from "./mapPointDisplayRuntime";
import {
  mapTrackRuntimeIds,
  mapTrackRuntimePrefix,
  reconcileMapTrackDisplay
} from "./mapTrackDisplayRuntime";
export type MapLayerHandlers = {
  click: (event: maplibregl.MapLayerMouseEvent) => void;
  contextmenu?: (event: maplibregl.MapLayerMouseEvent) => void;
  mouseenter: (event: maplibregl.MapLayerMouseEvent) => void;
  mouseleave: () => void;
};

type MapSupplementalDisplayRuntimeOptions = {
  experimentalLabels: boolean;
  filteredObjectKeys: Set<string>;
  filteredPointKeys: Set<string>;
  functionValues?: MapFunctionValuesBySource;
  continuousColorDomain?: readonly [number, number];
  handlersByLayer: Map<string, MapLayerHandlers>;
  layer: MapLayerState;
  map: maplibregl.Map;
  objectOpacityById: Map<string, number>;
  primaryHandlers?: MapLayerHandlers;
  propertyDomainFor: (propertyId: string) => readonly [number, number] | undefined;
  selectedKeys: Set<string>;
  selectedTime: number | null;
  style: ReturnType<typeof resolvedMapLayerStyle>;
  timeRange: MapTimeExtent | null;
};

export function reconcileMapSupplementalDisplays({
  experimentalLabels,
  filteredObjectKeys,
  filteredPointKeys,
  functionValues,
  continuousColorDomain,
  handlersByLayer,
  layer,
  map,
  objectOpacityById,
  primaryHandlers,
  propertyDomainFor,
  selectedKeys,
  selectedTime,
  style,
  timeRange
}: MapSupplementalDisplayRuntimeOptions) {
  const heatmapDisplays = style.displays.filter(isMapHeatmapDisplay);
  const lineSegmentDisplays = style.displays.filter(isMapLineSegmentDisplay);
  const geoshapeDisplays = style.displays.filter(isMapGeoshapeDisplay);
  const h3Displays = style.displays.filter(isMapH3HexagonDisplay);
  const georectifiedImageDisplays = style.displays.filter(isMapGeorectifiedImageDisplay);
  const trackDisplays = style.displays.filter(isMapTrackDisplay);
  const clusterDisplays = style.displays.filter(isMapPointDisplay).filter(
    (display) => display.cluster.enabled
  );

  const expectedHeatmapRuntimeIds = new Set<string>();
  for (const display of heatmapDisplays) {
    const ids = reconcileMapHeatmapDisplay(
      map,
      layer,
      display,
      display.weightPropertyId ? propertyDomainFor(display.weightPropertyId) : undefined,
      filteredPointKeys,
      filteredObjectKeys,
      selectedTime,
      objectOpacityById
    );
    expectedHeatmapRuntimeIds.add(ids.source);
    expectedHeatmapRuntimeIds.add(ids.layer);
  }
  removeUnexpectedRuntimeArtifacts(
    map,
    mapHeatmapRuntimePrefix(layer.id),
    expectedHeatmapRuntimeIds,
    handlersByLayer
  );

  const expectedH3RuntimeIds = new Set<string>();
  for (const display of h3Displays) {
    const ids = reconcileMapH3HexagonDisplay(
      map, layer, display, style.opacity, filteredObjectKeys, selectedKeys, objectOpacityById,
      functionValues, selectedTime
    );
    Object.values(ids).forEach((id) => expectedH3RuntimeIds.add(id));
    bindMapLayerHandlers(map, ids.line, primaryHandlers, handlersByLayer, false);
    bindMapLayerHandlers(map, ids.fill, primaryHandlers, handlersByLayer, false);
  }
  removeUnexpectedRuntimeArtifacts(
    map, mapH3HexagonRuntimePrefix(layer.id), expectedH3RuntimeIds, handlersByLayer
  );

  const expectedLineRuntimeIds = new Set<string>();
  for (const display of lineSegmentDisplays) {
    const ids = reconcileMapLineSegmentDisplay(
      map,
      layer,
      display,
      style.opacity,
      filteredObjectKeys,
      objectOpacityById,
      functionValues,
      selectedTime
    );
    expectedLineRuntimeIds.add(ids.source);
    expectedLineRuntimeIds.add(ids.line);
    expectedLineRuntimeIds.add(ids.arrows);
    bindMapLayerHandlers(map, ids.line, primaryHandlers, handlersByLayer);
  }
  removeUnexpectedRuntimeArtifacts(
    map,
    mapLineSegmentRuntimePrefix(layer.id),
    expectedLineRuntimeIds,
    handlersByLayer
  );

  const expectedGeoshapeRuntimeIds = new Set<string>();
  for (const display of geoshapeDisplays) {
    const ids = reconcileMapGeoshapeDisplay(
      map,
      layer,
      display,
      style.opacity,
      filteredObjectKeys,
      selectedKeys,
      objectOpacityById,
      functionValues,
      selectedTime
    );
    Object.values(ids).forEach((id) => expectedGeoshapeRuntimeIds.add(id));
    bindMapLayerHandlers(map, ids.line, primaryHandlers, handlersByLayer, false);
    bindMapLayerHandlers(map, ids.fill, primaryHandlers, handlersByLayer, false);
  }
  removeUnexpectedRuntimeArtifacts(
    map,
    mapGeoshapeRuntimePrefix(layer.id),
    expectedGeoshapeRuntimeIds,
    handlersByLayer
  );

  const expectedImageRuntimeIds = new Set<string>();
  for (const display of georectifiedImageDisplays) {
    const runtime = reconcileMapGeorectifiedImageDisplay(
      map,
      layer,
      display,
      style.opacity,
      filteredObjectKeys,
      selectedKeys,
      objectOpacityById
    );
    runtime.expectedIds.forEach((id) => expectedImageRuntimeIds.add(id));
    bindMapLayerHandlers(map, runtime.hitLayerId, primaryHandlers, handlersByLayer, false);
  }
  removeUnexpectedRuntimeArtifacts(
    map,
    mapGeorectifiedImageRuntimePrefix(layer.id),
    expectedImageRuntimeIds,
    handlersByLayer
  );

  const expectedTrackRuntimeIds = new Set<string>();
  for (const display of trackDisplays) {
    const ids = reconcileMapTrackDisplay(
      map,
      layer,
      display,
      style.opacity,
      style.opacityStyle,
      filteredObjectKeys,
      selectedTime,
      timeRange
    );
    expectedTrackRuntimeIds.add(ids.source);
    expectedTrackRuntimeIds.add(ids.line);
    expectedTrackRuntimeIds.add(ids.breadcrumbs);
  }
  removeUnexpectedRuntimeArtifacts(
    map,
    mapTrackRuntimePrefix(layer.id),
    expectedTrackRuntimeIds,
    handlersByLayer
  );

  const expectedClusterRuntimeIds = new Set<string>();
  for (const display of clusterDisplays) {
    const ids = reconcileMapClusterDisplay(
      map,
      layer,
      display,
      style.opacity,
      filteredPointKeys,
      selectedKeys,
      objectOpacityById,
      selectedTime,
      functionValues,
      continuousColorDomain
    );
    Object.values(ids).forEach((id) => expectedClusterRuntimeIds.add(id));
    reconcileMapLabelPlacement(map, ids.labels, experimentalLabels);
    if (!handlersByLayer.has(ids.clusters)) {
      const handlers: MapLayerHandlers = {
        click: (event) => {
          const feature = event.features?.[0];
          const clusterId = Number(feature?.properties?.cluster_id);
          if (!Number.isFinite(clusterId) || feature?.geometry.type !== "Point") return;
          const center = feature.geometry.coordinates as [number, number];
          const clusterSource = map.getSource(ids.source) as maplibregl.GeoJSONSource | undefined;
          if (!clusterSource) return;
          void clusterSource.getClusterExpansionZoom(clusterId).then((zoom) => {
            map.easeTo({ center, zoom });
          });
        },
        mouseenter: () => {
          map.getCanvas().style.cursor = "pointer";
        },
        mouseleave: () => {
          map.getCanvas().style.cursor = "";
        }
      };
      map.on("click", ids.clusters, handlers.click);
      map.on("mouseenter", ids.clusters, handlers.mouseenter);
      map.on("mouseleave", ids.clusters, handlers.mouseleave);
      handlersByLayer.set(ids.clusters, handlers);
    }
    bindMapLayerHandlers(map, ids.points, primaryHandlers, handlersByLayer);
  }
  removeUnexpectedRuntimeArtifacts(
    map,
    mapClusterRuntimePrefix(layer.id),
    expectedClusterRuntimeIds,
    handlersByLayer
  );
}

export function moveMapSupplementalDisplayLayers(
  map: maplibregl.Map,
  layer: MapLayerState
) {
  const displays = resolvedMapLayerStyle(layer.style).displays;
  for (const display of displays.filter(isMapPointDisplay).slice(1)) {
    const ids = mapPointDisplayRuntimeIds(layer.id, display.id);
    if (map.getLayer(ids.circle)) map.moveLayer(ids.circle);
    if (map.getLayer(ids.icon)) map.moveLayer(ids.icon);
    if (map.getLayer(ids.label)) map.moveLayer(ids.label);
  }
  for (const display of displays.filter(isMapLineSegmentDisplay)) {
    const ids = mapLineSegmentRuntimeIds(layer.id, display.id);
    if (map.getLayer(ids.line)) map.moveLayer(ids.line);
    if (map.getLayer(ids.arrows)) map.moveLayer(ids.arrows);
  }
  for (const display of displays.filter(isMapGeoshapeDisplay)) {
    const ids = mapGeoshapeRuntimeIds(layer.id, display.id);
    if (map.getLayer(ids.fill)) map.moveLayer(ids.fill);
    if (map.getLayer(ids.line)) map.moveLayer(ids.line);
  }
  for (const display of displays.filter(isMapH3HexagonDisplay)) {
    const ids = mapH3HexagonRuntimeIds(layer.id, display.id);
    if (map.getLayer(ids.fill)) map.moveLayer(ids.fill);
    if (map.getLayer(ids.line)) map.moveLayer(ids.line);
  }
  for (const display of displays.filter(isMapGeorectifiedImageDisplay)) {
    const prefix = mapGeorectifiedImageDisplayRuntimePrefix(layer.id, display.id);
    for (const runtimeLayer of map.getStyle().layers ?? []) {
      if (runtimeLayer.id.startsWith(prefix) && map.getLayer(runtimeLayer.id)) {
        map.moveLayer(runtimeLayer.id);
      }
    }
  }
  for (const display of displays.filter(isMapTrackDisplay)) {
    const ids = mapTrackRuntimeIds(layer.id, display.id);
    if (map.getLayer(ids.line)) map.moveLayer(ids.line);
    if (map.getLayer(ids.breadcrumbs)) map.moveLayer(ids.breadcrumbs);
  }
  for (const display of displays.filter(isMapPointDisplay).filter(
    (candidate) => candidate.cluster.enabled
  )) {
    const ids = mapClusterRuntimeIds(layer.id, display);
    if (map.getLayer(ids.clusters)) map.moveLayer(ids.clusters);
    if (map.getLayer(ids.count)) map.moveLayer(ids.count);
    if (map.getLayer(ids.points)) map.moveLayer(ids.points);
    if (map.getLayer(ids.labels)) map.moveLayer(ids.labels);
  }
}

export function removeMapRuntimeLayer(
  map: maplibregl.Map,
  layerId: string,
  handlersByLayer: Map<string, MapLayerHandlers>
) {
  const pointLayerId = mapLayerRuntimeId(layerId, "points");
  const markerLayerId = mapLayerRuntimeId(layerId, "marker");
  const markerPinLayerId = mapLayerRuntimeId(layerId, "marker-pin");
  const labelLayerId = mapLayerRuntimeId(layerId, "labels");
  const sourceId = mapLayerRuntimeId(layerId, "source");
  for (const runtimeLayerId of [pointLayerId, markerLayerId, markerPinLayerId, labelLayerId]) {
    unbindMapRuntimeLayer(map, runtimeLayerId, handlersByLayer);
  }
  for (const prefix of [
    mapPointDisplayLayerPrefix(layerId),
    mapLineSegmentRuntimePrefix(layerId),
    mapGeoshapeRuntimePrefix(layerId),
    mapH3HexagonRuntimePrefix(layerId),
    mapGeorectifiedImageRuntimePrefix(layerId),
    mapTrackRuntimePrefix(layerId),
    mapClusterRuntimePrefix(layerId),
    mapHeatmapRuntimePrefix(layerId)
  ]) {
    removeRuntimeArtifactsByPrefix(map, prefix, handlersByLayer);
  }
  for (const runtimeLayerId of [labelLayerId, markerLayerId, markerPinLayerId, pointLayerId]) {
    if (map.getLayer(runtimeLayerId)) map.removeLayer(runtimeLayerId);
  }
  if (map.getSource(sourceId)) map.removeSource(sourceId);
}

export function reconcileMapLabelPlacement(
  map: maplibregl.Map,
  layerId: string,
  experimental: boolean
) {
  map.setLayoutProperty(layerId, "text-anchor", experimental ? "center" : "top");
  map.setLayoutProperty(layerId, "text-offset", experimental ? [0, 0] : [0, 1.35]);
  map.setLayoutProperty(
    layerId,
    "text-variable-anchor",
    experimental
      ? ["top", "bottom", "left", "right", "top-left", "top-right", "bottom-left", "bottom-right"]
      : null
  );
  map.setLayoutProperty(layerId, "text-radial-offset", experimental ? 1.35 : 0);
  map.setLayoutProperty(layerId, "text-justify", experimental ? "auto" : "center");
  map.setLayoutProperty(layerId, "text-optional", !experimental);
}

export function unbindMapRuntimeLayer(
  map: maplibregl.Map,
  layerId: string,
  handlersByLayer: Map<string, MapLayerHandlers>
) {
  const handlers = handlersByLayer.get(layerId);
  if (!handlers) return;
  map.off("click", layerId, handlers.click);
  if (handlers.contextmenu) map.off("contextmenu", layerId, handlers.contextmenu);
  map.off("mouseenter", layerId, handlers.mouseenter);
  map.off("mouseleave", layerId, handlers.mouseleave);
  handlersByLayer.delete(layerId);
}

function bindMapLayerHandlers(
  map: maplibregl.Map,
  layerId: string,
  handlers: MapLayerHandlers | undefined,
  handlersByLayer: Map<string, MapLayerHandlers>,
  includeContextMenu = true
) {
  if (!handlers || handlersByLayer.has(layerId)) return;
  map.on("click", layerId, handlers.click);
  if (includeContextMenu && handlers.contextmenu) {
    map.on("contextmenu", layerId, handlers.contextmenu);
  }
  map.on("mouseenter", layerId, handlers.mouseenter);
  map.on("mouseleave", layerId, handlers.mouseleave);
  handlersByLayer.set(layerId, handlers);
}

function removeUnexpectedRuntimeArtifacts(
  map: maplibregl.Map,
  prefix: string,
  expectedIds: Set<string>,
  handlersByLayer: Map<string, MapLayerHandlers>
) {
  for (const runtimeLayer of map.getStyle().layers ?? []) {
    if (!runtimeLayer.id.startsWith(prefix) || expectedIds.has(runtimeLayer.id)) continue;
    unbindMapRuntimeLayer(map, runtimeLayer.id, handlersByLayer);
    if (map.getLayer(runtimeLayer.id)) map.removeLayer(runtimeLayer.id);
  }
  for (const runtimeSourceId of Object.keys(map.getStyle().sources ?? {})) {
    if (
      runtimeSourceId.startsWith(prefix)
      && !expectedIds.has(runtimeSourceId)
      && map.getSource(runtimeSourceId)
    ) {
      map.removeSource(runtimeSourceId);
    }
  }
}

function removeRuntimeArtifactsByPrefix(
  map: maplibregl.Map,
  prefix: string,
  handlersByLayer: Map<string, MapLayerHandlers>
) {
  for (const runtimeLayer of map.getStyle().layers ?? []) {
    if (!runtimeLayer.id.startsWith(prefix)) continue;
    unbindMapRuntimeLayer(map, runtimeLayer.id, handlersByLayer);
    if (map.getLayer(runtimeLayer.id)) map.removeLayer(runtimeLayer.id);
  }
  for (const runtimeSourceId of Object.keys(map.getStyle().sources ?? {})) {
    if (runtimeSourceId.startsWith(prefix) && map.getSource(runtimeSourceId)) {
      map.removeSource(runtimeSourceId);
    }
  }
}
