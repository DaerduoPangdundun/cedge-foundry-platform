import { createHash } from "node:crypto";
import type {
  PlatformObjectProviderRegistryResponse,
  PlatformObjectLinkTraversalResponse,
  PlatformObjectQueryRequest,
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest
} from "../../../core/runtime/platform_runtime_services.js";
import type {
  PlatformObjectSetHistoryFrameResponse,
  PlatformObjectSetIndexRebuildPreflightResponse,
  PlatformObjectStorageKernelMetadata
} from "#shared/objects";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelProjectionPublishReceipt
} from "#shared/platform-dataset-kernel";
import type { PlatformDatasetKernelProjectionCommitResult } from "../../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import { platformDatasetKernelProjectionResultWithActiveView } from "../../../core/persistence/platform_dataset_kernel_projection_writer.js";
import type { PlatformDatasetKernelReadPlanResult } from "../../../core/persistence/platform_dataset_kernel_read_planner.js";
import { persistenceNamespace, PlatformPersistenceConflictError } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { envValue } from "../../../core/runtime/runtime_env.js";
import { parseOntologyProjectDatasetDataSourceId } from "../../../ontology/registry/platform_ontology_dataset_sources.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type {
  PlatformObjectIndexObjectListOptions,
  PlatformObjectIndexPersistence,
  PlatformObjectLinkRecord
} from "./platform_object_index_persistence.js";
import { objectRecordVisibleForRequest } from "../query/platform_object_query.js";
import { objectLinkTargetResolver } from "../query/platform_object_link_target.js";
import {
  hashObjectSetRequest,
  hashObjectSetRequestWithWriter,
  stableStringifyChunks,
  unique
} from "../sets/platform_object_saved_sets.js";

const SAVED_OBJECT_SET_RECORD_PREVIEW_LIMIT = 100;

export function objectIndexSpatialCacheTtlSeconds(): number {
  const parsed = Number(envValue("PLATFORM_OBJECT_INDEX_SPATIAL_CACHE_TTL_SECONDS"));
  if (!Number.isFinite(parsed)) return 15;
  return Math.max(0, Math.min(Math.floor(parsed), 300));
}

