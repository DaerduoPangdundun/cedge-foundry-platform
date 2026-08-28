import maplibregl, { type ExpressionSpecification } from "maplibre-gl";
import { useEffect, useRef, type MutableRefObject } from "react";
import {
  isMapGeoshapeDisplay,
  isMapPointDisplay,
  mapPointGeometrySourceForObjectType,
  type MapResolvedPointDisplay
} from "../../model/displays/mapDisplays";
import { mapLoadingMethodCapability } from "../../model/layers/mapLoadingMethod";
import {
  mapCategoricalColor,
  mapIconGlyph,
  resolvedMapLayerStyle
} from "../../model/layers/mapLayerStyle";
import type {
  MapLayerState,
  MapLoadState,
  MapPointColorStyle,
  MapSelection
} from "../../model/shared/mapTypes";
import {
  mapPropertyDomainKey,
  type MapPropertyDomains
} from "./useMapPropertyDomains";
import { mapMetersToPixelsExpression } from "../displays/mapPointDisplayRuntime";

type MutableVectorSource = maplibregl.VectorTileSource & {
  setTiles?: (tiles: string[]) => void;
};

export function useMapObjectTileRuntime(options: {
  layers: MapLayerState[];
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  categoricalCountsByLayerId?: Readonly<
    Record<string, Readonly<Record<string, number>>>
  >;
  propertyDomains?: MapPropertyDomains;
  selections: MapSelection[];
}): void {
  const previousSelectionIds = useRef(new Map<string, Set<string>>());

  useEffect(() => {
    const map = options.mapRef.current;
    if (!map || options.loadState !== "ready") return;
    const expectedSources = new Set<string>();
    const expectedLayers = new Set<string>();
    for (const layer of options.layers) {
      const provider = layer.objectTileProvider;
      if (!provider || layer.objectTileProviderStatus !== "ready") continue;
      const style = resolvedMapLayerStyle(layer.style);
      const pointDisplays = style.displays.filter(isMapPointDisplay).filter((display) => (
        mapLoadingMethodCapability(layer, display.loadingMethod, display).effective === "tile"
      ));
      const geoshapeDisplays = style.displays.filter(isMapGeoshapeDisplay).filter((display) => (
        mapLoadingMethodCapability(layer, display.loadingMethod, display).effective === "tile"
      ));
      if (!pointDisplays.length && !geoshapeDisplays.length) continue;
      const sourceId = mapObjectTileRuntimeSourceId(layer.id);
      const urlTemplate = absoluteMapObjectTileUrlTemplate(provider.urlTemplate);
      expectedSources.add(sourceId);
      const source = map.getSource(sourceId) as MutableVectorSource | undefined;
      if (source) source.setTiles?.([urlTemplate]);
      else {
        map.addSource(sourceId, {
          type: "vector",
          tiles: [urlTemplate],
          minzoom: provider.minZoom,
          maxzoom: provider.maxZoom,
          promoteId: "objectId"
        });
      }
      const color = mapObjectTileColorExpression(
        style.color,
        layer.color,
        options.categoricalCountsByLayerId?.[layer.id],
        style.color.mode === "continuous"
          && style.color.domainMode === "automatic"
          && style.color.valueSource.type === "property"
          ? options.propertyDomains?.[mapPropertyDomainKey(
              layer.id,
              style.color.valueSource.propertyId
            )]
          : undefined
      );
      for (const display of pointDisplays) {
        const ids = mapObjectTileRuntimeLayerIds(layer.id, display.id);
        const geometrySource = mapPointGeometrySourceForObjectType(display, layer.objectType);
        if (geometrySource?.type !== "geopoint") continue;
        const latitudePropertyId = layer.objectType.spatial?.pointBindings.find(
          (binding) => binding.bindingId === geometrySource.bindingId
        )?.latitudePropertyId;
        const pointFilter = [
          "all",
          ["==", ["geometry-type"], "Point"],
          ["==", ["get", "bindingId"], geometrySource.bindingId]
        ] as maplibregl.FilterSpecification;
        Object.values(ids).forEach((id) => expectedLayers.add(id));
        if (!map.getLayer(ids.circle)) {
          map.addLayer({
            id: ids.circle,
            type: "circle",
            source: sourceId,
            "source-layer": provider.sourceLayer,
            metadata: { platformMapLayerId: layer.id, platformObjectTile: true },
            filter: pointFilter,
            paint: {
              "circle-radius": tileRadiusExpression(display, latitudePropertyId),
              "circle-color": color,
              "circle-opacity": style.opacity,
              "circle-stroke-color": "#ffffff",
              "circle-stroke-width": selectedNumber(1.5, 3)
            }
          });
        }
        if (!map.getLayer(ids.icon)) {
          map.addLayer({
            id: ids.icon,
            type: "symbol",
            source: sourceId,
            "source-layer": provider.sourceLayer,
            metadata: { platformMapLayerId: layer.id, platformObjectTile: true },
            filter: pointFilter,
            layout: {
              "text-field": mapObjectTileIconExpression(display, layer.objectType.icon),
              "text-rotate": mapObjectTileRotationExpression(display),
              "text-size": display.radius * 2.8,
              "text-allow-overlap": true,
              "text-ignore-placement": true
            },
            paint: {
              "text-color": display.shape === "none" ? color : "#ffffff",
              "text-halo-color": "#ffffff",
              "text-halo-width": 1.5,
              "text-opacity": style.opacity
            }
          });
        }
        if (!map.getLayer(ids.pin)) {
          map.addLayer({
            id: ids.pin,
            type: "symbol",
            source: sourceId,
            "source-layer": provider.sourceLayer,
            metadata: { platformMapLayerId: layer.id, platformObjectTile: true },
            filter: pointFilter,
            layout: {
              "text-field": "▼",
              "text-size": display.radius * 2.8,
              "text-offset": [0, 0.55],
              "text-allow-overlap": true,
              "text-ignore-placement": true
            },
            paint: {
              "text-color": color,
              "text-halo-color": "#ffffff",
              "text-halo-width": 1,
              "text-opacity": style.opacity
            }
          });
        }
        map.setFilter(ids.circle, pointFilter);
        map.setFilter(ids.icon, pointFilter);
        map.setFilter(ids.pin, pointFilter);
        map.setPaintProperty(
          ids.circle,
          "circle-radius",
          tileRadiusExpression(display, latitudePropertyId)
        );
        map.setPaintProperty(ids.circle, "circle-color", color);
        map.setPaintProperty(ids.circle, "circle-opacity", style.opacity);
        map.setLayoutProperty(
          ids.icon,
          "text-field",
          mapObjectTileIconExpression(display, layer.objectType.icon)
        );
        map.setLayoutProperty(
          ids.icon,
          "text-rotate",
          mapObjectTileRotationExpression(display)
        );
        map.setLayoutProperty(
          ids.icon,
          "text-size",
          display.radius * 2.8
        );
        map.setPaintProperty(
          ids.icon,
          "text-color",
          display.shape === "none" ? color : "#ffffff"
        );
        map.setLayoutProperty(ids.pin, "text-size", display.radius * 2.8);
        map.setPaintProperty(ids.pin, "text-color", color);
        map.setPaintProperty(ids.pin, "text-opacity", style.opacity);
        map.setPaintProperty(ids.icon, "text-opacity", style.opacity);
        map.setLayerZoomRange(ids.circle, display.zoom.min, display.zoom.max);
        map.setLayerZoomRange(ids.icon, display.zoom.min, display.zoom.max);
        map.setLayerZoomRange(ids.pin, display.zoom.min, display.zoom.max);
        map.setLayoutProperty(
          ids.circle,
          "visibility",
          layer.visible
            && display.visible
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
          ids.pin,
          "visibility",
          layer.visible
            && display.visible
            && display.type === "icon"
            && display.shape === "pin"
            ? "visible"
            : "none"
        );
      }
      for (const display of geoshapeDisplays) {
        const ids = mapObjectTileGeoshapeRuntimeLayerIds(layer.id, display.id);
        Object.values(ids).forEach((id) => expectedLayers.add(id));
        const bindingFilter = [
          "==",
          ["get", "bindingId"],
          display.shapeBindingId
        ] as ExpressionSpecification;
        if (!map.getLayer(ids.fill)) {
          map.addLayer({
            id: ids.fill,
            type: "fill",
            source: sourceId,
            "source-layer": provider.sourceLayer,
            metadata: { platformMapLayerId: layer.id, platformObjectTile: true },
            filter: [
              "all",
              bindingFilter,
              ["==", ["geometry-type"], "Polygon"]
            ] as maplibregl.FilterSpecification,
            paint: {
              "fill-color": color,
              "fill-opacity": selectedNumber(style.opacity * 0.35, style.opacity * 0.55)
            }
          });
        }
        if (!map.getLayer(ids.line)) {
          map.addLayer({
            id: ids.line,
            type: "line",
            source: sourceId,
            "source-layer": provider.sourceLayer,
            metadata: { platformMapLayerId: layer.id, platformObjectTile: true },
            filter: bindingFilter as maplibregl.FilterSpecification,
            paint: {
              "line-color": color,
              "line-opacity": style.opacity,
              "line-width": selectedNumber(display.width, display.width + 2),
              "line-dasharray": tileLineDasharray(display.strokeStyle)
            }
          });
        }
        map.setPaintProperty(ids.fill, "fill-color", color);
        map.setPaintProperty(
          ids.fill,
          "fill-opacity",
          selectedNumber(style.opacity * 0.35, style.opacity * 0.55)
        );
        map.setPaintProperty(ids.line, "line-color", color);
        map.setPaintProperty(ids.line, "line-opacity", style.opacity);
        map.setPaintProperty(
          ids.line,
          "line-width",
          selectedNumber(display.width, display.width + 2)
        );
        map.setPaintProperty(ids.line, "line-dasharray", tileLineDasharray(display.strokeStyle));
        map.setLayerZoomRange(ids.fill, display.zoom.min, display.zoom.max);
        map.setLayerZoomRange(ids.line, display.zoom.min, display.zoom.max);
        map.setLayoutProperty(
          ids.fill,
          "visibility",
          layer.visible && display.visible && display.fill ? "visible" : "none"
        );
        map.setLayoutProperty(
          ids.line,
          "visibility",
          layer.visible && display.visible ? "visible" : "none"
        );
      }
    }
    removeStaleObjectTileRuntime(map, expectedLayers, expectedSources);
  }, [
    options.categoricalCountsByLayerId,
    options.layers,
    options.loadState,
    options.mapRef,
    options.propertyDomains
  ]);

  useEffect(() => {
    const map = options.mapRef.current;
    if (!map || options.loadState !== "ready") return;
    const activeSources = new Set<string>();
    for (const layer of options.layers) {
      const provider = layer.objectTileProvider;
      if (!provider || layer.objectTileProviderStatus !== "ready") continue;
      const style = resolvedMapLayerStyle(layer.style);
      const rendersTiles = style.displays.some((display) => (
        (isMapPointDisplay(display) || isMapGeoshapeDisplay(display))
        && mapLoadingMethodCapability(
          layer,
          display.loadingMethod,
          display
        ).effective === "tile"
      ));
      if (!rendersTiles) continue;
      const sourceId = mapObjectTileRuntimeSourceId(layer.id);
      if (!map.getSource(sourceId)) continue;
      activeSources.add(sourceId);
      updateMapObjectTileSelectionState(
        map,
        sourceId,
        provider.sourceLayer,
        layer.objectType.id,
        options.selections,
        previousSelectionIds.current
      );
    }
    for (const sourceId of previousSelectionIds.current.keys()) {
      if (!activeSources.has(sourceId)) previousSelectionIds.current.delete(sourceId);
    }
  }, [
    options.layers,
    options.loadState,
    options.mapRef,
    options.selections
  ]);

  useEffect(() => () => {
    const map = options.mapRef.current;
    if (map) {
      removeStaleObjectTileRuntime(map, new Set(), new Set());
    }
    previousSelectionIds.current.clear();
  }, [options.mapRef]);
}

