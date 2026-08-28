import type { MapLayerState } from "../shared/mapTypes";
import { mapObjectTracks, mapTrackCurrentPositionsAtTime } from "../tracks/mapTracks";
import type { MapCoordinate } from "../tools/mapTools";

export type MapViewportFollowObject = {
  objectId: string;
  objectTypeId: string;
};

/**
 * Resolves Workshop's viewport-follow input against the Map's authoritative
 * layer records. Track-backed objects follow their latest position at the
 * selected timeline time; point-backed objects use their published point.
 */
export function mapViewportFollowPoints(
  layers: readonly MapLayerState[],
  targets: readonly MapViewportFollowObject[],
  selectedTime: number | null
): MapCoordinate[] {
  if (!targets.length) return [];
  const targetKeys = new Set(targets.map((target) => `${target.objectTypeId}:${target.objectId}`));
  const pointsByTarget = new Map<string, MapCoordinate>();
  for (const layer of layers) {
    const layerTargets = layer.records.filter((record) => targetKeys.has(`${record.objectTypeId}:${record.objectId}`));
    const tracks = layerTargets.length
      ? (layer.objectType.spatial?.trackBindings ?? []).flatMap((binding) => (
          mapTrackCurrentPositionsAtTime(
            mapObjectTracks(layerTargets, layer.objectType, binding.bindingId),
            selectedTime,
            "last-known",
            Number.POSITIVE_INFINITY
          )
        ))
      : [];
    for (const track of tracks) {
      pointsByTarget.set(`${track.objectTypeId}:${track.objectId}`, track.coordinate);
    }
    for (const point of layer.points) {
      const key = `${point.objectTypeId}:${point.objectId}`;
      if (targetKeys.has(key) && !pointsByTarget.has(key)) {
        pointsByTarget.set(key, [point.longitude, point.latitude]);
      }
    }
  }
  return [...pointsByTarget.values()];
}
