import { createHash } from "node:crypto";
import {
  ontologyObjectTypeMatchesResourceBinding,
  ontologyResourceBinding,
  resolveOntologyLinkObjectType,
  type OntologyLinkDefinition,
  type OntologyObjectTypeDefinition,
  type OntologyRegistryResponse,
  type OntologyResourceBinding
} from "#shared/ontology";
import type {
  PlatformObjectLinkTraversalRequest,
  PlatformObjectLinkTraversalResponse,
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectRecord
} from "#shared/objects";
import { matchesPlatformObjectSearch } from "#shared/objects";
import type { DataConnectionMirroredDatasetRowRecord } from "#shared/data-connection";
import type { ResolvedPlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { PlatformFoundryConfigService, PlatformObjectSetAccessRequest } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../../projects/platform_project_contract.js";
import type {
  DataConnectionMirroredDatasetRowCursor,
  DataConnectionMirrorDatasetPersistence
} from "../../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import { dataConnectionMirroredDatasetRowObjectRecord } from "../../../data_connection/storage/mirror_dataset_object_projection.js";
import { ONTOLOGY_MAIN_BRANCH_ID } from "../../../ontology/branching/ontology_branch_model.js";
import { PlatformGeneratedJoinTableError } from "../../../ontology/maintenance/platform_ontology_generated_join_table_errors.js";
import { scopedDefinitionKey } from "../../../ontology/promotion/platform_ontology_promotion_validation_payload.js";
import { ontologyDraftResourcesForCatalog } from "../../../ontology/registry/ontology_draft_catalog_projection.js";
import { parseOntologyProjectDatasetDataSourceId } from "../../../ontology/registry/platform_ontology_dataset_sources.js";
import { authorizePlatformObjectRecord } from "../access/platform_object_security.js";
import { objectRelationshipKey } from "../platform_object_provider.js";
import {
  DatasetMaterializationBudgetError, materializeOntologyProjectDatasetObjects, readOntologyProjectDatasetJoinPairs
} from "./platform_project_dataset_objects.js";

const MAX_RELATIONSHIP_PREVIEW_ROWS = 100_000;

interface DraftPreviewInput {
  persistence: DataConnectionMirrorDatasetPersistence;
  foundryConfig: PlatformFoundryConfigService;
  ontology: OntologyRegistryResponse;
  projects?: PlatformProjectService;
  objectAccess?: PlatformObjectSetAccessRequest;
  filterRegistry?(registry: OntologyRegistryResponse): Promise<OntologyRegistryResponse>;
  canReadResource?(resourceId: string): Promise<boolean>;
  namespace: string;
  tenant: ResolvedPlatformTenantScope;
  projectId: string;
  branchId?: string;
}

type DraftPreviewPosition =
  | { kind: "offset"; offset: number }
  | { kind: "mirror"; row: DataConnectionMirroredDatasetRowCursor };

type PreviewDirection = "incoming" | "outgoing";

interface PreviewRelationshipJoin {
  source: string;
  target: string;
  edges?: ReadonlyMap<string, ReadonlySet<string>>;
}

export class ValidatedDraftObjectPreviewError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
  }
}

