import type { PlatformObjectRecord } from "#shared/objects";
import maplibregl from "maplibre-gl";
import { useEffect, useRef, type MutableRefObject } from "react";
import { mapLayerRuntimeId, type MapObjectPoint } from "../../model/data/mapData";
import { mapLinkMergeEventPosition } from "../../model/data/mapLinkMergeDisplay";
import {
  mapContinuousColorRenderDomain,
  resolvedMapLayerStyle
} from "../../model/layers/mapLayerStyle";
import type {
  MapLayerState,
  MapFunctionValuesBySource,
  MapLoadState,
  MapSelection,
  MapSearchAroundOverlay
} from "../../model/shared/mapTypes";
import type { MapSelectionMenuPosition } from "../../components/selection/MapSelectionContextMenu";
import {
  isMapGeorectifiedImageDisplay,
  isMapGeoshapeDisplay,
  isMapPointDisplay,
} from "../../model/displays/mapDisplays";
import {
  mapFeatureOpacityExpression,
  mapPointDisplayIconProperty,
  mapPointDisplayImageProperty,
  mapPointDisplayLabelProperty,
  mapPointDisplayLayerPrefix,
  mapPointDisplayRadiusExpression,
  mapPointDisplayRadiusProperty,
  mapPointDisplayRotationProperty,
  mapPointDisplayTextSizeExpression,
  mapPointDisplayRuntimeIds
} from "../displays/mapPointDisplayRuntime";
import {
  mapPropertyDomainKey,
  type MapPropertyDomains
} from "./useMapPropertyDomains";
import type { MapAnnotation } from "../../model/annotations/mapAnnotations";
import { mapHitSelection } from "../../model/selection/mapHitSelection";
import {
  mapRecordTimeSpans,
  type MapTimeBinding,
  type MapTimeExtent
} from "../../model/time/mapTime";
import { mapTimeOpacityForSpans } from "../../model/time/mapTimeOpacity";
import { mapLoadingMethodCapability } from "../../model/layers/mapLoadingMethod";
import { configureMapLabelLayer } from "../displays/mapLabelDisplayRuntime";
import { reconcileObjectMapPointPinLayer } from "../displays/mapPointPinRuntime";
import {
  mapPointDisplayFeatureFilter,
  mapPointFeaturesBySelectionKey,
  mapPointSelectionFeatureUpdates,
  mapPointObjectFeatureCollection
} from "../displays/mapPointObjectFeatures";
import {
  moveMapSupplementalDisplayLayers,
  reconcileMapLabelPlacement,
  reconcileMapSupplementalDisplays,
  removeMapRuntimeLayer,
  unbindMapRuntimeLayer,
  type MapLayerHandlers
} from "../displays/mapSupplementalDisplayRuntime";
import type { MapLinkedEventCounts } from "../../model/events/mapEventLabels";
import {
  mapPointLabelFilter,
  reconcileMapObjectHoverLabels
} from "../displays/mapHoverLabelRuntime";

const searchAroundSourceId = "map-search-around-source";
const searchAroundLineLayerId = "map-search-around-lines";
const searchAroundPointLayerId = "map-search-around-points";

type MapLayerRenderCache = {
  experimentalLabels: boolean;
  filteredObjectKeys: Set<string>;
  filteredPointKeys: Set<string>;
  functionValues: MapFunctionValuesBySource | undefined;
  linkedEventCounts: MapLinkedEventCounts | undefined;
  layer: MapLayerState;
  map: maplibregl.Map;
  propertyDomains: MapPropertyDomains;
  selectedKeys: Set<string>;
  selectedTime: number | null;
  selectionFeaturesByKey: ReturnType<typeof mapPointFeaturesBySelectionKey>;
  timeBindings: MapTimeBinding[];
  timeRange: MapTimeExtent | null;
};

export type UseMapLayerRuntimeOptions = {
  experimentalLabels: boolean;
  annotations: MapAnnotation[];
  layers: MapLayerState[];
  filteredObjectKeys: Set<string>;
  filteredPointKeys: Set<string>;
  functionValuesByLayerId: Readonly<
    Record<string, MapFunctionValuesBySource>
  >;
  linkedEventCountsByLayerId?: Readonly<Record<string, MapLinkedEventCounts>>;
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  propertyDomains: MapPropertyDomains;
  selections: MapSelection[];
  searchAroundOverlay: MapSearchAroundOverlay | null;
  selectedTime: number | null;
  timeRange: MapTimeExtent | null;
  timeBindings: MapTimeBinding[];
  selectionEnabled: boolean;
  onHitSelect: (
    selections: MapSelection[],
    annotationIds: string[],
    additive: boolean
  ) => void;
  onSelect: (
    point: MapObjectPoint,
    record?: PlatformObjectRecord,
    additive?: boolean
  ) => void;
  onOpenSelectionMenu: (position: MapSelectionMenuPosition) => void;
  onClearSelection: () => void;
};

