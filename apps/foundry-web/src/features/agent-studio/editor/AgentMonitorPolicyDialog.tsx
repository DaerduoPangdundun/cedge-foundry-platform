import {useEffect,useRef,useState} from "react";
import {Button,Callout,Checkbox,Classes,Dialog,FormGroup,HTMLSelect,InputGroup,NumericInput,Tag,TextArea} from "@blueprintjs/core";
import type {AgentSituationMonitor,PlatformAgentDraftRecord} from "#shared/agents";
import {useI18n} from "../../../i18n/context";
import type {AgentSituationActions} from "../hooks/useAgentSituationActions";
import {useAgentMonitorSources} from "../hooks/useAgentMonitorSources";
import {newSituationRule,situationPolicyConfiguration,situationPolicyDraft,type SituationRuleDraft} from "../model/situationSetup";
import {AgentGoalBudgetFields} from "./AgentGoalBudgetFields";
import {monitorSetupCopy} from "./agentMonitorSetupCopy";
import "./AgentGoalSetupDialog.css";
import "./AgentMonitorSetupDialog.css";

export function AgentMonitorPolicyDialog({agent,identity,monitor,latestRevision,actions,onUpdated,onRefresh,onClose,onStop}:{agent:PlatformAgentDraftRecord;identity:string;monitor:AgentSituationMonitor;latestRevision?:number;actions:AgentSituationActions;onUpdated:(monitor:AgentSituationMonitor)=>void;onRefresh:()=>void;onClose:()=>void;onStop?:()=>void}){
  const label=monitorSetupCopy[useI18n().locale],sources=useAgentMonitorSources(agent,{enabled:true,identity,source:monitor.source});
  const [draft,setDraft]=useState(()=>situationPolicyDraft(monitor)),initialized=useRef(!!monitor.policy),sequence=useRef(0);
  const busy=actions.busy||actions.stopping,stale=latestRevision!==undefined&&latestRevision!==monitor.revision,configuration=situationPolicyConfiguration(monitor,draft);
  useEffect(()=>{if(initialized.current||!sources.info?.objectTypeId)return;initialized.current=true;const objectTypes=sources.info.objectTypeId;setDraft(old=>({...old,rules:old.rules.map((rule,index)=>index===0&&!rule.objectTypes.trim()?{...rule,objectTypes}:rule)}));},[sources.info?.objectTypeId]);
  const change=(id:string,patch:Partial<SituationRuleDraft>|((rule:SituationRuleDraft)=>Partial<SituationRuleDraft>))=>setDraft(old=>({...old,rules:old.rules.map(rule=>rule.id===id?{...rule,...(typeof patch==="function"?patch(rule):patch)}:rule)}));
  function add(){let id:string;do{id=`rule-${++sequence.current}`;}while(draft.rules.some(rule=>rule.id===id));setDraft(old=>old.rules.length>=16?old:{...old,rules:[...old.rules,newSituationRule(id,sources.info?.objectTypeId)]});}
  async function save(){if(!configuration||busy||stale||draft.mode==="auto"&&!sources.info)return;const updated=await actions.policy(monitor,configuration);if(updated){onUpdated(updated);onClose();}else onRefresh();}
  return <Dialog isOpen className="agent-team-setup-dialog agent-monitor-setup-dialog" title={label.policyTitle} icon="predictive-analysis" onClose={onClose} canOutsideClickClose={!busy} canEscapeKeyClose={!busy} isCloseButtonShown={!busy}>
    <div className={Classes.DIALOG_BODY}>
      <div className="agent-monitor-policy__heading"><strong>{monitor.name}</strong><Tag minimal>v{monitor.policy?.version??0}</Tag></div>
      <p className="agent-team-setup__hint">{label.policyHelp}</p>
      {actions.error||sources.error?<Callout intent="danger">{actions.error||sources.error}</Callout>:null}
      {stale?<Callout intent="warning">{label.stale}</Callout>:null}
      <FormGroup label={label.mode}><HTMLSelect fill aria-label={label.mode} value={draft.mode} disabled={busy||stale} onChange={event=>{const mode=event.target.value as typeof draft.mode;setDraft(old=>({...old,mode}));}} options={[{value:"observe",label:label.observe},{value:"auto",label:label.auto}]}/></FormGroup>
      <div className="agent-monitor-setup__grid">
        <FormGroup label={label.assessments}><NumericInput fill aria-label={label.assessments} min={1} max={1000} value={draft.assessments} disabled={busy||stale} onValueChange={(_number,text)=>setDraft(old=>({...old,assessments:text}))}/></FormGroup>
        <FormGroup label={label.investigations}><NumericInput fill aria-label={label.investigations} min={0} max={1000} value={draft.investigations} disabled={busy||stale} onValueChange={(_number,text)=>setDraft(old=>({...old,investigations:text}))}/></FormGroup>
      </div>
      <div className="agent-monitor-policy__heading"><h4>{label.rules} ({draft.rules.length} / 16)</h4><Button small minimal icon="plus" disabled={busy||stale||draft.rules.length>=16} onClick={add}>{label.addRule}</Button></div>
      {draft.rules.map((rule,index)=><article className="agent-monitor-policy__rule" key={rule.id}>
        <div className="agent-monitor-policy__heading"><strong>{label.rule} {index+1}</strong><Button small minimal icon="cross" aria-label={`${label.removeRule} ${index+1}`} disabled={busy||stale} onClick={()=>setDraft(old=>({...old,rules:old.rules.filter(value=>value.id!==rule.id)}))}/></div>
        <div className="agent-monitor-policy__checks"><Checkbox label={label.enabled} checked={rule.enabled} disabled={busy||stale} onChange={event=>change(rule.id,{enabled:event.currentTarget.checked})}/>
          {(["first_observed","changed"] as const).map(kind=><Checkbox key={kind} label={kind==="changed"?label.changed:label.firstObserved} checked={rule.changes.includes(kind)} disabled={busy||stale} onChange={event=>{const checked=event.currentTarget.checked;change(rule.id,current=>({changes:checked?[...new Set([...current.changes,kind])]:current.changes.filter(value=>value!==kind)}));}}/>)}</div>
        <FormGroup label={label.types}><InputGroup fill aria-label={`${label.types} ${index+1}`} value={rule.objectTypes} disabled={busy||stale} onChange={event=>change(rule.id,{objectTypes:event.target.value})}/></FormGroup>
        <FormGroup label={label.instruction}><TextArea fill rows={2} maxLength={4000} aria-label={`${label.instruction} ${index+1}`} value={rule.instruction} disabled={busy||stale} onChange={event=>change(rule.id,{instruction:event.target.value})}/></FormGroup>
        <div className="agent-monitor-setup__grid"><FormGroup label={label.severity}><HTMLSelect fill aria-label={`${label.severity} ${index+1}`} value={rule.minimumSeverity} disabled={busy||stale} onChange={event=>change(rule.id,{minimumSeverity:event.target.value as SituationRuleDraft["minimumSeverity"]})} options={(["low","medium","high","critical"] as const).map(value=>({value,label:label[value]}))}/></FormGroup>
          <FormGroup label={label.effect}><HTMLSelect fill aria-label={`${label.effect} ${index+1}`} value={rule.effect} disabled={busy||stale} onChange={event=>change(rule.id,{effect:event.target.value as SituationRuleDraft["effect"]})} options={[{value:"notify",label:label.notify},{value:"investigate_read_only",label:label.investigate}]}/></FormGroup></div>
      </article>)}
      <details className="agent-monitor-setup__advanced"><summary>{label.assessmentBudget}</summary>
        <AgentGoalBudgetFields value={draft.budget} disabled={busy||stale} maxCalls={Math.min(64,monitor.investigationBudget.maxProviderCalls)} maxWorkers={Math.min(4,monitor.investigationBudget.maxWorkers)} maxTokens={Math.min(1000000,monitor.investigationBudget.maxTotalTokens)} maxMinutes={(monitor.investigationBudget.maxDurationMs??86400000)/60000} onChange={patch=>setDraft(old=>({...old,budget:{...old.budget,...patch}}))}/>
        <FormGroup label={label.cost}><NumericInput fill aria-label={label.cost} min={0} max={monitor.investigationBudget.maxEstimatedCostUsd} value={draft.cost} disabled={busy||stale} onValueChange={(_number,text)=>setDraft(old=>({...old,cost:text}))}/></FormGroup>
      </details>
      {!configuration?<Callout intent="warning">{label.invalid}</Callout>:null}
    </div>
    <div className={Classes.DIALOG_FOOTER}><span className="agent-monitor-setup__footer-note">{draft.mode==="auto"?label.automatic:label.observationOnly} · {label.assessments} {draft.assessments} · {label.investigations} {draft.investigations}</span><div className={Classes.DIALOG_FOOTER_ACTIONS}>
      {onStop?<Button minimal intent="danger" icon="stop" loading={actions.stopping} disabled={actions.stopping} onClick={onStop}>{label.stop}</Button>:null}<Button disabled={busy} onClick={onClose}>{label.cancel}</Button><Button intent="primary" icon="tick" loading={actions.busy} disabled={!configuration||busy||stale||draft.mode==="auto"&&!sources.info||monitor.status==="stopped"} onClick={()=>void save()}>{label.save}</Button>
    </div></div>
  </Dialog>;
}