export function mapObjectTileRuntimeSourceId(layerId: string): string {
  return `${mapObjectTileRuntimePrefix()}${runtimePart(layerId)}-source`;
}

export function absoluteMapObjectTileUrlTemplate(
  urlTemplate: string,
  baseUrl = window.location.origin
): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(urlTemplate)) return urlTemplate;
  const base = new URL(baseUrl);
  if (urlTemplate.startsWith("//")) return `${base.protocol}${urlTemplate}`;
  return `${base.origin}${urlTemplate.startsWith("/") ? "" : "/"}${urlTemplate}`;
}

export function mapObjectTileRuntimeLayerIds(layerId: string, displayId: string): {
  circle: string;
  pin: string;
  icon: string;
} {
  const prefix = `${mapObjectTileRuntimePrefix()}${runtimePart(layerId)}-${runtimePart(displayId)}`;
  return {
    circle: `${prefix}-circle`,
    pin: `${prefix}-pin`,
    icon: `${prefix}-icon`
  };
}

export function mapObjectTileGeoshapeRuntimeLayerIds(
  layerId: string,
  displayId: string
): { fill: string; line: string } {
  const prefix = `${mapObjectTileRuntimePrefix()}${runtimePart(layerId)}-${runtimePart(displayId)}`;
  return {
    fill: `${prefix}-fill`,
    line: `${prefix}-line`
  };
}

