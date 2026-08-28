import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import type { ActionType, LogicFunctionDefinition, OntologyRegistryResponse } from "../../../shared/types";
import { draftLogicFunctionDefinition } from "../AipLogicModel";
import {
  addActionBlockToDraftDefinition,
  copyLogicBlockFromDraftDefinition,
  mergeActionTypesWithOntologyGeneratedActions,
  normalizeConditionActionBranchPlacements,
  pasteLogicBlockClipboardIntoDraftDefinition,
  updateActionInputBindingInDraftDefinition
} from "./action-block-model";

const i18n = createI18n("en-US");

describe("action block model", () => {
  it("generates ontology actions while preserving registered action types", () => {
    const actions = mergeActionTypesWithOntologyGeneratedActions([registeredAction("ontology:SupportRequest:create")], ontology(), i18n);

    expect(actions.map((action) => action.id)).toEqual([
      "ontology:SupportRequest:create",
      "ontology:SupportRequest:modify",
      "ontology:SupportRequest:delete"
    ]);
    const modify = actions.find((action) => action.id === "ontology:SupportRequest:modify");
    expect(modify?.parameters?.map((parameter) => parameter.id)).toEqual(["objectId", "requestText", "priority"]);
    expect(modify?.parameters?.find((parameter) => parameter.id === "priority")?.type).toBe("number");
  });

  it("adds apply_action blocks with proposal execution policy and explicit empty bindings", () => {
    const definition = logicDefinition();

    const next = addActionBlockToDraftDefinition(definition, registeredAction("action:create-support-request"), {
      parentBlockId: "condition",
      parentPath: "then"
    });
    const block = next.blocks.find((item) => item.kind === "apply_action");

    expect(block?.actionTypeId).toBe("action:create-support-request");
    expect(block?.parentBlockId).toBe("condition");
    expect(block?.parentPath).toBe("then");
    expect(block?.inputBindings).toEqual({});
    expect(next.outputs.at(-1)?.type).toBe("action_proposal");
    expect(next.actionBindings).toEqual([{
      actionTypeId: "action:create-support-request",
      mode: "proposal_only",
      reviewPolicy: "proposal_required"
    }]);
    expect(next.execution.defaultMode).toBe("proposal");
    expect(next.ontologyBinding.objectTypeIds).toContain("SupportRequest");
  });

  it("does not infer bindings from similarly named values", () => {
    const action: ActionType = {
      ...registeredAction("action:create-support-status"),
      parameters: [
        { id: "severity", label: "Severity", type: "string" as const, required: false },
        { id: "status", label: "Status", type: "string" as const, required: false }
      ]
    };

    const next = addActionBlockToDraftDefinition({
      ...logicDefinition(),
      blocks: [{
        id: "categorize",
        kind: "use_llm",
        label: "Categorize and Determine Severity",
        outputKey: "categorizeSeverity"
      }]
    }, action);
    const block = next.blocks.find((item) => item.kind === "apply_action");

    expect(block?.inputBindings).toEqual({});
  });

  it("does not infer action inputs from structured block output fields", () => {
    const action: ActionType = {
      ...registeredAction("action:create-support-status"),
      parameters: [
        { id: "category", label: "Category", type: "string" as const, required: false },
        { id: "severity", label: "Severity", type: "string" as const, required: false }
      ]
    };

    const next = addActionBlockToDraftDefinition({
      ...logicDefinition(),
      blocks: [{
        id: "categorize",
        kind: "use_llm",
        label: "Categorize and Determine Severity",
        outputKey: "categorizeSeverity"
      }],
      outputs: [{
        id: "categorizeSeverity",
        label: "Categorize and Determine Severity",
        type: "object",
        required: true,
        structFields: [
          { id: "category", name: "category", type: "string", required: true },
          { id: "severity", name: "severity", type: "string", required: true }
        ]
      }]
    }, action);
    const block = next.blocks.find((item) => item.kind === "apply_action");

    expect(block?.inputBindings).toEqual({});
  });

  it("updates and clears action input bindings immutably", () => {
    const withAction = addActionBlockToDraftDefinition(logicDefinition(), registeredAction("action:create-support-request"));

    const changed = updateActionInputBindingInDraftDefinition(withAction, "apply-action", "requestText", "supportPriority");
    expect(changed.blocks.find((block) => block.id === "apply-action")?.inputBindings).toEqual({
      requestText: "supportPriority"
    });

    const cleared = updateActionInputBindingInDraftDefinition(changed, "apply-action", "requestText", "");
    expect(cleared.blocks.find((block) => block.id === "apply-action")?.inputBindings).toEqual({});
  });

  it("copies and pastes action blocks into a control path with remapped output ids", () => {
    const source = addActionBlockToDraftDefinition(logicDefinition(), registeredAction("action:create-support-request"), {
      parentBlockId: "condition",
      parentPath: "then"
    });
    const clipboard = copyLogicBlockFromDraftDefinition(source, "apply-action");
    const target = {
      ...logicDefinition(),
      blocks: [{
        id: "condition",
        kind: "condition" as const,
        label: "logic.conditional",
        condition: "true",
        outputKey: "conditionResult"
      }],
      outputs: [{
        id: "conditionResult",
        label: "logic.conditional",
        type: "string" as const,
        required: true
      }]
    };

    const pasted = pasteLogicBlockClipboardIntoDraftDefinition(target, clipboard, {
      parentBlockId: "condition",
      parentPath: "else"
    });
    const pastedBlock = pasted.blocks.find((block) => block.id === "apply-action-copy");

    expect(pastedBlock).toMatchObject({
      actionTypeId: "action:create-support-request",
      parentBlockId: "condition",
      parentPath: "else",
      outputKey: "createSupportRequestProposalCopy",
      inputBindings: {}
    });
    expect(pasted.outputs.map((output) => output.id)).toContain("createSupportRequestProposalCopy");
    expect(pasted.actionBindings).toEqual([{
      actionTypeId: "action:create-support-request",
      mode: "proposal_only",
      reviewPolicy: "proposal_required"
    }]);
  });

  it("copies a control-flow block with its child action blocks", () => {
    const withCondition: LogicFunctionDefinition = {
      ...logicDefinition(),
      blocks: [{
        id: "condition",
        kind: "condition",
        label: "logic.conditional",
        condition: "loyaltyStatus == \"Gold\"",
        outputKey: "conditionResult"
      }],
      outputs: [{
        id: "conditionResult",
        label: "logic.conditional",
        type: "string",
        required: true
      }]
    };
    const source = addActionBlockToDraftDefinition(withCondition, registeredAction("action:create-support-request"), {
      parentBlockId: "condition",
      parentPath: "then"
    });
    const clipboard = copyLogicBlockFromDraftDefinition(source, "condition");
    const pasted = pasteLogicBlockClipboardIntoDraftDefinition(source, clipboard);
    const pastedCondition = pasted.blocks.find((block) => block.id === "condition-copy");
    const pastedAction = pasted.blocks.find((block) => block.id === "apply-action-copy");

    expect(pastedCondition).toMatchObject({
      condition: "loyaltyStatus == \"Gold\"",
      outputKey: "conditionResultCopy"
    });
    expect(pastedAction).toMatchObject({
      parentBlockId: "condition-copy",
      parentPath: "then",
      outputKey: "createSupportRequestProposalCopy"
    });
    expect(pasted.outputs.map((output) => output.id)).toEqual([
      "conditionResult",
      "createSupportRequestProposal",
      "conditionResultCopy",
      "createSupportRequestProposalCopy"
    ]);
  });

  it("keeps condition child actions in then unless an explicit else path is saved", () => {
    const next = normalizeConditionActionBranchPlacements({
      ...logicDefinition(),
      blocks: [
        {
          id: "condition",
          kind: "condition",
          label: "logic.conditional",
          condition: "loyaltyStatus == \"Gold\"",
          outputKey: "conditionResult"
        },
        {
          id: "vip-action",
          kind: "apply_action",
          label: "Create Support Requests VIP",
          parentBlockId: "condition",
          parentPath: "then",
          outputKey: "vipProposal",
          inputBindings: { assignedQueue: "literal:\"VIP\"" }
        },
        {
          id: "standard-action",
          kind: "apply_action",
          label: "Create Support Requests Not VIP",
          parentBlockId: "condition",
          parentPath: "then",
          outputKey: "standardProposal",
          inputBindings: { assignedQueue: "literal:\"standard\"" }
        }
      ]
    });

    expect(next.blocks.find((block) => block.id === "vip-action")?.parentPath).toBe("then");
    expect(next.blocks.find((block) => block.id === "standard-action")?.parentPath).toBe("then");
  });

  it("keeps explicit else branches and fills missing condition child paths as then", () => {
    const next = normalizeConditionActionBranchPlacements({
      ...logicDefinition(),
      blocks: [
        {
          id: "condition",
          kind: "condition",
          label: "logic.conditional",
          condition: "loyaltyStatus == \"Gold\"",
          outputKey: "conditionResult"
        },
        {
          id: "vip-action",
          kind: "apply_action",
          label: "Create Support Requests VIP",
          parentBlockId: "condition",
          outputKey: "vipProposal"
        },
        {
          id: "standard-action",
          kind: "apply_action",
          label: "Create Support Requests Not VIP",
          parentBlockId: "condition",
          parentPath: "else",
          outputKey: "standardProposal"
        }
      ]
    });

    expect(next.blocks.find((block) => block.id === "vip-action")?.parentPath).toBe("then");
    expect(next.blocks.find((block) => block.id === "standard-action")?.parentPath).toBe("else");
  });
});