export async function queryValidatedDraftObjectPreviewPage(input: DraftPreviewInput & {
  query: PlatformObjectQueryRequest;
}): Promise<PlatformObjectQueryResponse> {
  const { projectId, query } = input;
  if (!projectId.trim() || query.projectId !== projectId) {
    throw new ValidatedDraftObjectPreviewError("draft object preview requires an exact project scope");
  }
  if (!query.objectTypeId?.trim()) {
    throw new ValidatedDraftObjectPreviewError("objectTypeId is required");
  }
  if (query.filterExpression || query.filters) {
    throw new ValidatedDraftObjectPreviewError("validated draft object preview currently supports complete object type pages only or text search");
  }
  const preview = await readDraftPreview(input);
  const objectType = selectPreviewObjectType(preview.objectTypes, query.objectTypeId, query, projectId);
  const search = query.query?.trim();
  const scope = previewCursorScope(input, objectType, search);
  const cursor = query.cursor ? decodePreviewCursor(query.cursor, scope) : undefined;
  const limit = query.limit ?? 100;
  const dataset = search ? (await preview.records.readAll(objectType)).filter(record =>
    record.objectId.toLowerCase() === search.toLowerCase()
    || matchesPlatformObjectSearch(search, [record.objectTypeId, record.objectId, record.displayName, ...Object.values(record.properties)])
  ) : await preview.records.readProjectDataset(objectType);
  let items: PlatformObjectRecord[];
  let total: number;
  let totalMode: PlatformObjectQueryResponse["totalMode"];
  let next: DraftPreviewPosition | undefined;
  if (dataset) {
    if (cursor && cursor.kind !== "offset") throw mismatchedPreviewCursor();
    const offset = cursor?.offset ?? 0;
    items = dataset.slice(offset, offset + limit);
    total = dataset.length;
    if (offset + items.length < total) next = { kind: "offset", offset: offset + items.length };
  } else {
    if (cursor && cursor.kind !== "mirror") throw mismatchedPreviewCursor();
    const filters = previewMirrorRowFilters(projectId, objectType);
    const page = await input.persistence.listRowsPage(input.namespace, {
      activeOnly: true,
      limit,
      ...(cursor ? { cursor: cursor.row } : {}),
      filters: { ...input.tenant, ...filters }
    });
    items = await preview.records.projectMirrorRows(objectType, page.rows);
    const isRestricted = preview.records.isPolicyProtected(objectType) || items.length !== page.rows.length
      || Boolean(input.canReadResource && !filters.resourceId);
    total = isRestricted ? items.length : page.summary?.active ?? items.length;
    if (isRestricted && (cursor || page.nextCursor)) totalMode = "lower_bound";
    else if (!isRestricted && page.summary?.totalMode) totalMode = page.summary.totalMode;
    if (page.nextCursor) next = { kind: "mirror", row: page.nextCursor };
  }
  items = await projectPreviewLinks(preview, objectType, items);
  return {
    ok: true,
    kind: "object_query",
    generatedAt: new Date().toISOString(),
    objectTypeId: objectType.id,
    total,
    ...(totalMode ? { totalMode } : {}),
    ...(search ? { query: search, queryMode: "search" } : {}),
    items,
    page: { limit, nextCursor: next ? encodePreviewCursor(scope, next) : null }
  };
}

export async function traverseValidatedDraftObjectPreview(input: DraftPreviewInput & {
  request: PlatformObjectLinkTraversalRequest;
}): Promise<PlatformObjectLinkTraversalResponse> {
  const { projectId, request } = input;
  if (!projectId.trim() || request.projectId !== projectId) {
    throw new ValidatedDraftObjectPreviewError("draft link traversal requires an exact project scope");
  }
  const preview = await readDraftPreview(input);
  const candidates = preview.draftLinks.filter(candidate => candidate.id === request.linkTypeId);
  if (!candidates.length) throw new ValidatedDraftObjectPreviewError("validated project draft link not found", 404);
  const direction = request.direction ?? "outgoing";
  const directional = candidates.filter(link => endpointIds(link, direction).sourceId === request.objectTypeId);
  if (!directional.length) {
    throw new ValidatedDraftObjectPreviewError("validated draft link does not match the object type in the requested direction", 409);
  }
  const sourceType = selectPreviewObjectType(preview.objectTypes, request.objectTypeId, request, projectId);
  const matchesSource = directional.filter(link =>
    resolvePreviewEndpoint(preview, link, request.objectTypeId) === sourceType
  );
  if (!matchesSource.length) throw new ValidatedDraftObjectPreviewError("validated project draft link not found for this object binding", 404);
  if (matchesSource.length > 1) {
    throw new ValidatedDraftObjectPreviewError("multiple draft link definitions match the object binding", 409);
  }
  const link = matchesSource[0]!;
  const targetType = resolvePreviewEndpoint(preview, link, endpointIds(link, direction).targetId);
  if (!targetType) {
    throw new ValidatedDraftObjectPreviewError(`validated draft link ${link.id} does not identify a unique target object binding`, 409);
  }
  const join = await resolvePreviewRelationship(preview, link, direction, sourceType, targetType);
  if (!join) {
    throw new ValidatedDraftObjectPreviewError(`validated draft link ${link.id} backing data or mapping is unavailable`, 409);
  }
  const source = (await preview.records.readAll(sourceType)).find(record => record.objectId === request.objectId) ?? null;
  const targetKeys = new Set(previewRelationshipTargetKeys(join, source));
  const matched = new Map<string, PlatformObjectRecord>();
  if (targetKeys.size) {
    for (const record of await preview.records.readAll(targetType)) {
      if (targetKeys.has(objectRelationshipKey(record.properties[join.target]))) matched.set(record.objectId, record);
    }
  }
  checkRelationshipCardinality(link, direction, matched.size, request.objectId);
  const records = [...matched.values()].slice(0, Math.max(1, Math.min(request.limit ?? 100, 1_000)));
  return {
    ok: true,
    kind: "object_link_traversal",
    generatedAt: new Date().toISOString(),
    source,
    linkTypeId: link.id,
    direction,
    total: matched.size,
    objectIds: records.map(record => record.objectId),
    missingObjectIds: [],
    records
  };
}

