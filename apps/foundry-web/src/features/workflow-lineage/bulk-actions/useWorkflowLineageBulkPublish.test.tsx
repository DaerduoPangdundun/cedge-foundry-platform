// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { WorkflowLineageWorkshopPublishCandidate } from "./WorkflowLineageBulkPublishDialog";
import { useWorkflowLineageBulkPublish } from "./useWorkflowLineageBulkPublish";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const workshopClientMock = vi.hoisted(() => ({
  publishWorkshopDraft: vi.fn()
}));

vi.mock("../../workshop/clients/workshopClient", () => workshopClientMock);

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

const mountedHooks: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  workshopClientMock.publishWorkshopDraft.mockResolvedValue({
    published: { draftVersion: 7 }
  });
});

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
  vi.clearAllMocks();
});

describe("useWorkflowLineageBulkPublish", () => {
  it("owns candidate selection and successful parallel publication", async () => {
    const onNavigate = vi.fn();
    const onReload = vi.fn().mockResolvedValue(undefined);
    const onSelect = vi.fn();
    const hook = renderHook(() => useWorkflowLineageBulkPublish({
      i18n: createI18n("en-US"),
      onNavigate,
      onReload,
      onSelect
    }));
    const candidate = workshopCandidate();

    act(() => hook.current.openDialog([candidate]));
    expect(hook.current.open).toBe(true);
    expect(hook.current.candidates).toEqual([candidate]);
    expect(hook.current.candidates[0]).not.toBe(candidate);

    await act(async () => hook.current.publishSelected());

    expect(workshopClientMock.publishWorkshopDraft).toHaveBeenCalledWith({
      binding: {
        projectId: "project-1",
        resourceId: "workshop-1",
        resourceName: "Operations dashboard",
        resourceType: "runtime-workshop"
      },
      draftId: "draft-1",
      notes: "Bulk published from Workflow Lineage."
    });
    expect(hook.current.candidates[0]).toMatchObject({
      publishedDraftVersion: 7,
      selected: false,
      state: "published"
    });
    expect(hook.current.busy).toBe(false);
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("keeps failed candidates retryable and routes explicit opens to Workshop", async () => {
    workshopClientMock.publishWorkshopDraft.mockRejectedValueOnce(new Error("network"));
    const onNavigate = vi.fn();
    const onReload = vi.fn().mockResolvedValue(undefined);
    const onSelect = vi.fn();
    const hook = renderHook(() => useWorkflowLineageBulkPublish({
      i18n: createI18n("en-US"),
      onNavigate,
      onReload,
      onSelect
    }));

    act(() => hook.current.openDialog([workshopCandidate()]));
    await act(async () => hook.current.publishSelected());

    expect(hook.current.candidates[0]).toMatchObject({ selected: true, state: "failed" });
    expect(hook.current.candidates[0]?.error).toBeTruthy();

    act(() => hook.current.openWorkshop(hook.current.candidates[0]!));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "draft-1", type: "workshopDraft" }));
    expect(onNavigate).toHaveBeenCalledWith("workshop");
    expect(hook.current.open).toBe(false);
  });
});

function workshopCandidate(): WorkflowLineageWorkshopPublishCandidate {
  return {
    draftId: "draft-1",
    draftVersion: 6,
    projectId: "project-1",
    resourceId: "workshop-1",
    selected: true,
    state: "ready",
    title: "Operations dashboard"
  };
}

function renderHook<T>(render: () => T): HookResult<T> {
  const host = document.createElement("div");
  document.body.append(host);
  const root: Root = createRoot(host);
  const result: { current?: T } = {};
  act(() => {
    root.render(<HookHarness render={render} result={result} />);
  });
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

function HookHarness<T>({
  render,
  result
}: {
  render: () => T;
  result: { current?: T };
}) {
  result.current = render();
  return null;
}
