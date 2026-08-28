import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformResourceManagementService } from "./platform_resource_management.js";

describe("Platform Resource Management service", () => {
  it("isolates every in-memory resource management record family by tenant", async () => {
    const service = createPlatformResourceManagementService();
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };

    await service.recordAipUsage({
      usageId: "shared-aip-usage",
      recordedAt: "2026-06-19T01:00:00.000Z",
      projectId: "project-a",
      modelId: "model-a",
      requestCount: 1,
      promptTokens: 10,
      completionTokens: 5
    }, "admin-a", tenantA);
    await service.recordAipUsage({
      usageId: "shared-aip-usage",
      recordedAt: "2026-06-19T01:00:00.000Z",
      projectId: "project-b",
      modelId: "model-b",
      requestCount: 7,
      promptTokens: 70,
      completionTokens: 35
    }, "admin-b", tenantB);

    await service.recordUsage({
      usageId: "shared-cost-usage",
      recordedAt: "2026-06-19T02:00:00.000Z",
      projectId: "project-a",
      usageAccountId: "account-a",
      metric: "spend",
      quantity: 10,
      costUsd: 10
    }, "admin-a", tenantA);
    await service.recordUsage({
      usageId: "shared-cost-usage",
      recordedAt: "2026-06-19T02:00:00.000Z",
      projectId: "project-b",
      usageAccountId: "account-b",
      metric: "spend",
      quantity: 90,
      costUsd: 90
    }, "admin-b", tenantB);

    await service.upsertBudget({
      budgetId: "shared-budget",
      name: "Tenant A budget",
      scope: { kind: "enrollment", label: "Tenant A" },
      frequency: "monthly",
      periodStart: "2026-06-01",
      periodEnd: "2026-06-30",
      amount: 100,
      thresholds: [],
      subscribers: []
    }, "admin-a", tenantA);
    await service.upsertBudget({
      budgetId: "shared-budget",
      name: "Tenant B budget",
      scope: { kind: "enrollment", label: "Tenant B" },
      frequency: "monthly",
      periodStart: "2026-06-01",
      periodEnd: "2026-06-30",
      amount: 200,
      thresholds: [],
      subscribers: []
    }, "admin-b", tenantB);

    await service.upsertAnomalyDetector({
      detectorId: "shared-detector",
      name: "Tenant A detector",
      scope: { kind: "enrollment", label: "Tenant A" },
      strategy: "zero_usage",
      zeroUsageHours: 24,
      recentAnomalyCount: 1,
      subscribers: []
    }, "admin-a", tenantA);
    await service.upsertAnomalyDetector({
      detectorId: "shared-detector",
      name: "Tenant B detector",
      scope: { kind: "enrollment", label: "Tenant B" },
      strategy: "zero_usage",
      zeroUsageHours: 48,
      recentAnomalyCount: 2,
      subscribers: []
    }, "admin-b", tenantB);

    await service.upsertResourceQueue({
      queueId: "shared-queue",
      name: "Tenant A queue",
      type: "vcpu",
      limit: 10,
      used: 1,
      queued: 0,
      projectIds: ["project-a"]
    }, "admin-a", tenantA);
    await service.upsertResourceQueue({
      queueId: "shared-queue",
      name: "Tenant B queue",
      type: "vgpu",
      limit: 20,
      used: 2,
      queued: 1,
      projectIds: ["project-b"]
    }, "admin-b", tenantB);

    const [aipA, costA, budgetsA, detectorsA, queuesA] = await Promise.all([
      service.listAipUsage(tenantA),
      service.listUsageCost(tenantA),
      service.listBudgets(tenantA),
      service.listAnomalyDetectors(tenantA),
      service.listResourceQueues(tenantA)
    ]);
    const [aipB, costB, budgetsB, detectorsB, queuesB] = await Promise.all([
      service.listAipUsage(tenantB),
      service.listUsageCost(tenantB),
      service.listBudgets(tenantB),
      service.listAnomalyDetectors(tenantB),
      service.listResourceQueues(tenantB)
    ]);

    assert.equal(aipA.totals.requests, 1);
    assert.equal(aipB.totals.requests, 7);
    assert.equal(costA.totals.spendUsd, 10);
    assert.equal(costB.totals.spendUsd, 90);
    assert.deepEqual(budgetsA.budgets.map(({ name }) => name), ["Tenant A budget"]);
    assert.deepEqual(budgetsB.budgets.map(({ name }) => name), ["Tenant B budget"]);
    assert.deepEqual(detectorsA.detectors.map(({ name }) => name), ["Tenant A detector"]);
    assert.deepEqual(detectorsB.detectors.map(({ name }) => name), ["Tenant B detector"]);
    assert.deepEqual(queuesA.queues.map(({ name }) => name), ["Tenant A queue"]);
    assert.deepEqual(queuesB.queues.map(({ name }) => name), ["Tenant B queue"]);
  });

  it("persists usage, budgets, anomaly detectors, AIP usage, and resource queues through the dedicated persistence extension", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "resource-management-test" };
    const tenant = {
      organizationId: "org-one",
      spaceId: "space-one"
    };
    const writer = createPlatformResourceManagementService({ persistence, storage });

    await writer.recordAipUsage({
      usageId: "usage-one",
      recordedAt: "2026-06-19T01:02:03.000Z",
      projectId: "project-capacity",
      resourceId: "resource-workshop",
      userId: "operator-one",
      modelId: "gpt-capacity",
      requestCount: 2,
      promptTokens: 100,
      completionTokens: 40,
      rateLimitHits: 1
    }, "platform-admin", tenant);
    await writer.recordUsage({
      usageId: "usage-compute-one",
      recordedAt: "2026-06-19T01:02:03.000Z",
      finishedAt: "2026-06-19T01:05:03.000Z",
      projectId: "project-capacity",
      resourceId: "resource-workshop",
      resourceType: "runtime-workshop",
      usageAccountId: "operations",
      metric: "compute_seconds",
      quantity: 3600,
      costUsd: 18,
      billingCategory: "spark"
    }, "platform-admin", tenant);
    await writer.recordUsage({
      usageId: "usage-storage-one",
      recordedAt: "2026-06-19T02:02:03.000Z",
      usageDate: "2026-06-19",
      projectId: "project-capacity",
      usageAccountId: "operations",
      metric: "storage_gb_months",
      quantity: 120,
      costUsd: 3.5,
      billingCategory: "storage"
    }, "platform-admin", tenant);
    await writer.upsertBudget({
      budgetId: "budget-operations",
      name: "Operations monthly budget",
      scope: { kind: "usage_account", id: "operations", label: "Operations Usage" },
      frequency: "monthly",
      periodStart: "2026-06-01",
      periodEnd: "2026-06-30",
      amount: 20,
      thresholds: [{ percent: 80, subscriberIds: ["platform-admin"] }],
      subscribers: ["platform-admin"]
    }, "platform-admin", tenant);
    await writer.upsertAnomalyDetector({
      detectorId: "zero-usage",
      name: "Zero usage detector",
      scope: { kind: "enrollment", label: "Enrollment" },
      strategy: "zero_usage",
      zeroUsageHours: 24,
      recentAnomalyCount: 1,
      subscribers: ["platform-admin"]
    }, "platform-admin", tenant);
    await writer.upsertResourceQueue({
      queueId: "queue-one",
      name: "Default vCPU",
      type: "vcpu",
      limit: 100,
      used: 25,
      queued: 3,
      projectIds: ["project-capacity"],
      defaultQueue: true
    }, "platform-admin", tenant);

    const reader = createPlatformResourceManagementService({ persistence, storage });
    const usage = await reader.listAipUsage(tenant);
    const usageCost = await reader.listUsageCost(tenant);
    const budgets = await reader.listBudgets(tenant);
    const anomalies = await reader.listAnomalyDetectors(tenant);
    const queues = await reader.listResourceQueues(tenant);

    assert.equal(usage.status, "connected");
    assert.equal(usage.totals.requests, 2);
    assert.equal(usage.totals.totalTokens, 140);
    assert.equal(usage.records[0]?.usageId, "usage-one");
    assert.equal(usageCost.status, "connected");
    assert.equal(usageCost.totals.computeSeconds, 3600);
    assert.equal(usageCost.totals.storageGbMonths, 120);
    assert.equal(usageCost.totals.spendUsd, 21.5);
    assert.equal(usageCost.byUsageAccount[0]?.id, "operations");
    assert.equal(budgets.status, "connected");
    assert.equal(budgets.currentSpend, 21.5);
    assert.equal(budgets.budgets[0]?.status, "exceeded");
    assert.equal(anomalies.status, "connected");
    assert.equal(anomalies.activeDetectorCount, 1);
    assert.equal(anomalies.recentAnomalyCount, 1);
    assert.equal(queues.status, "connected");
    assert.equal(queues.queues[0]?.queueId, "queue-one");
    assert.equal(queues.queues[0]?.utilization, 0.25);
  });
});
