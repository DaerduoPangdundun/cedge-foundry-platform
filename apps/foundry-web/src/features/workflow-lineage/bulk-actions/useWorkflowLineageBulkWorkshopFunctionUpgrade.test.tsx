// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { WorkflowLineageWorkshopFunctionUpgradeCandidate } from "./WorkflowLineageBulkWorkshopFunctionUpgradeDialog";
import { useWorkflowLineageBulkWorkshopFunctionUpgrade } from "./useWorkflowLineageBulkWorkshopFunctionUpgrade";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const apiMock = vi.hoisted(() => ({ apiPut: vi.fn() }));

vi.mock("../../../shared/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../../shared/api")>(),
  apiPut: apiMock.apiPut
}));

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

const mountedHooks: Array<{ unmount: () => void }> = [];

beforeEach(() => apiMock.apiPut.mockResolvedValue({ ok: true }));

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
  vi.clearAllMocks();
});

describe("useWorkflowLineageBulkWorkshopFunctionUpgrade", () => {
  it("updates eligible Workshop bindings and reloads lineage", async () => {
    const onReload = vi.fn().mockResolvedValue(undefined);
    const hook = renderHook(() => useWorkflowLineageBulkWorkshopFunctionUpgrade({
      i18n: createI18n("en-US"),
      onReload
    }));

    act(() => hook.current.openDialog([workshopCandidate()]));
    act(() => hook.current.setStrategy("partial"));
    await act(async () => hook.current.updateSelected());

    expect(apiMock.apiPut).toHaveBeenCalledTimes(1);
    const [path, body] = apiMock.apiPut.mock.calls[0] as [string, { draft: { widgets: Array<{ id: string; configuration: Record<string, unknown> }> } }];
    expect(path).toContain("/api/workshop/drafts/draft-1");
    expect(path).toContain("projectId=project-1");
    expect(path).toContain("resourceId=workshop-1");
    expect(body.draft.widgets).toEqual([
      expect.objectContaining({ id: "widget-compatible", configuration: expect.objectContaining({ functionVersion: "2.0.0" }) }),
      expect.objectContaining({ id: "widget-breaking", configuration: expect.objectContaining({ functionVersion: "1.0.0" }) })
    ]);
    expect(hook.current.candidates[0]).toMatchObject({ selected: false, state: "updated" });
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("keeps failed draft updates selected for retry", async () => {
    apiMock.apiPut.mockRejectedValueOnce(new Error("offline"));
    const hook = renderHook(() => useWorkflowLineageBulkWorkshopFunctionUpgrade({
      i18n: createI18n("en-US"),
      onReload: vi.fn().mockResolvedValue(undefined)
    }));

    act(() => hook.current.openDialog([workshopCandidate()]));
    await act(async () => hook.current.updateSelected());

    expect(hook.current.candidates[0]).toMatchObject({ selected: true, state: "failed" });
    expect(hook.current.candidates[0]?.error).toBeTruthy();
  });
});

function workshopCandidate(): WorkflowLineageWorkshopFunctionUpgradeCandidate {
  return {
    draftId: "draft-1",
    projectId: "project-1",
    purpose: "Operations",
    resourceId: "workshop-1",
    selected: true,
    sourcePayload: {
      schemaVersion: 1,
      id: "operations",
      name: "Operations dashboard",
      variables: [],
      widgets: [
        functionWidget("widget-compatible", "function-1"),
        functionWidget("widget-breaking", "function-2"),
      ],
      layout: {
        pages: [
          {
            id: "main",
            title: "Main",
            root: {
              id: "root",
              kind: "container",
              direction: "columns",
              children: [],
            },
          },
        ],
        overlays: [],
      },
      events: [],
      settings: {
        defaultPageId: "main",
        routing: { enabled: true, preservePage: true },
        stateSaving: { enabled: false, preservePage: true },
      },
    },
    state: "ready",
    title: "Operations dashboard",
    upgrades: [
      {
        canUpgrade: true,
        compatibility: "compatible",
        currentVersion: "1.0.0",
        functionId: "function-1",
        functionTitle: "Compatible function",
        latestVersion: "2.0.0",
        reasons: [],
        widgetId: "widget-compatible"
      },
      {
        canUpgrade: true,
        compatibility: "breaking",
        currentVersion: "1.0.0",
        functionId: "function-2",
        functionTitle: "Breaking function",
        latestVersion: "2.0.0",
        reasons: ["signature changed"],
        widgetId: "widget-breaking"
      }
    ]
  };
}

function functionWidget(id: string, functionId: string) {
  return {
    id,
    kind: "functionObservability",
    name: id,
    inputs: {},
    outputs: {},
    configuration: { functionId, functionVersion: "1.0.0" },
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

function HookHarness<T>({ render, result }: { render: () => T; result: { current?: T } }) {
  result.current = render();
  return null;
}
