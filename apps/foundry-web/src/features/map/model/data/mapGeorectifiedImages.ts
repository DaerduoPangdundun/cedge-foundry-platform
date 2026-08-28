import type { PlatformObjectRecord } from "#shared/objects";
import type { ObjectType } from "../../../../shared/types";
import type { MapCoordinate } from "../tools/mapTools";
import { mapGeoshapeGeometry } from "./mapGeoshapes";
import { isWgs84MapSpatialReference } from "./mapSpatialBindings";

export type MapGeorectifiedImageBinding = {
  imageUrlPropertyId: string;
  boundsPropertyId: string;
  shapeBindingId: string;
};

export type MapObjectGeorectifiedImage = MapGeorectifiedImageBinding & {
  id: string;
  objectId: string;
  objectTypeId: string;
  displayName: string;
  imageUrl: string;
  bounds: [MapCoordinate, MapCoordinate, MapCoordinate, MapCoordinate];
};

const supportedImageExtensions = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".bmp",
  ".ico",
  ".svg"
]);

export function mapGeorectifiedImageBindings(
  objectType: ObjectType
): MapGeorectifiedImageBinding[] {
  const properties = objectType.properties ?? [];
  const shapeBindings = objectType.spatial?.shapeBindings ?? [];
  return properties.flatMap((boundsProperty) => {
    if (boundsProperty.type.trim().toLowerCase() !== "geoshape") return [];
    return (boundsProperty.typeClasses ?? []).flatMap((typeClass) => {
      const kind = typeClass.kind.trim();
      const name = typeClass.name.trim();
      if (kind !== "geo" || !name.startsWith("bounds.")) return [];
      const imageUrlPropertyId = name.slice("bounds.".length);
      const imageUrlProperty = properties.find(
        (property) => property.id === imageUrlPropertyId
      );
      if (imageUrlProperty?.type.trim().toLowerCase() !== "string") return [];
      return shapeBindings.flatMap((shapeBinding) => (
        shapeBinding.propertyId === boundsProperty.id
        && isWgs84MapSpatialReference(shapeBinding.spatialReference)
          ? [{
              imageUrlPropertyId,
              boundsPropertyId: boundsProperty.id,
              shapeBindingId: shapeBinding.bindingId
            }]
          : []
      ));
    });
  }).filter(uniqueBinding);
}

export function mapObjectGeorectifiedImages(
  records: readonly PlatformObjectRecord[],
  objectType: ObjectType,
  configuredBinding: MapGeorectifiedImageBinding
): MapObjectGeorectifiedImage[] {
  const binding = mapGeorectifiedImageBindings(objectType).find((candidate) => (
    candidate.imageUrlPropertyId === configuredBinding.imageUrlPropertyId
    && candidate.boundsPropertyId === configuredBinding.boundsPropertyId
    && candidate.shapeBindingId === configuredBinding.shapeBindingId
  ));
  if (!binding) return [];
  return records.flatMap((record) => {
    const imageUrl = mapGeorectifiedImageUrl(
      record.properties[binding.imageUrlPropertyId]
    );
    const bounds = mapGeorectifiedImageBounds(
      record.properties[binding.boundsPropertyId]
    );
    if (!imageUrl || !bounds) return [];
    return [{
      ...binding,
      id: `${record.objectTypeId}:${record.objectId}:${binding.shapeBindingId}`,
      objectId: record.objectId,
      objectTypeId: record.objectTypeId,
      displayName: record.displayName?.trim() || record.objectId,
      imageUrl,
      bounds
    }];
  });
}

export function mapGeorectifiedImageUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const imageUrl = value.trim();
  let parsed: URL;
  try {
    parsed = new URL(imageUrl, "http://map.local");
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const path = parsed.pathname.toLowerCase();
  return [...supportedImageExtensions].some((extension) => path.endsWith(extension))
    ? imageUrl
    : null;
}

export function mapGeorectifiedImageBounds(
  value: unknown
): [MapCoordinate, MapCoordinate, MapCoordinate, MapCoordinate] | null {
  const geometry = mapGeoshapeGeometry(value);
  if (geometry?.type !== "Polygon" || geometry.coordinates.length !== 1) return null;
  const ring = geometry.coordinates[0];
  if (!ring || ring.length !== 5 || !sameCoordinate(ring[0]!, ring[4]!)) return null;
  const corners = ring.slice(0, 4) as [
    MapCoordinate,
    MapCoordinate,
    MapCoordinate,
    MapCoordinate
  ];
  if (new Set(corners.map(([longitude, latitude]) => `${longitude}\0${latitude}`)).size !== 4) {
    return null;
  }
  if (signedArea(corners) >= -Number.EPSILON || selfIntersects(corners)) return null;
  return corners;
}

function uniqueBinding(
  binding: MapGeorectifiedImageBinding,
  index: number,
  bindings: MapGeorectifiedImageBinding[]
): boolean {
  return bindings.findIndex((candidate) => (
    candidate.imageUrlPropertyId === binding.imageUrlPropertyId
    && candidate.boundsPropertyId === binding.boundsPropertyId
    && candidate.shapeBindingId === binding.shapeBindingId
  )) === index;
}

function sameCoordinate(left: MapCoordinate, right: MapCoordinate): boolean {
  return left[0] === right[0] && left[1] === right[1];
}

function signedArea(corners: readonly MapCoordinate[]): number {
  return corners.reduce((area, current, index) => {
    const next = corners[(index + 1) % corners.length]!;
    return area + current[0] * next[1] - next[0] * current[1];
  }, 0) / 2;
}

function selfIntersects(corners: readonly MapCoordinate[]): boolean {
  return segmentsIntersect(corners[0]!, corners[1]!, corners[2]!, corners[3]!)
    || segmentsIntersect(corners[1]!, corners[2]!, corners[3]!, corners[0]!);
}

function segmentsIntersect(
  a: MapCoordinate,
  b: MapCoordinate,
  c: MapCoordinate,
  d: MapCoordinate
): boolean {
  const cross = (first: MapCoordinate, second: MapCoordinate, third: MapCoordinate) => (
    (second[0] - first[0]) * (third[1] - first[1])
    - (second[1] - first[1]) * (third[0] - first[0])
  );
  return cross(a, b, c) * cross(a, b, d) < 0
    && cross(c, d, a) * cross(c, d, b) < 0;
}
