// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiGet } from "../../../shared/api";
import { useAgentStudioRegistries } from "./useAgentStudioRegistries";

vi.mock("../../../shared/api", () => ({ apiGet: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Root[] = [];

afterEach(() => {
  vi.mocked(apiGet).mockReset();
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
});

describe("useAgentStudioRegistries", () => {
  it("defers editor-only registries while Agent Studio is on the home screen", async () => {
    vi.mocked(apiGet).mockImplementation(async (path: string) => {
      if (path === "/api/toolboxes") {
        return { toolboxes: [{ id: "platform.agent-studio", title: "Agent Studio", description: "", toolCount: 0 }] } as never;
      }
      if (path.includes("/tools")) return { tools: [] } as never;
      if (path.startsWith("/api/ontology/catalog")) {
        return { canonicalObjectTypes: [], links: [], baseVersion: "test" } as never;
      }
      if (path.startsWith("/api/logic/functions")) return { functions: [], evalSuites: [] } as never;
      if (path.startsWith("/api/action-types")) return { actionTypes: [] } as never;
      throw new Error(`Unexpected request: ${path}`);
    });

    let enabled = false;
    const hook = renderHook(() => useAgentStudioRegistries({
      currentProjectId: "project-one",
      enabled,
      locale: "en-US",
      runtimeOntologyLabel: "Ontology",
      toolsLoadFailedMessage: "Tools failed",
      setAgentNotice: vi.fn()
    }));
    await flushEffects();

    expect(apiGet).not.toHaveBeenCalled();

    enabled = true;
    hook.rerender();
    await flushEffects();

    expect(vi.mocked(apiGet).mock.calls.map(([path]) => path)).toEqual(expect.arrayContaining([
      "/api/toolboxes",
      "/api/toolboxes/platform.agent-studio/tools",
      expect.stringMatching(/^\/api\/ontology\/catalog\?/),
      expect.stringMatching(/^\/api\/logic\/functions\?/),
      expect.stringMatching(/^\/api\/action-types\?/)
    ]));

    const loadedRequestCount = vi.mocked(apiGet).mock.calls.length;
    enabled = false;
    hook.rerender();
    enabled = true;
    hook.rerender();
    await flushEffects();

    expect(apiGet).toHaveBeenCalledTimes(loadedRequestCount);
  });

  it("loads the governed canonical ontology projection for object type binding", async () => {
    vi.mocked(apiGet).mockImplementation(async (path: string) => {
      if (path === "/api/toolboxes") return { toolboxes: [] } as never;
      if (path.startsWith("/api/ontology/catalog")) {
        return {
          baseVersion: "catalog-v1",
          links: [],
          canonicalObjectTypes: [{
            id: "Reading",
            label: { "en-US": "Reading" },
            description: { "en-US": "Governed readings" },
            properties: [],
            dataSources: ["dataset:project-one:pipeline-output-one"],
            objectCount: 24,
            objectCountStatus: "ready"
          }]
        } as never;
      }
      if (path.startsWith("/api/logic/functions")) return { functions: [], evalSuites: [] } as never;
      if (path.startsWith("/api/action-types")) return { actionTypes: [] } as never;
      throw new Error(`Unexpected request: ${path}`);
    });

    const hook = renderHook(() => useAgentStudioRegistries({
      currentProjectId: "project-one",
      enabled: true,
      locale: "en-US",
      runtimeOntologyLabel: "Ontology",
      toolsLoadFailedMessage: "Tools failed",
      setAgentNotice: vi.fn()
    }));
    await flushEffects();

    expect(hook.current.objectTypeOptions).toHaveLength(1);
    expect(hook.current.objectTypeOptions[0]).toMatchObject({
      id: "Reading",
      objectCount: 24,
      objectCountStatus: "ready",
      ontologyName: "catalog-v1",
      objectProjectId: "project-one",
      objectResourceId: "pipeline-output-one",
      objectResourceType: "dataset"
    });
  });
});

function renderHook<T>(factory: () => T): { current: T; rerender: () => void } {
  const container = document.createElement("div");
  const root = createRoot(container);
  mountedRoots.push(root);
  const state = { current: undefined as T };
  function Harness() {
    state.current = factory();
    return null;
  }
  const rerender = () => {
    act(() => root.render(<Harness />));
  };
  rerender();
  return { get current() { return state.current; }, rerender };
}

async function flushEffects(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}
