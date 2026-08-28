import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";

import {
  MARKETPLACE_MAINTENANCE_COMPONENTS,
  defaultMarketplaceMaintenanceOptions,
  marketplaceMaintenanceComponentArgs,
  parseMarketplaceMaintenanceArgs,
  runMarketplaceMaintenance,
  summarizeMarketplaceMaintenanceRun
} from "./run_marketplace_maintenance.mjs";

test("Marketplace maintenance defaults to a bounded tenant-scoped dry-run", () => {
  const options = parseMarketplaceMaintenanceArgs([], {});
  assert.equal(options.execute, false);
  assert.equal(options.exportMode, false);
  assert.equal(options.organizationId, defaultMarketplaceMaintenanceOptions.organizationId);
  assert.equal(options.spaceId, defaultMarketplaceMaintenanceOptions.spaceId);
  assert.equal(options.namespace, defaultMarketplaceMaintenanceOptions.namespace);
  assert.equal(options.blobNamespace, defaultMarketplaceMaintenanceOptions.blobNamespace);
  assert.equal(options.strict, false);
});

test("Marketplace maintenance apply requires explicit scope and archive authorities", () => {
  assert.throws(
    () => parseMarketplaceMaintenanceArgs(["--yes"], {}),
    /requires explicit --organization-id/
  );
  assert.throws(
    () => parseMarketplaceMaintenanceArgs([
      "--yes",
      "--organization-id", "org",
      "--space-id", "space",
      "--namespace", "foundry",
      "--blob-namespace", "runtime"
    ], {}),
    /requires --installation-archive-manifest/
  );
});

test("Marketplace maintenance builds separate component commands without Object Index arguments", () => {
  const root = "C:/repo";
  const options = parseMarketplaceMaintenanceArgs([
    "--export",
    "--organization-id", "org",
    "--space-id", "space",
    "--namespace", "ns",
    "--blob-namespace", "blobs",
    "--output-dir", "artifacts/export"
  ], {});
  assert.deepEqual(
    marketplaceMaintenanceComponentArgs(options, "installationHistory", root),
    [
      join(root, "tools", "database", "archive_marketplace_installation_history.mjs"),
      "--export", "--strict", "--limit", "100", "--scan-limit", "1000", "--retention-days", "730",
      "--output-dir", join(root, "artifacts/export", "installation-history"),
      "--organization-id", "org", "--space-id", "space", "--namespace", "ns"
    ]
  );
  const blobArgs = marketplaceMaintenanceComponentArgs(options, "productBlobs", root);
  assert.equal(blobArgs.includes("--yes"), false);
  assert.equal(blobArgs.includes("--organization-id"), true);
  assert.equal(blobArgs.includes("--namespace"), false);
  assert.equal(blobArgs.some((arg) => arg.includes("object-index")), false);
});

test("Marketplace maintenance summary fails closed on partial or malformed children", () => {
  const summary = summarizeMarketplaceMaintenanceRun({
    components: [
      { component: "installationHistory", exitCode: 0, parsed: { status: "noop" } },
      { component: "publicationSourceHistory", exitCode: 0, parsed: { status: "partial" } },
      { component: "productBlobs", exitCode: 0, parsed: { plan: { complete: false } } }
    ]
  });
  assert.equal(summary.status, "attention");
  assert.equal(summary.attentionCount, 2);
});

test("Marketplace maintenance executes only selected bounded components", async () => {
  const options = parseMarketplaceMaintenanceArgs(["--skip-installations", "--skip-publications"], {});
  const calls = [];
  const run = await runMarketplaceMaintenance(
    options,
    "C:/repo",
    async (root, component, args) => {
      calls.push({ root, component, args });
      return { component, exitCode: 0, parsed: { status: "noop" } };
    }
  );
  assert.deepEqual(calls.map((call) => call.component), ["productBlobs"]);
  assert.equal(run.summary.status, "ok");
  assert.deepEqual(
    MARKETPLACE_MAINTENANCE_COMPONENTS,
    ["installationHistory", "publicationSourceHistory", "productBlobs"]
  );
});
