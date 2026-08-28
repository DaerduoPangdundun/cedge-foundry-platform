import type {
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import type {
  PlatformObjectLinkTraversalRequest,
  PlatformObjectLinkTraversalResponse,
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectRecord
} from "#shared/objects";
import type { ResolvedPlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformObjectSetAccessRequest } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import type { DataConnectionMirrorDatasetPersistence } from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import { dataConnectionMirroredDatasetRowObjectRecord } from "../../data_connection/storage/mirror_dataset_object_projection.js";
import { ontologyDraftResourcesForCatalog } from "../../ontology/registry/ontology_draft_catalog_projection.js";
import { parseOntologyProjectDatasetDataSourceId } from "../../ontology/registry/platform_ontology_dataset_sources.js";
import { materializeOntologyProjectDatasetObjects } from "./platform_project_dataset_objects.js";

interface ValidatedDraftObjectPreviewCursor {
  version: 1;
  projectId: string;
  objectTypeId: string;
  updatedAt: string;
  rowId: string;
}

export class ValidatedDraftObjectPreviewError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
  }
}

export async function queryValidatedDraftObjectPreviewPage(input: {
  persistence: DataConnectionMirrorDatasetPersistence;
  foundryConfig: PlatformFoundryConfigService;
  ontology: OntologyRegistryResponse;
  projects?: PlatformProjectService;
  objectAccess?: PlatformObjectSetAccessRequest;
  namespace: string;
  tenant: ResolvedPlatformTenantScope;
  projectId: string;
  query: PlatformObjectQueryRequest;
}): Promise<PlatformObjectQueryResponse> {
  const { projectId, query } = input;
  if (!projectId.trim() || query.projectId !== projectId) {
    throw new ValidatedDraftObjectPreviewError("draft object preview requires an exact project scope");
  }
  if (!query.objectTypeId?.trim()) {
    throw new ValidatedDraftObjectPreviewError("objectTypeId is required");
  }
  if (query.filterExpression || query.filters || query.query) {
    throw new ValidatedDraftObjectPreviewError(
      "validated draft object preview currently supports complete object type pages only"
    );
  }
  const drafts = await input.foundryConfig.listDrafts({
    limit: 500,
    projectId,
    ...input.tenant
  });
  const draftResources = ontologyDraftResourcesForCatalog(input.ontology, drafts, projectId);
  const objectType = draftResources.objectTypes.find((candidate) => candidate.id === query.objectTypeId)
    ?? input.ontology.objectTypes.find((candidate) => (
      candidate.id === query.objectTypeId
      && publishedProjectObjectTypeMatches(candidate, projectId)
    ));
  if (!objectType) {
    throw new ValidatedDraftObjectPreviewError(
      "validated project draft object type not found",
      404
    );
  }
  if (objectType.sourceBlueprint?.kind === "pipeline_output") {
    return queryValidatedDraftProjectDatasetPage({
      ontology: input.ontology,
      objectType,
      projects: input.projects,
      objectAccess: input.objectAccess,
      projectId,
      query
    });
  }
  const cursor = query.cursor
    ? decodeValidatedDraftObjectPreviewCursor(query.cursor, projectId, objectType.id)
    : undefined;
  const page = await input.persistence.listRowsPage(input.namespace, {
    activeOnly: true,
    limit: query.limit,
    ...(cursor ? { cursor: { updatedAt: cursor.updatedAt, rowId: cursor.rowId } } : {}),
    filters: {
      ...validatedDraftMirrorRowFilters(projectId, objectType)
    }
  });
  let records = page.rows.map((row) =>
    dataConnectionMirroredDatasetRowObjectRecord(row, objectType)
  );
  records = await projectValidatedDraftPreviewLinks({
    persistence: input.persistence,
    namespace: input.namespace,
    projectId,
    sourceObjectType: objectType,
    sourceRecords: records,
    links: [...input.ontology.links, ...draftResources.links],
    objectTypes: [...input.ontology.objectTypes, ...draftResources.objectTypes]
  });
  return {
    ok: true,
    kind: "object_query",
    generatedAt: new Date().toISOString(),
    objectTypeId: objectType.id,
    total: page.summary?.active ?? records.length,
    items: records,
    page: {
      limit: input.query.limit ?? 100,
      nextCursor: page.nextCursor ? encodeValidatedDraftObjectPreviewCursor({
        version: 1,
        projectId,
        objectTypeId: objectType.id,
        updatedAt: page.nextCursor.updatedAt,
        rowId: page.nextCursor.rowId
      }) : null
    }
  };
}

