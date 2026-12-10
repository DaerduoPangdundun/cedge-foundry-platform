import type { PlatformObjectFilterExpression } from "#shared/objects";
import type { MapLayerState } from "../shared/mapTypes";

export function canSelectMapLayerObjects(layer: MapLayerState): boolean {
  return layer.visible && layer.status === "ready" && Boolean(layer.points.length);
}

export function mapLayerDisplayObjectCount(layer: MapLayerState): number {
  const tiledCount = layer.objectTileProviderStatus === "ready"
    ? layer.objectTileProvider?.coverage.spatialObjects
    : undefined;
  if (typeof tiledCount === "number") return tiledCount;
  return new Set(layer.points.map((point) => point.objectId)).size;
}

export function createMapLayerId(objectTypeId: string): string {
  const normalized = objectTypeId
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  return `map-layer-${normalized || "object"}-${crypto.randomUUID()}`;
}

export function clearMapLayerObjectLoadErrors(layer: MapLayerState, objectIds: ReadonlySet<string>): Partial<MapLayerState> {
  if (!layer.unloadedObjectIds?.length) return {};
  const unloadedObjectIds = layer.unloadedObjectIds.filter((id) => !objectIds.has(id));
  return unloadedObjectIds.length
    ? { unloadedObjectIds, objectRecordsStatus: "error", message: layer.message }
    : { unloadedObjectIds: undefined, status: "ready", objectRecordsStatus: "ready", message: undefined };
}

export function mapLayerObjectSetFilterExpression(
  layer: MapLayerState
): PlatformObjectFilterExpression | undefined {
  if (layer.membershipMode === "all") {
    const excludedObjectIds = [...new Set(
      layer.excludedObjectIds.map((objectId) => objectId.trim()).filter(Boolean)
    )];
    return excludedObjectIds.length
      ? {
          kind: "not",
          clause: { kind: "object_ids", objectIds: excludedObjectIds }
        }
      : undefined;
  }
  return {
    kind: "object_ids",
    objectIds: [...new Set(
      layer.records.map((record) => record.objectId.trim()).filter(Boolean)
    )]
  };
}

export function mapLayerScopedFilterExpression(
  layer: MapLayerState,
  filterExpression?: PlatformObjectFilterExpression
): PlatformObjectFilterExpression | undefined {
  const membership = mapLayerObjectSetFilterExpression(layer);
  if (!membership) return filterExpression;
  if (!filterExpression) return membership;
  return {
    kind: "group",
    operator: "and",
    clauses: [membership, filterExpression]
  };
}

export function moveMapLayer(
  layers: MapLayerState[],
  sourceLayerId: string,
  targetLayerId: string
): MapLayerState[] {
  const sourceIndex = layers.findIndex((layer) => layer.id === sourceLayerId);
  const targetIndex = layers.findIndex((layer) => layer.id === targetLayerId);
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return layers;
  const next = [...layers];
  const [moved] = next.splice(sourceIndex, 1);
  if (!moved) return layers;
  next.splice(targetIndex, 0, moved);
  return next;
}
