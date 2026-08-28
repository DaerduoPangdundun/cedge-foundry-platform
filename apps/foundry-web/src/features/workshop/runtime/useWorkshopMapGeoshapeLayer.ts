import maplibregl from "maplibre-gl";
import { useEffect, type RefObject } from "react";
import type { WorkshopLocalMapLayerRuntime } from "../model/localMapRuntime";
import type { WorkshopMapGeoJsonGeometry, WorkshopMapGeoshape } from "../model/mapRuntime";

export function useWorkshopMapGeoshapeLayer(options: {
  advancedSelectionEnabled: boolean;
  geoshapes: readonly WorkshopMapGeoshape[];
  layers: readonly WorkshopLocalMapLayerRuntime[];
  mapRef: RefObject<maplibregl.Map | null>;
  onLayerObjectSelect?: (
    layerId: string,
    objectId: string,
    objectTypeId: string,
    additive: boolean
  ) => void;
  selectableObjectTypeId?: string;
  selectObject: (objectId: string, objectTypeId: string, additive: boolean) => void;
}): void {
  useEffect(() => {
    const map = options.mapRef.current;
    if (!map) return undefined;
    const sourceId = "workshop-local-map-geoshapes";
    const fillLayerId = `${sourceId}-fill`;
    const lineLayerId = `${sourceId}-line`;
    const arrowLayerId = `${sourceId}-arrows`;
    const pointLayerId = `${sourceId}-point`;
    const interactiveLayerIds = [fillLayerId, lineLayerId, pointLayerId, arrowLayerId] as const;
    let hoverPopup: maplibregl.Popup | null = null;
    const data = {
      type: "FeatureCollection" as const,
      features: options.geoshapes.flatMap(workshopMapGeoshapeFeatures)
    };
    const handleFeatureClick = (event: maplibregl.MapLayerMouseEvent) => {
      const properties = event.features?.[0]?.properties;
      const objectId = typeof properties?.objectId === "string" ? properties.objectId : undefined;
      const objectTypeId = typeof properties?.objectTypeId === "string" ? properties.objectTypeId : undefined;
      const layerId = typeof properties?.layerId === "string" ? properties.layerId : undefined;
      if (!objectId || !objectTypeId) return;
      const layer = layerId ? options.layers.find((candidate) => candidate.id === layerId) : undefined;
      if (layer?.locked) return;
      if (!layer && options.selectableObjectTypeId && objectTypeId !== options.selectableObjectTypeId) return;
      const additive = options.advancedSelectionEnabled && Boolean(
        event.originalEvent.ctrlKey || event.originalEvent.metaKey || event.originalEvent.shiftKey
      );
      options.selectObject(objectId, objectTypeId, additive);
      if (layerId) options.onLayerObjectSelect?.(layerId, objectId, objectTypeId, Boolean(
        event.originalEvent.ctrlKey || event.originalEvent.metaKey || event.originalEvent.shiftKey
      ));
    };
    const handleFeatureEnter = (event: maplibregl.MapLayerMouseEvent) => {
      const tooltip = event.features?.[0]?.properties?.tooltip;
      if (typeof tooltip !== "string" || !tooltip.trim()) return;
      map.getCanvas().style.cursor = "pointer";
      hoverPopup?.remove();
      hoverPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false })
        .setLngLat(event.lngLat)
        .setText(tooltip)
        .addTo(map);
    };
    const handleFeatureLeave = () => {
      map.getCanvas().style.cursor = "";
      hoverPopup?.remove();
      hoverPopup = null;
    };
    const synchronize = () => {
      if (!map.isStyleLoaded()) return;
      const source = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
      if (source) source.setData(data);
      else map.addSource(sourceId, { type: "geojson", data });
      addGeoshapeLayers(map, sourceId, { fillLayerId, lineLayerId, arrowLayerId, pointLayerId });
      for (const layerId of interactiveLayerIds) {
        map.off("click", layerId, handleFeatureClick);
        map.off("mouseenter", layerId, handleFeatureEnter);
        map.off("mouseleave", layerId, handleFeatureLeave);
        map.on("click", layerId, handleFeatureClick);
        map.on("mouseenter", layerId, handleFeatureEnter);
        map.on("mouseleave", layerId, handleFeatureLeave);
      }
    };
    synchronize();
    map.on("style.load", synchronize);
    return () => {
      map.off("style.load", synchronize);
      hoverPopup?.remove();
      for (const layerId of interactiveLayerIds) {
        map.off("click", layerId, handleFeatureClick);
        map.off("mouseenter", layerId, handleFeatureEnter);
        map.off("mouseleave", layerId, handleFeatureLeave);
      }
    };
  }, [
    options.advancedSelectionEnabled,
    options.geoshapes,
    options.layers,
    options.mapRef,
    options.onLayerObjectSelect,
    options.selectableObjectTypeId,
    options.selectObject
  ]);
}

