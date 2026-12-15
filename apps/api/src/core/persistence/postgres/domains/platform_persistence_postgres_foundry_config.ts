import { createHash } from "node:crypto";
import pg from "pg";
import type {
  FoundryConfigActionPublicationLookup,
  FoundryConfigAuditAppendOperation,
  FoundryConfigAuditEventListOptions,
  FoundryConfigAuditEventRecord,
  FoundryConfigBranchDraftScope,
  FoundryConfigDraftListOptions,
  FoundryConfigDraftUpsertOperation,
  FoundryConfigOverlayApprovalListOptions,
  FoundryConfigOverlayApprovalPage,
  FoundryConfigOverlayApprovalPageOptions,
  FoundryConfigOverlayApprovalUpsertOperation,
  FoundryConfigPendingOntologyDraftScope,
  FoundryConfigPersistence,
  FoundryConfigPublishedDraftRecord,
  FoundryConfigPublishedDraftListOptions,
  FoundryConfigPublishedDraftUpsertOperation,
  FoundryConfigWorkspaceSetOperation
} from "../../../../platform/foundry-config/persistence/foundry_config_persistence.js";
import {
  decodeFoundryConfigDraftCursor,
  decodeFoundryConfigPublishedDraftCursor
} from "../../../../platform/foundry-config/persistence/foundry_config_persistence.js";
import type {
  FoundryConfigDraftRecord,
  FoundryConfigOntologyOverlayApprovalRecord
} from "../../../../platform/foundry-config/contracts/foundry_config_types.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformPersistenceTransaction,
  PlatformPersistenceTransactionType
} from "../../platform_persistence_primitives.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import { appendPostgresTransaction } from "../platform_persistence_postgres_append.js";
import { boundedLimit, iso, preciseCursorTimestampSql } from "../platform_persistence_postgres_model.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant,
  setPostgresTenantContext,
  withPostgresTenantClient
} from "../platform_persistence_postgres_tenant.js";
import type { PlatformResourceStatus, PlatformResourceUpsert } from "../../../../platform/resources/platform_resource_kernel.js";
import {
  PostgresPlatformResourceKernelPersistence,
  registerPostgresPlatformResourceKind,
  upsertPostgresPlatformResource,
  upsertPostgresPlatformResourceRelation
} from "./platform_persistence_postgres_resource_kernel.js";
import { upsertPostgresMarketplaceCatalogProjection } from "./platform_persistence_postgres_marketplace_catalog.js";

export const FOUNDRY_CONFIG_DRAFT_RESOURCE_KIND = "platform.foundry-config.draft";
export const FOUNDRY_CONFIG_PUBLISHED_DRAFT_RESOURCE_KIND = "platform.foundry-config.published-draft";
export const FOUNDRY_CONFIG_WORKSPACE_RESOURCE_KIND = "platform.foundry-config.workspace";
export const FOUNDRY_CONFIG_PUBLISHED_FROM_RELATION_KIND = "platform.foundry-config.published-from";
export const FOUNDRY_CONFIG_LATEST_PUBLISHED_RELATION_KIND = "platform.foundry-config.latest-published";

export function foundryConfigDraftResourceId(draftId: string): string {
  return `foundry-config/draft/${draftId}`;
}

export function foundryConfigPublishedDraftResourceId(recordId: string): string {
  return `foundry-config/published/${recordId}`;
}

export const FOUNDRY_CONFIG_WORKSPACE_RESOURCE_ID = "foundry-config/workspace";

function foundryConfigPublishedFromRelationId(recordId: string): string {
  return `foundry-config/published-from/${recordId}`;
}

const FOUNDRY_CONFIG_LATEST_PUBLISHED_RELATION_ID = "foundry-config/workspace/latest-published";

export type PostgresFoundryConfigTransactionAppender = (
  client: pg.PoolClient,
  transaction: PlatformPersistenceTransaction<Record<string, unknown>>
) => Promise<PlatformPersistenceTransaction<Record<string, unknown>>>;

export async function upsertPostgresFoundryConfigDraft(
  client: pg.PoolClient,
  operation: FoundryConfigDraftUpsertOperation,
  appendTransaction: PostgresFoundryConfigTransactionAppender = appendPostgresTransaction
): Promise<void> {
  const draft = operation.draft;
  if (operation.expected?.updatedAt || operation.expected?.status) {
    await assertFoundryConfigDraftExpectation(client, operation);
  }
  await registerFoundryConfigResourceKind(client, operation, FOUNDRY_CONFIG_DRAFT_RESOURCE_KIND, draft.updatedAt);
  const transactionId = await appendPostgresFoundryConfigTransaction(client, appendTransaction, operation, {
    transactionType: operation.expected ? "UPDATE" : "APPEND",
    subjectId: draft.draftId,
    payload: {
      operationKind: operation.kind,
      draft
    },
    createdAt: draft.updatedAt,
    createdBy: draft.publishedBy ?? draft.createdBy
  });
  await upsertPostgresPlatformResource(client, {
    ...foundryConfigDraftResourceInput(operation),
    foundryConfigDraftTransactionId: transactionId
  });
}

