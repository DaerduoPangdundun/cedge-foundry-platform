// @vitest-environment happy-dom

import type {
  PlatformAgentDraftRecord,
  PlatformAgentRunResponse
} from "#shared/agents";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { RUNTIME_AGENT_RESOURCE_TYPE } from "../model/resourceBinding";
import { runAgentDraftStream } from "../services/agentStudioPersistence";
import { useAgentRunActions } from "./useAgentRunActions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../services/agentStudioPersistence", () => ({
  runAgentDraftStream: vi.fn()
}));

const binding = {
  projectId: "project-one",
  resourceId: "project-one-runtime-agent-one",
  resourceType: RUNTIME_AGENT_RESOURCE_TYPE
} as const;

function agentDraft(): PlatformAgentDraftRecord {
  return {
    agentId: "agent-one",
    name: "Customs assistant",
    description: "",
    agentType: "standard",
    status: "published",
    ...binding,
    projectBinding: binding,
    locationPath: "/Agents",
    createdAt: "2026-07-06T00:00:00.000Z",
    updatedAt: "2026-07-06T00:00:00.000Z",
    createdBy: "user_admin",
    updatedBy: "user_admin",
    version: 1,
    model: "deepseek-v4-flash",
    temperature: 0,
    instructions: "Use configured tools before answering.",
    variables: [],
    toolNames: ["agent.call_function"],
    toolBindings: [{ toolName: "agent.call_function" }],
    objectSetIds: [],
    governance: {
      citationsRequired: true,
      approvalRequiredForWrites: true,
      feedbackEnabled: true
    },
    publishSettings: {
      function: { enabled: false }
    }
  };
}

function agentRun(answer: string): PlatformAgentRunResponse {
  return {
    ok: true,
    kind: "agent_run",
    generatedAt: "2026-07-06T00:00:00.000Z",
    runId: "run-one",
    agentId: "agent-one",
    ...binding,
    projectBinding: binding,
    status: "completed",
    input: "Compare invoice and declaration.",
    answer,
    toolCalls: [],
    trace: [],
    validation: {
      ok: true,
      generatedAt: "2026-07-06T00:00:00.000Z",
      summary: {
        variables: 0,
        objectSetVariables: 0,
        savedObjectSets: 0,
        errors: 0,
        warnings: 0
      },
      issues: []
    },
    llm: {
      used: true,
      dryRun: false,
      model: "deepseek-v4-flash",
      provider: "deepseek",
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 }
    },
    audit: {
      actor: "user_admin",
      persisted: true,
      variables: 0,
      objectSets: 0,
      toolCalls: 0,
      resultRefs: []
    }
  };
}

