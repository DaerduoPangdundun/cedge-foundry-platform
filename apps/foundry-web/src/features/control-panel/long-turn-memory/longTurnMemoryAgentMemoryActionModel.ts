import type { IconName } from "@blueprintjs/core";
import type { MessageKey } from "../../../i18n/core";

export type FunctionCodeTab = "typescript-v1" | "python" | "typescript-v2";
export type ActionPreviewMode = "form" | "table";
export type OntologyReviewTab = "all" | "warnings" | "errors" | "transitions" | "conflicts";

export const AGENT_MEMORY_ONTOLOGY_PROPERTIES = [
  { id: "memory-id", nameKey: "aipControl.longTurnMemory.memoryId", type: "String", column: "primary-key", status: "Experimental", icon: "key" },
  { id: "memory-title", nameKey: "aipControl.longTurnMemory.memoryTitle", type: "String", columnKey: "aipControl.longTurnMemory.memoryTitle", status: "Experimental", icon: "bookmark" },
  { id: "memory-text", nameKey: "aipControl.longTurnMemory.memoryText", type: "String", columnKey: "aipControl.longTurnMemory.memoryText", status: "Experimental", icon: "annotation" },
  { id: "embedding", nameKey: "aipControl.longTurnMemory.embedding", type: "Vector[1536]", columnKey: "aipControl.longTurnMemory.embedding", status: "Experimental", icon: "array" },
  { id: "created-at", nameKey: "aipControl.longTurnMemory.createdAt", type: "Timestamp", columnKey: "aipControl.longTurnMemory.createdAt", status: "Experimental", icon: "time" }
] as const;

export const AGENT_MEMORY_ACTION_TYPES = [
  { id: "create", nameKey: "aipControl.longTurnMemory.createAgentMemory", icon: "cube-add", count: 3 },
  { id: "delete", nameKey: "aipControl.longTurnMemory.deleteAgentMemory", icon: "trash", count: 0 },
  { id: "edit", nameKey: "aipControl.longTurnMemory.editAgentMemory", icon: "edit", count: 0 }
] as const;

export const AGENT_MEMORY_RULE_MAPPINGS = [
  { id: "memoryText", propertyKey: "aipControl.longTurnMemory.memoryText", mapsToKey: "aipControl.longTurnMemory.memoryText", icon: "annotation" },
  { id: "embedding", propertyKey: "aipControl.longTurnMemory.embedding", mapsToKey: "aipControl.longTurnMemory.embedding", icon: "array" },
  { id: "memoryTitle", propertyKey: "aipControl.longTurnMemory.memoryTitle", mapsToKey: "aipControl.longTurnMemory.memoryTitle", icon: "bookmark" },
  { id: "createdAt", propertyKey: "aipControl.longTurnMemory.createdAt", mapsToKey: "aipControl.longTurnMemory.currentTime", icon: "time" },
  { id: "memoryId", propertyKey: "aipControl.longTurnMemory.memoryId", mapsToKey: "aipControl.longTurnMemory.uniqueIdentifierOne", icon: "key" }
] as const;

export const AGENT_MEMORY_FORM_PARAMETERS = [
  { id: "memoryText", nameKey: "aipControl.longTurnMemory.memoryText", type: "String", icon: "annotation" },
  { id: "embedding", nameKey: "aipControl.longTurnMemory.embedding", type: "Double[]", icon: "array" },
  { id: "memoryTitle", nameKey: "aipControl.longTurnMemory.memoryTitle", type: "String", icon: "bookmark" }
] as const;

export const AGENT_MEMORY_REVIEW_CHANGES = [
  { id: "displayName", labelKey: "aipControl.longTurnMemory.displayName", previous: "", nextKey: "aipControl.longTurnMemory.agentMemoryObjectTypeName" },
  { id: "apiName", labelKey: "aipControl.longTurnMemory.apiName", previous: "NewObjectType", next: "AgentMemory" },
  { id: "pluralName", labelKey: "aipControl.longTurnMemory.pluralDisplayName", previous: "", nextKey: "aipControl.longTurnMemory.agentMemoryObjectTypePluralName" },
  { id: "primaryKey", labelKey: "aipControl.longTurnMemory.primaryKey", previous: "", next: "memory_id" },
  { id: "titleProperty", labelKey: "aipControl.longTurnMemory.titleProperty", previous: "", next: "memory_title" },
  { id: "backingDataset", labelKey: "aipControl.longTurnMemory.backingDataset", previous: "", nextKey: "aipControl.longTurnMemory.memoryBackingDataset" },
  { id: "iconLocator", labelKey: "aipControl.longTurnMemory.iconLocator", previous: "cube", next: "predictive-analysis" },
  { id: "editsEnabled", labelKey: "aipControl.longTurnMemory.editsEnabled", previousKey: "bool.no", nextKey: "bool.yes" }
] as const;