export async function upsertPostgresFoundryConfigPublishedDraft(
  client: pg.PoolClient,
  operation: FoundryConfigPublishedDraftUpsertOperation,
  appendTransaction: PostgresFoundryConfigTransactionAppender = appendPostgresTransaction
): Promise<void> {
  const draft = operation.draft;
  await registerFoundryConfigResourceKind(client, operation, FOUNDRY_CONFIG_PUBLISHED_DRAFT_RESOURCE_KIND, operation.updatedAt);
  await upsertPostgresPlatformResource(client, foundryConfigPublishedDraftResourceInput(operation));
  await linkFoundryConfigPublishedDraft(client, operation);
  await upsertPostgresMarketplaceCatalogProjection(client, operation);
  await appendPostgresFoundryConfigTransaction(client, appendTransaction, operation, {
    transactionType: "SNAPSHOT",
    subjectId: draft.draftId,
    payload: {
      operationKind: operation.kind,
      recordId: operation.recordId,
      draft,
      ...(operation.ontologyProjectionWritten ? { ontologyProjectionWritten: true } : {})
    },
    createdAt: draft.publishedAt ?? operation.updatedAt,
    createdBy: draft.publishedBy ?? draft.createdBy
  });
}

export async function setPostgresFoundryConfigWorkspace(
  client: pg.PoolClient,
  operation: FoundryConfigWorkspaceSetOperation,
  appendTransaction: PostgresFoundryConfigTransactionAppender = appendPostgresTransaction
): Promise<void> {
  await registerFoundryConfigResourceKind(client, operation, FOUNDRY_CONFIG_WORKSPACE_RESOURCE_KIND, operation.updatedAt);
  await upsertPostgresPlatformResource(client, foundryConfigWorkspaceResourceInput(operation));
  await linkFoundryConfigWorkspaceLatestPublished(client, operation);
  await appendPostgresFoundryConfigTransaction(client, appendTransaction, operation, {
    transactionType: "UPDATE",
    subjectId: "workspace",
    payload: {
      operationKind: operation.kind,
      latestPublished: operation.latestPublished
    },
    createdAt: operation.updatedAt
  });
}

async function registerFoundryConfigResourceKind(
  client: pg.PoolClient,
  operation: { namespace: string } & PlatformTenantScope,
  kindId: string,
  updatedAt: string
): Promise<void> {
  const definitions = {
    [FOUNDRY_CONFIG_DRAFT_RESOURCE_KIND]: {
      displayName: "Foundry Config draft",
      description: "Versioned platform configuration draft with optional project and resource targets.",
      lifecycle: "versioned" as const,
      required: ["draftId", "kind", "title", "status", "payload", "createdAt", "createdBy", "updatedAt"]
    },
    [FOUNDRY_CONFIG_PUBLISHED_DRAFT_RESOURCE_KIND]: {
      displayName: "Published Foundry Config draft",
      description: "Versioned published configuration release retained under its publication record identity.",
      lifecycle: "versioned" as const,
      required: ["draftId", "kind", "title", "status", "payload", "createdAt", "createdBy", "updatedAt"]
    },
    [FOUNDRY_CONFIG_WORKSPACE_RESOURCE_KIND]: {
      displayName: "Foundry Config workspace",
      description: "Current Foundry Config workspace publication pointer.",
      lifecycle: "mutable" as const,
      required: [] as string[]
    }
  };
  const definition = definitions[kindId as keyof typeof definitions];
  if (!definition) throw new Error(`unknown Foundry Config resource kind: ${kindId}`);
  await registerPostgresPlatformResourceKind(client, {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    kindId,
    displayName: definition.displayName,
    description: definition.description,
    scope: "platform",
    lifecycle: definition.lifecycle,
    currentSchemaVersion: 1,
    jsonSchema: {
      type: "object",
      ...(definition.required.length ? { required: definition.required } : {})
    },
    metadata: { owner: "foundry-config" },
    updatedAt
  });
}

function foundryConfigDraftStatus(status: FoundryConfigDraftRecord["status"]): PlatformResourceStatus {
  if (status === "published") return "active";
  if (status === "rejected") return "archived";
  return "draft";
}