function publishedProjectObjectTypeMatches(
  objectType: OntologyObjectTypeDefinition,
  projectId: string
): boolean {
  if (objectType.projectBinding?.projectId === projectId || objectType.projectId === projectId) {
    return true;
  }
  return objectType.dataSources.some((dataSourceId) => (
    parseOntologyProjectDatasetDataSourceId(dataSourceId)?.projectId === projectId
  ));
}

async function queryValidatedDraftProjectDatasetPage(input: {
  ontology: OntologyRegistryResponse;
  objectType: OntologyObjectTypeDefinition;
  projects?: PlatformProjectService;
  objectAccess?: PlatformObjectSetAccessRequest;
  projectId: string;
  query: PlatformObjectQueryRequest;
}): Promise<PlatformObjectQueryResponse> {
  const records = await materializeOntologyProjectDatasetObjects({
    ...input.ontology,
    objectTypes: [input.objectType],
    links: []
  }, input.projects, input.objectAccess);
  const matching = records.filter((record) => record.objectTypeId === input.objectType.id);
  const offset = input.query.cursor
    ? decodeValidatedDraftProjectDatasetCursor(input.query.cursor, input.projectId, input.objectType.id)
    : 0;
  const limit = input.query.limit ?? 100;
  const page = matching.slice(offset, offset + limit);
  const nextOffset = offset + page.length;
  return {
    ok: true,
    kind: "object_query",
    generatedAt: new Date().toISOString(),
    objectTypeId: input.objectType.id,
    total: matching.length,
    items: page,
    page: {
      limit,
      nextCursor: nextOffset < matching.length
        ? encodeValidatedDraftProjectDatasetCursor(input.projectId, input.objectType.id, nextOffset)
        : null
    }
  };
}

function encodeValidatedDraftProjectDatasetCursor(projectId: string, objectTypeId: string, offset: number): string {
  return Buffer.from(JSON.stringify({ version: 1, projectId, objectTypeId, offset }), "utf8").toString("base64url");
}

function decodeValidatedDraftProjectDatasetCursor(value: string, projectId: string, objectTypeId: string): number {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    throw new ValidatedDraftObjectPreviewError("draft project Dataset preview cursor is invalid");
  }
  if (!isRecord(decoded)
    || decoded.version !== 1
    || decoded.projectId !== projectId
    || decoded.objectTypeId !== objectTypeId
    || typeof decoded.offset !== "number"
    || !Number.isSafeInteger(decoded.offset)
    || decoded.offset < 0) {
    throw new ValidatedDraftObjectPreviewError("draft project Dataset preview cursor does not match the requested object type");
  }
  return decoded.offset;
}

