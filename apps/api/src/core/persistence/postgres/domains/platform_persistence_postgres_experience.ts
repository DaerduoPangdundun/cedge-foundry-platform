import { workshopPublishedStateSha256, workshopPublicationSha256 } from "../../../../platform/workshop_publication_identity.js";
import pg from "pg";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import type { MarketplaceInstallation } from "#shared/marketplace";
import { platformDatasetKernelMarketplaceInstallationContentDigestEntry } from "#shared/platform-dataset-kernel";
import type { WorkshopDraftRecord, WorkshopPublishedAppRecord } from "#shared/workshop";
import type {
  ControlPanelApprovalCounts,
  ControlPanelApprovalPage,
  ControlPanelApprovalPageOptions,
  ControlPanelApprovalUpsertOperation,
  ExperienceListFilters,
  MarketplaceInstallationPage,
  MarketplaceInstallationPageOptions,
  MarketplacePluginInstallationAuthorityOptions,
  MarketplaceInstallationUpsertOperation,
  PlatformExperiencePersistence,
  WorkshopDraftDeleteOperation,
  WorkshopDraftUpsertOperation,
  WorkshopPublishedAppUpsertOperation
} from "../../../../platform/experience_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { boundedLimit, iso } from "../platform_persistence_postgres_model.js";
import {
  mappedPostgresValues,
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import type { PlatformResourceUpsert } from "../../../../platform/resources/platform_resource_kernel.js";
import {
  queryPostgresTenant,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";
import {
  PostgresPlatformResourceKernelPersistence,
  registerPostgresPlatformResourceKind,
  upsertPostgresPlatformResource,
  upsertPostgresPlatformResourceRelation,
  upsertPostgresPlatformResourceRelations,
  upsertPostgresPlatformResources
} from "./platform_persistence_postgres_resource_kernel.js";
import { assertMarketplaceInstallationPayload } from "../../../../marketplace/installation/marketplace_installation_payload_budget.js";
import { summarizePostgresMarketplaceInstallationView } from "./platform_persistence_postgres_marketplace_installation_summary.js";
import { assertMarketplacePluginAuthorityLookup, marketplacePluginInstallationMatches } from "../../platform_marketplace_plugin_installation_authority.js";

export const WORKSHOP_DRAFT_RESOURCE_KIND = "platform.workshop.draft";
export const WORKSHOP_PUBLISHED_APP_RESOURCE_KIND = "platform.workshop.published-app";
export const WORKSHOP_PUBLISHED_FROM_RELATION_KIND = "platform.workshop.published-from";

type WorkshopIdentity = Pick<WorkshopDraftRecord, "projectId" | "resourceId" | "draftId">;

function workshopIdentityKey(record: WorkshopIdentity): string {
  return Buffer.from(`${record.projectId}\u001f${record.resourceId ?? ""}\u001f${record.draftId}`, "utf8").toString("base64url");
}

export function workshopDraftResourceId(record: WorkshopIdentity): string {
  return `workshop/draft/${workshopIdentityKey(record)}`;
}

export function workshopPublishedAppResourceId(record: WorkshopIdentity): string {
  return `workshop/published-app/${workshopIdentityKey(record)}`;
}

export function workshopPublishedFromRelationId(record: WorkshopIdentity): string {
  return `workshop/published-from/${workshopIdentityKey(record)}`;
}

export async function upsertPostgresMarketplaceInstallation(
  client: pg.PoolClient,
  operation: MarketplaceInstallationUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const installation = operation.installation;
  assertMarketplaceInstallationPayload(installation);
  await client.query(
    `insert into platform_marketplace_installations
      (organization_id, space_id, namespace, installation_id, product_id, product_name, version,
       project_id, project_name, status, installed_at, installed_by, payload, content_digest_entry)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12, $13::jsonb, $14)
     on conflict (organization_id, space_id, namespace, installation_id)
     do update set product_id = excluded.product_id,
                   product_name = excluded.product_name,
                   version = excluded.version,
                   project_id = excluded.project_id,
                   project_name = excluded.project_name,
                   status = excluded.status,
                   installed_at = excluded.installed_at,
                   installed_by = excluded.installed_by,
                   payload = excluded.payload,
                   content_digest_entry = excluded.content_digest_entry`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      installation.installationId,
      installation.productId,
      installation.productName,
      installation.version,
      installation.projectId,
      installation.projectName,
      installation.status,
      installation.installedAt,
      installation.installedBy,
      serializedPostgresJsonbValue(installation, { valueLabel: "Marketplace installation" }).json,
      platformDatasetKernelMarketplaceInstallationContentDigestEntry(installation)
    ]
  );
}

export async function upsertPostgresMarketplaceInstallations(
  client: pg.PoolClient,
  operations: MarketplaceInstallationUpsertOperation[]
): Promise<void> {
  for (const group of experienceOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
    const tenant = platformTenantScope(operation);
    const installation = operation.installation;
    assertMarketplaceInstallationPayload(installation);
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      installation_id: installation.installationId,
      product_id: installation.productId,
      product_name: installation.productName,
      version: installation.version,
      project_id: installation.projectId,
      project_name: installation.projectName,
      status: installation.status,
      installed_at: installation.installedAt,
      installed_by: installation.installedBy,
      payload: installation,
      content_digest_entry: platformDatasetKernelMarketplaceInstallationContentDigestEntry(installation)
    };
    }, { rowLabel: (row) => row.installation_id })) {
      await client.query(
      `insert into platform_marketplace_installations
        (organization_id, space_id, namespace, installation_id, product_id, product_name, version,
         project_id, project_name, status, installed_at, installed_by, payload, content_digest_entry)
       select rows.organization_id, rows.space_id, rows.namespace, rows.installation_id, rows.product_id,
              rows.product_name, rows.version, rows.project_id, rows.project_name, rows.status,
              rows.installed_at::timestamptz, rows.installed_by, rows.payload, rows.content_digest_entry
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         installation_id text,
         product_id text,
         product_name text,
         version text,
         project_id text,
         project_name text,
         status text,
         installed_at text,
         installed_by text,
         payload jsonb,
         content_digest_entry text
       )
       on conflict (organization_id, space_id, namespace, installation_id)
       do update set product_id = excluded.product_id,
                     product_name = excluded.product_name,
                     version = excluded.version,
                     project_id = excluded.project_id,
                     project_name = excluded.project_name,
                     status = excluded.status,
                     installed_at = excluded.installed_at,
                     installed_by = excluded.installed_by,
                     payload = excluded.payload,
                     content_digest_entry = excluded.content_digest_entry`,
        [batch.json]
      );
    }
  }
}

