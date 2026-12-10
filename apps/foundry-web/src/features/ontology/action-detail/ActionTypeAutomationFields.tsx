import {Checkbox, FormGroup, InputGroup} from "@blueprintjs/core";
import {useId} from "react";
import type {ActionAutomationDefinition} from "#shared/actions";
import {useI18n} from "../../../i18n/context";

const agentFields = ["workflowId", "submitterPrincipalId", "agentPrincipalId", "agentId", "resourceId", "enabledAfter"] as const;
const relatedFields = ["workflowId", "intakePrincipalId", "applicationObjectTypeId", "operationsProjectId", "operationsPrincipalId",
  "createActionTypeId", "operationsDatasetResourceId", "sourceIdentityParameterId", "sourceIdentityPropertyId",
  "targetIdentityParameterId", "targetIdentityColumn", "targetSourceProjectColumn"] as const;

export function ActionTypeAutomationFields({value, onChange}: {
  value: ActionAutomationDefinition; onChange: (value: ActionAutomationDefinition) => void;
}) {
  const {t} = useI18n();
  const id = useId();
  return <>
    <div className="action-agent-config__section">
      <Checkbox label={t("actionAutomation.agentEnabled")} checked={Boolean(value.agent)} onChange={event => onChange({...value,
        agent: event.currentTarget.checked ? {workflowId: "", submitterPrincipalId: "", agentPrincipalId: "", agentId: "", resourceId: "", enabledAfter: ""} : undefined})}/>
      {value.agent ? <>
        {agentFields.map(field => <FormGroup key={field} label={t(`actionAutomation.${field}`)} labelFor={`${id}-agent-${field}`}>
          <InputGroup id={`${id}-agent-${field}`} value={value.agent![field]} onChange={event => onChange({...value, agent: {...value.agent!, [field]: event.currentTarget.value}})}/>
        </FormGroup>)}
        <FormGroup label={t("actionAutomation.recoveryAttemptLimit")} labelFor={`${id}-attempts`}>
          <InputGroup id={`${id}-attempts`} type="number" min={3} max={5} value={String(value.agent.recoveryAttemptLimit ?? "")}
            onChange={event => onChange({...value, agent: {...value.agent!, recoveryAttemptLimit: event.currentTarget.value === "" ? undefined : Number(event.currentTarget.value)}})}/>
        </FormGroup>
      </> : null}
    </div>
    <div className="action-agent-config__section">
      <Checkbox label={t("actionAutomation.relatedEnabled")} checked={Boolean(value.relatedRecord)} onChange={event => onChange({...value,
        relatedRecord: event.currentTarget.checked ? Object.fromEntries(relatedFields.map(field => [field, ""])) as NonNullable<ActionAutomationDefinition["relatedRecord"]> : undefined})}/>
      {value.relatedRecord ? relatedFields.map(field => <FormGroup key={field} label={t(`actionAutomation.${field}`)} labelFor={`${id}-related-${field}`}>
        <InputGroup id={`${id}-related-${field}`} value={value.relatedRecord![field]} onChange={event => onChange({...value, relatedRecord: {...value.relatedRecord!, [field]: event.currentTarget.value}})}/>
      </FormGroup>) : null}
    </div>
  </>;
}
