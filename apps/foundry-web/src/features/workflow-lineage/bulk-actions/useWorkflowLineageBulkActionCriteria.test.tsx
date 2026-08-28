// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { WorkflowLineageActionCriteriaCandidate } from "./WorkflowLineageBulkActionCriteriaDialog";
import { useWorkflowLineageBulkActionCriteria } from "./useWorkflowLineageBulkActionCriteria";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const apiMock = vi.hoisted(() => ({ apiPost: vi.fn() }));

vi.mock("../../../shared/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../../shared/api")>(),
  apiPost: apiMock.apiPost
}));

type HookResult<T> = { readonly current: T; unmount: () => void };
const mountedHooks: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.apiPost.mockResolvedValue({ draft: { draftId: "criteria-draft-1" } });
});

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
  vi.clearAllMocks();
});

describe("useWorkflowLineageBulkActionCriteria", () => {
  it("creates governed action drafts with the selected submission policy", async () => {
    const onNavigate = vi.fn();
    const onReload = vi.fn().mockResolvedValue(undefined);
    const onSelect = vi.fn();
    const hook = renderHook(() => useWorkflowLineageBulkActionCriteria({
      currentProjectId: "project-1",
      i18n: createI18n("en-US"),
      onNavigate,
      onReload,
      onSelect
    }));

    act(() => hook.current.openDialog([actionCandidate()]));
    act(() => hook.current.setScope("group"));
    act(() => hook.current.setSubmitterMode("specific_submitters"));
    await act(async () => hook.current.createDrafts());

    expect(apiMock.apiPost).toHaveBeenCalledWith("/api/foundry-config/drafts", expect.objectContaining({
      kind: "action_type",
      payload: expect.objectContaining({
        submissionCriteria: expect.objectContaining({ scope: "group", submitterMode: "specific_submitters" })
      }),
      projectId: "project-1"
    }));
    expect(hook.current.candidates[0]).toMatchObject({
      createdDraft: { draftId: "criteria-draft-1" },
      selected: false,
      state: "created"
    });
    expect(onReload).toHaveBeenCalledTimes(1);

    act(() => hook.current.openDraft(hook.current.candidates[0]!));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "criteria-draft-1", type: "foundryConfigDraft" }));
    expect(onNavigate).toHaveBeenCalledWith("ontology");
  });

  it("does not create unscoped criteria drafts", async () => {
    const hook = renderHook(() => useWorkflowLineageBulkActionCriteria({
      currentProjectId: null,
      i18n: createI18n("en-US"),
      onNavigate: vi.fn(),
      onReload: vi.fn().mockResolvedValue(undefined),
      onSelect: vi.fn()
    }));

    act(() => hook.current.openDialog([actionCandidate()]));
    await act(async () => hook.current.createDrafts());

    expect(apiMock.apiPost).not.toHaveBeenCalled();
    expect(hook.current.candidates[0]).toMatchObject({ selected: true, state: "ready" });
  });
});

function actionCandidate(): WorkflowLineageActionCriteriaCandidate {
  return {
    actionTypeId: "approve-order",
    projectId: "project-1",
    resourceId: "action-resource-1",
    resourceName: "Approve order",
    resourceType: "ontology-action-type",
    selected: true,
    sourceDraftId: "source-draft-1",
    sourcePayload: { guardrails: [] },
    state: "ready",
    title: "Approve order"
  };
}

function renderHook<T>(render: () => T): HookResult<T> {
  const host = document.createElement("div");
  document.body.append(host);
  const root: Root = createRoot(host);
  const result: { current?: T } = {};
  act(() => root.render(<HookHarness render={render} result={result} />));
  const unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  const hook = {
    get current() {
      if (result.current === undefined) throw new Error("Hook did not render.");
      return result.current;
    },
    unmount
  };
  mountedHooks.push(hook);
  return hook;
}

function HookHarness<T>({ render, result }: { render: () => T; result: { current?: T } }) {
  result.current = render();
  return null;
}
