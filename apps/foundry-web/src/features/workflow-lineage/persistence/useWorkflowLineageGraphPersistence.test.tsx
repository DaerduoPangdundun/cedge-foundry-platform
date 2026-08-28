// @vitest-environment happy-dom

import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type {
  WorkflowLineageGraphState,
  WorkflowLineageResponse,
  WorkflowLineageSettings,
  WorkflowLineageSettingsResponse
} from "#shared/workflow-lineage";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { ApiError } from "../../../shared/api";
import { useWorkflowLineageGraphPersistence } from "./useWorkflowLineageGraphPersistence";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const clientMock = vi.hoisted(() => ({
  saveWorkflowLineageSettings: vi.fn()
}));

vi.mock("../client/workflowLineageClient", () => clientMock);

const graph: WorkflowLineageGraphState = {
  colorMode: "nodeType",
  dependencyScope: "all",
  filter: "all",
  hiddenNodeIds: [],
  leftCollapsed: true,
  nodePositions: { "node-1": { x: 120, y: 240 } },
  previewCollapsed: true,
  rightCollapsed: false,
  selectedNodeIds: ["node-1"],
  version: 3,
  viewport: { x: 10, y: 20, zoom: 0.8 }
};

const savedSettings: WorkflowLineageSettings = {
  graph,
  updatedAt: "2026-07-30T00:00:00.000Z",
  workflowName: "Official workflow"
};

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

const mountedHooks: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
  window.localStorage.clear();
});

describe("useWorkflowLineageGraphPersistence", () => {
  it("persists the graph, synchronizes runtime settings, and stores the current layout", async () => {
    clientMock.saveWorkflowLineageSettings.mockResolvedValue({
      generatedAt: "2026-07-30T00:00:00.000Z",
      ok: true,
      runtimeId: "runtime-1",
      settings: savedSettings
    } satisfies WorkflowLineageSettingsResponse);
    const hook = renderPersistenceHook();
    let saved = false;

    await act(async () => {
      saved = await hook.current.persistence.saveLayoutSnapshot();
    });

    expect(saved).toBe(true);
    expect(clientMock.saveWorkflowLineageSettings).toHaveBeenCalledWith("project-1", {
      graph,
      workflowName: "Official workflow"
    });
    expect(hook.current.settings).toEqual(savedSettings);
    expect(hook.current.lineage).toMatchObject({
      settings: savedSettings,
      workflowName: "Official workflow"
    });
    expect(hook.current.notice).toBe("Graph configuration was saved to the current project.");
    expect(hook.current.persistence.saving).toBe(false);
    expect(JSON.parse(window.localStorage.getItem("layout:test") ?? "null")).toMatchObject({
      leftCollapsed: true,
      nodePositions: graph.nodePositions,
      previewCollapsed: true,
      rightCollapsed: false,
      version: 2,
      viewport: graph.viewport
    });
  });

  it("fails closed and surfaces the backend error without writing a successful layout", async () => {
    clientMock.saveWorkflowLineageSettings.mockRejectedValue(
      new ApiError("Project write denied", 403, { error: "Project write denied" })
    );
    const hook = renderPersistenceHook();
    let saved = true;

    await act(async () => {
      saved = await hook.current.persistence.saveLayoutSnapshot();
    });

    expect(saved).toBe(false);
    expect(hook.current.settings).toBeNull();
    expect(hook.current.notice).toBe("Graph configuration could not be saved. Project write denied");
    expect(hook.current.persistence.saving).toBe(false);
    expect(window.localStorage.getItem("layout:test")).toBeNull();
  });
});

function renderPersistenceHook() {
  return renderHook(() => {
    const [lineage, setLineage] = useState<WorkflowLineageResponse | null>(
      { workflowName: "Old workflow" } as WorkflowLineageResponse
    );
    const [notice, setNotice] = useState<string | null>(null);
    const [settings, setWorkflowSettings] = useState<WorkflowLineageSettings | null>(null);
    const persistence = useWorkflowLineageGraphPersistence({
      currentGraphState: () => graph,
      currentProjectId: "project-1",
      i18n: createI18n("en-US"),
      layout: {
        leftCollapsed: true,
        nodePositions: graph.nodePositions,
        previewCollapsed: true,
        rightCollapsed: false,
        version: 2,
        viewport: graph.viewport
      },
      layoutStorageKey: "layout:test",
      setLineage,
      setNotice,
      setWorkflowSettings,
      workflowName: "Official workflow"
    });
    return { lineage, notice, persistence, settings };
  });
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
