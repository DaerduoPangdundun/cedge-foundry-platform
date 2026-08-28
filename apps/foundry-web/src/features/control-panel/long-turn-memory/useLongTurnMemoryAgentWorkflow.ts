import type { Dispatch, SetStateAction } from "react";
import type { useI18n } from "../../../i18n/context";
import {
  type AgentBuilderSection,
  type AgentBuilderToolId,
  type AgentBuilderToolOption,
  type AgentInputVariable,
  type AgentKnowledgeSource,
  type AgentOntologyContext,
  type AgentOntologyContextOption,
  type AgentRetrievalContextType
} from "./longTurnMemoryAgentDemoModel";
import {
  addAgentInputVariable,
  addAgentKnowledgeSource,
  addAgentOntologyContext,
  addUniqueAgentBuilderTool,
  addUniqueAgentRetrievalContext,
  applyAgentKnowledgeSourceSelection,
  buildAgentVariablePrompt,
  primaryAgentKnowledgeDataset,
  type LongTurnMemoryKnowledgeSourcePickerOption,
  updateAgentInputVariable,
  updateAgentKnowledgeSource
} from "./longTurnMemoryAgentDerivedState";
import { TUTORIAL_FOLLOWUP_SEARCH } from "./longTurnMemoryRuntime";

type LongTurnMemoryI18n = ReturnType<typeof useI18n>;
type StateSetter<T> = Dispatch<SetStateAction<T>>;

type AgentWorkflowOptions = {
  agentInputVariables: AgentInputVariable[];
  agentInstructionText: string;
  agentKnowledgePickerDatasetId: string;
  agentKnowledgePickerOptions: LongTurnMemoryKnowledgeSourcePickerOption[];
  agentKnowledgeSources: AgentKnowledgeSource[];
  composerText: string;
  configuredDatasetId: string;
  defaultAgentInstructionText: string;
  i18n: LongTurnMemoryI18n;
  selectedAgentOntologyContextOption: AgentOntologyContextOption;
  setAgentActionPickerOpen: StateSetter<boolean>;
  setAgentActionPickerQuery: StateSetter<string>;
  setAgentBuilderSection: StateSetter<AgentBuilderSection>;
  setAgentInputVariables: StateSetter<AgentInputVariable[]>;
  setAgentInstructionText: StateSetter<string>;
  setAgentInstructionToolMenuOpen: StateSetter<boolean>;
  setAgentKnowledgePickerDatasetId: StateSetter<string>;
  setAgentKnowledgePickerOpen: StateSetter<boolean>;
  setAgentKnowledgeSources: StateSetter<AgentKnowledgeSource[]>;
  setAgentOntologyContexts: StateSetter<AgentOntologyContext[]>;
  setAgentOntologyPickerOpen: StateSetter<boolean>;
  setAgentOntologyPickerQuery: StateSetter<string>;
  setAgentRetrievalContextMenuOpen: StateSetter<boolean>;
  setAgentRetrievalContexts: StateSetter<AgentRetrievalContextType[]>;
  setAgentSelectedOntologyContextId: StateSetter<string>;
  setAgentSelectedTools: StateSetter<AgentBuilderToolId[]>;
  setAgentToolMenuOpen: StateSetter<boolean>;
  setComposerText: StateSetter<string>;
  setConfiguredMemoryDatasetId: StateSetter<string>;
  setDatasetId: StateSetter<string>;
  setSearchQuery: StateSetter<string>;
  setSelectedDatasetId: StateSetter<string>;
  setSourcesExpanded: StateSetter<boolean>;
};