function logicDefinition(): LogicFunctionDefinition {
  return {
    ...draftLogicFunctionDefinition,
    inputs: [
      { id: "supportRequestText", label: "Support Request Text", type: "string", required: true },
      { id: "supportPriority", label: "Support Priority", type: "number", required: false },
      { id: "loyaltyStatus", label: "Loyalty Status", type: "string", required: false }
    ],
    blocks: [],
    outputs: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: [],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    }
  };
}

function registeredAction(id: string): ActionType {
  return {
    id,
    version: "1.0.0",
    title: "Create Support Request",
    name: "Create Support Request",
    description: "Create a support request.",
    operation: "unknown",
    objectTypes: ["SupportRequest"],
    ontology: {
      primaryObjectType: "SupportRequest",
      affectedObjectTypes: ["SupportRequest"],
      effectObjectTypes: ["SupportRequest"]
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: false,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters: [
      { id: "requestText", label: "Request Text", type: "string", required: true }
    ],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
}

function ontology(): OntologyRegistryResponse {
  return {
    objectTypes: [{
      id: "SupportRequest",
      name: "support request",
      label: "support request",
      generatedActionKinds: ["create", "modify", "delete"],
      properties: [
        { id: "id", label: "ID", type: "string", required: true, sourceField: "primary_key" },
        { id: "requestText", label: "Request Text", type: "string", required: true },
        { id: "priority", label: "Priority", type: "number", required: false }
      ]
    }]
  } as OntologyRegistryResponse;
}
