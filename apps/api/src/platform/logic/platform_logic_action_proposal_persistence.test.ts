import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import { executeLogicRun } from "./platform_logic_execution.js";
import { logicDefinitionProblems } from "./platform_logic_validation_model.js";
import { createStaticLogicService } from "./platform_logic.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";

describe("Logic governed Action proposal persistence", () => {
  it("persists only when the binding explicitly enables persistence", async () => {
    let calls = 0;
    const run = await executeLogicRun(definition("persist"), request(false), "proposal", {
      functionsById: new Map(),
      depth: 0,
      tenant: { organizationId: "org-1", spaceId: "space-1" },
      principal: { id: "reviewer-1", source: "verified_session" },
      objectAccess: { projectId: "project-1", mode: "use" },
      actionProposals: {
        persist: async ({ parameters }) => {
          calls += 1;
          assert.deepEqual(parameters, { value: "new value" });
          return { proposalId: "proposal-1", proposalStatus: "draft" };
        }
      }
    });

    assert.equal(calls, 1);
    assert.equal(run.status, "completed");
    assert.equal(run.blocks[0]?.status, "proposed");
    assert.deepEqual(run.blocks[0]?.outputPreview, {
      proposed: true,
      actionTypeId: "action.update",
      reviewPolicy: "approval_required",
      input: { value: "new value" },
      rationale: "Submit governed update",
      proposalId: "proposal-1",
      proposalStatus: "draft",
      persisted: true
    });
  });

  it("keeps dry runs side-effect free even when persistence is configured", async () => {
    let calls = 0;
    const run = await executeLogicRun(definition("persist"), request(true), "proposal", {
      functionsById: new Map(),
      depth: 0,
      actionProposals: { persist: async () => { calls += 1; return {}; } }
    });

    assert.equal(calls, 0);
    assert.equal(run.blocks[0]?.status, "proposed");
    assert.equal((run.blocks[0]?.outputPreview as { persisted?: boolean }).persisted, undefined);
  });

  it("forces preview requests to dry-run even when a caller sends dryRun false", async () => {
    let calls = 0;
    const logic = createStaticLogicService({
      version: "proposal-preview-safety-test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      projects: readableProjectService("runtime-logic"),
      actionProposals: { persist: async () => { calls += 1; return {}; } }
    });
    const preview = await logic.previewFunction({
      function: definition("persist"),
      input: { value: "new value" },
      mode: "proposal",
      actor: "reviewer-1",
      dryRun: false
    }, {
      principal: { id: "reviewer-1", source: "verified_session" }
    });

    assert.equal(calls, 0);
    assert.equal(preview.run.status, "completed");
    assert.equal(preview.run.blocks[0]?.status, "proposed");
  });

  it("fails closed when required persistence is not attached", async () => {
    const run = await executeLogicRun(definition("persist"), request(false), "proposal", {
      functionsById: new Map(),
      depth: 0
    });

    assert.equal(run.status, "failed");
    assert.equal(run.blocks[0]?.status, "failed");
    assert.equal(run.blocks[0]?.diagnostics?.[0]?.code, "action_proposal_persistence_unavailable");
  });

  it("rejects persisted blocks without proposal-only review policy", () => {
    const invalid = definition("persist");
    invalid.actionBindings[0] = {
      actionTypeId: "action.update",
      mode: "execute",
      reviewPolicy: "none"
    };
    assert.ok(logicDefinitionProblems(invalid).some((problem) =>
      problem.code === "logic_action_proposal_persistence_policy_invalid"
    ));
  });
});

function request(dryRun: boolean) {
  return {
    functionId: "logic.persist-action",
    input: { value: "new value" },
    actor: "reviewer-1",
    dryRun
  };
}

function readableProjectService(resourceType: string): PlatformProjectService {
  return {
    getResource: async (projectId: string, resourceId: string) => ({
      resource: {
        projectId,
        resourceId,
        resourceType,
        status: "active"
      }
    })
  } as unknown as PlatformProjectService;
}

function definition(proposalPersistence: "preview_only" | "persist"): LogicFunctionDefinition {
  return {
    id: "logic.persist-action",
    title: "Persist Action",
    description: "Persist a governed Action proposal.",
    version: "1.0.0",
    status: "stable",
    inputs: [{ id: "value", label: "Value", type: "string", required: true }],
    outputs: [{ id: "proposal", label: "Proposal", type: "action_proposal", required: true }],
    blocks: [{
      id: "apply",
      kind: "apply_action",
      label: "Submit governed update",
      actionTypeId: "action.update",
      inputRefs: ["value"],
      inputBindings: { value: "value" },
      actionProposalPersistence: proposalPersistence,
      outputKey: "proposal"
    }],
    toolBindings: [],
    actionBindings: [{
      actionTypeId: "action.update",
      mode: "proposal_only",
      reviewPolicy: "approval_required"
    }],
    ontologyBinding: { objectTypeIds: ["Record"], readPolicy: "current_user" },
    execution: {
      defaultMode: "proposal",
      allowedModes: ["proposal"],
      reviewPolicy: "approval_required",
      auditLevel: "full"
    },
    evalSuiteIds: [],
    tags: [],
    projectBinding: { projectId: "project-1", resourceId: "logic-resource-1" },
    updatedAt: "2026-08-09T00:00:00.000Z"
  };
}
