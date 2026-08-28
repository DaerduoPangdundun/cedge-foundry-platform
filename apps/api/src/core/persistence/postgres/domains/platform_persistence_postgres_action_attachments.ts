import pg from "pg";
import type {
  PlatformActionAttachmentListOptions,
  PlatformActionAttachmentPersistence,
  PlatformActionAttachmentScope,
  PlatformActionAttachmentStoredRecord,
  PlatformActionAttachmentTenantRecord
} from "../../platform_action_attachment_persistence.js";
import { platformActionAttachmentTenantRecordId } from "../../platform_action_attachment_persistence.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import type {
  PlatformPersistenceRecord,
  PlatformPersistenceRecordPayloadTextFilter,
  PlatformPersistenceRecordWriteExpectation
} from "../../platform_persistence_primitives.js";
import type {
  PlatformResourceCursor,
  PlatformResourceRecord
} from "../../../../platform/resources/platform_resource_kernel.js";
import { platformSystemTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import {
  PostgresPlatformResourceKernelPersistence,
  registerPostgresPlatformResourceKind,
  upsertPostgresPlatformResource
} from "./platform_persistence_postgres_resource_kernel.js";
import {
  releasePostgresTenantClient,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";

export const ACTION_ATTACHMENT_RESOURCE_KIND = "platform.action-attachment";
export const ACTION_ATTACHMENT_TENANT_SCOPE_RESOURCE_KIND = "platform.action-attachment-tenant-scope";

const ATTACHMENT_AREA = "action-attachments";
const ATTACHMENT_RECORD_TYPE = "action_attachment";
const ATTACHMENT_TENANT_RECORD_TYPE = "action_attachment_tenant";
const ATTACHMENT_RESOURCE_PREFIX = "action-attachment/";
const ATTACHMENT_TENANT_RESOURCE_PREFIX = "action-attachment-tenant-scope/";
const RESOURCE_PAGE_SIZE = 500;
const MAX_LIST_LIMIT = 1000;

export class PostgresPlatformActionAttachmentPersistence implements PlatformActionAttachmentPersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;

  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }

  async getAttachment<T>(
    namespace: string,
    attachmentId: string,
    scope: PlatformActionAttachmentScope
  ): Promise<PlatformPersistenceRecord<T> | null> {
    const resource = await this.resources.getResource<T>(namespace, attachmentResourceId(attachmentId), scope);
    return resource?.kindId === ACTION_ATTACHMENT_RESOURCE_KIND
      ? attachmentRecord(resource, attachmentId)
      : null;
  }

  async listAttachments<T>(
    namespace: string,
    options: PlatformActionAttachmentListOptions
  ): Promise<Array<PlatformPersistenceRecord<T>>> {
    const resources = await this.listResources<T>({
      namespace,
      scope: options,
      kindId: ACTION_ATTACHMENT_RESOURCE_KIND,
      limit: boundedLimit(options.limit),
      bodyContains: bodyContainsForFilters(options.payloadTextFilters ?? [])
    });
    return resources.map((resource) => attachmentRecord(resource, attachmentIdFromResource(resource.resourceId)));
  }

  async upsertAttachment<T>(
    namespace: string,
    scope: PlatformActionAttachmentScope,
    record: PlatformActionAttachmentStoredRecord<T>,
    expected?: PlatformPersistenceRecordWriteExpectation
  ): Promise<void> {
    const payload = attachmentPayload(record.payload);
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await registerPostgresPlatformResourceKind(client, attachmentResourceKind(namespace, scope, record.updatedAt));
      await setPostgresTenantContext(client, scope);
      if (expected?.payloadStatus) {
        const current = await client.query<{ status: string | null }>(
          `select body ->> 'status' as status
           from platform_resources
           where organization_id = $1 and space_id = $2 and namespace = $3 and resource_id = $4
           for update`,
          [scope.organizationId, scope.spaceId, namespace, attachmentResourceId(record.recordId)]
        );
        if (current.rows[0]?.status !== expected.payloadStatus) throw new PlatformPersistenceConflictError();
      }
      await upsertPostgresPlatformResource(client, {
        ...scope,
        namespace,
        resourceId: attachmentResourceId(record.recordId),
        kindId: ACTION_ATTACHMENT_RESOURCE_KIND,
        projectId: payload.projectId,
        name: payload.fileName ?? record.recordId,
        status: payload.status === "deleted" ? "deleted" : "active",
        schemaVersion: 1,
        body: record.payload,
        metadata: attachmentMetadata(payload),
        changedAt: record.updatedAt,
        ...(payload.uploadedBy ? { changedBy: payload.uploadedBy } : {}),
        ...(expected?.updatedAt ? { expectedUpdatedAt: expected.updatedAt } : {})
      });
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async listTenantScopes(
    namespace: string,
    limit: number
  ): Promise<Array<PlatformPersistenceRecord<PlatformActionAttachmentTenantRecord>>> {
    const system = platformSystemTenantScope();
    const resources = await this.listResources<PlatformActionAttachmentTenantRecord>({
      namespace,
      scope: system,
      kindId: ACTION_ATTACHMENT_TENANT_SCOPE_RESOURCE_KIND,
      limit: boundedLimit(limit)
    });
    return resources.map((resource) => ({
      namespace,
      area: ATTACHMENT_AREA,
      organizationId: system.organizationId,
      spaceId: system.spaceId,
      recordType: ATTACHMENT_TENANT_RECORD_TYPE,
      recordId: platformActionAttachmentTenantRecordId(resource.body),
      payload: resource.body,
      createdAt: resource.createdAt,
      updatedAt: resource.updatedAt
    }));
  }

  async registerTenantScope(
    namespace: string,
    scope: PlatformActionAttachmentScope,
    registeredAt: string
  ): Promise<void> {
    const system = platformSystemTenantScope();
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await registerPostgresPlatformResourceKind(client, tenantScopeResourceKind(namespace, registeredAt));
      await upsertPostgresPlatformResource(client, {
        ...system,
        namespace,
        resourceId: attachmentTenantResourceId(scope),
        kindId: ACTION_ATTACHMENT_TENANT_SCOPE_RESOURCE_KIND,
        name: `${scope.organizationId}/${scope.spaceId}`,
        status: "active",
        schemaVersion: 1,
        body: { ...scope, registeredAt },
        metadata: { ...scope },
        changedAt: registeredAt
      });
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  private async listResources<T>(input: {
    namespace: string;
    scope: PlatformActionAttachmentScope;
    kindId: string;
    limit: number;
    bodyContains?: Record<string, unknown>;
  }): Promise<Array<PlatformResourceRecord<T>>> {
    const resources: Array<PlatformResourceRecord<T>> = [];
    let cursor: PlatformResourceCursor | undefined;
    while (resources.length < input.limit) {
      const page = await this.resources.listResources<T>({
        ...input.scope,
        namespace: input.namespace,
        kindId: input.kindId,
        limit: Math.min(RESOURCE_PAGE_SIZE, input.limit - resources.length),
        ...(input.bodyContains && Object.keys(input.bodyContains).length ? { bodyContains: input.bodyContains } : {}),
        ...(cursor ? { cursor } : {})
      });
      resources.push(...page.resources);
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    return resources;
  }
}

export function attachmentResourceId(attachmentId: string): string {
  return `${ATTACHMENT_RESOURCE_PREFIX}${attachmentId}`;
}

export function attachmentTenantResourceId(scope: PlatformActionAttachmentScope): string {
  return `${ATTACHMENT_TENANT_RESOURCE_PREFIX}${platformActionAttachmentTenantRecordId(scope)}`;
}

function attachmentIdFromResource(resourceId: string): string {
  if (!resourceId.startsWith(ATTACHMENT_RESOURCE_PREFIX)) {
    throw new Error(`invalid action attachment resource id: ${resourceId}`);
  }
  return resourceId.slice(ATTACHMENT_RESOURCE_PREFIX.length);
}

function attachmentRecord<T>(
  resource: PlatformResourceRecord<T>,
  attachmentId: string
): PlatformPersistenceRecord<T> {
  return {
    namespace: resource.namespace,
    area: ATTACHMENT_AREA,
    organizationId: resource.organizationId,
    spaceId: resource.spaceId,
    recordType: ATTACHMENT_RECORD_TYPE,
    recordId: attachmentId,
    payload: resource.body,
    createdAt: resource.createdAt,
    updatedAt: resource.updatedAt
  };
}

function attachmentPayload(value: unknown): {
  projectId: string;
  status?: string;
  fileName?: string;
  uploadedBy?: string;
  proposalId?: string;
  actionTypeId?: string;
  parameterId?: string;
} {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("action attachment payload must be an object");
  }
  const payload = value as Record<string, unknown>;
  const projectId = text(payload.projectId);
  if (!projectId) throw new Error("action attachment payload requires projectId");
  return {
    projectId,
    ...(text(payload.status) ? { status: text(payload.status) } : {}),
    ...(text(payload.fileName) ? { fileName: text(payload.fileName) } : {}),
    ...(text(payload.uploadedBy) ? { uploadedBy: text(payload.uploadedBy) } : {}),
    ...(text(payload.proposalId) ? { proposalId: text(payload.proposalId) } : {}),
    ...(text(payload.actionTypeId) ? { actionTypeId: text(payload.actionTypeId) } : {}),
    ...(text(payload.parameterId) ? { parameterId: text(payload.parameterId) } : {})
  };
}

function attachmentMetadata(payload: ReturnType<typeof attachmentPayload>): Record<string, unknown> {
  return {
    projectId: payload.projectId,
    ...(payload.status ? { status: payload.status } : {}),
    ...(payload.proposalId ? { proposalId: payload.proposalId } : {}),
    ...(payload.actionTypeId ? { actionTypeId: payload.actionTypeId } : {}),
    ...(payload.parameterId ? { parameterId: payload.parameterId } : {})
  };
}

function bodyContainsForFilters(filters: PlatformPersistenceRecordPayloadTextFilter[]): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const filter of filters) {
    if (!filter.path.length) throw new Error("action attachment payload filter path is required");
    let target = result;
    filter.path.forEach((segment, index) => {
      if (!segment || segment === "__proto__" || segment === "prototype" || segment === "constructor") {
        throw new Error(`unsupported action attachment payload filter: ${filter.path.join(".")}`);
      }
      if (index === filter.path.length - 1) {
        const existing = target[segment];
        if (existing !== undefined && existing !== filter.equals) {
          throw new Error(`conflicting action attachment payload filter: ${filter.path.join(".")}`);
        }
        target[segment] = filter.equals;
        return;
      }
      const existing = target[segment];
      if (existing !== undefined && (!existing || typeof existing !== "object" || Array.isArray(existing))) {
        throw new Error(`conflicting action attachment payload filter: ${filter.path.join(".")}`);
      }
      const nested = existing as Record<string, unknown> | undefined ?? {};
      target[segment] = nested;
      target = nested;
    });
  }
  return result;
}

