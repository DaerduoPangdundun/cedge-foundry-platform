import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceFoundryProductStatusReport,
  MarketplaceInstallation,
  MarketplaceProduct,
} from "#shared/marketplace";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  getMarketplaceInstallationByIdInternal,
  writeInstallations,
} from "../core/marketplace_installation_repository.js";
import {
  marketplaceFoundryProductManagement,
  marketplaceInstallationWithRefreshedFoundryProductManagement,
} from "./marketplace_foundry_products.js";
import {
  reportPendingMarketplaceFoundryProductStatuses,
  type MarketplaceFoundryProductStatusReporter,
} from "./marketplace_foundry_product_reporting.js";

const tenant = { organizationId: "org-reporting", spaceId: "space-reporting" } as const;
const storage = { namespace: "marketplace-foundry-reporting-test" } as const;

test("managed Foundry product reporting persists an idempotent report and does not replay success", async () => {
  const persistence = createMemoryPlatformPersistence();
  const reports: MarketplaceFoundryProductStatusReport[] = [];
  const reporter: MarketplaceFoundryProductStatusReporter = {
    name: "apollo-test-adapter",
    report: async (report) => { reports.push(report); },
  };
  const installation = managedInstallation();
  await writeInstallations([installation], storage, persistence, [], tenant);

  const first = await reportPendingMarketplaceFoundryProductStatuses({
    storage, persistence, tenant, reporter, now: new Date("2026-08-14T02:00:00.000Z"),
  });
  assert.deepEqual(first, {
    configured: true, scanned: 1, attempted: 1, reported: 1, retrying: 0, skipped: 0,
  });
  assert.equal(reports.length, 1);
  assert.equal(reports[0]?.reportId, installation.foundryProduct?.reporting?.reportId);
  assert.equal(reports[0]?.providerInstallationId, "apollo-installation-one");

  const stored = await getMarketplaceInstallationByIdInternal(
    storage, persistence, { ...tenant, projectId: installation.projectId }, installation.installationId,
  );
  assert.equal(stored?.foundryProduct?.reporting?.status, "reported");
  assert.equal(stored?.foundryProduct?.reporting?.attempts, 1);

  const replay = await reportPendingMarketplaceFoundryProductStatuses({
    storage, persistence, tenant, reporter, now: new Date("2026-08-14T02:01:00.000Z"),
  });
  assert.deepEqual(replay, {
    configured: true, scanned: 0, attempted: 0, reported: 0, retrying: 0, skipped: 0,
  });
  assert.equal(reports.length, 1);
});

test("managed reporting retries with persisted backoff and emits a new report for a later lifecycle state", async () => {
  const persistence = createMemoryPlatformPersistence();
  let attempts = 0;
  const reports: MarketplaceFoundryProductStatusReport[] = [];
  const reporter: MarketplaceFoundryProductStatusReporter = {
    name: "apollo-test-adapter",
    report: async (report) => {
      attempts += 1;
      reports.push(report);
      if (attempts === 1) throw new Error("temporary provider outage\nsecret-free detail");
    },
  };
  const installation = managedInstallation();
  await writeInstallations([installation], storage, persistence, [], tenant);

  const failed = await reportPendingMarketplaceFoundryProductStatuses({
    storage, persistence, tenant, reporter, now: new Date("2026-08-14T03:00:00.000Z"),
  });
  assert.equal(failed.retrying, 1);
  let stored = await getMarketplaceInstallationByIdInternal(
    storage, persistence, { ...tenant, projectId: installation.projectId }, installation.installationId,
  );
  assert.deepEqual(stored?.foundryProduct?.reporting, {
    reportId: installation.foundryProduct?.reporting?.reportId,
    status: "retrying",
    attempts: 1,
    updatedAt: "2026-08-14T03:00:00.000Z",
    nextAttemptAt: "2026-08-14T03:00:05.000Z",
    lastError: "temporary provider outage secret-free detail",
  });

  const tooEarly = await reportPendingMarketplaceFoundryProductStatuses({
    storage, persistence, tenant, reporter, now: new Date("2026-08-14T03:00:04.999Z"),
  });
  assert.equal(tooEarly.scanned, 0);

  const retried = await reportPendingMarketplaceFoundryProductStatuses({
    storage, persistence, tenant, reporter, now: new Date("2026-08-14T03:00:05.000Z"),
  });
  assert.equal(retried.reported, 1);
  assert.equal(reports[0]?.reportId, reports[1]?.reportId);

  stored = await getMarketplaceInstallationByIdInternal(
    storage, persistence, { ...tenant, projectId: installation.projectId }, installation.installationId,
  );
  const installed = marketplaceInstallationWithRefreshedFoundryProductManagement({
    ...stored!,
    status: "installed",
    completedAt: "2026-08-14T03:01:00.000Z",
  });
  assert.notEqual(installed.foundryProduct?.reporting?.reportId, reports[1]?.reportId);
  assert.equal(installed.foundryProduct?.reporting?.status, "pending");
  await writeInstallations([installed], storage, persistence, [], tenant);

  const completed = await reportPendingMarketplaceFoundryProductStatuses({
    storage, persistence, tenant, reporter, now: new Date("2026-08-14T03:01:01.000Z"),
  });
  assert.equal(completed.reported, 1);
  assert.equal(reports.at(-1)?.change.status, "succeeded");
  assert.equal(new Set(reports.map((report) => report.reportId)).size, 2);
});

function managedInstallation(): MarketplaceInstallation {
  const product = portableProduct();
  const installation: MarketplaceInstallation = {
    installationId: "installation-reporting-one",
    productId: product.productId,
    productName: product.name,
    version: product.version,
    productSnapshot: product,
    projectId: "project-reporting-one",
    projectName: "Project Reporting One",
    status: "installing",
    installedAt: "2026-08-14T01:59:00.000Z",
    installedBy: "apollo-worker",
    inputValues: {},
    generatedDraftIds: [],
  };
  installation.foundryProduct = marketplaceFoundryProductManagement(product, installation, {
    deliveryMode: "managed",
    providerInstallationId: "apollo-installation-one",
    changeId: "apollo-change-one",
    changedAt: installation.installedAt,
  });
  return installation;
}

function portableProduct(): MarketplaceProduct {
  return {
    productId: "portable-reporting-product",
    storeId: "portable-store",
    name: "Portable reporting product",
    summary: "Portable",
    description: "Portable",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    foundryProduct: {
      provider: "apollo",
      distributionId: "distribution-reporting-one",
      portability: "cross_enrollment",
    },
    icon: "application",
    tags: [],
    updatedAt: "2026-08-14T00:00:00.000Z",
    builder: "Platform",
    content: {
      ontologyObjects: [], actionTypes: [], toolboxes: [], scenarios: [], codeTemplates: [], dataSources: [],
    },
    inputs: [],
    changelog: [],
  };
}