export function useMapLayerRuntime({
  experimentalLabels,
  annotations,
  layers,
  filteredObjectKeys,
  filteredPointKeys,
  functionValuesByLayerId,
  linkedEventCountsByLayerId = {},
  loadState,
  mapRef,
  propertyDomains,
  selections,
  searchAroundOverlay,
  selectedTime,
  timeRange,
  timeBindings,
  selectionEnabled,
  onHitSelect,
  onSelect,
  onOpenSelectionMenu,
  onClearSelection
}: UseMapLayerRuntimeOptions) {
  const layersRef = useRef(layers);
  const annotationsRef = useRef(annotations);
  const selectionEnabledRef = useRef(selectionEnabled);
  const onHitSelectRef = useRef(onHitSelect);
  const onSelectRef = useRef(onSelect);
  const onOpenSelectionMenuRef = useRef(onOpenSelectionMenu);
  const onClearSelectionRef = useRef(onClearSelection);
  const searchAroundOverlayRef = useRef(searchAroundOverlay);
  const filteredPointKeysRef = useRef(filteredPointKeys);
  const layerHandlersRef = useRef(new Map<string, MapLayerHandlers>());
  const searchAroundHandlersRef = useRef<MapLayerHandlers | null>(null);
  const layerRenderCacheRef = useRef(new Map<string, MapLayerRenderCache>());
  const layerOrderRevisionRef = useRef("");
  layersRef.current = layers;
  annotationsRef.current = annotations;
  selectionEnabledRef.current = selectionEnabled;
  onHitSelectRef.current = onHitSelect;
  onSelectRef.current = onSelect;
  onOpenSelectionMenuRef.current = onOpenSelectionMenu;
  onClearSelectionRef.current = onClearSelection;
  searchAroundOverlayRef.current = searchAroundOverlay;
  filteredPointKeysRef.current = filteredPointKeys;
  const selectedKeysByObjectTypeId = new Map<string, Set<string>>();
  for (const selection of selections) {
    const key = `${selection.objectTypeId}:${selection.objectId}:${selection.bindingId}`;
    const selectedKeys = selectedKeysByObjectTypeId.get(selection.objectTypeId);
    if (selectedKeys) selectedKeys.add(key);
    else selectedKeysByObjectTypeId.set(selection.objectTypeId, new Set([key]));
  }

  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadState !== "ready") return;
    for (const layer of layers) {
      const sourceId = mapLayerRuntimeId(layer.id, "source");
      const pointLayerId = mapLayerRuntimeId(layer.id, "points");
      const markerLayerId = mapLayerRuntimeId(layer.id, "marker");
      const markerPinLayerId = mapLayerRuntimeId(layer.id, "marker-pin");
      const labelLayerId = mapLayerRuntimeId(layer.id, "labels");
      const style = resolvedMapLayerStyle(layer.style);
      const pointDisplays = style.displays.filter(isMapPointDisplay).filter((display) => (
        mapLoadingMethodCapability(layer, display.loadingMethod, display).effective === "object"
      ));
      const selectedKeys = selectedKeysByObjectTypeId.get(layer.objectType.id) ?? new Set<string>();
      const functionValues = functionValuesByLayerId[layer.id];
      const linkedEventCounts = linkedEventCountsByLayerId[layer.id];
      const publishedTimeSeriesPropertyIds = new Set(
        (layer.objectType.timeSeriesProperties ?? []).map(({ propertyId }) => propertyId)
      );
      const colorPropertyDomain = style.color.mode === "continuous"
        && style.color.valueSource.type === "property"
        ? propertyDomains[mapPropertyDomainKey(layer.id, style.color.valueSource.propertyId)]
        : undefined;
      const continuousColorDomain = mapContinuousColorRenderDomain(
        layer.records,
        layer.style,
        functionValues,
        publishedTimeSeriesPropertyIds,
        colorPropertyDomain
      ) ?? undefined;
      const cached = layerRenderCacheRef.current.get(layer.id);
      const source = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
      if (
        source
        && cached
        && sameMapLayerRenderInputs(cached, {
          experimentalLabels,
          filteredObjectKeys,
          filteredPointKeys,
          functionValues,
          linkedEventCounts,
          layer,
          map,
          propertyDomains,
          selectedTime,
          timeBindings,
          timeRange
        })
      ) {
        if (sameStringSet(cached.selectedKeys, selectedKeys)) continue;
        const selectionSensitiveSupplementalDisplay = style.displays.some((display) => (
          isMapGeoshapeDisplay(display)
          || isMapGeorectifiedImageDisplay(display)
          || (isMapPointDisplay(display) && display.cluster.enabled)
        ));
        if (!selectionSensitiveSupplementalDisplay && typeof source.updateData === "function") {
          const updates = mapPointSelectionFeatureUpdates(
            cached.selectionFeaturesByKey,
            cached.selectedKeys,
            selectedKeys
          );
          if (updates.length) source.updateData({ update: updates });
          cached.selectedKeys = new Set(selectedKeys);
          continue;
        }
      }
      const primaryDisplay = pointDisplays[0];
      const primaryRadius = primaryDisplay
        ? mapPointDisplayRadiusExpression(
            primaryDisplay.id,
            primaryDisplay.type === "circle"
              && primaryDisplay.radiusStyle.mode === "ontology-meters"
              ? "meters"
              : "pixels"
          )
        : style.radius;
      const primaryFilter = mapPointDisplayFeatureFilter(primaryDisplay?.id ?? "");
      const layerTimeBindings = timeBindings.filter(
        (binding) => binding.layerId === layer.id
      );
      const objectOpacityById = style.opacityStyle.mode === "fixed"
        || selectedTime === null
        || !layerTimeBindings.length
        ? new Map<string, number>()
        : new Map(layer.records.map((record) => [
            record.objectId,
            mapTimeOpacityForSpans(
              selectedTime,
              mapRecordTimeSpans(record, layerTimeBindings),
              style.opacityStyle,
              style.opacity
            )
          ]));
      const data = mapPointObjectFeatureCollection({
        layer,
        displays: pointDisplays,
        selectedPointKeys: selectedKeys,
        filteredPointKeys,
        filteredObjectKeys,
        objectOpacityById,
        functionValues,
        continuousColorDomain,
        linkedEventCounts,
        selectedTime
      });
      if (source) source.setData(data);
      else map.addSource(sourceId, { type: "geojson", data });
      if (!map.getLayer(pointLayerId)) {
        map.addLayer({
          id: pointLayerId,
          type: "circle",
          source: sourceId,
          filter: primaryFilter,
          paint: {
            "circle-radius": primaryRadius,
            "circle-color": ["get", "markerColor"],
            "circle-opacity": [
              "case",
              ["==", primaryDisplay?.type ?? "circle", "icon"],
              primaryDisplay?.shape === "none" ? 0 : mapFeatureOpacityExpression(),
              ["==", primaryDisplay?.type ?? "circle", "circle"],
              mapFeatureOpacityExpression(),
              0,
            ],
            "circle-stroke-color": "#ffffff",
            "circle-stroke-opacity": mapFeatureOpacityExpression(),
            "circle-stroke-width": [
              "case",
              ["==", primaryDisplay?.type ?? "circle", "icon"],
              primaryDisplay?.shape === "none" ? 0 : 1.5,
              ["!=", primaryDisplay?.type ?? "circle", "circle"],
              0,
              ["boolean", ["get", "selected"], false],
              3,
              1.5
            ]
          }
        });
      }
      if (!map.getLayer(markerLayerId)) {
        map.addLayer({
          id: markerLayerId,
          type: "symbol",
          source: sourceId,
          filter: primaryFilter,
          layout: {
            "text-field": ["get", "markerGlyph"],
            "text-rotate": ["get", "markerRotation"],
            "icon-image": ["get", "markerImage"],
            "icon-rotate": ["get", "markerRotation"],
            "icon-size": primaryDisplay
              ? ["/", mapPointDisplayRadiusExpression(primaryDisplay.id), 16]
              : style.radius / 16,
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
            "text-size": primaryDisplay
              ? mapPointDisplayTextSizeExpression(primaryDisplay.id)
              : style.radius * 2.8,
            "text-allow-overlap": true,
            "text-ignore-placement": true
          },
          paint: {
            "text-color": primaryDisplay?.shape === "none"
              ? ["get", "markerColor"]
              : "#ffffff",
            "text-halo-color": "#ffffff",
            "text-halo-width": 1.5,
            "text-opacity": mapFeatureOpacityExpression(),
            "icon-opacity": mapFeatureOpacityExpression()
          }
        });
      }
      if (!map.getLayer(labelLayerId)) {
        map.addLayer({
          id: labelLayerId,
          type: "symbol",
          source: sourceId,
          filter: primaryFilter,
          layout: {
            "text-field": ["get", "label"],
            "text-size": 11,
            "text-offset": [0, 1.35],
            "text-anchor": "top",
            "text-optional": true
          },
          paint: {
            "text-color": "#182026",
            "text-halo-color": "#ffffff",
            "text-halo-width": 1.4,
            "text-opacity": mapFeatureOpacityExpression()
          }
        });
      }
      map.setFilter(pointLayerId, primaryFilter);
      map.setFilter(markerLayerId, primaryFilter);
      map.setFilter(
        labelLayerId,
        mapPointLabelFilter(
          primaryFilter,
          primaryDisplay?.label.visibility ?? "hidden"
        )
      );
      map.setPaintProperty(pointLayerId, "circle-radius", primaryRadius);
      map.setPaintProperty(pointLayerId, "circle-color", ["get", "markerColor"]);
      map.setPaintProperty(pointLayerId, "circle-opacity", [
        "case",
        ["==", primaryDisplay?.type ?? "circle", "icon"],
        primaryDisplay?.shape === "none" ? 0 : mapFeatureOpacityExpression(),
        ["==", primaryDisplay?.type ?? "circle", "circle"],
        mapFeatureOpacityExpression(),
        0,
      ]);
      map.setPaintProperty(pointLayerId, "circle-stroke-width", [
        "case",
        ["==", primaryDisplay?.type ?? "circle", "icon"],
        primaryDisplay?.shape === "none" ? 0 : 1.5,
        ["!=", primaryDisplay?.type ?? "circle", "circle"],
        0,
        ["boolean", ["get", "selected"], false],
        3,
        1.5
      ]);
      map.setPaintProperty(
        pointLayerId,
        "circle-stroke-opacity",
        mapFeatureOpacityExpression()
      );
      map.setLayoutProperty(
        markerLayerId,
        "text-size",
        primaryDisplay
          ? mapPointDisplayTextSizeExpression(primaryDisplay.id)
          : style.radius * 2.8
      );
      map.setLayoutProperty(markerLayerId, "text-field", ["get", "markerGlyph"]);
      map.setLayoutProperty(markerLayerId, "text-rotate", ["get", "markerRotation"]);
      map.setLayoutProperty(markerLayerId, "icon-image", ["get", "markerImage"]);
      map.setLayoutProperty(markerLayerId, "icon-rotate", ["get", "markerRotation"]);
      map.setLayoutProperty(
        markerLayerId,
        "icon-size",
        primaryDisplay
          ? ["/", mapPointDisplayRadiusExpression(primaryDisplay.id), 16]
          : style.radius / 16
      );
      map.setPaintProperty(
        markerLayerId,
        "text-color",
        primaryDisplay?.shape === "none" ? ["get", "markerColor"] : "#ffffff"
      );
      map.setPaintProperty(markerLayerId, "text-opacity", mapFeatureOpacityExpression());
      map.setPaintProperty(markerLayerId, "icon-opacity", mapFeatureOpacityExpression());
      reconcileObjectMapPointPinLayer(map, {
        id: markerPinLayerId,
        source: sourceId,
        filter: primaryFilter,
        size: primaryDisplay
          ? mapPointDisplayTextSizeExpression(primaryDisplay.id)
          : style.radius * 2.8,
        visible: Boolean(
          layer.visible
          && primaryDisplay?.visible !== false
          && primaryDisplay?.cluster.enabled !== true
          && primaryDisplay?.type === "icon"
          && primaryDisplay.shape === "pin"
        ),
        minZoom: style.markerZoom.min,
        maxZoom: style.markerZoom.max
      });
      configureMapLabelLayer(map, labelLayerId, style.label, ["get", "label"]);
      map.setPaintProperty(labelLayerId, "text-opacity", mapFeatureOpacityExpression());
      map.setLayerZoomRange(pointLayerId, style.markerZoom.min, style.markerZoom.max);
      map.setLayerZoomRange(markerLayerId, style.markerZoom.min, style.markerZoom.max);
      map.setLayerZoomRange(
        labelLayerId,
        style.label.zoom?.min ?? 0,
        style.label.zoom?.max ?? 24
      );
      reconcileMapLabelPlacement(map, labelLayerId, experimentalLabels);
      map.setLayoutProperty(
        pointLayerId,
        "visibility",
          layer.visible
          && Boolean(primaryDisplay)
          && primaryDisplay?.visible !== false
          && primaryDisplay?.cluster.enabled !== true
          && (
            primaryDisplay?.type === "circle"
            || (primaryDisplay?.type === "icon" && primaryDisplay.shape !== "none")
          )
          ? "visible"
          : "none"
      );
      map.setLayoutProperty(
        markerLayerId,
        "visibility",
          layer.visible
          && Boolean(primaryDisplay)
          && primaryDisplay?.visible !== false
          && primaryDisplay?.cluster.enabled !== true
          && primaryDisplay?.type === "icon"
          ? "visible"
          : "none"
      );
      map.setLayoutProperty(
        labelLayerId,
        "visibility",
          layer.visible
          && Boolean(primaryDisplay)
          && primaryDisplay?.visible !== false
          && primaryDisplay?.cluster.enabled !== true
          && primaryDisplay?.label.visibility !== "hidden"
          ? "visible"
          : "none"
      );
      if (!layerHandlersRef.current.has(pointLayerId)) {
        const handlers: MapLayerHandlers = {
          click: () => undefined,
          mouseenter: (event) => {
            const layerId = String(event.features?.[0]?.properties?.layerId ?? "");
            const activeLayer = layersRef.current.find(
              (candidate) => candidate.id === layerId
            );
            const objectId = String(
              event.features?.[0]?.properties?.objectId ?? ""
            ).trim();
            if (activeLayer && objectId) {
              reconcileMapObjectHoverLabels(map, activeLayer, objectId);
            }
            if (activeLayer?.locked) {
              map.getCanvas().style.cursor = "";
              return;
            }
            map.getCanvas().style.cursor = mapFeatureBoolean(
              event.features?.[0]?.properties?.filtered
            )
              ? ""
              : "pointer";
          },
          mouseleave: () => {
            const activeLayer = layersRef.current.find(
              (candidate) => candidate.id === layer.id
            );
            if (activeLayer) reconcileMapObjectHoverLabels(map, activeLayer);
            map.getCanvas().style.cursor = "";
          }
        };
        map.on("click", pointLayerId, handlers.click);
        if (handlers.contextmenu) {
          map.on("contextmenu", pointLayerId, handlers.contextmenu);
        }
        map.on("mouseenter", pointLayerId, handlers.mouseenter);
        map.on("mouseleave", pointLayerId, handlers.mouseleave);
        layerHandlersRef.current.set(pointLayerId, handlers);
      }

      const primaryHandlers = layerHandlersRef.current.get(pointLayerId);
      for (const display of pointDisplays.slice(1)) {
        const ids = mapPointDisplayRuntimeIds(layer.id, display.id);
        const labelProperty = mapPointDisplayLabelProperty(display.id);
        const displayFilter = mapPointDisplayFeatureFilter(display.id);
        if (!map.getLayer(ids.circle)) {
          map.addLayer({
            id: ids.circle,
            type: "circle",
            source: sourceId,
            filter: displayFilter,
            paint: {
              "circle-radius": mapPointDisplayRadiusExpression(
                display.id,
                display.type === "circle" && display.radiusStyle.mode === "ontology-meters"
                  ? "meters"
                  : "pixels"
              ),
              "circle-color": ["get", "markerColor"],
              "circle-opacity": mapFeatureOpacityExpression(),
              "circle-stroke-color": "#ffffff",
              "circle-stroke-opacity": mapFeatureOpacityExpression(),
              "circle-stroke-width": [
                "case",
                ["boolean", ["get", "selected"], false],
                3,
                1.5
              ]
            }
          });
        }
        if (!map.getLayer(ids.icon)) {
          map.addLayer({
            id: ids.icon,
            type: "symbol",
            source: sourceId,
            filter: displayFilter,
            layout: {
              "text-field": ["get", mapPointDisplayIconProperty(display.id)],
              "text-rotate": ["get", mapPointDisplayRotationProperty(display.id)],
              "icon-image": ["get", mapPointDisplayImageProperty(display.id)],
              "icon-rotate": ["get", mapPointDisplayRotationProperty(display.id)],
              "icon-size": ["/", mapPointDisplayRadiusExpression(display.id), 16],
              "icon-allow-overlap": true,
              "icon-ignore-placement": true,
              "text-size": mapPointDisplayTextSizeExpression(display.id),
              "text-allow-overlap": true,
              "text-ignore-placement": true
            },
            paint: {
              "text-color": display.shape === "none" ? ["get", "markerColor"] : "#ffffff",
              "text-halo-color": "#ffffff",
              "text-halo-width": 1.5,
              "text-opacity": mapFeatureOpacityExpression(),
              "icon-opacity": mapFeatureOpacityExpression()
            }
          });
        }
        if (!map.getLayer(ids.label)) {
          map.addLayer({
            id: ids.label,
            type: "symbol",
            source: sourceId,
            filter: displayFilter,
            layout: {
              "text-field": ["get", labelProperty],
              "text-size": 11,
              "text-offset": [0, 1.35],
              "text-anchor": "top",
              "text-optional": true
            },
            paint: {
              "text-color": "#182026",
              "text-halo-color": "#ffffff",
              "text-halo-width": 1.4,
              "text-opacity": mapFeatureOpacityExpression()
            }
          });
        }
        map.setFilter(ids.circle, displayFilter);
        map.setFilter(ids.icon, displayFilter);
        map.setFilter(
          ids.label,
          mapPointLabelFilter(
            displayFilter,
            display.label.visibility
          )
        );
        map.setPaintProperty(
          ids.circle,
          "circle-radius",
          mapPointDisplayRadiusExpression(
            display.id,
            display.type === "circle" && display.radiusStyle.mode === "ontology-meters"
              ? "meters"
              : "pixels"
          )
        );
        map.setLayoutProperty(
          ids.icon,
          "text-field",
          ["get", mapPointDisplayIconProperty(display.id)]
        );
        map.setLayoutProperty(
          ids.icon,
          "text-rotate",
          ["get", mapPointDisplayRotationProperty(display.id)]
        );
        map.setLayoutProperty(
          ids.icon,
          "icon-image",
          ["get", mapPointDisplayImageProperty(display.id)]
        );
        map.setLayoutProperty(
          ids.icon,
          "icon-rotate",
          ["get", mapPointDisplayRotationProperty(display.id)]
        );
        map.setLayoutProperty(
          ids.icon,
          "icon-size",
          ["/", mapPointDisplayRadiusExpression(display.id), 16]
        );
        map.setPaintProperty(
          ids.icon,
          "text-color",
          display.shape === "none" ? ["get", "markerColor"] : "#ffffff"
        );
        map.setLayoutProperty(
          ids.icon,
          "text-size",
          mapPointDisplayTextSizeExpression(display.id)
        );
        map.setPaintProperty(ids.circle, "circle-opacity", mapFeatureOpacityExpression());
        map.setPaintProperty(
          ids.circle,
          "circle-stroke-opacity",
          mapFeatureOpacityExpression()
        );
        map.setPaintProperty(ids.icon, "text-opacity", mapFeatureOpacityExpression());
        map.setPaintProperty(ids.icon, "icon-opacity", mapFeatureOpacityExpression());
        reconcileObjectMapPointPinLayer(map, {
          id: ids.pin,
          source: sourceId,
          filter: displayFilter,
          size: mapPointDisplayTextSizeExpression(display.id),
          visible: Boolean(
            layer.visible
            && display.visible
            && !display.cluster.enabled
            && display.type === "icon"
            && display.shape === "pin"
          ),
          minZoom: display.zoom.min,
          maxZoom: display.zoom.max
        });
        configureMapLabelLayer(
          map,
          ids.label,
          display.label,
          ["get", labelProperty]
        );
        map.setPaintProperty(ids.label, "text-opacity", mapFeatureOpacityExpression());
        map.setLayerZoomRange(ids.circle, display.zoom.min, display.zoom.max);
        map.setLayerZoomRange(ids.icon, display.zoom.min, display.zoom.max);
        map.setLayerZoomRange(
          ids.label,
          display.label.zoom?.min ?? 0,
          display.label.zoom?.max ?? 24
        );
        reconcileMapLabelPlacement(map, ids.label, experimentalLabels);
        map.setLayoutProperty(
          ids.circle,
          "visibility",
          layer.visible
            && display.visible
            && !display.cluster.enabled
            && (
              display.type === "circle"
              || (display.type === "icon" && display.shape !== "none")
            )
            ? "visible"
            : "none"
        );
        map.setLayoutProperty(
          ids.icon,
          "visibility",
          layer.visible && display.visible && display.type === "icon" ? "visible" : "none"
        );
        map.setLayoutProperty(
          ids.label,
          "visibility",
          layer.visible
            && display.visible
            && !display.cluster.enabled
            && display.label.visibility !== "hidden"
            ? "visible"
            : "none"
        );
        if (primaryHandlers && !layerHandlersRef.current.has(ids.circle)) {
          map.on("click", ids.circle, primaryHandlers.click);
          if (primaryHandlers.contextmenu) {
            map.on("contextmenu", ids.circle, primaryHandlers.contextmenu);
          }
          map.on("mouseenter", ids.circle, primaryHandlers.mouseenter);
          map.on("mouseleave", ids.circle, primaryHandlers.mouseleave);
          layerHandlersRef.current.set(ids.circle, primaryHandlers);
        }
        if (primaryHandlers && !layerHandlersRef.current.has(ids.icon)) {
          map.on("click", ids.icon, primaryHandlers.click);
          if (primaryHandlers.contextmenu) {
            map.on("contextmenu", ids.icon, primaryHandlers.contextmenu);
          }
          map.on("mouseenter", ids.icon, primaryHandlers.mouseenter);
          map.on("mouseleave", ids.icon, primaryHandlers.mouseleave);
          layerHandlersRef.current.set(ids.icon, primaryHandlers);
        }
        if (primaryHandlers && !layerHandlersRef.current.has(ids.pin)) {
          map.on("click", ids.pin, primaryHandlers.click);
          map.on("mouseenter", ids.pin, primaryHandlers.mouseenter);
          map.on("mouseleave", ids.pin, primaryHandlers.mouseleave);
          layerHandlersRef.current.set(ids.pin, primaryHandlers);
        }
      }

      const expectedDisplayLayerIds = new Set(pointDisplays.slice(1).flatMap((display) => {
        const ids = mapPointDisplayRuntimeIds(layer.id, display.id);
        return [ids.circle, ids.pin, ids.icon, ids.label];
      }));
      for (const runtimeLayer of map.getStyle().layers ?? []) {
        if (
          runtimeLayer.id.startsWith(mapPointDisplayLayerPrefix(layer.id))
          && !expectedDisplayLayerIds.has(runtimeLayer.id)
        ) {
          unbindMapRuntimeLayer(map, runtimeLayer.id, layerHandlersRef.current);
          map.removeLayer(runtimeLayer.id);
        }
      }

      reconcileMapSupplementalDisplays({
        experimentalLabels,
        filteredObjectKeys,
        filteredPointKeys,
        functionValues,
        continuousColorDomain,
        handlersByLayer: layerHandlersRef.current,
        layer,
        map,
        objectOpacityById,
        primaryHandlers: primaryHandlers ?? undefined,
        propertyDomainFor: (propertyId) => (
          propertyDomains[mapPropertyDomainKey(layer.id, propertyId)]
        ),
        selectedKeys,
        selectedTime,
        style,
        timeRange
      });
      layerRenderCacheRef.current.set(layer.id, {
        experimentalLabels,
        filteredObjectKeys,
        filteredPointKeys,
        functionValues,
        linkedEventCounts,
        layer,
        map,
        propertyDomains,
        selectedKeys: new Set(selectedKeys),
        selectedTime,
        selectionFeaturesByKey: mapPointFeaturesBySelectionKey(data),
        timeBindings,
        timeRange
      });
    }
    const activeLayerIds = new Set(layers.map((layer) => layer.id));
    for (const layerId of layerRenderCacheRef.current.keys()) {
      if (!activeLayerIds.has(layerId)) layerRenderCacheRef.current.delete(layerId);
    }
  }, [
    experimentalLabels,
    filteredObjectKeys,
    functionValuesByLayerId,
    linkedEventCountsByLayerId,
    filteredPointKeys,
    layers,
    loadState,
    mapRef,
    propertyDomains,
    selectedTime,
    selections,
    timeBindings,
    timeRange
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadState !== "ready") {
      layerOrderRevisionRef.current = "";
      return;
    }
    const orderRevision = mapLayerOrderRevision(layers);
    if (orderRevision === layerOrderRevisionRef.current) return;
    layerOrderRevisionRef.current = orderRevision;
    for (const layer of layers) {
      const pointLayerId = mapLayerRuntimeId(layer.id, "points");
      const markerLayerId = mapLayerRuntimeId(layer.id, "marker");
      const markerPinLayerId = mapLayerRuntimeId(layer.id, "marker-pin");
      const labelLayerId = mapLayerRuntimeId(layer.id, "labels");
      if (map.getLayer(pointLayerId)) map.moveLayer(pointLayerId);
      if (map.getLayer(markerPinLayerId)) map.moveLayer(markerPinLayerId);
      if (map.getLayer(markerLayerId)) map.moveLayer(markerLayerId);
      if (map.getLayer(labelLayerId)) map.moveLayer(labelLayerId);
      moveMapSupplementalDisplayLayers(map, layer);
    }
  }, [layers, loadState, mapRef]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadState !== "ready") return;
    const hitSelection = (event: maplibregl.MapMouseEvent) => mapHitSelection(
      layersRef.current,
      annotationsRef.current,
      map.queryRenderedFeatures(event.point)
    );
    const handleClick = (event: maplibregl.MapMouseEvent) => {
      if (!selectionEnabledRef.current) return;
      const hits = hitSelection(event);
      if (hits.external) return;
      if (!hits.objects.length && !hits.annotations.length) {
        onClearSelectionRef.current();
        return;
      }
      onHitSelectRef.current(
        hits.objects,
        hits.annotations,
        Boolean(event.originalEvent.ctrlKey || event.originalEvent.metaKey)
      );
    };
    const handleContextMenu = (event: maplibregl.MapMouseEvent) => {
      if (!selectionEnabledRef.current) return;
      const hits = hitSelection(event);
      if (hits.external) return;
      if (!hits.objects.length && !hits.annotations.length) return;
      event.preventDefault();
      onHitSelectRef.current(hits.objects, hits.annotations, false);
      const canvas = map.getCanvas();
      onOpenSelectionMenuRef.current({
        x: event.point.x,
        y: Math.max(8, Math.min(event.point.y, canvas.clientHeight - 220)),
        align: event.point.x > canvas.clientWidth - 520 ? "right" : "left"
      });
    };
    map.on("click", handleClick);
    map.on("contextmenu", handleContextMenu);
    return () => {
      map.off("click", handleClick);
      map.off("contextmenu", handleContextMenu);
    };
  }, [loadState, mapRef]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadState !== "ready") return;
    if (!searchAroundOverlay) {
      const source = map.getSource(searchAroundSourceId) as maplibregl.GeoJSONSource | undefined;
      source?.setData({ type: "FeatureCollection", features: [] });
      if (map.getLayer(searchAroundPointLayerId)) {
        map.setLayoutProperty(searchAroundPointLayerId, "visibility", "none");
      }
      if (map.getLayer(searchAroundLineLayerId)) {
        map.setLayoutProperty(searchAroundLineLayerId, "visibility", "none");
      }
      return;
    }
    const data = {
      type: "FeatureCollection" as const,
      features: [
        ...(searchAroundOverlay.kind === "link" ? searchAroundOverlay.results.map((result) => ({
          type: "Feature" as const,
          id: result.point.id,
          geometry: {
            type: "LineString" as const,
            coordinates: [
              [searchAroundOverlay.origin.longitude, searchAroundOverlay.origin.latitude],
              [result.point.longitude, result.point.latitude]
            ]
          },
          properties: { kind: "relationship", resultId: result.point.id }
        })) : []),
        ...searchAroundOverlay.results.map((result) => ({
          type: "Feature" as const,
          id: `related:${result.point.id}`,
          geometry: {
            type: "Point" as const,
            coordinates: [result.point.longitude, result.point.latitude]
          },
          properties: { kind: "related-object", resultId: result.point.id }
        })),
        ...(searchAroundOverlay.kind === "merged-link"
          ? searchAroundOverlay.eventMarkers.flatMap((marker) => {
              const coordinates = mapLinkMergeEventPosition(marker, selectedTime);
              return coordinates ? [{
                type: "Feature" as const,
                id: marker.id,
                geometry: { type: "Point" as const, coordinates },
                properties: { kind: "merged-event", intermediaryId: marker.objectId }
              }] : [];
            })
          : [])
      ]
    };
    const source = map.getSource(searchAroundSourceId) as maplibregl.GeoJSONSource | undefined;
    if (source) source.setData(data);
    else map.addSource(searchAroundSourceId, { type: "geojson", data });
    if (!map.getLayer(searchAroundLineLayerId)) {
      map.addLayer({
        id: searchAroundLineLayerId,
        type: "line",
        source: searchAroundSourceId,
        filter: ["==", ["get", "kind"], "relationship"],
        paint: {
          "line-color": "#8f398f",
          "line-opacity": 0.74,
          "line-width": 2,
          "line-dasharray": [2, 1.5]
        }
      });
    }
    if (!map.getLayer(searchAroundPointLayerId)) {
      map.addLayer({
        id: searchAroundPointLayerId,
        type: "circle",
        source: searchAroundSourceId,
        filter: ["==", ["get", "kind"], "related-object"],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 2, 5, 12, 8],
          "circle-color": "#8f398f",
          "circle-opacity": 0.96,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2
        }
      });
    }
    map.setLayoutProperty(searchAroundLineLayerId, "visibility", "visible");
    map.setLayoutProperty(searchAroundPointLayerId, "visibility", "visible");
    if (!searchAroundHandlersRef.current) {
      const handlers: MapLayerHandlers = {
        click: (event) => {
          const resultId = String(event.features?.[0]?.properties?.resultId ?? "");
          const result = searchAroundOverlayRef.current?.results.find(
            (candidate) => candidate.point.id === resultId
          );
          if (result) onSelectRef.current(result.point, result.record);
        },
        mouseenter: () => {
          map.getCanvas().style.cursor = "pointer";
        },
        mouseleave: () => {
          map.getCanvas().style.cursor = "";
        }
      };
      map.on("click", searchAroundPointLayerId, handlers.click);
      map.on("mouseenter", searchAroundPointLayerId, handlers.mouseenter);
      map.on("mouseleave", searchAroundPointLayerId, handlers.mouseleave);
      searchAroundHandlersRef.current = handlers;
    }
  }, [loadState, mapRef, searchAroundOverlay, selectedTime]);

  function removeRuntimeLayer(layerId: string) {
    const map = mapRef.current;
    if (!map) return;
    removeMapRuntimeLayer(map, layerId, layerHandlersRef.current);
    layerRenderCacheRef.current.delete(layerId);
  }

  return { removeRuntimeLayer };
}

