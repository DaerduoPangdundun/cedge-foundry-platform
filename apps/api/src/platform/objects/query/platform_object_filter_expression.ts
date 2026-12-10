import type {
  PlatformObjectFilterExpression,
  PlatformObjectRecord,
  PlatformObjectTimeSeriesValueSelection
} from "#shared/objects";
import { matchesPlatformObjectPropertyFilters } from "#shared/objects";
import {
  spatialGreatCircleDistanceMeters,
  spatialGeometriesIntersect,
  spatialGeometry,
  spatialGeometryDistanceMeters,
  spatialPosition,
  spatialPositionInBounds,
  spatialPositionInPolygon
} from "#shared/spatial";
import { platformObjectSpatialTrackProjectionRows } from "../spatial/platform_object_spatial_projection.js";

export type PlatformObjectFilterLink = {
  sourceObjectTypeId: string;
  sourceObjectId: string;
  linkTypeId: string;
  targetObjectId: string;
  targetObjectTypeId?: string;
};

export type PlatformObjectFilterMatcher = (
  record: PlatformObjectRecord,
  expression?: PlatformObjectFilterExpression
) => boolean;

export function platformObjectFilterMatcher(
  records: PlatformObjectRecord[],
  links: PlatformObjectFilterLink[] = linksFromRecords(records)
): PlatformObjectFilterMatcher {
  const recordsByKey = new Map(records.map((record) => [recordKey(record.objectTypeId, record.objectId), record]));
  const recordsById = new Map<string, PlatformObjectRecord[]>();
  for (const record of records) {
    const matches = recordsById.get(record.objectId) ?? [];
    matches.push(record);
    recordsById.set(record.objectId, matches);
  }
  const outgoing = new Map<string, PlatformObjectFilterLink[]>();
  const incoming = new Map<string, PlatformObjectFilterLink[]>();
  const objectIdSets = new WeakMap<object, ReadonlySet<string>>();
  for (const link of links) {
    append(outgoing, recordKey(link.sourceObjectTypeId, link.sourceObjectId), link);
    if (link.targetObjectTypeId) {
      append(incoming, recordKey(link.targetObjectTypeId, link.targetObjectId), link);
    } else {
      for (const target of recordsById.get(link.targetObjectId) ?? []) {
        append(incoming, recordKey(target.objectTypeId, target.objectId), link);
      }
    }
  }

  function matches(record: PlatformObjectRecord, expression?: PlatformObjectFilterExpression): boolean {
    if (!expression) return true;
    if (expression.kind === "group") {
      return expression.operator === "and"
        ? expression.clauses.every((clause) => matches(record, clause))
        : expression.clauses.some((clause) => matches(record, clause));
    }
    if (expression.kind === "not") {
      return !matches(record, expression.clause);
    }
    if (expression.kind === "property") {
      return matchesPlatformObjectPropertyFilters(record.properties, {
        [expression.propertyId]: {
          operator: expression.operator,
          value: expression.value,
          fuzziness: expression.fuzziness
        }
      });
    }
    if (expression.kind === "time_series") {
      const value = platformObjectTimeSeriesValue(record, expression.propertyId, expression);
      return matchesPlatformObjectPropertyFilters(value === undefined ? {} : {
        [expression.propertyId]: value
      }, {
        [expression.propertyId]: {
          operator: expression.operator,
          value: expression.value,
          fuzziness: expression.fuzziness
        }
      });
    }
    if (expression.kind === "object_ids") {
      let objectIds = objectIdSets.get(expression);
      if (!objectIds) {
        objectIds = new Set(expression.objectIds);
        objectIdSets.set(expression, objectIds);
      }
      return objectIds.has(record.objectId);
    }
    if (expression.kind === "spatial_point") {
      const position = spatialPosition(
        record.properties[expression.longitudePropertyId],
        record.properties[expression.latitudePropertyId]
      );
      if (!position) return false;
      if (expression.operator === "within_bounds") {
        return spatialPositionInBounds(position, expression.bounds);
      }
      if (expression.operator === "within_polygon") {
        return spatialPositionInPolygon(position, expression.polygon);
      }
      if (expression.operator === "within_distance") {
        return spatialGreatCircleDistanceMeters(position, expression.center)
          <= expression.distanceMeters;
      }
      const pointGeometry = { type: "Point" as const, coordinates: position };
      return expression.operator === "intersects_geometry"
        ? spatialGeometriesIntersect(pointGeometry, expression.geometry)
        : spatialGeometryDistanceMeters(pointGeometry, expression.geometry)
          <= expression.distanceMeters;
    }
    if (expression.kind === "spatial_shape") {
      const geometry = spatialGeometry(record.properties[expression.propertyId]);
      if (!geometry) return false;
      return expression.operator === "intersects_geometry"
        ? spatialGeometriesIntersect(geometry, expression.geometry)
        : spatialGeometryDistanceMeters(geometry, expression.geometry)
          <= expression.distanceMeters;
    }
    if (expression.kind === "spatial_track") {
      const track = platformObjectSpatialTrackProjectionRows([record]).find((row) => (
        row.latitudeTimeSeriesPropertyId === expression.latitudeTimeSeriesPropertyId
        && row.longitudeTimeSeriesPropertyId === expression.longitudeTimeSeriesPropertyId
      ));
      if (!track) return false;
      return expression.operator === "intersects_geometry"
        ? spatialGeometriesIntersect(track.geometry, expression.geometry)
        : spatialGeometryDistanceMeters(track.geometry, expression.geometry)
          <= expression.distanceMeters;
    }
    const candidates = (expression.direction === "outgoing" ? outgoing : incoming)
      .get(recordKey(record.objectTypeId, record.objectId))
      ?.filter((link) => link.linkTypeId === expression.linkTypeId) ?? [];
    if (expression.kind === "link") {
      return expression.operator === "not_has" ? candidates.length === 0 : candidates.length > 0;
    }
    if (expression.kind === "linked_object") {
      const objectIds = new Set(expression.objectIds);
      return candidates.some((link) => {
        const linked = linkedReference(link, expression.direction);
        return linked.objectId && objectIds.has(linked.objectId)
          && linkedTypeMatches(linked.objectTypeId, linked.objectId, expression.linkedObjectTypeId, recordsById);
      });
    }
    return candidates.some((link) => {
      const linked = linkedReference(link, expression.direction);
      const linkedRecord = linked.objectTypeId
        ? recordsByKey.get(recordKey(linked.objectTypeId, linked.objectId))
        : (recordsById.get(linked.objectId) ?? []).find((item) => item.objectTypeId === expression.linkedObjectTypeId);
      return linkedRecord?.objectTypeId === expression.linkedObjectTypeId
        && matchesPlatformObjectPropertyFilters(linkedRecord.properties, {
          [expression.propertyId]: {
            operator: expression.operator,
            value: expression.value,
            fuzziness: expression.fuzziness
          }
        });
    });
  }

  return matches;
}