async function readDraftPreview(input: DraftPreviewInput) {
  const { tenant, projectId, branchId = ONTOLOGY_MAIN_BRANCH_ID } = input;
  const drafts = await input.foundryConfig.listPendingOntologyDrafts({ ...tenant, projectId, branchId });
  const projection = ontologyDraftResourcesForCatalog(input.ontology, drafts, projectId);
  const registry = input.filterRegistry ? await input.filterRegistry(projection.registry) : projection.registry;
  const draftTypeKeys = new Set(projection.objectTypes.map(scopedDefinitionKey));
  const objectTypes = registry.objectTypes.filter(type => {
    const owner = type.projectBinding?.projectId || type.projectId;
    return owner ? owner === projectId : hasProjectDataset(type, projectId) || draftTypeKeys.has(scopedDefinitionKey(type));
  });
  const links = registry.links.filter(link => {
    const owner = link.projectBinding?.projectId || link.projectId;
    return !owner || owner === projectId;
  });
  const draftLinkKeys = new Set(projection.links.map(scopedDefinitionKey));
  return {
    projectId,
    objectTypes,
    links,
    draftLinks: links.filter(link => draftLinkKeys.has(scopedDefinitionKey(link))),
    records: createPreviewRecordReader(input, registry)
  };
}

type DraftPreview = Awaited<ReturnType<typeof readDraftPreview>>;

function selectPreviewObjectType(
  objectTypes: readonly OntologyObjectTypeDefinition[],
  id: string,
  binding: OntologyResourceBinding,
  projectId: string
): OntologyObjectTypeDefinition {
  const matches = objectTypes.filter(type => type.id === id && ontologyObjectTypeMatchesResourceBinding(type, binding, projectId));
  if (matches.length > 1) {
    throw new ValidatedDraftObjectPreviewError(`object type ${id} has multiple Dataset bindings; select a resource to preview`, 409);
  }
  if (!matches[0]) throw new ValidatedDraftObjectPreviewError("validated project draft object type not found", 404);
  return matches[0];
}

function resolvePreviewEndpoint(preview: DraftPreview, link: OntologyLinkDefinition, endpointId: string) {
  return resolveOntologyLinkObjectType(preview.objectTypes, link, endpointId, preview.projectId);
}

function endpointIds(link: OntologyLinkDefinition, direction: PreviewDirection) {
  return direction === "outgoing" ? { sourceId: link.from, targetId: link.to } : { sourceId: link.to, targetId: link.from };
}

