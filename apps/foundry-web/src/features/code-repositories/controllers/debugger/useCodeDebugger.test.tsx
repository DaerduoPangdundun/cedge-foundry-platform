// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { CodeDebugSession } from "../../../../shared/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  commandCodeDebugSession,
  evaluateCodeDebugSession,
  loadCodeDebugSession,
  startCodeDebugSession
} from "../../clients/debugger/codeDebugClient";
import { useCodeDebugger } from "./useCodeDebugger";

vi.mock("../../clients/debugger/codeDebugClient", () => ({
  commandCodeDebugSession: vi.fn(),
  evaluateCodeDebugSession: vi.fn(),
  loadCodeDebugSession: vi.fn(),
  startCodeDebugSession: vi.fn()
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedHooks: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
});

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.mocked(commandCodeDebugSession).mockReset();
  vi.mocked(evaluateCodeDebugSession).mockReset();
  vi.mocked(loadCodeDebugSession).mockReset();
  vi.mocked(startCodeDebugSession).mockReset();
});

describe("useCodeDebugger polling", () => {
  it("keeps slow status reads single-flight and stops after a terminal response", async () => {
    vi.mocked(startCodeDebugSession).mockResolvedValue(debugSession("running"));
    let resolvePoll: ((value: CodeDebugSession) => void) | undefined;
    vi.mocked(loadCodeDebugSession).mockImplementation(() => new Promise((resolve) => {
      resolvePoll = resolve;
    }));
    const hook = renderHook(() => useCodeDebugger({
      defaultPortfolio: "Default",
      projectContext: {
        projectId: "project-a",
        name: "Project A",
        portfolio: "Default",
        location: "Default / Project A",
        pathSegments: ["Default", "Project A"]
      },
      repoId: "repo-a"
    }));

    await act(async () => hook.current.start("src/example.test.ts", "runs"));
    expect(loadCodeDebugSession).toHaveBeenCalledOnce();
    expect(loadCodeDebugSession).toHaveBeenCalledWith(
      "debug-session-a",
      expect.objectContaining({ defaultPortfolio: "Default" }),
      expect.any(AbortSignal)
    );

    await act(async () => vi.advanceTimersByTimeAsync(1_000));
    expect(loadCodeDebugSession).toHaveBeenCalledOnce();

    await act(async () => resolvePoll?.(debugSession("completed")));
    expect(hook.current.session?.status).toBe("completed");
    await act(async () => vi.advanceTimersByTimeAsync(1_000));
    expect(loadCodeDebugSession).toHaveBeenCalledOnce();
  });
});

function debugSession(status: CodeDebugSession["status"]): CodeDebugSession {
  return {
    sessionId: "debug-session-a",
    repoId: "repo-a",
    buildId: "build-a",
    status,
    mode: "test",
    testPath: "src/example.test.ts",
    testName: "runs",
    breakpoints: [],
    frames: [],
    logs: [],
    createdAt: "2026-08-13T00:00:00.000Z",
    updatedAt: "2026-08-13T00:00:00.000Z"
  };
}

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

function renderHook<T>(render: () => T): HookResult<T> {
  const host = document.createElement("div");
  document.body.append(host);
  const root: Root = createRoot(host);
  const result: { current?: T } = {};
  act(() => root.render(<HookHarness render={render} result={result} />));
  const hook = {
    get current() {
      if (result.current === undefined) throw new Error("Hook did not render.");
      return result.current;
    },
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    }
  };
  mountedHooks.push(hook);
  return hook;
}

function HookHarness<T>({ render, result }: { render: () => T; result: { current?: T } }) {
  result.current = render();
  return null;
}
