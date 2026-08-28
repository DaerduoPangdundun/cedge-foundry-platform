import type { Dispatch, SetStateAction } from "react";
import { describe, expect, it, vi } from "vitest";
import type { useI18n } from "../../../i18n/context";
import type { PlatformLongTurnMemorySearchResponse } from "../../../shared/types";
import type {
  AgentStudioMode,
  AgentTestRun,
  EnterpriseSearchFilter,
  PublishedAgentSummary
} from "./longTurnMemoryDemoModel";
import type { LongTurnMemoryAgentLaunchItem } from "./longTurnMemoryAgentDerivedState";
import {
  TUTORIAL_FOLLOWUP_SEARCH,
  TUTORIAL_SAMPLE_DATASET_ID,
  TUTORIAL_SAMPLE_SEARCH,
  TUTORIAL_SAMPLE_TITLE
} from "./longTurnMemoryRuntime";
import { useLongTurnMemoryAgentStudioWorkflow } from "./useLongTurnMemoryAgentStudioWorkflow";

const i18n = {
  t: (key: string) => key
} as ReturnType<typeof useI18n>;

type AgentStudioWorkflowState = {
  agentDraftSavedAt: string | null;
  agentInstructionText: string;
  agentPublishedAt: string | null;
  agentStudioLaunchToastOpen: boolean;
  agentStudioMode: AgentStudioMode;
  agentTestRun: AgentTestRun | null;
  agentVersion: string;
  configuredAgentId: string;
  configuredMemoryDatasetId: string;
  composerText: string;
  datasetId: string;
  documentText: string;
  documentTitle: string;
  enterpriseSearchFilter: EnterpriseSearchFilter;
  enterpriseSearchOpen: boolean;
  enterpriseSearchQuery: string;
  publishedAgentSummary: PublishedAgentSummary | null;
  searchQuery: string;
  searchResponse: PlatformLongTurnMemorySearchResponse | null;
  selectedDatasetId: string;
  sourcesExpanded: boolean;
};

function applyAction<T>(current: T, action: SetStateAction<T>): T {
  return typeof action === "function" ? (action as (previous: T) => T)(current) : action;
}

