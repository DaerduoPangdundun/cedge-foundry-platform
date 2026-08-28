import assert from "node:assert/strict";
import test from "node:test";

import {
  buildMarketplaceInstallationScaleProbePlan,
  parseMarketplaceInstallationScaleProbeArgs,
  summarizeMarketplaceInstallationScaleProbe
} from "./run_marketplace_installation_scale_probe.mjs";

test("Marketplace installation scale probe defaults to a rollback-scoped 100k ledger plan", () => {
  const plan = buildMarketplaceInstallationScaleProbePlan({});

  assert.equal(plan.execute, false);
  assert.equal(plan.rows, 100_000);
  assert.equal(plan.activeRows, 1_000);
  assert.equal(plan.terminalRows, 99_000);
  assert.equal(plan.tenant.organizationId, "marketplace-scale-probe");
  assert.equal(plan.expectedIndexes.activePage, "marketplace_scale_probe_project_product_idx");
  assert.equal(plan.expectedIndexes.exactId, "marketplace_scale_probe_pkey");
  assert.equal(plan.expectedIndexes.terminalArchive, "marketplace_scale_probe_status_installed_idx");
  assert.equal(plan.canonicalIndexes.exactId, "platform_marketplace_installations_pkey");
});

test("Marketplace installation scale probe caps active rows to the seeded ledger", () => {
  const options = parseMarketplaceInstallationScaleProbeArgs([
    "--yes",
    "--strict",
    "--rows",
    "12",
    "--active-rows",
    "100"
  ]);
  const plan = buildMarketplaceInstallationScaleProbePlan(options);

  assert.equal(options.execute, true);
  assert.equal(options.strict, true);
  assert.equal(plan.rows, 12);
  assert.equal(plan.activeRows, 12);
  assert.equal(plan.terminalRows, 0);
});

test("Marketplace installation scale probe fails on an unindexed or residual result", () => {
  const attention = summarizeMarketplaceInstallationScaleProbe([
    {
      id: "marketplace-exact-installation-id",
      status: "attention",
      reasons: ["expected_index_not_used"]
    }
  ], 0);
  assert.deepEqual(attention, {
    status: "attention",
    checkedQueries: 1,
    okQueries: 0,
    attentionQueries: 1,
    residualRows: 0
  });

  const residual = summarizeMarketplaceInstallationScaleProbe([
    { id: "marketplace-active-page", status: "ok" }
  ], 3);
  assert.equal(residual.status, "attention");
  assert.equal(residual.residualRows, 3);
});
