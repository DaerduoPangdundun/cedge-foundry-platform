import type { Dispatch, SetStateAction } from "react";
import type { useI18n } from "../../../i18n/context";
import type { PlatformLongTurnMemorySearchResponse } from "../../../shared/types";
import type {
  AgentStudioMode,
  AgentTestRun,
  PublishedAgentSummary
} from "./longTurnMemoryAgentDemoModel";
import type {
  EnterpriseSearchFilter
} from "./longTurnMemoryEnterpriseSearchModel";
import {
  buildAgentMemoryDraft,
  nextAgentStudioVersion,
  type LongTurnMemoryAgentLaunchItem
} from "./longTurnMemoryAgentDerivedState";
import {
  TUTORIAL_AGENT_TEST_PROMPT,
  TUTORIAL_FOLLOWUP_SEARCH,
  TUTORIAL_SAMPLE_DATASET_ID,
  TUTORIAL_SAMPLE_SEARCH,
  TUTORIAL_SAMPLE_TITLE
} from "./longTurnMemoryRuntime";

type LongTurnMemoryI18n = ReturnType<typeof useI18n>;
type StateSetter<T> = Dispatch<SetStateAction<T>>;
type SetTimeoutFn = (handler: () => void, timeoutMs: number) => unknown;

type AgentStudioWorkflowOptions = {
  agentInstructionText: string;
  agentLaunchItems: LongTurnMemoryAgentLaunchItem[];
  agentTestPrompt: string;
  composerText: string;
  configuredAgent?: LongTurnMemoryAgentLaunchItem;
  configuredDatasetId: string;
  datasetId: string;
  defaultAgentInstructionText: string;
  draftAgentName: string;
  enabledKnowledgeSourceCount: number;
  i18n: LongTurnMemoryI18n;
  onOpenAgentStudio?: () => void;
  publishedAgentDatasetId?: string;
  requiredAgentVariableCount: number;
  searchQuery: string;
  selectedDatasetId: string;
  now?: () => string;
  setTimeoutFn?: SetTimeoutFn;
  setAgentDraftSavedAt: StateSetter<string | null>;
  setAgentInstructionText: StateSetter<string>;
  setAgentPublishedAt: StateSetter<string | null>;
  setAgentStudioLaunchToastOpen: StateSetter<boolean>;
  setAgentStudioMode: StateSetter<AgentStudioMode>;
  setAgentTestRun: StateSetter<AgentTestRun | null>;
  setAgentVersion: StateSetter<string>;
  setConfiguredAgentId: StateSetter<string>;
  setConfiguredMemoryDatasetId: StateSetter<string>;
  setComposerText: StateSetter<string>;
  setDatasetId: StateSetter<string>;
  setDocumentText: StateSetter<string>;
  setDocumentTitle: StateSetter<string>;
  setEnterpriseSearchFilter: StateSetter<EnterpriseSearchFilter>;
  setEnterpriseSearchOpen: StateSetter<boolean>;
  setEnterpriseSearchQuery: StateSetter<string>;
  setPublishedAgentSummary: StateSetter<PublishedAgentSummary | null>;
  setSearchQuery: StateSetter<string>;
  setSearchResponse: StateSetter<PlatformLongTurnMemorySearchResponse | null>;
  setSelectedDatasetId: StateSetter<string>;
  setSourcesExpanded: StateSetter<boolean>;
};

