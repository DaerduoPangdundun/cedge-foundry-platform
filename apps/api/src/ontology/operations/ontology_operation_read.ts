import type {PlatformObjectAggregationResponse, PlatformObjectQueryResponse, PlatformObjectRecord, PlatformSavedObjectSetRecord, PlatformObjectSetAccessRequest, PlatformObjectLinkAggregationResponse} from "#shared/objects";
import type {PlatformObjectService, PlatformOntologyService} from "../../core/runtime/platform_runtime_services.js";
import {PlatformOperationError} from "../../platform/operations/platform_operation_registry.js";
import {readQueryRequestBody, readObjectAggregationRequestBody} from "../../platform/objects/http/route_model.js";
import {ontologyOperationMetadata, ontologyPublicType, ontologyPublicLink, ontologyPublicRecord, requireOntologyType} from "./ontology_operation_metadata.js";
import type {OntologyOperationAction} from "./ontology_operation_contract.js";
import type {PlatformProjectAccessOptions, PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import {withOntologyObjectSourceAuthority} from "./ontology_object_source_authority.js";
import {ontologySourceDigest} from "../sources/ontology_source_errors.js";

export type OntologyReadPorts = {objects: PlatformObjectService; ontology: PlatformOntologyService; projects: PlatformProjectService; projectAccess: PlatformProjectAccessOptions; onSourceAuthority?(revision:string):void};
const fail = (message: string, status = 409): never => {throw new PlatformOperationError("ontology_read_unavailable", message, status);};
const publicSet = (set: PlatformSavedObjectSetRecord) => ({objectSetId: set.objectSetId, name: set.name, membershipVersion: set.membershipVersion,
  updatedAt: set.updatedAt, ...(set.objectTypeId ? {objectTypeId: set.objectTypeId} : {})});
type Directory<T> = {items: T[]; page: {limit: number; nextCursor: string | null}};
export type OntologyOperationValue = ReturnType<typeof ontologyPublicType> | ReturnType<typeof ontologyPublicRecord> | ReturnType<typeof publicSet> | null
  | Directory<ReturnType<typeof ontologyPublicType>> | Directory<ReturnType<typeof ontologyPublicLink>> | Directory<ReturnType<typeof publicSet>>
  | ReturnType<typeof publicQuery> | ReturnType<typeof publicAggregate>
  | {source: ReturnType<typeof ontologyPublicRecord> | null; linkTypeId: string; direction: "outgoing" | "incoming"; items: ReturnType<typeof ontologyPublicRecord>[]; total: number}
  | Pick<PlatformObjectLinkAggregationResponse, "objectTypeId" | "linkedObjectTypeId" | "linkTypeId" | "direction" | "groups">;

/** Actual business reads, shared by transports and later result-source consumers. Scope is exclusively server-owned. */
export async function readOntologyOperation(ports: OntologyReadPorts, action: OntologyOperationAction, input: Readonly<Record<string, unknown>>,
  access: PlatformObjectSetAccessRequest, page: {position?: string; next(position: string): string}, proof = true): Promise<OntologyOperationValue> {
  const objects = ports.objects, metadata = await ontologyOperationMetadata(objects, ports.ontology, access, ports);
  const publicRecord = (record: PlatformObjectRecord) => {
    if (!metadata.sourceRevisions.has(record.objectTypeId)) return ontologyPublicRecord(record);
    const allowed = new Set(requireOntologyType(metadata, record.objectTypeId).properties.map(property => property.id));
    return ontologyPublicRecord({...record, properties: Object.fromEntries(Object.entries(record.properties).filter(([id]) => allowed.has(id)))});
  };
  if (proof && metadata.sourceRevisions.size) ports.onSourceAuthority?.(ontologySourceDigest([...metadata.sourceRevisions].sort(([a],[b])=>a.localeCompare(b))));
  const scope = {projectId: access.projectId!, ...(access.resourceId ? {resourceId: access.resourceId, resourceType: access.resourceType} : {}), scope: "project" as const};
  const limit = input.limit as number | undefined ?? 25;
  const queryInput = {...input, cursor: page.position, ...scope};
  const query = () => readQueryRequestBody(JSON.stringify(queryInput));
  const aggregation = () => readObjectAggregationRequestBody(JSON.stringify(queryInput));
  const readSet = async (id = input.objectSetId as string) => {
    if (!objects.getSavedObjectSet) return fail("Saved ObjectSet reads are unavailable.", 503);
    const response = await objects.getSavedObjectSet(id, access, {objectIdsLimit: 1});
    if (!response || response.access?.ok === false || response.objectSet.projectId !== access.projectId
      || access.resourceId && response.objectSet.resourceId !== access.resourceId) return fail("Saved ObjectSet is unavailable in this scope.", 404);
    const type = response.objectSet.objectTypeId ?? response.objectSet.query.objectTypeId;
    if (!type || id === input.objectSetId && input.objectTypeId !== undefined && input.objectTypeId !== type) return fail("Saved ObjectSet typed membership binding is unavailable.", 422);
    requireOntologyType(metadata, type);
    return response.objectSet;
  };
  if (proof && !["types", "type", "links", "sets", "set"].includes(action)) {
    const saved = action === "setQuery" || action === "setAggregate" ? await readSet() : undefined;
    const type = saved?.objectTypeId ?? saved?.query.objectTypeId ?? input.objectTypeId as string;
    requireOntologyType(metadata, type);
    const required = new Set([type]);
    const sets = new Map<string, PlatformSavedObjectSetRecord>();
    const visit = async (set: PlatformSavedObjectSetRecord) => {
      if (sets.has(set.objectSetId) || sets.size >= 100) return fail("Saved ObjectSet source dependency is cyclic or exceeds its bounded closure.", 422);
      sets.set(set.objectSetId, set);
      required.add(set.objectTypeId ?? set.query.objectTypeId!);
      if (set.derivation) {
        const source = await readSet(set.derivation.sourceObjectSetId);
        await visit(source);
        for (const id of set.derivation.linkTypeIds) {
          const link = metadata.links.find(link => link.id === id);
          if (!link) return fail("Saved ObjectSet relationship dependency is unavailable.", 404);
          required.add(link.from); required.add(link.to);
        }
      }
    };
    if (saved) await visit(saved);
    if (action === "traverse" || action === "linkAggregate") {
      const incoming = input.direction === "incoming";
      const link = metadata.links.find(link => link.id === input.linkTypeId && (incoming ? link.to : link.from) === type);
      if (!link) return fail("Published relationship is unavailable for this source Object type.", 404);
      required.add(incoming ? link.from : link.to);
    }
    // Dataset joins can contribute materialized link values even in a typed query.
    // Preserve their real source closure without leasing unrelated provider types.
    let changed = true;
    while (changed) {
      changed = false;
      for (const link of metadata.links) if (link.datasetJoin && (required.has(link.from) || required.has(link.to))) {
        for (const id of [link.from, link.to]) if (!required.has(id)) { required.add(id); changed = true; }
      }
    }
    const types = [...required].map(id => requireOntologyType(metadata, id));
    return withOntologyObjectSourceAuthority(ports,
      {registry: {...metadata.registry, links: metadata.links}, types, access, projectAccess: ports.projectAccess, onNativeRevision: ports.onSourceAuthority},
      async () => {
        const result = await readOntologyOperation(ports, action, input, access, page, false);
        for (const [id, set] of sets) if (ontologySourceDigest(await readSet(id)) !== ontologySourceDigest(set)) return fail("Saved ObjectSet changed during its source-proven read.");
        return result;
      });
  }
  const list = <T>(rows: T[], identity: (item: T) => string) => {
    const ordered = [...rows].sort((a, b) => identity(a) < identity(b) ? -1 : identity(a) > identity(b) ? 1 : 0);
    const remaining = ordered.filter(row => !page.position || identity(row) > page.position), items = remaining.slice(0, limit);
    return {items, page: {limit, nextCursor: remaining.length > items.length ? page.next(identity(items.at(-1)!)) : null}};
  };
  if (action === "types") return list([...metadata.types.values()].map(type => ontologyPublicType(type, access)), item => item.objectTypeId);
  if (action === "type") return ontologyPublicType(requireOntologyType(metadata, input.objectTypeId as string), access);
  if (action === "links") return list(metadata.links.map(ontologyPublicLink), item => item.linkTypeId);
  if (action === "sets") {
    if (!objects.listSavedObjectSets) return fail("Saved ObjectSet directory is unavailable.", 503);
    const source = await objects.listSavedObjectSets(100, access);
    if (source.access?.ok === false) return fail("Saved ObjectSet directory is unavailable.", 403);
    return list(source.objectSets.filter(set => set.projectId === access.projectId && (!access.resourceId || set.resourceId === access.resourceId)
      && (!set.objectTypeId || metadata.types.has(set.objectTypeId))).map(publicSet), item => item.objectSetId);
  }
  if (action === "set") return publicSet(await readSet());
  if (action === "setQuery" || action === "setAggregate") {
    const set = await readSet(), type = set.objectTypeId ?? set.query.objectTypeId ?? input.objectTypeId as string | undefined;
    if (!type) return fail("A saved ObjectSet containing mixed types requires an explicit typed membership contract.", 422);
    requireOntologyType(metadata, type);
    const membership = {kind: "scope" as const, scope: {sourceObjectSetId: set.objectSetId, sourceObjectTypeId: type, traversal: []}};
    if (action === "setQuery") {
      if (!objects.queryBySavedObjectSetMembership) return fail("Saved ObjectSet membership queries are unavailable.", 503);
      return publicQuery(await objects.queryBySavedObjectSetMembership({membership, targetIdentity: {kind: "object_id"}, query: {...query(), objectTypeId: type}}, access,
        {maximumResponseRecords: 100}), type, limit, page.next, publicRecord);
    }
    if (!objects.aggregateBySavedObjectSetMembership) return fail("Saved ObjectSet membership aggregation is unavailable.", 503);
    return publicAggregate(await objects.aggregateBySavedObjectSetMembership({membership, targetIdentity: {kind: "object_id"},
      aggregation: readObjectAggregationRequestBody(JSON.stringify({...queryInput, objectTypeId: type}))}, access));
  }
  const type = input.objectTypeId as string; requireOntologyType(metadata, type);
  if (action === "query") return publicQuery(await objects.query(query(), access, {maximumResponseRecords: 100}), type, limit, page.next, publicRecord);
  if (action === "get") {
    const record = await objects.get(type, input.objectId as string, access, {scope: "project"});
    return record ? publicRecord(record) : null;
  }
  if (action === "aggregate") {
    if (!objects.aggregate) return fail("Native Object aggregation is unavailable.", 503);
    return publicAggregate(await objects.aggregate(aggregation(), access));
  }
  const direction = input.direction === "incoming" ? "incoming" as const : "outgoing" as const;
  const link = metadata.links.find(link => link.id === input.linkTypeId && (direction === "outgoing" ? link.from : link.to) === type);
  if (!link) return fail("Published relationship is unavailable for this source Object type.", 404);
  const targetType = direction === "outgoing" ? link.to : link.from;
  if (action === "traverse") {
    const traversed = await objects.traverse({objectTypeId: type, objectId: input.objectId as string, linkTypeId: link.id, direction, limit, ...scope}, access);
    if (traversed.source && traversed.source.objectTypeId !== type || traversed.records.some(record => record.objectTypeId !== targetType))
      return fail("Relationship traversal returned a different Object type than its published contract.");
    return {source: traversed.source ? publicRecord(traversed.source) : null, linkTypeId: link.id, direction,
      items: traversed.records.map(publicRecord), total: traversed.total};
  }
  if (!objects.aggregateLinks || input.linkedObjectTypeId !== targetType) return fail("Linked Object aggregation target is unavailable.", 404);
  const result = await objects.aggregateLinks({objectTypeId: type, objectIds: input.objectIds as string[], linkedObjectTypeId: targetType,
    linkTypeId: link.id, direction, ...scope, ...(input.filterExpression ? {filterExpression: readQueryRequestBody(JSON.stringify(input)).filterExpression} : {})}, access);
  return {objectTypeId: result.objectTypeId, linkedObjectTypeId: result.linkedObjectTypeId, linkTypeId: result.linkTypeId, direction: result.direction, groups: result.groups};
}
function publicQuery(result: PlatformObjectQueryResponse, type: string, limit: number, next: (position: string) => string,
  project: (record: PlatformObjectRecord) => ReturnType<typeof ontologyPublicRecord> = ontologyPublicRecord) {
  if (result.items.length > 100 || result.items.some(record => record.objectTypeId !== type)) return fail("Object query exceeded its typed page contract.");
  return {objectTypeId: type, items: result.items.map(record => project(record)), total: result.total, ...(result.totalMode ? {totalMode: result.totalMode} : {}),
    page: {limit, nextCursor: result.page.nextCursor ? next(result.page.nextCursor) : null},
    ...(result.columns ? {columns: result.columns} : {}), ...(result.rows ? {rows: result.rows} : {})};
}
function publicAggregate(result: PlatformObjectAggregationResponse) {
  return {objectTypeId: result.objectTypeId, metric: result.metric, totalObjects: result.totalObjects, buckets: result.buckets,
    ...(result.value !== undefined ? {value: result.value} : {})};
}
