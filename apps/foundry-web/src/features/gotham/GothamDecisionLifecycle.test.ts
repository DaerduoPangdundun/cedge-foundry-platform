import { describe, expect, it } from "vitest";
import type { WriteProposalRecord } from "#shared/actions";
import { decisionLifecycleModel } from "./GothamDecisionLifecycle";

describe("Gotham decision lifecycle", () => {
  it("keeps the active governed proposal ahead of newer terminal history", () => {
    const pending = proposal("draft", "2026-07-22T10:00:00.000Z");
    const rejected = proposal("rejected", "2026-07-22T12:00:00.000Z");

    const model = decisionLifecycleModel(
      { proposals: [rejected, pending] },
      [{ status: "available", total: 5_554 }]
    );

    expect(model.proposalId).toBe(pending.proposalId);
    expect(model.stages.map((stage) => stage.state)).toEqual([
      "complete",
      "complete",
      "complete",
      "current",
      "locked",
      "locked",
      "locked"
    ]);
  });

  it("marks every stage complete only when all persisted artifacts exist", () => {
    const governed = {
      ...proposal("approved", "2026-07-22T10:00:00.000Z"),
      shadowExecution: { shadowExecutionId: "shadow-one" } as WriteProposalRecord["shadowExecution"],
      outcomeObservations: [{ observationId: "outcome-one" }] as WriteProposalRecord["outcomeObservations"],
      decisionReviews: [{ reviewId: "review-one" }] as WriteProposalRecord["decisionReviews"]
    };

    const model = decisionLifecycleModel(
      { proposals: [governed] },
      [{ status: "available", total: 1 }]
    );

    expect(model.stages.map((stage) => stage.state)).toEqual(Array(7).fill("complete"));
  });

  it("makes downstream stages unavailable after a rejected proposal", () => {
    const model = decisionLifecycleModel(
      { proposals: [proposal("rejected", "2026-07-22T10:00:00.000Z")] },
      [{ status: "available", total: 1 }]
    );

    expect(model.stages.map((stage) => stage.state)).toEqual([
      "complete",
      "complete",
      "complete",
      "unavailable",
      "unavailable",
      "unavailable",
      "unavailable"
    ]);
  });

  it("keeps approval and downstream stages unavailable after requester withdrawal", () => {
    const model = decisionLifecycleModel(
      { proposals: [proposal("withdrawn", "2026-07-22T10:00:00.000Z")] },
      [{ status: "available", total: 1 }]
    );

    expect(model.stages.slice(3).map((stage) => stage.state)).toEqual(Array(4).fill("unavailable"));
  });

  it("does not invent progress when evidence and proposals are absent", () => {
    const model = decisionLifecycleModel(
      { proposals: [] },
      [{ status: "unavailable", total: 0 }]
    );

    expect(model.stages.map((stage) => stage.state)).toEqual([
      "current",
      "locked",
      "locked",
      "locked",
      "locked",
      "locked",
      "locked"
    ]);
  });
});

function proposal(status: WriteProposalRecord["status"], createdAt: string): WriteProposalRecord {
  return {
    proposalId: `proposal-${status}-${createdAt}`,
    title: status,
    question: status,
    operation: "unknown",
    target: "ontology-object",
    evidencePreview: [],
    status,
    mode: "write_proposed",
    riskLevel: "medium",
    rationale: "test proposal",
    simulationEvidence: {
      candidateRunId: `run-${status}`,
      eventIds: [],
      metricIds: [],
      profileBinding: {
        profileId: "test.profile/v1",
        profileVersion: "1",
        inputSchemaVersion: "1",
        executionMode: "inline",
        rulePack: { id: "test.rules", version: "1" },
        parametersHash: "sha256:test"
      }
    },
    actions: [],
    approvalRequired: true,
    blockedReason: "",
    createdAt
  };
}
