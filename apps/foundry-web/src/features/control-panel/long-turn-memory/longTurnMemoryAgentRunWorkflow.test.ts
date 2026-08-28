import { describe, expect, it, vi } from "vitest";
import type { useI18n } from "../../../i18n/context";
import type { PlatformLongTurnMemorySearchResponse } from "../../../shared/types";
import type { AgentQueryRun, AgentTestRun } from "./longTurnMemoryDemoModel";
import {
  runAgentWorkflow,
  runPublishedAgentTestWorkflow
} from "./longTurnMemoryAgentRunWorkflow";
import {
  TUTORIAL_FOLLOWUP_SEARCH,
  TUTORIAL_SAMPLE_DATASET_ID
} from "./longTurnMemoryRuntime";

const i18n = {
  t: (key: string) => key
} as ReturnType<typeof useI18n>;

const searchResponse = {
  retrieval: "keyword",
  results: [{
    memoryId: "memory-1",
    datasetId: TUTORIAL_SAMPLE_DATASET_ID,
    documentId: "doc-1",
    chunkId: "doc-1#0",
    chunkIndex: 0,
    title: "Tutorial frame group",
    documentTitle: "Tutorial frame group",
    text: "Frame evidence for the long-turn memory workflow.",
    tags: ["long-turn-memory"],
    updatedAt: "2026-06-18T00:00:00.000Z",
    score: 0.91
  }]
} as PlatformLongTurnMemorySearchResponse;

type RunState = {
  agentAnswerCopied: boolean;
  agentAnswerUseful: boolean;
  agentQueryRun: AgentQueryRun | null;
  agentTestRun: AgentTestRun | null;
  agentTestRunning: boolean;
  agentTestRuns: AgentTestRun[];
  composerText: string;
  error: string | null;
  searchQuery: string;
  searchResponse: PlatformLongTurnMemorySearchResponse | null;
  selectedDatasetId: string;
  sourcesExpanded: boolean;
  working: boolean;
};

function applyAction<T>(current: T, action: T | ((previous: T) => T)): T {
  return typeof action === "function" ? (action as (previous: T) => T)(current) : action;
}

function createState(overrides: Partial<RunState> = {}) {
  const state: RunState = {
    agentAnswerCopied: true,
    agentAnswerUseful: true,
    agentQueryRun: null,
    agentTestRun: null,
    agentTestRunning: false,
    agentTestRuns: [],
    composerText: "",
    error: "previous error",
    searchQuery: "",
    searchResponse: null,
    selectedDatasetId: "",
    sourcesExpanded: true,
    working: false,
    ...overrides
  };

  const set = <Key extends keyof RunState>(key: Key) => (
    action: RunState[Key] | ((previous: RunState[Key]) => RunState[Key])
  ) => {
    state[key] = applyAction(state[key], action);
  };

  return { state, set };
}

function publishedAgentWorkflowOptions({
  agentTestPrompt,
  scopeReady = true,
  state,
  set,
  services = {}
}: {
  agentTestPrompt: string;
  scopeReady?: boolean;
  state: RunState;
  set: ReturnType<typeof createState>["set"];
  services?: Partial<Parameters<typeof runPublishedAgentTestWorkflow>[0]["services"]>;
}): Parameters<typeof runPublishedAgentTestWorkflow>[0] {
  return {
    agentTestPrompt,
    configuredDatasetId: TUTORIAL_SAMPLE_DATASET_ID,
    datasetId: "",
    i18n,
    maxChunksPerRun: 10,
    publishedAgentDatasetId: "",
    scope: {
      projectId: "demo-project",
      indexId: "platform_long_turn_memory"
    },
    scopeReady,
    selectedDatasetId: "",
    services: {
      now: () => "2026-06-18T00:00:00.000Z",
      refresh: vi.fn().mockResolvedValue(undefined),
      timestamp: () => 12345,
      ...services
    },
    setAgentAnswerCopied: set("agentAnswerCopied"),
    setAgentAnswerUseful: set("agentAnswerUseful"),
    setAgentQueryRun: set("agentQueryRun"),
    setAgentTestRun: set("agentTestRun"),
    setAgentTestRunning: set("agentTestRunning"),
    setAgentTestRuns: set("agentTestRuns"),
    setComposerText: set("composerText"),
    setError: set("error"),
    setSearchQuery: set("searchQuery"),
    setSearchResponse: set("searchResponse"),
    setSelectedDatasetId: set("selectedDatasetId"),
    setSourcesExpanded: set("sourcesExpanded"),
    setWorking: set("working")
  };
}