export async function upsertPostgresWorkshopDraft(
  client: pg.PoolClient,
  operation: WorkshopDraftUpsertOperation
): Promise<void> {
  await registerWorkshopDraftResourceKind(client, operation);
  await upsertPostgresPlatformResource(client, workshopDraftResourceInput(operation));
}

export async function deletePostgresWorkshopDraft(
  client: pg.PoolClient,
  operation: WorkshopDraftDeleteOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  await client.query(
    `delete from platform_resources
      where organization_id = $1
        and space_id = $2
        and namespace = $3
        and resource_id = $4
        and kind_id = $5
        and project_id = $6`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      workshopDraftResourceId({
        projectId: operation.projectId,
        resourceId: operation.resourceId,
        draftId: operation.draftId
      }),
      WORKSHOP_DRAFT_RESOURCE_KIND,
      operation.projectId
    ]
  );
}

export async function upsertPostgresWorkshopDrafts(
  client: pg.PoolClient,
  operations: WorkshopDraftUpsertOperation[]
): Promise<void> {
  for (const group of workshopDraftOperationGroups(operations)) {
    const newest = group.reduce((current, operation) => (
      operation.draft.updatedAt > current.draft.updatedAt ? operation : current
    ));
    await registerWorkshopDraftResourceKind(client, newest);
    await upsertPostgresPlatformResources(client, mappedPostgresValues(group, workshopDraftResourceInput));
  }
}