export function updateMapObjectTileSelectionState(
  map: maplibregl.Map,
  source: string,
  sourceLayer: string,
  objectTypeId: string,
  selections: readonly MapSelection[],
  previousBySource: Map<string, Set<string>>
): void {
  const previous = previousBySource.get(source) ?? new Set<string>();
  const next = new Set(selections
    .filter((selection) => selection.objectTypeId === objectTypeId)
    .map((selection) => selection.objectId));
  for (const objectId of previous) {
    if (!next.has(objectId)) map.setFeatureState({ source, sourceLayer, id: objectId }, { selected: false });
  }
  for (const objectId of next) {
    if (!previous.has(objectId)) {
      map.setFeatureState({ source, sourceLayer, id: objectId }, { selected: true });
    }
  }
  previousBySource.set(source, next);
}

export function removeStaleObjectTileRuntime(
  map: maplibregl.Map,
  expectedLayers: ReadonlySet<string>,
  expectedSources: ReadonlySet<string>
): void {
  // React StrictMode can tear down the MapLibre instance before this hook's
  // cleanup runs. In that window getStyle() is undefined (MapLibre also emits
  // "There is no style added to the map"), so cleanup must be idempotent.
  const style = map.getStyle?.();
  if (!style) return;
  for (const layer of style.layers ?? []) {
    if (
      layer.id.startsWith(mapObjectTileRuntimePrefix())
      && !expectedLayers.has(layer.id)
      && map.getLayer(layer.id)
    ) {
      map.removeLayer(layer.id);
    }
  }
  for (const sourceId of Object.keys(style.sources ?? {})) {
    if (
      sourceId.startsWith(mapObjectTileRuntimePrefix())
      && !expectedSources.has(sourceId)
      && map.getSource(sourceId)
    ) map.removeSource(sourceId);
  }
}

