// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PlatformAgentDraftRecord, PlatformAgentListResponse } from "#shared/agents";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiGet } from "../../../shared/api";
import { useAgentLibrary } from "./useAgentLibrary";

vi.mock("../../../shared/api", () => ({ apiGet: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Root[] = [];

afterEach(() => {
  vi.mocked(apiGet).mockReset();
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
});

describe("useAgentLibrary", () => {
  it("loads project-scoped pages without carrying the selected Agent resource", async () => {
    vi.mocked(apiGet).mockImplementation(async (path: string) => {
      const url = new URL(path, "http://agent-studio.test");
      if (url.pathname !== "/api/agents") throw new Error(`Unexpected request: ${path}`);
      const cursor = url.searchParams.get("cursorAgentId");
      return agentPage(
        cursor ? [agentDraft("agent-two", "resource-two")] : [agentDraft("agent-one", "resource-one")],
        cursor ? undefined : { updatedAt: "2026-08-10T00:00:00.000Z", agentId: "agent-one" }
      ) as never;
    });

    const hook = renderHook(() => useAgentLibrary({
      currentProjectId: "project-one",
      projectRequiredMessage: "Project required",
      registryUnavailableMessage: "Registry unavailable",
      requestScopeStillCurrent: () => true,
      setAgentNotice: vi.fn()
    }));

    await act(async () => {
      await hook.current.loadAgents();
    });
    expect(hook.current.agentRowsForView.map((row) => row.agentId)).toEqual(["agent-one"]);
    expect(hook.current.hasMoreAgents).toBe(true);

    await act(async () => {
      await hook.current.loadMoreAgents();
    });
    expect(hook.current.agentRowsForView.map((row) => row.agentId)).toEqual(["agent-one", "agent-two"]);
    expect(hook.current.hasMoreAgents).toBe(false);

    const urls = vi.mocked(apiGet).mock.calls.map(([path]) => new URL(path, "http://agent-studio.test"));
    expect(urls).toHaveLength(2);
    expect(urls.every((url) => url.searchParams.get("projectId") === "project-one")).toBe(true);
    expect(urls.every((url) => url.searchParams.get("resourceType") === "runtime-agent")).toBe(true);
    expect(urls.every((url) => !url.searchParams.has("resourceId"))).toBe(true);
    expect(urls[1]?.searchParams.get("cursorAgentId")).toBe("agent-one");
  });
});

function agentPage(
  agents: PlatformAgentDraftRecord[],
  nextCursor?: NonNullable<PlatformAgentListResponse["page"]["nextCursor"]>
): PlatformAgentListResponse {
  return {
    ok: true,
    kind: "agent_registry",
    generatedAt: "2026-08-10T00:00:00.000Z",
    total: agents.length,
    items: agents,
    page: { limit: 25, nextCursor: nextCursor ?? null }
  };
}

function agentDraft(agentId: string, resourceId: string): PlatformAgentDraftRecord {
  return {
    agentId,
    name: agentId,
    description: "Test Agent",
    agentType: "standard",
    status: "draft",
    projectId: "project-one",
    locationPath: "/project-one/agents",
    resourceId,
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId,
      resourceType: "runtime-agent"
    },
    model: "registered-model",
    speechModel: "",
    temperature: 0,
    instructions: "Test",
    toolNames: [],
    toolBindings: [],
    objectSetIds: [],
    variables: [],
    governance: {
      citationsRequired: false,
      approvalRequiredForWrites: true,
      feedbackEnabled: false
    },
    publishSettings: {
      function: { enabled: false },
      conversation: { suggestedPrompts: [] },
      knowledgeSources: []
    },
    createdAt: "2026-08-10T00:00:00.000Z",
    createdBy: "user-one",
    updatedAt: "2026-08-10T00:00:00.000Z",
    updatedBy: "user-one",
    version: 1
  };
}

function renderHook<T>(factory: () => T): { readonly current: T } {
  const container = document.createElement("div");
  const root = createRoot(container);
  mountedRoots.push(root);
  const state = { current: undefined as T };
  function Harness() {
    state.current = factory();
    return null;
  }
  act(() => root.render(<Harness />));
  return { get current() { return state.current; } };
}
