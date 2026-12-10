import type {
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectRecord,
  PlatformObjectSetAccessDecision,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetLineage,
  PlatformObjectSetPolicyDescriptor,
  PlatformObjectSetPolicyResponse,
  PlatformObjectSetPolicySaveRequest,
  PlatformObjectSetQueryResponse,
  PlatformObjectSetSaveRequest,
  PlatformSavedObjectSetReadOptions,
  PlatformSavedObjectSetDeleteRequest,
  PlatformSavedObjectSetDeleteResponse,
  PlatformSavedObjectSetListResponse,
  PlatformSavedObjectSetRecord,
  PlatformSavedObjectSetResponse
} from "../../../core/runtime/platform_runtime_services.js";
import { accessCanUseFullObjectScope } from "../access/platform_object_scope_access.js";
import {
  objectSetAccessDecision,
  objectSetListAccessDecision,
  PlatformObjectSetAccessDeniedError
} from "../access/platform_object_set_access.js";
import {
  objectSetPolicyKey,
  objectSetPolicyRegistryResponse,
  objectSetPolicyResponse,
  normalizeObjectSetPolicySaveRequest
} from "./platform_object_set_policies.js";
import { queryPlatformObjectRecords } from "../query/platform_object_query.js";
import { platformObjectQueryKernelReadModel } from "../query/platform_object_query.js";
import { parseOntologyProjectDatasetDataSourceId } from "../../../ontology/registry/platform_ontology_dataset_sources.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { PlatformPersistenceConflictError } from "../../../core/persistence/platform_persistence_helpers.js";
import {
  assertSavedObjectSetDerivationChain,
  collectSavedObjectSetSourceChain,
  type SavedObjectSetChainNode
} from "./platform_object_set_derivation_chain.js";

type ObjectMember = Pick<PlatformObjectRecord, "objectTypeId" | "objectId">;

export class InMemorySavedObjectSetStore {
  private readonly objectSets = new Map<string, { definition: PlatformSavedObjectSetRecord; members: ObjectMember[] }>();
  private readonly policyRecords = new Map<string, PlatformObjectSetPolicyDescriptor>();

  constructor(private readonly getRecords: (access?: PlatformObjectSetAccessRequest) => PlatformObjectRecord[] | Promise<PlatformObjectRecord[]>) {}

  private tenantPrefix(access?: PlatformObjectSetAccessRequest): string {
    const tenant = platformTenantScope(access);
    return `${tenant.organizationId}\0${tenant.spaceId}\0`;
  }

  private objectSetKey(objectSetId: string, access?: PlatformObjectSetAccessRequest): string {
    return `${this.tenantPrefix(access)}${objectSetId}`;
  }

  private sourceChain(target: SavedObjectSetChainNode, access?: PlatformObjectSetAccessRequest, replacement?: PlatformSavedObjectSetRecord) {
    if (!target.derivation) return [];
    return collectSavedObjectSetSourceChain(target.derivation.sourceObjectSetId, id =>
      id === replacement?.objectSetId ? replacement : this.objectSets.get(this.objectSetKey(id, access))?.definition
    );
  }

  private readableSources(target: SavedObjectSetChainNode, access?: PlatformObjectSetAccessRequest) {
    const sources = this.sourceChain(target, access);
    if (!target.derivation) return sources;
    assertSavedObjectSetDerivationChain(target, sources);
    const policies = this.policyList(access);
    for (const source of sources) {
      const decision = objectSetAccessDecision(source, access, "read", policies);
      if (!decision.ok) throw new PlatformObjectSetAccessDeniedError(decision);
    }
    return sources;
  }

