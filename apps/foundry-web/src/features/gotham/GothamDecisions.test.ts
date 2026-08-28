import { describe, expect, it } from "vitest";
import type { WriteProposalRecord } from "#shared/actions";
import type {
  PlatformOperationalApplicationDecisionAction,
  PlatformOperationalApplicationSituationSource
} from "#shared/applications";
import {
  partitionDecisionProposals,
  proposalOutcomeState,
  proposalPrimaryObjectFocus,
  proposalShadowState
} from "./GothamDecisions";

describe("Gotham decision proposal queue", () => {
  it("keeps actionable governance work ahead of terminal history", () => {
    const proposals = [
      proposal("executed", "low", "2026-07-22T12:00:00.000Z"),
      proposal("draft", "high", "2026-07-22T10:00:00.000Z"),
      proposal("failed", "low", "2026-07-22T09:00:00.000Z"),
      proposal("approved", "medium", "2026-07-22T11:00:00.000Z"),
      proposal("rejected", "medium", "2026-07-22T13:00:00.000Z")
    ];

    const result = partitionDecisionProposals(proposals);

    expect(result.active.map((item) => item.status)).toEqual(["failed", "draft", "approved"]);
    expect(result.terminal.map((item) => item.status)).toEqual(["rejected", "executed"]);
  });

  it("keeps shadow execution distinct from approval and real execution", () => {
    const draft = { ...proposal("draft", "medium", "2026-07-22T10:00:00.000Z"), simulationEvidence: simulationEvidence() };
    expect(proposalShadowState(draft)).toBe("awaiting_approval");
    expect(proposalShadowState({ ...draft, status: "approved" })).toBe("ready");
    expect(proposalShadowState({ ...draft, status: "rejected" })).toBe("unavailable");
    expect(proposalShadowState({
      ...draft,
      status: "approved",
      shadowExecution: { shadowExecutionId: "shadow-one" } as WriteProposalRecord["shadowExecution"]
    })).toBe("recorded");
    expect(proposalShadowState(proposal("approved", "medium", "2026-07-22T10:00:00.000Z"))).toBe("not_applicable");
  });

  it("keeps authoritative observation and independent review as distinct post-shadow states", () => {
    const shadowExecution = { shadowExecutionId: "shadow-one" } as WriteProposalRecord["shadowExecution"];
    expect(proposalOutcomeState({})).toBe("not_available");
    expect(proposalOutcomeState({ shadowExecution })).toBe("awaiting_observation");
    expect(proposalOutcomeState({
      shadowExecution,
      outcomeObservations: [{ observationId: "outcome-one" }] as WriteProposalRecord["outcomeObservations"]
    })).toBe("observed");
    expect(proposalOutcomeState({
      shadowExecution,
      outcomeObservations: [{ observationId: "outcome-one" }] as WriteProposalRecord["outcomeObservations"],
      decisionReviews: [{ reviewId: "review-one" }] as WriteProposalRecord["decisionReviews"]
    })).toBe("reviewed");
  });

  it("resolves a governed Proposal target only through its published object-ref contract", () => {
    const item = {
      objectSetId: "object-set-port-calls",
      operationalRole: "event",
      title: "Port Call One",
      record: { objectTypeId: "PortCall", objectId: "port-call-one", properties: {} }
    } as PlatformOperationalApplicationSituationSource["items"][number];
    const sources = [{
      objectSetId: "object-set-port-calls",
      label: "Port calls",
      operationalRole: "event",
      required: true,
      status: "available",
      total: 1,
      returned: 1,
      items: [item, { ...item, bindingId: "second-binding" }]
    }] as PlatformOperationalApplicationSituationSource[];
    const actions = [{
      actionTypeId: "action-one",
      label: "Resolve readiness",
      required: true,
      status: "available",
      definition: {
        id: "action-one",
        parameters: [{ id: "subject", label: "Subject", type: "object_ref", required: true, objectType: "PortCall" }]
      }
    }] as PlatformOperationalApplicationDecisionAction[];

    expect(proposalPrimaryObjectFocus({
      actionTypeId: "action-one",
      executionTarget: {
        kind: "saved_object_set",
        savedObjectSetId: "object-set-port-calls",
        total: 1,
        objectIdPreview: ["port-call-one"]
      },
      operation: "unknown",
      parameters: { subject: "port-call-one" }
    }, actions, sources)).toBe(item);
    expect(proposalPrimaryObjectFocus({
      actionTypeId: "action-one",
      executionTarget: {
        kind: "saved_object_set",
        savedObjectSetId: "object-set-port-calls",
        total: 1,
        objectIdPreview: ["port-call-one"]
      },
      operation: "unknown",
      parameters: { subject: "unlisted-port-call" }
    }, actions, sources)).toBeUndefined();

    expect(proposalPrimaryObjectFocus({
      actionTypeId: "action-one",
      executionTarget: {
        kind: "saved_object_set",
        savedObjectSetId: "object-set-port-calls",
        total: 1,
        objectIdPreview: ["port-call-one"],
        objectPreview: [{ objectTypeId: "PortCall", objectId: "port-call-one", displayName: "Port Call One" }]
      },
      operation: "unknown",
      parameters: { subject: "port-call-one" }
    }, actions, [{ ...sources[0]!, returned: 0, items: [] }])).toBeUndefined();
  });
});

function simulationEvidence(): NonNullable<WriteProposalRecord["simulationEvidence"]> {
  return {
    candidateRunId: "run-one",
    eventIds: [],
    metricIds: [],
    profileBinding: {
      profileId: "maritime.port_call_decision/v2",
      profileVersion: "2",
      inputSchemaVersion: "1",
      executionMode: "inline",
      rulePack: { id: "maritime.port_call_constraints", version: "1" },
      parametersHash: "sha256:parameters"
    }
  };
}

function proposal(
  status: WriteProposalRecord["status"],
  riskLevel: WriteProposalRecord["riskLevel"],
  createdAt: string
): WriteProposalRecord {
  return {
    proposalId: `${status}-${createdAt}`,
    title: status,
    question: status,
    operation: "unknown",
    target: "ontology-object",
    evidencePreview: [],
    status,
    mode: "write_proposed",
    riskLevel,
    rationale: "test proposal",
    actions: [],
    approvalRequired: true,
    blockedReason: "",
    createdAt
  };
}