function mapFeatureBoolean(value: unknown): boolean {
  return value === true || value === "true" || value === 1 || value === "1";
}

function sameMapLayerRenderInputs(
  cached: MapLayerRenderCache,
  next: Omit<MapLayerRenderCache, "selectedKeys" | "selectionFeaturesByKey">
): boolean {
  return cached.experimentalLabels === next.experimentalLabels
    && cached.filteredObjectKeys === next.filteredObjectKeys
    && cached.filteredPointKeys === next.filteredPointKeys
    && cached.functionValues === next.functionValues
    && cached.linkedEventCounts === next.linkedEventCounts
    && cached.layer === next.layer
    && cached.map === next.map
    && cached.propertyDomains === next.propertyDomains
    && cached.selectedTime === next.selectedTime
    && cached.timeBindings === next.timeBindings
    && cached.timeRange === next.timeRange;
}

function sameStringSet(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  if (left.size !== right.size) return false;
  for (const value of left) {
    if (!right.has(value)) return false;
  }
  return true;
}

function mapLayerOrderRevision(layers: readonly MapLayerState[]): string {
  return layers.map((layer) => {
    const displays = resolvedMapLayerStyle(layer.style).displays;
    return `${layer.id}[${displays.map((display) => (
      `${display.type}:${display.id}:${isMapPointDisplay(display) && display.cluster.enabled ? "cluster" : ""}`
    )).join(",")}]`;
  }).join("|");
}