function selectedNumber(normal: number, selected: number): ExpressionSpecification {
  return ["case", ["boolean", ["feature-state", "selected"], false], selected, normal];
}

function tileRadiusExpression(
  display: MapResolvedPointDisplay,
  latitudePropertyId?: string
): number | ExpressionSpecification {
  const style = display.radiusStyle;
  if (style.mode === "ontology-meters") {
    const meters = [
      "coalesce",
      ["to-number", ["get", style.propertyId]],
      0
    ] as ExpressionSpecification;
    const latitude = latitudePropertyId
      ? ["coalesce", ["to-number", ["get", latitudePropertyId]], 0] as ExpressionSpecification
      : 0;
    return mapMetersToPixelsExpression(
      meters,
      latitude,
      ["boolean", ["feature-state", "selected"], false] as ExpressionSpecification
    );
  }
  if (style.mode !== "value") {
    return selectedNumber(display.radius, display.radius + 2);
  }
  if (style.valueSource.type !== "property") {
    return selectedNumber(display.radius, display.radius + 2);
  }
  const rawValue = ["get", style.valueSource.propertyId];
  const numericValue = [
    "coalesce",
    ["to-number", rawValue],
    display.radius
  ] as ExpressionSpecification;
  const normal = style.mapping === "scaled"
    ? [
      "interpolate",
      ["linear"],
      numericValue,
      style.inputMin,
      style.outputMin,
      style.inputMax,
      style.outputMax
    ] as ExpressionSpecification
    : numericValue;
  return [
    "case",
    ["boolean", ["feature-state", "selected"], false],
    ["+", normal, 2],
    normal
  ] as ExpressionSpecification;
}

