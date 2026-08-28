import type { useI18n } from "../../../i18n/context";
import {
  type AgentInputVariable,
  type AgentTestRun
} from "./longTurnMemoryAgentDemoModel";

type LongTurnMemoryI18n = ReturnType<typeof useI18n>;

export function buildAgentMemoryDraft(prompt: string, i18n: LongTurnMemoryI18n): {
  memoryText: string;
  memoryTitle: string;
} {
  const raw = prompt.replace(/^remember:\s*/i, "").trim();
  const isFruitMemory = /pomegranates|persimmons|oranges/i.test(prompt);
  const isVegetableMemory = /salad vegetables|tomatoes|lettuce/i.test(prompt);
  return {
    memoryTitle: isFruitMemory
      ? i18n.t("aipControl.longTurnMemory.agentTestFruitMemoryTitle")
      : isVegetableMemory
        ? i18n.t("aipControl.longTurnMemory.agentTestVegetableMemoryTitle")
        : i18n.t("aipControl.longTurnMemory.agentTestMemoryTitle"),
    memoryText: isFruitMemory
      ? i18n.t("aipControl.longTurnMemory.agentTestFruitMemoryText")
      : isVegetableMemory
        ? i18n.t("aipControl.longTurnMemory.agentTestVegetableMemoryText")
        : raw || prompt
  };
}

export function buildAgentVariablePrompt(agentInputVariables: Array<{ name: string; value: string }>, i18n: LongTurnMemoryI18n): string {
  const variableMap = new Map(agentInputVariables.map((variable) => [variable.name, variable.value.trim()]));
  const topic = variableMap.get("preferenceTopic") || "saved user preferences";
  const style = variableMap.get("recommendationStyle") || "recommendation";
  const reuseMemory = variableMap.get("reuseLongTermMemory") !== "false";
  return reuseMemory
    ? i18n.t("aipControl.longTurnMemory.variablePromptWithMemory", { style, topic })
    : i18n.t("aipControl.longTurnMemory.variablePromptWithoutMemory", { style, topic });
}

export function updateAgentInputVariable(
  variables: AgentInputVariable[],
  id: string,
  patch: Partial<AgentInputVariable>
): AgentInputVariable[] {
  return variables.map((variable) => variable.id === id ? { ...variable, ...patch } : variable);
}

export function addAgentInputVariable({
  id,
  variables
}: {
  id: string;
  variables: AgentInputVariable[];
}): AgentInputVariable[] {
  return [
    ...variables,
    {
      id,
      name: `input${variables.length + 1}`,
      type: "text",
      value: "",
      required: false
    }
  ];
}

export function appendAgentTestRun(
  runs: AgentTestRun[],
  nextRun: AgentTestRun
): AgentTestRun[] {
  return [...runs.filter((run) => run.memoryTitle !== nextRun.memoryTitle), nextRun];
}
