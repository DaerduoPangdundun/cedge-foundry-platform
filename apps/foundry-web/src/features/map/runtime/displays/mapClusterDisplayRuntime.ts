import maplibregl, {
  type DataDrivenPropertyValueSpecification,
  type ExpressionSpecification
} from "maplibre-gl";
import type { MapResolvedPointDisplay } from "../../model/displays/mapDisplays";
import {
  mapPointColor,
  mapPointLabel,
  mapPointRadius
} from "../../model/layers/mapLayerStyle";
import type {
  MapFunctionValuesBySource,
  MapLayerState
} from "../../model/shared/mapTypes";
import { mapLayerRuntimeId } from "../../model/data/mapData";
import { mapFeatureOpacityExpression } from "./mapPointDisplayRuntime";
import { configureMapLabelLayer } from "./mapLabelDisplayRuntime";

export type MapClusterRuntimeIds = {
  source: string;
  clusters: string;
  count: string;
  points: string;
  labels: string;
};

export function mapClusterRuntimePrefix(layerId: string, displayId?: string): string {
  const base = `${mapLayerRuntimeId(layerId, "source")}-cluster`;
  return displayId ? `${base}-${safeId(displayId)}-` : `${base}-`;
}

export function mapClusterRuntimeIds(
  layerId: string,
  display: MapResolvedPointDisplay
): MapClusterRuntimeIds {
  const prefix = mapClusterRuntimePrefix(layerId, display.id);
  const metric = display.cluster.aggregation === "count"
    ? "count"
    : `${display.cluster.aggregation}-${safeId(display.cluster.propertyId ?? "missing")}`;
  const signature = `${display.cluster.radius}-${display.cluster.maxZoom}-${metric}-opacity-v1`;
  return {
    source: `${prefix}${signature}-source`,
    clusters: `${prefix}${signature}-circles`,
    count: `${prefix}${signature}-count`,
    points: `${prefix}${signature}-points`,
    labels: `${prefix}${signature}-labels`
  };
}