export function mapObjectTileIconExpression(
  display: MapResolvedPointDisplay,
  objectTypeIcon: string | undefined
): string | ExpressionSpecification {
  if (display.type !== "icon") return "";
  if (display.iconSource.type === "fixed") {
    return mapIconGlyph(display.iconSource.icon);
  }
  if (display.iconSource.type === "object-default") {
    return mapIconGlyph(objectTypeIcon);
  }
  if (display.iconSource.type === "media") {
    return mapIconGlyph(objectTypeIcon);
  }
  const value = [
    "to-string",
    ["get", display.iconSource.propertyId]
  ] as ExpressionSpecification;
  return [
    "match",
    value,
    "arrow-up",
    mapIconGlyph("arrow-up"),
    "circle",
    mapIconGlyph("circle"),
    "diamond",
    mapIconGlyph("diamond"),
    "map-marker",
    mapIconGlyph("map-marker"),
    "ship",
    mapIconGlyph("ship"),
    "star",
    mapIconGlyph("star"),
    mapIconGlyph(undefined)
  ] as ExpressionSpecification;
}

export function mapObjectTileRotationExpression(
  display: MapResolvedPointDisplay
): number | ExpressionSpecification {
  const rotation = display.rotation;
  if (display.type !== "icon") return 0;
  if (rotation.mode === "fixed") return rotation.degrees;
  if (rotation.mode === "automatic") return 0;
  if (rotation.valueSource.type !== "property") return 0;
  const rawValue = ["get", rotation.valueSource.propertyId];
  const numericValue = ["coalesce", ["to-number", rawValue], 0] as ExpressionSpecification;
  return rotation.mapping === "scaled"
    ? [
        "interpolate",
        ["linear"],
        numericValue,
        rotation.inputMin,
        rotation.outputMin,
        rotation.inputMax,
        rotation.outputMax
      ] as ExpressionSpecification
    : numericValue;
}

export function mapObjectTileColorExpression(
  style: MapPointColorStyle,
  fallback: string,
  categoricalCounts: Readonly<Record<string, number>> | undefined,
  continuousDomain?: readonly [number, number]
): string | ExpressionSpecification {
  if (style.mode === "fixed") return fallback;
  if (style.valueSource.type !== "property") return fallback;
  const rawValue = ["get", style.valueSource.propertyId];
  if (style.mode === "continuous") {
    const [min, max] = continuousDomain ?? [style.min, style.max];
    return [
      "interpolate",
      ["linear"],
      ["to-number", rawValue],
      min,
      style.startColor,
      max,
      style.endColor
    ] as ExpressionSpecification;
  }
  const discoveredValues = Object.keys(categoricalCounts ?? {}).sort();
  const values = [...new Set([
    ...discoveredValues,
    ...Object.keys(style.manualColors ?? {})
  ])].sort();
  if (!values.length) return fallback;
  return [
    "match",
    ["to-string", rawValue],
    ...values.flatMap((value) => [
      value,
      mapCategoricalColor(value, style, fallback)
    ]),
    fallback
  ] as ExpressionSpecification;
}

function tileLineDasharray(strokeStyle: "solid" | "dashed" | "dotted"): number[] {
  if (strokeStyle === "dashed") return [3, 2];
  if (strokeStyle === "dotted") return [1, 2];
  return [1, 0];
}

function mapObjectTileRuntimePrefix(): string {
  return "map-object-tile-";
}

function runtimePart(value: string): string {
  return value.toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "runtime";
}
