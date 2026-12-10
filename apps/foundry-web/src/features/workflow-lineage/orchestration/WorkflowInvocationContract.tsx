import { useEffect, useState } from "react";
import type { PlatformAgentPublishedAppSummary } from "#shared/agents";
import type { LogicParameterDefinition } from "#shared/logic";
import type { I18nApi } from "../../../i18n";
import { localizedText } from "../../../shared/localized-text";
import { workflowEditorLabel } from "./WorkflowEditorLabels";
import { loadWorkflowLogicVersions } from "./workflowCatalogClient";

const bindable = (id: string) => typeof id === "string" && id.length <= 128 && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(id) && !["__proto__", "prototype", "constructor"].includes(id);

export function WorkflowInvocationContract({ projectId, kind, resourceId, version, inputs, agentParameters, onAdd, i18n }: {
  projectId: string; kind: "agent" | "logic"; resourceId: string; version: string;
  agentParameters?: PlatformAgentPublishedAppSummary["inputParameters"];
  inputs: Record<string, unknown>; onAdd: (name: string) => void; i18n: I18nApi;
}) {
  const t = (key: string) => workflowEditorLabel(i18n, key);
  const key = JSON.stringify([projectId, kind, resourceId, version]);
  const [state, setState] = useState<{ key: string; parameters: LogicParameterDefinition[]; error: boolean } | null>(null);
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    if (kind !== "logic" || !resourceId || !version) return;
    const controller = new AbortController(); setState(null);
    loadWorkflowLogicVersions(projectId, resourceId, controller.signal).then(response => {
      if (controller.signal.aborted) return;
      const matches = response.versions.filter(item => item.functionId === resourceId && item.version === version && item.definition.id === resourceId && item.definition.version === version);
      const definition = matches.length === 1 ? matches[0].definition : null;
      if (response.functionId !== resourceId || !definition || ["draft", "deprecated"].includes(definition.status) || definition.projectBinding && definition.projectBinding.projectId !== projectId) throw new Error("contract_unavailable");
      const parameters = definition.inputs;
      if (!Array.isArray(parameters) || parameters.length > 100 || new Set(parameters.map(parameter => parameter.id)).size !== parameters.length) throw new Error("contract_unavailable");
      setState({ key, parameters, error: false });
    }).catch(() => { if (!controller.signal.aborted) setState({ key, parameters: [], error: true }); });
    return () => controller.abort();
  }, [key, epoch]);
  if (!resourceId || !version) return null;
  if (kind === "agent") {
    const valid = Array.isArray(agentParameters) && agentParameters.length <= 100 && new Set(agentParameters.map(parameter => parameter.variableId)).size === agentParameters.length && agentParameters.every(parameter => typeof parameter.variableId === "string" && typeof parameter.name === "string" && ["string", "objectSet"].includes(parameter.kind));
    const needsMessage = !Object.hasOwn(inputs, "input");
    if (!needsMessage && valid && !agentParameters.length) return null;
    return <div className="workflow-editor-agent-inputs">
      {needsMessage ? <div className="workflow-editor-message-prompt"><p>{t("agentMessageHint")}</p><button type="button" disabled={Object.keys(inputs).length >= 100} onClick={() => onAdd("input")}>{t("addAgentMessage")}</button></div> : null}
      {!valid || agentParameters.length ? <details key={key} className="workflow-editor-input-contract workflow-editor-agent-variables"><summary>{t("moreInputs")}{valid ? ` (${i18n.number(agentParameters.length)})` : ""}</summary>
      {!valid ? <p role="status">{t("agentContractUnavailable")}</p> : agentParameters.length ? <ul>{agentParameters.map(parameter => <li key={parameter.variableId}><div><strong>{parameter.name || parameter.variableId}</strong><code>{parameter.variableId}</code><small>{parameter.kind}</small>{parameter.description ? <p>{parameter.description}</p> : null}{parameter.kind === "objectSet" ? <small>{t("agentObjectSetHint")}</small> : null}</div><button type="button" disabled={parameter.variableId === "input" || !bindable(parameter.variableId) || Object.hasOwn(inputs, parameter.variableId) || Object.keys(inputs).length >= 100} title={parameter.variableId === "input" || !bindable(parameter.variableId) ? t("unsupportedInputName") : undefined} onClick={() => onAdd(parameter.variableId)}>{t(Object.hasOwn(inputs, parameter.variableId) ? "inputAdded" : "addDeclaredInput")}</button></li>)}</ul> : <p>{t("noDeclaredInputs")}</p>}
      {valid ? <small>{t("agentVariablesHint")}</small> : null}
      </details> : null}
    </div>;
  }
  const current = state?.key === key ? state : null;
  return <div className="workflow-editor-input-contract" aria-busy={!current}>
    <strong>{t("declaredInputs")} · v{version}</strong>
    {!current ? <p role="status">{t("contractLoading")}</p> : current.error ? <><p role="alert">{t("contractUnavailable")}</p><button type="button" onClick={() => setEpoch(value => value + 1)}>{t("retryContract")}</button></> : current.parameters.length ? <ul>{current.parameters.map(parameter => <li key={parameter.id}><div><strong>{localizedText(parameter.label, i18n.locale) || parameter.id}</strong><code>{parameter.id}</code><small>{parameter.type} · {t(parameter.required ? "requiredInput" : "optionalInput")}</small>{parameter.description ? <p>{localizedText(parameter.description, i18n.locale)}</p> : null}</div><button type="button" disabled={!bindable(parameter.id) || Object.hasOwn(inputs, parameter.id) || Object.keys(inputs).length >= 100} title={!bindable(parameter.id) ? t("unsupportedInputName") : undefined} onClick={() => onAdd(parameter.id)}>{t(Object.hasOwn(inputs, parameter.id) ? "inputAdded" : "addDeclaredInput")}</button></li>)}</ul> : <p>{t("noDeclaredInputs")}</p>}
    <small>{t("contractHint")}</small>
  </div>;
}
