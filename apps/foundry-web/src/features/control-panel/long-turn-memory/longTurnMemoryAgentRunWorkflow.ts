import type { Dispatch, SetStateAction } from "react";
import type { useI18n } from "../../../i18n/context";
import type { PlatformLongTurnMemorySearchResponse } from "../../../shared/types";
import { serviceAccountErrorMessage } from "../shared/utils";
import {
  drainLongTurnMemoryJobs,
  searchLongTurnMemory,
  startLongTurnMemoryJob,
  type LongTurnMemoryScopeInput
} from "./client";
import type {
  AgentQueryRun,
  AgentTestRun
} from "./longTurnMemoryAgentDemoModel";
import { appendAgentTestRun, buildAgentMemoryDraft } from "./longTurnMemoryAgentDerivedState";
import {
  TUTORIAL_AGENT_TEST_PROMPT,
  TUTORIAL_FOLLOWUP_SEARCH
} from "./longTurnMemoryRuntime";

type LongTurnMemoryI18n = ReturnType<typeof useI18n>;
type StateSetter<T> = Dispatch<SetStateAction<T>>;

type AgentRunServices = {
  drainJobs?: typeof drainLongTurnMemoryJobs;
  now?: () => string;
  refresh: () => Promise<void>;
  searchMemory?: typeof searchLongTurnMemory;
  startJob?: typeof startLongTurnMemoryJob;
  timestamp?: () => number;
};

type PublishedAgentTestWorkflowOptions = {
  agentTestPrompt: string;
  configuredDatasetId: string;
  datasetId: string;
  i18n: LongTurnMemoryI18n;
  maxChunksPerRun: number;
  publishedAgentDatasetId?: string;
  scope: LongTurnMemoryScopeInput;
  scopeReady: boolean;
  selectedDatasetId: string;
  services: AgentRunServices;
  setAgentAnswerCopied: StateSetter<boolean>;
  setAgentAnswerUseful: StateSetter<boolean>;
  setAgentQueryRun: StateSetter<AgentQueryRun | null>;
  setAgentTestRun: StateSetter<AgentTestRun | null>;
  setAgentTestRunning: StateSetter<boolean>;
  setAgentTestRuns: StateSetter<AgentTestRun[]>;
  setComposerText: StateSetter<string>;
  setError: StateSetter<string | null>;
  setSearchQuery: StateSetter<string>;
  setSearchResponse: StateSetter<PlatformLongTurnMemorySearchResponse | null>;
  setSelectedDatasetId: StateSetter<string>;
  setSourcesExpanded: StateSetter<boolean>;
  setWorking: StateSetter<boolean>;
};

type RunAgentWorkflowOptions = {
  datasetId: string;
  i18n: LongTurnMemoryI18n;
  now?: () => string;
  scope: LongTurnMemoryScopeInput;
  scopeReady: boolean;
  searchMemory?: typeof searchLongTurnMemory;
  setAgentQueryRun: StateSetter<AgentQueryRun | null>;
  setComposerText: StateSetter<string>;
  setError: StateSetter<string | null>;
  setSearchQuery: StateSetter<string>;
  setSearchResponse: StateSetter<PlatformLongTurnMemorySearchResponse | null>;
  setSelectedDatasetId: StateSetter<string>;
  setSourcesExpanded: StateSetter<boolean>;
  setWorking: StateSetter<boolean>;
};

function completedAt(services: Pick<AgentRunServices, "now">): string {
  return services.now?.() ?? new Date().toISOString();
}

