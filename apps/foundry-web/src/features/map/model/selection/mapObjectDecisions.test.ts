import type { PlatformOperationalApplicationDecisionsResponse } from "#shared/applications";
import { describe, expect, it } from "vitest";
import { mapObjectDecisionProjection } from "./mapObjectDecisions";

describe("Map object decision projection", () => {
  it("keeps only compatible decision paths and proposals with exact object evidence", () => {
    const projection = mapObjectDecisionProjection(decisions(), {
      objectTypeId: "PortCall",
      objectId: "port-call:one"
    });

    expect(projection.availableActions.map((action) => action.actionTypeId))
      .toEqual(["assess-port-call"]);
    expect(projection.proposals.map((proposal) => proposal.proposalId))
      .toEqual(["proposal:one", "proposal:set"]);
  });

  it("does not associate free text or another object type with the selected object", () => {
    const response = decisions();
    response.proposals = [{
      ...response.proposals[0]!,
      proposalId: "proposal:unproven",
      parameters: undefined,
      executionTarget: { kind: "free_text", target: "port-call:one" }
    }];

    expect(mapObjectDecisionProjection(response, {
      objectTypeId: "PortCall",
      objectId: "port-call:one"
    }).proposals).toEqual([]);
  });
});

function decisions(): PlatformOperationalApplicationDecisionsResponse {
  const portCallAction = {
    actionTypeId: "assess-port-call",
    label: "Assess port call",
    required: true,
    status: "available" as const,
    definition: {
      id: "assess-port-call",
      title: "Assess port call",
      riskLevel: "medium",
      ontology: {
        primaryObjectType: "PortCall",
        affectedObjectTypes: ["PortCall", "DecisionOption"]
      },
      parameters: [{
        id: "portCall",
        type: "object_ref",
        objectType: "PortCall"
      }]
    }
  };
  const vesselAction = {
    ...portCallAction,
    actionTypeId: "review-vessel",
    definition: {
      ...portCallAction.definition,
      id: "review-vessel",
      ontology: {
        primaryObjectType: "Vessel",
        affectedObjectTypes: ["Vessel"]
      },
      parameters: [{
        id: "vessel",
        type: "object_ref",
        objectType: "Vessel"
      }]
    }
  };
  const proposal = {
    proposalId: "proposal:one",
    projectId: "project-one",
    createdAt: "2026-07-30T00:00:00.000Z",
    status: "draft",
    mode: "write_proposed",
    riskLevel: "medium",
    title: "Assess port call",
    question: "Assess?",
    operation: "assess-port-call",
    actionTypeId: "assess-port-call",
    target: "PortCall",
    rationale: "Evidence-backed assessment",
    parameters: { portCall: "port-call:one" },
    evidencePreview: [],
    actions: [],
    approvalRequired: true,
    blockedReason: "review required"
  };
  return {
    ok: true,
    kind: "platform_operational_application_decisions",
    generatedAt: "2026-07-30T00:00:00.000Z",
    applicationId: "workshop:decision-center",
    applicationVersion: 1,
    scope: { projectId: "project-one" },
    projection: {
      mode: "current",
      coverage: "available",
      actions: "current",
      proposals: "current",
      diagnostics: []
    },
    state: "ready",
    summary: {
      actions: 2,
      availableActions: 2,
      unavailableActions: 0,
      proposals: 3,
      draft: 3,
      approved: 0,
      rejected: 0,
      withdrawn: 0,
      executed: 0,
      failed: 0,
      evidenceSources: 0,
      decisionSources: 1
    },
    actions: [portCallAction, vesselAction] as never,
    proposals: [
      proposal,
      {
        ...proposal,
        proposalId: "proposal:set",
        parameters: undefined,
        executionTarget: {
          kind: "saved_object_set",
          savedObjectSetId: "port-calls",
          objectTypeId: "PortCall",
          total: 1,
          objectIdPreview: ["port-call:one"]
        }
      },
      {
        ...proposal,
        proposalId: "proposal:other",
        parameters: { portCall: "port-call:two" }
      }
    ] as never,
    approvalQueue: {
      mode: "current",
      principal: { verified: true },
      summary: { pending: 3, ready: 0, blocked: 3, requesterConflicts: 0 },
      tasks: [],
      diagnostics: []
    },
    diagnostics: []
  };
}
