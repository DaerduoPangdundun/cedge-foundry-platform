// @vitest-environment happy-dom

import type { PlatformAgentDraftRecord } from "#shared/agents";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PersistedAgentEditorState } from "../model/agentStudioModel";
import { useAgentDraftAutosave } from "./useAgentDraftAutosave";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("useAgentDraftAutosave", () => {
  it("does not schedule another save when the request changes autosave status", async () => {
    vi.useFakeTimers();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    let saveCalls = 0;

    function Harness() {
      const autosave = useAgentDraftAutosave({
        activeAgent: { agentId: "agent-one" } as PlatformAgentDraftRecord,
        binding: null,
        delayMs: 20,
        persistedEditorSnapshot: "changed-editor-snapshot",
        persistedEditorState: {} as PersistedAgentEditorState,
        studioMode: "editor",
        onAutosave: () => {
          saveCalls += 1;
          autosave.setAutosaveState("saving");
        }
      });
      return null;
    }

    act(() => root.render(createElement(Harness)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    expect(saveCalls).toBe(1);
    act(() => root.unmount());
  });
});
