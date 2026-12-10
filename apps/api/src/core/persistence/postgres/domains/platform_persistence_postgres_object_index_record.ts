import type { PlatformObjectRecord } from "#shared/objects";
import type { PlatformObjectLinkRecord } from "../../../../platform/objects/index/platform_object_index_persistence.js";

/** Store dynamic data once; the database reconstructs the public record virtually. */
export function compactPostgresObjectIndexRecord(record: PlatformObjectRecord) {
  const { objectTypeId: _type, objectId: _id, displayName: _name, source, ...recordData } = record;
  const sourcePresent = source !== undefined;
  const sourceObject = source !== null && typeof source === "object" && !Array.isArray(source);
  const { dataSourceId: _dataSource, providerId: _provider, ...sourceContext } = sourceObject ? source : {};
  return {
    record_data: recordData,
    source_context: sourceObject ? sourceContext : source ?? null,
    record_flags: (record.displayName !== undefined ? 1 : 0)
      | (sourceObject && source.dataSourceId !== undefined ? 2 : 0)
      | (sourceObject && source.providerId !== undefined ? 4 : 0)
      | (sourcePresent ? 8 : 0)
  };
}

export function compactPostgresObjectIndexLink(link: PlatformObjectLinkRecord) {
  const {
    sourceObjectTypeId: _sourceType, sourceObjectId: _sourceId, linkTypeId: _linkType,
    targetObjectId: _targetId, targetObjectTypeId: _targetType, updatedAt, ...recordExtra
  } = link;
  return {
    record_extra: recordExtra,
    record_updated_at: updatedAt ?? null,
    updated_at_present: updatedAt !== undefined,
    target_type_present: link.targetObjectTypeId !== undefined
  };
}