export function useLongTurnMemoryAgentStudioWorkflow({
  agentInstructionText,
  agentLaunchItems,
  agentTestPrompt,
  composerText,
  configuredAgent,
  configuredDatasetId,
  datasetId,
  defaultAgentInstructionText,
  draftAgentName,
  enabledKnowledgeSourceCount,
  i18n,
  now = () => new Date().toISOString(),
  onOpenAgentStudio,
  publishedAgentDatasetId,
  requiredAgentVariableCount,
  searchQuery,
  selectedDatasetId,
  setTimeoutFn = (handler, timeoutMs) => window.setTimeout(handler, timeoutMs),
  setAgentDraftSavedAt,
  setAgentInstructionText,
  setAgentPublishedAt,
  setAgentStudioLaunchToastOpen,
  setAgentStudioMode,
  setAgentTestRun,
  setAgentVersion,
  setConfiguredAgentId,
  setConfiguredMemoryDatasetId,
  setComposerText,
  setDatasetId,
  setDocumentText,
  setDocumentTitle,
  setEnterpriseSearchFilter,
  setEnterpriseSearchOpen,
  setEnterpriseSearchQuery,
  setPublishedAgentSummary,
  setSearchQuery,
  setSearchResponse,
  setSelectedDatasetId,
  setSourcesExpanded
}: AgentStudioWorkflowOptions) {
  const openAipAgentStudioFromSearch = () => {
    const nextDatasetId = selectedDatasetId || datasetId || TUTORIAL_SAMPLE_DATASET_ID;
    setEnterpriseSearchOpen(false);
    setEnterpriseSearchQuery("aip agent studio");
    setEnterpriseSearchFilter("apps");
    setAgentStudioMode("home");
    setSelectedDatasetId(nextDatasetId);
    setConfiguredAgentId(agentLaunchItems[0]?.id ?? "agent-memory-assistant");
    setConfiguredMemoryDatasetId(nextDatasetId);
    setComposerText(TUTORIAL_FOLLOWUP_SEARCH);
    setAgentStudioLaunchToastOpen(true);
    onOpenAgentStudio?.();
  };

  const openAgentMemoryObjectFromSearch = () => {
    const prompt = agentTestPrompt.trim() || TUTORIAL_AGENT_TEST_PROMPT;
    const { memoryText, memoryTitle } = buildAgentMemoryDraft(prompt, i18n);
    setEnterpriseSearchOpen(false);
    setEnterpriseSearchQuery("agent memory");
    setEnterpriseSearchFilter("objects");
    setAgentTestRun({
      prompt,
      datasetId: publishedAgentDatasetId || selectedDatasetId || datasetId || configuredDatasetId,
      memoryTitle,
      memoryText,
      completedAt: now()
    });
    setAgentStudioMode("object");
  };

  const openObjectExplorerFromSearch = () => {
    setEnterpriseSearchOpen(false);
    setEnterpriseSearchQuery("object explorer");
    setEnterpriseSearchFilter("apps");
    setAgentStudioMode("explorer");
  };

  const createAipAgent = () => {
    const nextDatasetId = selectedDatasetId || datasetId || TUTORIAL_SAMPLE_DATASET_ID;
    setAgentStudioMode("loading");
    setTimeoutFn(() => {
      const createdAt = now();
      setConfiguredAgentId("agent-long-term-memory-draft");
      setConfiguredMemoryDatasetId(nextDatasetId);
      setAgentVersion("v0.1");
      setAgentDraftSavedAt(createdAt);
      setAgentPublishedAt(null);
      setPublishedAgentSummary({
        title: draftAgentName.trim() || i18n.t("aipControl.longTurnMemory.agentWithLongTermMemory"),
        datasetId: nextDatasetId,
        sourceCount: enabledKnowledgeSourceCount || 1,
        variableCount: requiredAgentVariableCount,
        publishedAt: createdAt
      });
      setAgentStudioMode("builder");
    }, 700);
  };

  const startNewConversation = () => {
    setSearchResponse(null);
    setSearchQuery("");
    setComposerText("");
    setSourcesExpanded(false);
  };

  const selectMemoryContext = (nextDatasetId: string) => {
    setSelectedDatasetId(nextDatasetId);
    if (!searchQuery.trim()) {
      setSearchQuery(TUTORIAL_SAMPLE_SEARCH);
    }
    if (!composerText.trim()) {
      setComposerText(TUTORIAL_FOLLOWUP_SEARCH);
    }
  };

  const launchAgent = (nextDatasetId: string) => {
    selectMemoryContext(nextDatasetId);
    setSearchResponse(null);
    setSourcesExpanded(false);
    setComposerText(TUTORIAL_FOLLOWUP_SEARCH);
  };

  const openAgentConfiguration = (agentId: string, nextDatasetId: string) => {
    setConfiguredAgentId(agentId);
    setConfiguredMemoryDatasetId(nextDatasetId);
    if (!agentInstructionText.trim()) {
      setAgentInstructionText(defaultAgentInstructionText);
    }
  };

  const applyAgentConfiguration = () => {
    const nextDatasetId = configuredDatasetId;
    setSelectedDatasetId(nextDatasetId);
    setDatasetId(nextDatasetId);
    setDocumentTitle(configuredAgent?.title ?? TUTORIAL_SAMPLE_TITLE);
    setDocumentText(agentInstructionText.trim() || defaultAgentInstructionText);
    setComposerText(TUTORIAL_FOLLOWUP_SEARCH);
    setSearchResponse(null);
    setSourcesExpanded(false);
  };

  const publishAgentConfiguration = () => {
    const nextDatasetId = configuredDatasetId;
    applyAgentConfiguration();
    setPublishedAgentSummary({
      title: configuredAgent?.title ?? i18n.t("aipControl.longTurnMemory.agentName"),
      datasetId: nextDatasetId,
      sourceCount: enabledKnowledgeSourceCount || 1,
      variableCount: requiredAgentVariableCount,
      publishedAt: now()
    });
    setConfiguredAgentId("");
  };

  const saveAgentStudioDraft = () => {
    setAgentDraftSavedAt(now());
  };

  const publishAgentStudioVersion = () => {
    const publishedAt = now();
    const nextDatasetId = selectedDatasetId || datasetId || configuredDatasetId || TUTORIAL_SAMPLE_DATASET_ID;
    setAgentDraftSavedAt(publishedAt);
    setAgentPublishedAt(publishedAt);
    setAgentVersion((version) => nextAgentStudioVersion(version));
    setPublishedAgentSummary({
      title: draftAgentName.trim() || i18n.t("aipControl.longTurnMemory.agentWithLongTermMemory"),
      datasetId: nextDatasetId,
      sourceCount: enabledKnowledgeSourceCount || 1,
      variableCount: requiredAgentVariableCount,
      publishedAt
    });
  };

  return {
    applyAgentConfiguration,
    createAipAgent,
    launchAgent,
    openAgentConfiguration,
    openAgentMemoryObjectFromSearch,
    openAipAgentStudioFromSearch,
    openObjectExplorerFromSearch,
    publishAgentConfiguration,
    publishAgentStudioVersion,
    saveAgentStudioDraft,
    selectMemoryContext,
    startNewConversation
  };
}
