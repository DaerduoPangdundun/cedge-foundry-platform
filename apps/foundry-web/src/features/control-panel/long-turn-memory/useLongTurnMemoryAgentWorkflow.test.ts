import { describe, expect, it } from "vitest";
import type { useI18n } from "../../../i18n/context";
import {
  AGENT_ONTOLOGY_CONTEXT_OPTIONS,
  type AgentBuilderSection,
  type AgentBuilderToolId,
  type AgentInputVariable,
  type AgentKnowledgeSource,
  type AgentOntologyContext,
  type AgentRetrievalContextType
} from "./longTurnMemoryDemoModel";
import type { LongTurnMemoryKnowledgeSourcePickerOption } from "./longTurnMemoryAgentDerivedState";
import { useLongTurnMemoryAgentWorkflow } from "./useLongTurnMemoryAgentWorkflow";

const i18n = {
  t: (key: string) => key
} as ReturnType<typeof useI18n>;

type WorkflowState = {
  agentActionPickerOpen: boolean;
  agentActionPickerQuery: string;
  agentBuilderSection: AgentBuilderSection;
  agentInputVariables: AgentInputVariable[];
  agentInstructionText: string;
  agentInstructionToolMenuOpen: boolean;
  agentKnowledgePickerDatasetId: string;
  agentKnowledgePickerOpen: boolean;
  agentKnowledgeSources: AgentKnowledgeSource[];
  agentOntologyContexts: AgentOntologyContext[];
  agentOntologyPickerOpen: boolean;
  agentOntologyPickerQuery: string;
  agentRetrievalContextMenuOpen: boolean;
  agentRetrievalContexts: AgentRetrievalContextType[];
  agentSelectedOntologyContextId: string;
  agentSelectedTools: AgentBuilderToolId[];
  agentToolMenuOpen: boolean;
  composerText: string;
  configuredMemoryDatasetId: string;
  datasetId: string;
  searchQuery: string;
  selectedDatasetId: string;
  sourcesExpanded: boolean;
};

function applyAction<T>(current: T, action: T | ((previous: T) => T)): T {
  return typeof action === "function" ? (action as (previous: T) => T)(current) : action;
}

function createWorkflow(overrides: Partial<WorkflowState> = {}) {
  const state: WorkflowState = {
    agentActionPickerOpen: false,
    agentActionPickerQuery: "",
    agentBuilderSection: "knowledge",
    agentInputVariables: [],
    agentInstructionText: "",
    agentInstructionToolMenuOpen: false,
    agentKnowledgePickerDatasetId: "notepad:demo",
    agentKnowledgePickerOpen: true,
    agentKnowledgeSources: [{
      id: "primary-memory",
      datasetId: "video-frame-groups",
      role: "longTermMemory",
      topK: 3,
      enabled: true
    }],
    agentOntologyContexts: [],
    agentOntologyPickerOpen: false,
    agentOntologyPickerQuery: "",
    agentRetrievalContextMenuOpen: true,
    agentRetrievalContexts: [],
    agentSelectedOntologyContextId: "",
    agentSelectedTools: [],
    agentToolMenuOpen: true,
    composerText: "Which frame groups should the agent inspect?",
    configuredMemoryDatasetId: "video-frame-groups",
    datasetId: "video-frame-groups",
    searchQuery: "",
    selectedDatasetId: "video-frame-groups",
    sourcesExpanded: true,
    ...overrides
  };

  const set = <Key extends keyof WorkflowState>(key: Key) => (
    action: WorkflowState[Key] | ((previous: WorkflowState[Key]) => WorkflowState[Key])
  ) => {
    state[key] = applyAction(state[key], action);
  };

  const knowledgeOptions: LongTurnMemoryKnowledgeSourcePickerOption[] = [{
    icon: "document",
    id: "notepad:demo",
    projectId: "project-a",
    resourceId: "doc-a",
    sourceType: "notepad",
    subtitle: "Notepad",
    title: "Demo notes"
  }, {
    icon: "database",
    id: "video-frame-groups",
    sourceType: "dataset",
    subtitle: "Dataset",
    title: "Video frame groups"
  }];

  const workflow = useLongTurnMemoryAgentWorkflow({
    agentInputVariables: state.agentInputVariables,
    agentInstructionText: state.agentInstructionText,
    agentKnowledgePickerDatasetId: state.agentKnowledgePickerDatasetId,
    agentKnowledgePickerOptions: knowledgeOptions,
    agentKnowledgeSources: state.agentKnowledgeSources,
    composerText: state.composerText,
    configuredDatasetId: state.configuredMemoryDatasetId,
    defaultAgentInstructionText: "Default instructions",
    i18n,
    selectedAgentOntologyContextOption: AGENT_ONTOLOGY_CONTEXT_OPTIONS[0],
    setAgentActionPickerOpen: set("agentActionPickerOpen"),
    setAgentActionPickerQuery: set("agentActionPickerQuery"),
    setAgentBuilderSection: set("agentBuilderSection"),
    setAgentInputVariables: set("agentInputVariables"),
    setAgentInstructionText: set("agentInstructionText"),
    setAgentInstructionToolMenuOpen: set("agentInstructionToolMenuOpen"),
    setAgentKnowledgePickerDatasetId: set("agentKnowledgePickerDatasetId"),
    setAgentKnowledgePickerOpen: set("agentKnowledgePickerOpen"),
    setAgentKnowledgeSources: set("agentKnowledgeSources"),
    setAgentOntologyContexts: set("agentOntologyContexts"),
    setAgentOntologyPickerOpen: set("agentOntologyPickerOpen"),
    setAgentOntologyPickerQuery: set("agentOntologyPickerQuery"),
    setAgentRetrievalContextMenuOpen: set("agentRetrievalContextMenuOpen"),
    setAgentRetrievalContexts: set("agentRetrievalContexts"),
    setAgentSelectedOntologyContextId: set("agentSelectedOntologyContextId"),
    setAgentSelectedTools: set("agentSelectedTools"),
    setAgentToolMenuOpen: set("agentToolMenuOpen"),
    setComposerText: set("composerText"),
    setConfiguredMemoryDatasetId: set("configuredMemoryDatasetId"),
    setDatasetId: set("datasetId"),
    setSearchQuery: set("searchQuery"),
    setSelectedDatasetId: set("selectedDatasetId"),
    setSourcesExpanded: set("sourcesExpanded")
  });

  return { state, workflow };
}