async function assertWorkshopPublicationDraft(client: pg.PoolClient, operation: WorkshopPublishedAppUpsertOperation): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  // All publication writers serialize on the exact tenant/project/resource identity,
  // including first publication where no row exists to lock yet.
  const publicationLock = `workshop-publication:${workshopPublicationSha256([tenant.organizationId, tenant.spaceId, operation.namespace, workshopPublishedAppResourceId(operation.app)])}`;
  await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [publicationLock]);
  if (operation.expectedPublishedVersion !== undefined || operation.expectedPublishedStateSha256 !== undefined) {
    const current = await client.query<{ body: WorkshopPublishedAppRecord }>(
      `select body from platform_resources where organization_id=$1 and space_id=$2 and namespace=$3 and resource_id=$4 and kind_id=$5 and project_id=$6 for update`,
      [tenant.organizationId, tenant.spaceId, operation.namespace, workshopPublishedAppResourceId(operation.app), WORKSHOP_PUBLISHED_APP_RESOURCE_KIND, operation.app.projectId]);
    if (operation.expectedPublishedVersion !== undefined && (!Number.isSafeInteger(operation.expectedPublishedVersion) || operation.expectedPublishedVersion < 0 || (current.rows[0]?.body.version ?? 0) !== operation.expectedPublishedVersion)) throw new PlatformPersistenceConflictError();
    if (operation.expectedPublishedStateSha256 !== undefined && (current.rows[0]?.body ? workshopPublishedStateSha256(current.rows[0].body) : null) !== operation.expectedPublishedStateSha256) throw new PlatformPersistenceConflictError();
  }
  if (!operation.expectedDraft) return;
  const result = await client.query<{ body: WorkshopDraftRecord }>(
    `select body from platform_resources where organization_id=$1 and space_id=$2 and namespace=$3 and resource_id=$4 and kind_id=$5 and project_id=$6 for update`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, workshopDraftResourceId(operation.app), WORKSHOP_DRAFT_RESOURCE_KIND, operation.app.projectId]);
  const draft = result.rows[0]?.body;
  if (!draft || draft.draftId !== operation.app.draftId || draft.projectId !== operation.app.projectId || draft.resourceId !== operation.app.resourceId || draft.resourceType !== operation.app.resourceType
    || draft.version !== operation.expectedDraft.version || workshopPublicationSha256(draft.payload) !== operation.expectedDraft.payloadSha256) throw new PlatformPersistenceConflictError();
}

export async function upsertPostgresWorkshopPublishedApp(
  client: pg.PoolClient,
  operation: WorkshopPublishedAppUpsertOperation
): Promise<void> {
  await assertWorkshopPublicationDraft(client, operation);
  await registerWorkshopPublishedAppResourceKind(client, operation);
  await upsertPostgresPlatformResource(client, workshopPublishedAppResourceInput(operation));
  await upsertPostgresPlatformResourceRelation(client, workshopPublishedFromRelationInput(operation));
}

export async function upsertPostgresWorkshopPublishedApps(
  client: pg.PoolClient,
  operations: WorkshopPublishedAppUpsertOperation[]
): Promise<void> {
  for (const operation of operations) await assertWorkshopPublicationDraft(client, operation);
  for (const group of workshopPublishedAppOperationGroups(operations)) {
    const newest = group.reduce((current, operation) => (
      workshopPublishedChangedAt(operation.app) > workshopPublishedChangedAt(current.app) ? operation : current
    ));
    await registerWorkshopPublishedAppResourceKind(client, newest);
    await upsertPostgresPlatformResources(client, mappedPostgresValues(group, workshopPublishedAppResourceInput));
    await upsertPostgresPlatformResourceRelations(client, mappedPostgresValues(group, workshopPublishedFromRelationInput));
  }
}

