import type { DataConnectionMirroredDatasetRowRecord } from "#shared/data-connection";
import {
  ontologyPropertyTypeIsNumeric,
  ontologySourceMappingMatchesTargetBinding,
  type OntologyObjectTypeDefinition,
  type OntologyPropertyDefinition,
  type OntologySourceMappingDefinition,
  type OntologyRegistryResponse
} from "#shared/ontology";
import type {
  PlatformObjectProviderMetadata,
  PlatformObjectProviderRegistryResponse,
  PlatformObjectRecord
} from "#shared/objects";
import {
  platformDatasetKernelMetadataFromDataConnectionRow,
  platformDatasetKernelMetadataFromOntologyProjection
} from "#shared/platform-dataset-kernel";
import type {
  DataConnectionMirroredDatasetRowCursor,
  DataConnectionMirrorDatasetPersistence
} from "./data_connection_mirror_dataset_persistence.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import { projectOntologyCoordinateTransforms } from "../../platform/objects/spatial/platform_ontology_coordinate_transform.js";

export const DATA_CONNECTION_MIRROR_ONTOLOGY_DATA_SOURCE_ID = "data-connection:mirror";
export const DATA_CONNECTION_MIRROR_PROVIDER_PREFIX = "data-connection.mirror";

export type DataConnectionMirroredDatasetOntologyContribution = Pick<
  OntologyRegistryResponse,
  "dataSources" | "objectTypes" | "links" | "queryPatterns"
>;

export interface DataConnectionMirroredDatasetObjectScanOptions {
  filters?: DataConnectionProjectScope;
  pageLimit?: number;
  /** Published Ontology declarations used to project physical source fields into semantic properties. */
  ontology?: Pick<OntologyRegistryResponse, "objectTypes"> & Partial<Pick<OntologyRegistryResponse, "sourceMappings">>;
}

/**
 * Streams projected mirror rows page by page. Consumers must process or merge
 * each page before requesting the next page; a whole-dataset materializer is
 * intentionally not exposed.
 */
export async function* scanDataConnectionMirroredDatasetObjectRecordPages(
  persistence: DataConnectionMirrorDatasetPersistence,
  namespace: string,
  options: DataConnectionMirroredDatasetObjectScanOptions = {}
): AsyncGenerator<PlatformObjectRecord[]> {
  const ontologyObjectTypes = mirroredDatasetOntologyObjectTypesById(options.ontology?.objectTypes ?? []);
  const seenCursors = new Set<string>();
  let cursor: DataConnectionMirroredDatasetRowCursor | undefined;
  do {
    const page = await persistence.listRowsPage(namespace, {
      activeOnly: true,
      filters: options.filters ?? {},
      limit: mirroredDatasetObjectScanPageLimit(options.pageLimit),
      ...(cursor ? { cursor } : {})
    });
    const records = page.rows.flatMap((row) => {
      const promoted = promotedMirrorRecord(row, options.ontology?.sourceMappings ?? [], ontologyObjectTypes);
      if (promoted) return [promoted];
      return row.targetObjectTypeId?.trim()
        ? [dataConnectionMirroredDatasetRowObjectRecord(
          row,
          mirroredDatasetOntologyObjectType(row, ontologyObjectTypes)
        )]
        : [];
    });
    if (records.length) yield records;
    const nextCursor = page.nextCursor;
    if (!nextCursor) {
      cursor = undefined;
    } else {
      const cursorKey = JSON.stringify([nextCursor.updatedAt, nextCursor.rowId, nextCursor.mirrorId]);
      if (seenCursors.has(cursorKey)) {
        throw new Error("mirrored dataset object pagination cursor did not advance");
      }
      seenCursors.add(cursorKey);
      cursor = nextCursor;
    }
  } while (cursor);
}

/** Only an active, project-scoped published promotion can rename a physical
 * entity into a semantic Object. A dataSources reference alone is insufficient. */