function attachmentResourceKind(
  namespace: string,
  scope: PlatformActionAttachmentScope,
  updatedAt: string
) {
  return {
    ...scope,
    namespace,
    kindId: ACTION_ATTACHMENT_RESOURCE_KIND,
    displayName: "Action attachment",
    description: "Governed Action attachment lifecycle metadata linked to project objects.",
    scope: "project" as const,
    lifecycle: "versioned" as const,
    currentSchemaVersion: 1,
    jsonSchema: {
      type: "object",
      required: ["kind", "attachmentId", "projectId", "status", "blobRef"],
      additionalProperties: true
    },
    metadata: { owner: "actions" },
    updatedAt
  };
}

function tenantScopeResourceKind(namespace: string, updatedAt: string) {
  return {
    ...platformSystemTenantScope(),
    namespace,
    kindId: ACTION_ATTACHMENT_TENANT_SCOPE_RESOURCE_KIND,
    displayName: "Action attachment tenant scope",
    description: "System-owned registry of tenant scopes containing Action attachment lifecycle records.",
    scope: "platform" as const,
    lifecycle: "mutable" as const,
    currentSchemaVersion: 1,
    jsonSchema: {
      type: "object",
      required: ["organizationId", "spaceId", "registeredAt"],
      additionalProperties: false
    },
    metadata: { owner: "actions" },
    updatedAt
  };
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function boundedLimit(value: number): number {
  if (!Number.isFinite(value)) throw new Error("action attachment persistence limit must be finite");
  return Math.min(MAX_LIST_LIMIT, Math.max(1, Math.round(value)));
}