async function registerWorkshopDraftResourceKind(
  client: pg.PoolClient,
  operation: WorkshopDraftUpsertOperation
): Promise<void> {
  await registerPostgresPlatformResourceKind(client, {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    kindId: WORKSHOP_DRAFT_RESOURCE_KIND,
    displayName: "Workshop draft",
    description: "Versioned project-scoped Workshop application draft.",
    scope: "project",
    lifecycle: "versioned",
    currentSchemaVersion: 1,
    jsonSchema: {
      type: "object",
      required: ["draftId", "appId", "projectId", "title", "purpose", "payload", "createdAt", "updatedAt", "savedBy", "version"]
    },
    metadata: { owner: "workshop" },
    updatedAt: operation.draft.updatedAt
  });
}

async function registerWorkshopPublishedAppResourceKind(
  client: pg.PoolClient,
  operation: WorkshopPublishedAppUpsertOperation
): Promise<void> {
  await registerPostgresPlatformResourceKind(client, {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    kindId: WORKSHOP_PUBLISHED_APP_RESOURCE_KIND,
    displayName: "Published Workshop app",
    description: "Versioned published Workshop application with stable release history.",
    scope: "project",
    lifecycle: "versioned",
    currentSchemaVersion: 1,
    jsonSchema: {
      type: "object",
      required: ["draftId", "appId", "projectId", "title", "purpose", "payload", "publishedAt", "publishedBy", "draftVersion", "version"]
    },
    metadata: { owner: "workshop" },
    updatedAt: workshopPublishedChangedAt(operation.app)
  });
}

function workshopDraftResourceInput(
  operation: WorkshopDraftUpsertOperation
): PlatformResourceUpsert<WorkshopDraftRecord> {
  const draft = operation.draft;
  return {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    resourceId: workshopDraftResourceId(draft),
    kindId: WORKSHOP_DRAFT_RESOURCE_KIND,
    projectId: draft.projectId,
    name: draft.title,
    status: "draft",
    schemaVersion: 1,
    body: draft,
    metadata: {
      draftId: draft.draftId,
      appId: draft.appId,
      resourceId: draft.resourceId ?? "",
      ...(draft.resourceType ? { resourceType: draft.resourceType } : {}),
      version: draft.version,
      purpose: draft.purpose
    },
    changedAt: draft.updatedAt,
    changedBy: draft.savedBy,
    changeKind: "updated"
  };
}

function workshopPublishedChangedAt(app: WorkshopPublishedAppRecord): string {
  return app.auditTrail?.at(-1)?.at ?? app.sharePolicy?.updatedAt ?? app.publishedAt;
}

function workshopPublishedChangedBy(app: WorkshopPublishedAppRecord): string {
  return app.auditTrail?.at(-1)?.actor ?? app.sharePolicy?.updatedBy ?? app.publishedBy;
}

function workshopPublishedAppResourceInput(
  operation: WorkshopPublishedAppUpsertOperation
): PlatformResourceUpsert<WorkshopPublishedAppRecord> {
  const app = operation.app;
  return {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    resourceId: workshopPublishedAppResourceId(app),
    kindId: WORKSHOP_PUBLISHED_APP_RESOURCE_KIND,
    projectId: app.projectId,
    name: app.title,
    status: "active",
    schemaVersion: 1,
    body: app,
    metadata: {
      draftId: app.draftId,
      appId: app.appId,
      resourceId: app.resourceId ?? "",
      ...(app.resourceType ? { resourceType: app.resourceType } : {}),
      version: app.version,
      draftVersion: app.draftVersion,
      publishedAt: app.publishedAt,
      purpose: app.purpose
    },
    changedAt: workshopPublishedChangedAt(app),
    changedBy: workshopPublishedChangedBy(app),
    changeKind: "updated"
  };
}

