import pg from "pg";
import type {
  PlatformGlobalSearchDocument,
  PlatformGlobalSearchPersistence,
  PlatformGlobalSearchPersistenceWriteOptions,
  PlatformGlobalSearchQueryOptions,
  PlatformGlobalSearchSnapshot,
  PlatformGlobalSearchSnapshotCompactionOptions,
  PlatformGlobalSearchSnapshotWrite
} from "../../../../platform/search/platform_global_search_persistence.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { envValue } from "../../../runtime/runtime_env.js";
import { boundedLimit, writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant,
  releasePostgresTenantClient,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";

export class PostgresPlatformGlobalSearchPersistence implements PlatformGlobalSearchPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async getLatestSnapshot(namespace: string, tenantScope = {}): Promise<PlatformGlobalSearchSnapshot | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<GlobalSearchSnapshotRow>(
      this.pool,
      tenant,
      `select snapshot_id, generated_at, document_count, diagnostics
       from platform_global_search_snapshots
       where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace]
    );
    const row = result.rows[0];
    return row ? globalSearchSnapshotFromRow(row) : null;
  }

  async queryLatestDocuments(namespace: string, options: PlatformGlobalSearchQueryOptions = {}) {
    await this.ready();
    const tenant = platformTenantScope(options);
    const latest = await this.getLatestSnapshot(namespace, tenant);
    if (!latest) return { documents: [] };
    const terms = normalizeGlobalSearchTerms(options.query ?? "");
    const limit = boundedLimit(options.limit ?? 200, 200, 1000);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, latest.snapshotId];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "snapshot_id = $4"
    ];
    const pushScopedFilter = (predicate: (param: string) => string, value: unknown) => {
      params.push(value);
      const condition = predicate(`$${params.length}`);
      where.push(condition);
    };
    if (options.kind) {
      pushScopedFilter((param) => `kind = ${param}`, options.kind);
    }
    if (options.projectId) {
      pushScopedFilter((param) => `(project_id is null or project_id = ${param})`, options.projectId);
    } else if (Array.isArray(options.projectIds)) {
      const projectIds = normalizedGlobalSearchProjectIds(options.projectIds);
      if (projectIds.length) {
        pushScopedFilter((param) => `(project_id is null or project_id = any(${param}::text[]))`, projectIds);
      } else {
        where.push("project_id is null");
      }
    }
    if (options.resourceType) {
      pushScopedFilter((param) => `(resource_type is null or resource_type = ${param})`, options.resourceType);
    }
    let candidatePatternParam: string | undefined;
    for (const term of terms) {
      params.push(`%${escapePostgresLikePattern(term)}%`);
      const patternParam = `$${params.length}`;
      if (!candidatePatternParam) {
        candidatePatternParam = patternParam;
      } else {
        where.push(`search_text like ${patternParam} escape '\\'`);
      }
    }
    params.push(limit);
    const sql = terms.length
      ? `with matched_documents as materialized (
           select document_id, result_id, kind, title, context, document_text, search_text, score_base,
                  project_id, resource_id, resource_type, raw, organization_id, space_id, namespace, snapshot_id
           from platform_search_global_document_candidates_like($3, $4, ${candidatePatternParam})
         )
         select document_id, result_id, kind, title, context, document_text, search_text, score_base,
                project_id, resource_id, resource_type, raw
         from matched_documents
         where ${where.join(" and ")}
         order by score_base desc, title asc, document_id asc
         limit $${params.length}`
      : `select document_id, result_id, kind, title, context, document_text, search_text, score_base,
                project_id, resource_id, resource_type, raw
         from platform_global_search_documents
         where ${where.join(" and ")}
         order by score_base desc, title asc, document_id asc
         limit $${params.length}`;
    const result = await queryPostgresTenant<GlobalSearchDocumentRow>(
      this.pool,
      tenant,
      sql,
      params
    );
    return {
      latestSnapshotId: latest.snapshotId,
      generatedAt: latest.generatedAt,
      documents: result.rows.map(globalSearchDocumentFromRow)
    };
  }

  async replaceSnapshot(
    namespace: string,
    snapshot: PlatformGlobalSearchSnapshotWrite,
    options: PlatformGlobalSearchPersistenceWriteOptions
  ): Promise<void> {
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) {
        await client.query(statement);
      }
      const tenant = await setPostgresTenantContext(
        client,
        platformTenantScope(options.tenant)
      );
      await client.query(
        `update platform_global_search_snapshots
         set is_latest = false
         where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true`,
        [tenant.organizationId, tenant.spaceId, namespace]
      );
      await client.query(
        `insert into platform_global_search_snapshots
          (organization_id, space_id, namespace, snapshot_id, is_latest, generated_at,
           document_count, diagnostics, created_by)
         values ($1, $2, $3, $4, true, $5, $6, $7::jsonb, $8)
         on conflict (organization_id, space_id, namespace, snapshot_id)
         do update set is_latest = true,
                       generated_at = excluded.generated_at,
                       document_count = excluded.document_count,
                       diagnostics = excluded.diagnostics,
                       created_by = excluded.created_by`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          snapshot.snapshotId,
          snapshot.generatedAt,
          snapshot.documentCount,
          serializedPostgresJsonbValue(snapshot.diagnostics ?? [], { valueLabel: "Global Search diagnostics" }).json,
          options.actor ?? null
        ]
      );
      await client.query(
        `delete from platform_global_search_documents
         where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
        [tenant.organizationId, tenant.spaceId, namespace, snapshot.snapshotId]
      );
      await insertGlobalSearchDocuments(client, namespace, snapshot, tenant, {
        actor: options.actor,
        batchSize: globalSearchDocumentWriteBatchSize(options.documentBatchSize)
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

  async compactSnapshots(namespace: string, options: PlatformGlobalSearchSnapshotCompactionOptions = {}) {
    await this.ready();
    const retainedSnapshots = globalSearchRetainedSnapshots(options.retainSnapshots);
    const limit = globalSearchPruneBatchSize(options.limit);
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) {
        await client.query(statement);
      }
      const tenant = await setPostgresTenantContext(client, options);
      const latest = await client.query(
        `select snapshot_id
         from platform_global_search_snapshots
         where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true
         limit 1`,
        [tenant.organizationId, tenant.spaceId, namespace]
      );
      const latestSnapshotId = latest.rows[0]?.snapshot_id ? String(latest.rows[0].snapshot_id) : undefined;
      if (!latestSnapshotId) {
        await client.query("commit");
        return {
          retainedSnapshots,
          staleSnapshotIds: [],
          snapshotRowsDeleted: 0,
          documentRowsDeleted: 0
        };
      }
      const staleSnapshotResult = await client.query(
        `with ranked as (
           select snapshot_id,
                  row_number() over (order by generated_at desc, snapshot_id desc) as snapshot_rank
           from platform_global_search_snapshots
           where organization_id = $1
             and space_id = $2
             and namespace = $3
             and is_latest = false
             and snapshot_id <> $4
         ),
         selected as (
           select snapshot_id
           from ranked
           where snapshot_rank > $5
           order by snapshot_rank asc
           limit $6
         )
         select snapshots.snapshot_id
         from platform_global_search_snapshots snapshots
         join selected on selected.snapshot_id = snapshots.snapshot_id
         where snapshots.organization_id = $1 and snapshots.space_id = $2 and snapshots.namespace = $3
         for update of snapshots skip locked`,
        [tenant.organizationId, tenant.spaceId, namespace, latestSnapshotId, retainedSnapshots, limit]
      );
      const staleSnapshotIds = staleSnapshotResult.rows.map((row) => String(row.snapshot_id)).filter(Boolean);
      if (!staleSnapshotIds.length) {
        await client.query("commit");
        return {
          latestSnapshotId,
          retainedSnapshots,
          staleSnapshotIds: [],
          snapshotRowsDeleted: 0,
          documentRowsDeleted: 0
        };
      }
      const params = [tenant.organizationId, tenant.spaceId, namespace, staleSnapshotIds];
      const documents = await client.query(
        `delete from platform_global_search_documents
         where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = any($4::text[])`,
        params
      );
      const snapshots = await client.query(
        `delete from platform_global_search_snapshots
         where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = any($4::text[])`,
        params
      );
      await client.query("commit");
      return {
        latestSnapshotId,
        retainedSnapshots,
        staleSnapshotIds,
        snapshotRowsDeleted: snapshots.rowCount ?? 0,
        documentRowsDeleted: documents.rowCount ?? 0
      };
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }
}

async function insertGlobalSearchDocuments(
  client: pg.PoolClient,
  namespace: string,
  snapshot: PlatformGlobalSearchSnapshotWrite,
  tenant: { organizationId: string; spaceId: string },
  options: {
    actor?: string;
    batchSize: number;
  }
): Promise<void> {
  if (!snapshot.documents.length) return;
  for (const batch of serializedPostgresJsonbBatches(snapshot.documents, (document) => ({
    organization_id: tenant.organizationId,
    space_id: tenant.spaceId,
    namespace,
    snapshot_id: snapshot.snapshotId,
    document_id: document.documentId,
    result_id: document.id,
    kind: document.kind,
    title: document.title,
    context: document.context,
    document_text: document.text,
    search_text: globalSearchText(document),
    score_base: document.scoreBase,
    project_id: document.projectId ?? null,
    resource_id: document.resourceId ?? null,
    resource_type: document.resourceType ?? null,
    raw: document.raw,
    created_by: options.actor ?? null
  }), {
    maxRows: options.batchSize,
    rowLabel: (row) => row.document_id
  })) {
    await client.query(
      `insert into platform_global_search_documents
        (organization_id, space_id, namespace, snapshot_id, document_id, kind, title,
         context, document_text, search_text, score_base, project_id, resource_id, resource_type, raw, result_id, created_by)
       select rows.organization_id,
              rows.space_id,
              rows.namespace,
              rows.snapshot_id,
              rows.document_id,
              rows.kind,
              rows.title,
              rows.context,
              rows.document_text,
              rows.search_text,
              rows.score_base,
              rows.project_id,
              rows.resource_id,
              rows.resource_type,
              rows.raw,
              rows.result_id,
              rows.created_by
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         snapshot_id text,
         document_id text,
         kind text,
         title text,
         context text,
         document_text text,
         search_text text,
         score_base double precision,
         project_id text,
         resource_id text,
         resource_type text,
         raw jsonb,
         result_id text,
         created_by text
       )
       on conflict (organization_id, space_id, namespace, snapshot_id, document_id)
       do update set kind = excluded.kind,
                     title = excluded.title,
                     context = excluded.context,
                     document_text = excluded.document_text,
                     search_text = excluded.search_text,
                     score_base = excluded.score_base,
                     project_id = excluded.project_id,
                     resource_id = excluded.resource_id,
                     resource_type = excluded.resource_type,
                     raw = excluded.raw,
                     result_id = excluded.result_id,
                     created_by = excluded.created_by`,
      [batch.json]
    );
  }
}

interface GlobalSearchSnapshotRow extends pg.QueryResultRow {
  snapshot_id: string;
  generated_at: string | Date;
  document_count: number;
  diagnostics: unknown;
}

interface GlobalSearchDocumentRow extends pg.QueryResultRow {
  document_id: string;
  result_id: string;
  kind: string;
  title: string;
  context: string;
  document_text: string;
  search_text: string;
  score_base: number;
  project_id: string | null;
  resource_id: string | null;
  resource_type: string | null;
  raw: unknown;
}

function globalSearchSnapshotFromRow(row: GlobalSearchSnapshotRow): PlatformGlobalSearchSnapshot {
  const diagnostics = Array.isArray(row.diagnostics)
    ? row.diagnostics.filter((item): item is string => typeof item === "string")
    : [];
  return {
    snapshotId: row.snapshot_id,
    generatedAt: row.generated_at instanceof Date ? row.generated_at.toISOString() : String(row.generated_at),
    documentCount: Number(row.document_count ?? 0),
    ...(diagnostics.length ? { diagnostics } : {})
  };
}

function globalSearchDocumentFromRow(row: GlobalSearchDocumentRow): PlatformGlobalSearchDocument {
  return {
    documentId: row.document_id,
    id: row.result_id,
    kind: row.kind,
    title: row.title,
    context: row.context,
    text: row.document_text,
    raw: row.raw,
    scoreBase: Number(row.score_base ?? 1),
    ...(row.project_id ? { projectId: row.project_id } : {}),
    ...(row.resource_id ? { resourceId: row.resource_id } : {}),
    ...(row.resource_type ? { resourceType: row.resource_type } : {})
  };
}

function globalSearchText(document: PlatformGlobalSearchDocument): string {
  return [document.title, document.context, document.text]
    .join(" ")
    .toLowerCase();
}

function normalizeGlobalSearchTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fff]+/i)
    .map((term) => term.trim())
    .filter(Boolean);
}

function normalizedGlobalSearchProjectIds(projectIds: readonly string[]): string[] {
  return [...new Set(projectIds
    .map((projectId) => projectId.trim())
    .filter(Boolean)
  )];
}

function escapePostgresLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function globalSearchRetainedSnapshots(value: number | undefined): number {
  return boundedEnvInteger(
    value ?? envValue("PLATFORM_GLOBAL_SEARCH_RETAINED_SNAPSHOTS"),
    3,
    1,
    100
  );
}

function globalSearchPruneBatchSize(value: number | undefined): number {
  return boundedEnvInteger(
    value ?? envValue("PLATFORM_GLOBAL_SEARCH_PRUNE_BATCH_SIZE"),
    5,
    1,
    100
  );
}

function globalSearchDocumentWriteBatchSize(value: number | undefined): number {
  return boundedEnvInteger(
    value ?? envValue("PLATFORM_GLOBAL_SEARCH_DOCUMENT_BATCH_SIZE"),
    500,
    1,
    5000
  );
}

function boundedEnvInteger(
  value: string | number | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(parsed)));
}
