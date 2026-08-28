import type { PlatformObjectRecord } from "#shared/objects";
import type {
  MapboxStyleFragment,
  MapOverlaySource
} from "./mapOverlays";

type ObjectPropertySource = Extract<
  MapOverlaySource,
  { type: "object-properties" }
>;

export type MapObjectPropertyDomains = {
  color: readonly [number, number] | null;
  size: readonly [number, number] | null;
  heatmap: readonly [number, number] | null;
};

type PointFeature = {
  type: "Feature";
  id: string;
  properties: Record<string, unknown>;
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
};

const LOW_COLOR = "#2d72d2";
const HIGH_COLOR = "#f29d49";

export function objectPropertyOverlayDocument(
  records: readonly PlatformObjectRecord[],
  source: ObjectPropertySource,
  domains: MapObjectPropertyDomains
): MapboxStyleFragment {
  const points = records.flatMap((record) => {
    const longitude = numericScalar(record.properties[source.longitudePropertyId]);
    const latitude = numericScalar(record.properties[source.latitudePropertyId]);
    if (
      longitude === null
      || latitude === null
      || longitude < -180
      || longitude > 180
      || latitude < -90
      || latitude > 90
    ) return [];
    return [{
      type: "Feature",
      id: `${record.objectTypeId}:${record.objectId}`,
      properties: {
        ...record.properties,
        bindingId: objectPropertyOverlayBindingId(source),
        mapOverlayObject: true,
        objectId: record.objectId,
        objectTypeId: record.objectTypeId,
        displayName: record.displayName?.trim() || record.objectId
      },
      geometry: {
        type: "Point",
        coordinates: [longitude, latitude]
      }
    } satisfies PointFeature];
  });
  const directions = directionFeatures(points, source, domains.size);
  const sources: MapboxStyleFragment["sources"] = {
    objects: {
      type: "geojson",
      data: { type: "FeatureCollection", features: points }
    },
    ...(directions.length ? {
      directions: {
        type: "geojson",
        data: { type: "FeatureCollection", features: directions }
      }
    } : {})
  };
  const layers: MapboxStyleFragment["layers"] = [];
  if (source.heatmapPropertyId && domains.heatmap) {
    layers.push({
      id: "property-heatmap",
      type: "heatmap",
      source: "objects",
      maxzoom: 16,
      paint: {
        "heatmap-weight": interpolateExpression(
          source.heatmapPropertyId,
          domains.heatmap,
          0,
          1
        ),
        "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 0, 0.6, 14, 1.5],
        "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 0, 8, 14, 34],
        "heatmap-color": [
          "interpolate",
          ["linear"],
          ["heatmap-density"],
          0,
          "rgba(45,114,210,0)",
          0.25,
          "#48aff0",
          0.5,
          "#72ca9b",
          0.75,
          "#f2b824",
          1,
          "#db3737"
        ],
        "heatmap-opacity": 0.72
      }
    });
  }
  layers.push({
    id: "property-points",
    type: "circle",
    source: "objects",
    paint: {
      "circle-color": source.colorPropertyId && domains.color
        ? interpolateExpression(source.colorPropertyId, domains.color, LOW_COLOR, HIGH_COLOR)
        : LOW_COLOR,
      "circle-radius": source.sizePropertyId && domains.size
        ? interpolateExpression(source.sizePropertyId, domains.size, 4, 14)
        : 6,
      "circle-opacity": 0.88,
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 1
    }
  });
  if (directions.length) {
    layers.push({
      id: "property-directions",
      type: "line",
      source: "directions",
      paint: {
        "line-color": "#0f9960",
        "line-width": 2,
        "line-opacity": 0.9
      }
    });
  }
  if (source.labelPropertyId) {
    layers.push({
      id: "property-labels",
      type: "symbol",
      source: "objects",
      minzoom: 9,
      layout: {
        "text-field": ["to-string", ["get", source.labelPropertyId]],
        "text-size": 11,
        "text-anchor": "top",
        "text-offset": [0, 0.8],
        "text-allow-overlap": false
      },
      paint: {
        "text-color": "#182026",
        "text-halo-color": "#ffffff",
        "text-halo-width": 1.2,
        "text-opacity": 0.95
      }
    });
  }
  return { sources, layers };
}

export function objectPropertyOverlayBindingId(source: ObjectPropertySource): string {
  return `${source.longitudePropertyId}:${source.latitudePropertyId}`;
}

function directionFeatures(
  points: readonly PointFeature[],
  source: ObjectPropertySource,
  sizeDomain: readonly [number, number] | null
): Array<Record<string, unknown>> {
  if (!source.directionPropertyId) return [];
  return points.flatMap((point) => {
    const direction = numericScalar(point.properties[source.directionPropertyId!]);
    if (direction === null) return [];
    const magnitude = source.sizePropertyId
      ? numericScalar(point.properties[source.sizePropertyId])
      : null;
    const scale = magnitude !== null && sizeDomain
      ? normalized(magnitude, sizeDomain)
      : 0.5;
    const distance = 0.008 + scale * 0.022;
    const bearing = ((direction % 360) + 360) % 360 * Math.PI / 180;
    const [longitude, latitude] = point.geometry.coordinates;
    const longitudeScale = Math.max(0.1, Math.cos(latitude * Math.PI / 180));
    const end: [number, number] = [
      longitude + Math.sin(bearing) * distance / longitudeScale,
      latitude + Math.cos(bearing) * distance
    ];
    return [{
      type: "Feature",
      id: `${point.id}:direction`,
      properties: point.properties,
      geometry: {
        type: "LineString",
        coordinates: [point.geometry.coordinates, end]
      }
    }];
  });
}

function interpolateExpression(
  propertyId: string,
  domain: readonly [number, number],
  low: number | string,
  high: number | string
): unknown[] {
  return [
    "interpolate",
    ["linear"],
    ["to-number", ["get", propertyId], domain[0]],
    domain[0],
    low,
    domain[1],
    high
  ];
}

function normalized(value: number, domain: readonly [number, number]): number {
  return Math.max(0, Math.min(1, (value - domain[0]) / (domain[1] - domain[0])));
}

function numericScalar(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
