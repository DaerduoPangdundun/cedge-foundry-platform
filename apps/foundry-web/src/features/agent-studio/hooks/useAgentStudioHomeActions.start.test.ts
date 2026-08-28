import { describe, expect, it, vi } from "vitest";
import type { PersistedAgentEditorState } from "../model/agentStudioModel";
import { useAgentStudioHomeActions } from "./useAgentStudioHomeActions";

function editorState(): PersistedAgentEditorState {
  return {
    name: "Untitled AIP Agent",
    description: "",
    model: "deepseek-v4-pro",
    speechModel: "",
    temperature: 0,
    instructions: "Use configured context and tools before answering.",
    toolNames: [],
    toolBindings: [],
    objectSetIds: [],
    variables: [],
    governance: {
      citationsRequired: true,
      approvalRequiredForWrites: true,
      feedbackEnabled: true,
    },
    publishSettings: {
      function: { enabled: false },
    },
  };
}

describe("useAgentStudioHomeActions", () => {
  it("starts a new agent from the agent type step with a clean draft", () => {
    const resetEditorDraft = vi.fn();
    const setRuntimeAgentBinding = vi.fn();
    const setActiveStep = vi.fn();
    const setStudioMode = vi.fn();
    const { startNewAgent } = useAgentStudioHomeActions({
      agentName: "Untitled AIP Agent",
      currentProject: null,
      currentProjectId: "official-demo-project",
      persistedEditorState: editorState(),
      projectRequiredMessage: "Select a project first.",
      saveFailedMessage: "Save failed.",
      draftCreatedMessage: "Draft created.",
      loadDraftFailedMessage: "Load failed.",
      selectedAgentType: "standard",
      reserveRuntimeAgentResource: vi.fn(),
      applyAgentDraft: vi.fn(),
      loadAgents: vi.fn(),
      loadPublishedApps: vi.fn(),
      openAgentRequestRef: { current: 0 },
      openAgentRequestStillCurrent: vi.fn(),
      resetEditorDraft,
      onSelect: vi.fn(),
      selectPublishedApplication: vi.fn(),
      setActiveStep,
      setAgentNotice: vi.fn(),
      setRuntimeAgentBinding,
      setStudioMode,
    });

    startNewAgent();

    expect(resetEditorDraft).toHaveBeenCalledTimes(1);
    expect(setRuntimeAgentBinding).toHaveBeenCalledWith(null);
    expect(setActiveStep).toHaveBeenCalledWith("agentType");
    expect(setStudioMode).toHaveBeenCalledWith("wizard");
  });
});