function foundryConfigDraftResourceInput(
  operation: FoundryConfigDraftUpsertOperation
): PlatformResourceUpsert<FoundryConfigDraftRecord> {
  const draft = operation.draft;
  return {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    resourceId: foundryConfigDraftResourceId(draft.draftId),
    kindId: FOUNDRY_CONFIG_DRAFT_RESOURCE_KIND,
    name: draft.title,
    status: foundryConfigDraftStatus(draft.status),
    schemaVersion: 1,
    body: draft,
    metadata: foundryConfigDraftMetadata(draft),
    changedAt: draft.updatedAt,
    changedBy: draft.publishedBy ?? draft.createdBy,
    changeKind: draft.status === "rejected" ? "archived" : "updated"
  };
}

function foundryConfigPublishedDraftResourceInput(
  operation: FoundryConfigPublishedDraftUpsertOperation
): PlatformResourceUpsert<FoundryConfigDraftRecord> {
  const draft = operation.draft;
  return {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    resourceId: foundryConfigPublishedDraftResourceId(operation.recordId),
    kindId: FOUNDRY_CONFIG_PUBLISHED_DRAFT_RESOURCE_KIND,
    name: draft.title,
    status: "active",
    schemaVersion: 1,
    body: draft,
    metadata: {
      ...foundryConfigDraftMetadata(draft),
      recordId: operation.recordId,
      publishedVersion: draft.publishedVersion ?? "imported",
      publishedAt: draft.publishedAt ?? operation.updatedAt
    },
    changedAt: operation.updatedAt,
    changedBy: draft.publishedBy ?? draft.createdBy,
    changeKind: "updated"
  };
}

function foundryConfigWorkspaceResourceInput(
  operation: FoundryConfigWorkspaceSetOperation
): PlatformResourceUpsert<Record<string, unknown>> {
  return {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    resourceId: FOUNDRY_CONFIG_WORKSPACE_RESOURCE_ID,
    kindId: FOUNDRY_CONFIG_WORKSPACE_RESOURCE_KIND,
    name: "Foundry Config workspace",
    status: "active",
    schemaVersion: 1,
    body: operation.latestPublished,
    metadata: {
      ...(stringOrNull(operation.latestPublished.latestPublishedDraftId)
        ? { latestPublishedDraftId: stringOrNull(operation.latestPublished.latestPublishedDraftId) }
        : {}),
      ...(stringOrNull(operation.latestPublished.latestPublishedVersion)
        ? { latestPublishedVersion: stringOrNull(operation.latestPublished.latestPublishedVersion) }
        : {}),
      ...(stringOrNull(operation.latestPublished.latestPublishedAt)
        ? { latestPublishedAt: stringOrNull(operation.latestPublished.latestPublishedAt) }
        : {})
    },
    changedAt: operation.updatedAt,
    changeKind: "updated"
  };
}

function foundryConfigDraftMetadata(draft: FoundryConfigDraftRecord): Record<string, unknown> {
  return {
    draftId: draft.draftId,
    draftKind: draft.kind,
    draftStatus: draft.status,
    ...(draft.projectId ? { projectId: draft.projectId } : {}),
    ...(draft.resourceId ? { resourceId: draft.resourceId } : {}),
    ...(draft.resourceType ? { resourceType: draft.resourceType } : {}),
    ...(draft.branchId ? { branchId: draft.branchId } : {}),
    ...(draft.resourceName ? { resourceName: draft.resourceName } : {}),
    ...(draft.revision !== undefined ? { revision: draft.revision } : {})
  };
}

async function assertFoundryConfigDraftExpectation(
  client: pg.PoolClient,
  operation: FoundryConfigDraftUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const result = await client.query(
    `select updated_at, body ->> 'status' as status
     from platform_resources
     where organization_id = $1 and space_id = $2 and namespace = $3
       and resource_id = $4 and kind_id = $5
     for update`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      foundryConfigDraftResourceId(operation.draft.draftId),
      FOUNDRY_CONFIG_DRAFT_RESOURCE_KIND
    ]
  );
  const row = result.rows[0];
  const matchesUpdatedAt = !operation.expected?.updatedAt || (row && iso(row.updated_at) === operation.expected.updatedAt);
  const matchesStatus = !operation.expected?.status || row?.status === operation.expected.status;
  if (!row || !matchesUpdatedAt || !matchesStatus) throw new PlatformPersistenceConflictError();
}

