import type { PlatformMapChoroplethResponse } from "#shared/map-choropleth";
import maplibregl from "maplibre-gl";
import type { MapResolvedChoroplethDisplay } from "../../model/displays/mapDisplays";
import type { MapLayerState } from "../../model/shared/mapTypes";

export type MapChoroplethRuntimeIds = {
  source: string;
  fill: string;
  line: string;
};

export function mapChoroplethRuntimeIds(
  layerId: string,
  displayId: string
): MapChoroplethRuntimeIds {
  const prefix = `map-choropleth-${runtimePart(layerId)}-${runtimePart(displayId)}`;
  return {
    source: `${prefix}-source`,
    fill: `${prefix}-fill`,
    line: `${prefix}-line`
  };
}

export function mapChoroplethRuntimePrefix(): string {
  return "map-choropleth-";
}

export function reconcileMapChoroplethDisplay(
  map: maplibregl.Map,
  layer: MapLayerState,
  display: MapResolvedChoroplethDisplay,
  response: PlatformMapChoroplethResponse,
  opacity: number,
  selectedKeys: ReadonlySet<string>
): MapChoroplethRuntimeIds {
  const ids = mapChoroplethRuntimeIds(layer.id, display.id);
  const data = {
    type: "FeatureCollection" as const,
    features: response.regions.map((region) => ({
      type: "Feature" as const,
      id: region.regionObjectId,
      geometry: region.geometry,
      properties: {
        layerId: layer.id,
        displayId: display.id,
        objectTypeId: region.regionObjectTypeId,
        objectId: region.regionObjectId,
        displayName: region.displayName,
        bindingId: display.regionShapeBindingId,
        regionKey: region.key,
        objectCount: region.objectCount,
        metricValue: region.metricValue,
        selected: selectedKeys.has(
          `${region.regionObjectTypeId}:${region.regionObjectId}:${display.regionShapeBindingId}`
        )
      }
    }))
  };
  const source = map.getSource(ids.source) as maplibregl.GeoJSONSource | undefined;
  if (source) source.setData(data as never);
  else map.addSource(ids.source, { type: "geojson", data: data as never });

  const fillColor = choroplethColorExpression(display, response);
  if (!map.getLayer(ids.fill)) {
    map.addLayer({
      id: ids.fill,
      type: "fill",
      source: ids.source,
      metadata: { platformMapLayerId: layer.id, platformChoropleth: true },
      paint: {
        "fill-color": fillColor,
        "fill-opacity": opacity * 0.78
      }
    });
  }
  map.setPaintProperty(ids.fill, "fill-color", fillColor);
  map.setPaintProperty(ids.fill, "fill-opacity", opacity * 0.78);
  map.setLayerZoomRange(ids.fill, display.zoom.min, display.zoom.max);
  map.setLayoutProperty(
    ids.fill,
    "visibility",
    layer.visible && display.visible ? "visible" : "none"
  );

  const lineColor: maplibregl.ExpressionSpecification = [
    "case",
    ["boolean", ["get", "selected"], false],
    "#182026",
    display.strokeColor
  ];
  const lineWidth: maplibregl.ExpressionSpecification = [
    "case",
    ["boolean", ["get", "selected"], false],
    display.width + 2,
    display.width
  ];
  if (!map.getLayer(ids.line)) {
    map.addLayer({
      id: ids.line,
      type: "line",
      source: ids.source,
      metadata: { platformMapLayerId: layer.id, platformChoropleth: true },
      paint: {
        "line-color": lineColor,
        "line-opacity": opacity,
        "line-width": lineWidth
      }
    });
  }
  map.setPaintProperty(ids.line, "line-color", lineColor);
  map.setPaintProperty(ids.line, "line-opacity", opacity);
  map.setPaintProperty(ids.line, "line-width", lineWidth);
  map.setLayerZoomRange(ids.line, display.zoom.min, display.zoom.max);
  map.setLayoutProperty(
    ids.line,
    "visibility",
    layer.visible && display.visible ? "visible" : "none"
  );
  return ids;
}

function choroplethColorExpression(
  display: MapResolvedChoroplethDisplay,
  response: PlatformMapChoroplethResponse
): maplibregl.ExpressionSpecification {
  const domain = response.metricDomain;
  const numericColor: string | maplibregl.ExpressionSpecification = !domain
    ? display.noDataColor
    : domain.min === domain.max
      ? display.endColor
      : [
          "interpolate",
          ["linear"],
          ["to-number", ["get", "metricValue"]],
          domain.min,
          display.startColor,
          domain.max,
          display.endColor
        ];
  return [
    "case",
    ["==", ["get", "metricValue"], null],
    display.noDataColor,
    numericColor
  ] as maplibregl.ExpressionSpecification;
}

function runtimePart(value: string): string {
  return value.toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "display";
}
