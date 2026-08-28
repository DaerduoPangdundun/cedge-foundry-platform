// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OntologyWorkingState } from "#shared/ontology";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { ProposalWorkspacePanel } from "./ProposalWorkspacePanels";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({ children, text, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { text?: ReactNode }) =>
      React.createElement("button", props, children ?? text),
    Callout: ({ children, title }: { children?: ReactNode; title?: ReactNode }) =>
      React.createElement("div", null, title, children),
    Icon: ({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) =>
      React.createElement("span", { "data-icon": icon, ...props }),
    Intent: { DANGER: "danger", SUCCESS: "success", WARNING: "warning" },
    Spinner: () => React.createElement("span", null, "loading"),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", null, children)
  };
});

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  container = null;
  root = null;
  vi.unstubAllGlobals();
});

describe("ProposalWorkspacePanel", () => {
  it("renders branch index readiness only from the authoritative preview endpoint", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("/api/v1/ontology/working-states/working-one/preview-status?projectId=project-one");
      return new Response(JSON.stringify({
        ok: true,
        kind: "ontology_working_state_preview_status",
        generatedAt: "2026-08-23T12:00:00.000Z",
        workingStateId: "working-one",
        branchId: "proposal-branch",
        status: "ready",
        source: "global_branching",
        objectTypes: [{ objectTypeId: "Asset", indexed: true }],
        catalogRevision: "catalog-v17"
      }), { status: 200, headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    await render("preview");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container?.textContent).toContain("Metadata validated");
    expect(container?.textContent).toContain("Indexed in branch");
    expect(container?.textContent).toContain("catalog-v17");
  });

  it("loads the authoritative working-state history for the changelog", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("/api/v1/ontology/working-states/working-one/history?limit=200&projectId=project-one");
      return new Response(JSON.stringify({
        ok: true,
        kind: "ontology_working_state_history",
        generatedAt: "2026-08-23T12:00:00.000Z",
        workingStateId: "working-one",
        events: [{
          eventId: "event-one",
          eventType: "ontology.working_state.review-requested",
          workingStateId: "working-one",
          actor: "reviewer-one",
          createdAt: "2026-08-23T11:00:00.000Z",
          payload: {}
        }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    await render("changelog");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container?.textContent).toContain("Review requested");
    expect(container?.textContent).toContain("reviewer-one");
    expect(container?.textContent).toContain("ontology.working_state.review-requested");
  });
});

async function render(activeTab: "preview" | "changelog") {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ProposalWorkspacePanel
          activeTab={activeTab}
          drafts={[]}
          projectId="project-one"
          workingStates={[workingState()]}
        />
      </I18nProvider>
    );
    await Promise.resolve();
    await Promise.resolve();
  });
}

function workingState(): OntologyWorkingState {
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
    affectedResources: [{ kind: "object_type", id: "Asset", label: "Asset" }],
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
    createdBy: "author-one"
  };
}
