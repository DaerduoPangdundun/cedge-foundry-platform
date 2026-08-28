import pg from "pg";
import {
  createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator,
  createPlatformDatasetKernelMarketplaceInstallationDigestAccumulatorFromContentDigest,
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  platformDatasetKernelDatasetRefFromMarketplaceInstallations,
  platformDatasetKernelMarketplaceInstallationContentDigestEntry,
  platformDatasetKernelPrimitiveRecordId
} from "#shared/platform-dataset-kernel";
import type { MarketplaceInstallation } from "#shared/marketplace";
import type {
  ExperienceListFilters
} from "../../../../platform/experience_persistence.js";
import type { PlatformDatasetKernelMarketplaceInstallationViewSummary } from "#shared/platform-dataset-kernel";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { withPostgresTenantClient } from "../platform_persistence_postgres_tenant.js";

export const POSTGRES_MARKETPLACE_INSTALLATION_SUMMARY_PAGE_SIZE = 1_024;

type MarketplaceInstallationViewSummary = PlatformDatasetKernelMarketplaceInstallationViewSummary;

interface MarketplaceInstallationDigestRow extends pg.QueryResultRow {
  installation_id: string;
  installed_at: Date | string;
  content_digest_entry: string | null;
  payload: MarketplaceInstallation | null;
}

interface MarketplaceInstallationCursor {
  installedAt: string;
  installationId: string;
}

export async function summarizePostgresMarketplaceInstallationView(options: {
  pool: pg.Pool;
  namespace: string;
  filters: ExperienceListFilters;
  pending: MarketplaceInstallation[];
}): Promise<MarketplaceInstallationViewSummary> {
  const tenant = platformTenantScope(options.filters);
  return withPostgresTenantClient(options.pool, tenant, async (client) => {
    let transactionStarted = false;
    try {
      await client.query("begin transaction isolation level repeatable read read only");
      transactionStarted = true;
      const summary = await summarizeMarketplaceInstallationPages(client, options);
      await client.query("commit");
      transactionStarted = false;
      return summary;
    } catch (error) {
      if (transactionStarted) {
        try {
          await client.query("rollback");
        } catch {
          // Preserve the summary failure; connection cleanup discards unusable clients.
        }
      }
      throw error;
    }
  });
}

async function summarizeMarketplaceInstallationPages(
  client: pg.PoolClient,
  options: {
    namespace: string;
    filters: ExperienceListFilters;
    pending: MarketplaceInstallation[];
  }
): Promise<MarketplaceInstallationViewSummary> {
  const pending = new Map(options.pending.map((installation) => [installation.installationId, installation]));
  const incremental = await summarizeFromCurrentActiveView(client, options, pending);
  if (incremental) return incremental;

  const accumulator = createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator();
  let cursor: MarketplaceInstallationCursor | undefined;
  while (true) {
    const rows = await readMarketplaceInstallationDigestPage(client, options, cursor);
    for (const row of rows) {
      if (!pending.has(row.installation_id)) accumulator.addEntry(marketplaceInstallationDigestEntry(row));
    }
    if (rows.length < POSTGRES_MARKETPLACE_INSTALLATION_SUMMARY_PAGE_SIZE) break;
    const last = rows.at(-1)!;
    const nextCursor = {
      installedAt: new Date(last.installed_at).toISOString(),
      installationId: last.installation_id
    };
    if (cursor?.installedAt === nextCursor.installedAt && cursor.installationId === nextCursor.installationId) {
      throw new Error("PostgreSQL Marketplace installation summary cursor did not advance");
    }
    cursor = nextCursor;
  }
  for (const installation of pending.values()) accumulator.add(installation);
  return {
    rowCount: accumulator.count,
    contentDigest: accumulator.contentDigest()
  };
}