export function platformObjectTimeSeriesValue(
  record: PlatformObjectRecord,
  propertyId: string,
  selection: PlatformObjectTimeSeriesValueSelection
): number | undefined {
  const selectedTime = Date.parse(selection.selectedTime);
  const rangeStart = selection.rangeStart === undefined ? Number.NEGATIVE_INFINITY : Date.parse(selection.rangeStart);
  const rangeEnd = selection.rangeEnd === undefined ? selectedTime : Date.parse(selection.rangeEnd);
  if (![selectedTime, rangeStart, rangeEnd].every((value) => Number.isFinite(value))) return undefined;
  const upperBound = Math.min(selectedTime, rangeEnd);
  let latestTimestamp = Number.NEGATIVE_INFINITY;
  let latestValue: number | undefined;
  for (const sample of record.timeSeries?.properties[propertyId] ?? []) {
    const timestamp = Date.parse(sample.timestamp);
    if (
      !Number.isFinite(timestamp)
      || timestamp < rangeStart
      || timestamp > upperBound
      || typeof sample.value !== "number"
      || !Number.isFinite(sample.value)
      || timestamp < latestTimestamp
    ) continue;
    latestTimestamp = timestamp;
    latestValue = sample.value;
  }
  return latestValue;
}

function linksFromRecords(records: PlatformObjectRecord[]): PlatformObjectFilterLink[] {
  return records.flatMap((record) =>
    Object.entries(record.links ?? {}).flatMap(([linkTypeId, objectIds]) =>
      objectIds.map((targetObjectId) => ({
        sourceObjectTypeId: record.objectTypeId,
        sourceObjectId: record.objectId,
        linkTypeId,
        targetObjectId
      }))
    )
  );
}

function linkedReference(
  link: PlatformObjectFilterLink,
  direction: "outgoing" | "incoming"
): { objectTypeId?: string; objectId: string } {
  return direction === "outgoing"
    ? { objectTypeId: link.targetObjectTypeId, objectId: link.targetObjectId }
    : { objectTypeId: link.sourceObjectTypeId, objectId: link.sourceObjectId };
}

function linkedTypeMatches(
  objectTypeId: string | undefined,
  objectId: string,
  expectedObjectTypeId: string,
  recordsById: Map<string, PlatformObjectRecord[]>
): boolean {
  return objectTypeId
    ? objectTypeId === expectedObjectTypeId
    : (recordsById.get(objectId) ?? []).some((record) => record.objectTypeId === expectedObjectTypeId);
}

function append(
  map: Map<string, PlatformObjectFilterLink[]>,
  key: string,
  link: PlatformObjectFilterLink
): void {
  const values = map.get(key) ?? [];
  values.push(link);
  map.set(key, values);
}

function recordKey(objectTypeId: string, objectId: string): string {
  return `${objectTypeId}:${objectId}`;
}
