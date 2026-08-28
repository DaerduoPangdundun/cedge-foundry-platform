import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentHarnessSuiteRecord } from "#shared/agents";
import { createPlatformAgentHarnessStore } from "./platform_agent_harness_store.js";

describe("platform agent harness fallback store", () => {
  it("claims due suites only from the requested tenant", async () => {
    const store = createPlatformAgentHarnessStore({ namespace: "agent-harness-tenant-test" });
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };

    await store.saveHarnessSuite(suiteFixture({ ...tenantA, name: "Tenant A suite" }));
    await store.saveHarnessSuite(suiteFixture({ ...tenantB, name: "Tenant B suite" }));

    const claimedA = await store.claimDueHarnessSuiteRecords(10, T1, "scheduler-a", 60_000, tenantA);
    const claimedB = await store.claimDueHarnessSuiteRecords(10, T1, "scheduler-b", 60_000, tenantB);

    assert.deepEqual(claimedA.map((suite) => suite.name), ["Tenant A suite"]);
    assert.deepEqual(claimedB.map((suite) => suite.name), ["Tenant B suite"]);
    assert.equal(claimedA[0]?.schedule?.leaseWorkerId, "scheduler-a");
    assert.equal(claimedB[0]?.schedule?.leaseWorkerId, "scheduler-b");
  });
});

const T0 = "2026-07-22T00:00:00.000Z";
const T1 = "2026-07-22T00:01:00.000Z";

function suiteFixture(
  patch: Partial<PlatformAgentHarnessSuiteRecord> = {}
): PlatformAgentHarnessSuiteRecord {
  return {
    agentId: "agent-one",
    cases: [{ caseId: "case-one", input: "Run the case" }],
    createdAt: T0,
    createdBy: "tester",
    description: "Scheduled harness suite",
    name: "Harness suite",
    projectBinding: {
      projectId: "project-one",
      resourceId: "agent-one",
      resourceType: "runtime-agent"
    },
    projectId: "project-one",
    resourceId: "agent-one",
    resourceType: "runtime-agent",
    schedule: {
      actor: "tester",
      enabled: true,
      intervalSeconds: 3600,
      maxAttempts: 1,
      nextRunAt: T0,
      priority: 50,
      updatedAt: T0,
      updatedBy: "tester"
    },
    status: "active",
    suiteId: "suite-one",
    updatedAt: T0,
    updatedBy: "tester",
    version: 1,
    ...patch
  };
}