  async save(
    request: PlatformObjectSetSaveRequest,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformSavedObjectSetResponse> {
    const scopedRequest = objectSetSaveRequestWithAccessScope(request, access);
    const records = await this.getRecords(access);
    const objectSet = scopedRequest.derivation
      ? this.derivedObjectSet(records, scopedRequest, access)
      : objectSetQuery(records, scopedRequest.query);
    assertRequiredSavedObjectSetMembership(scopedRequest, objectSet.total);
    const key = this.objectSetKey(savedObjectSetId(scopedRequest, objectSet), access);
    const saved = savedObjectSetRecord(scopedRequest, objectSet, this.objectSets.get(key)?.definition);
    const decision = objectSetAccessDecision(saved, access, "write", this.policyList(access));
    if (!decision.ok) throw new PlatformObjectSetAccessDeniedError(decision);
    if (this.objectSets.has(key)) {
      const prefix = this.tenantPrefix(access);
      for (const [candidateKey, { definition }] of this.objectSets) {
        if (candidateKey === key || !candidateKey.startsWith(prefix) || !definition.derivation) continue;
        const sources = this.sourceChain(definition, access, saved);
        if (sources.some(source => source.objectSetId === saved.objectSetId)) assertSavedObjectSetDerivationChain(definition, sources);
      }
    }
    this.objectSets.set(key, { definition: saved, members: objectSet.records.map(({ objectTypeId, objectId }) => ({ objectTypeId, objectId })) });
    return savedObjectSetResponse(saved, objectSet.records, decision);
  }

  private derivedObjectSet(
    records: PlatformObjectRecord[],
    request: PlatformObjectSetSaveRequest,
    access?: PlatformObjectSetAccessRequest
  ): PlatformObjectSetQueryResponse {
    const derivation = request.derivation;
    if (!derivation || !request.objectSetId) throw new Error("A derived ObjectSet requires a stable objectSetId.");
    const [source] = this.readableSources({
      objectSetId: request.objectSetId, objectTypeId: request.query.objectTypeId,
      projectId: request.projectId, query: request.query, derivation
    }, access);
    const entry = this.objectSets.get(this.objectSetKey(source!.objectSetId, access))!;
    const sourceRecords = recordsForSavedObjectSet(records, entry.definition, entry.members);
    const targetIds = new Set(sourceRecords.flatMap((record) => derivation.linkTypeIds
      .flatMap((linkTypeId) => record.links?.[linkTypeId] ?? [])));
    const targets = records.filter((record) =>
      record.objectTypeId === derivation.targetObjectTypeId && targetIds.has(record.objectId));
    return objectSetQuery(targets, request.query);
  }

  async list(
    limit: number,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformSavedObjectSetListResponse> {
    const prefix = this.tenantPrefix(access);
    const policies = this.policyList(access);
    const objectSets = Array.from(this.objectSets.entries())
      .filter(([key]) => key.startsWith(prefix))
      .map(([, entry]) => entry.definition)
      .filter((record) => {
        if (!objectSetAccessDecision(record, access, "read", policies).ok) return false;
        try {
          this.readableSources(record, access);
          return true;
        } catch (error) {
          if (error instanceof PlatformObjectSetAccessDeniedError || error instanceof PlatformPersistenceConflictError) return false;
          throw error;
        }
      });
    return savedObjectSetListResponse(
      objectSets
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .slice(0, boundedSavedObjectSetLimit(limit)),
      objectSetListAccessDecision(access)
    );
  }

  async delete(
    objectSetId: string,
    request: PlatformSavedObjectSetDeleteRequest,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformSavedObjectSetDeleteResponse | null> {
    const key = this.objectSetKey(objectSetId, access);
    const saved = this.objectSets.get(key)?.definition;
    if (!saved) return null;
    const decision = objectSetAccessDecision(saved, access, "write", this.policyList(access));
    if (!decision.ok) throw new PlatformObjectSetAccessDeniedError(decision);
    const prefix = this.tenantPrefix(access);
    const scopedSets = Array.from(this.objectSets.entries()).filter(([key]) => key.startsWith(prefix));
    assertSavedObjectSetDeletionAllowed(saved, request, scopedSets.map(([, entry]) => entry.definition));
    this.objectSets.delete(key);
    return savedObjectSetDeleteResponse(saved);
  }

  async get(
    objectSetId: string,
    access?: PlatformObjectSetAccessRequest,
    options: PlatformSavedObjectSetReadOptions = {}
  ): Promise<PlatformSavedObjectSetResponse | null> {
    const entry = this.objectSets.get(this.objectSetKey(objectSetId, access));
    if (!entry) return null;
    const saved = entry.definition;
    const decision = objectSetAccessDecision(saved, access, "read", this.policyList(access));
    if (decision.ok) this.readableSources(saved, access);
    const page = decision.ok
      ? savedObjectSetStaticPage(recordsForSavedObjectSet(await this.getRecords(access), saved, entry.members), saved, options)
      : undefined;
    return savedObjectSetResponse(saved, page?.records ?? [], decision, page);
  }

  async resolveMembers(
    objectSetId: string,
    access?: PlatformObjectSetAccessRequest
  ): Promise<{ objectSet: PlatformSavedObjectSetRecord; records: PlatformObjectRecord[] } | null> {
    const entry = this.objectSets.get(this.objectSetKey(objectSetId, access));
    if (!entry) return null;
    const saved = entry.definition;
    const decision = objectSetAccessDecision(saved, access, "read", this.policyList(access));
    if (!decision.ok) throw new PlatformObjectSetAccessDeniedError(decision);
    this.readableSources(saved, access);
    return {
      objectSet: saved,
      records: recordsForSavedObjectSet(await this.getRecords(access), saved, entry.members)
    };
  }

  async policies(access?: PlatformObjectSetAccessRequest) {
    const prefix = this.tenantPrefix(access);
    const objectSets = Array.from(this.objectSets.entries())
      .filter(([key]) => key.startsWith(prefix))
      .map(([, entry]) => entry.definition);
    return objectSetPolicyRegistryResponse(savedObjectSetPolicyIds(objectSets), this.policyList(access));
  }

  async savePolicy(
    request: PlatformObjectSetPolicySaveRequest,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectSetPolicyResponse> {
    const key = `${this.tenantPrefix(access)}${objectSetPolicyKey(request.policyId)}`;
    const existing = this.policyRecords.get(key);
    if (request.expectedUpdatedAt === null ? Boolean(existing) :
      request.expectedUpdatedAt !== undefined && existing?.updatedAt !== request.expectedUpdatedAt) {
      throw new PlatformObjectSetPolicyConflictError();
    }
    const policy = normalizeObjectSetPolicySaveRequest(request, existing);
    this.policyRecords.set(key, policy);
    return objectSetPolicyResponse(policy);
  }

  private policyList(access?: PlatformObjectSetAccessRequest): PlatformObjectSetPolicyDescriptor[] {
    const prefix = this.tenantPrefix(access);
    return Array.from(this.policyRecords.entries())
      .filter(([key]) => key.startsWith(prefix))
      .map(([, policy]) => policy);
  }
}

export class PlatformObjectSetPolicyConflictError extends Error {
  readonly status = 409;

  constructor() {
    super("Saved ObjectSet policy changed since it was loaded; refresh before saving");
  }
}

export class PlatformEmptySavedObjectSetError extends Error {
  readonly status = 409;
  readonly code = "object_set_empty";
}

export class PlatformSavedObjectSetDeleteError extends Error {
  readonly status = 409;
}

export function assertSavedObjectSetDeletionAllowed(
  saved: PlatformSavedObjectSetRecord,
  request: PlatformSavedObjectSetDeleteRequest,
  visibleObjectSets: PlatformSavedObjectSetRecord[] = []
): void {
  if (!request.expectedMembershipVersion?.trim()) {
    throw new PlatformSavedObjectSetDeleteError("expectedMembershipVersion is required.");
  }
  if (saved.membershipVersion !== request.expectedMembershipVersion.trim()) {
    throw new PlatformSavedObjectSetDeleteError("Saved ObjectSet membership changed; refresh before deleting.");
  }
  if (request.requireEmpty && saved.total !== 0) {
    throw new PlatformSavedObjectSetDeleteError("Only an empty Saved ObjectSet may be deleted by this request.");
  }
  const dependent = visibleObjectSets.find((candidate) =>
    candidate.derivation?.sourceObjectSetId === saved.objectSetId
  );
  if (dependent) {
    throw new PlatformSavedObjectSetDeleteError(
      `Saved ObjectSet is referenced by derived ObjectSet ${dependent.objectSetId}.`
    );
  }
}

export function savedObjectSetDeleteResponse(
  saved: PlatformSavedObjectSetRecord,
  deletedAt = new Date().toISOString()
): PlatformSavedObjectSetDeleteResponse {
  return {
    ok: true,
    kind: "platform_saved_object_set_delete",
    objectSetId: saved.objectSetId,
    membershipVersion: saved.membershipVersion,
    deletedAt
  };
}

export function assertRequiredSavedObjectSetMembership(
  request: PlatformObjectSetSaveRequest,
  total: number
): void {
  if (request.requireNonEmpty && total === 0) {
    throw new PlatformEmptySavedObjectSetError(
      "The governed ObjectSet query resolved to no members; no ObjectSet was saved."
    );
  }
}

export function savedObjectSetRecord(
  request: PlatformObjectSetSaveRequest,
  objectSet: PlatformObjectSetQueryResponse,
  existing?: PlatformSavedObjectSetRecord
): PlatformSavedObjectSetRecord {
  const now = new Date().toISOString();
  const normalizedQuery = normalizedObjectQueryRequest(request.query);
  const projectId = textValue(request.projectId) ?? normalizedQuery.projectId;
  const resourceId = textValue(request.resourceId) ?? normalizedQuery.resourceId;
  const resourceType = textValue(request.resourceType) ?? normalizedQuery.resourceType;
  const name = textValue(request.name) || defaultSavedObjectSetName(normalizedQuery);
  const record: PlatformSavedObjectSetRecord = {
    objectSetId: savedObjectSetId(request, objectSet),
    sourceObjectSetId: objectSet.objectSetId,
    name,
    ...(projectId ? { projectId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    query: normalizedQuery,
    ...(request.derivation ? { derivation: normalizedObjectSetDerivation(request.derivation) } : {}),
    total: objectSet.total,
    objectIds: objectSet.objectIds,
    ...(objectSet.objectIdsTotal !== undefined ? { objectIdsTotal: objectSet.objectIdsTotal } : {}),
    ...(objectSet.objectIdsTotalMode !== undefined ? { objectIdsTotalMode: objectSet.objectIdsTotalMode } : {}),
    ...(objectSet.objectIdsHasMore !== undefined ? { objectIdsHasMore: objectSet.objectIdsHasMore } : {}),
    ...(objectSet.objectIdsLimit !== undefined ? { objectIdsLimit: objectSet.objectIdsLimit } : {}),
    ...(objectSet.objectIdsCursor !== undefined ? { objectIdsCursor: objectSet.objectIdsCursor } : {}),
    ...(objectSet.nextObjectIdsCursor !== undefined ? { nextObjectIdsCursor: objectSet.nextObjectIdsCursor } : {}),
    membershipVersion: savedObjectSetMembershipVersion(objectSet),
    ...(objectSet.lineage ? { lineage: objectSet.lineage, lineageVersion: objectSetLineageVersion(objectSet.lineage) } : {}),
    savedAt: existing?.savedAt ?? now,
    updatedAt: now,
    ...(textValue(request.description) ? { description: textValue(request.description) } : {}),
    ...(textValue(request.owner) ? { owner: textValue(request.owner) } : {}),
    ...(objectSet.objectTypeId ? { objectTypeId: objectSet.objectTypeId } : {}),
    ...(objectSet.query ? { queryText: objectSet.query } : {}),
    ...(textValue(request.securityPolicyId) ? { securityPolicyId: textValue(request.securityPolicyId) } : {})
  };
  return record;
}

export function savedObjectSetResponse(
  objectSet: PlatformSavedObjectSetRecord,
  records: PlatformObjectRecord[],
  access?: PlatformObjectSetAccessDecision,
  page?: PlatformSavedObjectSetPage
): PlatformSavedObjectSetResponse {
  const generatedAt = new Date().toISOString();
  const kernel = platformObjectQueryKernelReadModel(records, generatedAt);
  return {
    ok: true,
    kind: "saved_object_set",
    generatedAt,
    objectSet: page ? savedObjectSetRecordForPage(objectSet, page) : objectSet,
    records,
    ...(kernel ? { kernel } : {}),
    ...(access ? { access } : {})
  };
}

export function savedObjectSetListResponse(
  objectSets: PlatformSavedObjectSetRecord[],
  access?: PlatformObjectSetAccessDecision
): PlatformSavedObjectSetListResponse {
  return {
    ok: true,
    kind: "saved_object_sets",
    generatedAt: new Date().toISOString(),
    total: objectSets.length,
    objectSets,
    ...(access ? { access } : {})
  };
}

export function recordsForSavedObjectSet(
  records: PlatformObjectRecord[],
  saved: PlatformSavedObjectSetRecord,
  members?: readonly ObjectMember[]
): PlatformObjectRecord[] {
  const scopedRecords = recordsInSavedObjectSetScope(records, saved);
  const declaredType = saved.objectTypeId ?? saved.query.objectTypeId;
  const typedMembers = members ?? (declaredType ? saved.objectIds.map(objectId => ({objectTypeId: declaredType, objectId})) : undefined);
  if (typedMembers) {
    const key = ({objectTypeId, objectId}: ObjectMember) => JSON.stringify([objectTypeId, objectId]);
    const byTypedId = new Map(scopedRecords.map(record => [key(record), record]));
    return typedMembers.map(member => byTypedId.get(key(member)))
      .filter((record): record is PlatformObjectRecord => Boolean(record));
  }
  const uniqueById = new Map<string, PlatformObjectRecord | null>();
  for (const record of scopedRecords) {
    const existing = uniqueById.get(record.objectId);
    uniqueById.set(record.objectId, existing === undefined || existing?.objectTypeId === record.objectTypeId ? record : null);
  }
  return saved.objectIds.map(id => uniqueById.get(id)).filter((record): record is PlatformObjectRecord => Boolean(record));
}

export interface PlatformSavedObjectSetPage {
  objectIds: string[];
  total: number;
  membershipVersion?: string;
  sourceObjectSets?: readonly PlatformSavedObjectSetRecord[];
  totalMode?: PlatformObjectSetQueryResponse["objectIdsTotalMode"];
  hasMore?: boolean;
  limit: number;
  cursor?: string;
  nextCursor?: string;
  records: PlatformObjectRecord[];
}

export function savedObjectSetRecordForPage(
  objectSet: PlatformSavedObjectSetRecord,
  page: PlatformSavedObjectSetPage
): PlatformSavedObjectSetRecord {
  const {
    objectIds: _objectIds,
    objectIdsTotal: _objectIdsTotal,
    objectIdsTotalMode: _objectIdsTotalMode,
    objectIdsHasMore: _objectIdsHasMore,
    objectIdsLimit: _objectIdsLimit,
    objectIdsCursor: _objectIdsCursor,
    nextObjectIdsCursor: _nextObjectIdsCursor,
    ...base
  } = objectSet;
  return {
    ...base,
    total: page.total,
    membershipVersion: page.membershipVersion ?? base.membershipVersion,
    objectIds: page.objectIds,
    objectIdsTotal: page.total,
    ...(page.totalMode ? { objectIdsTotalMode: page.totalMode } : {}),
    ...(page.hasMore !== undefined ? { objectIdsHasMore: page.hasMore } : {}),
    objectIdsLimit: page.limit,
    ...(page.cursor ? { objectIdsCursor: page.cursor } : {}),
    ...(page.nextCursor ? { nextObjectIdsCursor: page.nextCursor } : {})
  };
}

export function objectQueryRequestWithAccessScope(
  request: PlatformObjectQueryRequest,
  access?: PlatformObjectSetAccessRequest
): PlatformObjectQueryRequest {
  if (!access) return request;
  const scope = objectSetScopeFromAccess(access);
  const requestedProjectId = textValue(request.projectId);
  const requestedResourceId = textValue(request.resourceId);
  const requestedResourceType = textValue(request.resourceType);
  const canUseRequestedResourceScope = !scope.resourceId
    && Boolean(scope.projectId)
    && requestedProjectId === scope.projectId
    && Boolean(requestedResourceId);
  const { projectId: _projectId, resourceId: _resourceId, resourceType: _resourceType, scope: _scope, ...unscoped } = request;
  return {
    ...unscoped,
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.resourceId
      ? { resourceId: scope.resourceId }
      : canUseRequestedResourceScope && requestedResourceId
        ? { resourceId: requestedResourceId }
        : {}),
    ...(scope.resourceType
      ? { resourceType: scope.resourceType }
      : canUseRequestedResourceScope && requestedResourceType
        ? { resourceType: requestedResourceType }
        : {}),
    ...(scope.scope ? { scope: scope.scope } : {})
  };
}

export function objectSetSaveRequestWithAccessScope(
  request: PlatformObjectSetSaveRequest,
  access?: PlatformObjectSetAccessRequest
): PlatformObjectSetSaveRequest {
  if (!access) return request;
  const scope = objectSetScopeFromAccess(access);
  const requestedProjectId = textValue(request.projectId);
  const requestedResourceId = textValue(request.resourceId);
  const requestedResourceType = textValue(request.resourceType);
  const canUseRequestedResourceScope = !scope.resourceId
    && Boolean(scope.projectId)
    && requestedProjectId === scope.projectId
    && Boolean(requestedResourceId);
  const { projectId: _projectId, resourceId: _resourceId, resourceType: _resourceType, ...unscoped } = request;
  return {
    ...unscoped,
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.resourceId
      ? { resourceId: scope.resourceId }
      : canUseRequestedResourceScope && requestedResourceId
        ? { resourceId: requestedResourceId }
        : {}),
    ...(scope.resourceType
      ? { resourceType: scope.resourceType }
      : canUseRequestedResourceScope && requestedResourceType
        ? { resourceType: requestedResourceType }
        : {}),
    query: objectQueryRequestWithAccessScope(request.query, access)
  };
}

export function boundedSavedObjectSetLimit(limit: number): number {
  return Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 25, 100));
}

export function savedObjectSetPolicyIds(records: PlatformSavedObjectSetRecord[]): string[] {
  return unique(records.map((record) => textValue(record.securityPolicyId) ?? ""));
}

export function normalizedObjectQueryRequest(request: PlatformObjectQueryRequest): PlatformObjectQueryRequest {
  return {
    ...(request.objectTypeId ? { objectTypeId: request.objectTypeId } : {}),
    ...(request.query ? { query: request.query } : {}),
    ...(request.filters ? { filters: request.filters } : {}),
    ...(request.filterExpression ? { filterExpression: request.filterExpression } : {}),
    ...(request.limit ? { limit: request.limit } : {}),
    ...(request.cursor ? { cursor: request.cursor } : {}),
    ...(request.objectIdsLimit ? { objectIdsLimit: request.objectIdsLimit } : {}),
    ...(request.objectIdsCursor ? { objectIdsCursor: request.objectIdsCursor } : {}),
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    ...(request.scope ? { scope: request.scope } : {}),
    ...(request.securityContextDigest ? { securityContextDigest: request.securityContextDigest } : {})
  };
}

export function objectSetQuery(
  records: PlatformObjectRecord[],
  request: PlatformObjectQueryRequest
): PlatformObjectSetQueryResponse {
  const query = queryPlatformObjectRecords(records, request);
  return objectSetQueryFromObjectQueryResponse(query, request);
}

export function objectSetQueryFromObjectQueryResponse(
  query: PlatformObjectQueryResponse,
  request: PlatformObjectQueryRequest
): PlatformObjectSetQueryResponse {
  return {
    ok: true,
    kind: "object_set",
    generatedAt: query.generatedAt,
    objectSetId: objectSetId(request),
    objectTypeId: query.objectTypeId,
    query: query.query,
    total: query.total,
    objectIds: query.items.map((record) => record.objectId),
    objectIdsTotal: query.total,
    ...(query.totalMode ? { objectIdsTotalMode: query.totalMode } : {}),
    ...(query.page.nextCursor !== null !== undefined ? { objectIdsHasMore: query.page.nextCursor !== null } : {}),
    objectIdsLimit: query.items.length,
    ...(request.objectIdsCursor ? { objectIdsCursor: request.objectIdsCursor } : {}),
    records: query.items,
    lineage: objectSetLineage(query.items),
    ...(query.kernel ? { kernel: query.kernel } : {})
  };
}

export function objectSetLineageVersion(lineage: PlatformObjectSetLineage): string {
  return hashObjectSetRequest(lineage);
}

export function hashObjectSetRequest(value: unknown): string {
  return hashObjectSetRequestWithWriter((writer) => writer.writeValue(value));
}

export interface StableObjectSetHashWriter {
  /** Writes trusted canonical JSON punctuation or an already encoded property name. */
  writeRaw(text: string): void;
  /** Writes one value using the legacy stable JSON encoding. */
  writeValue(value: unknown): void;
}

/**
 * Incrementally hashes a caller-produced stable JSON document. This exists for
 * large materializations whose top-level arrays must not be copied merely to
 * construct the hash input. Callers remain responsible for canonical key order
 * when using writeRaw.
 */
export function hashObjectSetRequestWithWriter(
  serialize: (writer: StableObjectSetHashWriter) => void
): string {
  let hash = 2166136261;
  const writeRaw = (text: string) => {
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
  };
  serialize({
    writeRaw,
    writeValue: (value) => stableStringifyChunks(value, writeRaw)
  });
  return (hash >>> 0).toString(36);
}

export function unique(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function savedObjectSetId(
  request: PlatformObjectSetSaveRequest,
  objectSet: PlatformObjectSetQueryResponse
): string {
  const explicit = textValue(request.objectSetId);
  if (explicit) return explicit;
  return `saved-object-set:${hashObjectSetRequest({
    name: textValue(request.name) ?? "",
    owner: textValue(request.owner) ?? "",
    projectId: textValue(request.projectId) ?? request.query.projectId ?? "",
    resourceId: textValue(request.resourceId) ?? request.query.resourceId ?? "",
    resourceType: textValue(request.resourceType) ?? request.query.resourceType ?? "",
    sourceObjectSetId: objectSet.objectSetId,
    query: normalizedObjectQueryRequest(request.query),
    derivation: request.derivation ? normalizedObjectSetDerivation(request.derivation) : undefined
  })}`;
}

export function normalizedObjectSetDerivation(
  derivation: NonNullable<PlatformObjectSetSaveRequest["derivation"]>
): NonNullable<PlatformObjectSetSaveRequest["derivation"]> {
  return {
    kind: "link_targets",
    sourceObjectSetId: derivation.sourceObjectSetId.trim(),
    linkTypeIds: unique(derivation.linkTypeIds.map((value) => value.trim())).sort(),
    targetObjectTypeId: derivation.targetObjectTypeId.trim(),
    direction: "outgoing"
  };
}

function savedObjectSetMembershipVersion(objectSet: PlatformObjectSetQueryResponse): string {
  return hashObjectSetRequest({
    sourceObjectSetId: objectSet.objectSetId,
    objectTypeId: objectSet.objectTypeId ?? "",
    objectIds: objectSet.objectIds,
    ...(!objectSet.objectTypeId ? { memberTypes: objectSet.records.map(record => record.objectTypeId) } : {}),
    objectIdsTotal: objectSet.objectIdsTotal ?? objectSet.objectIds.length,
    objectIdsTotalMode: objectSet.objectIdsTotalMode ?? "",
    objectIdsHasMore: objectSet.objectIdsHasMore ?? false,
    objectIdsLimit: objectSet.objectIdsLimit ?? objectSet.objectIds.length,
    objectIdsCursor: objectSet.objectIdsCursor ?? "",
    nextObjectIdsCursor: objectSet.nextObjectIdsCursor ?? "",
    lineageVersion: objectSet.lineage ? objectSetLineageVersion(objectSet.lineage) : ""
  });
}

function defaultSavedObjectSetName(query: PlatformObjectQueryRequest): string {
  return [query.objectTypeId, query.query].filter(Boolean).join(" - ") || "Saved ObjectSet";
}

function objectSetLineage(records: PlatformObjectRecord[]): PlatformObjectSetLineage {
  return {
    providerIds: unique(records.map((record) => record.source?.providerId ?? "")).sort(),
    dataSourceIds: unique(records.map((record) => record.source?.dataSourceId ?? "")).sort(),
    dataConnectionSourceIds: unique(records.map((record) => record.source?.dataConnectionSourceId ?? "")).sort(),
    sourceInstanceIds: unique(records.map((record) => record.source?.sourceInstanceId ?? "")).sort(),
    syncIds: unique(records.flatMap((record) => record.source?.syncIds ?? [])).sort(),
    syncSnapshotIds: unique(records.map((record) => record.source?.latestSyncSnapshotId ?? "")).sort(),
    sourceSystems: unique(records.map((record) => record.source?.sourceSystem ?? "")).sort(),
    providerVersions: unique(records.map((record) => record.source?.providerVersion ?? "")).sort(),
    recordCount: records.length
  };
}

function objectSetId(request: PlatformObjectQueryRequest): string {
  return `object-set:${hashObjectSetRequest({
    objectTypeId: request.objectTypeId ?? "",
    query: request.query ?? "",
    filters: request.filters ?? {},
    filterExpression: request.filterExpression ?? {},
    limit: request.limit ?? "",
    objectIdsLimit: request.objectIdsLimit ?? "",
    objectIdsCursor: request.objectIdsCursor ?? "",
    projectId: request.projectId ?? "",
    resourceId: request.resourceId ?? "",
    resourceType: request.resourceType ?? "",
    scope: request.scope ?? "",
    securityContextDigest: request.securityContextDigest ?? ""
  })}`;
}

function recordsInSavedObjectSetScope(
  records: PlatformObjectRecord[],
  saved: PlatformSavedObjectSetRecord
): PlatformObjectRecord[] {
  const scope = savedObjectSetDataScope(saved);
  if (!scope.projectId) return records;
  return records.filter((record) => {
    const binding = record.source?.dataSourceId
      ? parseOntologyProjectDatasetDataSourceId(record.source.dataSourceId)
      : null;
    if (!binding) return false;
    return binding.projectId === scope.projectId &&
      (!scope.resourceId || binding.resourceId === scope.resourceId);
  });
}

export function savedObjectSetDataScope(saved: PlatformSavedObjectSetRecord): {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
} {
  const queryHasScope = Boolean(
    textValue(saved.query.projectId)
    || textValue(saved.query.resourceId)
    || textValue(saved.query.resourceType)
    || saved.query.scope
  );
  if (queryHasScope) {
    return {
      ...(textValue(saved.query.projectId) ? { projectId: textValue(saved.query.projectId) } : {}),
      ...(textValue(saved.query.resourceId) ? { resourceId: textValue(saved.query.resourceId) } : {}),
      ...(textValue(saved.query.resourceType) ? { resourceType: textValue(saved.query.resourceType) } : {})
    };
  }
  return {
    ...(textValue(saved.projectId) ? { projectId: textValue(saved.projectId) } : {}),
    ...(textValue(saved.resourceId) ? { resourceId: textValue(saved.resourceId) } : {}),
    ...(textValue(saved.resourceType) ? { resourceType: textValue(saved.resourceType) } : {})
  };
}

function savedObjectSetStaticPage(
  records: PlatformObjectRecord[],
  saved: PlatformSavedObjectSetRecord,
  options: PlatformSavedObjectSetReadOptions
): PlatformSavedObjectSetPage {
  const requestedLimit = options.objectIdsLimit ?? saved.objectIdsLimit ?? (records.length || 100);
  const limit = Math.max(1, Math.min(requestedLimit, 100));
  const cursorIndex = decodeStaticObjectIdsCursor(options.objectIdsCursor);
  const start = cursorIndex ?? 0;
  const page = records.slice(start, start + limit);
  const hasMore = records.length > start + page.length;
  const completeMembership = saved.objectIdsHasMore === false && !saved.objectIdsCursor && !saved.nextObjectIdsCursor
    && saved.objectIdsTotalMode !== "lower_bound" && saved.total === saved.objectIds.length;
  return {
    objectIds: page.map((record) => record.objectId),
    total: completeMembership ? records.length : page.length + (hasMore ? 1 : 0),
    totalMode: completeMembership ? "exact" : "lower_bound",
    hasMore,
    limit,
    ...(options.objectIdsCursor ? { cursor: options.objectIdsCursor } : {}),
    ...(hasMore ? { nextCursor: encodeStaticObjectIdsCursor(start + page.length) } : {}),
    records: page
  };
}

function encodeStaticObjectIdsCursor(index: number): string {
  return Buffer.from(JSON.stringify({ index }), "utf8").toString("base64url");
}

function decodeStaticObjectIdsCursor(value: string | undefined): number | undefined {
  if (!value) return undefined;
  try {
    const decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as { index?: unknown };
    const index = decoded.index;
    return typeof index === "number" && Number.isInteger(index) && index >= 0 ? index : undefined;
  } catch {
    return undefined;
  }
}

function objectSetScopeFromAccess(access: PlatformObjectSetAccessRequest | undefined): {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  scope?: PlatformObjectSetAccessRequest["scope"];
} {
  const authorizedScope = access?.scope === "all" && !accessCanUseFullObjectScope(access)
    ? undefined
    : access?.scope;
  return {
    ...(textValue(access?.projectId) ? { projectId: textValue(access?.projectId) } : {}),
    ...(textValue(access?.resourceId) ? { resourceId: textValue(access?.resourceId) } : {}),
    ...(textValue(access?.resourceType) ? { resourceType: textValue(access?.resourceType) } : {}),
    ...(authorizedScope ? { scope: authorizedScope } : {})
  };
}

function textValue(value: string | undefined): string | undefined {
  const text = value?.trim();
  return text || undefined;
}

export function stableStringifyChunks(value: unknown, write: (text: string) => void): void {
  if (Array.isArray(value)) {
    write("[");
    for (let index = 0; index < value.length; index += 1) {
      if (index > 0) write(",");
      stableStringifyChunks(value[index], write);
    }
    write("]");
    return;
  }
  if (value && typeof value === "object") {
    write("{");
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right));
    for (let index = 0; index < entries.length; index += 1) {
      if (index > 0) write(",");
      const [key, entry] = entries[index]!;
      write(JSON.stringify(key));
      write(":");
      stableStringifyChunks(entry, write);
    }
    write("}");
    return;
  }
  write(JSON.stringify(value) ?? "undefined");
}
