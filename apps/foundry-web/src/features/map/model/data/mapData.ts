import type {
  PlatformObjectRecord,
  PlatformObjectSpatialPointBinding,
  PlatformObjectTraversalDirection
} from "#shared/objects";
import { isRelatedLink, objectTypeMatchesEndpoint } from "../../../../shared/ontology-relations";
import type { LinkType, ObjectType, OntologyCatalogResponse } from "../../../../shared/types";
import {
  mapPathDistanceKm,
  type MapCoordinate,
  type MapDrawing
} from "../tools/mapTools";
import {
  mapGeoshapeCenter,
  mapGeoshapeIntersectsDrawing,
  mapObjectGeoshapes
} from "./mapGeoshapes";
import { isWgs84MapSpatialReference } from "./mapSpatialBindings";
import {
  mapOntologyGeopointBindings,
  mapOntologyGeopointPosition
} from "./mapOntologyGeopoints";
import { mapObjectTracks, mapTrackIntersectsDrawing } from "../tracks/mapTracks";
import { mapObjectH3Hexagons } from "./mapH3Hexagons";

export type MapObjectPoint = {
  id: string;
  objectId: string;
  objectTypeId: string;
  displayName: string;
  bindingId: string;
  longitude: number;
  latitude: number;
};

export type MapObjectLineSegment = {
  id: string;
  objectId: string;
  objectTypeId: string;
  displayName: string;
  sourceBindingId: string;
  targetBindingId: string;
  coordinates: [[number, number], [number, number]];
};

export type MapFindResult = {
  objectType: ObjectType;
  record: PlatformObjectRecord;
  point: MapObjectPoint;
};

export type MapRelatedLink = {
  link: LinkType;
  direction: PlatformObjectTraversalDirection;
  targetObjectType: ObjectType;
  draftPreview?: boolean;
};

export function spatialMapObjectTypes(catalog: OntologyCatalogResponse | null): ObjectType[] {
  return mapCatalogObjectTypes(catalog).filter((objectType) =>
    Boolean(
      objectType.spatial?.pointBindings.length
      || objectType.spatial?.trackBindings?.length
      || objectType.spatial?.shapeBindings?.length
      || objectType.spatial?.h3Bindings?.length
      || mapOntologyGeopointBindings(objectType).length
    )
  );
}

export function mapCatalogObjectTypes(
  catalog: OntologyCatalogResponse | null
): ObjectType[] {
  if (!catalog) return [];
  const objectTypes = new Map<string, ObjectType>();
  for (const objectType of catalog.canonicalObjectTypes) {
    objectTypes.set(objectType.id, objectType);
  }
  for (const objectType of catalog.draftObjectTypes ?? []) {
    if (!objectTypes.has(objectType.id)) objectTypes.set(objectType.id, objectType);
  }
  return [...objectTypes.values()];
}

export function spatialSystemSearchObjectTypes(
  catalog: OntologyCatalogResponse | null
): ObjectType[] {
  return (catalog?.canonicalObjectTypes ?? []).filter(isSpatialSystemSearchObjectType);
}

export function isSpatialSystemSearchObjectType(objectType: ObjectType): boolean {
  return Boolean(
    objectType.spatial?.pointBindings.some((binding) =>
      isWgs84MapSpatialReference(binding.spatialReference)
    )
    || objectType.spatial?.shapeBindings?.some((binding) =>
      isWgs84MapSpatialReference(binding.spatialReference)
    )
    || objectType.spatial?.trackBindings?.some((binding) =>
      isWgs84MapSpatialReference(binding.spatialReference)
    )
  );
}

