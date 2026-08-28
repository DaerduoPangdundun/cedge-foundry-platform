import type { LogicFunctionDefinition } from "#shared/logic";
import type { I18nApi, MessageKey } from "../../../i18n";
import type { BlueprintIcon } from "./longTurnMemoryDemoSharedModel";

export type LogicPreviewRun = {
  memoryText: string;
  memoryTitle: string;
  output: string;
  completedAt: string;
};

export type LogicDiagnosticsPanel = "problems" | "trace" | null;
export type LogicInputKey = "memoryText" | "memoryTitle";
export type LogicActionBindingKey = "memoryText" | "embedding" | "memoryTitle";
export type LogicExecutionMode = "user" | "project";
export type LogicActionWizardStep = "actionType" | "metadata" | "submission";

export type LogicActionBindingOption = {
  icon: BlueprintIcon;
  id: string;
  label: string;
  value: string;
};

export const RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID = "runtime-default-embedding";

export function logicActionBindingLabelKey(key: LogicActionBindingKey): MessageKey {
  if (key === "memoryText") return "aipControl.longTurnMemory.memoryText";
  if (key === "memoryTitle") return "aipControl.longTurnMemory.memoryTitle";
  return "aipControl.longTurnMemory.embedding";
}

export type LogicSideTool = "assistant" | "preview" | "bulk" | "evals" | "runs" | "versions" | "usage" | "config";
export type LogicBlockCategory = "all" | "action" | "array" | "data" | "datetime" | "object" | "function";

export type LogicBlockOption = {
  id: string;
  title: string;
  titleKey?: MessageKey;
  category: LogicBlockCategory;
  section: string;
  sectionKey?: MessageKey;
  icon: BlueprintIcon;
  technicalName?: string;
};

export function logicBlockTechnicalName(option: LogicBlockOption): string {
  return option.technicalName ?? option.title;
}

export function logicBlockDisplayName(option: LogicBlockOption, i18n: Pick<I18nApi, "t">): string {
  return option.titleKey ? i18n.t(option.titleKey) : option.title;
}

export const AGENT_MEMORY_LOGIC_EXAMPLES = [
  {
    id: "cross-validate",
    titleKey: "aipControl.longTurnMemory.logicExampleCrossValidateTitle",
    descriptionKey: "aipControl.longTurnMemory.logicExampleCrossValidateHint",
    icon: "media"
  },
  {
    id: "feedback-loops",
    titleKey: "aipControl.longTurnMemory.logicExampleFeedbackLoopsTitle",
    descriptionKey: "aipControl.longTurnMemory.logicExampleFeedbackLoopsHint",
    icon: "endorsed"
  },
  {
    id: "classify-edit",
    titleKey: "aipControl.longTurnMemory.logicExampleClassifyEditTitle",
    descriptionKey: "aipControl.longTurnMemory.logicExampleClassifyEditHint",
    icon: "flows"
  }
] as const;

export const AGENT_MEMORY_LOGIC_BLOCK_CATEGORIES = [
  { id: "all", label: "All blocks", labelKey: "aipControl.longTurnMemory.logicBlockCategory.allBlocks", icon: "search" },
  { id: "llm", label: "Use LLM", labelKey: "aipControl.longTurnMemory.logicBlockCategory.useLlm", icon: "predictive-analysis" },
  { id: "semantic", label: "Semantic search", labelKey: "aipControl.longTurnMemory.logicBlockCategory.semanticSearch", icon: "search-around" },
  { id: "control", label: "Control flow", labelKey: "aipControl.longTurnMemory.logicBlockCategory.controlFlow", icon: "flows" },
  { id: "ontology", label: "Ontology", labelKey: "aipControl.longTurnMemory.logicBlockCategory.ontology", icon: "cube" }
] as const;

export const AGENT_MEMORY_LOGIC_BLOCK_FILTERS: Array<{ id: LogicBlockCategory; label: string; labelKey: MessageKey; count: string; icon: BlueprintIcon }> = [
  { id: "all", label: "All", labelKey: "aipControl.longTurnMemory.logicBlockFilter.all", count: "", icon: "filter-list" },
  { id: "action", label: "Action", labelKey: "aipControl.longTurnMemory.logicBlockFilter.action", count: "25+", icon: "build" },
  { id: "function", label: "Function", labelKey: "aipControl.longTurnMemory.logicBlockFilter.function", count: "25+", icon: "function" },
  { id: "object", label: "Object", labelKey: "aipControl.longTurnMemory.logicBlockFilter.object", count: "2", icon: "cube" },
  { id: "array", label: "Array", labelKey: "aipControl.longTurnMemory.logicBlockFilter.array", count: "3", icon: "array" },
  { id: "data", label: "Data preparation", labelKey: "aipControl.longTurnMemory.logicBlockFilter.dataPreparation", count: "1", icon: "database" },
  { id: "datetime", label: "Datetime", labelKey: "aipControl.longTurnMemory.logicBlockFilter.datetime", count: "2", icon: "time" }
];

