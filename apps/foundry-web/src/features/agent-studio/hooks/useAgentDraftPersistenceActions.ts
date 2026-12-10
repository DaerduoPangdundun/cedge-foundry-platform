import type { MutableRefObject } from "react";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import type { FileExplorerRecord } from "../../../shared/types";
import {
  createAgentDraft,
  patchAgentDraft,
  putAgentDraft
} from "../services/agentStudioPersistence";
import {
  normalizeRuntimeAgentDraft,
  runtimeAgentBindingFromDraft,
  type RuntimeAgentResourceBinding
} from "../model/resourceBinding";
import type { AgentTypeId, StudioMode } from "../model/types";
import {
  persistedAgentStateFromRecord,
  persistedAgentStateSnapshot,
  type PersistedAgentEditorState
} from "../model/agentStudioModel";

export function useAgentDraftPersistenceActions({
  activeAgent,
  currentProject,
  currentProjectId,
  draftSavedMessage,
  draftSavedWithValidationMessage,
  persistedEditorSnapshot,
  persistedEditorState,
  persistedEditorStateRef,
  projectRequiredMessage,
  saveFailedMessage,
  selectedAgentType,
  studioMode,
  applyAgentDraft,
  beginManualSave,
  isAutosaveBaseline,
  isAutosaveSequenceCurrent,
  loadAgents,
  markAutosaveBaseline,
  requestScopeStillCurrent,
  setActiveAgent,
  setAgentNotice,
  setAutosaveError,
  setAutosaveState,
  setSavingAgent,
  updateAgentDraftRow
}: {
  activeAgent: PlatformAgentDraftRecord | null;
  currentProject: FileExplorerRecord | null;
  currentProjectId: string | null;
  draftSavedMessage: string;
  draftSavedWithValidationMessage: (count: number) => string;
  persistedEditorSnapshot: string;
  persistedEditorState: PersistedAgentEditorState;
  persistedEditorStateRef: MutableRefObject<PersistedAgentEditorState | null>;
  projectRequiredMessage: string;
  saveFailedMessage: string;
  selectedAgentType: AgentTypeId;
  studioMode: StudioMode;
  applyAgentDraft: (
    agent: PlatformAgentDraftRecord,
    bindingOverride?: RuntimeAgentResourceBinding | null,
    options?: { preserveRunState?: boolean }
  ) => boolean;
  beginManualSave: () => void;
  isAutosaveBaseline: (snapshot: string) => boolean;
  isAutosaveSequenceCurrent: (sequence: number) => boolean;
  loadAgents: () => Promise<unknown>;
  markAutosaveBaseline: (snapshot: string, state?: "idle" | "pending" | "saving" | "saved" | "error", error?: string | null) => void;
  requestScopeStillCurrent: (projectId: string | null, resourceId?: string) => boolean;
  setActiveAgent: (updater: (current: PlatformAgentDraftRecord | null) => PlatformAgentDraftRecord | null) => void;
  setAgentNotice: (notice: string | null) => void;
  setAutosaveError: (error: string | null) => void;
  setAutosaveState: (state: "idle" | "pending" | "saving" | "saved" | "error") => void;
  setSavingAgent: (saving: boolean) => void;
  updateAgentDraftRow: (draft: PlatformAgentDraftRecord) => void;
}) {
  async function autosaveActiveAgent(
    agentId: string,
    state: PersistedAgentEditorState,
    sequence: number,
    binding: RuntimeAgentResourceBinding | null
  ) {
    if (!currentProjectId || !binding) {
      setAutosaveState("error");
      setAutosaveError(projectRequiredMessage);
      return;
    }
    setAutosaveState("saving");
    const requestProjectId = binding.projectId;
    const requestResourceId = binding.resourceId;
    try {
      const response = await patchAgentDraft({
        agentId,
        binding,
        currentProject,
        state
      });
      if (!isAutosaveSequenceCurrent(sequence) || !requestScopeStillCurrent(requestProjectId, requestResourceId)) return;
      const draft = normalizeRuntimeAgentDraft(response.draft, binding);
      markAutosaveBaseline(
        persistedAgentStateSnapshot(persistedAgentStateFromRecord(draft)),
        response.validation && !response.validation.ok ? "error" : "saved",
        response.validation && !response.validation.ok
          ? draftSavedWithValidationMessage(response.validation.summary.errors)
          : null
      );
      setActiveAgent((current) => current?.agentId === agentId ? draft : current);
      updateAgentDraftRow(draft);
    } catch (error) {
      if (!isAutosaveSequenceCurrent(sequence) || !requestScopeStillCurrent(requestProjectId, requestResourceId)) return;
      setAutosaveState("error");
      setAutosaveError(error instanceof Error ? error.message : saveFailedMessage);
    }
  }

  async function saveActiveAgent(stateOverride?: PersistedAgentEditorState): Promise<PlatformAgentDraftRecord | null> {
    if (!currentProjectId) {
      setAgentNotice(projectRequiredMessage);
      return null;
    }
    const state = stateOverride ?? persistedEditorState;
    beginManualSave();
    setSavingAgent(true);
    try {
      const createdResponse = activeAgent ? null : await createAgentDraft({
        agentType: selectedAgentType,
        projectId: currentProjectId,
        currentProject,
        state
      });
      const draft = activeAgent ?? createdResponse!.draft;
      const binding = runtimeAgentBindingFromDraft(draft);
      if (!binding) throw new Error(projectRequiredMessage);
      const response = activeAgent ? await putAgentDraft({
        agentId: draft.agentId,
        binding,
        currentProject,
        state
      }) : createdResponse!;
      const savedDraft = normalizeRuntimeAgentDraft(response.draft, binding);
      applyAgentDraft(savedDraft, binding, { preserveRunState: true });
      await loadAgents();
      const validation = response.validation;
      setAgentNotice(validation && !validation.ok
        ? draftSavedWithValidationMessage(validation.summary.errors)
        : draftSavedMessage);
      return savedDraft;
    } catch (error) {
      setAgentNotice(error instanceof Error ? error.message : saveFailedMessage);
      return null;
    } finally {
      setSavingAgent(false);
    }
  }

  function flushActiveAgentDraft(
    instructionsOverride?: string,
    statePatch: Partial<PersistedAgentEditorState> = {}
  ): void {
    if (studioMode !== "editor") return;
    const state = persistedEditorStateRef.current ?? persistedEditorState;
    const nextState = {
      ...state,
      ...statePatch,
      ...(instructionsOverride === undefined ? {} : { instructions: instructionsOverride })
    };
    const snapshot = instructionsOverride === undefined && !Object.keys(statePatch).length
      ? persistedEditorSnapshot
      : persistedAgentStateSnapshot(nextState);
    if (isAutosaveBaseline(snapshot)) return;
    void saveActiveAgent(nextState);
  }

  return {
    autosaveActiveAgent,
    flushActiveAgentDraft,
    saveActiveAgent
  };
}
