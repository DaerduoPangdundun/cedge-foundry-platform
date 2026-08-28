import type { MutableRefObject } from "react";
import type { PlatformAgentDraftRecord, PlatformAgentRunRecord } from "#shared/agents";
import {
  normalizeRuntimeAgentDraft,
  runtimeAgentBindingFromDraft,
  type RuntimeAgentResourceBinding
} from "../model/resourceBinding";
import {
  persistedAgentStateFromRecord,
  persistedAgentStateSnapshot
} from "../model/agentStudioModel";
import type { AgentTypeId, EditorPanelId, StudioMode } from "../model/types";

interface ApplyAgentDraftOptions {
  preserveRunState?: boolean;
}

export function useAgentDraftLifecycleActions({
  currentProjectId,
  projectRequiredMessage,
  openAgentRequestRef,
  applyAgentDraftFields,
  applyAgentVariables,
  applyToolBindings,
  finishRunTranscript,
  hydrateRunHistory,
  loadAgentRunHistory,
  markAutosaveBaseline,
  resetAgentDraftFields,
  resetApplicationVariables,
  resetAutosave,
  resetRunTranscript,
  resetRunInspector,
  resetToolConfiguration,
  setActiveAgent,
  setAgentNotice,
  setEditorPanel,
  setLastTestRun,
  setObjectTypePickerOpen,
  setPreviewInput,
  setPublishSuccess,
  setRuntimeAgentBinding,
  setSelectedAgentType,
  setStudioMode
}: {
  currentProjectId: string | null;
  projectRequiredMessage: string;
  openAgentRequestRef: MutableRefObject<number>;
  applyAgentDraftFields: (agent: PlatformAgentDraftRecord) => void;
  applyAgentVariables: (variables: PlatformAgentDraftRecord["variables"]) => void;
  applyToolBindings: (toolNames: string[], toolBindings: PlatformAgentDraftRecord["toolBindings"]) => void;
  finishRunTranscript: () => void;
  hydrateRunHistory: (runs: PlatformAgentRunRecord[]) => void;
  loadAgentRunHistory: (agentId: string, binding: RuntimeAgentResourceBinding) => Promise<PlatformAgentRunRecord[]>;
  markAutosaveBaseline: (snapshot: string, state?: "idle" | "pending" | "saving" | "saved" | "error", error?: string | null) => void;
  resetAgentDraftFields: () => void;
  resetApplicationVariables: () => void;
  resetAutosave: () => void;
  resetRunTranscript: () => void;
  resetRunInspector: () => void;
  resetToolConfiguration: () => void;
  setActiveAgent: (agent: PlatformAgentDraftRecord | null) => void;
  setAgentNotice: (notice: string | null) => void;
  setEditorPanel: (panel: EditorPanelId) => void;
  setLastTestRun: (run: null) => void;
  setObjectTypePickerOpen: (open: boolean) => void;
  setPreviewInput: (input: string) => void;
  setPublishSuccess: (state: null) => void;
  setRuntimeAgentBinding: (binding: RuntimeAgentResourceBinding | null) => void;
  setSelectedAgentType: (agentType: AgentTypeId) => void;
  setStudioMode: (mode: StudioMode) => void;
}) {
  function applyAgentDraft(
    agent: PlatformAgentDraftRecord,
    bindingOverride?: RuntimeAgentResourceBinding | null,
    options: ApplyAgentDraftOptions = {}
  ): boolean {
    const binding = bindingOverride ?? runtimeAgentBindingFromDraft(agent);
    if (!binding || binding.projectId !== currentProjectId) {
      setAgentNotice(projectRequiredMessage);
      return false;
    }
    const anchoredAgent = normalizeRuntimeAgentDraft(agent, binding);
    setRuntimeAgentBinding(binding);
    markAutosaveBaseline(persistedAgentStateSnapshot(persistedAgentStateFromRecord(anchoredAgent)));
    setActiveAgent(anchoredAgent);
    setSelectedAgentType(anchoredAgent.agentType);
    applyAgentDraftFields(anchoredAgent);
    applyAgentVariables(anchoredAgent.variables);
    applyToolBindings(anchoredAgent.toolNames, anchoredAgent.toolBindings);
    if (!options.preserveRunState) {
      setPreviewInput("");
      setEditorPanel("configuration");
      setObjectTypePickerOpen(false);
      setLastTestRun(null);
      resetRunTranscript();
      resetRunInspector();
    }
    setStudioMode("editor");
    const runHistoryBinding = runtimeAgentBindingFromDraft(anchoredAgent);
    if (runHistoryBinding) {
      void loadAgentRunHistory(anchoredAgent.agentId, runHistoryBinding).then(hydrateRunHistory);
    }
    return true;
  }

  function resetEditorDraft() {
    resetAutosave();
    openAgentRequestRef.current += 1;
    setActiveAgent(null);
    resetAgentDraftFields();
    setPublishSuccess(null);
    resetApplicationVariables();
    resetToolConfiguration();
    setPreviewInput("");
    setLastTestRun(null);
    finishRunTranscript();
    resetRunTranscript();
    resetRunInspector();
  }

  return {
    applyAgentDraft,
    resetEditorDraft
  };
}