function promotedMirrorRecord(
  row: DataConnectionMirroredDatasetRowRecord,
  mappings: readonly OntologySourceMappingDefinition[],
  objectTypesById: ReadonlyMap<string, readonly OntologyObjectTypeDefinition[]>
): PlatformObjectRecord | undefined {
  if (!row.projectId || !row.resourceId) return undefined;
  const dataSourceId = mirroredDatasetRowDataSourceId(row, row.targetObjectTypeId ?? "");
  const active = mappings.filter(mapping => mapping.status === "active" && mapping.promotion?.state === "active"
    && mapping.projectId === row.projectId && mapping.dataSourceId === dataSourceId
    && mapping.sourceId === row.sourceId && mapping.entityId === row.targetObjectTypeId
    && (!mapping.sourceInstanceId || mapping.sourceInstanceId === row.sourceInstanceId));
  if (!active.length) return undefined;
  if (active.length !== 1) throw new Error("Data Connection mirror has ambiguous active source promotions.");
  const mapping = active[0]!;
  if (!mapping.targetObjectTypeId || mapping.promotion?.targetObjectTypeId !== mapping.targetObjectTypeId)
    throw new Error("Data Connection mirror promotion has inconsistent target identity.");
  if (mapping.schemaDigest && mapping.schemaDigest !== row.schemaDigest)
    throw new Error("Data Connection mirror promotion requires review after source schema drift.");
  const candidates = (objectTypesById.get(mapping.targetObjectTypeId) ?? [])
    .filter(type => (type.projectId ?? type.projectBinding?.projectId) === row.projectId
      && type.dataSources.includes(dataSourceId) && ontologySourceMappingMatchesTargetBinding(mapping, type));
  if (candidates.length !== 1) throw new Error("Data Connection mirror promotion requires one published project Object Type.");
  const target = candidates[0]!;
  const propertyIds = new Set(target.properties.map(property => property.id));
  const targetFields = new Set<string>();
  for (const field of mapping.fields) {
    if (!field.targetPropertyId) continue;
    if (!propertyIds.has(field.targetPropertyId) || targetFields.has(field.targetPropertyId))
      throw new Error("Data Connection mirror promotion contains an invalid property mapping.");
    targetFields.add(field.targetPropertyId);
  }
  const primary = mapping.fields.find(field => field.targetPropertyId === target.primaryKey);
  if (!primary || primary.sourceField !== mapping.primaryKeyField)
    throw new Error("Data Connection mirror promotion requires an explicit mapped primary key.");
  const objectType = {...target, properties: target.properties.map(property => ({...property,
    sourceField: mapping.fields.find(field => field.targetPropertyId === property.id)?.sourceField ?? property.sourceField}))};
  const record = dataConnectionMirroredDatasetRowObjectRecord(row, objectType);
  const primaryValue = record.properties[target.primaryKey];
  if ((typeof primaryValue !== "string" && typeof primaryValue !== "number") || !String(primaryValue).trim())
    throw new Error("Data Connection mirror promoted Object has no primary key value.");
  return {...record, objectId: String(primaryValue)};
}