export async function runPublishedAgentTestWorkflow({
  agentTestPrompt,
  configuredDatasetId,
  datasetId,
  i18n,
  maxChunksPerRun,
  publishedAgentDatasetId,
  scope,
  scopeReady,
  selectedDatasetId,
  services,
  setAgentAnswerCopied,
  setAgentAnswerUseful,
  setAgentQueryRun,
  setAgentTestRun,
  setAgentTestRunning,
  setAgentTestRuns,
  setComposerText,
  setError,
  setSearchQuery,
  setSearchResponse,
  setSelectedDatasetId,
  setSourcesExpanded,
  setWorking
}: PublishedAgentTestWorkflowOptions): Promise<void> {
  const prompt = agentTestPrompt.trim() || TUTORIAL_AGENT_TEST_PROMPT;
  const nextDatasetId = publishedAgentDatasetId || selectedDatasetId || datasetId || configuredDatasetId;
  const isRememberPrompt = /^remember:/i.test(prompt);

  setComposerText(prompt);
  setSearchQuery(prompt);
  setSelectedDatasetId(nextDatasetId);
  setAgentAnswerCopied(false);
  setAgentAnswerUseful(false);

  if (!isRememberPrompt) {
    if (!scopeReady) {
      setAgentQueryRun({
        prompt,
        datasetId: nextDatasetId,
        retrieval: "none",
        sources: [],
        completedAt: completedAt(services)
      });
      return;
    }

    setWorking(true);
    setError(null);
    try {
      const response = await (services.searchMemory ?? searchLongTurnMemory)(scope, prompt, nextDatasetId, 5);
      setSearchResponse(response);
      setSourcesExpanded(true);
      setAgentQueryRun({
        prompt,
        datasetId: nextDatasetId,
        retrieval: response.retrieval,
        sources: response.results,
        completedAt: completedAt(services)
      });
    } catch (searchError) {
      setError(serviceAccountErrorMessage(searchError, i18n.t("aipControl.longTurnMemory.searchFailed")));
    } finally {
      setWorking(false);
    }
    return;
  }

  const { memoryText, memoryTitle } = buildAgentMemoryDraft(prompt, i18n);
  const nextRun = {
    prompt,
    datasetId: nextDatasetId,
    memoryTitle,
    memoryText,
    completedAt: completedAt(services)
  };
  setAgentQueryRun(null);
  setAgentTestRun(nextRun);
  if (!scopeReady) return;

  setAgentTestRunning(true);
  setWorking(true);
  setError(null);
  try {
    await (services.startJob ?? startLongTurnMemoryJob)(scope, {
      datasetId: nextDatasetId,
      documents: [{
        documentId: `${nextDatasetId}-agent-test-${services.timestamp?.() ?? Date.now()}`,
        title: memoryTitle,
        text: memoryText
      }],
      embed: true,
      maxChunksPerRun
    });
    await (services.drainJobs ?? drainLongTurnMemoryJobs)(scope, 1);
    await services.refresh();
    setAgentTestRuns((runs) => appendAgentTestRun(runs, nextRun));
  } catch (testError) {
    setError(serviceAccountErrorMessage(testError, i18n.t("aipControl.longTurnMemory.agentTestFailed")));
  } finally {
    setAgentTestRunning(false);
    setWorking(false);
  }
}

export async function runAgentWorkflow({
  datasetId,
  i18n,
  now,
  scope,
  scopeReady,
  searchMemory = searchLongTurnMemory,
  setAgentQueryRun,
  setComposerText,
  setError,
  setSearchQuery,
  setSearchResponse,
  setSelectedDatasetId,
  setSourcesExpanded,
  setWorking
}: RunAgentWorkflowOptions): Promise<void> {
  setSelectedDatasetId(datasetId);
  setComposerText(TUTORIAL_FOLLOWUP_SEARCH);
  setSearchQuery(TUTORIAL_FOLLOWUP_SEARCH);
  setSourcesExpanded(false);
  if (!scopeReady) return;

  setWorking(true);
  setError(null);
  try {
    const response = await searchMemory(scope, TUTORIAL_FOLLOWUP_SEARCH, datasetId, 8);
    setSearchResponse(response);
    setSourcesExpanded(true);
    setAgentQueryRun({
      prompt: TUTORIAL_FOLLOWUP_SEARCH,
      datasetId,
      retrieval: response.retrieval,
      sources: response.results,
      completedAt: now?.() ?? new Date().toISOString()
    });
  } catch (searchError) {
    setError(serviceAccountErrorMessage(searchError, i18n.t("aipControl.longTurnMemory.searchFailed")));
  } finally {
    setWorking(false);
  }
}
