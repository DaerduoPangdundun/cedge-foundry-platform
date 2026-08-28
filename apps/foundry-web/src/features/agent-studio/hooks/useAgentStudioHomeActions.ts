import type { MutableRefObject } from "react";
import type { PlatformApplicationSummary } from "#shared/applications";
import type { FileExplorerRecord, Selection } from "../../../shared/types";
import {
  createAgentDraft,
  getAgentDraft
} from "../services/agentStudioPersistence";
import {
  normalizeRuntimeAgentDraft,
  RUNTIME_AGENT_RESOURCE_TYPE,
  runtimeAgentBindingFromDraft,
  type RuntimeAgentResourceBinding
} from "../model/resourceBinding";
import type {
  AgentHomeRow,
  AgentTypeId,
  StudioMode,
  StudioStepId
} from "../model/types";
import type { PersistedAgentEditorState } from "../model/agentStudioModel";

export function useAgentStudioHomeActions({
  agentName,
  currentProject,
  currentProjectId,
  persistedEditorState,
  projectRequiredMessage,
  saveFailedMessage,
  draftCreatedMessage,
  loadDraftFailedMessage,
  selectedAgentType,
  reserveRuntimeAgentResource,
  applyAgentDraft,
  loadAgents,
  loadPublishedApps,
  openAgentRequestRef,
  openAgentRequestStillCurrent,
  resetEditorDraft,
  onSelect,
  selectPublishedApplication,
  setActiveStep,
  setAgentNotice,
  setRuntimeAgentBinding,
  setStudioMode
}: {
  agentName: string;
  currentProject: FileExplorerRecord | null;
  currentProjectId: string | null;
  persistedEditorState: PersistedAgentEditorState;
  projectRequiredMessage: string;
  saveFailedMessage: string;
  draftCreatedMessage: string;
  loadDraftFailedMessage: string;
  selectedAgentType: AgentTypeId;
  reserveRuntimeAgentResource: (name: string) => Promise<RuntimeAgentResourceBinding>;
  applyAgentDraft: (agent: Parameters<typeof normalizeRuntimeAgentDraft>[0], bindingOverride?: RuntimeAgentResourceBinding | null) => boolean;
  loadAgents: () => Promise<unknown>;
  loadPublishedApps: (binding?: RuntimeAgentResourceBinding | null) => Promise<{ apps: PlatformApplicationSummary[] } | null>;
  openAgentRequestRef: MutableRefObject<number>;
  openAgentRequestStillCurrent: (requestId: number, projectId: string | null) => boolean;
  resetEditorDraft: () => void;
  onSelect: (selection: Selection) => void;
  selectPublishedApplication: (app: PlatformApplicationSummary) => void;
  setActiveStep: (step: StudioStepId) => void;
  setAgentNotice: (notice: string | null) => void;
  setRuntimeAgentBinding: (binding: RuntimeAgentResourceBinding | null) => void;
  setStudioMode: (mode: StudioMode) => void;
}) {
  function startNewAgent() {
    if (!currentProjectId) {
      setAgentNotice(projectRequiredMessage);
      return;
    }
    resetEditorDraft();
    setRuntimeAgentBinding(null);
    setActiveStep("agentType");
    setStudioMode("wizard");
  }

  async function openExistingAgent(row: AgentHomeRow) {
    const rowBinding: RuntimeAgentResourceBinding = {
      projectId: row.projectId,
      resourceId: row.resourceId,
      resourceType: RUNTIME_AGENT_RESOURCE_TYPE
    };
    if (rowBinding.projectId !== currentProjectId) {
      setAgentNotice(projectRequiredMessage);
      return;
    }
    const requestId = openAgentRequestRef.current + 1;
    openAgentRequestRef.current = requestId;
    const requestProjectId = rowBinding.projectId;
    try {
      const response = await getAgentDraft({ agentId: row.agentId, binding: rowBinding });
      if (!openAgentRequestStillCurrent(requestId, requestProjectId)) return;
      const draftBinding = runtimeAgentBindingFromDraft(response.draft) ?? rowBinding;
      if (draftBinding.projectId !== currentProjectId || draftBinding.resourceId !== row.resourceId) {
        setAgentNotice(projectRequiredMessage);
        return;
      }
      applyAgentDraft(normalizeRuntimeAgentDraft(response.draft, draftBinding), draftBinding);
      onSelect({
        type: "projectCreatedResource",
        id: draftBinding.resourceId,
        payload: {
          projectId: draftBinding.projectId,
          resourceId: draftBinding.resourceId,
          resourceType: draftBinding.resourceType,
          resourceName: row.title
        }
      });
      const apps = await loadPublishedApps(rowBinding);
      if (!openAgentRequestStillCurrent(requestId, requestProjectId)) return;
      const publishedApp = apps?.apps.find((app) =>
        app.producerAppId === row.agentId &&
        app.projectId === rowBinding.projectId &&
        app.resourceId === rowBinding.resourceId &&
        app.resourceType === RUNTIME_AGENT_RESOURCE_TYPE
      );
      if (publishedApp) selectPublishedApplication(publishedApp);
      setAgentNotice(null);
    } catch (error) {
      if (!openAgentRequestStillCurrent(requestId, requestProjectId)) return;
      setAgentNotice(error instanceof Error ? error.message : loadDraftFailedMessage);
    }
  }

  async function finishCreate() {
    if (!currentProjectId) {
      setAgentNotice(projectRequiredMessage);
      return;
    }
    try {
      const binding = await reserveRuntimeAgentResource(agentName);
      const response = await createAgentDraft({
        agentType: selectedAgentType,
        binding,
        currentProject,
        state: persistedEditorState
      });
      const draft = normalizeRuntimeAgentDraft(response.draft, binding);
      applyAgentDraft(draft, binding);
      await loadAgents();
      setAgentNotice(draftCreatedMessage);
      setStudioMode("editor");
    } catch (error) {
      setAgentNotice(error instanceof Error ? error.message : saveFailedMessage);
    }
  }

  return {
    finishCreate,
    openExistingAgent,
    startNewAgent
  };
}
