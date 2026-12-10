import type {
  PlatformObjectLinkAggregationRequest,
  PlatformObjectLinkAggregationResponse,
  PlatformObjectLinkTraversalRequest,
  PlatformObjectLinkTraversalResponse,
  PlatformObjectQueryRequest,
  PlatformObjectRecord
} from "#shared/objects";
import type {
  PlatformObjectIndexLinkAggregationOptions,
  PlatformObjectIndexLinkTraversalReader,
  PlatformObjectIndexPersistence,
  PlatformObjectIndexSecurityPlan
} from "./platform_object_index_persistence.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import {
  indexedTraversalResponse,
  linkedObjectRecordsFromIndex
} from "./platform_object_index_helpers.js";
import { objectRecordVisibleForRequest } from "../query/platform_object_query.js";
import { unique } from "../sets/platform_object_saved_sets.js";

interface IndexedObjectLinkTraversalOptions {
  namespace: string;
  tenant: PlatformTenantScope;
  request: PlatformObjectLinkTraversalRequest;
  visibility: PlatformObjectQueryRequest;
  sourceSecurity: PlatformObjectIndexSecurityPlan;
  linkedSecurity: PlatformObjectIndexSecurityPlan;
  authorizeRecord?: (record: PlatformObjectRecord) => PlatformObjectRecord | null;
}

export async function traverseIndexedObjectLinks({
  store,
  ...options
}: IndexedObjectLinkTraversalOptions & { store: PlatformObjectIndexPersistence }): Promise<PlatformObjectLinkTraversalResponse> {
  const read = (reader: PlatformObjectIndexLinkTraversalReader) => traverseObjectLinksFromReader(reader, options);
  return store.withLinkTraversalSnapshot
    ? store.withLinkTraversalSnapshot(options.tenant, read)
    : read(store);
}

async function traverseObjectLinksFromReader(
  store: PlatformObjectIndexLinkTraversalReader,
  options: IndexedObjectLinkTraversalOptions
): Promise<PlatformObjectLinkTraversalResponse> {
  const { namespace, tenant, request, visibility, sourceSecurity, linkedSecurity } = options;
  const direction = request.direction ?? "outgoing";
  const limit = traversalLimit(request.limit);
  const source = await store.getObject(
    namespace,
    request.objectTypeId,
    request.objectId,
    { ...tenant, security: sourceSecurity }
  );
  const authorizedSource = source && objectRecordVisibleForRequest(source, visibility)
    ? (options.authorizeRecord ? options.authorizeRecord(source) : source)
    : null;
  if (!authorizedSource) {
    return indexedTraversalResponse(
      null,
      request.linkTypeId,
      direction,
      [],
      [],
      [],
      limit
    );
  }
  const links = direction === "incoming"
    ? await store.listLinks(namespace, {
      targetObjectTypeId: request.objectTypeId,
      targetObjectId: request.objectId,
      linkTypeId: request.linkTypeId,
      limit,
      sourceSecurity,
      linkedSecurity,
      ...tenant
    })
    : await store.listLinks(namespace, {
      sourceObjectTypeId: request.objectTypeId,
      sourceObjectId: request.objectId,
      linkTypeId: request.linkTypeId,
      limit,
      sourceSecurity,
      linkedSecurity,
      ...tenant
    });
  const linked = await linkedObjectRecordsFromIndex(
    store,
    namespace,
    links,
    direction,
    visibility,
    tenant,
    linkedSecurity
  );
  const linkedObjectIds = direction === "incoming"
    ? unique(links.map((link) => link.sourceObjectId))
    : unique(links.map((link) => link.targetObjectId));
  const records = linked.records
    .map((record) => options.authorizeRecord ? options.authorizeRecord(record) : record)
    .filter((record): record is PlatformObjectRecord => Boolean(record));
  const authorizedObjectIds = new Set(records.map((record) => record.objectId));
  // A secured lookup deliberately makes denied and absent targets
  // indistinguishable. Returning either unresolved id as "missing" would turn
  // object-security denial into an existence side channel.
  const missingObjectIds: string[] = [];
  const objectIds = linkedObjectIds.filter((objectId) => authorizedObjectIds.has(objectId));
  const responseSource = { ...authorizedSource, links: undefined };
  return indexedTraversalResponse(
    responseSource,
    request.linkTypeId,
    direction,
    objectIds,
    missingObjectIds,
    records,
    limit
  );
}

export async function aggregateIndexedObjectLinks(options: {
  store: PlatformObjectIndexPersistence;
  namespace: string;
  tenant: PlatformTenantScope;
  request: PlatformObjectLinkAggregationRequest;
  security: Pick<
    PlatformObjectIndexLinkAggregationOptions,
    "sourceSecurity" | "linkedSecurity"
  >;
}): Promise<PlatformObjectLinkAggregationResponse | null> {
  const aggregateLinks = options.store.aggregateLinks;
  if (!aggregateLinks) return null;
  const direction = options.request.direction ?? "outgoing";
  const groups = (await aggregateLinks.call(options.store, options.namespace, {
    ...options.request,
    direction,
    ...options.tenant,
    ...options.security
  })).groups;
  return {
    ok: true,
    kind: "object_link_aggregation",
    generatedAt: new Date().toISOString(),
    objectTypeId: options.request.objectTypeId,
    linkedObjectTypeId: options.request.linkedObjectTypeId,
    linkTypeId: options.request.linkTypeId,
    direction,
    sourceObjectCount: groups.length,
    totalLinkedObjects: groups.reduce(
      (sum, group) => sum + group.objectCount,
      0
    ),
    groups
  };
}

function traversalLimit(value: number | undefined): number {
  return Math.max(1, Math.min(100, value ?? 25));
}