async function summarizeFromCurrentActiveView(
  client: pg.PoolClient,
  options: {
    namespace: string;
    filters: ExperienceListFilters;
    pending: MarketplaceInstallation[];
  },
  pending: Map<string, MarketplaceInstallation>
): Promise<MarketplaceInstallationViewSummary | null> {
  const contentDigest = await readCurrentMarketplaceInstallationContentDigest(client, options);
  if (!contentDigest) return null;
  const accumulator = createPlatformDatasetKernelMarketplaceInstallationDigestAccumulatorFromContentDigest(contentDigest);
  if (!accumulator) return null;
  const persisted = await readPendingMarketplaceInstallationDigestEntries(client, options, [...pending.keys()]);
  for (const row of persisted) accumulator.removeEntry(marketplaceInstallationDigestEntry(row));
  for (const installation of pending.values()) accumulator.add(installation);
  return { rowCount: accumulator.count, contentDigest: accumulator.contentDigest() };
}

async function readCurrentMarketplaceInstallationContentDigest(
  client: pg.PoolClient,
  options: { namespace: string; filters: ExperienceListFilters }
): Promise<string | null> {
  const tenant = platformTenantScope(options.filters);
  const dataset = platformDatasetKernelDatasetRefFromMarketplaceInstallations({
    projectId: options.filters.projectId
  });
  const primitiveId = platformDatasetKernelPrimitiveRecordId("active_view", {
    dataset,
    viewId: "marketplace-installations:active-view"
  });
  const result = await client.query<{ content_digest: string | null }>(
    `select payload ->> 'contentDigest' as content_digest
     from platform_dataset_kernel_primitives
     where organization_id = $1 and space_id = $2 and namespace = $3
       and primitive_type = $4 and primitive_id = $5
     limit 1`,
    [
      tenant.organizationId,
      tenant.spaceId,
      options.namespace,
      PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view,
      primitiveId
    ]
  );
  return result.rows[0]?.content_digest ?? null;
}

async function readPendingMarketplaceInstallationDigestEntries(
  client: pg.PoolClient,
  options: { namespace: string; filters: ExperienceListFilters },
  installationIds: string[]
): Promise<MarketplaceInstallationDigestRow[]> {
  if (!installationIds.length) return [];
  const { where, params } = marketplaceInstallationWhere(options);
  params.push(installationIds);
  where.push(`installation_id = any($${params.length}::text[])`);
  const result = await client.query<MarketplaceInstallationDigestRow>(
    `select installation_id, installed_at, content_digest_entry,
            case when content_digest_entry is null then payload else null end as payload
     from platform_marketplace_installations
     where ${where.join(" and ")}`,
    params
  );
  return result.rows;
}

async function readMarketplaceInstallationDigestPage(
  client: pg.PoolClient,
  options: { namespace: string; filters: ExperienceListFilters },
  cursor?: MarketplaceInstallationCursor
): Promise<MarketplaceInstallationDigestRow[]> {
  const { where, params } = marketplaceInstallationWhere(options);
  if (cursor) {
    params.push(cursor.installedAt, cursor.installationId);
    where.push(`(
      installed_at < $${params.length - 1}::timestamptz
      or (installed_at = $${params.length - 1}::timestamptz and installation_id < $${params.length})
    )`);
  }
  params.push(POSTGRES_MARKETPLACE_INSTALLATION_SUMMARY_PAGE_SIZE);
  const result = await client.query<MarketplaceInstallationDigestRow>(
    `select installation_id, installed_at, content_digest_entry,
            case when content_digest_entry is null then payload else null end as payload
     from platform_marketplace_installations
     where ${where.join(" and ")}
     order by installed_at desc, installation_id desc
     limit $${params.length}`,
    params
  );
  return result.rows;
}

function marketplaceInstallationWhere(options: {
  namespace: string;
  filters: ExperienceListFilters;
}): { where: string[]; params: unknown[] } {
  const tenant = platformTenantScope(options.filters);
  const params: unknown[] = [tenant.organizationId, tenant.spaceId, options.namespace];
  const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
  if (options.filters.projectId) {
    params.push(options.filters.projectId);
    where.push(`project_id = $${params.length}`);
  }
  return { where, params };
}

function marketplaceInstallationDigestEntry(row: MarketplaceInstallationDigestRow): string {
  if (row.content_digest_entry) return row.content_digest_entry;
  if (row.payload) return platformDatasetKernelMarketplaceInstallationContentDigestEntry(row.payload);
  throw new Error(`PostgreSQL Marketplace installation digest metadata is missing for ${row.installation_id}`);
}
