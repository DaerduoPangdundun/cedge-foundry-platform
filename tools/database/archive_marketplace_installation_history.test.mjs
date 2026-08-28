import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  archiveMarketplaceInstallationHistory,
  buildMarketplaceInstallationHistoryPlan,
  buildMarketplaceInstallationHistoryQuery,
  enforceMarketplaceInstallationHistory,
  loadMarketplaceInstallationHistoryArchiveAuthority,
  marketplaceInstallationHistoryArchiveItemFromRow,
  marketplaceInstallationHistoryArchiveDeleteSql,
  marketplaceInstallationHistoryArchivePreflightSql,
  marketplaceInstallationHistoryCutoff,
  MARKETPLACE_INSTALLATION_HISTORY_ARCHIVE_SCHEMA,
  MARKETPLACE_INSTALLATION_PROTECTED_STATUSES,
  MARKETPLACE_INSTALLATION_TERMINAL_STATUSES,
  parseMarketplaceInstallationHistoryArchiveItems
} from "./archive_marketplace_installation_history.mjs";

function row(overrides = {}) {
  const payload = {
    installationId: "installation-1",
    productId: "product-1",
    version: "1.0.0",
    projectId: "project-1",
    status: "failed",
    inputValues: {},
    generatedDraftIds: [],
    ...overrides.payload
  };
  return {
    organization_id: "org-1",
    space_id: "space-1",
    namespace: "runtime-1",
    installation_id: "installation-1",
    product_id: "product-1",
    version: "1.0.0",
    project_id: "project-1",
    status: "failed",
    installed_at: "2024-01-01T00:00:00.000Z",
    installation_row: {
      organization_id: "org-1",
      space_id: "space-1",
      namespace: "runtime-1",
      installation_id: "installation-1",
      product_id: "product-1",
      product_name: "Product 1",
      version: "1.0.0",
      project_id: "project-1",
      project_name: "Project 1",
      status: "failed",
      installed_at: "2024-01-01T00:00:00.000Z",
      installed_by: "user-1",
      payload
    },
    ...overrides
  };
}

test("Marketplace installation history cutoff uses the governed retention window", () => {
  assert.equal(
    marketplaceInstallationHistoryCutoff("2026-08-07T00:00:00.000Z", 730).toISOString(),
    "2024-08-07T00:00:00.000Z"
  );
});

test("Marketplace installation history query is tenant-scoped and protects live references", () => {
  const query = buildMarketplaceInstallationHistoryQuery({
    tenantScope: { organizationId: "org-1", spaceId: "space-1", namespace: "runtime-1" },
    now: "2026-08-07T00:00:00.000Z",
    scanLimit: 100
  });
  assert.match(query.sql, /target\.organization_id = \$4/u);
  assert.match(query.sql, /target\.status = any\(\$1::text\[\]\)/u);
  assert.match(query.sql, /sourceInstallationId/u);
  assert.match(query.sql, /supersededByInstallationId/u);
  assert.deepEqual(query.params.slice(0, 3), [
    [...MARKETPLACE_INSTALLATION_TERMINAL_STATUSES],
    "2024-08-07T00:00:00.000Z",
    [...MARKETPLACE_INSTALLATION_PROTECTED_STATUSES]
  ]);
});

test("Marketplace installation history plan refuses incomplete bounded scans", () => {
  const plan = buildMarketplaceInstallationHistoryPlan(
    Array.from({ length: 4 }, (_, index) => ({
      ...row({ installation_id: `installation-${index}` }),
      installation_id: `installation-${index}`
    })),
    {
      now: "2026-08-07T00:00:00.000Z",
      cutoffAt: new Date("2024-08-07T00:00:00.000Z"),
      scanLimit: 3,
      archiveLimit: 2
    }
  );
  assert.equal(plan.inspectedRows, 3);
  assert.equal(plan.eligibleRows, 2);
  assert.equal(plan.scanTruncated, true);
  assert.equal(plan.archiveTruncated, true);
  assert.equal(plan.complete, false);
});

test("Marketplace installation archive item preserves a complete row image", () => {
  const item = marketplaceInstallationHistoryArchiveItemFromRow(
    row(),
    "2026-08-07T00:00:00.000Z"
  );
  assert.equal(item.schema, MARKETPLACE_INSTALLATION_HISTORY_ARCHIVE_SCHEMA);
  assert.equal(item.installationId, "installation-1");
  assert.equal(item.row.payload.installationId, "installation-1");
  assert.match(item.rowDigest, /^[a-f0-9]{64}$/u);
  assert.deepEqual(parseMarketplaceInstallationHistoryArchiveItems(`${JSON.stringify(item)}\n`), [item]);
});

test("Marketplace installation archive rejects an identity-divergent row image", () => {
  assert.throws(
    () => marketplaceInstallationHistoryArchiveItemFromRow(
      row({ installation_row: { ...row().installation_row, payload: { ...row().installation_row.payload, status: "installed" } } }),
      "2026-08-07T00:00:00.000Z"
    ),
    /payload identity does not match/
  );
});

test("Marketplace installation archive export is read-only and emits a complete manifest", async () => {
  const calls = [];
  const client = {
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql === "begin" || sql.startsWith("set transaction") || sql === "commit") return { rows: [] };
      if (sql === "rollback") return { rows: [] };
      if (sql.includes("to_jsonb(target) as installation_row")) return { rows: [row()] };
      return { rows: [{ ...row(), installation_row: undefined }] };
    }
  };
  const outputDir = await mkdtemp(join(tmpdir(), "marketplace-installation-archive-"));
  try {
    const result = await archiveMarketplaceInstallationHistory(client, {
      mode: "export",
      now: "2026-08-07T00:00:00.000Z",
      retentionDays: 730,
      archiveLimit: 10,
      scanLimit: 10,
      outputDir
    });
    assert.equal(result.status, "ok");
    assert.equal(result.exportedRows, 1);
    assert.ok(result.manifestPath);
    assert.equal(calls.filter((call) => call.sql === "begin").length, 1);
    const manifest = JSON.parse(await readFile(result.manifestPath, "utf8"));
    assert.equal(manifest.schema, MARKETPLACE_INSTALLATION_HISTORY_ARCHIVE_SCHEMA);
    assert.equal(manifest.archive.exportedRows, 1);
    assert.equal((await loadMarketplaceInstallationHistoryArchiveAuthority(result.manifestPath)).items.length, 1);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("Marketplace installation archive apply requires exact preflight and remains bounded", async () => {
  assert.match(marketplaceInstallationHistoryArchivePreflightSql(), /for update of target/u);
  assert.match(marketplaceInstallationHistoryArchiveDeleteSql(), /returning target\.installation_id/u);
  const client = { query: async () => ({ rows: [] }) };
  await assert.rejects(
    () => enforceMarketplaceInstallationHistory(client, {}),
    /archive-manifest is required/
  );
});

test("Marketplace installation archive parser rejects malformed authority", () => {
  assert.throws(
    () => parseMarketplaceInstallationHistoryArchiveItems(JSON.stringify({ schema: "wrong" })),
    /invalid schema/
  );
});
