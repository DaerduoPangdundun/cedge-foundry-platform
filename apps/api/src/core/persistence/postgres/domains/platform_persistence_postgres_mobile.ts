import pg from "pg";
import type { ResolvedPlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformResourceRecord } from "../../../../platform/resources/platform_resource_kernel.js";
import { persistenceNamespace } from "../../platform_persistence_helpers.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import type { PlatformPersistenceRecordWriteExpectation } from "../../platform_persistence_primitives.js";
import type {
  PlatformMobilePersistence,
  PlatformMobileStoredRecord
} from "../../platform_mobile_persistence.js";
import { appendPostgresEvent } from "../platform_persistence_postgres_append.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import {
  releasePostgresTenantClient,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";
import {
  PostgresPlatformResourceKernelPersistence,
  registerPostgresPlatformResourceKind,
  upsertPostgresPlatformResource
} from "./platform_persistence_postgres_resource_kernel.js";

export const MOBILE_PUSH_REGISTRATION_RESOURCE_KIND = "platform.mobile.push-registration";
export const MOBILE_RESUMABLE_UPLOAD_RESOURCE_KIND = "platform.mobile.resumable-upload";
export const MOBILE_MUTATION_RECEIPT_RESOURCE_KIND = "platform.mobile.mutation-receipt";
export const MOBILE_WORKSPACE_PROVISIONING_RESOURCE_KIND = "platform.mobile.workspace-provisioning";

const RESOURCE_PAGE_SIZE = 500;

interface MobileAuditEvent {
  eventType: string;
  payload: Record<string, unknown>;
}

interface MobileResourceSpec {
  area: string;
  kindId: string;
  prefix: string;
  displayName: string;
  description: string;
}

const PUSH: MobileResourceSpec = {
  area: "mobile-push-registrations",
  kindId: MOBILE_PUSH_REGISTRATION_RESOURCE_KIND,
  prefix: "mobile-push-registration/",
  displayName: "Mobile push registration",
  description: "Versioned mobile push registration metadata; provider tokens remain in the governed secret store."
};

const UPLOAD: MobileResourceSpec = {
  area: "mobile-resumable-uploads",
  kindId: MOBILE_RESUMABLE_UPLOAD_RESOURCE_KIND,
  prefix: "mobile-resumable-upload/",
  displayName: "Mobile resumable upload",
  description: "Versioned resumable upload state linked to governed blob storage."
};

const RECEIPT: MobileResourceSpec = {
  area: "mobile-mutation-receipts",
  kindId: MOBILE_MUTATION_RECEIPT_RESOURCE_KIND,
  prefix: "mobile-mutation-receipt/",
  displayName: "Mobile mutation receipt",
  description: "Versioned idempotency receipt for an authenticated mobile mutation."
};

const WORKSPACE: MobileResourceSpec = {
  area: "mobile-workspace-provisioning",
  kindId: MOBILE_WORKSPACE_PROVISIONING_RESOURCE_KIND,
  prefix: "mobile-workspace-provisioning/",
  displayName: "Mobile workspace provisioning",
  description: "Versioned per-user Marketplace workspace provisioning state."
};

