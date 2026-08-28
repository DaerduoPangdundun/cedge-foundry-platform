import type { MapLayerState } from "../shared/mapTypes";
import { mapViewportFollowPoints, type MapViewportFollowObject } from "./mapViewportFollow";
import type { MapCoordinate } from "../tools/mapTools";

export type MapViewportAutoZoomMode = "disabled" | "objectSet" | "allObjects";

/**
 * Resolves the target geometry for Workshop's Map viewport auto-zoom contract.
 * Object-set mode follows track positions at the selected time; all-objects
 * mode uses rendered point geometry and excludes filtered/hidden layers.
 */
export function mapViewportAutoZoomPoints({
  excludedPointKeys,
  layers,
  mode,
  selectedTime,
  targets
}: {
  excludedPointKeys?: ReadonlySet<string>;
  layers: readonly MapLayerState[];
  mode: MapViewportAutoZoomMode;
  selectedTime: number | null;
  targets?: readonly MapViewportFollowObject[];
}): MapCoordinate[] {
  if (mode === "disabled") return [];
  if (mode === "objectSet") {
    return mapViewportFollowPoints(layers, targets ?? [], selectedTime);
  }
  const points: MapCoordinate[] = [];
  for (const layer of layers) {
    if (layer.status !== "ready" || !layer.visible || layer.style.opacity <= 0) continue;
    for (const point of layer.points) {
      if (layer.excludedObjectIds.includes(point.objectId)) continue;
      if (excludedPointKeys?.has(`${point.objectTypeId}:${point.objectId}:${point.bindingId}`)) continue;
      points.push([point.longitude, point.latitude]);
    }
  }
  return points;
}

export function mapViewportAutoZoomSignature(
  points: readonly MapCoordinate[]
): string {
  return points
    .map(([longitude, latitude]) => `${longitude}:${latitude}`)
    .sort()
    .join("|");
}
