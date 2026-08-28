import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceInstallation,
  MarketplaceInstallationsResponse,
  MarketplaceInstallationResponse
} from "#shared/marketplace";
import {
  MarketplaceInstallationReconciliationScheduler
} from "./marketplace_installation_reconciliation_scheduler.js";
import { projectAccessIsElevated } from "../../platform/projects/platform_project_access_elevation.js";

test("reconciles only bounded installations awaiting governed review", async () => {
  const calls: Array<{ installationId: string; projectId?: string; serviceActor?: string; elevated: boolean }> = [];
  const scheduler = new MarketplaceInstallationReconciliationScheduler({
    resumeInstallations: async () => [{ installation: {} }],
    resumeInstallationBatches: async () => [{}],
    resumeUninstalls: async () => [{ installation: {} }],
    reportFoundryProductStatuses: async () => ({
      configured: true,
      scanned: 2,
      attempted: 2,
      reported: 1,
      retrying: 1,
      skipped: 0
    }),
    publishConnectedHubReleases: async () => ({
      configured: true,
      scanned: 3,
      eligible: 2,
      ineligible: 1,
      attempted: 2,
      published: 1,
      retrying: 1,
      skipped: 0
    }),
    installations: async () => {
      throw new Error("full installation scan should not be used when pagination is available");
    },
    installationsPage: async (_filters, options) => {
      assert.equal(options?.status, "installing");
      return {
        items: [
          installation("awaiting-one", "project-one", "awaiting_review"),
          installation("awaiting-two", "project-two", "awaiting_review"),
          installation("creating", "project-one", "creating_outputs")
        ],
        page: { limit: 100, nextCursor: null }
      } satisfies MarketplaceInstallationsResponse;
    },
    reconcileInstallation: async (installationId, _actor, filters, projectAccess) => {
      calls.push({
        installationId,
        projectId: filters?.projectId,
        serviceActor: projectAccess?.actor,
        elevated: projectAccess ? projectAccessIsElevated(projectAccess, "marketplace.execute", {
          projectId: filters?.projectId
        }) : false
      });
      return response({
        ...installation(installationId, filters?.projectId ?? "", "completed"),
        status: "installed"
      });
    }
  }, {
    organizationId: "org-one",
    spaceId: "space-one"
  }, "runtime:marketplace-reconciler", {
    intervalMs: 60_000,
    limit: 1
  });

  const results = await scheduler.tick();

  assert.equal(results.length, 1);
  assert.deepEqual(calls, [{
    installationId: "awaiting-one",
    projectId: "project-one",
    serviceActor: "marketplace-installation-reconciliation-scheduler",
    elevated: true
  }]);
  assert.deepEqual(scheduler.status(), {
    started: false,
    running: false,
    intervalMs: 60_000,
    limit: 1,
    ticks: 1,
    completedTicks: 1,
    emptyTicks: 0,
    failedTicks: 0,
    scannedInstallations: 1,
    reconciledInstallations: 1,
    pendingInstallations: 0,
    failedInstallations: 0,
    resumedBatches: 1,
    resumedInstallations: 1,
    resumedUninstalls: 1,
    autoUpgradeInstallations: 0,
    autoUpgradeFailures: 0,
    autoUpgradeManualActions: 0,
    foundryProductReportingConfigured: true,
    foundryProductReportsAttempted: 2,
    foundryProductReportsReported: 1,
    foundryProductReportsRetrying: 1,
    connectedHubPublishingConfigured: true,
    connectedHubPublicationsAttempted: 2,
    connectedHubPublicationsPublished: 1,
    connectedHubPublicationsRetrying: 1,
    lastTickAt: scheduler.status().lastTickAt,
    lastStartedAt: scheduler.status().lastStartedAt,
    lastFinishedAt: scheduler.status().lastFinishedAt
  });
  assert.ok(scheduler.status().lastStartedAt);
  assert.ok(scheduler.status().lastFinishedAt);
});