describe("useAgentRunActions", () => {
  it("keeps successful Agent answers in the transcript instead of global notices", async () => {
    const answer = "Long customs comparison answer that belongs in the chat transcript, not the home notice.";
    vi.mocked(runAgentDraftStream).mockResolvedValueOnce(agentRun(answer));
    const setAgentNotice = vi.fn();
    const finishRunTranscript = vi.fn();
    const setLastTestRun = vi.fn();
    const onRunVariableUpdates = vi.fn();
    const hookOptions: Parameters<typeof useAgentRunActions>[0] = {
      activeAgent: {
        ...agentDraft(),
        variables: [{
          variableId: "variable-region",
          kind: "string",
          name: "Region"
        }]
      },
      activeConversationId: "conversation-test",
      debugVariables: { "variable-region": "Singapore" },
      agentName: "Customs assistant",
      persistedEditorSnapshot: "snapshot",
      previewInput: "Compare invoice and declaration.",
      projectRequiredMessage: "Select a project first.",
      testFailedMessage: "Test failed.",
      isAutosaveBaseline: () => true,
      beginRunTranscript: vi.fn(),
      clearRunSelection: vi.fn(),
      failRunTranscript: vi.fn(),
      finishRunTranscript,
      recordRunProgress: vi.fn(),
      loadAgentRunHistory: vi.fn(),
      onRunVariableUpdates,
      requestScopeStillCurrent: () => true,
      runRequestRef: { current: 0 },
      saveActiveAgent: vi.fn(),
      setAgentNotice,
      setLastTestRun,
      setPreviewInput: vi.fn(),
      setTestingAgent: vi.fn()
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    let actions: ReturnType<typeof useAgentRunActions> | undefined;
    function Harness() {
      actions = useAgentRunActions(hookOptions);
      return null;
    }

    act(() => root.render(createElement(Harness)));

    await act(async () => {
      await actions?.runAgentTest();
    });

    expect(finishRunTranscript).toHaveBeenCalledWith(expect.objectContaining({ answer }));
    expect(setLastTestRun).toHaveBeenCalledWith(expect.objectContaining({ answer }));
    expect(onRunVariableUpdates).toHaveBeenCalledWith(expect.objectContaining({ answer }));
    expect(setAgentNotice).toHaveBeenCalledWith(null);
    expect(setAgentNotice).not.toHaveBeenCalledWith(answer);
    expect(runAgentDraftStream).toHaveBeenCalledWith(expect.objectContaining({
      parameterInputs: {
        "variable-region": { type: "string", value: "Singapore" }
      }
    }));
    act(() => root.unmount());
    container.remove();
  });

  it("returns media outputs when the auxiliary run history refresh fails", async () => {
    const response = agentRun("Spoken answer");
    response.mediaOutputs = [{
      kind: "audio",
      blobRef: "blob://platform-blobs/tenant-one/aip-media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      contentType: "audio/wav",
      sizeBytes: 48_000,
      sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      model: "xiaomi-mimo-v2-5-tts",
      voice: "default",
      responseFormat: "wav"
    }];
    vi.mocked(runAgentDraftStream).mockResolvedValueOnce(response);
    const loadAgentRunHistory = vi.fn().mockRejectedValueOnce(new Error("history unavailable"));
    const failRunTranscript = vi.fn();
    const setAgentNotice = vi.fn();
    const hookOptions: Parameters<typeof useAgentRunActions>[0] = {
      activeAgent: agentDraft(),
      activeConversationId: "conversation-test",
      agentName: "Customs assistant",
      persistedEditorSnapshot: "snapshot",
      previewInput: "Read the answer aloud.",
      projectRequiredMessage: "Select a project first.",
      testFailedMessage: "Test failed.",
      isAutosaveBaseline: () => true,
      beginRunTranscript: vi.fn(),
      clearRunSelection: vi.fn(),
      failRunTranscript,
      finishRunTranscript: vi.fn(),
      recordRunProgress: vi.fn(),
      loadAgentRunHistory,
      requestScopeStillCurrent: () => true,
      runRequestRef: { current: 0 },
      saveActiveAgent: vi.fn(),
      setAgentNotice,
      setLastTestRun: vi.fn(),
      setPreviewInput: vi.fn(),
      setTestingAgent: vi.fn()
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    let actions: ReturnType<typeof useAgentRunActions> | undefined;
    function Harness() {
      actions = useAgentRunActions(hookOptions);
      return null;
    }

    act(() => root.render(createElement(Harness)));

    let result: Awaited<ReturnType<ReturnType<typeof useAgentRunActions>["runAgentTest"]>> | undefined;
    await act(async () => {
      result = await actions?.runAgentTest({
        interactionMode: "voice",
        speech: { modelId: "xiaomi-mimo-v2-5-tts" }
      });
    });

    expect(loadAgentRunHistory).toHaveBeenCalledWith("agent-one", expect.objectContaining(binding));
    expect(result?.mediaOutputs).toEqual(response.mediaOutputs);
    expect(failRunTranscript).not.toHaveBeenCalled();
    expect(setAgentNotice).toHaveBeenCalledWith(null);
    expect(setAgentNotice).not.toHaveBeenCalledWith("history unavailable");
    act(() => root.unmount());
    container.remove();
  });
});
