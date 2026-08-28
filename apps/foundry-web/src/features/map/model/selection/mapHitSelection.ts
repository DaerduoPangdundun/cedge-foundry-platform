import type { MapAnnotation } from "../annotations/mapAnnotations";
import type { MapLayerState, MapSelection } from "../shared/mapTypes";
import { mapSelectionKey } from "./mapSelection";

export type MapRenderedHit = {
  properties?: Record<string, unknown> | null;
  geometry?: {
    type?: string;
    coordinates?: unknown;
  } | null;
  layer?: {
    metadata?: unknown;
  };
};

export type MapHitSelection = {
  annotations: string[];
  external: boolean;
  objects: MapSelection[];
};

export function mapHitSelection(
  layers: MapLayerState[],
  annotations: MapAnnotation[],
  hits: readonly MapRenderedHit[]
): MapHitSelection {
  const annotationIds = new Set(annotations.map((annotation) => annotation.id));
  const selectedAnnotations = new Set<string>();
  const selectedObjects = new Map<string, MapSelection>();
  let external = false;
  for (const hit of hits) {
    const properties = hit.properties;
    if (!properties || mapHitBoolean(properties.filtered)) continue;
    if (cleanHitText(properties.resultId)) external = true;
    if (mapHitBoolean(properties.mapOverlayObject)) external = true;
    const annotationId = cleanHitText(properties.annotationId);
    if (annotationId && annotationIds.has(annotationId)) {
      selectedAnnotations.add(annotationId);
      continue;
    }
    const layerId = cleanHitText(properties.layerId)
      || renderedMapLayerId(hit.layer?.metadata);
    const objectId = cleanHitText(properties.objectId);
    const bindingId = cleanHitText(properties.bindingId);
    if (!layerId || !objectId) continue;
    const layer = layers.find((candidate) => candidate.id === layerId);
    if (!layer || !layer.visible || layer.locked || layer.status !== "ready") continue;
    const tileHit = renderedObjectTile(hit.layer?.metadata);
    const point = tileHit
      ? tileRenderedPoint(hit, properties, layer.objectType.id, objectId, bindingId)
      : layer.points.find((candidate) => (
        candidate.objectId === objectId
        && (!bindingId || candidate.bindingId === bindingId)
      ));
    if (!point) continue;
    const selection: MapSelection = {
      objectTypeId: point.objectTypeId,
      objectId: point.objectId,
      displayName: point.displayName,
      bindingId: point.bindingId,
      layerId: layer.id,
      point,
      renderSource: tileHit ? "tile" : "object",
      ...(layer.records.find((record) => record.objectId === objectId)
        ? { record: layer.records.find((record) => record.objectId === objectId) }
        : {})
    };
    selectedObjects.set(mapSelectionKey(selection), selection);
  }
  return {
    annotations: [...selectedAnnotations],
    external,
    objects: [...selectedObjects.values()]
  };
}

function tileRenderedPoint(
  hit: MapRenderedHit,
  properties: Record<string, unknown>,
  fallbackObjectTypeId: string,
  objectId: string,
  bindingId: string
): MapSelection["point"] | undefined {
  const [longitude, latitude] = renderedGeometryAnchor(hit.geometry?.coordinates) ?? [];
  if (
    typeof longitude !== "number"
    || typeof latitude !== "number"
    || !Number.isFinite(longitude)
    || !Number.isFinite(latitude)
  ) return undefined;
  const objectTypeId = cleanHitText(properties.objectTypeId) || fallbackObjectTypeId;
  const resolvedBindingId = bindingId || cleanHitText(properties.bindingId);
  if (!resolvedBindingId) return undefined;
  return {
    id: `object-tile:${objectTypeId}:${objectId}:${resolvedBindingId}`,
    objectTypeId,
    objectId,
    bindingId: resolvedBindingId,
    displayName: cleanHitText(properties.displayName) || objectId,
    longitude,
    latitude
  };
}

function renderedGeometryAnchor(coordinates: unknown): [number, number] | null {
  const positions: Array<[number, number]> = [];
  collectRenderedPositions(coordinates, positions);
  if (!positions.length) return null;
  let west = positions[0]![0];
  let east = west;
  let south = positions[0]![1];
  let north = south;
  for (const [longitude, latitude] of positions.slice(1)) {
    west = Math.min(west, longitude);
    east = Math.max(east, longitude);
    south = Math.min(south, latitude);
    north = Math.max(north, latitude);
  }
  return [(west + east) / 2, (south + north) / 2];
}

function collectRenderedPositions(
  value: unknown,
  positions: Array<[number, number]>
): void {
  if (!Array.isArray(value)) return;
  if (
    value.length >= 2
    && typeof value[0] === "number"
    && typeof value[1] === "number"
    && Number.isFinite(value[0])
    && Number.isFinite(value[1])
  ) {
    positions.push([value[0], value[1]]);
    return;
  }
  for (const item of value) collectRenderedPositions(item, positions);
}

function renderedMapLayerId(metadata: unknown): string {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return "";
  return cleanHitText((metadata as Record<string, unknown>).platformMapLayerId);
}

function renderedObjectTile(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return false;
  return mapHitBoolean((metadata as Record<string, unknown>).platformObjectTile);
}

function cleanHitText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function mapHitBoolean(value: unknown): boolean {
  return value === true || value === "true" || value === 1 || value === "1";
}