export function dataConnectionMirroredDatasetRowObjectRecord(
  row: DataConnectionMirroredDatasetRowRecord,
  objectType?: OntologyObjectTypeDefinition
): PlatformObjectRecord {
  const objectTypeId = objectType?.id.trim() || mirroredDatasetObjectTypeId(row);
  const semanticProperties = objectType
    ? mirroredDatasetOntologyProperties(row.payload, objectType.properties)
    : {};
  const properties = projectOntologyCoordinateTransforms(
    { ...row.payload, ...semanticProperties },
    objectType?.coordinateTransforms ?? []
  );
  const displayName = mirroredDatasetObjectDisplayName(row, objectType, properties);
  return {
    objectTypeId,
    objectId: row.sourcePrimaryKey,
    displayName,
    properties: {
      ...properties,
      rowId: row.rowId,
      displayName,
      mirrorId: row.mirrorId,
      sourceId: row.sourceId,
      ...(row.sourceInstanceId ? { sourceInstanceId: row.sourceInstanceId } : {}),
      sourcePrimaryKey: row.sourcePrimaryKey,
      ...(row.projectId ? { projectId: row.projectId } : {}),
      ...(row.resourceId ? { resourceId: row.resourceId } : {}),
      ...(row.resourceType ? { resourceType: row.resourceType } : {}),
      ...(row.targetDatasetId ? { targetDatasetId: row.targetDatasetId } : {}),
      ...(row.targetObjectTypeId ? { targetObjectTypeId: row.targetObjectTypeId } : {}),
      ...(row.schemaVersion ? { schemaVersion: row.schemaVersion } : {}),
      ...(row.schemaDigest ? { schemaDigest: row.schemaDigest } : {}),
      contentDigest: row.contentDigest,
      latestEventId: row.latestEventId,
      lastRunId: row.lastRunId,
      active: row.active,
      firstSeenAt: row.firstSeenAt,
      updatedAt: row.updatedAt,
      ...(row.deletedAt ? { deletedAt: row.deletedAt } : {}),
      diagnostics: row.diagnostics,
      provenance: row.provenance,
      kernel: platformDatasetKernelMetadataFromDataConnectionRow(row, {
        objectTypeId
      })
    },
    ...(objectType?.spatial && platformObjectSpatialProjectionHasBindings(objectType.spatial)
      ? { spatial: objectType.spatial }
      : {}),
    source: {
      sourceSystem: row.provenance.sourceSystem,
      dataSourceId: mirroredDatasetRowDataSourceId(row, objectTypeId),
      recordId: row.sourcePrimaryKey,
      providerId: mirroredDatasetProviderId(objectTypeId),
      dataConnectionSourceId: row.sourceId,
      ...(row.sourceInstanceId ? { sourceInstanceId: row.sourceInstanceId } : {}),
      syncIds: [row.lastRunId],
      latestSyncSnapshotId: row.latestEventId,
      ...(row.schemaVersion ? { providerVersion: row.schemaVersion } : {}),
      pluginId: row.provenance.provider
    },
    updatedAt: row.updatedAt
  };
}

export function dataConnectionMirroredDatasetOntologyContribution(): DataConnectionMirroredDatasetOntologyContribution {
  const mirrorDataSourceKernel = platformDatasetKernelMetadataFromOntologyProjection({
    datasetId: DATA_CONNECTION_MIRROR_ONTOLOGY_DATA_SOURCE_ID,
    sourceId: DATA_CONNECTION_MIRROR_ONTOLOGY_DATA_SOURCE_ID,
    sourceSystem: "data_connection_mirror",
    evidence: [
      "ontology-data-source:data-connection:mirror",
      "data-connection-mirror-active-generation",
      "data-connection-mirror-generation-events"
    ]
  });
  return {
    dataSources: [{
      id: DATA_CONNECTION_MIRROR_ONTOLOGY_DATA_SOURCE_ID,
      label: "Data Connection mirror",
      kind: "mirror_store",
      status: "ready",
      description: "Active Data Connection mirror generation promoted atomically into the platform object plane.",
      evidence: [
        "Data Connection source mirror state",
        "Data Connection active generation head",
        "Data Connection immutable generation event ledger"
      ],
      kernel: mirrorDataSourceKernel
    }],
    objectTypes: [],
    links: [],
    queryPatterns: []
  };
}

