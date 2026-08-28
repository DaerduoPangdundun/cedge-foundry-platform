import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentRuntimeBudgetPolicyRecord } from "#shared/agents";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformAgentPersistence } from "./platform_agent_persistence.js";
import { createPlatformAgentRuntimeBudgetStore } from "./platform_agent_runtime_budget_store.js";

describe("platform agent runtime budget store", () => {
  it("isolates fallback policies by tenant", async () => {
    const store = createPlatformAgentRuntimeBudgetStore({
      area: "agents",
      namespace: "runtime-budget-test"
    });

    await store.saveRuntimeBudgetPolicyRecord(policyRecord(1), tenant("org-a", "space-a"));
    await store.saveRuntimeBudgetPolicyRecord(policyRecord(2), tenant("org-b", "space-b"));

    assert.equal(
      (await store.loadRuntimeBudgetPolicyRecord("agent-one", tenant("org-a", "space-a")))
        ?.policy.maximumBudget?.maxModelTurns,
      1
    );
    assert.equal(
      (await store.loadRuntimeBudgetPolicyRecord("agent-one", tenant("org-b", "space-b")))
        ?.policy.maximumBudget?.maxModelTurns,
      2
    );
    assert.equal(
      await store.loadRuntimeBudgetPolicyRecord("agent-one", tenant("org-c", "space-c")),
      null
    );
  });

  it("commits a tenant-scoped policy and audit in one batch", async () => {
    const batches: PlatformPersistenceWriteOperation[][] = [];
    let observedFilters: unknown;
    const agents = {
      async getAgentRuntimeBudgetPolicy(_namespace: string, _agentId: string, filters: unknown) {
        observedFilters = filters;
        return null;
      }
    } as unknown as PlatformAgentPersistence;
    const persistence = {
      agents,
      async writeBatch(operations: PlatformPersistenceWriteOperation[]) {
        batches.push(operations);
      }
    } as unknown as PlatformPersistenceService;
    const store = createPlatformAgentRuntimeBudgetStore({
      area: "agents",
      namespace: "runtime-budget-test",
      persistence
    });

    await store.loadRuntimeBudgetPolicyRecord("agent-one", {
      ...tenant("org-a", "space-a"),
      projectId: "project-one"
    });
    await store.saveRuntimeBudgetPolicyRecord(policyRecord(3), tenant("org-a", "space-a"));

    assert.deepEqual(observedFilters, {
      organizationId: "org-a",
      spaceId: "space-a",
      projectId: "project-one"
    });
    assert.equal(batches.length, 1);
    assert.deepEqual(batches[0]?.map((operation) => operation.kind), [
      "agent-runtime-budget-policy.upsert",
      "event.append"
    ]);
    const policyOperation = batches[0]?.[0];
    assert.equal(policyOperation?.kind, "agent-runtime-budget-policy.upsert");
    if (policyOperation?.kind !== "agent-runtime-budget-policy.upsert") return;
    assert.deepEqual(
      {
        organizationId: policyOperation.organizationId,
        spaceId: policyOperation.spaceId
      },
      tenant("org-a", "space-a")
    );
    const eventOperation = batches[0]?.[1];
    assert.equal(eventOperation?.kind, "event.append");
    if (eventOperation?.kind !== "event.append") return;
    assert.deepEqual(
      {
        organizationId: eventOperation.event.organizationId,
        spaceId: eventOperation.event.spaceId
      },
      tenant("org-a", "space-a")
    );
  });
});

function tenant(organizationId: string, spaceId: string) {
  return { organizationId, spaceId };
}

function policyRecord(maxModelTurns: number): PlatformAgentRuntimeBudgetPolicyRecord {
  return {
    agentId: "agent-one",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    createdAt: "2026-07-22T00:00:00.000Z",
    updatedAt: "2026-07-22T00:00:00.000Z",
    updatedBy: "user-one",
    policy: { maximumBudget: { maxModelTurns } }
  };
}