export function mapObjectPoints(
  records: PlatformObjectRecord[],
  objectType: ObjectType
): MapObjectPoint[] {
  return records.flatMap((record) => {
    const bindings = record.spatial?.pointBindings.length
      ? record.spatial.pointBindings
      : objectType.spatial?.pointBindings ?? [];
    const points = bindings.flatMap((binding) => {
      const point = pointFromBinding(record, binding);
      return point ? [point] : [];
    });
    const ontologyPoints = mapOntologyGeopointBindings(objectType).flatMap((binding) => {
      const position = mapOntologyGeopointPosition(record.properties[binding.propertyId]);
      return position ? [{
        id: `${record.objectTypeId}:${record.objectId}:${binding.bindingId}`,
        objectId: record.objectId,
        objectTypeId: record.objectTypeId,
        displayName: record.displayName?.trim() || record.objectId,
        bindingId: binding.bindingId,
        longitude: position[0],
        latitude: position[1]
      }] : [];
    });
    const trackPoints = (objectType.spatial?.trackBindings ?? []).flatMap((binding) => (
      mapObjectTracks([record], objectType, binding.bindingId).flatMap((track) => {
        const current = track.points.at(-1);
        return current ? [{
          id: `${track.id}:${current.timestamp}`,
          objectId: track.objectId,
          objectTypeId: track.objectTypeId,
          displayName: track.displayName,
          bindingId: track.bindingId,
          longitude: current.coordinate[0],
          latitude: current.coordinate[1]
        }] : [];
      })
    ));
    const h3Points = mapObjectH3Hexagons([record], objectType).map((hexagon) => ({
      id: hexagon.id,
      objectId: hexagon.objectId,
      objectTypeId: hexagon.objectTypeId,
      displayName: hexagon.displayName,
      bindingId: hexagon.bindingId,
      longitude: hexagon.center[0],
      latitude: hexagon.center[1]
    }));
    if (bindings.length || points.length || ontologyPoints.length || trackPoints.length || h3Points.length) {
      return [...points, ...ontologyPoints, ...trackPoints, ...h3Points];
    }
    return mapObjectGeoshapes([record], objectType).map((shape) => {
      const [longitude, latitude] = mapGeoshapeCenter(shape.geometry);
      return {
        id: shape.id,
        objectId: shape.objectId,
        objectTypeId: shape.objectTypeId,
        displayName: shape.displayName,
        bindingId: shape.bindingId,
        longitude,
        latitude
      };
    });
  });
}

export function mapObjectLineSegments(
  records: PlatformObjectRecord[],
  objectType: ObjectType,
  sourceBindingId: string,
  targetBindingId: string
): MapObjectLineSegment[] {
  if (sourceBindingId === targetBindingId) return [];
  return records.flatMap((record) => {
    const bindings = record.spatial?.pointBindings.length
      ? record.spatial.pointBindings
      : objectType.spatial?.pointBindings ?? [];
    const sourceBinding = bindings.find((binding) => binding.bindingId === sourceBindingId);
    const targetBinding = bindings.find((binding) => binding.bindingId === targetBindingId);
    if (!sourceBinding || !targetBinding) return [];
    const source = pointFromBinding(record, sourceBinding);
    const target = pointFromBinding(record, targetBinding);
    if (!source || !target) return [];
    return [{
      id: `${record.objectTypeId}:${record.objectId}:${sourceBindingId}:${targetBindingId}`,
      objectId: record.objectId,
      objectTypeId: record.objectTypeId,
      displayName: record.displayName?.trim() || record.objectId,
      sourceBindingId,
      targetBindingId,
      coordinates: [
        [source.longitude, source.latitude],
        [target.longitude, target.latitude]
      ]
    }];
  });
}

export function mapFindResults(
  records: PlatformObjectRecord[],
  catalog: OntologyCatalogResponse | null
): MapFindResult[] {
  if (!catalog) return [];
  return records.flatMap((record) => {
    const objectType = catalog.canonicalObjectTypes.find((candidate) => candidate.id === record.objectTypeId);
    if (!objectType) return [];
    const point = mapObjectPoints([record], objectType)[0];
    return point ? [{ objectType, record, point }] : [];
  });
}

export function mapRecordsIntersectDrawing(
  records: PlatformObjectRecord[],
  objectType: ObjectType,
  drawing: MapDrawing
): PlatformObjectRecord[] {
  return records.filter((record) => {
    const shapes = mapObjectGeoshapes([record], objectType);
    if (shapes.length) {
      return shapes.some((shape) => mapGeoshapeIntersectsDrawing(shape.geometry, drawing));
    }
    const h3Hexagons = mapObjectH3Hexagons([record], objectType);
    if (h3Hexagons.length) {
      return h3Hexagons.some((hexagon) => mapGeoshapeIntersectsDrawing(hexagon.geometry, drawing));
    }
    const tracks = (objectType.spatial?.trackBindings ?? []).flatMap((binding) => (
      mapObjectTracks([record], objectType, binding.bindingId)
    ));
    if (tracks.length) {
      return tracks.some((track) => mapTrackIntersectsDrawing(track, drawing));
    }
    return mapObjectPoints([record], objectType).some((point) => (
      mapPointIntersectsDrawing([point.longitude, point.latitude], drawing)
    ));
  });
}

export function mapPointIntersectsDrawing(
  point: MapCoordinate,
  drawing: MapDrawing
): boolean {
  const [first, second] = drawing.coordinates;
  if (!first) return false;
  if (drawing.shape === "point") return mapPathDistanceKm([first, point]) <= 1;
  if (drawing.shape === "circle" && second) {
    return mapPathDistanceKm([first, point]) <= mapPathDistanceKm([first, second]);
  }
  if (drawing.shape === "rectangle" && second) {
    return (
      point[0] >= Math.min(first[0], second[0])
      && point[0] <= Math.max(first[0], second[0])
      && point[1] >= Math.min(first[1], second[1])
      && point[1] <= Math.max(first[1], second[1])
    );
  }
  if (drawing.shape === "line") {
    return drawing.coordinates.slice(1).some((coordinate, index) => (
      pointToSegmentDistanceKm(point, drawing.coordinates[index]!, coordinate) <= 1
    ));
  }
  return pointInPolygon(point, drawing.coordinates);
}

