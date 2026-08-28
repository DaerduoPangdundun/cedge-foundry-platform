import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTestRunEvidenceRecord } from "#shared/action-test-runs";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.js";
import { createPersistenceActionTestRunEvidenceRepository } from "./action_test_run_evidence_repository.js";

describe("Action Test Run evidence repository", () => {
  it("persists metadata without parameter values and enforces tenant/project filters", async () => {
    const persistence = createMemoryPlatformPersistence();
    const repository = createPersistenceActionTestRunEvidenceRepository(persistence, "runtime-one");
    await repository.append(evidence());

    const visible = await repository.list({
      actionTypeId: "action:port-call:update",
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one"
    });
    assert.equal(visible.length, 1);
    assert.equal(visible[0]?.testRunId, "test-run-one");
    assert.equal(JSON.stringify(visible).includes("PC-SECRET"), false);

    const otherTenant = await repository.list({
      actionTypeId: "action:port-call:update",
      organizationId: "org-two",
      spaceId: "space-one",
      projectId: "project-one"
    });
    assert.deepEqual(otherTenant, []);
  });
});

function evidence(): ActionTestRunEvidenceRecord {
  return {
    testRunId: "test-run-one",
    actionTypeId: "action:port-call:update",
    actionTypeVersion: "7",
    definitionDigest: "definition-digest",
    externalCallDigest: "external-call-digest",
    currentPrincipalId: "operator",
    projectId: "project-one",
    resourceId: "ontology-one",
    resourceType: "ontology",
    organizationId: "org-one",
    spaceId: "space-one",
    status: "completed",
    startedAt: "2026-08-23T00:00:00.000Z",
    completedAt: "2026-08-23T00:00:01.000Z",
    resultComputed: true,
    ontologyEditsApplied: false,
    externalCallsExecuted: true,
    postEffectsExecuted: false,
    executorName: "logic_function",
    functionRunId: "function-run-one",
    resolvedFunctionVersion: "1.0.0",
    editPlanDigest: "edit-plan-digest",
    plannedEditCount: 1,
    blockers: [],
    warnings: []
  };
}
