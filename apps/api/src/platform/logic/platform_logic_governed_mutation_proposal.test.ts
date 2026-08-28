import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicBlockDefinition, LogicFunctionDefinition, LogicFunctionRunRequest } from "#shared/logic";
import { createGovernedMutationProposalOutput } from "./platform_logic_governed_mutation_proposal.js";
import { logicDefinitionProblems } from "./platform_logic_validation_model.js";

describe("governed mutation proposal", () => {
  it("packages only allowlisted evidence-bound changes without enabling a write", () => {
    const block = proposalBlock();
    const request = runRequest({
      evidenceId: "communication-evidence-0123456789abcdef0123456789abcdef",
      evidenceDigest: "a".repeat(64),
      sourceUri: "https://graph.microsoft.com/v1.0/messages/message-1"
    });
    const context = {
      identity: {
        status: "matched",
        selectedObject: { objectTypeId: "ConfiguredProfile", objectId: "profile-1" }
      },
      normalized: {
        crmUpdateProposals: [{
          targetField: "configuredLanguageField",
          proposedValue: "configured-value",
          evidenceText: "Evidence excerpt",
          confidence: 0.92,
          sensitivity: "restricted",
          approvalRequired: true,
          writebackEnabled: false
        }]
      }
    };
    const first = createGovernedMutationProposalOutput(block, request, context);
    const second = createGovernedMutationProposalOutput(block, request, context);
    assert.equal(first.status, "ready_for_review");
    assert.equal(first.proposalKey, second.proposalKey);
    assert.equal(first.targetObjectId, "profile-1");
    assert.deepEqual(first.blockers, []);
    assert.deepEqual(first.governance, {
      approvalRequired: true,
      humanReviewRequired: true,
      autoWriteAllowed: false,
      persistedWriteProposal: false,
      outboxCreated: false,
      executionRequiresActionService: true,
      allowedTargetFieldCount: 1
    });
  });

  it("blocks ambiguous identities, disallowed fields, weak changes, and invalid provenance", () => {
    const output = createGovernedMutationProposalOutput(proposalBlock(), runRequest({
      evidenceId: "",
      evidenceDigest: "not-a-digest",
      sourceUri: "fixture://message-1"
    }), {
      identity: { status: "candidate", selectedObject: null },
      normalized: {
        crmUpdateProposals: [{
          targetField: "unapprovedField",
          proposedValue: "value",
          evidenceText: "",
          confidence: 0.1,
          sensitivity: "",
          approvalRequired: false,
          writebackEnabled: true
        }]
      }
    });
    assert.equal(output.status, "blocked");
    assert.equal(output.proposalKey, null);
    assert.equal((output.blockers as string[]).length >= 6, true);
    assert.deepEqual(output.changes, []);
  });

  it("validates configuration references, allowlists, and governed limits", () => {
    const definition = definitionWithProposalBlock();
    assert.deepEqual(logicDefinitionProblems(definition), []);
    const invalid = structuredClone(definition);
    invalid.blocks[0]!.governedMutationProposal = {
      ...invalid.blocks[0]!.governedMutationProposal!,
      evidenceIdRef: "missingValue",
      allowedTargetFieldIds: [],
      minimumChangeConfidence: 1.5,
      maximumChanges: 0
    };
    const codes = logicDefinitionProblems(invalid).map((problem) => problem.code);
    assert.equal(codes.includes("logic_governed_mutation_proposal_refs_invalid"), true);
    assert.equal(codes.includes("logic_governed_mutation_proposal_fields_invalid"), true);
    assert.equal(codes.includes("logic_governed_mutation_proposal_limits_invalid"), true);
  });
});

function proposalBlock(): LogicBlockDefinition {
  return {
    id: "governed-proposal",
    kind: "create_variable",
    label: "Governed proposal",
    outputKey: "proposal",
    governedMutationProposal: {
      identityRef: "identity",
      changesRef: "normalized.crmUpdateProposals",
      evidenceIdRef: "evidenceId",
      evidenceDigestRef: "evidenceDigest",
      sourceUriRef: "sourceUri",
      actionTypeId: "configured.update-profile",
      allowedTargetFieldIds: ["configuredLanguageField"],
      minimumChangeConfidence: 0.8,
      maximumChanges: 10,
      requireMatchedIdentity: true
    }
  };
}

function runRequest(input: Record<string, unknown>): LogicFunctionRunRequest {
  return {
    functionId: "logic.configured-proposal",
    input,
    mode: "read_only",
    actor: "reviewer",
    dryRun: true
  };
}

function definitionWithProposalBlock(): LogicFunctionDefinition {
  return {
    id: "logic.configured-proposal",
    title: "Configured proposal",
    description: "Source-neutral test definition",
    version: "0.1.0",
    status: "draft",
    inputs: [
      { id: "identity", label: "Identity", type: "object", required: true },
      { id: "normalized", label: "Normalized", type: "object", required: true },
      { id: "evidenceId", label: "Evidence ID", type: "string", required: true },
      { id: "evidenceDigest", label: "Evidence digest", type: "string", required: true },
      { id: "sourceUri", label: "Source URI", type: "string", required: true }
    ],
    outputs: [{ id: "proposal", label: "Proposal", type: "action_proposal", required: true }],
    blocks: [proposalBlock()],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: { defaultMode: "read_only", allowedModes: ["read_only"], reviewPolicy: "approval_required", auditLevel: "full" },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-08-09T00:00:00.000Z"
  };
}
