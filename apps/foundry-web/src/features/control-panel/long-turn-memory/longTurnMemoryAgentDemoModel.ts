import type { I18nApi, MessageKey } from "../../../i18n";
import type { PlatformLongTurnMemorySearchResponse } from "../../../shared/types";
import { TUTORIAL_SAMPLE_DATASET_ID } from "./longTurnMemoryRuntime";
import type { BlueprintIcon } from "./longTurnMemoryDemoSharedModel";

export type AgentInputVariable = {
  id: string;
  name: string;
  type: "text" | "select" | "boolean";
  value: string;
  required: boolean;
};

export type AgentKnowledgeSource = {
  id: string;
  datasetId: string;
  sourceType?: "dataset" | "notepad";
  title?: string;
  subtitle?: string;
  projectId?: string;
  resourceId?: string;
  role: "longTermMemory" | "referenceKnowledge" | "sessionContext";
  topK: number;
  enabled: boolean;
};

export type AgentRetrievalContextType = "document" | "ontology" | "function" | "customDocumentation";
export type AgentBuilderToolId = "createMemoryAction" | "updateApplicationVariable" | "requestClarification" | "queryObjects";

export type AgentOntologyContext = {
  id: string;
  title: string;
  titleKey?: MessageKey;
  group: string;
  retrievalMode: string;
  retrievalModeKey?: MessageKey;
};

export type PublishedAgentSummary = {
  title: string;
  datasetId: string;
  sourceCount: number;
  variableCount: number;
  publishedAt: string;
};

export type AgentTestRun = {
  prompt: string;
  datasetId: string;
  memoryTitle: string;
  memoryText: string;
  completedAt: string;
};

export type AgentRetrievedSource = PlatformLongTurnMemorySearchResponse["results"][number];

export type AgentQueryRun = {
  prompt: string;
  datasetId: string;
  retrieval: PlatformLongTurnMemorySearchResponse["retrieval"] | "none";
  sources: AgentRetrievedSource[];
  completedAt: string;
};

export type AgentStudioMode = "memory" | "home" | "create" | "loading" | "builder" | "explorer" | "object";
export type AgentBuilderSection = "model" | "variables" | "knowledge" | "tools" | "actions";

export type AgentBuilderToolOption = {
  id: AgentBuilderToolId | "applyAction";
  icon: BlueprintIcon;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
};

export type AgentOntologyContextOption = AgentOntologyContext & {
  objectCount: number;
};

export function agentOntologyContextTitle(context: AgentOntologyContext, i18n: Pick<I18nApi, "t">): string {
  return context.titleKey ? i18n.t(context.titleKey) : context.title;
}

export function agentOntologyContextRetrievalMode(context: AgentOntologyContext, i18n: Pick<I18nApi, "t">): string {
  return context.retrievalModeKey ? i18n.t(context.retrievalModeKey) : context.retrievalMode;
}

export const DEFAULT_AGENT_INPUT_VARIABLES: AgentInputVariable[] = [
  {
    id: "workflowTopic",
    name: "workflowTopic",
    type: "text",
    value: "long-turn memory video workflow",
    required: true
  },
  {
    id: "evidenceWindow",
    name: "evidenceWindow",
    type: "select",
    value: "ten-second frame groups",
    required: true
  },
  {
    id: "reuseLongTermMemory",
    name: "reuseLongTermMemory",
    type: "boolean",
    value: "true",
    required: true
  }
];

export const AGENT_BUILDER_TOOL_OPTIONS: AgentBuilderToolOption[] = [
  {
    id: "applyAction",
    icon: "clean",
    titleKey: "aipControl.longTurnMemory.applyAction",
    descriptionKey: "aipControl.longTurnMemory.applyActionHint"
  },
  {
    id: "queryObjects",
    icon: "search-around",
    titleKey: "aipControl.longTurnMemory.queryObjects",
    descriptionKey: "aipControl.longTurnMemory.queryObjectsHint"
  },
  {
    id: "updateApplicationVariable",
    icon: "variable",
    titleKey: "aipControl.longTurnMemory.updateApplicationVariable",
    descriptionKey: "aipControl.longTurnMemory.updateApplicationVariableHint"
  },
  {
    id: "requestClarification",
    icon: "help",
    titleKey: "aipControl.longTurnMemory.requestClarification",
    descriptionKey: "aipControl.longTurnMemory.requestClarificationHint"
  }
];

export const DEFAULT_AGENT_KNOWLEDGE_SOURCES: AgentKnowledgeSource[] = [
  {
    id: "primary-memory",
    datasetId: TUTORIAL_SAMPLE_DATASET_ID,
    role: "longTermMemory",
    topK: 3,
    enabled: true
  }
];

export const AGENT_RETRIEVAL_CONTEXT_OPTIONS: Array<{
  id: AgentRetrievalContextType;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  icon: BlueprintIcon;
}> = [
  {
    id: "document",
    titleKey: "aipControl.longTurnMemory.documentContext",
    descriptionKey: "aipControl.longTurnMemory.documentContextHint",
    icon: "document"
  },
  {
    id: "ontology",
    titleKey: "aipControl.longTurnMemory.retrievalOntologyContext",
    descriptionKey: "aipControl.longTurnMemory.retrievalOntologyContextHint",
    icon: "diagram-tree"
  },
  {
    id: "function",
    titleKey: "aipControl.longTurnMemory.functionBackedContext",
    descriptionKey: "aipControl.longTurnMemory.functionBackedContextHint",
    icon: "function"
  },
  {
    id: "customDocumentation",
    titleKey: "aipControl.longTurnMemory.customDocumentationContext",
    descriptionKey: "aipControl.longTurnMemory.customDocumentationContextHint",
    icon: "manual"
  }
];

export const AGENT_ONTOLOGY_CONTEXT_OPTIONS: AgentOntologyContextOption[] = [
  {
    id: "agent-memory",
    title: "agent-memory",
    titleKey: "aipControl.longTurnMemory.agentMemoryObjectTypeName",
    group: "OntologizeRe",
    retrievalMode: "full-object-retrieval",
    retrievalModeKey: "aipControl.longTurnMemory.retrievalModeFullObject",
    objectCount: 0
  },
  {
    id: "user-memory",
    title: "user-memory",
    titleKey: "aipControl.longTurnMemory.userMemoryObjectTypeName",
    group: "OntologizeRe",
    retrievalMode: "full-object-retrieval",
    retrievalModeKey: "aipControl.longTurnMemory.retrievalModeFullObject",
    objectCount: 0
  },
  {
    id: "gena-user-memory",
    title: "gena-user-memory",
    titleKey: "aipControl.longTurnMemory.genaUserMemoryObjectTypeName",
    group: "OntologizeRe",
    retrievalMode: "full-object-retrieval",
    retrievalModeKey: "aipControl.longTurnMemory.retrievalModeFullObject",
    objectCount: 0
  }
];

export const AGENT_ONTOLOGY_CONTEXT_GROUPS = [
  { id: "nvidia-tutorials", title: "NVIDIA Tutorials", count: 11 },
  { id: "ontologize-re", title: "OntologizeRe", count: 9 },
  { id: "theme-park-dining", title: "Theme Park Dining", count: 3 },
  { id: "reference-supply-chain", title: "[Reference] Supply Chain", count: 7 }
];
