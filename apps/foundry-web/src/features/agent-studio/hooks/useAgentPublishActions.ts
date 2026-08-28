import type { PlatformAgentDraftRecord, PlatformAgentPublishedFunctionSummary } from "#shared/agents";
import type { PlatformApplicationSummary } from "#shared/applications";
import type { LogicFunctionDefinition } from "../../../shared/types";
import {
  normalizeRuntimeAgentDraft,
  runtimeAgentBindingFromDraft,
  type RuntimeAgentResourceBinding
} from "../model/resourceBinding";
import { getAgentLiteAccess, publishAgentDraft } from "../services/agentStudioPersistence";
import type {
  AgentPublishSuccessState,
  PersistedAgentEditorState
} from "../model/agentStudioModel";

export function useAgentPublishActions({
  persistedEditorState,
  projectRequiredMessage,
  publishedMessage,
  publishedWithFunctionMessage,
  publishFailedMessage,
  applyAgentDraft,
  loadAgents,
  loadLogicFunctions,
  loadPublishedApps,
  onLogicFunctionPublished,
  saveActiveAgent,
  selectPublishedApplication,
  setAgentNotice,
  setPublishSuccess,
  setSavingAgent,
  logicFunctionDefinitionFromPublishedFunction
}: {
  persistedEditorState: PersistedAgentEditorState;
  projectRequiredMessage: string;
  publishedMessage: string;
  publishedWithFunctionMessage: string;
  publishFailedMessage: string;
  applyAgentDraft: (agent: PlatformAgentDraftRecord, bindingOverride?: RuntimeAgentResourceBinding | null) => boolean;
  loadAgents: () => Promise<unknown>;
  loadLogicFunctions: () => Promise<unknown>;
  loadPublishedApps: (binding?: RuntimeAgentResourceBinding | null) => Promise<{ apps: PlatformApplicationSummary[] } | null>;
  onLogicFunctionPublished: (definition: LogicFunctionDefinition) => void;
  saveActiveAgent: () => Promise<PlatformAgentDraftRecord | null>;
  selectPublishedApplication: (app: PlatformApplicationSummary) => void;
  setAgentNotice: (notice: string | null) => void;
  setPublishSuccess: (state: AgentPublishSuccessState | null) => void;
  setSavingAgent: (saving: boolean) => void;
  logicFunctionDefinitionFromPublishedFunction: (publishedFunction: PlatformAgentPublishedFunctionSummary) => LogicFunctionDefinition;
}) {
  async function publishActiveAgent() {
    const draft = await saveActiveAgent();
    if (!draft) return;
    const binding = runtimeAgentBindingFromDraft(draft);
    if (!binding) {
      setAgentNotice(projectRequiredMessage);
      return;
    }
    setSavingAgent(true);
    try {
      const response = await publishAgentDraft({
        agentId: draft.agentId,
        binding,
        publishSettings: draft.publishSettings ?? persistedEditorState.publishSettings
      });
      const publishedDraft = normalizeRuntimeAgentDraft(response.draft, binding);
      const liteAccess = await getAgentLiteAccess({
        agentId: publishedDraft.agentId,
        binding
      });
      applyAgentDraft(publishedDraft, binding);
      await loadAgents();
      const apps = await loadPublishedApps(binding);
      if (publishedDraft.publishedFunction) {
        onLogicFunctionPublished(logicFunctionDefinitionFromPublishedFunction(publishedDraft.publishedFunction));
        await loadLogicFunctions();
      }
      const publishedApp = apps?.apps.find((app) => app.producerAppId === response.draft.agentId);
      if (publishedApp) selectPublishedApplication(publishedApp);
      setPublishSuccess({
        agentName: publishedDraft.name,
        version: publishedDraft.version,
        liteUrl: liteAccess.liteUrl,
        ...(publishedDraft.publishedAt ? { publishedAt: publishedDraft.publishedAt } : {}),
        ...(publishedDraft.publishedFunction ? { publishedFunction: publishedDraft.publishedFunction } : {}),
        ...(publishedDraft.publishSettings?.knowledgeSources?.length
          ? { knowledgeSources: publishedDraft.publishSettings.knowledgeSources }
          : {})
      });
      setAgentNotice(publishedDraft.publishedFunction ? publishedWithFunctionMessage : publishedMessage);
    } catch (error) {
      setAgentNotice(error instanceof Error ? error.message : publishFailedMessage);
    } finally {
      setSavingAgent(false);
    }
  }

  return { publishActiveAgent };
}
