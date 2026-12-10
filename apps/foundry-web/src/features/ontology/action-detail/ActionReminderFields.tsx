import {FormGroup,HTMLSelect,InputGroup,Switch} from "@blueprintjs/core";
import {actionParameterIsTimestamp,type ActionReminderDefinition} from "#shared/actions";
import type {ActionParameter} from "../../../shared/types";
import {useI18n} from "../../../i18n/context";

export function ActionReminderFields({value,onChange,parameters,disabled}:{value:ActionReminderDefinition|null;
  onChange:(value:ActionReminderDefinition|null)=>void;parameters:ActionParameter[];disabled:boolean}) {
  const {t}=useI18n();
  return <fieldset disabled={disabled} style={{border:0,padding:0}}>
    <Switch label={t("actionReminder.enabled")} checked={Boolean(value)} onChange={event=>onChange(event.currentTarget.checked
      ? {atParameterId:"",objectParameterId:"",currentPropertyId:""} : null)}/>
    {value ? <>
      {(["atParameterId","objectParameterId"] as const).map(key=><FormGroup key={key} label={t(`actionReminder.${key}`)}>
        <HTMLSelect fill value={value[key]} onChange={event=>onChange({...value,[key]:event.currentTarget.value})}>
          <option value="">—</option>{parameters.filter(p=>key === "atParameterId" ? actionParameterIsTimestamp(p) : p.type === "object_ref")
            .map(p=><option key={p.id} value={p.id}>{p.label || p.id}</option>)}
        </HTMLSelect></FormGroup>)}
      <FormGroup label={t("actionReminder.currentPropertyId")}><InputGroup value={value.currentPropertyId} onChange={event=>onChange({...value,currentPropertyId:event.currentTarget.value})}/></FormGroup>
      <Switch label={t("actionReminder.relatedState")} checked={Boolean(value.relatedState)} onChange={event=>{
        const next={...value}; if(event.currentTarget.checked)next.relatedState={projectId:"",objectTypeId:"",identityPropertyId:"",statePropertyId:"",allowedStates:[]}; else delete next.relatedState;onChange(next);
      }}/>
      {value.relatedState ? <>
        {(["projectId","objectTypeId","identityPropertyId","statePropertyId"] as const).map(key=><FormGroup key={key} label={t(`actionReminder.${key}`)}>
          <InputGroup value={value.relatedState![key]} onChange={event=>onChange({...value,relatedState:{...value.relatedState!,[key]:event.currentTarget.value}})}/></FormGroup>)}
        <FormGroup label={t("actionReminder.allowedStates")}><InputGroup value={value.relatedState.allowedStates.join(",")} onChange={event=>onChange({...value,relatedState:{...value.relatedState!,allowedStates:event.currentTarget.value.split(",")}})}/></FormGroup>
      </> : null}
    </> : null}
  </fieldset>;
}