export async function objectIndexRebuildPreflightStep<T>(label: string, operation: () => T | Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof PlatformPersistenceConflictError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Object Index rebuild preflight ${label} failed: ${message}`, { cause: error });
  }
}

export function projectProjectionSourceAccess(
  access: PlatformObjectSetAccessRequest | undefined
): PlatformObjectSetAccessRequest | undefined {
  if (!access?.projectId) return access;
  const { resourceId: _resourceId, resourceType: _resourceType, ...projectAccess } = access;
  return { ...projectAccess, scope: "project" };
}

export function rebuildPreflightRecommendation(input: {
  truncated: boolean;
  currentCoverage: NonNullable<PlatformObjectSetHistoryFrameResponse["historyCoverage"]>;
  forecastCoverage: NonNullable<PlatformObjectSetHistoryFrameResponse["historyCoverage"]>;
  matchedObjects: number;
  spatiallyEligibleObjects: number;
}): PlatformObjectSetIndexRebuildPreflightResponse["recommendation"] {
  if (input.currentCoverage.state === "available") {
    return { state: "no_action", action: "none", reason: "The retained snapshot already covers every member with eligible coordinates." };
  }
  if (input.truncated) {
    return { state: "blocked", action: "none", reason: "The governed membership scan was truncated, so rebuild impact is not fully known." };
  }
  if (input.matchedObjects === 0) {
    return { state: "blocked", action: "restore_authoritative_source", reason: "No Saved ObjectSet member is currently recoverable from the authoritative project source." };
  }
  if (input.spatiallyEligibleObjects === 0) {
    return { state: "blocked", action: "repair_coordinate_mapping", reason: "Recoverable source objects do not contain valid values for the declared coordinate properties." };
  }
  return {
    state: "ready_for_review",
    action: "enqueue_object_index_rebuild",
    reason: input.forecastCoverage.state === "available"
      ? "A governed rebuild is forecast to restore full spatial coverage for this ObjectSet."
      : "A governed rebuild is forecast to improve coverage, but missing source members will remain."
  };
}

export function confirmedObjectIndexProjectionPublish(
  result: PlatformDatasetKernelProjectionCommitResult
): { publishReceipt: PlatformDatasetKernelProjectionPublishReceipt; activeView: PlatformDatasetKernelActiveView } {
  const activeView = result.activeView;
  if (!activeView) {
    throw new Error("DatasetKernel projection did not publish an active view for object index rebuild");
  }
  if (!result.receipt?.activeView) {
    throw new Error("DatasetKernel projection did not publish a receipt for object index rebuild");
  }
  return platformDatasetKernelProjectionResultWithActiveView({
    publishReceipt: result.receipt,
    activeView
  }, activeView);
}

export function objectIndexDatasetKernelReadDiagnostic(
  result: PlatformDatasetKernelReadPlanResult
): NonNullable<PlatformObjectStorageKernelMetadata["kernelRead"]> {
  return {
    kind: "object_index_dataset_kernel_read_diagnostic",
    datasetId: result.plan.dataset.datasetId,
    planId: result.plan.planId,
    status: result.read.status,
    recommendedAction: result.recommendedAction,
    ...(result.failedProofStep ? { failedProofStep: result.failedProofStep } : {}),
    ...(result.read.activeView?.transactionId ? { activeViewTransactionId: result.read.activeView.transactionId } : {}),
    ...(result.read.ledgerTransactionId ? { ledgerTransactionId: result.read.ledgerTransactionId } : {}),
    proofSource: result.plan.proofMode === "projection_head" ? "projection_head" : "primitive_chain"
  };
}

export function objectPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

export function objectIndexSignature(
  records: PlatformObjectRecord[],
  providerRegistry?: PlatformObjectProviderRegistryResponse,
  ontologyVersionId?: string
): string {
  return hashObjectSetRequestWithWriter((writer) => {
    writer.writeRaw('{"ontologyVersionId":');
    writer.writeValue(ontologyVersionId ?? null);
    writer.writeRaw(',"providers":');
    writer.writeValue(providerRegistry?.providers ?? []);
    writer.writeRaw(',"records":[');
    for (let index = 0; index < records.length; index += 1) {
      if (index > 0) writer.writeRaw(",");
      const record = records[index]!;
      // Keys are emitted in the same lexical order as stableStringifyChunks.
      writer.writeRaw('{"links":');
      writer.writeValue(record.links ?? {});
      writer.writeRaw(',"objectId":');
      writer.writeValue(record.objectId);
      writer.writeRaw(',"objectTypeId":');
      writer.writeValue(record.objectTypeId);
      writer.writeRaw(',"properties":');
      writer.writeValue(record.properties);
      writer.writeRaw(',"source":');
      writer.writeValue(record.source ?? {});
      writer.writeRaw(',"updatedAt":');
      writer.writeValue(record.updatedAt ?? "");
      writer.writeRaw("}");
    }
    writer.writeRaw("]}");
  });
}

export function objectIndexContentSignature(
  records: PlatformObjectRecord[],
  providerRegistry?: PlatformObjectProviderRegistryResponse
): string {
  const digest = createHash("sha256").update("object-index-content\n");
  let pending = "";
  const write = (text: string) => {
    pending += text;
    if (pending.length >= 64 * 1024) {
      digest.update(pending);
      pending = "";
    }
  };
  stableStringifyChunks(providerRegistry?.providers ?? [], write);
  for (const record of records) {
    // Cell-security evidence belongs to the current reader and is evaluated again at read time.
    const { security: _security, ...content } = record;
    write("\n");
    stableStringifyChunks(content, write);
  }
  return `sha256:${digest.update(pending).digest("hex")}`;
}

export function objectIndexSnapshotId(indexedAt: string, contentSignature: string, ontologyVersionId?: string): string {
  const signature = createHash("sha256").update(JSON.stringify([contentSignature, ontologyVersionId ?? null])).digest("hex");
  return `object-index:${indexedAt}:${signature}`.replace(/[^A-Za-z0-9_.:-]/g, "-").slice(0, 240);
}

export function objectIndexProjectSnapshotId(projectId: string, idempotencyKey: string): string {
  const signature = hashObjectSetRequest({ projectId, idempotencyKey });
  return `object-index-project:${encodeURIComponent(projectId)}:${signature}`
    .replace(/[^A-Za-z0-9_.:%-]/g, "-")
    .slice(0, 240);
}

export function projectBinding(dataSourceId: string | undefined) {
  return dataSourceId ? parseOntologyProjectDatasetDataSourceId(dataSourceId) : null;
}

export function indexedReadLimit(request: PlatformObjectQueryRequest): number {
  const requested = request.limit ?? 1000;
  if (request.query || request.filters || request.filterExpression) return Math.max(1000, Math.min(requested * 20, 5000));
  return Math.max(1, Math.min(requested, 5000));
}

export function queryResponseLimit(
  request: PlatformObjectQueryRequest,
  maximumResponseRecords = 100
): number {
  const maximum = Math.max(1, Math.min(maximumResponseRecords, 5000));
  return Math.max(1, Math.min(request.limit ?? 25, maximum));
}

export function objectIdsPageLimit(request: PlatformObjectQueryRequest): number {
  return Math.max(1, Math.min(request.objectIdsLimit ?? 100, 1000));
}

export function savedObjectSetRecordPreviewLimit(options: Pick<PlatformObjectQueryRequest, "objectIdsLimit">): number {
  return Math.max(1, Math.min(options.objectIdsLimit ?? SAVED_OBJECT_SET_RECORD_PREVIEW_LIMIT, 1000));
}

export function indexedObjectQueryOptions(
  request: PlatformObjectQueryRequest,
  limit?: number,
  cursor?: string,
  tenant: PlatformTenantScope = {},
  security?: import("./platform_object_index_persistence.js").PlatformObjectIndexObjectListOptions["security"],
  expectedSnapshotId?: string,
) {
  if (!security) throw new Error("Object Index read requires a server-owned object-security plan.");
  return {
    ...tenant,
    ...(request.objectTypeId ? { objectTypeId: request.objectTypeId } : {}),
    ...(!isObjectSqlQuery(request.query) && request.query ? { query: request.query } : {}),
    ...(request.filters ? { filters: request.filters } : {}),
    ...(request.filterExpression ? { filterExpression: request.filterExpression } : {}),
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.scope ? { scope: request.scope } : {}),
    ...(limit ? { limit } : {}),
    ...(cursor ? { cursor } : {}),
    ...(expectedSnapshotId ? { expectedSnapshotId } : {}),
    security
  };
}

export function isObjectSqlQuery(query?: string): boolean {
  return /^select\b/i.test((query ?? "")
    .trim()
    .replace(/^```sql\s*/i, "")
    .replace(/^```\s*/i, ""));
}

export function canonicalObjectIndexRecords(records: PlatformObjectRecord[]): PlatformObjectRecord[] {
  const byKey = new Map<string, PlatformObjectRecord>();
  for (const record of records) {
    const key = objectRecordKey(record.objectTypeId, record.objectId);
    const existing = byKey.get(key);
    byKey.set(key, existing ? mergeObjectIndexRecord(existing, record) : record);
  }
  return Array.from(byKey.values());
}

/**
 * Canonicalizes a paged source without first collecting a second full source
 * array.  Periodic event-loop yields keep materialization lease heartbeats and
 * API health checks responsive while large pages are merged.
 */
export async function canonicalObjectIndexRecordPages(
  pages: AsyncIterable<readonly PlatformObjectRecord[]>
): Promise<PlatformObjectRecord[]> {
  const byKey = new Map<string, PlatformObjectRecord>();
  let recordsSinceYield = 0;
  for await (const page of pages) {
    for (const record of page) {
      const key = objectRecordKey(record.objectTypeId, record.objectId);
      const existing = byKey.get(key);
      byKey.set(key, existing ? mergeObjectIndexRecord(existing, record) : record);
      recordsSinceYield += 1;
      if (recordsSinceYield >= 2_048) {
        recordsSinceYield = 0;
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    }
  }
  return Array.from(byKey.values());
}

export function mergeObjectIndexRecord(left: PlatformObjectRecord, right: PlatformObjectRecord): PlatformObjectRecord {
  const links = mergeObjectIndexLinks(left.links, right.links);
  return {
    ...left,
    ...right,
    properties: {
      ...left.properties,
      ...right.properties
    },
    ...(links ? { links } : {})
  };
}

export function mergeObjectIndexLinks(
  left: PlatformObjectRecord["links"],
  right: PlatformObjectRecord["links"]
): PlatformObjectRecord["links"] | undefined {
  const merged = new Map<string, string[]>();
  for (const [linkTypeId, targetIds] of Object.entries(left ?? {})) {
    merged.set(linkTypeId, unique(targetIds));
  }
  for (const [linkTypeId, targetIds] of Object.entries(right ?? {})) {
    merged.set(linkTypeId, unique([...(merged.get(linkTypeId) ?? []), ...targetIds]));
  }
  return merged.size ? Object.fromEntries(merged) : undefined;
}

export function objectLinkRecords(records: PlatformObjectRecord[], updatedAt: string,
  providerRegistry?: PlatformObjectProviderRegistryResponse): PlatformObjectLinkRecord[] {
  const targetType = objectLinkTargetResolver(records, providerRegistry);
  return records.flatMap((record) =>
    Object.entries(record.links ?? {}).flatMap(([linkTypeId, targetObjectIds]) =>
      unique(targetObjectIds).map((targetObjectId) => ({
        sourceObjectTypeId: record.objectTypeId,
        sourceObjectId: record.objectId,
        linkTypeId,
        targetObjectId,
        targetObjectTypeId: targetType(record, linkTypeId, targetObjectId),
        updatedAt: record.updatedAt || updatedAt
      }))));
}

export async function linkedObjectRecordsFromIndex(
  persistence: Pick<PlatformObjectIndexPersistence, "getObjects">,
  namespace: string,
  links: PlatformObjectLinkRecord[],
  direction: "incoming" | "outgoing",
  visibility: PlatformObjectQueryRequest,
  tenant: PlatformTenantScope,
  security: PlatformObjectIndexObjectListOptions["security"]
): Promise<{ existingObjectIds: string[]; records: PlatformObjectRecord[] }> {
  const refs = uniqueObjectRefs(links.flatMap((link) => {
    if (direction === "incoming") {
      return [{ objectTypeId: link.sourceObjectTypeId, objectId: link.sourceObjectId }];
    }
    return link.targetObjectTypeId
      ? [{ objectTypeId: link.targetObjectTypeId, objectId: link.targetObjectId }]
      : [];
  }));
  const records = await persistence.getObjects(namespace, refs, { ...tenant, security });
  const recordsByKey = new Map(records.map((record) => [objectRecordKey(record.objectTypeId, record.objectId), record]));
  const orderedRecords = refs.map((ref) => recordsByKey.get(objectRecordKey(ref.objectTypeId, ref.objectId)) ?? null);
  return {
    existingObjectIds: orderedRecords
      .filter((record): record is PlatformObjectRecord => record !== null)
      .map((record) => record.objectId),
    records: orderedRecords.filter((record): record is PlatformObjectRecord =>
      record !== null && objectRecordVisibleForRequest(record, visibility)
    )
  };
}

export function objectIndexTenantScope(
  fallback: PlatformTenantScope = {},
  scope: unknown = {}
): PlatformTenantScope {
  const record = scope && typeof scope === "object" ? scope as Record<string, unknown> : {};
  const organizationId = textValue(record.organizationId);
  const spaceId = textValue(record.spaceId);
  return {
    ...(fallback.organizationId ? { organizationId: fallback.organizationId } : {}),
    ...(fallback.spaceId ? { spaceId: fallback.spaceId } : {}),
    ...(organizationId ? { organizationId } : {}),
    ...(spaceId ? { spaceId } : {})
  };
}

export function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function uniqueObjectRefs(refs: Array<{ objectTypeId: string; objectId: string }>): Array<{ objectTypeId: string; objectId: string }> {
  const seen = new Set<string>();
  return refs.filter((ref) => {
    const key = objectRecordKey(ref.objectTypeId, ref.objectId);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function objectRecordKey(objectTypeId: string, objectId: string): string {
  return `${objectTypeId}:${objectId}`;
}

export function indexedTraversalResponse(
  source: PlatformObjectRecord | null,
  linkTypeId: string,
  direction: "incoming" | "outgoing",
  objectIds: string[],
  missingObjectIds: string[],
  records: PlatformObjectRecord[],
  limit: number
): PlatformObjectLinkTraversalResponse {
  return {
    ok: true,
    kind: "object_link_traversal",
    generatedAt: new Date().toISOString(),
    source,
    linkTypeId,
    direction,
    total: records.length,
    objectIds: objectIds.slice(0, limit),
    missingObjectIds: missingObjectIds.slice(0, limit),
    records: records.slice(0, limit)
  };
}

export function traversalLimit(value: number | undefined): number {
  return Math.max(1, Math.min(value ?? 25, 100));
}

export function objectTypeCounts(records: Iterable<PlatformObjectRecord>): Record<string, number> {
  const counts = new Map<string, number>();
  for (const record of records) {
    counts.set(record.objectTypeId, (counts.get(record.objectTypeId) ?? 0) + 1);
  }
  return Object.fromEntries(counts);
}