async function resolvePreviewRelationship(
  preview: DraftPreview,
  link: OntologyLinkDefinition,
  direction: PreviewDirection,
  sourceType: OntologyObjectTypeDefinition,
  targetType: OntologyObjectTypeDefinition
): Promise<PreviewRelationshipJoin | undefined> {
  if (link.joinMethod === "dataset") {
    const mapping = link.datasetJoin;
    if (!mapping) return undefined;
    const pairs = await preview.records.readJoinDataset(link);
    if (!pairs) return undefined;
    const properties = direction === "outgoing"
      ? { source: mapping.fromProperty, target: mapping.toProperty }
      : { source: mapping.toProperty, target: mapping.fromProperty };
    return { ...properties, edges: indexPreviewEdges(pairs, direction) };
  }
  if (link.joinMethod === "object_type") {
    const mapping = link.backingObject;
    const backingType = mapping && resolvePreviewEndpoint(preview, link, mapping.objectTypeId);
    if (!mapping || !backingType) return undefined;
    const edges = (await preview.records.readAll(backingType)).map(record =>
      [record.properties[mapping.fromProperty], record.properties[mapping.toProperty]] as const
    );
    return { source: sourceType.primaryKey, target: targetType.primaryKey, edges: indexPreviewEdges(edges, direction) };
  }
  const from = link.sourceProperty?.trim();
  const to = link.targetProperty?.trim();
  if (!from || !to) return undefined;
  return direction === "outgoing" ? { source: from, target: to } : { source: to, target: from };
}

function indexPreviewEdges(pairs: ReadonlyArray<readonly [unknown, unknown]>, direction: PreviewDirection) {
  const edges = new Map<string, Set<string>>();
  for (const [fromValue, toValue] of pairs) {
    const from = objectRelationshipKey(fromValue);
    const to = objectRelationshipKey(toValue);
    if (!from || !to) continue;
    const [source, target] = direction === "outgoing" ? [from, to] : [to, from];
    const targets = edges.get(source) ?? new Set<string>();
    targets.add(target);
    edges.set(source, targets);
  }
  return edges;
}

function previewRelationshipTargetKeys(join: PreviewRelationshipJoin, record: PlatformObjectRecord | null): Iterable<string> {
  const sourceKey = objectRelationshipKey(record?.properties[join.source]);
  if (!sourceKey) return [];
  return join.edges ? join.edges.get(sourceKey) ?? [] : [sourceKey];
}

async function projectPreviewLinks(
  preview: DraftPreview,
  source: OntologyObjectTypeDefinition,
  records: PlatformObjectRecord[]
): Promise<PlatformObjectRecord[]> {
  if (!records.length) return records;
  const joins: Array<{ link: OntologyLinkDefinition; join: PreviewRelationshipJoin; targets: Map<string, Set<string>> }> = [];
  const indexes = new Map<string, Map<string, Set<string>>>();
  for (const link of preview.links) {
    if (link.from !== source.id || resolvePreviewEndpoint(preview, link, source.id) !== source) continue;
    const target = resolvePreviewEndpoint(preview, link, link.to);
    if (!target) continue;
    const join = await resolvePreviewRelationship(preview, link, "outgoing", source, target);
    if (!join || join.edges?.size === 0) continue;
    const key = JSON.stringify([scopedDefinitionKey(target), join.target]);
    let targets = indexes.get(key);
    if (!targets) {
      targets = new Map();
      for (const record of await preview.records.readAll(target)) {
        const value = objectRelationshipKey(record.properties[join.target]);
        if (!value) continue;
        const ids = targets.get(value) ?? new Set<string>();
        ids.add(record.objectId);
        targets.set(value, ids);
      }
      indexes.set(key, targets);
    }
    joins.push({ link, join, targets });
  }
  if (!joins.length) return records;
  return records.map(record => {
    const links = { ...record.links };
    for (const { link, join, targets } of joins) {
      const ids = new Set<string>();
      for (const key of previewRelationshipTargetKeys(join, record)) {
        for (const id of targets.get(key) ?? []) ids.add(id);
      }
      checkRelationshipCardinality(link, "outgoing", ids.size, record.objectId);
      if (ids.size) links[link.id] = [...ids];
    }
    return Object.keys(links).length ? { ...record, links } : record;
  });
}

function checkRelationshipCardinality(
  link: OntologyLinkDefinition, direction: PreviewDirection, targetCount: number, objectId: string
) {
  const requiresOne = link.cardinality === "one_to_one"
    || link.cardinality === (direction === "outgoing" ? "many_to_one" : "one_to_many");
  if (requiresOne && targetCount > 1) {
    throw new ValidatedDraftObjectPreviewError(`validated draft link ${link.id} resolved multiple targets for ${objectId}`, 409);
  }
}

