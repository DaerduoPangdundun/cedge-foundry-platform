// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { useWorkflowLineageBulkDelete } from "./useWorkflowLineageBulkDelete";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const apiMock = vi.hoisted(() => ({ apiPost: vi.fn() }));

vi.mock("../../../shared/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../../shared/api")>(),
  apiPost: apiMock.apiPost
}));

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

const mountedHooks: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  apiMock.apiPost.mockImplementation(async (path: string) => path.endsWith("/preflight")
    ? { canCreateDraft: true }
    : { draft: { draftId: "delete-draft-1" } });
});

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
  vi.clearAllMocks();
});

describe("useWorkflowLineageBulkDelete", () => {
  it("runs a deduplicated preflight before creating the governed draft", async () => {
    const onNavigate = vi.fn();
    const onNotice = vi.fn();
    const onReload = vi.fn().mockResolvedValue(undefined);
    const onSelect = vi.fn();
    const hook = renderHook(() => useWorkflowLineageBulkDelete({
      currentProjectId: "project-1",
      i18n: createI18n("en-US"),
      onNavigate,
      onNotice,
      onReload,
      onSelect
    }));

    await act(async () => hook.current.openDialog(["object-1", "object-1"], ["action-1"]));

    expect(apiMock.apiPost).toHaveBeenNthCalledWith(
      1,
      "/api/foundry-config/drafts/ontology-resources/delete/preflight",
      { actionTypeIds: ["action-1"], objectTypeIds: ["object-1"], projectId: "project-1" }
    );
    expect(hook.current.preflight).toMatchObject({ canCreateDraft: true });

    await act(async () => hook.current.createProposal());

    expect(apiMock.apiPost).toHaveBeenNthCalledWith(
      2,
      "/api/foundry-config/drafts/ontology-resources/delete",
      expect.objectContaining({ actionTypeIds: ["action-1"], objectTypeIds: ["object-1"], projectId: "project-1" })
    );
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "delete-draft-1", type: "foundryConfigDraft" }));
    expect(onNavigate).toHaveBeenCalledWith("ontology");
    expect(onNotice).toHaveBeenCalledTimes(1);
    expect(hook.current.open).toBe(false);
  });

  it("does not open an unscoped or single-resource deletion", async () => {
    const hook = renderHook(() => useWorkflowLineageBulkDelete({
      currentProjectId: null,
      i18n: createI18n("en-US"),
      onNavigate: vi.fn(),
      onNotice: vi.fn(),
      onReload: vi.fn().mockResolvedValue(undefined),
      onSelect: vi.fn()
    }));

    await act(async () => hook.current.openDialog(["object-1"], []));

    expect(apiMock.apiPost).not.toHaveBeenCalled();
    expect(hook.current.open).toBe(false);
  });
});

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

function HookHarness<T>({ render, result }: { render: () => T; result: { current?: T } }) {
  result.current = render();
  return null;
}
