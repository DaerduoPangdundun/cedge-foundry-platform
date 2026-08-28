import { useCallback, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import type { NotepadKnowledgeSource } from "../../notepad/model/notepadKnowledgeSources";
import {
  DEFAULT_AGENT_INPUT_VARIABLES,
  DEFAULT_AGENT_KNOWLEDGE_SOURCES,
  type AgentBuilderSection,
  type AgentBuilderToolId,
  type AgentInputVariable,
  type AgentKnowledgeSource,
  type AgentOntologyContext,
  type AgentQueryRun,
  type AgentRetrievalContextType,
  type AgentStudioMode,
  type AgentTestRun,
  type PublishedAgentSummary
} from "./longTurnMemoryAgentDemoModel";
import {
  TUTORIAL_AGENT_TEST_PROMPT,
  TUTORIAL_SAMPLE_DATASET_ID
} from "./longTurnMemoryRuntime";

type AgentDemoState = {
  agentActionPickerOpen: boolean;
  agentActionPickerQuery: string;
  agentAnswerCopied: boolean;
  agentAnswerUseful: boolean;
  agentBuilderSection: AgentBuilderSection;
  agentDraftSavedAt: string | null;
  agentInputVariables: AgentInputVariable[];
  agentInstructionText: string;
  agentInstructionToolMenuOpen: boolean;
  agentKnowledgePickerDatasetId: string;
  agentKnowledgePickerOpen: boolean;
  agentKnowledgePickerQuery: string;
  agentKnowledgeSources: AgentKnowledgeSource[];
  agentOntologyContexts: AgentOntologyContext[];
  agentOntologyPickerOpen: boolean;
  agentOntologyPickerQuery: string;
  agentPublishedAt: string | null;
  agentQueryRun: AgentQueryRun | null;
  agentRetrievalContextMenuOpen: boolean;
  agentRetrievalContexts: AgentRetrievalContextType[];
  agentSelectedOntologyContextId: string;
  agentSelectedTools: AgentBuilderToolId[];
  agentStudioLaunchToastOpen: boolean;
  agentStudioMode: AgentStudioMode;
  agentTemperature: number;
  agentTestPrompt: string;
  agentTestRun: AgentTestRun | null;
  agentTestRunning: boolean;
  agentTestRuns: AgentTestRun[];
  agentToolMenuOpen: boolean;
  agentVersion: string;
  configuredAgentId: string;
  configuredMemoryDatasetId: string;
  draftAgentDescription: string;
  draftAgentName: string;
  notepadKnowledgeSources: NotepadKnowledgeSource[];
  publishedAgentSummary: PublishedAgentSummary | null;
};

function createInitialAgentDemoState(): AgentDemoState {
  return {
    agentActionPickerOpen: false,
    agentActionPickerQuery: "create an",
    agentAnswerCopied: false,
    agentAnswerUseful: false,
    agentBuilderSection: "knowledge",
    agentDraftSavedAt: null,
    agentInstructionText: "",
    agentInstructionToolMenuOpen: false,
    agentKnowledgePickerDatasetId: TUTORIAL_SAMPLE_DATASET_ID,
    agentKnowledgePickerOpen: false,
    agentKnowledgePickerQuery: "memory",
    agentKnowledgeSources: DEFAULT_AGENT_KNOWLEDGE_SOURCES.map((source) => ({ ...source })),
    agentOntologyContexts: [],
    agentOntologyPickerOpen: false,
    agentOntologyPickerQuery: "agent memory",
    agentPublishedAt: null,
    agentQueryRun: null,
    agentRetrievalContextMenuOpen: false,
    agentRetrievalContexts: [],
    agentSelectedOntologyContextId: "agent-memory",
    agentSelectedTools: ["createMemoryAction"],
    agentStudioLaunchToastOpen: false,
    agentStudioMode: "memory",
    agentTemperature: 0,
    agentTestPrompt: TUTORIAL_AGENT_TEST_PROMPT,
    agentTestRun: null,
    agentTestRunning: false,
    agentTestRuns: [],
    agentToolMenuOpen: false,
    agentVersion: "v0.1",
    configuredAgentId: "",
    configuredMemoryDatasetId: "",
    draftAgentDescription: "",
    draftAgentName: "Agent with a Long Term Memory",
    notepadKnowledgeSources: [],
    publishedAgentSummary: null,
    agentInputVariables: DEFAULT_AGENT_INPUT_VARIABLES.map((variable) => ({ ...variable }))
  };
}

type AgentDemoSetterKey = {
  [Key in keyof AgentDemoState as `set${Capitalize<Key & string>}`]: Dispatch<SetStateAction<AgentDemoState[Key]>>;
};

function applyStateAction<T>(current: T, action: SetStateAction<T>): T {
  return typeof action === "function" ? (action as (previous: T) => T)(current) : action;
}

export function useLongTurnMemoryAgentDemoState(): AgentDemoState & AgentDemoSetterKey {
  const [state, setState] = useState(createInitialAgentDemoState);

  const setAgentDemoField = useCallback(<Key extends keyof AgentDemoState>(
    key: Key,
    action: SetStateAction<AgentDemoState[Key]>
  ) => {
    setState((current) => ({
      ...current,
      [key]: applyStateAction(current[key], action)
    }));
  }, []);

  const setters = useMemo<AgentDemoSetterKey>(() => ({
    setAgentActionPickerOpen: (action) => setAgentDemoField("agentActionPickerOpen", action),
    setAgentActionPickerQuery: (action) => setAgentDemoField("agentActionPickerQuery", action),
    setAgentAnswerCopied: (action) => setAgentDemoField("agentAnswerCopied", action),
    setAgentAnswerUseful: (action) => setAgentDemoField("agentAnswerUseful", action),
    setAgentBuilderSection: (action) => setAgentDemoField("agentBuilderSection", action),
    setAgentDraftSavedAt: (action) => setAgentDemoField("agentDraftSavedAt", action),
    setAgentInputVariables: (action) => setAgentDemoField("agentInputVariables", action),
    setAgentInstructionText: (action) => setAgentDemoField("agentInstructionText", action),
    setAgentInstructionToolMenuOpen: (action) => setAgentDemoField("agentInstructionToolMenuOpen", action),
    setAgentKnowledgePickerDatasetId: (action) => setAgentDemoField("agentKnowledgePickerDatasetId", action),
    setAgentKnowledgePickerOpen: (action) => setAgentDemoField("agentKnowledgePickerOpen", action),
    setAgentKnowledgePickerQuery: (action) => setAgentDemoField("agentKnowledgePickerQuery", action),
    setAgentKnowledgeSources: (action) => setAgentDemoField("agentKnowledgeSources", action),
    setAgentOntologyContexts: (action) => setAgentDemoField("agentOntologyContexts", action),
    setAgentOntologyPickerOpen: (action) => setAgentDemoField("agentOntologyPickerOpen", action),
    setAgentOntologyPickerQuery: (action) => setAgentDemoField("agentOntologyPickerQuery", action),
    setAgentPublishedAt: (action) => setAgentDemoField("agentPublishedAt", action),
    setAgentQueryRun: (action) => setAgentDemoField("agentQueryRun", action),
    setAgentRetrievalContextMenuOpen: (action) => setAgentDemoField("agentRetrievalContextMenuOpen", action),
    setAgentRetrievalContexts: (action) => setAgentDemoField("agentRetrievalContexts", action),
    setAgentSelectedOntologyContextId: (action) => setAgentDemoField("agentSelectedOntologyContextId", action),
    setAgentSelectedTools: (action) => setAgentDemoField("agentSelectedTools", action),
    setAgentStudioLaunchToastOpen: (action) => setAgentDemoField("agentStudioLaunchToastOpen", action),
    setAgentStudioMode: (action) => setAgentDemoField("agentStudioMode", action),
    setAgentTemperature: (action) => setAgentDemoField("agentTemperature", action),
    setAgentTestPrompt: (action) => setAgentDemoField("agentTestPrompt", action),
    setAgentTestRun: (action) => setAgentDemoField("agentTestRun", action),
    setAgentTestRunning: (action) => setAgentDemoField("agentTestRunning", action),
    setAgentTestRuns: (action) => setAgentDemoField("agentTestRuns", action),
    setAgentToolMenuOpen: (action) => setAgentDemoField("agentToolMenuOpen", action),
    setAgentVersion: (action) => setAgentDemoField("agentVersion", action),
    setConfiguredAgentId: (action) => setAgentDemoField("configuredAgentId", action),
    setConfiguredMemoryDatasetId: (action) => setAgentDemoField("configuredMemoryDatasetId", action),
    setDraftAgentDescription: (action) => setAgentDemoField("draftAgentDescription", action),
    setDraftAgentName: (action) => setAgentDemoField("draftAgentName", action),
    setNotepadKnowledgeSources: (action) => setAgentDemoField("notepadKnowledgeSources", action),
    setPublishedAgentSummary: (action) => setAgentDemoField("publishedAgentSummary", action)
  }), [setAgentDemoField]);

  return {
    ...state,
    ...setters
  };
}
