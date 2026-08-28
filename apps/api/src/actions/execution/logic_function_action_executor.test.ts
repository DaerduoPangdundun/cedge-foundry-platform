import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  WriteExecutionOutboxRecord,
  WriteProposalRecord
} from "#shared/actions";
import type { LogicFunctionRunResponse } from "#shared/logic";
import {
  createLogicFunctionActionExecutor,
  LOGIC_FUNCTION_ONTOLOGY_EDIT_MAX,
  type LogicFunctionOntologyEditExecutionContext
} from "./logic_function_action_executor.js";

describe("Logic Function Action executor", () => {
  it("maps governed parameters, validates provenance, and applies one immutable edit plan", async () => {
    const applied: LogicFunctionOntologyEditExecutionContext[] = [];
    const executor = createLogicFunctionActionExecutor({
      logic: {
        runFunction: async (request, options) => {
          assert.deepEqual(request.input, { ticket: { objectId: "T-1" }, priority: "high" });
          assert.equal(request.version, "1.2.0");
          assert.equal(request.organizationId, "org-1");
          assert.equal(request.spaceId, "space-1");
          assert.equal(request.dryRun, true);
          assert.deepEqual(options, {
            caller: {
              resourceId: "Ticket.resolve",
              resourceType: "action-type",
              projectId: "project-1"
            },
            principal: {
              id: "user-1",
              source: "verified_session"
            },
            objectAccess: {
              mode: "use",
              principal: {
                id: "user-1",
                source: "verified_session"
              },
              projectId: "project-1",
              resourceId: undefined,
              resourceType: undefined,
              organizationId: "org-1",
              spaceId: "space-1",
              scope: "project"
            },
            executionAuthority: {
              kind: "action_type",
              actionTypeId: "Ticket.resolve"
            }
          });
          return functionRun({
            ontologyEditPlan: {
              version: "1",
              edits: [{
                id: "update-ticket",
                kind: "create_object",
                objectTypeId: "Ticket",
                objectId: "client-ticket-id",
                properties: { priority: "high" }
              }]
            }
          });
        }
      },
      actionTypes: () => [functionAction()],
      applier: {
        name: "ontology-edit-plan-applier",
        validate: async () => ({ ok: true, blockers: [], warnings: [] }),
        apply: async (context) => {
          applied.push(context);
          return {
            ok: true,
            mutationSubmitted: true,
            retryable: false,
            blockers: [],
            warnings: [],
            createdObjects: [{
              editId: "update-ticket",
              objectTypeId: "Ticket",
              objectId: "T-authoritative"
            }],
            responsePreview: { updated: 1 }
          };
        }
      }
    });
    const proposal = functionProposal();
    const dryRun = await executor.dryRun(proposal, {
      currentPrincipal: {
        id: "user-1",
        source: "verified_session"
      }
    });
    assert.equal(dryRun.ok, true);
    assert.equal(dryRun.mutationSubmitted, false);

    const outbox = functionOutbox(proposal, dryRun);
    const result = await executor.execute!(outbox);
    assert.equal(result.ok, true);
    assert.equal(result.executed, true);
    assert.equal(result.mutationSubmitted, true);
    assert.deepEqual(result.createdObjects, [{
      editId: "update-ticket",
      objectTypeId: "Ticket",
      objectId: "T-authoritative"
    }]);
    assert.equal(applied.length, 1);
    assert.equal(applied[0]?.idempotencyKey, "action-outbox:outbox-1");
    assert.match(applied[0]?.editPlanDigest ?? "", /^sha256:[a-f0-9]{64}$/);
  });

  it("fails closed when Function output is not a governed Ontology edit plan", async () => {
    const executor = createLogicFunctionActionExecutor({
      logic: { runFunction: async () => functionRun({ message: "success" }) },
      actionTypes: () => [functionAction()],
      applier: {
        name: "ontology-edit-plan-applier",
        validate: async () => ({ ok: true, blockers: [], warnings: [] }),
        apply: async () => {
          throw new Error("must not apply");
        }
      }
    });
    const dryRun = await executor.dryRun(functionProposal());
    assert.equal(dryRun.ok, false);
    assert.match(dryRun.blockers.join(" "), /ontologyEditPlan version '1'/);
  });

  it("rejects oversized Function Ontology edit plans before applier validation", async () => {
    let validations = 0;
    const executor = createLogicFunctionActionExecutor({
      logic: {
        runFunction: async () => functionRun({
          ontologyEditPlan: {
            version: "1",
            edits: Array.from({ length: LOGIC_FUNCTION_ONTOLOGY_EDIT_MAX + 1 }, (_, index) => ({
              id: `update-ticket-${index}`,
              kind: "update_object",
              objectTypeId: "Ticket",
              objectId: `T-${index}`,
              properties: { priority: "high" }
            }))
          }
        })
      },
      actionTypes: () => [functionAction()],
      applier: {
        name: "ontology-edit-plan-applier",
        validate: async () => {
          validations += 1;
          return { ok: true, blockers: [], warnings: [] };
        },
        apply: async () => {
          throw new Error("must not apply");
        }
      }
    });

    const dryRun = await executor.dryRun(functionProposal());

    assert.equal(dryRun.ok, false);
    assert.match(dryRun.blockers.join(" "), /exceeds the 10,000 edit limit/);
    assert.equal(validations, 0);
  });

  it("rejects edits outside Function provenance and Action affected object types", async () => {
    const executor = createLogicFunctionActionExecutor({
      logic: {
        runFunction: async () => functionRun({
          ontologyEditPlan: {
            version: "1",
            edits: [{
              id: "update-secret",
              kind: "update_object",
              objectTypeId: "Secret",
              objectId: "S-1",
              properties: { value: "forged" }
            }]
          }
        })
      },
      actionTypes: () => [functionAction()],
      applier: {
        name: "ontology-edit-plan-applier",
        validate: async () => ({ ok: true, blockers: [], warnings: [] }),
        apply: async () => {
          throw new Error("must not apply");
        }
      }
    });
    const dryRun = await executor.dryRun(functionProposal());
    assert.equal(dryRun.ok, false);
    assert.match(dryRun.blockers.join(" "), /outside declared Function provenance/);
    assert.match(dryRun.blockers.join(" "), /outside the Action affected object types/);
  });

  it("maps a governed Action batch into one list-of-struct Function run and one atomic apply", async () => {
    const action = functionAction();
    action.effects[0]!.function!.batchExecution = {
      enabled: true,
      listInputId: "requests",
      itemMappings: [
        { fieldId: "ticket", parameterId: "ticket" },
        { fieldId: "priority", parameterId: "priority" }
      ]
    };
    action.effects[0]!.function!.inputMappings = [];
    let functionRuns = 0;
    const applied: LogicFunctionOntologyEditExecutionContext[] = [];
    const executor = createLogicFunctionActionExecutor({
      logic: {
        runFunction: async (request) => {
          functionRuns += 1;
          assert.deepEqual(request.input, {
            requests: [
              { ticket: { objectId: "T-1" }, priority: "high" },
              { ticket: { objectId: "T-2" }, priority: "low" }
            ]
          });
          return functionRun({
            ontologyEditPlan: {
              version: "1",
              edits: [{
                id: "update-ticket-1",
                kind: "update_object",
                objectTypeId: "Ticket",
                objectId: "T-1",
                properties: { priority: "high" }
              }, {
                id: "update-ticket-2",
                kind: "update_object",
                objectTypeId: "Ticket",
                objectId: "T-2",
                properties: { priority: "low" }
              }]
            }
          });
        }
      },
      actionTypes: () => [action],
      applier: {
        name: "ontology-edit-plan-applier",
        validate: async () => ({ ok: true, blockers: [], warnings: [] }),
        apply: async (context) => {
          applied.push(context);
          return {
            ok: true,
            mutationSubmitted: true,
            retryable: false,
            blockers: [],
            warnings: []
          };
        }
      }
    });
    const proposal = {
      ...functionProposal(),
      parameters: undefined,
      functionBatch: {
        mode: "function_batch" as const,
        items: [{
          itemId: "row-1",
          parameters: { ticket: { objectId: "T-1" }, priority: "high" }
        }, {
          itemId: "row-2",
          parameters: { ticket: { objectId: "T-2" }, priority: "low" }
        }]
      }
    };
    const dryRun = await executor.dryRun(proposal);
    assert.equal(dryRun.ok, true);
    assert.equal(functionRuns, 1);
    const result = await executor.execute!(functionOutbox(proposal, dryRun));
    assert.equal(result.ok, true);
    assert.equal(applied.length, 1);
    assert.deepEqual(applied[0]?.batchExecution, {
      listInputId: "requests",
      itemCount: 2,
      itemIds: ["row-1", "row-2"]
    });
  });

  it("maps a single Action call to one item for a batched Function and still requires an applier", async () => {
    const action = functionAction();
    action.effects[0]!.function!.batchExecution = {
      enabled: true,
      listInputId: "requests",
      itemMappings: [
        { fieldId: "ticket", parameterId: "ticket" },
        { fieldId: "priority", parameterId: "priority" }
      ]
    };
    action.effects[0]!.function!.inputMappings = [];
    const executor = createLogicFunctionActionExecutor({
      logic: {
        runFunction: async (request) => {
          assert.deepEqual(request.input, {
            requests: [{ ticket: { objectId: "T-1" }, priority: "high" }]
          });
          return functionRun({
            ontologyEditPlan: {
              version: "1",
              edits: [{
                id: "update-ticket",
                kind: "update_object",
                objectTypeId: "Ticket",
                objectId: "T-1",
                properties: { priority: "high" }
              }]
            }
          });
        }
      },
      actionTypes: () => [action],
      applier: {
        name: "ontology-edit-plan-applier",
        validate: async () => ({ ok: true, blockers: [], warnings: [] }),
        apply: async () => ({ ok: true, mutationSubmitted: true, retryable: false, blockers: [], warnings: [] })
      }
    });
    assert.equal((await executor.dryRun(functionProposal())).ok, true);
    const missingApplier = createLogicFunctionActionExecutor({
      logic: { runFunction: async () => functionRun({}) },
      actionTypes: () => [action]
    });
    const readiness = missingApplier.readiness!(functionProposal());
    assert.match(readiness.blockers?.join(" ") ?? "", /No governed Ontology edit-plan applier/);
  });

  it("resolves compatible auto-upgrades and exposes only deliberate user-facing errors", async () => {
    const action = functionAction();
    action.effects[0]!.function!.autoUpgrade = true;
    const executor = createLogicFunctionActionExecutor({
      logic: {
        runFunction: async (request) => {
          assert.equal(request.version, undefined);
          assert.equal(request.versionRange, "^1.2.0");
          const response = functionRun({
            ontologyEditPlan: {
              version: "1",
              edits: [{
                id: "update-ticket",
                kind: "update_object",
                objectTypeId: "Ticket",
                objectId: "T-1",
                properties: { priority: "high" }
              }]
            }
          });
          response.run.functionVersion = "1.4.0";
          return response;
        }
      },
      actionTypes: () => [action],
      applier: {
        name: "ontology-edit-plan-applier",
        validate: async () => ({ ok: true, blockers: [], warnings: [] }),
        apply: async () => ({ ok: true, mutationSubmitted: true, retryable: false, blockers: [], warnings: [] })
      }
    });
    assert.equal((await executor.dryRun(functionProposal())).ok, true);

    const userErrorExecutor = createLogicFunctionActionExecutor({
      logic: {
        runFunction: async () => {
          throw { publicMessage: "Ticket is already closed.", internal: "secret-stack" };
        }
      },
      actionTypes: () => [functionAction()],
      applier: {
        name: "ontology-edit-plan-applier",
        validate: async () => ({ ok: true, blockers: [], warnings: [] }),
        apply: async () => ({ ok: true, mutationSubmitted: true, retryable: false, blockers: [], warnings: [] })
      }
    });
    const userFailure = await userErrorExecutor.dryRun(functionProposal());
    assert.match(userFailure.blockers.join(" "), /Ticket is already closed/);
    assert.doesNotMatch(userFailure.blockers.join(" "), /secret-stack/);
  });
});

