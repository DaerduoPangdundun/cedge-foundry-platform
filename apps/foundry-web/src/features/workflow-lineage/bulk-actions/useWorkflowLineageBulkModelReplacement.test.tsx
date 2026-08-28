// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { WorkflowLineageModelReplacementCandidate } from "./WorkflowLineageBulkModelReplacementDialog";
import { useWorkflowLineageBulkModelReplacement } from "./useWorkflowLineageBulkModelReplacement";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const apiMock = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPost: vi.fn()
}));

vi.mock("../../../shared/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../../shared/api")>(),
  apiGet: apiMock.apiGet,
  apiPost: apiMock.apiPost
}));

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

const mountedHooks: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  apiMock.apiGet.mockResolvedValue({
    assets: [
      { assetId: "model-new", displayName: "Zeta", kind: "chat", provider: "openai", status: "enabled" },
      { assetId: "embedding-1", displayName: "Embedding", kind: "embedding", provider: "openai", status: "enabled" },
      { assetId: "model-a", displayName: "Alpha", kind: "chat", provider: "local", status: "enabled" },
      { assetId: "model-off", displayName: "Disabled", kind: "chat", provider: "local", status: "disabled" }
    ]
  });
  apiMock.apiPost.mockResolvedValue({ ok: true });
});

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
  vi.clearAllMocks();
});

describe("useWorkflowLineageBulkModelReplacement", () => {
  it("loads eligible models and replaces matching model blocks", async () => {
    const onReload = vi.fn().mockResolvedValue(undefined);
    const hook = renderHook(() => useWorkflowLineageBulkModelReplacement({
      i18n: createI18n("en-US"),
      onReload
    }));

    await act(async () => hook.current.openDialog([modelCandidate()]));

    expect(hook.current.open).toBe(true);
    expect(hook.current.sourceModelId).toBe("model-old");
    expect(hook.current.modelOptions.map((option) => option.id)).toEqual(["model-a", "model-new"]);

    act(() => hook.current.setTargetModelId("model-new"));
    await act(async () => hook.current.replaceSelected());

    expect(apiMock.apiPost).toHaveBeenCalledWith("/api/projects/project-1/logic", expect.objectContaining({
      draftId: "logic-draft-1",
      definition: expect.objectContaining({
        blocks: [
          expect.objectContaining({ id: "llm", model: "model-new" }),
          expect.objectContaining({ id: "return" })
        ]
      })
    }));
    expect(hook.current.candidates[0]).toMatchObject({
      modelIds: ["model-new"],
      selected: false,
      state: "updated"
    });
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("reports model discovery failures without closing the dialog", async () => {
    apiMock.apiGet.mockRejectedValueOnce(new Error("offline"));
    const hook = renderHook(() => useWorkflowLineageBulkModelReplacement({
      i18n: createI18n("en-US"),
      onReload: vi.fn().mockResolvedValue(undefined)
    }));

    await act(async () => hook.current.openDialog([modelCandidate()]));

    expect(hook.current.open).toBe(true);
    expect(hook.current.loadingModels).toBe(false);
    expect(hook.current.error).toBeTruthy();
    expect(hook.current.modelOptions).toEqual([]);
  });
});

function modelCandidate(): WorkflowLineageModelReplacementCandidate {
  return {
    draftId: "logic-draft-1",
    functionId: "logic-1",
    modelIds: ["model-old"],
    projectId: "project-1",
    resourceId: "logic-resource-1",
    selected: true,
    sourceDefinition: {
      id: "logic-1",
      title: "Logic function",
      description: "",
      inputSchema: {},
      outputSchema: {},
      blocks: [
        { id: "llm", kind: "use_llm", model: "model-old", prompt: "Analyze" },
        { id: "return", kind: "return", value: "ok" }
      ]
    } as unknown as WorkflowLineageModelReplacementCandidate["sourceDefinition"],
    state: "ready",
    status: "draft",
    title: "Logic function"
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
