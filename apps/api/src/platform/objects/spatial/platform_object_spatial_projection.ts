import type { PlatformObjectRecord } from "#shared/objects";
import {
  spatialGeometry,
  spatialPosition,
  WGS84_SRID,
  type SpatialGeometry
} from "#shared/spatial";

export interface PlatformObjectSpatialPointProjectionRow {
  objectKey: string;
  objectTypeId: string;
  objectId: string;
  bindingId: string;
  longitudePropertyId: string;
  latitudePropertyId: string;
  longitude: number;
  latitude: number;
}

export interface PlatformObjectSpatialShapeProjectionRow {
  objectKey: string;
  objectTypeId: string;
  objectId: string;
  bindingId: string;
  propertyId: string;
  geometry: Exclude<SpatialGeometry, { type: "Point" }>;
}

export interface PlatformObjectSpatialTrackProjectionRow {
  objectKey: string;
  objectTypeId: string;
  objectId: string;
  bindingId: string;
  latitudeTimeSeriesPropertyId: string;
  longitudeTimeSeriesPropertyId: string;
  geometry: Extract<SpatialGeometry, { type: "Point" | "LineString" }>;
  sampleCount: number;
  startTimestamp: string;
  endTimestamp: string;
}

export function platformObjectSpatialPointProjectionRows(
  records: readonly PlatformObjectRecord[]
): PlatformObjectSpatialPointProjectionRow[] {
  const rows: PlatformObjectSpatialPointProjectionRow[] = [];
  for (const record of records) {
    const seen = new Set<string>();
    const propertyPairs = new Set<string>();
    for (const binding of record.spatial?.pointBindings ?? []) {
      const bindingId = boundedIdentity(binding.bindingId, "bindingId");
      const longitudePropertyId = boundedIdentity(binding.longitudePropertyId, "longitudePropertyId");
      const latitudePropertyId = boundedIdentity(binding.latitudePropertyId, "latitudePropertyId");
      if (seen.has(bindingId)) {
        throw new Error(`Object ${record.objectTypeId}:${record.objectId} has duplicate spatial binding ${bindingId}`);
      }
      seen.add(bindingId);
      const propertyPair = `${longitudePropertyId}\u0000${latitudePropertyId}`;
      if (propertyPairs.has(propertyPair)) {
        throw new Error(`Object ${record.objectTypeId}:${record.objectId} has duplicate spatial property pair ${longitudePropertyId}/${latitudePropertyId}`);
      }
      propertyPairs.add(propertyPair);
      const reference = binding.spatialReference;
      if (reference && (reference.srid !== WGS84_SRID || (reference.axisOrder && reference.axisOrder !== "longitude_latitude"))) {
        throw new Error(`Object ${record.objectTypeId}:${record.objectId} spatial binding ${bindingId} must use WGS84 longitude/latitude`);
      }
      const position = spatialPosition(
        record.properties[longitudePropertyId],
        record.properties[latitudePropertyId]
      );
      if (!position) continue;
      rows.push({
        objectKey: `${record.objectTypeId}:${record.objectId}`,
        objectTypeId: record.objectTypeId,
        objectId: record.objectId,
        bindingId,
        longitudePropertyId,
        latitudePropertyId,
        longitude: position[0],
        latitude: position[1]
      });
    }
  }
  return rows;
}

export function platformObjectSpatialShapeProjectionRows(
  records: readonly PlatformObjectRecord[]
): PlatformObjectSpatialShapeProjectionRow[] {
  const rows: PlatformObjectSpatialShapeProjectionRow[] = [];
  for (const record of records) {
    const seen = new Set<string>();
    const properties = new Set<string>();
    for (const binding of record.spatial?.shapeBindings ?? []) {
      const bindingId = boundedIdentity(binding.bindingId, "bindingId");
      const propertyId = boundedIdentity(binding.propertyId, "propertyId");
      if (seen.has(bindingId)) {
        throw new Error(`Object ${record.objectTypeId}:${record.objectId} has duplicate spatial binding ${bindingId}`);
      }
      seen.add(bindingId);
      if (properties.has(propertyId)) {
        throw new Error(`Object ${record.objectTypeId}:${record.objectId} has duplicate spatial shape property ${propertyId}`);
      }
      properties.add(propertyId);
      const reference = binding.spatialReference;
      if (reference && (reference.srid !== WGS84_SRID || (reference.axisOrder && reference.axisOrder !== "longitude_latitude"))) {
        throw new Error(`Object ${record.objectTypeId}:${record.objectId} spatial binding ${bindingId} must use WGS84 longitude/latitude`);
      }
      const geometry = spatialGeometry(record.properties[propertyId]);
      if (!geometry || geometry.type === "Point") continue;
      rows.push({
        objectKey: `${record.objectTypeId}:${record.objectId}`,
        objectTypeId: record.objectTypeId,
        objectId: record.objectId,
        bindingId,
        propertyId,
        geometry
      });
    }
  }
  return rows;
}

