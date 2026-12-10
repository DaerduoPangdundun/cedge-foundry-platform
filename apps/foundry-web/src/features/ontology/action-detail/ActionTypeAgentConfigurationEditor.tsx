import {ActionTypeAutomationFields} from "./ActionTypeAutomationFields";
import {Button, Callout, Checkbox, FormGroup, HTMLSelect, InputGroup, TextArea} from "@blueprintjs/core";
import {useEffect, useId, useState} from "react";
import type {ActionAutomationDefinition, ActionAgentInputDefinition, ActionAgentLifecycleDefinition} from "#shared/actions";
import type {ActionType} from "../../../shared/types";
import {useI18n} from "../../../i18n/context";
import type {MessageKey} from "../../../i18n";
import {actionTypeAgentConfigurationPayload} from "./ActionTypeAgentConfigurationModel";
import "./ActionTypeAgentConfigurationEditor.css";

const emptyInput = (): ActionAgentInputDefinition => ({version: "1", instructions: [""], dataProperty: "", parameterIds: []});
const emptyLifecycle = (): ActionAgentLifecycleDefinition => ({version: "1", processIdentityParameterId: "", initialProcessKind: "",
  states: {initial: "", running: "", completed: "", attention: ""}});

export function ActionTypeAgentConfigurationEditor({
  actionType,
  canEdit = true,
  onCreateActionTypeDraft
}: {
  actionType: ActionType;
  canEdit?: boolean;
  onCreateActionTypeDraft: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const i18n = useI18n();
  const fieldId = useId();
  type Label = Extract<MessageKey, `actionAgentConfig.${string}`> extends `actionAgentConfig.${infer S}` ? S : never;
  const t = (key: Label) => i18n.t(`actionAgentConfig.${key}`);
  const [input, setInput] = useState(() => structuredClone(actionType.agentInput ?? emptyInput()));
  const [lifecycle, setLifecycle] = useState(() => structuredClone(actionType.agentLifecycle ?? emptyLifecycle()));
  const [inputEnabled, setInputEnabled] = useState(Boolean(actionType.agentInput));
  const [lifecycleEnabled, setLifecycleEnabled] = useState(Boolean(actionType.agentLifecycle));
  const [automation, setAutomation] = useState<ActionAutomationDefinition>(() => structuredClone(actionType.automation ?? {version: "1"}));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setAutomation(structuredClone(actionType.automation ?? {version: "1"}));
    setInput(structuredClone(actionType.agentInput ?? emptyInput()));
    setLifecycle(structuredClone(actionType.agentLifecycle ?? emptyLifecycle()));
    setInputEnabled(Boolean(actionType.agentInput)); setLifecycleEnabled(Boolean(actionType.agentLifecycle));
    setError(null); setSaved(false);
  }, [actionType.id, actionType.version, actionType.draftId, actionType.agentInput, actionType.agentLifecycle, actionType.automation]);

  async function save() {
    setSaving(true); setError(null); setSaved(false);
    try {
      const payload = actionTypeAgentConfigurationPayload(actionType, inputEnabled ? input : null, lifecycleEnabled ? lifecycle : null, automation.agent || automation.relatedRecord ? automation : null);
      await onCreateActionTypeDraft(payload); setSaved(true);
    } catch (failure) {setError(failure instanceof Error ? failure.message : String(failure));}
    finally {setSaving(false);}
  }
  const parameters = actionType.parameters ?? [];
  return <section className="datasource-config-card action-agent-config">
    <header><strong>{t("title")}</strong></header>
    <p>{t("description")}</p>
    <fieldset disabled={saving || !canEdit} style={{border: 0, padding: 0, margin: 0}} onChange={() => {setSaved(false); setError(null);}}>
      <div className="action-agent-config__section">
      <Checkbox label={t("inputEnabled")} checked={inputEnabled} onChange={event => setInputEnabled(event.currentTarget.checked)} />
      {inputEnabled ? <>
        <FormGroup label={t("dataProperty")} labelFor={`${fieldId}-data`}><InputGroup id={`${fieldId}-data`} value={input.dataProperty} onChange={event => setInput({...input, dataProperty: event.currentTarget.value})}/></FormGroup>
        <FormGroup label={t("parameters")}>
          <div className="action-agent-config__parameters">
          {parameters.map(parameter => <Checkbox key={parameter.id} label={parameter.label || parameter.id}
            checked={input.parameterIds.includes(parameter.id)} onChange={event => setInput({...input,
              parameterIds: event.currentTarget.checked ? [...input.parameterIds, parameter.id] : input.parameterIds.filter(id => id !== parameter.id)})}/>)}
          </div>
        </FormGroup>
        {input.instructions.map((instruction, index) => <FormGroup key={index} label={`${t("instruction")} ${index + 1}`} labelFor={`${fieldId}-instruction-${index}`}>
          <TextArea id={`${fieldId}-instruction-${index}`} fill rows={3} value={instruction} onChange={event => setInput({...input,
            instructions: input.instructions.map((value, item) => item === index ? event.currentTarget.value : value)})}/>
          <Button minimal icon="trash" aria-label={`${t("removeInstruction")} ${index + 1}`} disabled={input.instructions.length === 1}
            onClick={() => {setInput({...input, instructions: input.instructions.filter((_, item) => item !== index)}); setSaved(false);}}/>
        </FormGroup>)}
        <Button minimal icon="add" text={t("addInstruction")} onClick={() => {setInput({...input, instructions: [...input.instructions, ""]}); setSaved(false);}}/>
      </> : null}
      </div>
      <div className="action-agent-config__section">
      <Checkbox label={t("lifecycleEnabled")} checked={lifecycleEnabled} onChange={event => setLifecycleEnabled(event.currentTarget.checked)}/>
      {lifecycleEnabled ? <>
        <FormGroup label={t("identity")} labelFor={`${fieldId}-identity`}><HTMLSelect id={`${fieldId}-identity`} fill value={lifecycle.processIdentityParameterId}
          onChange={event => setLifecycle({...lifecycle, processIdentityParameterId: event.currentTarget.value})}>
          <option value="">{i18n.t("ontology.objectExplorer.select")}</option>
          {parameters.map(parameter => <option key={parameter.id} value={parameter.id}>{parameter.label || parameter.id}</option>)}
        </HTMLSelect></FormGroup>
        <FormGroup label={t("processKind")} labelFor={`${fieldId}-kind`}><InputGroup id={`${fieldId}-kind`} value={lifecycle.initialProcessKind}
          onChange={event => setLifecycle({...lifecycle, initialProcessKind: event.currentTarget.value})}/></FormGroup>
        {(["initial", "running", "completed", "attention"] as const).map(state => <FormGroup key={state} label={t(state)} labelFor={`${fieldId}-state-${state}`}>
          <InputGroup id={`${fieldId}-state-${state}`} value={lifecycle.states[state]} onChange={event => setLifecycle({...lifecycle,
            states: {...lifecycle.states, [state]: event.currentTarget.value}})}/>
        </FormGroup>)}
        <Checkbox label={t("revisionEnabled")} checked={Boolean(lifecycle.revision)} onChange={event => setLifecycle({...lifecycle,
          revision: event.currentTarget.checked ? {workflowId: "", enqueueKeyPrefix: "", processKind: ""} : undefined})}/>
        {lifecycle.revision ? (["workflowId", "enqueueKeyPrefix", "processKind"] as const).map(field => <FormGroup key={field} label={t(`revision.${field}`)} labelFor={`${fieldId}-revision-${field}`}>
          <InputGroup id={`${fieldId}-revision-${field}`} value={lifecycle.revision![field]} onChange={event => setLifecycle({...lifecycle,
            revision: {...lifecycle.revision!, [field]: event.currentTarget.value}})}/>
        </FormGroup>) : null}
      </> : null}
      </div>
      <ActionTypeAutomationFields value={automation} onChange={value => {setAutomation(value); setError(null); setSaved(false);}}/>
      <div className="action-agent-config__footer">
      {error ? <Callout intent="danger">{error}</Callout> : null}
      {saved ? <Callout intent="success">{t("saved")}</Callout> : null}
      {canEdit ? <Button intent="primary" loading={saving} disabled={saving} text={t("saveDraft")} onClick={() => void save()}/> : null}
      </div>
    </fieldset>
  </section>;
}