export function dataConnectionMirroredDatasetProviderRegistry(
  objectTypes: readonly (string | OntologyObjectTypeDefinition)[] = []
): PlatformObjectProviderRegistryResponse {
  const objectTypesById = new Map<string, string | OntologyObjectTypeDefinition>();
  for (const objectType of objectTypes) {
    const objectTypeId = typeof objectType === "string" ? objectType.trim() : objectType.id.trim();
    if (!objectTypeId) continue;
    const existing = objectTypesById.get(objectTypeId);
    if (existing && typeof existing !== "string" && typeof objectType !== "string"
      && JSON.stringify(existing.spatial) !== JSON.stringify(objectType.spatial)) {
      throw new Error(`Conflicting Data Connection mirror spatial declarations for object type: ${objectTypeId}`);
    }
    if (!existing || typeof existing === "string") objectTypesById.set(objectTypeId, objectType);
  }
  const providers = [...objectTypesById.values()]
    .map((objectType) => dataConnectionMirroredDatasetProvider(objectType))
    .sort((left, right) => left.id.localeCompare(right.id));
  return {
    ok: true,
    kind: "object_provider_registry",
    generatedAt: new Date().toISOString(),
    summary: {
      providers: providers.length,
      objectTypes: new Set(providers.map((provider) => provider.objectTypeId)).size,
      dataSources: new Set(providers.map((provider) => provider.dataSourceId)).size,
      links: 0,
      modes: { dataset: providers.length }
    },
    providers
  };
}

export function dataConnectionMirroredDatasetProvider(
  objectType: string | OntologyObjectTypeDefinition
): PlatformObjectProviderMetadata {
  const objectTypeId = typeof objectType === "string" ? objectType : objectType.id;
  return {
    id: mirroredDatasetProviderId(objectTypeId),
    objectTypeId,
    dataSourceId: mirroredDatasetProviderDataSourceId(objectTypeId),
    mode: "dataset",
    primaryKey: "sourcePrimaryKey",
    displayField: "displayName",
    lineage: {
      providerVersion: "data-connection-mirror-v1",
      pluginId: "data-connection-mirror"
    },
    ...(typeof objectType !== "string" && objectType.spatial
      && platformObjectSpatialProjectionHasBindings(objectType.spatial)
      ? { spatial: objectType.spatial }
      : {}),
    links: []
  };
}

function mirroredDatasetObjectTypeId(row: DataConnectionMirroredDatasetRowRecord): string {
  const objectTypeId = row.targetObjectTypeId?.trim();
  if (!objectTypeId) {
    throw new Error("Data Connection mirrored rows require targetObjectTypeId before entering the semantic object plane.");
  }
  return objectTypeId;
}