export async function traverseValidatedDraftObjectPreview(input: {
  persistence: DataConnectionMirrorDatasetPersistence;
  foundryConfig: PlatformFoundryConfigService;
  ontology: OntologyRegistryResponse;
  namespace: string;
  tenant: ResolvedPlatformTenantScope;
  projectId: string;
  request: PlatformObjectLinkTraversalRequest;
}): Promise<PlatformObjectLinkTraversalResponse> {
  const { projectId, request } = input;
  if (!projectId.trim() || request.projectId !== projectId) {
    throw new ValidatedDraftObjectPreviewError("draft link traversal requires an exact project scope");
  }
  const drafts = await input.foundryConfig.listDrafts({
    limit: 500,
    projectId,
    ...input.tenant
  });
  const resources = ontologyDraftResourcesForCatalog(input.ontology, drafts, projectId);
  const link = resources.links.find((candidate) => candidate.id === request.linkTypeId);
  if (!link) throw new ValidatedDraftObjectPreviewError("validated project draft link not found", 404);
  if ((link.joinMethod && link.joinMethod !== "property")
    || !link.sourceProperty?.trim()
    || !link.targetProperty?.trim()) {
    throw new ValidatedDraftObjectPreviewError(
      `validated draft link ${link.id} does not support property preview traversal`,
      409
    );
  }
  const direction = request.direction ?? "outgoing";
  const expectedSourceTypeId = direction === "outgoing" ? link.from : link.to;
  const linkedTypeId = direction === "outgoing" ? link.to : link.from;
  if (request.objectTypeId !== expectedSourceTypeId) {
    throw new ValidatedDraftObjectPreviewError(
      `validated draft link ${link.id} does not match ${request.objectTypeId} in the requested direction`,
      409
    );
  }
  const objectTypes = new Map<string, OntologyObjectTypeDefinition>();
  for (const objectType of [...input.ontology.objectTypes, ...resources.objectTypes]) {
    objectTypes.set(objectType.id, objectType);
  }
  const sourceObjectType = objectTypes.get(request.objectTypeId);
  const linkedObjectType = objectTypes.get(linkedTypeId);
  if (!sourceObjectType || !linkedObjectType) {
    throw new ValidatedDraftObjectPreviewError(
      `validated draft link ${link.id} object type projection is unavailable`,
      409
    );
  }
  const sourceRecords = await validatedDraftObjectRecords({
    persistence: input.persistence,
    namespace: input.namespace,
    projectId,
    objectType: sourceObjectType
  });
  const source = sourceRecords.find((record) => record.objectId === request.objectId) ?? null;
  if (!source) return emptyDraftTraversal(request, direction);
  const sourceProperty = direction === "outgoing"
    ? link.sourceProperty.trim()
    : link.targetProperty.trim();
  const linkedProperty = direction === "outgoing"
    ? link.targetProperty.trim()
    : link.sourceProperty.trim();
  const sourceValue = relationshipValue(source.properties[sourceProperty]);
  if (!sourceValue) return emptyDraftTraversal(request, direction, source);
  const linkedRecords = await validatedDraftObjectRecords({
    persistence: input.persistence,
    namespace: input.namespace,
    projectId,
    objectType: linkedObjectType
  });
  const matches = linkedRecords.filter((record) =>
    relationshipValue(record.properties[linkedProperty]) === sourceValue
  );
  if (direction === "outgoing"
    && (link.cardinality === "many_to_one" || link.cardinality === "one_to_one")
    && matches.length > 1) {
    throw new ValidatedDraftObjectPreviewError(
      `validated draft link ${link.id} resolved multiple targets for ${source.objectId}`,
      409
    );
  }
  const limit = Math.max(1, Math.min(request.limit ?? 100, 1_000));
  const records = matches.slice(0, limit);
  return {
    ok: true,
    kind: "object_link_traversal",
    generatedAt: new Date().toISOString(),
    source,
    linkTypeId: link.id,
    direction,
    total: matches.length,
    objectIds: records.map((record) => record.objectId),
    missingObjectIds: [],
    records
  };
}

