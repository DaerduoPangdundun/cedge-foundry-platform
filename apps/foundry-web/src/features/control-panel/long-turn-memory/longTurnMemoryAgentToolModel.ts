import type { useI18n } from "../../../i18n/context";
import {
  AGENT_BUILDER_TOOL_OPTIONS,
  AGENT_ONTOLOGY_CONTEXT_OPTIONS,
  type AgentBuilderToolId,
  type AgentOntologyContext,
  type AgentOntologyContextOption,
  type AgentRetrievalContextType
} from "./longTurnMemoryAgentDemoModel";
import {
  type BlueprintIcon
} from "./longTurnMemoryDemoSharedModel";

type LongTurnMemoryI18n = ReturnType<typeof useI18n>;

export type LongTurnMemoryAgentToolCard = {
  description: string;
  icon: BlueprintIcon;
  id: string;
  meta: string;
  title: string;
};

export type LongTurnMemoryAgentActionTypeOption = {
  description: string;
  id: string;
  subtitle: string;
  title: string;
};

export function nextAgentStudioVersion(version: string): string {
  const match = /^v(\d+)\.(\d+)$/.exec(version);
  if (!match) return "v0.2";
  return `v${match[1]}.${Number(match[2]) + 1}`;
}

export function addUniqueAgentBuilderTool(
  tools: AgentBuilderToolId[],
  toolId: AgentBuilderToolId
): AgentBuilderToolId[] {
  return tools.includes(toolId) ? tools : [...tools, toolId];
}

export function addUniqueAgentRetrievalContext(
  contexts: AgentRetrievalContextType[],
  contextType: AgentRetrievalContextType
): AgentRetrievalContextType[] {
  return contexts.includes(contextType) ? contexts : [...contexts, contextType];
}

export function addAgentOntologyContext(
  contexts: AgentOntologyContext[],
  selected: AgentOntologyContextOption
): AgentOntologyContext[] {
  const nextContext: AgentOntologyContext = {
    id: selected.id,
    title: selected.title,
    titleKey: selected.titleKey,
    group: selected.group,
    retrievalMode: selected.retrievalMode,
    retrievalModeKey: selected.retrievalModeKey
  };
  return contexts.some((context) => context.id === nextContext.id) ? contexts : [...contexts, nextContext];
}

export function buildSelectedAgentToolCards({
  agentSelectedTools,
  i18n,
  logicActionTypeTitle
}: {
  agentSelectedTools: AgentBuilderToolId[];
  i18n: LongTurnMemoryI18n;
  logicActionTypeTitle: string;
}): LongTurnMemoryAgentToolCard[] {
  return agentSelectedTools.map((toolId) => {
    if (toolId === "createMemoryAction") {
      return {
        id: toolId,
        icon: "clean" as BlueprintIcon,
        title: logicActionTypeTitle,
        description: i18n.t("aipControl.longTurnMemory.applyActionHint"),
        meta: i18n.t("aipControl.longTurnMemory.asksForApproval")
      };
    }
    const option = AGENT_BUILDER_TOOL_OPTIONS.find((item) => item.id === toolId);
    return {
      id: toolId,
      icon: option?.icon ?? "build",
      title: i18n.t(option?.titleKey ?? "aipControl.longTurnMemory.tools"),
      description: i18n.t(option?.descriptionKey ?? "aipControl.longTurnMemory.toolsSectionHint"),
      meta: i18n.t("aipControl.longTurnMemory.nativeToolCalling")
    };
  });
}

export function buildVisibleAgentActionTypeOptions({
  agentActionPickerQuery,
  i18n,
  logicActionTypeApiName,
  logicActionTypeDescription,
  logicActionTypeTitle
}: {
  agentActionPickerQuery: string;
  i18n: LongTurnMemoryI18n;
  logicActionTypeApiName: string;
  logicActionTypeDescription: string;
  logicActionTypeTitle: string;
}): LongTurnMemoryAgentActionTypeOption[] {
  return [
    {
      id: logicActionTypeApiName,
      title: logicActionTypeTitle,
      subtitle: i18n.t("aipControl.longTurnMemory.agentMemoryObjectTypeName"),
      description: logicActionTypeDescription || i18n.t("aipControl.longTurnMemory.actionTypePickerDefaultDescription")
    }
  ].filter((option) => {
    const query = agentActionPickerQuery.trim().toLowerCase();
    if (!query) return true;
    return `${option.title} ${option.id} ${option.subtitle}`.toLowerCase().includes(query)
      || query.split(/\s+/).every((token) => `${option.title} ${option.id}`.toLowerCase().includes(token));
  });
}

export function filterAgentOntologyContextOptions(
  options: AgentOntologyContextOption[],
  query: string
): AgentOntologyContextOption[] {
  const trimmedQuery = query.trim().toLowerCase();
  if (!trimmedQuery) return options;
  return options.filter((option) => {
    const haystack = `${option.title} ${option.id} ${option.group}`.toLowerCase();
    return haystack.includes(trimmedQuery) || trimmedQuery.split(/\s+/).every((token) => haystack.includes(token));
  });
}

export function selectAgentOntologyContextOption({
  selectedContextId,
  visibleOptions,
  allOptions = AGENT_ONTOLOGY_CONTEXT_OPTIONS
}: {
  selectedContextId: string;
  visibleOptions: AgentOntologyContextOption[];
  allOptions?: AgentOntologyContextOption[];
}): AgentOntologyContextOption {
  return allOptions.find((option) => option.id === selectedContextId)
    ?? visibleOptions[0]
    ?? allOptions[0];
}