export const AGENT_MEMORY_LOGIC_BLOCK_OPTIONS: LogicBlockOption[] = [
  { id: "variable", title: "Variable", titleKey: "aipControl.longTurnMemory.logicBlock.variable", category: "function", section: "All", sectionKey: "aipControl.longTurnMemory.logicBlockSectionAll", icon: "variable" },
  { id: "create-rule-metadata", title: "Create Rule Metadata", category: "action", section: "Action", sectionKey: "aipControl.longTurnMemory.logicBlockSectionAction", icon: "edit" },
  { id: "update-rule-metadata-enabled", title: "Update Rule Metadata Enabled", category: "action", section: "Action", sectionKey: "aipControl.longTurnMemory.logicBlockSectionAction", icon: "edit" },
  { id: "example-edit-rule", title: "[Example dj22] Edit Rule", category: "action", section: "Action", sectionKey: "aipControl.longTurnMemory.logicBlockSectionAction", icon: "edit" },
  { id: "example-edit-rule-status", title: "[Example dj22] Edit Rule Status", category: "action", section: "Action", sectionKey: "aipControl.longTurnMemory.logicBlockSectionAction", icon: "edit" },
  { id: `${RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID}-primary`, title: RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID, category: "function", section: "Function", sectionKey: "aipControl.longTurnMemory.logicBlockSectionFunction", icon: "function", technicalName: RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID },
  { id: `${RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID}-secondary`, title: RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID, category: "function", section: "Function", sectionKey: "aipControl.longTurnMemory.logicBlockSectionFunction", icon: "function", technicalName: RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID },
  { id: "semantic-search-function-20260206", title: "20260206 Semantic Search Function", category: "function", section: "Function", sectionKey: "aipControl.longTurnMemory.logicBlockSectionFunction", icon: "function" },
  { id: "llama-embedqa-1b-v2", title: "Llama 3.2 NV EmbedQA 1B v2", category: "function", section: "Function", sectionKey: "aipControl.longTurnMemory.logicBlockSectionFunction", icon: "function" },
  { id: "llama-embedqa-1b-v2-alt", title: "Llama 3.2 NV EmbedQA 1B v2", category: "function", section: "Function", sectionKey: "aipControl.longTurnMemory.logicBlockSectionFunction", icon: "function" },
  {
    id: "create-agent-memory",
    title: "create-agent-memory",
    titleKey: "aipControl.longTurnMemory.createAgentMemory",
    category: "action",
    section: "Action",
    sectionKey: "aipControl.longTurnMemory.logicBlockSectionAction",
    icon: "cube-add",
    technicalName: "CreateAgentMemory"
  },
  { id: "create-map-from-arrays", title: "Create map from arrays", titleKey: "aipControl.longTurnMemory.logicBlock.createMapFromArrays", category: "array", section: "Array", sectionKey: "aipControl.longTurnMemory.logicBlockSectionArray", icon: "array" },
  { id: "create-array", title: "Create array", titleKey: "aipControl.longTurnMemory.logicBlock.createArray", category: "array", section: "Array", sectionKey: "aipControl.longTurnMemory.logicBlockSectionArray", icon: "array" },
  { id: "create-empty-array", title: "Create an empty array", titleKey: "aipControl.longTurnMemory.logicBlock.createEmptyArray", category: "array", section: "Array", sectionKey: "aipControl.longTurnMemory.logicBlockSectionArray", icon: "array" },
  { id: "create-null-value", title: "Create null value", titleKey: "aipControl.longTurnMemory.logicBlock.createNullValue", category: "data", section: "Data preparation", sectionKey: "aipControl.longTurnMemory.logicBlockSectionDataPreparation", icon: "clean" },
  { id: "current-date", title: "Current date", titleKey: "aipControl.longTurnMemory.logicBlock.currentDate", category: "datetime", section: "Datetime", sectionKey: "aipControl.longTurnMemory.logicBlockSectionDatetime", icon: "calendar" },
  { id: "format-date-string", title: "Format date as string", titleKey: "aipControl.longTurnMemory.logicBlock.formatDateAsString", category: "datetime", section: "Cast", sectionKey: "aipControl.longTurnMemory.logicBlockSectionCast", icon: "changes" },
  { id: "convert-string-date", title: "Convert a string to date", titleKey: "aipControl.longTurnMemory.logicBlock.convertStringToDate", category: "datetime", section: "Cast", sectionKey: "aipControl.longTurnMemory.logicBlockSectionCast", icon: "changes" },
  { id: "add-date-value", title: "Add value to date", titleKey: "aipControl.longTurnMemory.logicBlock.addValueToDate", category: "datetime", section: "Datetime", sectionKey: "aipControl.longTurnMemory.logicBlockSectionDatetime", icon: "calendar" },
  { id: "extract-date-part", title: "Extract date part", titleKey: "aipControl.longTurnMemory.logicBlock.extractDatePart", category: "datetime", section: "Datetime", sectionKey: "aipControl.longTurnMemory.logicBlockSectionDatetime", icon: "calendar" },
  { id: "subtract-date-value", title: "Subtract value from date", titleKey: "aipControl.longTurnMemory.logicBlock.subtractValueFromDate", category: "datetime", section: "Datetime", sectionKey: "aipControl.longTurnMemory.logicBlockSectionDatetime", icon: "calendar" },
  { id: "extract-document-metadata", title: "Extract document metadata", titleKey: "aipControl.longTurnMemory.logicBlock.extractDocumentMetadata", category: "data", section: "Media", sectionKey: "aipControl.longTurnMemory.logicBlockSectionMedia", icon: "media" },
  { id: "extract-imagery-metadata", title: "Extract imagery metadata", titleKey: "aipControl.longTurnMemory.logicBlock.extractImageryMetadata", category: "data", section: "Media", sectionKey: "aipControl.longTurnMemory.logicBlockSectionMedia", icon: "media" },
  {
    id: "agent-memory-object",
    title: "agent-memory-object",
    titleKey: "aipControl.longTurnMemory.agentMemoryObject",
    category: "object",
    section: "Object",
    sectionKey: "aipControl.longTurnMemory.logicBlockSectionObject",
    icon: "cube",
    technicalName: "AgentMemory"
  }
];

