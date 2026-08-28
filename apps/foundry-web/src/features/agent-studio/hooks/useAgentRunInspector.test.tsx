// @vitest-environment happy-dom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlatformAgentRuntimeSessionResponse } from "#shared/agents";
import { apiGet } from "../../../shared/api";
import { useAgentRunInspector } from "./useAgentRunInspector";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../../../shared/api", () => ({
  apiDelete: vi.fn(),
  apiGet: vi.fn(),
  apiPost: vi.fn()
}));

afterEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = "";
});

function runtimeSessionResponse(): PlatformAgentRuntimeSessionResponse {
  return {
    ok: true,
    kind: "agent_runtime_session",
    generatedAt: "2026-08-24T01:00:00.000Z",
    agentId: "agent-one",
    runId: "run-one",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    status: "completed",
    session: {
      schemaVersion: "platform.agent-runtime-session/v1",
      sessionId: "session-one",
      events: []
    },
    transcript: []
  };
}

describe("useAgentRunInspector durable runtime sessions", () => {
  it("deduplicates in-flight reads, caches by resource/run, and clears the cache on reset", async () => {
    vi.mocked(apiGet).mockResolvedValue(runtimeSessionResponse());
    const binding = {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent" as const
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    let inspector: ReturnType<typeof useAgentRunInspector> | undefined;

    function Harness() {
      inspector = useAgentRunInspector({
        getCurrentBinding: () => binding,
        requestScopeStillCurrent: (projectId, resourceId) =>
          projectId === binding.projectId && resourceId === binding.resourceId,
        projectRequiredMessage: "Select a project",
        runHistoryLoadFailedMessage: "History failed",
        toolResultLoadFailedMessage: "Tool result failed",
        feedbackSavedMessage: "Feedback saved",
        feedbackFailedMessage: "Feedback failed",
        setAgentNotice: vi.fn(),
        setLastTestRun: vi.fn()
      });
      return null;
    }

    act(() => root.render(createElement(Harness)));
    await act(async () => {
      const first = inspector!.resolveRuntimeSession("agent-one", "run-one");
      const second = inspector!.resolveRuntimeSession("agent-one", "run-one");
      await Promise.all([first, second]);
      await inspector!.resolveRuntimeSession("agent-one", "run-one");
    });

    expect(apiGet).toHaveBeenCalledTimes(1);
    const requestPath = vi.mocked(apiGet).mock.calls[0]?.[0] ?? "";
    expect(requestPath).toContain("/api/agents/agent-one/runs/run-one/runtime-session?");
    expect(requestPath).toContain("projectId=project-one");
    expect(requestPath).toContain("resourceId=resource-one");
    expect(requestPath).toContain("resourceType=runtime-agent");

    act(() => inspector!.resetRunInspector());
    await act(async () => {
      await inspector!.resolveRuntimeSession("agent-one", "run-one");
    });
    expect(apiGet).toHaveBeenCalledTimes(2);

    act(() => root.unmount());
  });
});
