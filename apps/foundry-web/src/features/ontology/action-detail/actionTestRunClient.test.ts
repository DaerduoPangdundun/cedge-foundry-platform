import { describe, expect, it, vi } from "vitest";
import type { ActionType } from "../../../shared/types";

vi.mock("../../../shared/api", () => ({ apiGet: vi.fn(), apiPost: vi.fn() }));

import { apiGet, apiPost } from "../../../shared/api";
import {
  actionTestRunPlanPath,
  executeActionTestRun,
  listActionTestRunEvidence
} from "./actionTestRunClient";

describe("Action Test Run client", () => {
  it("binds the plan request to the exact project and ontology resource scope", () => {
    expect(actionTestRunPlanPath(action())).toBe(
      "/api/action-types/action%3Aport-call%3Aupdate/test-run/plan?projectId=project-one&resourceId=ontology-one&resourceType=ontology"
    );
  });

  it("fails closed when an Action has no project binding", () => {
    expect(actionTestRunPlanPath({ ...action(), projectId: undefined, projectBinding: undefined })).toBeNull();
  });

  it("pins a saved unpublished Action to its exact Foundry Config draft", () => {
    expect(actionTestRunPlanPath({ ...action(), localDraft: true, draftId: "draft/action one", draftStatus: "validated" })).toBe(
      "/api/action-types/action%3Aport-call%3Aupdate/test-run/plan?projectId=project-one&resourceId=ontology-one&resourceType=ontology&draftId=draft%2Faction%20one"
    );
  });

  it("executes against the scoped Test Run endpoint", async () => {
    vi.mocked(apiPost).mockResolvedValueOnce({ kind: "action_test_run_execution" });
    await executeActionTestRun(action(), {
      definitionVersion: "7",
      acknowledgedExternalCallDigest: "digest-one"
    });
    expect(apiPost).toHaveBeenCalledWith(
      "/api/action-types/action%3Aport-call%3Aupdate/test-run?projectId=project-one&resourceId=ontology-one&resourceType=ontology",
      { definitionVersion: "7", acknowledgedExternalCallDigest: "digest-one" },
      { signal: undefined }
    );
  });

  it("loads tenant-authorized evidence from the scoped history endpoint", async () => {
    vi.mocked(apiGet).mockResolvedValueOnce({ records: [] });
    await expect(listActionTestRunEvidence(action())).resolves.toEqual([]);
    expect(apiGet).toHaveBeenCalledWith(
      "/api/action-types/action%3Aport-call%3Aupdate/test-runs?projectId=project-one&resourceId=ontology-one&resourceType=ontology",
      { signal: undefined }
    );
  });
});

function action(): ActionType {
  return {
    id: "action:port-call:update",
    version: "7",
    title: "Update port call",
    name: "Update port call",
    description: "Update a port call",
    projectId: "project-one",
    resourceId: "ontology-one",
    resourceType: "ontology",
    operation: "update_document",
    objectTypes: ["PortCall"],
    ontology: { primaryObjectType: "PortCall", affectedObjectTypes: ["PortCall"], effectObjectTypes: ["PortCall"] },
    riskLevel: "high",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "ACTION_WRITE_ENABLED",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
}