async function linkFoundryConfigPublishedDraft(
  client: pg.PoolClient,
  operation: FoundryConfigPublishedDraftUpsertOperation
): Promise<void> {
  const targetResourceId = foundryConfigDraftResourceId(operation.draft.draftId);
  if (!await foundryConfigResourceExists(client, operation, targetResourceId)) return;
  await upsertPostgresPlatformResourceRelation(client, {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    relationId: foundryConfigPublishedFromRelationId(operation.recordId),
    relationKind: FOUNDRY_CONFIG_PUBLISHED_FROM_RELATION_KIND,
    sourceResourceId: foundryConfigPublishedDraftResourceId(operation.recordId),
    targetResourceId,
    metadata: {
      draftId: operation.draft.draftId,
      publishedVersion: operation.draft.publishedVersion ?? "imported"
    },
    createdAt: operation.draft.publishedAt ?? operation.updatedAt,
    createdBy: operation.draft.publishedBy ?? operation.draft.createdBy
  });
}

async function linkFoundryConfigWorkspaceLatestPublished(
  client: pg.PoolClient,
  operation: FoundryConfigWorkspaceSetOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const explicitRecordId = stringOrNull(operation.latestPublished.latestPublishedRecordId);
  const draftId = stringOrNull(operation.latestPublished.latestPublishedDraftId);
  const version = stringOrNull(operation.latestPublished.latestPublishedVersion) ?? "imported";
  const recordId = explicitRecordId ?? (draftId ? `${draftId}-${version}` : null);
  const targetResourceId = recordId ? foundryConfigPublishedDraftResourceId(recordId) : null;
  if (targetResourceId && await foundryConfigResourceExists(client, operation, targetResourceId)) {
    await upsertPostgresPlatformResourceRelation(client, {
      ...tenant,
      namespace: operation.namespace,
      relationId: FOUNDRY_CONFIG_LATEST_PUBLISHED_RELATION_ID,
      relationKind: FOUNDRY_CONFIG_LATEST_PUBLISHED_RELATION_KIND,
      sourceResourceId: FOUNDRY_CONFIG_WORKSPACE_RESOURCE_ID,
      targetResourceId,
      metadata: { ...(draftId ? { draftId } : {}), publishedVersion: version },
      createdAt: stringOrNull(operation.latestPublished.latestPublishedAt) ?? operation.updatedAt
    });
    return;
  }
  await client.query(
    `delete from platform_resource_relations
     where organization_id = $1 and space_id = $2 and namespace = $3 and relation_id = $4`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, FOUNDRY_CONFIG_LATEST_PUBLISHED_RELATION_ID]
  );
}

async function foundryConfigResourceExists(
  client: pg.PoolClient,
  scope: { namespace: string } & PlatformTenantScope,
  resourceId: string
): Promise<boolean> {
  const tenant = await setPostgresTenantContext(client, scope);
  const result = await client.query(
    `select 1
     from platform_resources
     where organization_id = $1 and space_id = $2 and namespace = $3 and resource_id = $4
     limit 1`,
    [tenant.organizationId, tenant.spaceId, scope.namespace, resourceId]
  );
  return Boolean(result.rows[0]);
}

export async function appendPostgresFoundryConfigAudit(
  client: pg.PoolClient,
  operation: FoundryConfigAuditAppendOperation,
  appendTransaction: PostgresFoundryConfigTransactionAppender = appendPostgresTransaction
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  await client.query(
    `insert into platform_foundry_config_audit_events
      (organization_id, space_id, namespace, event_type, draft_id, payload, created_at)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7::timestamptz)`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      operation.eventType,
      operation.draftId ?? null,
      serializedPostgresJsonbValue(operation.payload, { valueLabel: "Foundry Config payload" }).json,
      operation.createdAt
    ]
  );
  await appendPostgresFoundryConfigTransaction(client, appendTransaction, operation, {
    transactionType: "APPEND",
    subjectId: operation.draftId,
    payload: {
      operationKind: operation.kind,
      eventType: operation.eventType,
      payload: operation.payload
    },
    createdAt: operation.createdAt
  });
}