describe("useLongTurnMemoryAgentWorkflow", () => {
  it("keeps notepad knowledge selection as reference knowledge without switching the active dataset", () => {
    const { state, workflow } = createWorkflow();

    workflow.saveAgentKnowledgeSource();

    expect(state.agentKnowledgeSources[0]).toMatchObject({
      datasetId: "notepad:demo",
      projectId: "project-a",
      resourceId: "doc-a",
      role: "referenceKnowledge",
      sourceType: "notepad",
      title: "Demo notes"
    });
    expect(state.configuredMemoryDatasetId).toBe("video-frame-groups");
    expect(state.selectedDatasetId).toBe("video-frame-groups");
    expect(state.agentKnowledgePickerOpen).toBe(false);
  });

  it("applies selected knowledge sources back to runtime search context", () => {
    const { state, workflow } = createWorkflow({
      agentKnowledgeSources: [{
        id: "primary-memory",
        datasetId: "customer-memory",
        role: "longTermMemory",
        topK: 3,
        enabled: true
      }]
    });

    workflow.applyAgentKnowledgeSources();

    expect(state.configuredMemoryDatasetId).toBe("customer-memory");
    expect(state.datasetId).toBe("customer-memory");
    expect(state.searchQuery).toBe("Which frame groups should the agent inspect?");
    expect(state.sourcesExpanded).toBe(false);
  });

  it("routes tool and ontology selections through builder state", () => {
    const { state, workflow } = createWorkflow();

    workflow.selectAgentBuilderTool("applyAction");
    expect(state.agentActionPickerOpen).toBe(true);
    expect(state.agentActionPickerQuery).toBe("create an");
    expect(state.agentToolMenuOpen).toBe(false);

    workflow.selectAgentBuilderTool("queryObjects");
    expect(state.agentSelectedTools).toEqual(["queryObjects"]);

    workflow.addAgentRetrievalContext("ontology");
    expect(state.agentOntologyPickerOpen).toBe(true);
    expect(state.agentSelectedOntologyContextId).toBe("agent-memory");
    expect(state.agentRetrievalContextMenuOpen).toBe(false);

    workflow.confirmAgentOntologyContext();
    expect(state.agentRetrievalContexts).toEqual(["ontology"]);
    expect(state.agentOntologyContexts[0]).toMatchObject({
      id: "agent-memory",
      title: "agent-memory",
      titleKey: "aipControl.longTurnMemory.agentMemoryObjectTypeName"
    });
    expect(state.agentBuilderSection).toBe("model");
  });
});
