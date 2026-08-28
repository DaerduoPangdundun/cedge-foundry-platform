import { describe, expect, it } from "vitest";
import type {
  OntologyVersion,
  OntologyVersionsResponse,
  OntologyWorkingState,
  OntologyWorkingStateHistoryEvent
} from "#shared/ontology";
import { buildLinkTypeGovernanceModel } from "./LinkTypeGovernanceModel";

describe("LinkTypeGovernanceModel", () => {
  it("derives approval progress from the governed resource policy", () => {
    const model = buildLinkTypeGovernanceModel({
      linkTypeId: "decision-portcall",
      workingStates: [workingState()],
      versions: versions()
    });

    expect(model.pending?.workingStateId).toBe("draft-one");
    expect(model.approval).toMatchObject({
      state: "approved",
      approved: 1,
      required: 1,
      rejected: false,
      mergeReady: true
    });
  });

  it("keeps a rejected resource review publication-blocking", () => {
    const state = workingState({
      resourceReviews: [{
        resource: linkResource(),
        reviewer: "reviewer-two",
        decision: "rejected",
        decidedAt: "2026-07-28T02:00:00.000Z"
      }],
      mergeChecks: { ...workingState().mergeChecks, approvals: "failed", ready: false }
    });
    const model = buildLinkTypeGovernanceModel({
      linkTypeId: "decision-portcall",
      workingStates: [state],
      versions: versions()
    });

    expect(model.approval).toMatchObject({ state: "rejected", rejected: true, mergeReady: false });
  });

  it("verifies publication only when version and immutable audit identities agree", () => {
    const published = workingState({
      phase: "published",
      publishedVersion: "foundry-config-v1",
      publishedAt: "2026-07-28T03:00:00.000Z",
      updatedAt: "2026-07-28T03:00:00.000Z"
    });
    const version = ontologyVersion();
    const model = buildLinkTypeGovernanceModel({
      linkTypeId: "decision-portcall",
      workingStates: [published],
      versions: versions(version),
      publishedHistory: [publishEvent(version.versionId)]
    });

    expect(model.publication).toMatchObject({
      state: "verified",
      active: true,
      version: { versionId: version.versionId },
      issues: []
    });
  });

  it("fails closed when publication audit identity does not match", () => {
    const published = workingState({
      phase: "published",
      publishedVersion: "foundry-config-v1",
      publishedAt: "2026-07-28T03:00:00.000Z",
      updatedAt: "2026-07-28T03:00:00.000Z"
    });
    const version = ontologyVersion();
    const model = buildLinkTypeGovernanceModel({
      linkTypeId: "decision-portcall",
      workingStates: [published],
      versions: versions(version),
      publishedHistory: [publishEvent("ontology-wrong")]
    });

    expect(model.publication.state).toBe("incomplete");
    expect(model.publication.issues).toContain("publication_audit_missing_or_mismatched");
  });
});

function linkResource() {
  return { kind: "link_type" as const, id: "decision-portcall", label: "Decision case port call" };
}

function workingState(overrides: Partial<OntologyWorkingState> = {}): OntologyWorkingState {
  return {
    workingStateId: "draft-one",
    draftKind: "ontology",
    title: "Edit decision port call",
    projectId: "project-one",
    baseVersion: "ontology-base",
    currentVersion: "ontology-base",
    workingVersion: "draft-one:r2",
    revision: 2,
    phase: "in_review",
    stale: false,
    rebaseRequired: false,
    affectedResources: [linkResource()],
    changes: {},
    conflicts: [],
    breakingChanges: [],
    schemaMigrationIssues: [],
    protectionPolicies: [{
      policyId: "policy-one",
      resource: linkResource(),
      permissionModel: "project",
      protected: true,
      requiredApprovals: 1,
      requireDistinctApprover: true
    }],
    resourceReviews: [{
      resource: linkResource(),
      reviewer: "reviewer-one",
      decision: "approved",
      decidedAt: "2026-07-28T01:00:00.000Z"
    }],
    policyIssues: [],
    mergeChecks: {
      projectPermissioning: "passed",
      conflicts: "passed",
      validation: "passed",
      schemaMigrations: "passed",
      approvals: "passed",
      ready: true
    },
    canRequestReview: true,
    canPublish: true,
    createdAt: "2026-07-28T00:00:00.000Z",
    updatedAt: "2026-07-28T02:00:00.000Z",
    createdBy: "modeler",
    ...overrides
  };
}

function ontologyVersion(): OntologyVersion {
  return {
    versionId: "ontology-version-one",
    state: "active",
    registryBaseVersion: "ontology-base",
    contentHash: "a".repeat(64),
    workingStateId: "draft-one",
    workingStateRevision: 2,
    publishedAt: "2026-07-28T03:00:00.000Z",
    publishedBy: "publisher",
    affectedResources: [linkResource()],
    definitionCount: 1,
    sourceMappingIds: [],
    changeSet: { publishedVersion: "foundry-config-v1" }
  };
}

function versions(version?: OntologyVersion): OntologyVersionsResponse {
  return {
    ok: true,
    kind: "ontology_versions",
    generatedAt: "2026-07-28T03:00:01.000Z",
    ...(version ? { activeVersion: { versionId: version.versionId, activatedAt: version.publishedAt, activatedBy: version.publishedBy } } : {}),
    versions: version ? [version] : []
  };
}

function publishEvent(ontologyVersionId: string): OntologyWorkingStateHistoryEvent {
  return {
    eventId: "event-one",
    eventType: "draft.published",
    workingStateId: "draft-one",
    actor: "publisher",
    createdAt: "2026-07-28T03:00:00.000Z",
    payload: {
      ontologyVersionId,
      publishedVersion: "foundry-config-v1"
    }
  };
}