async function projectValidatedDraftPreviewLinks(input: {
  persistence: DataConnectionMirrorDatasetPersistence;
  namespace: string;
  projectId: string;
  sourceObjectType: OntologyObjectTypeDefinition;
  sourceRecords: PlatformObjectQueryResponse["items"];
  links: readonly OntologyLinkDefinition[];
  objectTypes: readonly OntologyObjectTypeDefinition[];
}): Promise<PlatformObjectQueryResponse["items"]> {
  const links = input.links.filter((link) =>
    link.from === input.sourceObjectType.id
    && (link.joinMethod === "property" || !link.joinMethod)
    && Boolean(link.sourceProperty?.trim())
    && Boolean(link.targetProperty?.trim())
  );
  if (!links.length || !input.sourceRecords.length) return input.sourceRecords;
  const objectTypes = new Map<string, OntologyObjectTypeDefinition>();
  for (const objectType of input.objectTypes) objectTypes.set(objectType.id, objectType);
  const targetIndexes = new Map<string, ReadonlyMap<string, readonly string[]>>();
  for (const link of links) {
    const targetObjectType = objectTypes.get(link.to);
    if (!targetObjectType) {
      throw new ValidatedDraftObjectPreviewError(
        `validated draft link ${link.id} target object type is unavailable`,
        409
      );
    }
    const targetProperty = link.targetProperty!.trim();
    const indexKey = `${targetObjectType.id}\u0000${targetProperty}`;
    if (!targetIndexes.has(indexKey)) {
      targetIndexes.set(indexKey, await validatedDraftTargetPropertyIndex({
        persistence: input.persistence,
        namespace: input.namespace,
        projectId: input.projectId,
        objectType: targetObjectType,
        propertyId: targetProperty
      }));
    }
  }
  return input.sourceRecords.map((record) => {
    const resolvedLinks: Record<string, string[]> = { ...(record.links ?? {}) };
    for (const link of links) {
      const sourceValue = relationshipValue(record.properties[link.sourceProperty!.trim()]);
      if (!sourceValue) continue;
      const targets = [
        ...(targetIndexes.get(`${link.to}\u0000${link.targetProperty!.trim()}`)?.get(sourceValue) ?? [])
      ];
      if (!targets.length) continue;
      if ((link.cardinality === "many_to_one" || link.cardinality === "one_to_one") && targets.length > 1) {
        throw new ValidatedDraftObjectPreviewError(
          `validated draft link ${link.id} resolved multiple targets for ${record.objectId}`,
          409
        );
      }
      resolvedLinks[link.id] = targets;
    }
    return Object.keys(resolvedLinks).length ? { ...record, links: resolvedLinks } : record;
  });
}

async function validatedDraftTargetPropertyIndex(input: {
  persistence: DataConnectionMirrorDatasetPersistence;
  namespace: string;
  projectId: string;
  objectType: OntologyObjectTypeDefinition;
  propertyId: string;
}): Promise<ReadonlyMap<string, readonly string[]>> {
  const index = new Map<string, string[]>();
  const seenCursors = new Set<string>();
  let cursor: { updatedAt: string; rowId: string } | undefined;
  let scannedRows = 0;
  do {
    const page = await input.persistence.listRowsPage(input.namespace, {
      activeOnly: true,
      limit: 2_000,
      ...(cursor ? { cursor } : {}),
      filters: {
        ...validatedDraftMirrorRowFilters(input.projectId, input.objectType)
      }
    });
    for (const row of page.rows) {
      scannedRows += 1;
      if (scannedRows > 100_000) {
        throw new ValidatedDraftObjectPreviewError(
          `validated draft link target ${input.objectType.id} exceeds the 100000-row preview budget`,
          413
        );
      }
      const record = dataConnectionMirroredDatasetRowObjectRecord(row, input.objectType);
      const value = relationshipValue(record.properties[input.propertyId]);
      if (!value) continue;
      const objectIds = index.get(value) ?? [];
      if (!objectIds.includes(record.objectId)) objectIds.push(record.objectId);
      index.set(value, objectIds);
    }
    const nextCursor = page.nextCursor;
    if (!nextCursor) {
      cursor = undefined;
    } else {
      const cursorKey = `${nextCursor.updatedAt}:${nextCursor.rowId}`;
      if (seenCursors.has(cursorKey)) {
        throw new ValidatedDraftObjectPreviewError(
          "validated draft link target pagination cursor did not advance",
          503
        );
      }
      seenCursors.add(cursorKey);
      cursor = nextCursor;
    }
  } while (cursor);
  return index;
}