export const AGENT_MEMORY_LOGIC_SIDE_TOOLS = [
  { id: "assistant", label: "Assistant", labelKey: "aipControl.longTurnMemory.logicTool.assistant", icon: "chat" },
  { id: "config", label: "Config", labelKey: "aipControl.longTurnMemory.logicTool.config", icon: "control" },
  { id: "preview", label: "Preview", labelKey: "aipControl.longTurnMemory.logicTool.preview", icon: "play" },
  { id: "bulk", label: "Bulk test", labelKey: "aipControl.longTurnMemory.logicTool.bulkTest", icon: "properties" },
  { id: "evals", label: "Evals", labelKey: "aipControl.longTurnMemory.logicTool.evals", icon: "lab-test" },
  { id: "runs", label: "Runs", labelKey: "aipControl.longTurnMemory.logicTool.runs", icon: "history" },
  { id: "versions", label: "Versions", labelKey: "aipControl.longTurnMemory.logicTool.versions", icon: "timeline-events" },
  { id: "usage", label: "Usage", labelKey: "aipControl.longTurnMemory.logicTool.usage", icon: "graph" }
] as const;

export const AGENT_MEMORY_LOGIC_ONTOLOGIES = [
  { id: "ontologize-public", label: "Ontologize Public Ontology", icon: "cube" },
  { id: "agent-memory", label: "agent-memory-ontology", labelKey: "aipControl.longTurnMemory.agentMemoryOntology", icon: "predictive-analysis" },
  { id: "automation", label: "Automation Ontology", icon: "flows" }
] as const;

export const AGENT_MEMORY_LOGIC_INPUT_TYPES = ["String", "Boolean", "Double", "Integer", "Timestamp"] as const;
export const AGENT_MEMORY_LOGIC_REQUIRED_OPTIONS = ["Required", "Optional"] as const;

export function buildEmbeddingPreviewDefinition(inputOrder: LogicInputKey[]): LogicFunctionDefinition {
  const inputRefs = inputOrder.length ? inputOrder : ["memoryText"];
  return {
    id: "logic.draft.embedding_preview",
    title: "Embed and Create Memory",
    description: "Preview the configured embedding model over the selected memory fields.",
    version: "0.1.0",
    status: "draft",
    ontologyBinding: {
      objectTypeIds: ["AgentMemory"],
      readPolicy: "current_user"
    },
    evalSuiteIds: [],
    tags: ["long-turn-memory", "agent-memory"],
    updatedAt: new Date(0).toISOString(),
    inputs: [
      { id: "memoryText", label: "memoryText", type: "string", required: true },
      { id: "memoryTitle", label: "memoryTitle", type: "string", required: true }
    ],
    outputs: [
      { id: "memoryArray", label: "Memory array", type: "object", required: true },
      { id: "embedding", label: "Embedding", type: "object", required: true }
    ],
    execution: {
      allowedModes: ["read_only"],
      defaultMode: "read_only",
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    toolBindings: [],
    actionBindings: [],
    blocks: [
      {
        id: "memoryArray",
        kind: "create_array",
        label: "Create array",
        inputRefs,
        outputKey: "memoryArray"
      },
      {
        id: RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID,
        kind: "execute_function",
        label: RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID,
        functionId: RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID,
        inputRefs: ["memoryArray"],
        outputKey: "embedding"
      }
    ]
  };
}

export function createAgentMemoryPreviewOutput(
  bindings: Record<LogicActionBindingKey, string>,
  values: {
    embeddingPreview?: unknown;
    memoryText: string;
    memoryTitle: string;
  }
): Record<string, unknown> {
  return {
    proposed: true,
    actionTypeId: "create-agent-memory",
    reviewPolicy: "proposal_required",
    inputBindings: bindings,
    input: {
      memoryText: values.memoryText,
      embedding: bindings.embedding || `${RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID}.embeddings`,
      memoryTitle: values.memoryTitle
    },
    outputPreview: {
      objectType: "AgentMemory",
      operation: "create",
      embeddingPreview: values.embeddingPreview ?? null
    }
  };
}
