import type { PlatformObjectRecord } from "#shared/objects";
import { cellToBoundary, cellToLatLng, isValidCell } from "h3-js";
import type { ObjectType } from "../../../../shared/types";
import type { MapCoordinate } from "../tools/mapTools";
import type { MapGeoshapeGeometry } from "./mapGeoshapes";

export type MapObjectH3Hexagon = {
  id: string;
  objectId: string;
  objectTypeId: string;
  displayName: string;
  bindingId: string;
  cellId: string;
  center: MapCoordinate;
  geometry: Extract<MapGeoshapeGeometry, { type: "Polygon" }>;
};

export function mapObjectH3Hexagons(
  records: readonly PlatformObjectRecord[],
  objectType: ObjectType,
  bindingId?: string
): MapObjectH3Hexagon[] {
  const bindings = objectType.spatial?.h3Bindings ?? [];
  return records.flatMap((record) => bindings.flatMap((binding) => {
    if (bindingId && binding.bindingId !== bindingId) return [];
    const raw = record.properties[binding.propertyId];
    const cellId = typeof raw === "string" ? raw.trim() : "";
    if (!cellId || !isValidCell(cellId)) return [];
    const boundary = cellToBoundary(cellId, true) as MapCoordinate[];
    const first = boundary[0];
    const [latitude, longitude] = cellToLatLng(cellId);
    if (!first || !Number.isFinite(longitude) || !Number.isFinite(latitude)) return [];
    return [{
      id: `${record.objectTypeId}:${record.objectId}:${binding.bindingId}`,
      objectId: record.objectId,
      objectTypeId: record.objectTypeId,
      displayName: record.displayName?.trim() || record.objectId,
      bindingId: binding.bindingId,
      cellId,
      center: [longitude, latitude],
      geometry: { type: "Polygon", coordinates: [[...boundary, first]] }
    }];
  }));
}
