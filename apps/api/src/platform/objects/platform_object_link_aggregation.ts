import type {
  PlatformObjectLinkAggregationRequest,
  PlatformObjectLinkAggregationResponse,
  PlatformObjectRecord
} from "#shared/objects";
import { platformObjectFilterMatcher } from "./platform_object_filter_expression.js";

export function aggregatePlatformObjectLinks(
  records: PlatformObjectRecord[],
  request: PlatformObjectLinkAggregationRequest
): PlatformObjectLinkAggregationResponse {
  const direction = request.direction ?? "outgoing";
  const objectIds = unique(request.objectIds);
  const recordsByKey = new Map(records.map((record) => [
    objectKey(record.objectTypeId, record.objectId),
    record
  ]));
  const matches = platformObjectFilterMatcher(records);
  const groups = objectIds.map((sourceObjectId) => {
    const source = recordsByKey.get(objectKey(request.objectTypeId, sourceObjectId));
    if (!source) return { sourceObjectId, objectCount: 0 };
    const linked = direction === "incoming"
      ? incomingLinkedRecords(records, request, sourceObjectId)
      : outgoingLinkedRecords(recordsByKey, request, source);
    const matchedIds = new Set(linked
      .filter((record) => matches(record, request.filterExpression))
      .map((record) => objectKey(record.objectTypeId, record.objectId)));
    return { sourceObjectId, objectCount: matchedIds.size };
  });
  return {
    ok: true,
    kind: "object_link_aggregation",
    generatedAt: new Date().toISOString(),
    objectTypeId: request.objectTypeId,
    linkedObjectTypeId: request.linkedObjectTypeId,
    linkTypeId: request.linkTypeId,
    direction,
    sourceObjectCount: groups.length,
    totalLinkedObjects: groups.reduce((sum, group) => sum + group.objectCount, 0),
    groups
  };
}

function outgoingLinkedRecords(
  recordsByKey: ReadonlyMap<string, PlatformObjectRecord>,
  request: PlatformObjectLinkAggregationRequest,
  source: PlatformObjectRecord
): PlatformObjectRecord[] {
  return unique(source.links?.[request.linkTypeId] ?? [])
    .map((objectId) => recordsByKey.get(objectKey(request.linkedObjectTypeId, objectId)))
    .filter((record): record is PlatformObjectRecord => Boolean(record));
}

function incomingLinkedRecords(
  records: readonly PlatformObjectRecord[],
  request: PlatformObjectLinkAggregationRequest,
  sourceObjectId: string
): PlatformObjectRecord[] {
  return records.filter((record) => (
    record.objectTypeId === request.linkedObjectTypeId
    && record.links?.[request.linkTypeId]?.includes(sourceObjectId)
  ));
}

function objectKey(objectTypeId: string, objectId: string): string {
  return `${objectTypeId}\u0000${objectId}`;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
