import { useMemo, useState } from "react";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentExecutionMode,
  PlatformAgentGovernanceSettings,
  PlatformAgentOutputContract,
  PlatformAgentPublishSettings
} from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import type { AipControlSettingsResponse } from "../../../shared/types";
import {
  effectivePlatformLlmModelOptions
} from "../../../shared/aip-model-settings";
import {
  defaultAgentPublishSettings,
  normalizeAgentPublishSettings
} from "../model/agentStudioModel";

export function useAgentDraftFields({
  activeAgent,
  aipControl,
  currentProjectId
}: {
  activeAgent: PlatformAgentDraftRecord | null;
  aipControl?: AipControlSettingsResponse | null;
  currentProjectId: string | null;
}) {
  const i18n = useI18n();
  const [agentName, setAgentName] = useState(() => i18n.t("agentStudio.defaultEditorAgentName"));
  const [agentDescription, setAgentDescription] = useState(() => i18n.t("agentStudio.defaultAgentDescription"));
  const [instructions, setInstructions] = useState(() => i18n.t("agentStudio.defaultInstructions"));
  const [temperature, setTemperature] = useState(0);
  const [agentExecutionMode, setAgentExecutionMode] = useState<PlatformAgentExecutionMode>("tool_loop");
  const [agentOutputContract, setAgentOutputContract] = useState<PlatformAgentOutputContract | null>(null);
  const [agentModel, setAgentModel] = useState("runtime-default");
  const [agentSpeechModel, setAgentSpeechModel] = useState("");
  const [agentGovernance, setAgentGovernance] = useState<PlatformAgentGovernanceSettings>(() => defaultAgentGovernance());
  const [agentPublishSettings, setAgentPublishSettings] = useState<PlatformAgentPublishSettings>(() =>
    defaultAgentPublishSettings(
      i18n.t("agentStudio.defaultEditorAgentName"),
      undefined,
      currentProjectId,
      i18n.t("agentStudio.defaultAgentDescription")
    )
  );
  const defaultAgentModel = "runtime-default";
  const agentModelOptions = useMemo(() => [
    ...new Set([
      "runtime-default",
      ...effectivePlatformLlmModelOptions(aipControl?.effective.chatModelOptions)
    ].filter(Boolean))
  ], [aipControl?.effective.chatModelOptions]);
  const requestedAgentModel = agentModel || activeAgent?.model || defaultAgentModel;
  const activeAgentModel = agentModelOptions.includes(requestedAgentModel)
    ? requestedAgentModel
    : defaultAgentModel;
  const agentSpeechModelOptions = useMemo(() => [
    ...new Set([
      agentSpeechModel,
      ...(aipControl?.effective.speechModelOptions ?? [])
    ].filter(Boolean))
  ], [agentSpeechModel, aipControl?.effective.speechModelOptions]);

  function applyAgentDraftFields(agent: PlatformAgentDraftRecord): void {
    setAgentName(agent.name);
    setAgentDescription(agent.description);
    setAgentModel(agent.model);
    setAgentSpeechModel(agent.speechModel ?? "");
    setInstructions(agent.instructions);
    setTemperature(agent.temperature);
    setAgentExecutionMode(agent.executionMode ?? "tool_loop");
    setAgentOutputContract(agent.outputContract ?? null);
    setAgentGovernance(agent.governance);
    setAgentPublishSettings(normalizeAgentPublishSettings(
      agent.publishSettings,
      defaultAgentPublishSettings(agent.name, agent.agentId, agent.projectId, agent.description)
    ));
  }

  function resetAgentDraftFields(): void {
    const defaultName = i18n.t("agentStudio.defaultEditorAgentName");
    const defaultDescription = i18n.t("agentStudio.defaultAgentDescription");
    setAgentName(defaultName);
    setAgentDescription(defaultDescription);
    setAgentModel(defaultAgentModel);
    setAgentSpeechModel("");
    setInstructions(i18n.t("agentStudio.defaultInstructions"));
    setTemperature(0);
    setAgentExecutionMode("tool_loop");
    setAgentOutputContract(null);
    setAgentGovernance(defaultAgentGovernance());
    setAgentPublishSettings(defaultAgentPublishSettings(
      defaultName,
      undefined,
      currentProjectId,
      defaultDescription
    ));
  }

  return {
    activeAgentModel,
    agentDescription,
    agentExecutionMode,
    agentOutputContract,
    agentGovernance,
    agentModelOptions,
    agentSpeechModel,
    agentSpeechModelOptions,
    agentName,
    agentPublishSettings,
    instructions,
    temperature,
    applyAgentDraftFields,
    resetAgentDraftFields,
    setAgentDescription,
    setAgentExecutionMode,
    setAgentOutputContract,
    setAgentGovernance,
    setAgentModel,
    setAgentSpeechModel,
    setAgentName,
    setAgentPublishSettings,
    setInstructions,
    setTemperature
  };
}

function defaultAgentGovernance(): PlatformAgentGovernanceSettings {
  return {
    citationsRequired: true,
    approvalRequiredForWrites: true,
    feedbackEnabled: true
  };
}
