import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceInstallation } from "#shared/marketplace";
import {
  createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator,
  platformDatasetKernelMarketplaceInstallationContentDigestEntry
} from "#shared/platform-dataset-kernel";
import {
  POSTGRES_MARKETPLACE_INSTALLATION_SUMMARY_PAGE_SIZE,
  summarizePostgresMarketplaceInstallationView
} from "../domains/platform_persistence_postgres_marketplace_installation_summary.js";

test("Marketplace summary bootstraps legacy history with bounded keyset pages", async () => {
  const persisted = Array.from(
    { length: POSTGRES_MARKETPLACE_INSTALLATION_SUMMARY_PAGE_SIZE + 2 },
    (_, index) => digestRow(marketplaceInstallation(index))
  );
  const replacement = { ...marketplaceInstallation(5), status: "installed" as const };
  const addition = marketplaceInstallation(20_000);
  const pageQueries: Query[] = [];
  const client = postgresClient(async (sql, params) => {
    if (sql.includes("order by installed_at desc, installation_id desc")) {
      pageQueries.push({ sql, params });
      const rows = pageQueries.length === 1
        ? persisted.slice(0, POSTGRES_MARKETPLACE_INSTALLATION_SUMMARY_PAGE_SIZE)
        : persisted.slice(POSTGRES_MARKETPLACE_INSTALLATION_SUMMARY_PAGE_SIZE);
      return { rows, rowCount: rows.length };
    }
    return { rows: [], rowCount: 0 };
  });

  const summary = await summarizePostgresMarketplaceInstallationView({
    pool: { connect: async () => client } as never,
    namespace: "foundry",
    filters: { organizationId: "platform", spaceId: "platform-default", projectId: "project-a" },
    pending: [replacement, addition]
  });

  const expected = createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator();
  for (const row of persisted) {
    if (row.installation_id !== replacement.installationId) expected.addEntry(row.content_digest_entry!);
  }
  expected.add(replacement);
  expected.add(addition);
  assert.equal(summary.rowCount, persisted.length + 1);
  assert.equal(summary.contentDigest, expected.contentDigest());
  assert.equal(pageQueries.length, 2);
  assert.doesNotMatch(pageQueries[0]!.sql, /installed_at </);
  assert.match(pageQueries[1]!.sql, /installed_at < \$5::timestamptz/);
});

test("Marketplace summary updates a current digest from pending rows only", async () => {
  const old = marketplaceInstallation(1);
  const kept = marketplaceInstallation(2);
  const replacement = { ...old, status: "installed" as const };
  const addition = marketplaceInstallation(3);
  const current = createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator();
  current.add(old);
  current.add(kept);
  let fullScans = 0;
  const client = postgresClient(async (sql) => {
    if (sql.includes("from platform_dataset_kernel_primitives")) {
      return { rows: [{ content_digest: current.contentDigest() }], rowCount: 1 };
    }
    if (sql.includes("installation_id = any")) {
      return { rows: [digestRow(old)], rowCount: 1 };
    }
    if (sql.includes("order by installed_at desc")) fullScans += 1;
    return { rows: [], rowCount: 0 };
  });

  const summary = await summarizePostgresMarketplaceInstallationView({
    pool: { connect: async () => client } as never,
    namespace: "foundry",
    filters: { organizationId: "platform", spaceId: "platform-default", projectId: "project-a" },
    pending: [replacement, addition]
  });

  const expected = createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator();
  expected.add(kept);
  expected.add(replacement);
  expected.add(addition);
  assert.equal(fullScans, 0);
  assert.equal(summary.rowCount, 3);
  assert.equal(summary.contentDigest, expected.contentDigest());
});

function postgresClient(query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount: number }>) {
  return { query, release: () => undefined };
}

function digestRow(installation: MarketplaceInstallation) {
  return {
    installation_id: installation.installationId,
    installed_at: installation.installedAt,
    content_digest_entry: platformDatasetKernelMarketplaceInstallationContentDigestEntry(installation),
    payload: null
  };
}

function marketplaceInstallation(index: number): MarketplaceInstallation {
  return {
    installationId: `installation-${index.toString().padStart(6, "0")}`,
    productId: `product-${index % 10}`,
    productName: `Product ${index % 10}`,
    version: "1.0.0",
    projectId: "project-a",
    projectName: "Project A",
    status: "installing",
    installedAt: new Date(Date.UTC(2026, 7, 10, 0, 0, 0, index)).toISOString(),
    installedBy: "summary-test",
    inputValues: {},
    generatedDraftIds: []
  };
}

interface Query {
  sql: string;
  params?: unknown[];
}