export function mapRelatedLinks(
  catalog: OntologyCatalogResponse | null,
  objectTypeId: string
): MapRelatedLink[] {
  if (!catalog) return [];
  const objectTypes = mapCatalogObjectTypes(catalog);
  const sourceObjectType = objectTypes.find((candidate) => candidate.id === objectTypeId);
  if (!sourceObjectType) return [];
  const draftLinkIds = new Set((catalog.draftLinks ?? []).map((link) => link.id));
  const links = new Map<string, LinkType>();
  for (const link of catalog.draftLinks ?? []) links.set(link.id, link);
  for (const link of catalog.links) links.set(link.id, link);
  return [...links.values()].flatMap((link) => {
    if ((!link.implemented && !draftLinkIds.has(link.id)) || !isRelatedLink(sourceObjectType, link)) return [];
    const sourceIsFrom = objectTypeMatchesEndpoint(sourceObjectType, link.from);
    const targetEndpoint = sourceIsFrom ? link.to : link.from;
    const targetObjectType = objectTypes.find(
      (candidate) => objectTypeMatchesEndpoint(candidate, targetEndpoint)
    );
    if (!targetObjectType) return [];
    return [{
      link,
      direction: sourceIsFrom ? "outgoing" as const : "incoming" as const,
      targetObjectType,
      draftPreview: draftLinkIds.has(link.id)
    }];
  });
}

export function mapLayerRuntimeId(
  objectTypeId: string,
  suffix: "source" | "points" | "marker" | "marker-pin" | "labels"
): string {
  const normalized = objectTypeId.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return `map-object-${normalized || "type"}-${stableHash(objectTypeId)}-${suffix}`;
}

function pointFromBinding(
  record: PlatformObjectRecord,
  binding: PlatformObjectSpatialPointBinding
): MapObjectPoint | null {
  const longitude = finiteNumber(record.properties[binding.longitudePropertyId]);
  const latitude = finiteNumber(record.properties[binding.latitudePropertyId]);
  if (
    longitude === null ||
    latitude === null ||
    longitude < -180 ||
    longitude > 180 ||
    latitude < -90 ||
    latitude > 90
  ) {
    return null;
  }
  return {
    id: `${record.objectTypeId}:${record.objectId}:${binding.bindingId}`,
    objectId: record.objectId,
    objectTypeId: record.objectTypeId,
    displayName: record.displayName?.trim() || record.objectId,
    bindingId: binding.bindingId,
    longitude,
    latitude
  };
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function pointInPolygon(point: MapCoordinate, polygon: MapCoordinate[]): boolean {
  let inside = false;
  for (let current = 0, previous = polygon.length - 1; current < polygon.length; previous = current++) {
    const currentPoint = polygon[current]!;
    const previousPoint = polygon[previous]!;
    const crosses = (currentPoint[1] > point[1]) !== (previousPoint[1] > point[1])
      && point[0] < (
        (previousPoint[0] - currentPoint[0])
        * (point[1] - currentPoint[1])
        / (previousPoint[1] - currentPoint[1])
        + currentPoint[0]
      );
    if (crosses) inside = !inside;
  }
  return inside;
}

function pointToSegmentDistanceKm(
  point: MapCoordinate,
  start: MapCoordinate,
  end: MapCoordinate
): number {
  const latitudeScale = 111.32;
  const longitudeScale = latitudeScale * Math.cos(point[1] * Math.PI / 180);
  const pointX = point[0] * longitudeScale;
  const pointY = point[1] * latitudeScale;
  const startX = start[0] * longitudeScale;
  const startY = start[1] * latitudeScale;
  const endX = end[0] * longitudeScale;
  const endY = end[1] * latitudeScale;
  const deltaX = endX - startX;
  const deltaY = endY - startY;
  const lengthSquared = deltaX ** 2 + deltaY ** 2;
  if (!lengthSquared) return Math.hypot(pointX - startX, pointY - startY);
  const fraction = Math.max(0, Math.min(
    1,
    ((pointX - startX) * deltaX + (pointY - startY) * deltaY) / lengthSquared
  ));
  return Math.hypot(
    pointX - (startX + fraction * deltaX),
    pointY - (startY + fraction * deltaY)
  );
}

function stableHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}