export function platformObjectSpatialTrackProjectionRows(
  records: readonly PlatformObjectRecord[]
): PlatformObjectSpatialTrackProjectionRow[] {
  const rows: PlatformObjectSpatialTrackProjectionRow[] = [];
  for (const record of records) {
    const seen = new Set<string>();
    const propertyPairs = new Set<string>();
    for (const binding of record.spatial?.trackBindings ?? []) {
      const bindingId = boundedIdentity(binding.bindingId, "bindingId");
      const latitudeTimeSeriesPropertyId = boundedIdentity(
        binding.latitudeTimeSeriesPropertyId,
        "latitudeTimeSeriesPropertyId"
      );
      const longitudeTimeSeriesPropertyId = boundedIdentity(
        binding.longitudeTimeSeriesPropertyId,
        "longitudeTimeSeriesPropertyId"
      );
      if (seen.has(bindingId)) {
        throw new Error(`Object ${record.objectTypeId}:${record.objectId} has duplicate spatial binding ${bindingId}`);
      }
      seen.add(bindingId);
      const propertyPair = `${latitudeTimeSeriesPropertyId}\u0000${longitudeTimeSeriesPropertyId}`;
      if (propertyPairs.has(propertyPair)) {
        throw new Error(`Object ${record.objectTypeId}:${record.objectId} has duplicate spatial track property pair ${latitudeTimeSeriesPropertyId}/${longitudeTimeSeriesPropertyId}`);
      }
      propertyPairs.add(propertyPair);
      const reference = binding.spatialReference;
      if (reference && (reference.srid !== WGS84_SRID || (reference.axisOrder && reference.axisOrder !== "longitude_latitude"))) {
        throw new Error(`Object ${record.objectTypeId}:${record.objectId} spatial binding ${bindingId} must use WGS84 longitude/latitude`);
      }
      const latitudeSamples = record.timeSeries?.properties[latitudeTimeSeriesPropertyId] ?? [];
      const longitudeByTimestamp = new Map(
        (record.timeSeries?.properties[longitudeTimeSeriesPropertyId] ?? []).map((sample) => [sample.timestamp, sample.value])
      );
      const samples = latitudeSamples.flatMap((sample) => {
        const longitude = longitudeByTimestamp.get(sample.timestamp);
        const position = spatialPosition(longitude, sample.value);
        const timestampMs = Date.parse(sample.timestamp);
        return position && Number.isFinite(timestampMs)
          ? [{ timestamp: sample.timestamp, timestampMs, position }]
          : [];
      }).sort((left, right) => left.timestampMs - right.timestampMs);
      if (!samples.length) continue;
      const coordinates = samples.map((sample) => sample.position);
      rows.push({
        objectKey: `${record.objectTypeId}:${record.objectId}`,
        objectTypeId: record.objectTypeId,
        objectId: record.objectId,
        bindingId,
        latitudeTimeSeriesPropertyId,
        longitudeTimeSeriesPropertyId,
        geometry: coordinates.length === 1
          ? { type: "Point", coordinates: coordinates[0]! }
          : { type: "LineString", coordinates },
        sampleCount: samples.length,
        startTimestamp: samples[0]!.timestamp,
        endTimestamp: samples.at(-1)!.timestamp
      });
    }
  }
  return rows;
}

function boundedIdentity(value: string, label: string): string {
  const normalized = value?.trim();
  if (!normalized || normalized.length > 256) throw new Error(`Spatial ${label} must be between 1 and 256 characters`);
  return normalized;
}
