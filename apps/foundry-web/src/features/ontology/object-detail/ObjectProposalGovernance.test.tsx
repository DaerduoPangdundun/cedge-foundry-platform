// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OntologyWorkingState } from "#shared/ontology";
import { createI18n } from "../../../i18n";
import { ObjectProposalGovernance, objectProposalWorkingStates } from "./ObjectProposalGovernance";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({ text, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { text?: ReactNode }) => React.createElement("button", props, text),
    Callout: ({ children, title, ...props }: HTMLAttributes<HTMLDivElement> & { title?: ReactNode }) => React.createElement("section", props, React.createElement("h3", null, title), children),
    Icon: ({ icon }: { icon?: string }) => React.createElement("span", { "data-icon": icon }),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", null, children)
  };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("ObjectProposalGovernance", () => {
  it("selects only pending proposals for the current object and project", () => {
    const current = workingState({ workingStateId: "draft-current", updatedAt: "2026-08-24T02:00:00.000Z" });
    const older = workingState({ workingStateId: "draft-older", updatedAt: "2026-08-24T01:00:00.000Z" });
    const otherProject = workingState({ workingStateId: "draft-other", projectId: "project-b" });
    const published = workingState({ workingStateId: "draft-published", phase: "published" });

    expect(objectProposalWorkingStates({
      objectTypeId: "Asset",
      projectId: "project-a",
      workingStates: [older, otherProject, published, current]
    }).map((state) => state.workingStateId)).toEqual(["draft-current", "draft-older"]);
  });

  it("shows independent approval and authoritative merge-check evidence and opens the proposal", () => {
    const onOpenReviewDraft = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <ObjectProposalGovernance
          i18n={createI18n("en-US")}
          objectTypeId="Asset"
          projectId="project-a"
          workingStates={[workingState({ workingStateId: "draft-current" })]}
          onOpenReviewDraft={onOpenReviewDraft}
        />
      );
    });

    expect(container.textContent).toContain("Governance pipeline");
    expect(container.textContent).toContain("Author: author-1");
    expect(container.textContent).toContain("1/1 approvals");
    expect(container.textContent).toContain("reviewer must be different from the author");
    expect(container.textContent).toContain("Ready to merge");
    expect(container.textContent).toContain("Validation: Passed");
    act(() => container?.querySelector("button")?.click());
    expect(onOpenReviewDraft).toHaveBeenCalledWith("draft-current");
  });
});

function workingState(overrides: Partial<OntologyWorkingState> = {}): OntologyWorkingState {
  return {
    workingStateId: "draft-asset",
    draftKind: "ontology_object_type",
    title: "Update Asset",
    projectId: "project-a",
    baseVersion: "ontology-v1",
    currentVersion: "ontology-v1",
    workingVersion: "working-v2",
    revision: 2,
    phase: "in_review",
    stale: false,
    rebaseRequired: false,
    affectedResources: [{ kind: "object_type", id: "Asset", projectId: "project-a" }],
    changes: {},
    conflicts: [],
    breakingChanges: [],
    schemaMigrationIssues: [],
    protectionPolicies: [{
      policyId: "object-type:Asset",
      resource: { kind: "object_type", id: "Asset", projectId: "project-a" },
      permissionModel: "project",
      protected: true,
      requiredApprovals: 1,
      requireDistinctApprover: true
    }],
    resourceReviews: [{
      resource: { kind: "object_type", id: "Asset", projectId: "project-a" },
      reviewer: "reviewer-1",
      decision: "approved",
      decidedAt: "2026-08-24T01:30:00.000Z"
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
    canRequestReview: false,
    canPublish: true,
    createdAt: "2026-08-24T01:00:00.000Z",
    updatedAt: "2026-08-24T02:00:00.000Z",
    createdBy: "author-1",
    ...overrides
  };
}