function workshopPublishedFromRelationInput(operation: WorkshopPublishedAppUpsertOperation) {
  const app = operation.app;
  return {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    relationId: workshopPublishedFromRelationId(app),
    relationKind: WORKSHOP_PUBLISHED_FROM_RELATION_KIND,
    sourceResourceId: workshopPublishedAppResourceId(app),
    targetResourceId: workshopDraftResourceId(app),
    metadata: {
      draftId: app.draftId,
      draftVersion: app.draftVersion,
      publishedVersion: app.version
    },
    createdAt: app.publishedAt,
    createdBy: app.publishedBy
  };
}

function workshopDraftOperationGroups(
  operations: WorkshopDraftUpsertOperation[]
): WorkshopDraftUpsertOperation[][] {
  return workshopOperationGroups(operations);
}

function workshopPublishedAppOperationGroups(
  operations: WorkshopPublishedAppUpsertOperation[]
): WorkshopPublishedAppUpsertOperation[][] {
  return workshopOperationGroups(operations);
}

function workshopOperationGroups<T extends PlatformTenantScope & { namespace: string }>(operations: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    const key = `${tenant.organizationId}\u0000${tenant.spaceId}\u0000${operation.namespace}`;
    const group = groups.get(key) ?? [];
    group.push(operation);
    groups.set(key, group);
  }
  return [...groups.values()];
}

function workshopBodyFilters(
  draftId: string | undefined,
  filters: ExperienceListFilters
): Record<string, unknown> {
  return {
    ...(draftId ? { draftId } : {}),
    ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
    ...(filters.resourceType ? { resourceType: filters.resourceType } : {})
  };
}

export async function upsertPostgresControlPanelApproval(
  client: pg.PoolClient,
  operation: ControlPanelApprovalUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const approval = operation.approval;
  if (operation.expected?.updatedAt || operation.expected?.status) {
    const result = await client.query(
      `update platform_control_panel_approvals
       set module_id = $5,
           title = $6,
           status = $7,
           payload = $8::jsonb,
           created_at = $9::timestamptz,
           updated_at = $10::timestamptz,
           requested_by = $11,
           reviewed_by = $12
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and approval_id = $4
         and ($13::timestamptz is null or updated_at = $13::timestamptz)
         and ($14::text is null or status = $14)`,
      [
        tenant.organizationId,
        tenant.spaceId,
        operation.namespace,
        approval.approvalId,
        approval.moduleId,
        approval.title,
        approval.status,
        serializedPostgresJsonbValue(approval, { valueLabel: "Control Panel approval" }).json,
        approval.createdAt,
        approval.updatedAt,
        approval.requestedBy ?? null,
        approval.reviewedBy ?? null,
        operation.expected.updatedAt ?? null,
        operation.expected.status ?? null
      ]
    );
    if (result.rowCount !== 1) {
      throw new PlatformPersistenceConflictError();
    }
    return;
  }
  await client.query(
    `insert into platform_control_panel_approvals
      (organization_id, space_id, namespace, approval_id, module_id, title, status, payload,
       created_at, updated_at, requested_by, reviewed_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::timestamptz, $10::timestamptz, $11, $12)
     on conflict (organization_id, space_id, namespace, approval_id)
     do update set module_id = excluded.module_id,
                   title = excluded.title,
                   status = excluded.status,
                   payload = excluded.payload,
                   created_at = excluded.created_at,
                   updated_at = excluded.updated_at,
                   requested_by = excluded.requested_by,
                   reviewed_by = excluded.reviewed_by`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      approval.approvalId,
      approval.moduleId,
      approval.title,
      approval.status,
      serializedPostgresJsonbValue(approval, { valueLabel: "Control Panel approval" }).json,
      approval.createdAt,
      approval.updatedAt,
      approval.requestedBy ?? null,
      approval.reviewedBy ?? null
    ]
  );
}

