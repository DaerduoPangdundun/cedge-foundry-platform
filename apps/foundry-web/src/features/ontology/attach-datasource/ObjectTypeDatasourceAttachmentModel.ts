import type { CreateObjectTypeInitialState } from "../../../shared/create-object-type-model";
import type { ObjectType, OntologyProperty } from "../../../shared/types";

export type ObjectTypeDatasourceAttachmentConflict = {
  propertyId: string;
  existingType: string;
  incomingType: string;
};

export type ObjectTypeDatasourceAttachmentPlan = {
  target: ObjectType;
  datasourceId: string;
  datasourceName: string;
  addedProperties: OntologyProperty[];
  matchedPropertyIds: string[];
  propertyOwnershipConflicts: string[];
  conflicts: ObjectTypeDatasourceAttachmentConflict[];
  alreadyAttached: boolean;
  blockingReason?:
    | "missing_datasource"
    | "project_scope_mismatch"
    | "primary_key_mismatch"
    | "osv2_required"
    | "unsupported_backing_mode"
    | "property_ownership_conflict";
  mergedObjectType: ObjectType | null;
};

export function buildObjectTypeDatasourceAttachmentPlan(
  target: ObjectType,
  incoming: CreateObjectTypeInitialState
): ObjectTypeDatasourceAttachmentPlan {
  const datasourceId = incoming.datasourceId?.trim() ?? incoming.datasource?.id.trim() ?? "";
  const datasourceName = incoming.datasource?.name?.trim()
    || localizedText(incoming.datasource?.label)
    || datasourceId;
  const existingProjectId = target.projectBinding?.projectId ?? target.projectId;
  const incomingProjectId = incoming.projectBinding?.projectId;
  const incomingPrimaryKey = incoming.primaryKey?.trim();
  const existingPrimaryKey = target.primaryKey?.trim();
  const base = {
    target,
    datasourceId,
    datasourceName,
    addedProperties: [] as OntologyProperty[],
    matchedPropertyIds: [] as string[],
    propertyOwnershipConflicts: [] as string[],
    conflicts: [] as ObjectTypeDatasourceAttachmentConflict[],
    alreadyAttached: Boolean(datasourceId && target.dataSources.includes(datasourceId))
  };

  if (!datasourceId) {
    return { ...base, blockingReason: "missing_datasource", mergedObjectType: null };
  }
  if (existingProjectId && incomingProjectId && existingProjectId !== incomingProjectId) {
    return { ...base, blockingReason: "project_scope_mismatch", mergedObjectType: null };
  }
  if (base.alreadyAttached) {
    return { ...base, mergedObjectType: target };
  }
  if (incomingPrimaryKey && existingPrimaryKey && incomingPrimaryKey !== existingPrimaryKey) {
    return { ...base, blockingReason: "primary_key_mismatch", mergedObjectType: null };
  }
  if (target.dataSources.length > 0 && incoming.datasource?.objectStorageVersion !== "osv2") {
    return { ...base, blockingReason: "osv2_required", mergedObjectType: null };
  }
  if (
    target.dataSources.length > 0
    && incoming.datasource?.objectBackingMode !== "dataset"
    && incoming.datasource?.objectBackingMode !== "restricted_view"
  ) {
    return { ...base, blockingReason: "unsupported_backing_mode", mergedObjectType: null };
  }

  const existingById = new Map(target.properties.map((property) => [property.id, property]));
  const addedProperties: OntologyProperty[] = [];
  const matchedPropertyIds: string[] = [];
  const propertyOwnershipConflicts: string[] = [];
  const conflicts: ObjectTypeDatasourceAttachmentConflict[] = [];

  for (const property of incoming.properties ?? []) {
    const existing = existingById.get(property.id);
    if (!existing) {
      addedProperties.push({
        id: property.id,
        label: property.label?.trim() || property.id,
        type: normalizePropertyType(property.type),
        required: property.required,
        ...(property.sourceField?.trim() ? { sourceField: property.sourceField.trim() } : {})
      });
      continue;
    }
    if (normalizePropertyType(existing.type) !== normalizePropertyType(property.type)) {
      conflicts.push({
        propertyId: property.id,
        existingType: existing.type,
        incomingType: property.type
      });
      continue;
    }
    if (property.id === existingPrimaryKey) matchedPropertyIds.push(property.id);
    else propertyOwnershipConflicts.push(property.id);
  }

  if (conflicts.length || propertyOwnershipConflicts.length) {
    return {
      ...base,
      addedProperties,
      matchedPropertyIds,
      propertyOwnershipConflicts,
      conflicts,
      ...(propertyOwnershipConflicts.length ? { blockingReason: "property_ownership_conflict" as const } : {}),
      mergedObjectType: null
    };
  }

  return {
    ...base,
    addedProperties,
    matchedPropertyIds,
    propertyOwnershipConflicts,
    conflicts,
    mergedObjectType: {
      ...target,
      dataSources: uniqueStrings([...target.dataSources, datasourceId]),
      properties: [...target.properties, ...addedProperties]
    }
  };
}

function normalizePropertyType(value: string): OntologyProperty["type"] {
  switch (value.trim().toLowerCase()) {
    case "int":
    case "integer":
      return "integer";
    case "short":
    case "smallint":
      return "short";
    case "byte":
    case "tinyint":
      return "byte";
    case "long":
    case "bigint":
      return "long";
    case "float":
      return "float";
    case "double":
      return "double";
    case "decimal":
    case "numeric":
      return "decimal";
    case "number":
      return "number";
    case "bool":
    case "boolean":
      return "boolean";
    case "date":
      return "date";
    case "timestamp":
    case "datetime":
      return "timestamp";
    case "array":
      return "array";
    case "object":
    case "json":
      return "object";
    case "vector":
      return "vector";
    case "enum":
      return "enum";
    default:
      return "string";
  }
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function localizedText(value: ObjectType["label"] | undefined): string {
  if (typeof value === "string") return value.trim();
  return value?.default?.trim() ?? "";
}
