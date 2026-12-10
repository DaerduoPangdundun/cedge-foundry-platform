import type {
  PlatformObjectProperties,
  PlatformObjectRecord,
  PlatformObjectSourceReference
} from "../../../core/runtime/platform_runtime_services.js";

export interface SavedObjectTargetPreview {
  objectTypeId: string;
  objectId: string;
  displayName?: string;
  properties?: PlatformObjectProperties;
  source?: PlatformObjectSourceReference;
}

const TARGET_PREVIEW_PROPERTY_KEYS = [
  "ID",
  "Id",
  "id",
  "Number",
  "number",
  "Name",
  "name",
  "Title",
  "State",
  "state",
  "Version",
  "version",
  "Revision",
  "revision",
  "Context",
  "documentNumber",
  "parentPart",
  "childPart",
  "parentNumber",
  "childNumber",
  "ParentID",
  "ParentId",
  "ParentNumber",
  "ParentName",
  "ChildID",
  "ChildId",
  "ChildNumber",
  "ChildName",
  "UsageLinkID",
  "LineNumber",
  "Quantity"
];

function previewProperties(properties: PlatformObjectProperties): PlatformObjectProperties | undefined {
  const result: PlatformObjectProperties = {};
  for (const key of TARGET_PREVIEW_PROPERTY_KEYS) {
    const value = properties[key];
    if (value !== undefined && value !== null && value !== "") {
      result[key] = value;
    }
  }
  return Object.keys(result).length ? result : undefined;
}

export function savedObjectTargetPreview(records: PlatformObjectRecord[]): SavedObjectTargetPreview[] {
  return records.slice(0, 25).map((record) => {
    const properties = previewProperties(record.properties);
    return {
      objectTypeId: record.objectTypeId,
      objectId: record.objectId,
      ...(record.displayName ? { displayName: record.displayName } : {}),
      ...(properties ? { properties } : {}),
      ...(record.source ? { source: record.source } : {})
    };
  });
}