function createWorkflow(
  overrides: Partial<AgentStudioWorkflowState> = {},
  options: { configuredAgent?: LongTurnMemoryAgentLaunchItem | null } = {}
) {
  const agentLaunchItems: LongTurnMemoryAgentLaunchItem[] = [{
    datasetId: "dataset-a",
    description: "Dataset A agent",
    id: "dataset-agent:dataset-a",
    status: "ready",
    title: "Dataset A Agent"
  }];
  const state: AgentStudioWorkflowState = {
    agentDraftSavedAt: null,
    agentInstructionText: "",
    agentPublishedAt: null,
    agentStudioLaunchToastOpen: false,
    agentStudioMode: "memory",
    agentTestRun: null,
    agentVersion: "v0.1",
    configuredAgentId: "",
    configuredMemoryDatasetId: "dataset-a",
    composerText: "",
    datasetId: "dataset-a",
    documentText: "",
    documentTitle: "",
    enterpriseSearchFilter: "more",
    enterpriseSearchOpen: true,
    enterpriseSearchQuery: "",
    publishedAgentSummary: null,
    searchQuery: "",
    searchResponse: {} as PlatformLongTurnMemorySearchResponse,
    selectedDatasetId: "",
    sourcesExpanded: true,
    ...overrides
  };
  const timestamps = [
    "2026-06-18T02:00:00.000Z",
    "2026-06-18T02:00:01.000Z",
    "2026-06-18T02:00:02.000Z"
  ];
  const scheduled: Array<{ handler: () => void; timeoutMs: number }> = [];
  const onOpenAgentStudio = vi.fn();
  const set = <Key extends keyof AgentStudioWorkflowState>(key: Key): Dispatch<SetStateAction<AgentStudioWorkflowState[Key]>> => (
    action
  ) => {
    state[key] = applyAction(state[key], action);
  };
  const workflow = useLongTurnMemoryAgentStudioWorkflow({
    agentInstructionText: state.agentInstructionText,
    agentLaunchItems,
    agentTestPrompt: "remember: I like persimmons",
    composerText: state.composerText,
    configuredAgent: options.configuredAgent === null ? undefined : options.configuredAgent ?? agentLaunchItems[0],
    configuredDatasetId: state.configuredMemoryDatasetId,
    datasetId: state.datasetId,
    defaultAgentInstructionText: "Default instructions",
    draftAgentName: "Long Memory Agent",
    enabledKnowledgeSourceCount: 2,
    i18n,
    now: () => timestamps.shift() ?? "2026-06-18T02:00:03.000Z",
    onOpenAgentStudio,
    publishedAgentDatasetId: state.publishedAgentSummary?.datasetId,
    requiredAgentVariableCount: 3,
    searchQuery: state.searchQuery,
    selectedDatasetId: state.selectedDatasetId,
    setTimeoutFn: (handler, timeoutMs) => {
      scheduled.push({ handler, timeoutMs });
      return 1;
    },
    setAgentDraftSavedAt: set("agentDraftSavedAt"),
    setAgentInstructionText: set("agentInstructionText"),
    setAgentPublishedAt: set("agentPublishedAt"),
    setAgentStudioLaunchToastOpen: set("agentStudioLaunchToastOpen"),
    setAgentStudioMode: set("agentStudioMode"),
    setAgentTestRun: set("agentTestRun"),
    setAgentVersion: set("agentVersion"),
    setConfiguredAgentId: set("configuredAgentId"),
    setConfiguredMemoryDatasetId: set("configuredMemoryDatasetId"),
    setComposerText: set("composerText"),
    setDatasetId: set("datasetId"),
    setDocumentText: set("documentText"),
    setDocumentTitle: set("documentTitle"),
    setEnterpriseSearchFilter: set("enterpriseSearchFilter"),
    setEnterpriseSearchOpen: set("enterpriseSearchOpen"),
    setEnterpriseSearchQuery: set("enterpriseSearchQuery"),
    setPublishedAgentSummary: set("publishedAgentSummary"),
    setSearchQuery: set("searchQuery"),
    setSearchResponse: set("searchResponse"),
    setSelectedDatasetId: set("selectedDatasetId"),
    setSourcesExpanded: set("sourcesExpanded")
  });

  return { onOpenAgentStudio, scheduled, state, workflow };
}