test("runs auto-upgrades as a separate bounded step and exposes per-candidate failures", async () => {
  let autoUpgradeActor = "";
  const scheduler = new MarketplaceInstallationReconciliationScheduler({
    runAutoUpgrades: async (_filters, _limit, actor) => {
      autoUpgradeActor = actor ?? "";
      return {
        started: [response(installation("auto", "project-one", "completed"))],
        manualActionRequired: [{
          projectId: "project-three",
          productId: "product",
          sourceInstallationId: "source-three",
          targetVersion: "2.0.0",
          reason: "new input mapping required"
        }],
        failed: [{
          projectId: "project-two",
          productId: "product",
          sourceInstallationId: "source-two",
          targetVersion: "2.0.0",
          reason: "preflight blocked"
        }]
      };
    },
    installations: async () => [],
    reconcileInstallation: async () => {
      throw new Error("no reconciliation candidate expected");
    }
  }, {
    organizationId: "org-one",
    spaceId: "space-one"
  }, "runtime:marketplace-reconciler", {
    intervalMs: 60_000,
    limit: 10
  });

  const results = await scheduler.tick();

  assert.equal(results.length, 1);
  assert.equal(autoUpgradeActor, "runtime:marketplace-reconciler:auto-upgrader");
  assert.equal(scheduler.status().autoUpgradeInstallations, 1);
  assert.equal(scheduler.status().autoUpgradeFailures, 1);
  assert.equal(scheduler.status().autoUpgradeManualActions, 1);
  assert.equal(scheduler.status().emptyTicks, 0);
  assert.equal(scheduler.status().lastError, "preflight blocked");
});

test("polls unchanged reconciliation state without publishing another write", async () => {
  let incrementalCalls = 0;
  const scheduler = new MarketplaceInstallationReconciliationScheduler({
    installations: async () => [installation("awaiting", "project-one", "awaiting_review")],
    reconcileInstallation: async () => {
      throw new Error("scheduler should prefer no-op-aware reconciliation");
    },
    reconcileInstallationIfChanged: async () => {
      incrementalCalls += 1;
      return undefined;
    }
  }, {}, "runtime:marketplace-reconciler", { intervalMs: 60_000, limit: 10 });

  const results = await scheduler.tick();

  assert.deepEqual(results, []);
  assert.equal(incrementalCalls, 1);
  assert.equal(scheduler.status().reconciledInstallations, 0);
  assert.equal(scheduler.status().pendingInstallations, 1);
});

test("recovers installation jobs waiting on automatic output builds", async () => {
  const reconciled: string[] = [];
  const scheduler = new MarketplaceInstallationReconciliationScheduler({
    installations: async () => [installation("building", "project-one", "building_outputs")],
    reconcileInstallation: async (installationId, _actor, filters) => {
      reconciled.push(`${filters?.projectId}:${installationId}`);
      return response({ ...installation(installationId, filters?.projectId ?? "", "completed"), status: "installed" });
    },
  }, {}, "runtime:marketplace-reconciler", { intervalMs: 60_000, limit: 10 });

  await scheduler.tick();
  assert.deepEqual(reconciled, ["project-one:building"]);
});

function installation(
  installationId: string,
  projectId: string,
  phase: "creating_outputs" | "awaiting_review" | "building_outputs" | "completed"
): MarketplaceInstallation {
  return {
    installationId,
    productId: "product",
    productName: "Product",
    version: "1.0.0",
    projectId,
    projectName: projectId,
    status: phase === "completed" ? "installed" : "installing",
    installedAt: "2026-07-30T00:00:00.000Z",
    installedBy: "installer",
    job: {
      phase,
      startedAt: "2026-07-30T00:00:00.000Z",
      updatedAt: "2026-07-30T00:00:00.000Z"
    },
    inputValues: {},
    generatedDraftIds: ["draft-one"]
  };
}

function response(
  value: MarketplaceInstallation
): MarketplaceInstallationResponse {
  return { installation: value } as MarketplaceInstallationResponse;
}