function functionAction(): ActionTypeDefinition {
  return {
    id: "Ticket.resolve",
    version: "2.0.0",
    title: "Resolve ticket",
    description: "",
    operation: "resolve_ticket",
    objectTypes: ["Ticket"],
    ontology: {
      primaryObjectType: "Ticket",
      affectedObjectTypes: ["Ticket"],
      effectObjectTypes: ["Ticket"]
    },
    riskLevel: "medium",
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters: [
      { id: "ticket", label: "Ticket", type: "object_ref", required: true },
      { id: "priority", label: "Priority", type: "string", required: true }
    ],
    validationRules: [],
    effects: [{
      id: "resolve-function",
      kind: "function",
      target: "logic.resolve-ticket",
      description: "Resolve ticket",
      function: {
        functionId: "logic.resolve-ticket",
        version: "1.2.0",
        autoUpgrade: false,
        inputMappings: [
          { functionInputId: "ticket", parameterId: "ticket" },
          { functionInputId: "priority", parameterId: "priority" }
        ],
        provenanceObjectTypeIds: ["Ticket"]
      }
    }],
    requiredToolboxes: [],
    executor: {
      name: "logic_function",
      supported: true,
      notes: []
    },
    guardrails: []
  };
}

function functionProposal(): WriteProposalRecord {
  return {
    proposalId: "proposal-1",
    projectId: "project-1",
    organizationId: "org-1",
    spaceId: "space-1",
    requestedBy: "user-1",
    createdAt: "2026-07-28T00:00:00.000Z",
    status: "approved",
    mode: "write_proposed",
    riskLevel: "medium",
    title: "Resolve ticket",
    question: "Resolve?",
    operation: "unknown",
    actionTypeId: "Ticket.resolve",
    actionTypeVersion: "2.0.0",
    executorBinding: {
      name: "logic_function",
      supported: true,
      notes: []
    },
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    target: "Ticket:T-1",
    rationale: "Operator approved",
    parameters: {
      ticket: { objectId: "T-1" },
      priority: "high"
    },
    evidencePreview: [],
    actions: [{
      id: "resolve-function",
      label: "Resolve ticket",
      permission: "write",
      target: "logic.resolve-ticket",
      riskLevel: "medium"
    }],
    approvalRequired: true,
    blockedReason: "",
    approvedAt: "2026-07-28T00:01:00.000Z",
    approvedBy: "reviewer-1"
  };
}