function createPreviewRecordReader(input: DraftPreviewInput, registry: OntologyRegistryResponse) {
  const allowedResources = new Map<string, Promise<boolean>>();
  const publishedTypes = new Map(input.ontology.objectTypes.map(type => [scopedDefinitionKey(type), type]));
  const loadedTypes = new Map<string, Promise<PlatformObjectRecord[]>>();
  const { resourceId: _resourceId, resourceType: _resourceType, ...projectAccess } = input.objectAccess ?? {};
  // Keep the caller's identity for reads spanning multiple resources in the same project.
  const projectObjectAccess = input.objectAccess && { ...projectAccess, mode: "read" as const, scope: "project" as const };
  const canRead = (resourceId: string) => {
    const existing = allowedResources.get(resourceId);
    if (existing) return existing;
    const result = input.canReadResource?.(resourceId) ?? Promise.resolve(true);
    allowedResources.set(resourceId, result);
    return result;
  };
  const policyType = (type: OntologyObjectTypeDefinition) => publishedTypes.get(scopedDefinitionKey(type)) ?? type;
  const visibleRecords = (type: OntologyObjectTypeDefinition, records: PlatformObjectRecord[]) => {
    const policy = policyType(type);
    if (!policy.security) return records;
    return records.flatMap(record => {
      const result = authorizePlatformObjectRecord(record, policy, input.objectAccess);
      return result.record ? [result.record] : [];
    });
  };
  async function readProjectDataset(type: OntologyObjectTypeDefinition) {
    const kind = type.sourceBlueprint?.kind;
    const hasDataset = hasProjectDataset(type, input.projectId);
    if (kind !== "pipeline_output" && (kind !== "batch" || !hasDataset)) return undefined;
    const records = await materializeOntologyProjectDatasetObjects({
      ...registry, objectTypes: [type], links: []
    }, input.projects, projectObjectAccess);
    const isFileDataset = ontologyResourceBinding(type).resourceType === "upload-files";
    if (!records.length && kind !== "pipeline_output" && !isFileDataset) return undefined;
    return visibleRecords(type, records);
  }
  async function readJoinDataset(link: OntologyLinkDefinition) {
    const binding = link.datasetJoin && parseOntologyProjectDatasetDataSourceId(link.datasetJoin.dataSourceId);
    if (!binding || binding.projectId !== input.projectId || !await canRead(binding.resourceId)) return undefined;
    try {
      return await readOntologyProjectDatasetJoinPairs(link, input.projects, projectObjectAccess);
    } catch (error) {
      if (error instanceof DatasetMaterializationBudgetError) throw new ValidatedDraftObjectPreviewError(error.message, 413);
      if (error instanceof PlatformGeneratedJoinTableError) throw new ValidatedDraftObjectPreviewError(error.message, error.status);
      throw error;
    }
  }
  async function projectMirrorRows(type: OntologyObjectTypeDefinition, rows: readonly DataConnectionMirroredDatasetRowRecord[]) {
    const decisions = await Promise.all([...new Set(rows.map(row => row.resourceId))].map(async resourceId =>
      [resourceId, resourceId ? await canRead(resourceId) : !input.canReadResource] as const
    ));
    const allowed = new Map(decisions);
    return visibleRecords(type, rows.filter(row => allowed.get(row.resourceId)).map(row =>
      dataConnectionMirroredDatasetRowObjectRecord(row, type)
    ));
  }
  async function readAll(type: OntologyObjectTypeDefinition): Promise<PlatformObjectRecord[]> {
    const key = scopedDefinitionKey(type);
    let records = loadedTypes.get(key);
    if (!records) {
      records = loadAll(type);
      loadedTypes.set(key, records);
    }
    return records;
  }
  async function loadAll(type: OntologyObjectTypeDefinition): Promise<PlatformObjectRecord[]> {
    const dataset = await readProjectDataset(type);
    if (dataset) return dataset;
    const filters = { ...input.tenant, ...previewMirrorRowFilters(input.projectId, type) };
    const records: PlatformObjectRecord[] = [];
    const seenCursors = new Set<string>();
    let scannedRows = 0;
    let cursor: DataConnectionMirroredDatasetRowCursor | undefined;
    do {
      const page = await input.persistence.listRowsPage(input.namespace, { activeOnly: true, limit: 2_000, cursor, filters });
      scannedRows += page.rows.length;
      if (scannedRows > MAX_RELATIONSHIP_PREVIEW_ROWS) {
        throw new ValidatedDraftObjectPreviewError(`validated draft relationship ${type.id} exceeds the 100000-row preview budget`, 413);
      }
      for (const record of await projectMirrorRows(type, page.rows)) records.push(record);
      cursor = page.nextCursor;
      if (cursor) {
        const key = JSON.stringify([cursor.updatedAt, cursor.rowId, cursor.mirrorId]);
        if (seenCursors.has(key)) throw new ValidatedDraftObjectPreviewError("validated draft link pagination cursor did not advance", 503);
        seenCursors.add(key);
      }
    } while (cursor);
    return records;
  }
  return { readProjectDataset, projectMirrorRows, readAll, readJoinDataset,
    isPolicyProtected: (type: OntologyObjectTypeDefinition) => Boolean(policyType(type).security) };
}