export function reconcileMapClusterDisplay(
  map: maplibregl.Map,
  layer: MapLayerState,
  display: MapResolvedPointDisplay,
  opacity: number,
  filteredPointKeys: Set<string>,
  selectedPointKeys: Set<string>,
  objectOpacityById: ReadonlyMap<string, number>,
  selectedTime: number | null,
  functionValues?: MapFunctionValuesBySource,
  continuousColorDomain?: readonly [number, number]
): MapClusterRuntimeIds {
  const ids = mapClusterRuntimeIds(layer.id, display);
  const metricValues: number[] = [];
  const recordsById = new Map(
    layer.records.map((record) => [record.objectId, record])
  );
  const publishedTimeSeriesPropertyIds = new Set(
    (layer.objectType.timeSeriesProperties ?? []).map(({ propertyId }) => propertyId)
  );
  const data = {
    type: "FeatureCollection" as const,
    features: layer.points.map((point) => {
      const record = recordsById.get(point.objectId);
      const metricValue = numericMetricValue(
        display.cluster.propertyId
          ? record?.properties[display.cluster.propertyId]
          : undefined
      );
      if (metricValue !== null) metricValues.push(metricValue);
      const filtered = filteredPointKeys.has(
        `${point.objectTypeId}:${point.objectId}:${point.bindingId}`
      );
      const timeOpacity = objectOpacityById.get(point.objectId) ?? opacity;
      return {
        type: "Feature" as const,
        id: point.id,
        geometry: {
          type: "Point" as const,
          coordinates: [point.longitude, point.latitude]
        },
        properties: {
          layerId: layer.id,
          objectTypeId: point.objectTypeId,
          objectId: point.objectId,
          displayName: point.displayName,
          bindingId: point.bindingId,
          filtered,
          selected: selectedPointKeys.has(
            `${point.objectTypeId}:${point.objectId}:${point.bindingId}`
          ),
          clusterMetricValue: metricValue ?? 0,
          clusterMetricPresent: metricValue === null ? 0 : 1,
          timeOpacity,
          renderOpacity: filtered ? Math.min(0.14, timeOpacity) : timeOpacity,
          pointRadius: mapPointRadius(
            record,
            display,
            functionValues,
            selectedTime,
            publishedTimeSeriesPropertyIds
          ),
          markerColor: mapPointColor(
            record,
            layer.style,
            layer.color,
            functionValues,
            selectedTime,
            publishedTimeSeriesPropertyIds,
            continuousColorDomain
          ),
          label: mapPointLabel(
            record,
            layer.style,
            display.id,
            undefined,
            selectedTime,
            publishedTimeSeriesPropertyIds,
            functionValues
          )
        }
      };
    })
  };
  const source = map.getSource(ids.source) as maplibregl.GeoJSONSource | undefined;
  if (source) {
    source.setData(data);
  } else {
    map.addSource(ids.source, {
      type: "geojson",
      data,
      cluster: true,
      clusterRadius: display.cluster.radius,
      clusterMaxZoom: display.cluster.maxZoom,
      clusterProperties: {
        clusterOpacitySum: ["+", ["get", "renderOpacity"]],
        ...(display.cluster.aggregation === "count"
          ? {}
          : {
              clusterMetricSum: ["+", ["get", "clusterMetricValue"]],
              clusterMetricCount: ["+", ["get", "clusterMetricPresent"]]
            })
      }
    });
  }
  const metricExpression = mapClusterMetricExpression(display.cluster.aggregation);
  const [metricMin, metricMax] = mapClusterMetricDomain(
    metricValues,
    display.cluster.aggregation,
    layer.points.length
  );
  const clusterRadiusExpression: DataDrivenPropertyValueSpecification<number> =
    display.cluster.radiusByValue
    ? [
        "interpolate",
        ["linear"],
        metricExpression,
        metricMin,
        display.radius + 5,
        metricMax,
        display.radius + 19
      ]
    : display.radius + 9;
  const clusterColorExpression: DataDrivenPropertyValueSpecification<string> =
    display.cluster.colorByValue
    ? [
        "interpolate",
        ["linear"],
        metricExpression,
        metricMin,
        "#dbe7f5",
        metricMax,
        layer.color
      ]
    : layer.color;
  const clusterLabelExpression = mapClusterLabelExpression(display.cluster.aggregation);
  const clusterOpacityExpression = mapClusterOpacityExpression();
  if (!map.getLayer(ids.clusters)) {
    map.addLayer({
      id: ids.clusters,
      type: "circle",
      source: ids.source,
      filter: ["has", "point_count"],
      paint: {
        "circle-color": clusterColorExpression,
        "circle-opacity": clusterOpacityExpression,
        "circle-radius": clusterRadiusExpression,
        "circle-stroke-color": "#ffffff",
        "circle-stroke-opacity": clusterOpacityExpression,
        "circle-stroke-width": 2
      }
    });
  }
  if (!map.getLayer(ids.count)) {
    map.addLayer({
      id: ids.count,
      type: "symbol",
      source: ids.source,
      filter: ["has", "point_count"],
      layout: {
        "text-field": clusterLabelExpression,
        "text-size": 12,
        "text-allow-overlap": true
      },
      paint: {
        "text-color": "#ffffff",
        "text-opacity": clusterOpacityExpression
      }
    });
  }
  if (!map.getLayer(ids.points)) {
    map.addLayer({
      id: ids.points,
      type: "circle",
      source: ids.source,
      filter: ["!", ["has", "point_count"]],
      paint: {
        "circle-color": ["get", "markerColor"],
        "circle-opacity": mapFeatureOpacityExpression(),
        "circle-radius": mapClusterPointRadiusExpression(),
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
  if (!map.getLayer(ids.labels)) {
    map.addLayer({
      id: ids.labels,
      type: "symbol",
      source: ids.source,
      filter: ["!", ["has", "point_count"]],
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
  map.setPaintProperty(ids.clusters, "circle-color", clusterColorExpression);
  map.setPaintProperty(ids.clusters, "circle-opacity", clusterOpacityExpression);
  map.setPaintProperty(ids.clusters, "circle-stroke-opacity", clusterOpacityExpression);
  map.setPaintProperty(ids.clusters, "circle-radius", clusterRadiusExpression);
  map.setLayoutProperty(ids.count, "text-field", clusterLabelExpression);
  map.setPaintProperty(ids.points, "circle-radius", mapClusterPointRadiusExpression());
  map.setPaintProperty(ids.count, "text-opacity", clusterOpacityExpression);
  map.setPaintProperty(ids.points, "circle-opacity", mapFeatureOpacityExpression());
  map.setPaintProperty(
    ids.points,
    "circle-stroke-opacity",
    mapFeatureOpacityExpression()
  );
  configureMapLabelLayer(map, ids.labels, display.label, ["get", "label"]);
  map.setPaintProperty(ids.labels, "text-opacity", mapFeatureOpacityExpression());
  map.setLayerZoomRange(ids.clusters, display.zoom.min, display.zoom.max);
  map.setLayerZoomRange(ids.count, display.zoom.min, display.zoom.max);
  map.setLayerZoomRange(ids.points, display.zoom.min, display.zoom.max);
  map.setLayerZoomRange(
    ids.labels,
    display.label.zoom?.min ?? display.zoom.min,
    display.label.zoom?.max ?? display.zoom.max
  );
  const visible = layer.visible && display.visible && display.cluster.enabled;
  map.setLayoutProperty(ids.clusters, "visibility", visible ? "visible" : "none");
  map.setLayoutProperty(ids.count, "visibility", visible ? "visible" : "none");
  map.setLayoutProperty(ids.points, "visibility", visible ? "visible" : "none");
  map.setLayoutProperty(
    ids.labels,
    "visibility",
    visible && display.label.visibility === "always" ? "visible" : "none"
  );
  return ids;
}

export function mapClusterMetricExpression(
  aggregation: "count" | "sum" | "average"
): ExpressionSpecification {
  if (aggregation === "count") return ["get", "point_count"];
  if (aggregation === "sum") return ["get", "clusterMetricSum"];
  return [
    "case",
    [">", ["get", "clusterMetricCount"], 0],
    ["/", ["get", "clusterMetricSum"], ["get", "clusterMetricCount"]],
    0
  ];
}

export function mapClusterPointRadiusExpression(): ExpressionSpecification {
  return [
    "+",
    ["get", "pointRadius"],
    ["case", ["boolean", ["get", "selected"], false], 2, 0]
  ];
}

export function mapClusterOpacityExpression(): ExpressionSpecification {
  return [
    "case",
    [">", ["get", "point_count"], 0],
    ["/", ["get", "clusterOpacitySum"], ["get", "point_count"]],
    0
  ];
}

export function mapClusterLabelExpression(
  aggregation: "count" | "sum" | "average"
): ExpressionSpecification {
  return aggregation === "count"
    ? ["get", "point_count_abbreviated"]
    : [
        "number-format",
        mapClusterMetricExpression(aggregation),
        {
          "max-fraction-digits": aggregation === "average" ? 1 : 0
        }
      ];
}

export function mapClusterMetricDomain(
  values: number[],
  aggregation: "count" | "sum" | "average",
  pointCount: number
): [number, number] {
  if (aggregation === "count") return [1, Math.max(2, pointCount)];
  if (!values.length) return [0, 1];
  if (aggregation === "average") {
    const min = Math.min(...values);
    const max = Math.max(...values);
    return max > min ? [min, max] : [min, min + 1];
  }
  const negative = values.filter((value) => value < 0).reduce((sum, value) => sum + value, 0);
  const positive = values.filter((value) => value > 0).reduce((sum, value) => sum + value, 0);
  const min = Math.min(0, negative, ...values);
  const max = Math.max(0, positive, ...values);
  return max > min ? [min, max] : [min, min + 1];
}

function numericMetricValue(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function safeId(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "-");
}
