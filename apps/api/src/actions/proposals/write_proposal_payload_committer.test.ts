import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import { createPlatformWriteProposalServices } from "./write_proposal_service.js";

describe("Action payload commit lifecycle", () => {
  it("commits attachment and media payloads only after the object executor succeeds", async () => {
    const calls: string[] = [];
    const action = actionType();
    const services = createPlatformWriteProposalServices({
      objectWriteAuthorizer: async () => ({ blockers: [] }),
      actionTypes: () => [action],
      realWriteEnabled: () => true,
      executor: {
        name: "test-object-executor",
        dryRun: async (proposal) => ({
          ok: true,
          checkedAt: new Date().toISOString(),
          executorName: "test-object-executor",
          operation: proposal.operation,
          mutationSubmitted: false,
          realWriteEnabled: true,
          blockers: [],
          warnings: []
        }),
        execute: async (outbox) => {
          calls.push("object-write");
          return {
            ok: true,
            executed: true,
            executedAt: new Date().toISOString(),
            executorName: "test-object-executor",
            operation: outbox.operation,
            mutationSubmitted: true,
            retryable: false,
            blockers: [],
            warnings: []
          };
        }
      },
      payloadCommitter: {
        name: "test-payload-committer",
        async commit() {
          calls.push("payload-commit");
        }
      }
    });
    if (!services.writeProposals || !services.writeExecutions) {
      throw new Error("write proposal services are unavailable");
    }
    const tenant = {
      organizationId: "org-a",
      spaceId: "space-a",
      projectId: "project-a"
    };
    const created = await services.writeProposals.create({
      ...tenant,
      question: "Update the object",
      actionTypeId: action.id,
      operation: "update_document",
      requestedBy: "operator-a",
      parameters: { object: { objectTypeId: "Document", objectId: "doc-1" }, title: "Updated" }
    }, action);
    assert.deepEqual(calls, []);
    await services.writeProposals.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal"
    }, { ...tenant, actor: "reviewer-a" });
    await services.writeExecutions.execute(created.proposal.proposalId, {
      approvalSecret: "test-secret",
      confirmRealWrite: true
    }, { ...tenant, actor: "operator-a" });
    assert.deepEqual(calls, []);
    const drained = await services.writeExecutions.drainOutbox!(
      { limit: 10, force: true },
      { ...tenant, actor: "operator-a" },
      { resolvePrincipal: async (principalId) => ({ id: principalId, source: "verified_session" }) }
    );
    assert.equal(drained.outbox[0]?.status, "executed");
    assert.deepEqual(calls, ["object-write", "payload-commit"]);
  });

  it("does not commit staged payloads when the object executor fails", async () => {
    let commits = 0;
    const action = actionType();
    const services = createPlatformWriteProposalServices({
      objectWriteAuthorizer: async () => ({ blockers: [] }),
      actionTypes: () => [action],
      realWriteEnabled: () => true,
      executor: {
        name: "failing-object-executor",
        dryRun: async (proposal) => ({
          ok: true,
          checkedAt: new Date().toISOString(),
          executorName: "failing-object-executor",
          operation: proposal.operation,
          mutationSubmitted: false,
          realWriteEnabled: true,
          blockers: [],
          warnings: []
        }),
        execute: async (outbox) => ({
          ok: false,
          executed: false,
          executedAt: new Date().toISOString(),
          executorName: "failing-object-executor",
          operation: outbox.operation,
          mutationSubmitted: false,
          retryable: false,
          blockers: ["object write failed"],
          warnings: []
        })
      },
      payloadCommitter: {
        name: "test-payload-committer",
        async commit() {
          commits += 1;
        }
      }
    });
    if (!services.writeProposals || !services.writeExecutions) {
      throw new Error("write proposal services are unavailable");
    }
    const tenant = { organizationId: "org-a", spaceId: "space-a", projectId: "project-a" };
    const created = await services.writeProposals.create({
      ...tenant,
      question: "Update the object",
      actionTypeId: action.id,
      operation: "update_document",
      requestedBy: "operator-a",
      parameters: { object: { objectTypeId: "Document", objectId: "doc-1" }, title: "Updated" }
    }, action);
    await services.writeProposals.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal"
    }, { ...tenant, actor: "reviewer-a" });
    await services.writeExecutions.execute(created.proposal.proposalId, {
      approvalSecret: "test-secret",
      confirmRealWrite: true
    }, { ...tenant, actor: "operator-a" });
    const drained = await services.writeExecutions.drainOutbox!(
      { limit: 10, force: true },
      { ...tenant, actor: "operator-a" },
      { resolvePrincipal: async (principalId) => ({ id: principalId, source: "verified_session" }) }
    );
    assert.equal(drained.outbox[0]?.status, "failed");
    assert.equal(commits, 0);
  });

  it("discards staged payloads when a proposal is rejected", async () => {
    const discarded: string[] = [];
    const action = actionType();
    const services = createPlatformWriteProposalServices({
      actionTypes: () => [action],
      payloadCommitter: {
        name: "test-payload-committer",
        async commit() {},
        async discard(proposal, reason) {
          discarded.push(`${proposal.proposalId}:${reason}`);
        }
      }
    });
    if (!services.writeProposals) throw new Error("write proposal service is unavailable");
    const tenant = { organizationId: "org-a", spaceId: "space-a", projectId: "project-a" };
    const created = await services.writeProposals.create({
      ...tenant,
      question: "Update the object",
      actionTypeId: action.id,
      operation: "update_document",
      requestedBy: "operator-a",
      parameters: { object: { objectTypeId: "Document", objectId: "doc-1" }, title: "Updated" }
    }, action);
    await services.writeProposals.reject(created.proposal.proposalId, {
      attestation: "decide_as_current_principal",
      reason: "Not approved"
    }, { ...tenant, actor: "reviewer-a" });
    assert.deepEqual(discarded, [`${created.proposal.proposalId}:rejected`]);
  });
});

function actionType(): ActionTypeDefinition {
  return {
    id: "update-document-payload",
    version: "1.0.0",
    title: "Update document payload",
    description: "",
    operation: "update_document",
    objectTypes: ["Document"],
    ontology: {
      primaryObjectType: "Document",
      affectedObjectTypes: ["Document"],
      effectObjectTypes: ["Document"]
    },
    riskLevel: "medium",
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: "TEST_REAL_WRITE_ENABLED",
    parameters: [
      { id: "object", label: "Object", type: "object_ref", objectType: "Document", required: true },
      { id: "title", label: "Title", type: "string", required: true }
    ],
    validationRules: [],
    effects: [{
      id: "update-document",
      kind: "update",
      target: "Document",
      objectParameterId: "object",
      description: "Update document",
      propertyMappings: [{
        propertyId: "title",
        value: { source: "parameter", parameterId: "title" }
      }]
    }],
    requiredToolboxes: [],
    guardrails: []
  };
}
