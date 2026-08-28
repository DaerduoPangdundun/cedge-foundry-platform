import maplibregl from "maplibre-gl";
import type { WorkshopLocalMapLayerRuntime } from "./localMapRuntime";
import type { WorkshopMapGeoJsonGeometry } from "./mapRuntime";

export function workshopLocalDisplayKey(layerId: string, displayId: string): string {
  return layerId + "\u0000" + displayId;
}

export function workshopMapLegendColorBackground(layer: WorkshopLocalMapLayerRuntime): string {
  const style = layer.colorStyle;
  if (!style || style.mode === "fixed") return layer.color;
  if (style.mode === "continuous") {
    return `linear-gradient(90deg, ${style.startColor}, ${style.endColor})`;
  }
  const colors = style.mapping === "manual"
    ? Object.values(style.manualColors ?? {})
    : style.palette?.length
      ? style.palette
      : ["#2d72d2", "#00a396", "#d9822b", "#8f398f"];
  return colors.length
    ? `linear-gradient(90deg, ${colors.join(", ")})`
    : layer.color;
}

export function workshopMapLngLat(position: readonly [number, number, number?]): [number, number] {
  return [position[0], position[1]];
}

export function workshopMapGeometryPositions(
  geometry: WorkshopMapGeoJsonGeometry
): Array<[number, number]> {
  if (geometry.type === "Point") return [[geometry.coordinates[0], geometry.coordinates[1]]];
  if (geometry.type === "MultiPoint") return geometry.coordinates.map(([longitude, latitude]): [number, number] => [longitude, latitude]);
  if (geometry.type === "LineString") return geometry.coordinates.map(([longitude, latitude]): [number, number] => [longitude, latitude]);
  if (geometry.type === "MultiLineString") {
    return geometry.coordinates.flatMap((line) => line.map(([longitude, latitude]): [number, number] => [longitude, latitude]));
  }
  if (geometry.type === "Polygon") {
    return geometry.coordinates.flatMap((ring) => ring.map(([longitude, latitude]): [number, number] => [longitude, latitude]));
  }
  if (geometry.type === "MultiPolygon") {
    return geometry.coordinates.flatMap((polygon) => polygon.flatMap((ring) => ring.map(([longitude, latitude]): [number, number] => [longitude, latitude])));
  }
  return geometry.geometries.flatMap(workshopMapGeometryPositions);
}

export function workshopMapGeometryIntersectsBounds(
  geometry: WorkshopMapGeoJsonGeometry,
  bounds: maplibregl.LngLatBounds
): boolean {
  return workshopMapGeometryPositions(geometry).some(([longitude, latitude]) => bounds.contains([longitude, latitude]));
}
