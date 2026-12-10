import pg from "pg";
import type { FoundryConfigPublishedDraftUpsertOperation } from "../../../../platform/foundry-config/persistence/foundry_config_persistence.js";
import {
  MARKETPLACE_CATALOG_PROJECTION_ENTRY_KINDS,
  MARKETPLACE_CATALOG_PROJECTION_MAX_ENTRIES,
  MARKETPLACE_CATALOG_PROJECTION_MAX_PAGE_SIZE,
  compareMarketplaceCatalogProjectionEntries,
  marketplaceCatalogProjectionEntriesFromPublishedDraft,
  type MarketplaceCatalogProjectionEntry,
  type MarketplaceCatalogProjectionEntryKind,
  type MarketplaceCatalogProjectionListOptions,
  type MarketplaceCatalogProjectionPage,
  type MarketplaceCatalogProjectionPersistence,
  type MarketplaceCatalogProjectionRebuildOptions
} from "../../../../platform/marketplace_catalog_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { boundedLimit, iso } from "../platform_persistence_postgres_model.js";
import { serializedPostgresJsonbBatches } from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant,
  setPostgresTenantContext,
  withPostgresTenantClient
} from "../platform_persistence_postgres_tenant.js";

export async function upsertPostgresMarketplaceCatalogProjection(
  client: pg.PoolClient,
  operation: FoundryConfigPublishedDraftUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  await lockMarketplaceCatalogProjection(client, tenant, operation.namespace);
  const entries = marketplaceCatalogProjectionEntriesFromPublishedDraft(
    operation.draft,
    operation.recordId
  );
  await client.query(
    `delete from platform_marketplace_catalog_projection
     where organization_id = $1 and space_id = $2 and namespace = $3 and source_record_id = $4`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.recordId]
  );
  await upsertMarketplaceCatalogProjectionEntries(
    client,
    tenant,
    operation.namespace,
    entries
  );
  await assertMarketplaceCatalogProjectionCapacity(client, tenant, operation.namespace);
}

