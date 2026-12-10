import type pg from "pg";
import type { PlatformActionMediaPersistence, PlatformActionMediaStoredRecord, PlatformActionMediaTenantScope, PlatformActionMediaUploadRecord, PlatformActionMediaSetRecord } from "../../platform_action_media_persistence.js";
import type { PlatformPersistenceRecordWriteExpectation } from "../../platform_persistence_primitives.js";
import type { PlatformResourceCursor, PlatformResourceRecord } from "../../../../platform/resources/platform_resource_kernel.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import { PostgresPlatformResourceKernelPersistence, registerPostgresPlatformResourceKind, upsertPostgresPlatformResource } from "./platform_persistence_postgres_resource_kernel.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import { releasePostgresTenantClient, setPostgresTenantContext } from "../platform_persistence_postgres_tenant.js";

export const ACTION_MEDIA_UPLOAD_KIND = "platform.action-media-upload";
export const ACTION_MEDIA_REFERENCE_KIND = "platform.action-media-reference";
const prefix = (kind: string) => kind === ACTION_MEDIA_UPLOAD_KIND ? "action-media-upload/" : "action-media-reference/";
const mediaRecordId = (source: string, id: string) => `${encodeURIComponent(source)}:${id}`;

export class PostgresPlatformActionMediaPersistence implements PlatformActionMediaPersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;
  constructor(private readonly pool: pg.Pool, private readonly ready: () => Promise<void>) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }
  getUpload(namespace: string, id: string, scope: PlatformActionMediaTenantScope) {
    return this.get<PlatformActionMediaUploadRecord>(namespace, id, scope, ACTION_MEDIA_UPLOAD_KIND);
  }
  listUploads(namespace: string, options: PlatformActionMediaTenantScope & { limit: number; proposalId?: string }) {
    return this.list<PlatformActionMediaUploadRecord>(namespace, options, ACTION_MEDIA_UPLOAD_KIND, options.proposalId ? { proposalId: options.proposalId } : {});
  }
  upsertUpload(namespace: string, scope: PlatformActionMediaTenantScope, record: PlatformActionMediaStoredRecord<PlatformActionMediaUploadRecord>, expected?: PlatformPersistenceRecordWriteExpectation) {
    return this.upsert(namespace, scope, record, ACTION_MEDIA_UPLOAD_KIND, expected);
  }
  getMedia(namespace: string, source: string, id: string, scope: PlatformActionMediaTenantScope) {
    return this.get<PlatformActionMediaSetRecord>(namespace, mediaRecordId(source, id), scope, ACTION_MEDIA_REFERENCE_KIND);
  }
  listMedia(namespace: string, options: PlatformActionMediaTenantScope & { limit: number; projectId: string; mediaSourceRid: string }) {
    return this.list<PlatformActionMediaSetRecord>(namespace, { ...options, limit: Math.min(500, options.limit) }, ACTION_MEDIA_REFERENCE_KIND, { projectId: options.projectId, mediaSourceRid: options.mediaSourceRid });
  }
  upsertMedia(namespace: string, scope: PlatformActionMediaTenantScope, record: PlatformActionMediaStoredRecord<PlatformActionMediaSetRecord>) {
    return this.upsert(namespace, scope, { ...record, recordId: mediaRecordId(record.payload.mediaSourceRid, record.payload.mediaId) }, ACTION_MEDIA_REFERENCE_KIND);
  }
  private async get<T>(namespace: string, id: string, scope: PlatformActionMediaTenantScope, kind: string) {
    const resource = await this.resources.getResource<T>(namespace, `${prefix(kind)}${id}`, scope);
    return resource?.kindId === kind ? this.record(resource, kind) : null;
  }
  private record<T>(resource: PlatformResourceRecord<T>, kind: string): PlatformActionMediaStoredRecord<T> {
    if (!resource.resourceId.startsWith(prefix(kind))) throw new Error("Invalid Action media resource identity");
    return { recordId: resource.resourceId.slice(prefix(kind).length), payload: resource.body, createdAt: resource.createdAt, updatedAt: resource.updatedAt };
  }
  private async list<T>(namespace: string, options: PlatformActionMediaTenantScope & { limit: number }, kind: string, bodyContains: Record<string, unknown>) {
    if (!Number.isFinite(options.limit)) throw new Error("Action media list limit must be finite");
    const limit = Math.max(1, Math.min(1000, Math.round(options.limit)));
    const records: PlatformActionMediaStoredRecord<T>[] = [];
    let cursor: PlatformResourceCursor | undefined;
    do {
      const page = await this.resources.listResources<T>({ organizationId: options.organizationId, spaceId: options.spaceId,
        namespace, kindId: kind, bodyContains, limit: Math.min(500, limit - records.length), ...(cursor ? { cursor } : {}) });
      records.push(...page.resources.map(resource => this.record(resource, kind)));
      cursor = page.nextCursor;
    } while (cursor && records.length < limit);
    return records;
  }
  private async upsert<T extends PlatformActionMediaUploadRecord | PlatformActionMediaSetRecord>(namespace: string, scope: PlatformActionMediaTenantScope, record: PlatformActionMediaStoredRecord<T>, kind: string, expected?: PlatformPersistenceRecordWriteExpectation) {
    if (!record.payload.projectId?.trim() || !record.recordId?.trim()) throw new Error("Action media requires project and record identity");
    await this.ready();
    const client = await this.pool.connect();
    let failed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await registerPostgresPlatformResourceKind(client, { ...scope, namespace, kindId: kind, displayName: kind === ACTION_MEDIA_UPLOAD_KIND ? "Action media upload" : "Action media reference",
        description: "Governed Action media lifecycle metadata", scope: "project", lifecycle: "versioned", currentSchemaVersion: 1,
        jsonSchema: { type: "object", required: ["projectId", "blobRef"], additionalProperties: true }, metadata: { owner: "actions" }, updatedAt: record.updatedAt });
      await setPostgresTenantContext(client, scope);
      const resourceId = `${prefix(kind)}${record.recordId}`;
      if (expected?.payloadStatus) {
        const current = await client.query<{ status: string | null }>("select body ->> 'status' as status from platform_resources where organization_id = $1 and space_id = $2 and namespace = $3 and resource_id = $4 for update", [scope.organizationId, scope.spaceId, namespace, resourceId]);
        if (current.rows[0]?.status !== expected.payloadStatus) throw new PlatformPersistenceConflictError();
      }
      const payload = record.payload;
      await upsertPostgresPlatformResource(client, { ...scope, namespace, resourceId, kindId: kind, projectId: payload.projectId,
        name: record.recordId, status: "status" in payload && payload.status === "deleted" ? "deleted" : "active",
        schemaVersion: 1, body: payload, metadata: { projectId: payload.projectId, proposalId: payload.proposalId }, changedAt: record.updatedAt,
        changedBy: "uploadedBy" in payload ? payload.uploadedBy : payload.createdBy,
        ...(expected?.updatedAt ? { expectedUpdatedAt: expected.updatedAt } : {}) });
      await client.query("commit");
    } catch (error) {
      failed = true;
      await client.query("rollback");
      throw error;
    } finally { await releasePostgresTenantClient(client, failed); }
  }
}