function mirroredDatasetObjectDisplayName(
  row: DataConnectionMirroredDatasetRowRecord,
  objectType: OntologyObjectTypeDefinition | undefined,
  properties: Record<string, unknown>
): string {
  if (objectType) {
    const value = properties[objectType.displayField];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" || typeof value === "boolean") return String(value);
  }
  for (const key of ["title", "Title", "name", "Name", "label", "Label", "requestId", "Number", "id", "ID"]) {
    const value = row.payload[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return row.sourcePrimaryKey || row.rowId;
}

function mirroredDatasetOntologyObjectType(
  row: DataConnectionMirroredDatasetRowRecord,
  objectTypesById: ReadonlyMap<string, readonly OntologyObjectTypeDefinition[]>
): OntologyObjectTypeDefinition | undefined {
  const objectTypeId = mirroredDatasetObjectTypeId(row);
  const candidates = objectTypesById.get(objectTypeId) ?? [];
  const projectScoped = row.projectId
    ? candidates.filter((objectType) => objectType.projectId === row.projectId)
    : [];
  const global = candidates.filter((objectType) => !objectType.projectId);
  const resolved = projectScoped.length ? projectScoped : global;
  if (resolved.length > 1) {
    throw new Error(`Data Connection mirror object type ${objectTypeId} has ambiguous published Ontology declarations.`);
  }
  return resolved[0];
}

function mirroredDatasetOntologyObjectTypesById(
  objectTypes: readonly OntologyObjectTypeDefinition[]
): ReadonlyMap<string, readonly OntologyObjectTypeDefinition[]> {
  const byId = new Map<string, OntologyObjectTypeDefinition[]>();
  for (const objectType of objectTypes) {
    const existing = byId.get(objectType.id) ?? [];
    existing.push(objectType);
    byId.set(objectType.id, existing);
  }
  return byId;
}

function mirroredDatasetOntologyProperties(
  payload: Record<string, unknown>,
  properties: readonly OntologyPropertyDefinition[]
): Record<string, unknown> {
  const normalizedPayloadFields = new Map<string, string>();
  for (const key of Object.keys(payload)) {
    const normalized = normalizedMirroredDatasetField(key);
    if (!normalizedPayloadFields.has(normalized)) normalizedPayloadFields.set(normalized, key);
  }
  return Object.fromEntries(properties.flatMap((property) => {
    const value = mirroredDatasetOntologyPropertyValue(payload, normalizedPayloadFields, property);
    return value === undefined ? [] : [[property.id, coerceMirroredDatasetOntologyValue(value, property)]];
  }));
}

function mirroredDatasetOntologyPropertyValue(
  payload: Record<string, unknown>,
  normalizedPayloadFields: ReadonlyMap<string, string>,
  property: OntologyPropertyDefinition
): unknown {
  for (const candidate of [property.sourceField, property.id].filter((value): value is string => Boolean(value))) {
    if (Object.prototype.hasOwnProperty.call(payload, candidate)) return payload[candidate];
    const normalized = normalizedMirroredDatasetField(candidate);
    const matchingKey = normalizedPayloadFields.get(normalized);
    if (matchingKey) return payload[matchingKey];
  }
  return undefined;
}

function coerceMirroredDatasetOntologyValue(
  value: unknown,
  property: OntologyPropertyDefinition
): unknown {
  if (value === null || value === "") return value;
  if (ontologyPropertyTypeIsNumeric(property.type)) {
    const parsed = typeof value === "number" ? value : Number(String(value).replace(/,/g, ""));
    return Number.isFinite(parsed) ? parsed : value;
  }
  if (property.type === "boolean") {
    const normalized = String(value).trim().toLowerCase();
    if (["true", "yes", "1"].includes(normalized)) return true;
    if (["false", "no", "0"].includes(normalized)) return false;
  }
  return value;
}

function normalizedMirroredDatasetField(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function platformObjectSpatialProjectionHasBindings(
  spatial: NonNullable<OntologyObjectTypeDefinition["spatial"]>
): boolean {
  return Boolean(
    spatial.pointBindings.length
    || spatial.trackBindings?.length
    || spatial.shapeBindings?.length
    || spatial.h3Bindings?.length
    || spatial.radiusPropertyId
  );
}

function mirroredDatasetProviderId(objectTypeId: string): string {
  return `${DATA_CONNECTION_MIRROR_PROVIDER_PREFIX}.${stableProviderSuffix(objectTypeId)}`;
}

function mirroredDatasetProviderDataSourceId(objectTypeId: string): string {
  return `data-connection:mirror:${stableProviderSuffix(objectTypeId)}`;
}

function mirroredDatasetRowDataSourceId(
  row: DataConnectionMirroredDatasetRowRecord,
  objectTypeId: string
): string {
  if (row.projectId && row.resourceId) {
    return `dataset:${encodeURIComponent(row.projectId)}:${encodeURIComponent(row.resourceId)}`;
  }
  return mirroredDatasetProviderDataSourceId(objectTypeId);
}

function stableProviderSuffix(value: string): string {
  const suffix = value.trim().replace(/[^A-Za-z0-9_.:-]+/g, "_");
  if (!suffix) throw new Error("Data Connection mirror providers require a non-empty ontology object type id.");
  return suffix;
}

function mirroredDatasetObjectScanPageLimit(value: number | undefined): number {
  return Math.max(1, Math.min(Number.isFinite(value) ? Math.floor(value as number) : 500, 1000));
}