async function validatedDraftObjectRecords(input: {
  persistence: DataConnectionMirrorDatasetPersistence;
  namespace: string;
  projectId: string;
  objectType: OntologyObjectTypeDefinition;
}): Promise<PlatformObjectRecord[]> {
  const records: PlatformObjectRecord[] = [];
  const seenCursors = new Set<string>();
  let cursor: { updatedAt: string; rowId: string } | undefined;
  do {
    const page = await input.persistence.listRowsPage(input.namespace, {
      activeOnly: true,
      limit: 2_000,
      ...(cursor ? { cursor } : {}),
      filters: {
        ...validatedDraftMirrorRowFilters(input.projectId, input.objectType)
      }
    });
    for (const row of page.rows) {
      if (records.length >= 100_000) {
        throw new ValidatedDraftObjectPreviewError(
          `validated draft traversal object type ${input.objectType.id} exceeds the 100000-row preview budget`,
          413
        );
      }
      records.push(dataConnectionMirroredDatasetRowObjectRecord(row, input.objectType));
    }
    const nextCursor = page.nextCursor;
    if (!nextCursor) {
      cursor = undefined;
    } else {
      const cursorKey = `${nextCursor.updatedAt}:${nextCursor.rowId}`;
      if (seenCursors.has(cursorKey)) {
        throw new ValidatedDraftObjectPreviewError(
          "validated draft traversal pagination cursor did not advance",
          503
        );
      }
      seenCursors.add(cursorKey);
      cursor = nextCursor;
    }
  } while (cursor);
  return records;
}

function emptyDraftTraversal(
  request: PlatformObjectLinkTraversalRequest,
  direction: "outgoing" | "incoming",
  source: PlatformObjectRecord | null = null
): PlatformObjectLinkTraversalResponse {
  return {
    ok: true,
    kind: "object_link_traversal",
    generatedAt: new Date().toISOString(),
    source,
    linkTypeId: request.linkTypeId,
    direction,
    total: 0,
    objectIds: [],
    missingObjectIds: [],
    records: []
  };
}

function relationshipValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  return String(value).trim();
}

function validatedDraftMirrorRowFilters(
  projectId: string,
  objectType: OntologyObjectTypeDefinition
): { projectId: string; resourceId?: string; targetObjectTypeId?: string } {
  const resourceIds = Array.from(new Set(objectType.dataSources.flatMap((dataSourceId) => {
    const binding = parseOntologyProjectDatasetDataSourceId(dataSourceId);
    return binding?.projectId === projectId ? [binding.resourceId] : [];
  })));
  if (resourceIds.length > 1) {
    throw new ValidatedDraftObjectPreviewError(
      `validated draft object type ${objectType.id} has multiple project Dataset resources; paged preview requires one materialized resource`,
      409
    );
  }
  return resourceIds[0]
    ? { projectId, resourceId: resourceIds[0] }
    : { projectId, targetObjectTypeId: objectType.id };
}

function encodeValidatedDraftObjectPreviewCursor(
  cursor: ValidatedDraftObjectPreviewCursor
): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeValidatedDraftObjectPreviewCursor(
  value: string,
  projectId: string,
  objectTypeId: string
): ValidatedDraftObjectPreviewCursor {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    throw new ValidatedDraftObjectPreviewError("draft object preview cursor is invalid");
  }
  if (!isRecord(decoded)
    || decoded.version !== 1
    || decoded.projectId !== projectId
    || decoded.objectTypeId !== objectTypeId
    || typeof decoded.updatedAt !== "string"
    || !Number.isFinite(new Date(decoded.updatedAt).getTime())
    || typeof decoded.rowId !== "string"
    || !decoded.rowId.trim()) {
    throw new ValidatedDraftObjectPreviewError(
      "draft object preview cursor does not match the requested project object type"
    );
  }
  return decoded as unknown as ValidatedDraftObjectPreviewCursor;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
