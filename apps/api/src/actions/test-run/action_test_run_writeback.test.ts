import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WriteProposalRecord } from "#shared/actions";
import type { PlatformActionSideEffectDispatcher } from "../proposals/write_proposal_service.js";
import {
  applyWritebackResponses,
  createActionTestRunWritebackExecutor
} from "./action_test_run_writeback.js";

describe("Action Test Run writeback phase", () => {
  it("accepts only a completed live webhook response and never submits an Ontology mutation", async () => {
    let observedOutboxWriteEnabled: boolean | undefined;
    const dispatcher: PlatformActionSideEffectDispatcher = {
      name: "fixture",
      dispatch: async (input) => {
        observedOutboxWriteEnabled = input.outbox.realWriteEnabled;
        return {
          ok: true,
          completedAt: "2026-08-23T00:00:01.000Z",
          dispatcherName: "data-connection-webhook",
          retryable: false,
          blockers: [],
          warnings: [],
          outputPreview: {
            operationId: "operation-1",
            webhookDispatch: {
              dryRun: false,
              statusCode: 200,
              responseBody: { result: { externalId: "EXT-7" } }
            }
          }
        };
      }
    };
    const execution = await createActionTestRunWritebackExecutor(dispatcher).execute({
      effect: writebackEffect(),
      proposal: proposal(),
      principal: { id: "operator" }
    });
    assert.equal(observedOutboxWriteEnabled, false);
    assert.equal(execution.ok, true);
    assert.equal(execution.externalCallSubmitted, true);
    assert.equal(execution.mutationSubmitted, false);
    assert.equal(execution.result?.statusCode, 200);
    assert.match(execution.result?.responseDigest ?? "", /^sha256:/);
  });

  it("rejects a validation-only dry-run because it did not compute the writeback response", async () => {
    const dispatcher: PlatformActionSideEffectDispatcher = {
      name: "fixture",
      dispatch: async () => ({
        ok: true,
        completedAt: "2026-08-23T00:00:01.000Z",
        dispatcherName: "data-connection-webhook",
        retryable: false,
        blockers: [],
        warnings: [],
        outputPreview: {
          operationId: "operation-1",
          webhookDispatch: { dryRun: true }
        }
      })
    };
    const execution = await createActionTestRunWritebackExecutor(dispatcher).execute({
      effect: writebackEffect(),
      proposal: proposal(),
      principal: { id: "operator" }
    });
    assert.equal(execution.ok, false);
    assert.equal(execution.externalCallSubmitted, true);
    assert.match(execution.blockers.join(" "), /no valid immutable execution result/);
  });

  it("injects a selected JSON response path and fails closed when the path is absent", () => {
    const input = proposal();
    input.actions[0]!.payloadPreview = {
      externalId: {
        kind: "action_writeback_response",
        webhookEffectId: "writeback",
        outputPath: ["result", "externalId"]
      }
    };
    const resolved = applyWritebackResponses(input, [{
      effectId: "writeback",
      webhookId: "external-erp",
      operationId: "operation-1",
      statusCode: 200,
      responseDigest: "sha256:response",
      responseBody: { result: { externalId: "EXT-7" } }
    }]);
    assert.deepEqual(resolved.actions[0]?.payloadPreview, { externalId: "EXT-7" });
    assert.throws(() => applyWritebackResponses(input, [{
      effectId: "writeback",
      webhookId: "external-erp",
      operationId: "operation-2",
      statusCode: 200,
      responseDigest: "sha256:response",
      responseBody: { result: {} }
    }]), /missing output path/);
  });
});

function writebackEffect() {
  return {
    id: "writeback",
    kind: "webhook" as const,
    target: "PortCall",
    description: "Reserve port call",
    webhook: { webhookId: "external-erp", mode: "writeback" as const, inputMappings: [] }
  };
}

function proposal(): WriteProposalRecord {
  return {
    proposalId: "test-run-1",
    projectId: "project-one",
    organizationId: "org-one",
    spaceId: "space-one",
    requestedBy: "operator",
    createdAt: "2026-08-23T00:00:00.000Z",
    status: "draft",
    mode: "write_proposed",
    riskLevel: "high",
    title: "Update port call",
    question: "test",
    operation: "unknown",
    actionTypeId: "action:port-call:update",
    actionTypeVersion: "7",
    executorBinding: { name: "logic_function", supported: true, notes: [] },
    target: "PortCall",
    rationale: "test",
    evidencePreview: [],
    actions: [{
      id: "compute",
      label: "Compute",
      permission: "write",
      target: "PortCall",
      payloadPreview: {},
      riskLevel: "high"
    }],
    approvalRequired: true,
    separationOfDuties: true,
    blockedReason: "test"
  };
}
