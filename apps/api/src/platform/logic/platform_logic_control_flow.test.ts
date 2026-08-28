import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicBlockDefinition, LogicFunctionDefinition } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";

type LogicBlockDefinitionWithPlacement = LogicBlockDefinition & {
  parentBlockId?: string;
  parentPath?: "then" | "else" | "body";
};

describe("platform logic control flow", () => {
  it("runs only the then branch when a condition passes", async () => {
    const logic = createStaticLogicService({
      version: "test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence()
    });

    const result = await logic.previewFunction({
      function: controlFlowDefinition(),
      input: { loyaltyStatus: "Gold" },
      mode: "proposal",
      actor: "test",
      dryRun: true
    });

    assert.equal(result.run.status, "completed");
    assert.deepEqual(result.run.blocks.map((block) => [block.blockId, block.status]), [
      ["loyalty-gate", "completed"],
      ["create-vip-request", "proposed"],
      ["create-standard-request", "skipped"]
    ]);
    assert.equal(result.run.audit.actionProposals, 1);
    assert.equal((result.run.outputs.vipProposal as { proposed?: boolean }).proposed, true);
    assert.deepEqual(result.run.outputs.standardProposal, {
      proposed: false,
      skipped: true,
      reason: "Skipped because condition evaluated to true."
    });
  });

  it("runs only the else branch when a condition fails", async () => {
    const logic = createStaticLogicService({
      version: "test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence()
    });

    const result = await logic.previewFunction({
      function: controlFlowDefinition(),
      input: { loyaltyStatus: "Silver" },
      mode: "proposal",
      actor: "test",
      dryRun: true
    });

    assert.equal(result.run.status, "completed");
    assert.deepEqual(result.run.blocks.map((block) => [block.blockId, block.status]), [
      ["loyalty-gate", "completed"],
      ["create-vip-request", "skipped"],
      ["create-standard-request", "proposed"]
    ]);
    assert.equal(result.run.audit.actionProposals, 1);
    assert.deepEqual(result.run.outputs.vipProposal, {
      proposed: false,
      skipped: true,
      reason: "Skipped because condition evaluated to false."
    });
    assert.equal((result.run.outputs.standardProposal as { proposed?: boolean }).proposed, true);
    assert.equal(result.run.problems.some((problem) => problem.code === "condition_not_met"), true);
  });
});

function controlFlowDefinition(): LogicFunctionDefinition {
  const blocks: LogicBlockDefinitionWithPlacement[] = [
    {
      id: "loyalty-gate",
      kind: "condition",
      label: "VIP gate",
      condition: "loyaltyStatus == \"Gold\"",
      outputKey: "conditionResult"
    },
    {
      id: "create-vip-request",
      kind: "apply_action",
      label: "Create VIP Support Request",
      actionTypeId: "ontology:SupportRequest:create",
      parentBlockId: "loyalty-gate",
      parentPath: "then",
      outputKey: "vipProposal"
    },
    {
      id: "create-standard-request",
      kind: "apply_action",
      label: "Create Standard Support Request",
      actionTypeId: "ontology:SupportRequest:create",
      parentBlockId: "loyalty-gate",
      parentPath: "else",
      outputKey: "standardProposal"
    }
  ];

  return {
    id: "logic.draft.control_flow",
    title: "Control flow",
    description: "Route support request creation by loyalty status",
    version: "0.1.0",
    status: "draft",
    inputs: [
      { id: "loyaltyStatus", label: "loyaltyStatus", type: "string", required: true }
    ],
    outputs: [
      { id: "conditionResult", label: "Condition result", type: "object", required: true },
      { id: "vipProposal", label: "VIP proposal", type: "action_proposal", required: false },
      { id: "standardProposal", label: "Standard proposal", type: "action_proposal", required: false }
    ],
    blocks,
    toolBindings: [],
    actionBindings: [
      {
        actionTypeId: "ontology:SupportRequest:create",
        mode: "proposal_only",
        reviewPolicy: "proposal_required"
      }
    ],
    ontologyBinding: { objectTypeIds: ["SupportRequest"], readPolicy: "current_user" },
    execution: {
      defaultMode: "proposal",
      allowedModes: ["read_only", "proposal"],
      reviewPolicy: "proposal_required",
      auditLevel: "block"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-05-26T00:00:00.000Z"
  };
}