describe("useLongTurnMemoryAgentStudioWorkflow", () => {
  it("opens AIP Agent Studio from enterprise search with the active memory dataset", () => {
    const { onOpenAgentStudio, state, workflow } = createWorkflow();

    workflow.openAipAgentStudioFromSearch();

    expect(state.enterpriseSearchOpen).toBe(false);
    expect(state.enterpriseSearchQuery).toBe("aip agent studio");
    expect(state.enterpriseSearchFilter).toBe("apps");
    expect(state.agentStudioMode).toBe("home");
    expect(state.selectedDatasetId).toBe("dataset-a");
    expect(state.configuredAgentId).toBe("dataset-agent:dataset-a");
    expect(state.configuredMemoryDatasetId).toBe("dataset-a");
    expect(state.composerText).toBe(TUTORIAL_FOLLOWUP_SEARCH);
    expect(state.agentStudioLaunchToastOpen).toBe(true);
    expect(onOpenAgentStudio).toHaveBeenCalledOnce();
  });

  it("opens object and explorer routes from enterprise search", () => {
    const { state, workflow } = createWorkflow({
      publishedAgentSummary: {
        datasetId: "published-memory",
        publishedAt: "2026-06-18T01:00:00.000Z",
        sourceCount: 1,
        title: "Published Agent",
        variableCount: 1
      }
    });

    workflow.openAgentMemoryObjectFromSearch();

    expect(state.enterpriseSearchOpen).toBe(false);
    expect(state.enterpriseSearchQuery).toBe("agent memory");
    expect(state.enterpriseSearchFilter).toBe("objects");
    expect(state.agentStudioMode).toBe("object");
    expect(state.agentTestRun).toMatchObject({
      completedAt: "2026-06-18T02:00:00.000Z",
      datasetId: "published-memory",
      prompt: "remember: I like persimmons"
    });

    workflow.openObjectExplorerFromSearch();
    expect(state.enterpriseSearchQuery).toBe("object explorer");
    expect(state.enterpriseSearchFilter).toBe("apps");
    expect(state.agentStudioMode).toBe("explorer");
  });

  it("keeps AIP agent creation as an explicit delayed transition", () => {
    const { scheduled, state, workflow } = createWorkflow({
      datasetId: "",
      selectedDatasetId: ""
    });

    workflow.createAipAgent();

    expect(state.agentStudioMode).toBe("loading");
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0].timeoutMs).toBe(700);

    scheduled[0].handler();

    expect(state.configuredAgentId).toBe("agent-long-term-memory-draft");
    expect(state.configuredMemoryDatasetId).toBe(TUTORIAL_SAMPLE_DATASET_ID);
    expect(state.agentVersion).toBe("v0.1");
    expect(state.agentDraftSavedAt).toBe("2026-06-18T02:00:00.000Z");
    expect(state.agentPublishedAt).toBeNull();
    expect(state.agentStudioMode).toBe("builder");
    expect(state.publishedAgentSummary).toMatchObject({
      datasetId: TUTORIAL_SAMPLE_DATASET_ID,
      publishedAt: "2026-06-18T02:00:00.000Z",
      sourceCount: 2,
      title: "Long Memory Agent",
      variableCount: 3
    });
  });

  it("applies and publishes configured agent state back into the runtime workspace", () => {
    const { state, workflow } = createWorkflow({
      agentInstructionText: "Use saved memories before answering.",
      configuredAgentId: "dataset-agent:dataset-a",
      configuredMemoryDatasetId: "dataset-a"
    });

    workflow.applyAgentConfiguration();

    expect(state.selectedDatasetId).toBe("dataset-a");
    expect(state.datasetId).toBe("dataset-a");
    expect(state.documentTitle).toBe("Dataset A Agent");
    expect(state.documentText).toBe("Use saved memories before answering.");
    expect(state.composerText).toBe(TUTORIAL_FOLLOWUP_SEARCH);
    expect(state.searchResponse).toBeNull();
    expect(state.sourcesExpanded).toBe(false);

    workflow.publishAgentConfiguration();

    expect(state.publishedAgentSummary).toEqual({
      datasetId: "dataset-a",
      publishedAt: "2026-06-18T02:00:00.000Z",
      sourceCount: 2,
      title: "Dataset A Agent",
      variableCount: 3
    });
    expect(state.configuredAgentId).toBe("");
  });

  it("preserves prompt defaults and increments published Studio versions", () => {
    const { state, workflow } = createWorkflow({
      composerText: "",
      searchQuery: "",
      selectedDatasetId: "selected-memory"
    });

    workflow.selectMemoryContext("next-memory");
    expect(state.selectedDatasetId).toBe("next-memory");
    expect(state.searchQuery).toBe(TUTORIAL_SAMPLE_SEARCH);
    expect(state.composerText).toBe(TUTORIAL_FOLLOWUP_SEARCH);

    workflow.startNewConversation();
    expect(state.searchQuery).toBe("");
    expect(state.composerText).toBe("");
    expect(state.sourcesExpanded).toBe(false);

    workflow.openAgentConfiguration("agent-x", "dataset-x");
    expect(state.configuredAgentId).toBe("agent-x");
    expect(state.configuredMemoryDatasetId).toBe("dataset-x");
    expect(state.agentInstructionText).toBe("Default instructions");

    workflow.saveAgentStudioDraft();
    expect(state.agentDraftSavedAt).toBe("2026-06-18T02:00:00.000Z");

    workflow.publishAgentStudioVersion();
    expect(state.agentDraftSavedAt).toBe("2026-06-18T02:00:01.000Z");
    expect(state.agentPublishedAt).toBe("2026-06-18T02:00:01.000Z");
    expect(state.agentVersion).toBe("v0.2");
    expect(state.publishedAgentSummary).toMatchObject({
      datasetId: "selected-memory",
      publishedAt: "2026-06-18T02:00:01.000Z",
      title: "Long Memory Agent"
    });
  });

  it("falls back to tutorial content when applying an unconfigured agent", () => {
    const { state, workflow } = createWorkflow({
      agentInstructionText: "",
      configuredMemoryDatasetId: ""
    }, { configuredAgent: null });

    workflow.applyAgentConfiguration();

    expect(state.datasetId).toBe("");
    expect(state.documentTitle).toBe(TUTORIAL_SAMPLE_TITLE);
    expect(state.documentText).toBe("Default instructions");
  });
});