function hasProjectDataset(objectType: OntologyObjectTypeDefinition, projectId: string): boolean {
  return objectType.dataSources.some(source => parseOntologyProjectDatasetDataSourceId(source)?.projectId === projectId);
}

function previewMirrorRowFilters(projectId: string, objectType: OntologyObjectTypeDefinition) {
  const resourceIds = new Set(objectType.dataSources.flatMap(source => {
    const dataset = parseOntologyProjectDatasetDataSourceId(source);
    return dataset?.projectId === projectId ? [dataset.resourceId] : [];
  }));
  if (resourceIds.size > 1) {
    throw new ValidatedDraftObjectPreviewError(
      `validated draft object type ${objectType.id} has multiple project Dataset resources; paged preview requires one materialized resource`, 409
    );
  }
  const [dataset] = resourceIds;
  if (dataset) return { projectId, resourceId: dataset };
  return { projectId, ...ontologyResourceBinding(objectType), targetObjectTypeId: objectType.id };
}

function previewCursorScope(input: DraftPreviewInput, type: OntologyObjectTypeDefinition, search?: string): string {
  return createHash("sha256").update(JSON.stringify([
    input.tenant.organizationId, input.tenant.spaceId, input.projectId, input.branchId ?? ONTOLOGY_MAIN_BRANCH_ID,
    scopedDefinitionKey(type), type.primaryKey, [...type.dataSources].sort(), search
  ])).digest("base64url");
}

function encodePreviewCursor(scope: string, position: DraftPreviewPosition): string {
  return Buffer.from(JSON.stringify({ version: 3, scope, ...position }), "utf8").toString("base64url");
}

function decodePreviewCursor(value: string, scope: string): DraftPreviewPosition {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    throw new ValidatedDraftObjectPreviewError("draft object preview cursor is invalid");
  }
  if (!isRecord(decoded) || decoded.version !== 3 || decoded.scope !== scope) throw mismatchedPreviewCursor();
  if (decoded.kind === "offset" && typeof decoded.offset === "number" && Number.isSafeInteger(decoded.offset) && decoded.offset >= 0) {
    return { kind: "offset", offset: decoded.offset };
  }
  if (decoded.kind === "mirror" && isRecord(decoded.row)) {
    const { updatedAt, rowId, mirrorId } = decoded.row;
    if (typeof updatedAt === "string" && Number.isFinite(Date.parse(updatedAt))
      && typeof rowId === "string" && rowId.trim() && (mirrorId === undefined || typeof mirrorId === "string")) {
      return { kind: "mirror", row: { updatedAt, rowId, ...(mirrorId ? { mirrorId } : {}) } };
    }
  }
  throw new ValidatedDraftObjectPreviewError("draft object preview cursor is invalid");
}

function mismatchedPreviewCursor(): ValidatedDraftObjectPreviewError {
  return new ValidatedDraftObjectPreviewError("draft object preview cursor does not match the requested branch and Dataset binding");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