export class PostgresMarketplaceCatalogProjectionPersistence implements MarketplaceCatalogProjectionPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async listCurrentEntries(
    namespace: string,
    options: MarketplaceCatalogProjectionListOptions = {}
  ): Promise<MarketplaceCatalogProjectionEntry[]> {
    const page = await this.listCurrentEntriesPage(namespace, options);
    if (page.nextCursor) {
      throw new Error(
        "Marketplace catalog projection has more rows than the unpaged read; use listCurrentEntriesPage"
      );
    }
    return page.entries;
  }

  async listCurrentEntriesPage(
    namespace: string,
    options: MarketplaceCatalogProjectionListOptions = {}
  ): Promise<MarketplaceCatalogProjectionPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedLimit(
      options.limit ?? 500,
      500,
      MARKETPLACE_CATALOG_PROJECTION_MAX_PAGE_SIZE
    );
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3"
    ];
    if (options.entryKinds?.length) {
      params.push(options.entryKinds);
      where.push(`entry_kind = any($${params.length}::text[])`);
    }
    if (options.cursor) {
      params.push(options.cursor.entryKind, options.cursor.entryId);
      where.push(`(
        entry_kind > $${params.length - 1}
        or (entry_kind = $${params.length - 1} and entry_id > $${params.length})
      )`);
    }
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select
         entry_kind, entry_id, source_record_id, source_draft_id,
         source_published_version, published_at, published_by, payload
       from platform_marketplace_catalog_projection
       where ${where.join(" and ")}
       order by entry_kind, entry_id
       limit $${params.length}`,
      params
    );
    const entries = result.rows.flatMap((row) => {
      const entryKind = row.entry_kind as MarketplaceCatalogProjectionEntryKind;
      if (!MARKETPLACE_CATALOG_PROJECTION_ENTRY_KINDS.includes(entryKind)) return [];
      return [{
        entryKind,
        entryId: String(row.entry_id),
        sourceRecordId: String(row.source_record_id),
        sourceDraftId: String(row.source_draft_id),
        ...(row.source_published_version ? { sourcePublishedVersion: String(row.source_published_version) } : {}),
        publishedAt: iso(row.published_at),
        ...(row.published_by ? { publishedBy: String(row.published_by) } : {}),
        payload: row.payload as Record<string, unknown>
      } satisfies MarketplaceCatalogProjectionEntry];
    });
    const pageEntries = entries.slice(0, limit);
    const lastEntry = pageEntries.at(-1);
    return {
      entries: pageEntries,
      ...(entries.length > limit && lastEntry
        ? { nextCursor: { entryKind: lastEntry.entryKind, entryId: lastEntry.entryId } }
        : {})
    };
  }

  async projectionReady(namespace: string, tenantScope: PlatformTenantScope = {}): Promise<boolean> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<{ ready: boolean }>(
      this.pool,
      tenant,
      `select ready
       from platform_marketplace_catalog_projection_state
       where organization_id = $1 and space_id = $2 and namespace = $3`,
      [tenant.organizationId, tenant.spaceId, namespace]
    );
    return result.rows[0]?.ready === true;
  }

  async rebuild(options: MarketplaceCatalogProjectionRebuildOptions): Promise<void> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const entries = deduplicateMarketplaceCatalogProjectionEntries(
      marketplaceCatalogProjectionEntriesFromRecords(options.records)
    );
    await withPostgresTenantClient(this.pool, tenant, async (client) => {
      await lockMarketplaceCatalogProjection(client, tenant, options.namespace);
      await client.query(
        `delete from platform_marketplace_catalog_projection
         where organization_id = $1 and space_id = $2 and namespace = $3`,
        [tenant.organizationId, tenant.spaceId, options.namespace]
      );
      await writeMarketplaceCatalogProjectionEntries(
        client,
        tenant,
        options.namespace,
        entries
      );
      await assertMarketplaceCatalogProjectionCapacity(client, tenant, options.namespace);
      await client.query(
        `insert into platform_marketplace_catalog_projection_state
          (organization_id, space_id, namespace, ready, rebuilt_at)
         values ($1, $2, $3, true, now())
         on conflict (organization_id, space_id, namespace)
         do update set ready = true, rebuilt_at = excluded.rebuilt_at`,
        [tenant.organizationId, tenant.spaceId, options.namespace]
      );
    });
  }
}

async function lockMarketplaceCatalogProjection(
  client: Pick<pg.PoolClient, "query">,
  tenant: { organizationId: string; spaceId: string },
  namespace: string
): Promise<void> {
  await client.query(
    "select pg_advisory_xact_lock(hashtext($1), hashtext($2 || ':' || $3 || ':marketplace-catalog'))",
    [tenant.organizationId, tenant.spaceId, namespace]
  );
}

async function upsertMarketplaceCatalogProjectionEntries(
  client: Pick<pg.PoolClient, "query">,
  tenant: { organizationId: string; spaceId: string },
  namespace: string,
  entries: Iterable<MarketplaceCatalogProjectionEntry>
): Promise<void> {
  const deduplicatedEntries = deduplicateMarketplaceCatalogProjectionEntries(entries);
  await writeMarketplaceCatalogProjectionEntries(client, tenant, namespace, deduplicatedEntries);
}

async function writeMarketplaceCatalogProjectionEntries(
  client: Pick<pg.PoolClient, "query">,
  tenant: { organizationId: string; spaceId: string },
  namespace: string,
  entries: Iterable<MarketplaceCatalogProjectionEntry>
): Promise<void> {
  for (const batch of serializedPostgresJsonbBatches(entries, (entry) => ({
    entry_kind: entry.entryKind,
    entry_id: entry.entryId,
    source_record_id: entry.sourceRecordId,
    source_draft_id: entry.sourceDraftId,
    source_published_version: entry.sourcePublishedVersion ?? null,
    published_at: entry.publishedAt,
    published_by: entry.publishedBy ?? null,
    payload: entry.payload
  }), { maxRows: 1000, rowLabel: (row) => `${row.entry_kind}:${row.entry_id}` })) {
    await client.query(
      `insert into platform_marketplace_catalog_projection
        (organization_id, space_id, namespace, entry_kind, entry_id,
         source_record_id, source_draft_id, source_published_version,
         published_at, published_by, payload)
       select $1, $2, $3,
              entry_kind, entry_id, source_record_id, source_draft_id,
              source_published_version, published_at::timestamptz,
              published_by, payload
         from jsonb_to_recordset($4::jsonb) as entries(
           entry_kind text,
           entry_id text,
           source_record_id text,
           source_draft_id text,
           source_published_version text,
           published_at text,
           published_by text,
           payload jsonb
         )
       on conflict (organization_id, space_id, namespace, entry_kind, entry_id)
       do update set source_record_id = excluded.source_record_id,
                     source_draft_id = excluded.source_draft_id,
                     source_published_version = excluded.source_published_version,
                     published_at = excluded.published_at,
                     published_by = excluded.published_by,
                     payload = excluded.payload
       where excluded.source_record_id = platform_marketplace_catalog_projection.source_record_id
          or (excluded.published_at,
              excluded.source_draft_id,
              coalesce(excluded.source_published_version, ''::text),
              excluded.source_record_id)
             > (platform_marketplace_catalog_projection.published_at,
                platform_marketplace_catalog_projection.source_draft_id,
                coalesce(platform_marketplace_catalog_projection.source_published_version, ''::text),
                platform_marketplace_catalog_projection.source_record_id)`,
      [
        tenant.organizationId,
        tenant.spaceId,
        namespace,
        batch.json
      ]
    );
  }
}

function* marketplaceCatalogProjectionEntriesFromRecords(
  records: MarketplaceCatalogProjectionRebuildOptions["records"]
): Generator<MarketplaceCatalogProjectionEntry> {
  for (const record of records) {
    yield* marketplaceCatalogProjectionEntriesFromPublishedDraft(record);
  }
}

function deduplicateMarketplaceCatalogProjectionEntries(
  entries: Iterable<MarketplaceCatalogProjectionEntry>
): MarketplaceCatalogProjectionEntry[] {
  const currentEntries = new Map<string, MarketplaceCatalogProjectionEntry>();
  for (const entry of entries) {
    const key = `${entry.entryKind}\u0000${entry.entryId}`;
    const existing = currentEntries.get(key);
    if (!existing || compareMarketplaceCatalogProjectionEntries(entry, existing) > 0) {
      if (!existing && currentEntries.size >= MARKETPLACE_CATALOG_PROJECTION_MAX_ENTRIES) {
        throw new Error(
          `Marketplace catalog projection rebuild exceeds the configured ${MARKETPLACE_CATALOG_PROJECTION_MAX_ENTRIES}-entry budget`
        );
      }
      currentEntries.set(key, entry);
    }
  }
  return [...currentEntries.values()];
}

/**
 * Enforce the projection's row budget inside the same transaction as the
 * publication/rebuild write.  The bounded subquery stops after the first
 * over-budget row, so the guard itself cannot turn into an unbounded count
 * scan when an older database already contains excess rows.
 */
async function assertMarketplaceCatalogProjectionCapacity(
  client: Pick<pg.PoolClient, "query">,
  tenant: { organizationId: string; spaceId: string },
  namespace: string
): Promise<void> {
  const result = await client.query<{ entry_count: string }>(
    `select count(*)::int as entry_count
     from (
       select 1
       from platform_marketplace_catalog_projection
       where organization_id = $1 and space_id = $2 and namespace = $3
       limit $4
     ) bounded_projection`,
    [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      MARKETPLACE_CATALOG_PROJECTION_MAX_ENTRIES + 1
    ]
  );
  const entryCount = Number(result.rows[0]?.entry_count ?? 0);
  if (entryCount > MARKETPLACE_CATALOG_PROJECTION_MAX_ENTRIES) {
    throw new Error(
      `Marketplace catalog projection exceeds the configured ${MARKETPLACE_CATALOG_PROJECTION_MAX_ENTRIES}-entry budget; archive or rebuild old catalog versions before publishing more Marketplace state`
    );
  }
}