function functionOutbox(
  proposal: WriteProposalRecord,
  executorDryRun: WriteExecutionOutboxRecord["executorDryRun"]
): WriteExecutionOutboxRecord {
  return {
    outboxId: "outbox-1",
    proposalId: proposal.proposalId,
    requestedBy: proposal.requestedBy,
    projectId: proposal.projectId,
    organizationId: proposal.organizationId,
    spaceId: proposal.spaceId,
    operation: proposal.operation,
    actionTypeId: proposal.actionTypeId,
    actionTypeVersion: proposal.actionTypeVersion,
    executorBinding: proposal.executorBinding,
    realWriteEnvironmentFlag: proposal.realWriteEnvironmentFlag,
    status: "ready_for_retry",
    attempt: 0,
    maxAttempts: 3,
    createdAt: "2026-07-28T00:02:00.000Z",
    updatedAt: "2026-07-28T00:02:00.000Z",
    readinessBlockers: [],
    readinessWarnings: [],
    realWriteEnabled: true,
    executorAttached: true,
    executorDryRun
  };
}

function functionRun(outputs: Record<string, unknown>): LogicFunctionRunResponse {
  return {
    ok: true,
    run: {
      runId: "run-1",
      functionId: "logic.resolve-ticket",
      functionVersion: "1.2.0",
      status: "completed",
      mode: "read_only",
      actor: "user-1",
      startedAt: "2026-07-28T00:00:00.000Z",
      completedAt: "2026-07-28T00:00:01.000Z",
      input: {},
      outputs,
      blocks: [],
      trace: [],
      problems: [],
      proposalRequired: false,
      audit: {
        toolCalls: 0,
        actionProposals: 0,
        llmBlocks: 0
      }
    }
  };
}