function experienceOperationTenantGroups<T extends PlatformTenantScope>(operations: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    const key = `${tenant.organizationId}\u0000${tenant.spaceId}`;
    const group = groups.get(key) ?? [];
    group.push(operation);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export class PostgresPlatformExperiencePersistence implements PlatformExperiencePersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;

  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }

  async getMarketplacePluginInstallationAuthority(namespace: string, options: MarketplacePluginInstallationAuthorityOptions): Promise<MarketplaceInstallation | null> {
    assertMarketplacePluginAuthorityLookup(namespace, options);
    await this.ready();
    const params: unknown[] = [options.organizationId, options.spaceId, namespace, options.projectId, options.pluginId, options.module, options.exportName ?? null];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3", "project_id = $4", "status = 'installed'",
      "payload #>> '{activation,runtime,status}' = 'active'", "payload #>> '{activation,runtime,plugin,pluginId}' = $5",
      "payload #>> '{activation,runtime,plugin,module}' = $6", "(payload #>> '{activation,runtime,plugin,exportName}') is not distinct from $7::text"];
    for (const key of ["moduleSha256", "descriptorVersion"] as const) {
      if (options[key] !== undefined) where.push(`payload #>> '{activation,runtime,plugin,${key}}' = $${params.push(options[key])}`);
    }
    const result = await queryPostgresTenant(this.pool, options,
      `select payload from platform_marketplace_installations where ${where.join(" and ")} order by installed_at desc, installation_id desc limit 1`, params);
    const installation = result.rows[0]?.payload as MarketplaceInstallation | undefined;
    return installation && marketplacePluginInstallationMatches(installation, options) ? installation : null;
  }

  async listMarketplaceInstallations(
    namespace: string,
    limit = 500,
    filters: ExperienceListFilters = {}
  ): Promise<MarketplaceInstallation[]> {
    await this.ready();
    return this.listProjectPayloads<MarketplaceInstallation>(
      "platform_marketplace_installations",
      namespace,
      "installed_at desc, installation_id desc",
      boundedLimit(limit, 100, 500),
      filters
    );
  }

  async listMarketplaceInstallationsPage(
    namespace: string,
    options: MarketplaceInstallationPageOptions = {}
  ): Promise<MarketplaceInstallationPage> {
    await this.ready();
    const limit = boundedLimit(options.limit ?? 500, 1, 500);
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const exactInstallationLookup = Boolean(
      options.installationId
      && !options.status
      && !options.statuses?.length
      && !options.productId
      && !options.foundryProductOnly
      && !options.foundryProductReportDueAt
      && !options.cursor
    );
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (!exactInstallationLookup) this.addProjectFilters(where, params, options);
    if (options.status) {
      const statusParam = params.push(options.status);
      where.push(`status = $${statusParam}`);
    }
    if (options.statuses?.length) {
      const statusesParam = params.push([...new Set(options.statuses)]);
      where.push(`status = any($${statusesParam}::text[])`);
    }
    if (options.productId) {
      const productIdParam = params.push(options.productId);
      where.push(`product_id = $${productIdParam}`);
    }
    if (options.installationId) {
      const installationIdParam = params.push(options.installationId);
      where.push(`installation_id = $${installationIdParam}`);
    }
    if (options.foundryProductOnly) {
      where.push("payload ? 'foundryProduct'");
    }
    if (options.foundryProductReportDueAt) {
      const dueAtParam = params.push(options.foundryProductReportDueAt);
      where.push(`(
        payload #>> '{foundryProduct,deliveryMode}' = 'managed'
        and (
          payload #> '{foundryProduct,reporting}' is null
          or payload #>> '{foundryProduct,reporting,status}' = 'pending'
          or (
            payload #>> '{foundryProduct,reporting,status}' = 'retrying'
            and (
              payload #>> '{foundryProduct,reporting,nextAttemptAt}' is null
              or (payload #>> '{foundryProduct,reporting,nextAttemptAt}')::timestamptz <= $${dueAtParam}::timestamptz
            )
          )
          or (
            payload #>> '{foundryProduct,reporting,status}' = 'reporting'
            and (
              payload #>> '{foundryProduct,reporting,leaseUntil}' is null
              or (payload #>> '{foundryProduct,reporting,leaseUntil}')::timestamptz <= $${dueAtParam}::timestamptz
            )
          )
        )
      )`);
    }
    if (options.cursor) {
      const installedAtParam = params.push(options.cursor.installedAt);
      const installationIdParam = params.push(options.cursor.installationId);
      where.push(`(
        installed_at < $${installedAtParam}::timestamptz
        or (installed_at = $${installedAtParam}::timestamptz and installation_id < $${installationIdParam})
      )`);
    }
    params.push(limit + 1);
    const orderBy = exactInstallationLookup
      ? "order by organization_id, space_id, namespace, installation_id"
      : "order by installed_at desc, installation_id desc";
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, installed_at, installation_id
       from platform_marketplace_installations
       where ${where.join(" and ")}
       ${orderBy}
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      installations: rows.map((row) => row.payload as MarketplaceInstallation),
      ...(last ? {
        nextCursor: {
          installedAt: iso(last.installed_at),
          installationId: String(last.installation_id)
        }
      } : {})
    };
  }

  async summarizeMarketplaceInstallationView(
    namespace: string,
    filters: ExperienceListFilters,
    pending: MarketplaceInstallation[]
  ) {
    await this.ready();
    return summarizePostgresMarketplaceInstallationView({
      pool: this.pool,
      namespace,
      filters,
      pending
    });
  }

  async getWorkshopDraft(namespace: string, draftId: string, filters: ExperienceListFilters = {}): Promise<WorkshopDraftRecord | null> {
    const page = await this.resources.listResources<WorkshopDraftRecord>({
      ...platformTenantScope(filters),
      namespace,
      kindId: WORKSHOP_DRAFT_RESOURCE_KIND,
      ...(filters.projectId ? { projectId: filters.projectId } : {}),
      status: "draft",
      bodyContains: workshopBodyFilters(draftId, filters),
      limit: 1
    });
    return page.resources[0]?.body ?? null;
  }

  async listWorkshopDrafts(namespace: string, limit = 500, filters: ExperienceListFilters = {}): Promise<WorkshopDraftRecord[]> {
    const page = await this.resources.listResources<WorkshopDraftRecord>({
      ...platformTenantScope(filters),
      namespace,
      kindId: WORKSHOP_DRAFT_RESOURCE_KIND,
      ...(filters.projectId ? { projectId: filters.projectId } : {}),
      status: "draft",
      bodyContains: workshopBodyFilters(undefined, filters),
      limit: boundedLimit(limit, 100, 500)
    });
    return page.resources.map((resource) => resource.body);
  }

  async getWorkshopPublishedApp(namespace: string, draftId: string, filters: ExperienceListFilters = {}): Promise<WorkshopPublishedAppRecord | null> {
    const page = await this.resources.listResources<WorkshopPublishedAppRecord>({
      ...platformTenantScope(filters),
      namespace,
      kindId: WORKSHOP_PUBLISHED_APP_RESOURCE_KIND,
      ...(filters.projectId ? { projectId: filters.projectId } : {}),
      status: "active",
      bodyContains: workshopBodyFilters(draftId, filters),
      limit: 1
    });
    return page.resources[0]?.body ?? null;
  }

  async listWorkshopPublishedApps(namespace: string, limit = 500, filters: ExperienceListFilters = {}): Promise<WorkshopPublishedAppRecord[]> {
    const page = await this.resources.listResources<WorkshopPublishedAppRecord>({
      ...platformTenantScope(filters),
      namespace,
      kindId: WORKSHOP_PUBLISHED_APP_RESOURCE_KIND,
      ...(filters.projectId ? { projectId: filters.projectId } : {}),
      status: "active",
      bodyContains: workshopBodyFilters(undefined, filters),
      limit: boundedLimit(limit, 100, 500)
    });
    return page.resources.map((resource) => resource.body);
  }

  async getControlPanelApproval(
    namespace: string,
    approvalId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<ControlPanelApprovalRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_control_panel_approvals
       where organization_id = $1 and space_id = $2 and namespace = $3 and approval_id = $4`,
      [tenant.organizationId, tenant.spaceId, namespace, approvalId]
    );
    return (result.rows[0]?.payload as ControlPanelApprovalRecord | undefined) ?? null;
  }

  async listControlPanelApprovalPage(
    namespace: string,
    options: ControlPanelApprovalPageOptions = {}
  ): Promise<ControlPanelApprovalPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedLimit(options.limit ?? 100, 100, 500);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (options.status) {
      params.push(options.status);
      where.push(`status = $${params.length}`);
    }
    if (options.moduleId) {
      params.push(options.moduleId);
      where.push(`module_id = $${params.length}`);
    }
    if (options.projectId) {
      params.push(options.projectId);
      where.push(`payload -> 'payload' ->> 'projectId' = $${params.length}`);
    }
    if (options.cursor) {
      const createdAtParam = params.push(options.cursor.createdAt);
      const approvalIdParam = params.push(options.cursor.approvalId);
      where.push(`(created_at, approval_id) < ($${createdAtParam}::timestamptz, $${approvalIdParam})`);
    }
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, created_at, approval_id
       from platform_control_panel_approvals
       where ${where.join(" and ")}
       order by created_at desc, approval_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      approvals: rows.map((row) => row.payload as ControlPanelApprovalRecord),
      ...(last ? {
        nextCursor: {
          createdAt: iso(last.created_at),
          approvalId: String(last.approval_id)
        }
      } : {})
    };
  }

  async countControlPanelApprovals(
    namespace: string,
    filters: Pick<ControlPanelApprovalPageOptions, "projectId" | "moduleId" | "organizationId" | "spaceId"> = {}
  ): Promise<ControlPanelApprovalCounts> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (filters.moduleId) {
      params.push(filters.moduleId);
      where.push(`module_id = $${params.length}`);
    }
    if (filters.projectId) {
      params.push(filters.projectId);
      where.push(`payload -> 'payload' ->> 'projectId' = $${params.length}`);
    }
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select status, count(*)::int as count
       from platform_control_panel_approvals
       where ${where.join(" and ")}
       group by status`,
      params
    );
    const counts: ControlPanelApprovalCounts = { pending: 0, approved: 0, rejected: 0, total: 0 };
    for (const row of result.rows) {
      const status = String(row.status);
      if (status !== "pending" && status !== "approved" && status !== "rejected") continue;
      const count = Number(row.count);
      counts[status] = count;
      counts.total += count;
    }
    return counts;
  }

  private async getProjectPayload<T>(
    table: string,
    idColumn: string,
    namespace: string,
    id: string,
    filters: ExperienceListFilters
  ): Promise<T | null> {
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, id];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3", `${idColumn} = $4`];
    this.addProjectFilters(where, params, filters);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload from ${table} where ${where.join(" and ")} limit 1`,
      params
    );
    return (result.rows[0]?.payload as T | undefined) ?? null;
  }

  private async listProjectPayloads<T>(
    table: string,
    namespace: string,
    orderBy: string,
    limit: number,
    filters: ExperienceListFilters
  ): Promise<T[]> {
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    this.addProjectFilters(where, params, filters);
    params.push(limit);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from ${table}
       where ${where.join(" and ")}
       order by ${orderBy}
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as T);
  }

  private addProjectFilters(where: string[], params: unknown[], filters: ExperienceListFilters): void {
    if (filters.projectId) {
      params.push(filters.projectId);
      where.push(`project_id = $${params.length}`);
    }
    if (filters.resourceId) {
      params.push(filters.resourceId);
      where.push(`resource_id = $${params.length}`);
    }
    if (filters.resourceType) {
      params.push(filters.resourceType);
      where.push(`resource_type = $${params.length}`);
    }
  }
}