function addGeoshapeLayers(
  map: maplibregl.Map,
  sourceId: string,
  ids: { fillLayerId: string; lineLayerId: string; arrowLayerId: string; pointLayerId: string }
): void {
  if (!map.getLayer(ids.fillLayerId)) map.addLayer({
    id: ids.fillLayerId,
    type: "fill",
    source: sourceId,
    filter: ["all", ["==", ["geometry-type"], "Polygon"], ["!=", ["get", "fill"], false]],
    paint: {
      "fill-color": ["coalesce", ["get", "color"], "#137cbd"],
      "fill-opacity": ["*", ["coalesce", ["get", "opacity"], 1], ["case", ["==", ["get", "selected"], true], 0.5, 0.25]]
    }
  });
  if (!map.getLayer(ids.lineLayerId)) map.addLayer({
    id: ids.lineLayerId,
    type: "line",
    source: sourceId,
    filter: ["any", ["==", ["geometry-type"], "LineString"], ["==", ["geometry-type"], "Polygon"]],
    paint: {
      "line-color": ["coalesce", ["get", "color"], "#137cbd"],
      "line-width": ["coalesce", ["get", "size"], 2],
      "line-dasharray": ["match", ["get", "strokeStyle"], "dashed", ["literal", [3, 2]], "dotted", ["literal", [0.5, 1.5]], ["literal", [1, 0]]],
      "line-opacity": ["*", ["coalesce", ["get", "opacity"], 1], ["case", ["==", ["get", "selected"], true], 1, 0.85]]
    }
  });
  if (!map.getLayer(ids.arrowLayerId)) map.addLayer({
    id: ids.arrowLayerId,
    type: "symbol",
    source: sourceId,
    filter: ["all", ["==", ["geometry-type"], "LineString"], ["==", ["get", "arrows"], true]],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 80,
      "text-field": "▶",
      "text-size": ["max", 12, ["*", ["coalesce", ["get", "size"], 2], 6]],
      "text-keep-upright": false,
      "text-allow-overlap": true
    },
    paint: {
      "text-color": ["coalesce", ["get", "color"], "#137cbd"],
      "text-halo-color": "#ffffff",
      "text-halo-width": 1,
      "text-opacity": ["coalesce", ["get", "opacity"], 1]
    }
  });
  if (!map.getLayer(ids.pointLayerId)) map.addLayer({
    id: ids.pointLayerId,
    type: "circle",
    source: sourceId,
    filter: ["==", ["geometry-type"], "Point"],
    paint: {
      "circle-color": ["coalesce", ["get", "color"], "#137cbd"],
      "circle-radius": ["coalesce", ["get", "size"], 8],
      "circle-opacity": ["*", ["coalesce", ["get", "opacity"], 1], ["case", ["==", ["get", "selected"], true], 0.95, 0.75]],
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 2
    }
  });
}

function workshopMapGeoshapeFeatures(shape: WorkshopMapGeoshape) {
  return workshopMapGeometryParts(shape.geometry).map((geometry, index) => ({
    type: "Feature" as const,
    id: `${shape.objectTypeId}:${shape.objectId}:${shape.displayId ?? "shape"}:${shape.trackSegmentIndex ?? 0}:${index}`,
    properties: {
      objectId: shape.objectId,
      objectTypeId: shape.objectTypeId,
      ...(shape.layerId ? { layerId: shape.layerId } : {}),
      ...(shape.displayId ? { displayId: shape.displayId } : {}),
      color: shape.color ?? "#137cbd",
      ...(shape.size !== undefined ? { size: shape.size } : {}),
      ...(shape.strokeStyle ? { strokeStyle: shape.strokeStyle } : {}),
      ...(shape.fill !== undefined ? { fill: shape.fill } : {}),
      ...(shape.arrows !== undefined ? { arrows: shape.arrows } : {}),
      ...(shape.opacity !== undefined ? { opacity: shape.opacity } : {}),
      ...(shape.tooltip ? { tooltip: shape.tooltip } : {}),
      selected: shape.selected === true,
      title: shape.title
    },
    geometry
  }));
}

function workshopMapGeometryParts(
  geometry: WorkshopMapGeoJsonGeometry
): Exclude<WorkshopMapGeoJsonGeometry, { type: "GeometryCollection" }>[] {
  return geometry.type === "GeometryCollection"
    ? geometry.geometries.flatMap(workshopMapGeometryParts)
    : [geometry];
}