export function useLongTurnMemoryAgentWorkflow({
  agentInputVariables,
  agentInstructionText,
  agentKnowledgePickerDatasetId,
  agentKnowledgePickerOptions,
  agentKnowledgeSources,
  composerText,
  configuredDatasetId,
  defaultAgentInstructionText,
  i18n,
  selectedAgentOntologyContextOption,
  setAgentActionPickerOpen,
  setAgentActionPickerQuery,
  setAgentBuilderSection,
  setAgentInputVariables,
  setAgentInstructionText,
  setAgentInstructionToolMenuOpen,
  setAgentKnowledgePickerDatasetId,
  setAgentKnowledgePickerOpen,
  setAgentKnowledgeSources,
  setAgentOntologyContexts,
  setAgentOntologyPickerOpen,
  setAgentOntologyPickerQuery,
  setAgentRetrievalContextMenuOpen,
  setAgentRetrievalContexts,
  setAgentSelectedOntologyContextId,
  setAgentSelectedTools,
  setAgentToolMenuOpen,
  setComposerText,
  setConfiguredMemoryDatasetId,
  setDatasetId,
  setSearchQuery,
  setSelectedDatasetId,
  setSourcesExpanded
}: AgentWorkflowOptions) {
  const openAgentKnowledgePicker = () => {
    setAgentKnowledgePickerDatasetId(configuredDatasetId);
    setAgentKnowledgePickerOpen(true);
  };

  const saveAgentKnowledgeSource = () => {
    const nextDatasetId = agentKnowledgePickerDatasetId || configuredDatasetId;
    const selectedOption = agentKnowledgePickerOptions.find((option) => option.id === nextDatasetId);
    if (selectedOption?.sourceType !== "notepad") {
      setConfiguredMemoryDatasetId(nextDatasetId);
      setSelectedDatasetId(nextDatasetId);
    }
    setAgentKnowledgeSources((sources) => applyAgentKnowledgeSourceSelection({
      nextDatasetId,
      selectedOption,
      sources
    }));
    setAgentKnowledgePickerOpen(false);
  };

  const addAgentBuilderTool = (toolId: AgentBuilderToolId) => {
    setAgentSelectedTools((tools) => addUniqueAgentBuilderTool(tools, toolId));
    setAgentToolMenuOpen(false);
  };

  const selectAgentBuilderTool = (toolId: AgentBuilderToolOption["id"]) => {
    if (toolId === "applyAction") {
      setAgentActionPickerQuery("create an");
      setAgentActionPickerOpen(true);
      setAgentToolMenuOpen(false);
      return;
    }
    addAgentBuilderTool(toolId);
  };

  const confirmAgentActionToolSelection = () => {
    addAgentBuilderTool("createMemoryAction");
    setAgentActionPickerOpen(false);
    setAgentBuilderSection("tools");
  };

  const updateAgentInstructionDraft = (value: string) => {
    setAgentInstructionText(value);
    setAgentInstructionToolMenuOpen(value.trimEnd().endsWith("/"));
  };

  const insertAgentInstructionTool = () => {
    const current = agentInstructionText || defaultAgentInstructionText;
    const withoutSlash = current.replace(/\/\s*$/, "").trimEnd();
    setAgentInstructionText(`${withoutSlash} ${i18n.t("aipControl.longTurnMemory.createAndEmbedAgentMemory")} `);
    setAgentInstructionToolMenuOpen(false);
  };

  const addAgentRetrievalContext = (contextType: AgentRetrievalContextType) => {
    if (contextType === "ontology") {
      setAgentOntologyPickerQuery("agent memory");
      setAgentSelectedOntologyContextId("agent-memory");
      setAgentOntologyPickerOpen(true);
      setAgentRetrievalContextMenuOpen(false);
      return;
    }
    setAgentRetrievalContexts((contexts) => addUniqueAgentRetrievalContext(contexts, contextType));
    setAgentRetrievalContextMenuOpen(false);
  };

  const confirmAgentOntologyContext = () => {
    setAgentRetrievalContexts((contexts) => addUniqueAgentRetrievalContext(contexts, "ontology"));
    setAgentOntologyContexts((contexts) => addAgentOntologyContext(contexts, selectedAgentOntologyContextOption));
    setAgentOntologyPickerOpen(false);
    setAgentBuilderSection("model");
  };

  const patchAgentKnowledgeSource = (id: string, patch: Partial<AgentKnowledgeSource>) => {
    setAgentKnowledgeSources((sources) => updateAgentKnowledgeSource(sources, id, patch));
  };

  const appendAgentKnowledgeSource = () => {
    setAgentKnowledgeSources((sources) => addAgentKnowledgeSource({
      configuredDatasetId,
      id: `knowledge-source-${Date.now()}`,
      sources
    }));
  };

  const applyAgentKnowledgeSources = () => {
    const nextDatasetId = primaryAgentKnowledgeDataset(agentKnowledgeSources, configuredDatasetId);
    setConfiguredMemoryDatasetId(nextDatasetId);
    setSelectedDatasetId(nextDatasetId);
    setDatasetId(nextDatasetId);
    setSearchQuery(composerText.trim() || TUTORIAL_FOLLOWUP_SEARCH);
    setSourcesExpanded(false);
  };

  const patchAgentInputVariable = (id: string, patch: Partial<AgentInputVariable>) => {
    setAgentInputVariables((variables) => updateAgentInputVariable(variables, id, patch));
  };

  const appendAgentInputVariable = () => {
    setAgentInputVariables((variables) => addAgentInputVariable({
      id: `variable-${Date.now()}`,
      variables
    }));
  };

  const applyAgentInputVariables = () => {
    const nextPrompt = buildAgentVariablePrompt(agentInputVariables, i18n);
    setComposerText(nextPrompt);
    setSearchQuery(nextPrompt);
    setSourcesExpanded(false);
  };

  return {
    addAgentInputVariable: appendAgentInputVariable,
    addAgentKnowledgeSource: appendAgentKnowledgeSource,
    addAgentRetrievalContext,
    applyAgentInputVariables,
    applyAgentKnowledgeSources,
    confirmAgentActionToolSelection,
    confirmAgentOntologyContext,
    insertAgentInstructionTool,
    openAgentKnowledgePicker,
    saveAgentKnowledgeSource,
    selectAgentBuilderTool,
    updateAgentInputVariable: patchAgentInputVariable,
    updateAgentInstructionDraft,
    updateAgentKnowledgeSource: patchAgentKnowledgeSource
  };
}