export class PostgresPlatformMobilePersistence implements PlatformMobilePersistence {
  private readonly namespace = persistenceNamespace();
  private readonly resources: PostgresPlatformResourceKernelPersistence;

  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>,
    private readonly withAdvisoryLock: <T>(key: string, task: () => Promise<T>) => Promise<T>
  ) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }

  getPushRegistration<T>(registrationId: string, tenant: ResolvedPlatformTenantScope) {
    return this.get<T>(PUSH, registrationId, tenant);
  }

  async listPushRegistrations<T>(
    userId: string,
    status: string,
    tenant: ResolvedPlatformTenantScope,
    limit: number
  ): Promise<Array<PlatformMobileStoredRecord<T>>> {
    const records: Array<PlatformMobileStoredRecord<T>> = [];
    let cursor: { updatedAt: string; resourceId: string } | undefined;
    const boundedLimit = Math.max(1, Math.floor(limit));
    while (records.length < boundedLimit) {
      const page = await this.resources.listResources<T>({
        ...tenant,
        namespace: this.namespace,
        kindId: PUSH.kindId,
        status: "active",
        bodyContains: { userId, status },
        limit: Math.min(RESOURCE_PAGE_SIZE, boundedLimit - records.length),
        ...(cursor ? { cursor } : {})
      });
      records.push(...page.resources.map(storedRecord));
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    return records;
  }

  commitPushRegistration<T>(
    registrationId: string,
    record: PlatformMobileStoredRecord<T>,
    event: MobileAuditEvent,
    tenant: ResolvedPlatformTenantScope,
    expected?: PlatformPersistenceRecordWriteExpectation
  ) {
    return this.write(PUSH, registrationId, record, tenant, event, expected);
  }

  getUpload<T>(uploadId: string, tenant: ResolvedPlatformTenantScope) {
    return this.get<T>(UPLOAD, uploadId, tenant);
  }

  upsertUpload<T>(
    uploadId: string,
    record: PlatformMobileStoredRecord<T>,
    tenant: ResolvedPlatformTenantScope,
    expected?: PlatformPersistenceRecordWriteExpectation
  ) {
    return this.write(UPLOAD, uploadId, record, tenant, undefined, expected);
  }

  commitUpload<T>(
    uploadId: string,
    record: PlatformMobileStoredRecord<T>,
    event: MobileAuditEvent,
    tenant: ResolvedPlatformTenantScope,
    expected?: PlatformPersistenceRecordWriteExpectation
  ) {
    return this.write(UPLOAD, uploadId, record, tenant, event, expected);
  }

  getMutationReceipt<T>(recordId: string, tenant: ResolvedPlatformTenantScope) {
    return this.get<T>(RECEIPT, recordId, tenant);
  }

  commitMutationReceipt<T>(
    recordId: string,
    record: PlatformMobileStoredRecord<T>,
    event: MobileAuditEvent,
    tenant: ResolvedPlatformTenantScope
  ) {
    return this.write(RECEIPT, recordId, record, tenant, event);
  }

  withMutationLock<T>(key: string, task: () => Promise<T>) {
    return this.withAdvisoryLock(key, task);
  }

  getWorkspaceProvisioning<T>(provisioningId: string, tenant: ResolvedPlatformTenantScope) {
    return this.get<T>(WORKSPACE, provisioningId, tenant);
  }

  commitWorkspaceProvisioning<T>(
    provisioningId: string,
    record: PlatformMobileStoredRecord<T>,
    event: MobileAuditEvent,
    tenant: ResolvedPlatformTenantScope
  ) {
    return this.write(WORKSPACE, provisioningId, record, tenant, event);
  }

  withWorkspaceProvisioningLock<T>(key: string, task: () => Promise<T>) {
    return this.withAdvisoryLock(key, task);
  }

  private async get<T>(
    spec: MobileResourceSpec,
    recordId: string,
    tenant: ResolvedPlatformTenantScope
  ): Promise<PlatformMobileStoredRecord<T> | null> {
    const resource = await this.resources.getResource<T>(
      this.namespace,
      resourceId(spec, recordId),
      tenant
    );
    return resource?.kindId === spec.kindId ? storedRecord(resource) : null;
  }

  private async write<T>(
    spec: MobileResourceSpec,
    recordId: string,
    record: PlatformMobileStoredRecord<T>,
    tenant: ResolvedPlatformTenantScope,
    event?: MobileAuditEvent,
    expected?: PlatformPersistenceRecordWriteExpectation
  ): Promise<void> {
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await registerPostgresPlatformResourceKind(client, resourceKind(spec, this.namespace, tenant, record.updatedAt));
      if (expected?.payloadStatus) {
        await setPostgresTenantContext(client, tenant);
        const current = await client.query<{ status: string | null }>(
          `select body ->> 'status' as status
           from platform_resources
           where organization_id = $1 and space_id = $2 and namespace = $3 and resource_id = $4
           for update`,
          [tenant.organizationId, tenant.spaceId, this.namespace, resourceId(spec, recordId)]
        );
        if (current.rows[0]?.status !== expected.payloadStatus) throw new PlatformPersistenceConflictError();
      }
      await upsertPostgresPlatformResource(client, {
        ...tenant,
        namespace: this.namespace,
        resourceId: resourceId(spec, recordId),
        kindId: spec.kindId,
        name: recordId,
        status: "active",
        schemaVersion: 1,
        body: record.payload,
        metadata: resourceMetadata(record.payload),
        changedAt: record.updatedAt,
        ...(changedBy(record.payload) ? { changedBy: changedBy(record.payload) } : {}),
        ...(expected?.updatedAt ? { expectedUpdatedAt: expected.updatedAt } : {})
      });
      if (event) {
        await appendPostgresEvent(client, {
          ...tenant,
          namespace: this.namespace,
          area: spec.area,
          recordId,
          ...event
        });
      }
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }
}

export function mobileWorkspaceProvisioningResourceId(provisioningId: string): string {
  return resourceId(WORKSPACE, provisioningId);
}

function resourceId(spec: MobileResourceSpec, recordId: string): string {
  return `${spec.prefix}${recordId}`;
}

function storedRecord<T>(resource: PlatformResourceRecord<T>): PlatformMobileStoredRecord<T> {
  return { payload: resource.body, createdAt: resource.createdAt, updatedAt: resource.updatedAt };
}

function resourceKind(
  spec: MobileResourceSpec,
  namespace: string,
  tenant: ResolvedPlatformTenantScope,
  updatedAt: string
) {
  return {
    ...tenant,
    namespace,
    kindId: spec.kindId,
    displayName: spec.displayName,
    description: spec.description,
    scope: "platform" as const,
    lifecycle: "versioned" as const,
    currentSchemaVersion: 1,
    jsonSchema: { type: "object", additionalProperties: true },
    metadata: { owner: "mobile", area: spec.area },
    updatedAt
  };
}

function changedBy(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return undefined;
  const value = (payload as Record<string, unknown>).userId;
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function resourceMetadata(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return {};
  const source = payload as Record<string, unknown>;
  const metadata: Record<string, unknown> = {};
  for (const key of ["userId", "status", "appId", "projectId", "productId", "registrationId", "uploadId"] as const) {
    const value = source[key];
    if (typeof value === "string" && value.trim()) metadata[key] = value.trim();
  }
  return metadata;
}