describe("longTurnMemoryAgentRunWorkflow", () => {
  it("runs a published agent retrieval prompt against long-turn memory", async () => {
    const { state, set } = createState();
    const searchMemory = vi.fn().mockResolvedValue(searchResponse);

    await runPublishedAgentTestWorkflow(publishedAgentWorkflowOptions({
      agentTestPrompt: "Which frame groups should the agent inspect?",
      state,
      set,
      services: { searchMemory }
    }));

    expect(searchMemory).toHaveBeenCalledWith(expect.objectContaining({ projectId: "demo-project" }), "Which frame groups should the agent inspect?", TUTORIAL_SAMPLE_DATASET_ID, 5);
    expect(state.agentAnswerCopied).toBe(false);
    expect(state.agentAnswerUseful).toBe(false);
    expect(state.searchResponse).toBe(searchResponse);
    expect(state.sourcesExpanded).toBe(true);
    expect(state.working).toBe(false);
    expect(state.agentQueryRun).toMatchObject({
      datasetId: TUTORIAL_SAMPLE_DATASET_ID,
      prompt: "Which frame groups should the agent inspect?",
      retrieval: "keyword",
      completedAt: "2026-06-18T00:00:00.000Z"
    });
  });

  it("records a no-retrieval query run when published agent retrieval has no runtime scope", async () => {
    const { state, set } = createState();

    await runPublishedAgentTestWorkflow(publishedAgentWorkflowOptions({
      agentTestPrompt: "Which frame groups should the agent inspect?",
      scopeReady: false,
      state,
      set
    }));

    expect(state.agentQueryRun).toEqual({
      prompt: "Which frame groups should the agent inspect?",
      datasetId: TUTORIAL_SAMPLE_DATASET_ID,
      retrieval: "none",
      sources: [],
      completedAt: "2026-06-18T00:00:00.000Z"
    });
    expect(state.working).toBe(false);
  });

  it("ingests a remember prompt and appends the successful test run", async () => {
    const { state, set } = createState({
      agentTestRuns: [{
        prompt: "remember: old",
        datasetId: TUTORIAL_SAMPLE_DATASET_ID,
        memoryTitle: "aipControl.longTurnMemory.agentTestFruitMemoryTitle",
        memoryText: "old",
        completedAt: "2026-06-17T00:00:00.000Z"
      }]
    });
    const startJob = vi.fn().mockResolvedValue({});
    const drainJobs = vi.fn().mockResolvedValue({});
    const refresh = vi.fn().mockResolvedValue(undefined);

    await runPublishedAgentTestWorkflow(publishedAgentWorkflowOptions({
      agentTestPrompt: "remember: I like pomegranates",
      state,
      set,
      services: {
        drainJobs,
        refresh,
        startJob
      }
    }));

    expect(startJob).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      datasetId: TUTORIAL_SAMPLE_DATASET_ID,
      documents: [expect.objectContaining({
        documentId: `${TUTORIAL_SAMPLE_DATASET_ID}-agent-test-12345`,
        title: "aipControl.longTurnMemory.agentTestFruitMemoryTitle",
        text: "aipControl.longTurnMemory.agentTestFruitMemoryText"
      })],
      embed: true,
      maxChunksPerRun: 10
    }));
    expect(drainJobs).toHaveBeenCalledWith(expect.anything(), 1);
    expect(refresh).toHaveBeenCalled();
    expect(state.agentTestRunning).toBe(false);
    expect(state.agentQueryRun).toBeNull();
    expect(state.agentTestRuns).toEqual([{
      prompt: "remember: I like pomegranates",
      datasetId: TUTORIAL_SAMPLE_DATASET_ID,
      memoryTitle: "aipControl.longTurnMemory.agentTestFruitMemoryTitle",
      memoryText: "aipControl.longTurnMemory.agentTestFruitMemoryText",
      completedAt: "2026-06-18T00:00:00.000Z"
    }]);
  });

  it("runs a launched agent against the selected dataset", async () => {
    const { state, set } = createState();
    const searchMemory = vi.fn().mockResolvedValue(searchResponse);

    await runAgentWorkflow({
      datasetId: "customer-memory",
      i18n,
      now: () => "2026-06-18T01:00:00.000Z",
      scope: {
        projectId: "demo-project"
      },
      scopeReady: true,
      searchMemory,
      setAgentQueryRun: set("agentQueryRun"),
      setComposerText: set("composerText"),
      setError: set("error"),
      setSearchQuery: set("searchQuery"),
      setSearchResponse: set("searchResponse"),
      setSelectedDatasetId: set("selectedDatasetId"),
      setSourcesExpanded: set("sourcesExpanded"),
      setWorking: set("working")
    });

    expect(searchMemory).toHaveBeenCalledWith(expect.objectContaining({ projectId: "demo-project" }), TUTORIAL_FOLLOWUP_SEARCH, "customer-memory", 8);
    expect(state.selectedDatasetId).toBe("customer-memory");
    expect(state.composerText).toBe(TUTORIAL_FOLLOWUP_SEARCH);
    expect(state.sourcesExpanded).toBe(true);
    expect(state.agentQueryRun).toMatchObject({
      prompt: TUTORIAL_FOLLOWUP_SEARCH,
      datasetId: "customer-memory",
      completedAt: "2026-06-18T01:00:00.000Z"
    });
  });
});
