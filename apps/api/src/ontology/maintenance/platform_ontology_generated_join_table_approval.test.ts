import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import { generatedJoinTableCandidatePayload } from "./platform_ontology_generated_join_table_approval.js";

describe("generated join edge candidate approval contract", () => {
  it("accepts only the relational v2 candidate identity", () => {
    const payload = generatedJoinTableCandidatePayload(approval({
      kind: "generated_join_edge_candidate_v2",
      projectId: "project-one",
      resourceId: "join-one",
      linkId: "asset-work-order",
      candidateId: "candidate-one",
      baseRevision: 41,
      mutationCount: 500_000,
      contentDigest: "a".repeat(64),
      requestedAt: "2026-08-21T00:00:00.000Z"
    }));
    assert.equal(payload?.candidateId, "candidate-one");
    assert.equal(payload?.mutationCount, 500_000);
  });

  it("retires the whole-file v1 approval payload without a fallback", () => {
    assert.equal(generatedJoinTableCandidatePayload(approval({
      kind: "generated_join_table_candidate_v1",
      projectId: "project-one",
      resourceId: "join-one",
      candidateTransactionId: "file-transaction"
    })), null);
  });

  it("rejects unsafe revision and mutation counters", () => {
    assert.equal(generatedJoinTableCandidatePayload(approval({
      kind: "generated_join_edge_candidate_v2",
      projectId: "project-one",
      resourceId: "join-one",
      linkId: "asset-work-order",
      candidateId: "candidate-one",
      baseRevision: -1,
      mutationCount: 1,
      contentDigest: "b".repeat(64),
      requestedAt: "2026-08-21T00:00:00.000Z"
    })), null);
  });
});

function approval(payload: Record<string, unknown>): ControlPanelApprovalRecord {
  return {
    approvalId: "approval-one",
    kind: "control_panel_approval",
    moduleId: "approvals",
    title: "Generated join edge candidate",
    status: "pending",
    createdAt: "2026-08-21T00:00:00.000Z",
    requestedAt: "2026-08-21T00:00:00.000Z",
    updatedAt: "2026-08-21T00:00:00.000Z",
    payload
  };
}
