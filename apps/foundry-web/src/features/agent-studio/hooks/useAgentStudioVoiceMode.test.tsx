// @vitest-environment happy-dom

import type { PlatformAgentDraftRecord } from "#shared/agents";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAgentStudioVoiceMode } from "./useAgentStudioVoiceMode";

const voiceMocks = vi.hoisted(() => ({
  cancelAgentRun: vi.fn(),
  getAgentVoiceMedia: vi.fn(),
  getAgentVoiceModeReadiness: vi.fn(),
  play: vi.fn(),
  preparePlayback: vi.fn(() => Promise.resolve()),
  start: vi.fn(() => Promise.resolve()),
  stop: vi.fn(),
  stopPlayback: vi.fn()
}));

vi.mock("../../../i18n/context", () => ({
  useI18n: () => ({ t: (key: string) => key })
}));

vi.mock("../services/agentStudioPersistence", () => ({
  getAgentVoiceMedia: voiceMocks.getAgentVoiceMedia,
  getAgentVoiceModeReadiness: voiceMocks.getAgentVoiceModeReadiness
}));

vi.mock("./useAgentVoiceCapture", () => ({
  useAgentVoiceCapture: () => ({
    phase: "idle",
    play: voiceMocks.play,
    preparePlayback: voiceMocks.preparePlayback,
    start: voiceMocks.start,
    stop: voiceMocks.stop,
    stopPlayback: voiceMocks.stopPlayback
  })
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = "";
});

describe("useAgentStudioVoiceMode", () => {
  it("checks the saved runtime binding before entering ready voice mode", async () => {
    voiceMocks.getAgentVoiceModeReadiness.mockResolvedValue({
      ready: true,
      checks: {
        omni: { ready: true },
        tts: { ready: true }
      }
    });
    const activeAgent = {
      agentId: "agent-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    } as PlatformAgentDraftRecord;
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    let voiceMode: ReturnType<typeof useAgentStudioVoiceMode> | undefined;

    function Harness() {
      voiceMode = useAgentStudioVoiceMode({
        activeAgent,
        activeAgentModel: "omni-model",
        agentSpeechModel: "tts-model",
        persistedEditorSnapshot: "saved",
        projectRequiredMessage: "project required",
        cancelAgentRun: voiceMocks.cancelAgentRun,
        currentRuntimeAgentBinding: () => ({
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent"
        }),
        isAutosaveBaseline: () => true,
        runAgentTest: vi.fn(),
        saveActiveAgent: vi.fn(async () => activeAgent),
        setAgentNotice: vi.fn()
      });
      return null;
    }

    act(() => root.render(createElement(Harness)));
    await act(async () => {
      await voiceMode?.enterVoiceMode();
    });

    expect(voiceMocks.getAgentVoiceModeReadiness).toHaveBeenCalledWith({
      agentId: "agent-one",
      binding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      }
    });
    expect(voiceMode?.voiceModeState).toBe("ready");
    expect(voiceMocks.start).toHaveBeenCalledTimes(1);

    act(() => voiceMode?.exitVoiceMode());
    expect(voiceMocks.cancelAgentRun).toHaveBeenCalledTimes(1);
    expect(voiceMode?.voiceModeState).toBe("idle");
    act(() => root.unmount());
  });
});