export const AGENT_MEMORY_DEPENDENTS = [
  { id: "automation", labelKey: "aipControl.longTurnMemory.dependentAutomation", icon: "automatic-updates", count: 0 },
  { id: "developer-console", labelKey: "aipControl.longTurnMemory.dependentDeveloperConsole", icon: "console", count: 0 },
  { id: "object-view", labelKey: "aipControl.longTurnMemory.dependentObjectView", icon: "cube", count: 0 },
  { id: "process", labelKey: "aipControl.longTurnMemory.dependentProcess", icon: "flows", count: 0 },
  { id: "quiver-dashboard", labelKey: "aipControl.longTurnMemory.dependentDashboard", icon: "panel-stats", count: 0 },
  { id: "workshop", labelKey: "aipControl.longTurnMemory.dependentWorkshop", icon: "application", count: 0 }
] as const;

export const AGENT_MEMORY_ACTION_NAV_ITEMS = [
  { id: "overview", labelKey: "aipControl.longTurnMemory.navOverview", icon: "desktop", badgeKey: undefined },
  { id: "rules", labelKey: "aipControl.longTurnMemory.navRules", icon: "edit", badgeKey: undefined },
  { id: "parameters", labelKey: "aipControl.longTurnMemory.navParameters", icon: "properties", badgeKey: undefined },
  { id: "ui", labelKey: "aipControl.longTurnMemory.navUserInterface", icon: "grid-view", badgeKey: undefined },
  { id: "capabilities", labelKey: "aipControl.longTurnMemory.navCapabilities", icon: "layers", badgeKey: undefined },
  { id: "security", labelKey: "aipControl.longTurnMemory.navSecuritySubmission", icon: "shield", badgeKey: undefined },
  { id: "automations", labelKey: "aipControl.longTurnMemory.navAutomations", icon: "automatic-updates", badgeKey: undefined },
  { id: "history", labelKey: "aipControl.longTurnMemory.navHistory", icon: "history", badgeKey: undefined },
  { id: "observability", labelKey: "aipControl.longTurnMemory.navObservability", icon: "timeline-events", badgeKey: "common.new" }
] satisfies Array<{
  id: string;
  labelKey: MessageKey;
  icon: IconName;
  badgeKey: MessageKey | undefined;
}>;

export const AGENT_MEMORY_FUNCTION_CODE: Record<FunctionCodeTab, string> = {
  "typescript-v1": [
    'import { Double, Edits, OntologyEditFunction, Timestamp } from "@foundry/functions-api";',
    'import { AgentMemory, Objects } from "@foundry/ontology-api";',
    'import { Uuid } from "@foundry/functions-utils";',
    "",
    "export class MyFunctions {",
    "  @Edits(AgentMemory)",
    "  @OntologyEditFunction()",
    "  public async executeAction(embedding: Double[], memoryText: string, memoryTitle: string): Promise<void> {",
    "    const uniqueIdentifier1 = Uuid.random();",
    "",
    "    const agentMemory = Objects.create().agentMemory(uniqueIdentifier1);",
    "    agentMemory.memoryText = memoryText;",
    "    agentMemory.embedding = embedding;",
    "    agentMemory.memoryTitle = memoryTitle;",
    "    agentMemory.createdAt = Timestamp.now();",
    "  }",
    "}"
  ].join("\n"),
  python: [
    "from foundry_functions import edits, ontology_edit_function",
    "from foundry_ontology import Objects",
    "from uuid import uuid4",
    "from datetime import datetime",
    "",
    "@edits('AgentMemory')",
    "@ontology_edit_function",
    "def execute_action(memory_text: str, embedding: list[float], memory_title: str) -> None:",
    "    agent_memory = Objects.create().agent_memory(str(uuid4()))",
    "    agent_memory.memory_text = memory_text",
    "    agent_memory.embedding = embedding",
    "    agent_memory.memory_title = memory_title",
    "    agent_memory.created_at = datetime.utcnow()"
  ].join("\n"),
  "typescript-v2": [
    'import { edit, objects, timestamp, uuid } from "@foundry/functions";',
    "",
    "export async function createAgentMemory(input: {",
    "  memoryText: string;",
    "  embedding: number[];",
    "  memoryTitle: string;",
    "}): Promise<void> {",
    "  const agentMemory = objects.AgentMemory.create(uuid.random());",
    "  agentMemory.memoryText = input.memoryText;",
    "  agentMemory.embedding = input.embedding;",
    "  agentMemory.memoryTitle = input.memoryTitle;",
    "  agentMemory.createdAt = timestamp.now();",
    "  await edit(agentMemory);",
    "}"
  ].join("\n")
};
