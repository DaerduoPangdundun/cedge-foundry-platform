import { describe, expect, it } from "vitest";
import type { OntologyWorkingState } from "#shared/ontology";
import type { FoundryConfigDraftRecord } from "../../../shared/types";
import {
  humanizeProposalEventType,
  proposalChangelogRows,
  proposalPreviewRows,
  proposalWorkspaceOverview
} from "./ProposalWorkspaceModel";

describe("ProposalWorkspaceModel", () => {
  it("projects authoritative owners, approval tasks, resources, and merge readiness", () => {
    const state = workingState({
      affectedResources: [
        { kind: "object_type", id: "Asset", projectId: "project-one" },
        { kind: "link_type", id: "asset-owner", projectId: "project-one" }
      ],
      protectionPolicies: [
        {
          policyId: "asset-policy",
          resource: { kind: "object_type", id: "Asset", projectId: "project-one" },
          permissionModel: "project",
          protected: true,
          requiredApprovals: 2,
          requireDistinctApprover: true
        }
      ],
      resourceReviews: [
        {
          resource: { kind: "object_type", id: "Asset", projectId: "project-one" },
          reviewer: "reviewer-one",
          decision: "approved",
          decidedAt: "2026-08-23T11:00:00.000Z"
        }
      ],
      proposal: { requestedBy: "author-one", reviewer: "reviewer-two" }
    });
    const overview = proposalWorkspaceOverview([draft()], [state]);

    expect(overview).toMatchObject({
      proposals: 1,
      affectedResources: 2,
      authors: ["author-one"],
      reviewers: ["reviewer-two", "reviewer-one"],
      approvedReviews: 1,
      requiredApprovals: 2,
      pendingApprovalTasks: 1,
      readyToMerge: false,
      latestUpdatedAt: "2026-08-23T12:00:00.000Z"
    });
  });

  it("never infers branch index readiness from passed validation", () => {
    const rows = proposalPreviewRows([workingState({
      affectedResources: [
        { kind: "object_type", id: "Asset", label: "Asset" },
        { kind: "link_type", id: "asset-owner" }
      ],
      mergeChecks: {
        projectPermissioning: "passed",
        conflicts: "passed",
        validation: "passed",
        schemaMigrations: "passed",
        approvals: "passed",
        ready: true
      }
    })]);

    expect(rows).toEqual([expect.objectContaining({
      resource: expect.objectContaining({ id: "Asset" }),
      validation: "passed",
      indexEvidence: "unavailable"
    })]);
  });

  it("projects ready preview evidence only from the authoritative branch catalog response", () => {
    const state = workingState();
    const rows = proposalPreviewRows([state], new Map([[
      state.workingStateId,
      {
        ok: true,
        kind: "ontology_working_state_preview_status",
        generatedAt: "2026-08-23T12:00:00.000Z",
        workingStateId: state.workingStateId,
        branchId: "proposal-branch",
        status: "ready",
        source: "global_branching",
        objectTypes: [{ objectTypeId: "Asset", indexed: true }],
        catalogRevision: "catalog-v17"
      }
    ]]));

    expect(rows[0]).toMatchObject({ indexEvidence: "ready", catalogRevision: "catalog-v17" });
  });

  it("sorts real history events newest first and humanizes only their event type", () => {
    const rows = proposalChangelogRows([
      {
        workingStateId: "working-one",
        workingStateTitle: "Asset proposal",
        events: [
          { eventId: "older", eventType: "ontology.working_state.created", workingStateId: "working-one", createdAt: "2026-08-23T10:00:00.000Z", payload: {} },
          { eventId: "newer", eventType: "ontology.working_state.review-requested", workingStateId: "working-one", createdAt: "2026-08-23T11:00:00.000Z", payload: {} }
        ]
      }
    ]);

    expect(rows.map((row) => row.eventId)).toEqual(["newer", "older"]);
    expect(humanizeProposalEventType(rows[0]!.eventType)).toBe("Review requested");
  });
});

function draft(): FoundryConfigDraftRecord {
  return {
    draftId: "working-one",
    kind: "ontology_object_type",
    title: "Asset proposal",
    status: "in_review",
    createdAt: "2026-08-23T09:00:00.000Z",
    updatedAt: "2026-08-23T12:00:00.000Z",
    createdBy: "author-one",
    projectId: "project-one",
    payload: { id: "Asset" },
    notes: []
  };
}

function workingState(overrides: Partial<OntologyWorkingState> = {}): OntologyWorkingState {
  return {
    workingStateId: "working-one",
    draftKind: "ontology_object_type",
    title: "Asset proposal",
    projectId: "project-one",
    baseVersion: "ontology-v1",
    branchId: "proposal-branch",
    currentVersion: "ontology-v2",
    workingVersion: "working-v3",
    revision: 3,
    phase: "in_review",
    stale: false,
    rebaseRequired: false,
    affectedResources: [{ kind: "object_type", id: "Asset", projectId: "project-one" }],
    changes: {},
    conflicts: [],
    breakingChanges: [],
    schemaMigrationIssues: [],
    protectionPolicies: [],
    resourceReviews: [],
    policyIssues: [],
    mergeChecks: {
      projectPermissioning: "passed",
      conflicts: "passed",
      validation: "passed",
      schemaMigrations: "passed",
      approvals: "pending",
      ready: false
    },
    canRequestReview: false,
    canPublish: false,
    createdAt: "2026-08-23T09:00:00.000Z",
    updatedAt: "2026-08-23T12:00:00.000Z",
    createdBy: "author-one",
    ...overrides
  };
}