export async function upsertPostgresFoundryConfigOverlayApproval(
  client: pg.PoolClient,
  operation: FoundryConfigOverlayApprovalUpsertOperation,
  appendTransaction: PostgresFoundryConfigTransactionAppender = appendPostgresTransaction
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const approval = operation.approval;
  if (operation.expectedStatus) {
    const { rows } = await client.query<{ status: string }>(
      `select status from platform_foundry_config_overlay_approvals
       where organization_id = $1 and space_id = $2 and namespace = $3 and approval_id = $4
       for update`,
      [tenant.organizationId, tenant.spaceId, operation.namespace, approval.approvalId]
    );
    if (rows[0]?.status !== operation.expectedStatus) {
      throw new PlatformPersistenceConflictError("Ontology overlay approval was already consumed or is no longer available");
    }
  }
  await client.query(
    `insert into platform_foundry_config_overlay_approvals
      (organization_id, space_id, namespace, approval_id, status, approved_at,
       imported_at, payload, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $8::jsonb, $9::timestamptz, $10::timestamptz)
     on conflict (organization_id, space_id, namespace, approval_id)
     do update set status = excluded.status,
                   approved_at = excluded.approved_at,
                   imported_at = excluded.imported_at,
                   payload = excluded.payload,
                   created_at = excluded.created_at,
                   updated_at = excluded.updated_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      approval.approvalId,
      approval.status,
      approval.approvedAt,
      approval.importedAt ?? null,
      serializedPostgresJsonbValue(approval, { valueLabel: "Foundry Config approval" }).json,
      approval.createdAt,
      approval.updatedAt
    ]
  );
  await appendPostgresFoundryConfigTransaction(client, appendTransaction, operation, {
    transactionType: approval.status === "imported" ? "UPDATE" : "APPEND",
    subjectId: approval.approvalId,
    payload: {
      operationKind: operation.kind,
      approval
    },
    createdAt: approval.updatedAt,
    createdBy: approval.importedBy ?? approval.approvedBy
  });
}

async function appendPostgresFoundryConfigTransaction(
  client: pg.PoolClient,
  appendTransaction: PostgresFoundryConfigTransactionAppender,
  scope: { namespace: string; organizationId?: string; spaceId?: string },
  input: {
    transactionType: PlatformPersistenceTransactionType;
    subjectId?: string;
    payload: Record<string, unknown>;
    createdAt: string;
    createdBy?: string;
  }
): Promise<string> {
  const transaction: PlatformPersistenceTransaction<Record<string, unknown>> = {
    namespace: scope.namespace,
    area: "foundry-config",
    stream: "foundry-config",
    transactionId: foundryConfigTransactionId(input.transactionType, input.subjectId, input.createdAt, input.payload),
    transactionType: input.transactionType,
    ...(input.subjectId ? { subjectId: input.subjectId } : {}),
    payload: input.payload,
    createdAt: input.createdAt,
    ...(input.createdBy ? { createdBy: input.createdBy } : {}),
    ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
  };
  await appendTransaction(client, transaction);
  return transaction.transactionId;
}

function foundryConfigTransactionId(
  transactionType: PlatformPersistenceTransactionType,
  subjectId: string | undefined,
  createdAt: string,
  payload: Record<string, unknown>
): string {
  const encodedPayload = serializedPostgresJsonbValue(payload, { valueLabel: "Foundry Config resource" }).json;
  const digest = createHash("sha256").update(encodedPayload).digest("hex").slice(0, 16);
  return [
    "foundry-config",
    transactionType.toLowerCase(),
    subjectId || "global",
    createdAt,
    digest
  ].join("-").replace(/[^A-Za-z0-9_.-]/g, "-").slice(0, 240);
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function addFoundryConfigBodyFilters(
  where: string[],
  params: unknown[],
  options: {
    status?: string;
    kind?: string;
    payloadKeys?: string[];
    projectId?: string;
    branchId?: string;
    resourceId?: string;
    resourceType?: string;
  },
  published = false
): void {
  const bodyFilter = {
    ...(options.status ? { status: options.status } : {}),
    ...(options.kind ? { kind: options.kind } : {}),
    ...(options.projectId ? { projectId: options.projectId } : {}),
    ...(options.branchId && options.branchId !== "main" ? { branchId: options.branchId } : {}),
    ...(options.resourceId ? { resourceId: options.resourceId } : {}),
    ...(options.resourceType ? { resourceType: options.resourceType } : {})
  };
  if (Object.keys(bodyFilter).length) {
    params.push(serializedPostgresJsonbValue(bodyFilter, { valueLabel: "Foundry Config body filter" }).json);
    const filter = `$${params.length}::jsonb`;
    const contains = `body @> ${filter}`;
    // Published resources store these keys alongside the immutable body. CASE
    // avoids decompressing unrelated drafts. A missing key falls through to
    // the original body check, which is required for every returned record.
    if (published && options.kind) {
      const projectMismatch = options.projectId
        ? `when jsonb_typeof(metadata -> 'projectId') = 'string'
               and metadata ->> 'projectId' <> (${filter} ->> 'projectId') then false`
        : "";
      where.push(`case
        when jsonb_typeof(metadata -> 'draftKind') = 'string'
             and metadata ->> 'draftKind' <> (${filter} ->> 'kind') then false
        ${projectMismatch}
        else ${contains}
      end`);
    } else {
      where.push(contains);
    }
  }
  if (options.payloadKeys?.length) {
    const payloadKeys = [...new Set(options.payloadKeys.map((key) => key.trim()).filter(Boolean))];
    if (payloadKeys.length) {
      params.push(payloadKeys);
      where.push("jsonb_typeof(body -> 'payload') = 'object'");
      where.push(`(body -> 'payload') ?| $${params.length}::text[]`);
    }
  }
}

export class PostgresFoundryConfigPersistence implements FoundryConfigPersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;

  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }

  async getDraft(
    namespace: string,
    draftId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<FoundryConfigDraftRecord | null> {
    const resource = await this.resources.getResource<FoundryConfigDraftRecord>(
      namespace,
      foundryConfigDraftResourceId(draftId),
      tenantScope
    );
    return resource?.kindId === FOUNDRY_CONFIG_DRAFT_RESOURCE_KIND ? resource.body : null;
  }

  async listDrafts(
    namespace: string,
    options: FoundryConfigDraftListOptions = {}
  ): Promise<FoundryConfigDraftRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedLimit(options.limit ?? 50, 50, 500);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, FOUNDRY_CONFIG_DRAFT_RESOURCE_KIND];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3", "kind_id = $4"];
    addFoundryConfigBodyFilters(where, params, options);
    const cursor = decodeFoundryConfigDraftCursor(options.cursor);
    if (cursor) {
      params.push(cursor.updatedAt, cursor.draftId);
      where.push(`(updated_at < $${params.length - 1}::timestamptz or (updated_at = $${params.length - 1}::timestamptz and body ->> 'draftId' < $${params.length}))`);
    }
    params.push(limit);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select body
       from platform_resources
       where ${where.join(" and ")}
       order by updated_at desc, body ->> 'draftId' desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.body as FoundryConfigDraftRecord);
  }

  async hasActiveBranchDrafts(namespace: string, scope: FoundryConfigBranchDraftScope): Promise<boolean> {
    await this.ready();
    const tenant = platformTenantScope(scope);
    const owners = scope.branchIds.map(branchId => serializedPostgresJsonbValue(
      { projectId: scope.projectId, branchId }, { valueLabel: "Foundry Config branch owner" }
    ).json);
    const result = await queryPostgresTenant<{ active: boolean }>(this.pool, tenant,
      `select exists (
         select 1 from platform_resources
         where organization_id = $1 and space_id = $2 and namespace = $3 and kind_id = $4
           and body @> any($5::jsonb[])
           and coalesce(body ->> 'status', '') not in ('published', 'rejected')
       ) as active`,
      [tenant.organizationId, tenant.spaceId, namespace, FOUNDRY_CONFIG_DRAFT_RESOURCE_KIND, owners]
    );
    return result.rows[0]!.active;
  }

  async listPendingOntologyDrafts(namespace: string, scope: FoundryConfigPendingOntologyDraftScope): Promise<FoundryConfigDraftRecord[]> {
    if (scope.branchIds?.length === 0) return [];
    await this.ready();
    const owners = ["ontology", "ontology_object_type"].map(kind => serializedPostgresJsonbValue(
      { projectId: scope.projectId, kind }, { valueLabel: "Pending Ontology draft owner" }
    ).json);
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await client.query("begin transaction isolation level repeatable read read only");
      try {
        const prefix: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, FOUNDRY_CONFIG_DRAFT_RESOURCE_KIND, owners];
        const branchFilter = scope.branchIds
          ? ` and coalesce(nullif(body ->> 'branchId', ''), 'main') = any($${prefix.push(scope.branchIds)}::text[])`
          : "";
        const pageSize = 100;
        const drafts: FoundryConfigDraftRecord[] = [];
        let after = "";
        while (true) {
          const page = await client.query<{ resource_id: string; body: FoundryConfigDraftRecord }>(
            `select resource_id, body from platform_resources
             where organization_id = $1 and space_id = $2 and namespace = $3 and kind_id = $4
               and body @> any($5::jsonb[]) and body ->> 'status' in ('draft', 'validated', 'in_review')${branchFilter}
               and resource_id > $${prefix.length + 1}
             order by resource_id
             limit $${prefix.length + 2}`,
            [...prefix, after, pageSize]
          );
          drafts.push(...page.rows.map(row => row.body));
          if (page.rows.length < pageSize) break;
          after = page.rows.at(-1)!.resource_id;
        }
        await client.query("commit");
        return drafts;
      } catch (error) {
        await client.query("rollback").catch(() => undefined);
        throw error;
      }
    });
  }

  async getPublishedDraft(
    namespace: string,
    recordId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<FoundryConfigDraftRecord | null> {
    const resource = await this.resources.getResource<FoundryConfigDraftRecord>(
      namespace,
      foundryConfigPublishedDraftResourceId(recordId),
      tenantScope
    );
    return resource?.kindId === FOUNDRY_CONFIG_PUBLISHED_DRAFT_RESOURCE_KIND ? resource.body : null;
  }

  async getPublishedDraftsByRecordIds(
    namespace: string,
    recordIds: string[],
    tenantScope: PlatformTenantScope = {}
  ): Promise<FoundryConfigPublishedDraftRecord[]> {
    const normalizedRecordIds = [...new Set(recordIds.map((recordId) => recordId.trim()).filter(Boolean))];
    if (!normalizedRecordIds.length) return [];
    if (normalizedRecordIds.length > 5000) {
      throw new Error("Foundry Config published draft bulk read exceeds the 5000-record limit");
    }
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const resourceIds = normalizedRecordIds.map(foundryConfigPublishedDraftResourceId);
    const result = await queryPostgresTenant<{
      resource_id: string;
      record_id: string | null;
      body: FoundryConfigDraftRecord;
    }>(
      this.pool,
      tenant,
      `select resource_id, metadata ->> 'recordId' as record_id, body
       from platform_resources
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and kind_id = $4
         and resource_id = any($5::text[])`,
      [
        tenant.organizationId,
        tenant.spaceId,
        namespace,
        FOUNDRY_CONFIG_PUBLISHED_DRAFT_RESOURCE_KIND,
        resourceIds
      ]
    );
    return result.rows.map((row) => ({
      ...row.body,
      recordId: row.record_id || row.resource_id.slice("foundry-config/published/".length)
    }));
  }

  async listPublishedDrafts(
    namespace: string,
    options: FoundryConfigPublishedDraftListOptions = {}
  ): Promise<FoundryConfigDraftRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedLimit(options.limit ?? 50, 50, 500);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, FOUNDRY_CONFIG_PUBLISHED_DRAFT_RESOURCE_KIND];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3", "kind_id = $4"];
    addFoundryConfigBodyFilters(where, params, options, true);
    if (options.publishedAtTo) {
      params.push(options.publishedAtTo);
      where.push(`(metadata ->> 'publishedAt')::timestamptz <= $${params.length}::timestamptz`);
    }
    const cursor = decodeFoundryConfigPublishedDraftCursor(options.cursor);
    if (cursor) {
      params.push(cursor.publishedAt, cursor.draftId, cursor.publishedVersion, cursor.recordId);
      const publishedAtIndex = params.length - 3;
      const draftIdIndex = params.length - 2;
      const publishedVersionIndex = params.length - 1;
      const recordIdIndex = params.length;
      where.push(`(
         (metadata ->> 'publishedAt')::timestamptz > $${publishedAtIndex}::timestamptz
         or ((metadata ->> 'publishedAt')::timestamptz = $${publishedAtIndex}::timestamptz and metadata ->> 'draftId' > $${draftIdIndex})
         or ((metadata ->> 'publishedAt')::timestamptz = $${publishedAtIndex}::timestamptz and metadata ->> 'draftId' = $${draftIdIndex} and metadata ->> 'publishedVersion' > $${publishedVersionIndex})
         or ((metadata ->> 'publishedAt')::timestamptz = $${publishedAtIndex}::timestamptz and metadata ->> 'draftId' = $${draftIdIndex} and metadata ->> 'publishedVersion' = $${publishedVersionIndex} and metadata ->> 'recordId' > $${recordIdIndex})
       )`);
    }
    params.push(limit);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select metadata ->> 'recordId' as record_id, body
       from platform_resources
       where ${where.join(" and ")}
       order by (metadata ->> 'publishedAt')::timestamptz asc,
                metadata ->> 'draftId' asc,
                metadata ->> 'publishedVersion' asc,
                metadata ->> 'recordId' asc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => ({
      ...(row.body as FoundryConfigDraftRecord),
      recordId: row.record_id as string
    }));
  }

  async listActionTypePublications(
    namespace: string,
    lookup: FoundryConfigActionPublicationLookup
  ): Promise<FoundryConfigDraftRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(lookup);
    const projectId = lookup.projectId || undefined;
    const params = [tenant.organizationId, tenant.spaceId, namespace, createHash("sha256").update(lookup.actionTypeId).digest()];
    if (projectId) params.push(createHash("sha256").update(projectId).digest());
    const result = await queryPostgresTenant<{ body: FoundryConfigDraftRecord; record_id: string }>(
      this.pool,
      tenant,
      `select resource.metadata ->> 'recordId' as record_id, resource.body
       from platform_foundry_config_action_publications publication
       join platform_resources resource
         on resource.organization_id = publication.organization_id and resource.space_id = publication.space_id
          and resource.namespace = publication.namespace and resource.resource_id = publication.publication_resource_id
       where publication.organization_id = $1 and publication.space_id = $2 and publication.namespace = $3
         and publication.action_type_key = $4${projectId ? " and publication.draft_project_key = $5" : ""}
         and resource.kind_id = 'platform.foundry-config.published-draft'
       order by (resource.metadata ->> 'publishedAt')::timestamptz,
                resource.metadata ->> 'draftId', resource.metadata ->> 'publishedVersion', resource.metadata ->> 'recordId'`,
      params
    );
    return result.rows
      .filter(({ body }) => !projectId || body.projectId === projectId)
      .map(({ body, record_id }) => ({ ...body, recordId: record_id }));
  }

  async listPublishedOntologyDrafts(
    namespace: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<FoundryConfigDraftRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select body
       from platform_resources
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and kind_id = $4
         and body ->> 'kind' in ('ontology_object_type', 'ontology')
       order by (metadata ->> 'publishedAt')::timestamptz asc,
                metadata ->> 'draftId' asc,
                metadata ->> 'publishedVersion' asc,
                metadata ->> 'recordId' asc`,
      [tenant.organizationId, tenant.spaceId, namespace, FOUNDRY_CONFIG_PUBLISHED_DRAFT_RESOURCE_KIND]
    );
    return result.rows.map((row) => row.body as FoundryConfigDraftRecord);
  }

  async getWorkspaceLatestPublished(
    namespace: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<Record<string, unknown> | undefined> {
    const resource = await this.resources.getResource<Record<string, unknown>>(
      namespace,
      FOUNDRY_CONFIG_WORKSPACE_RESOURCE_ID,
      tenantScope
    );
    return resource?.kindId === FOUNDRY_CONFIG_WORKSPACE_RESOURCE_KIND ? resource.body : undefined;
  }

  async listAuditEvents(
    namespace: string,
    options: FoundryConfigAuditEventListOptions = {}
  ): Promise<FoundryConfigAuditEventRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedLimit(options.limit ?? 200, 200, 500);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (options.draftId) {
      params.push(options.draftId);
      where.push(`draft_id = $${params.length}`);
    }
    params.push(limit);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select event_id, event_type, draft_id, payload, created_at
       from platform_foundry_config_audit_events
       where ${where.join(" and ")}
       order by created_at desc, event_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.reverse().map((row) => ({
      eventId: String(row.event_id),
      namespace,
      eventType: row.event_type as string,
      ...(row.draft_id ? { draftId: row.draft_id as string } : {}),
      payload: row.payload as Record<string, unknown>,
      createdAt: iso(row.created_at),
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId
    }));
  }

  async listOverlayApprovals(
    namespace: string,
    options: FoundryConfigOverlayApprovalListOptions = {}
  ): Promise<FoundryConfigOntologyOverlayApprovalRecord[]> {
    const { approvals } = await this.listOverlayApprovalsPage(namespace, options);
    return approvals;
  }

  async listOverlayApprovalsPage(
    namespace: string,
    options: FoundryConfigOverlayApprovalPageOptions = {}
  ): Promise<FoundryConfigOverlayApprovalPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedLimit(options.limit ?? 20, 20, 500);
    const values: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace
    ];
    const cursor = options.cursor;
    const cursorWhere = cursor
      ? "and (updated_at < $4::timestamptz or (updated_at = $4::timestamptz and approval_id < $5))"
      : "";
    if (cursor) {
      values.push(cursor.updatedAt, cursor.approvalId);
    }
    let digestWhere = "";
    if (options.artifactDigest) {
      values.push(options.artifactDigest);
      digestWhere = `and artifact_digest = $${values.length}`;
    }
    values.push(limit + 1);
    const limitParam = values.length;
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select approval_id, updated_at, payload, ${preciseCursorTimestampSql("updated_at")}
       from platform_foundry_config_overlay_approvals
       where organization_id = $1 and space_id = $2 and namespace = $3
       ${cursorWhere}
       ${digestWhere}
       order by updated_at desc, approval_id desc
       limit $${limitParam}`,
      values
    );
    const rows = result.rows.slice(0, limit);
    const approvals = rows.map((row) => row.payload as FoundryConfigOntologyOverlayApprovalRecord);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      approvals,
      ...(last ? { nextCursor: { updatedAt: last.cursor_timestamp ?? iso(last.updated_at), approvalId: last.approval_id as string } } : {})
    };
  }

  async getOverlayApproval(
    namespace: string,
    approvalId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<FoundryConfigOntologyOverlayApprovalRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_foundry_config_overlay_approvals
       where organization_id = $1 and space_id = $2 and namespace = $3 and approval_id = $4`,
      [tenant.organizationId, tenant.spaceId, namespace, approvalId]
    );
    return (result.rows[0]?.payload as FoundryConfigOntologyOverlayApprovalRecord | undefined) ?? null;
  }
}
