import {useState} from "react";
import {Button,Callout,Classes,Dialog,FormGroup,HTMLSelect,Tag,TextArea} from "@blueprintjs/core";
import type {AgentSituationCaseView,AgentSituationImpactSelection,AgentSituationMonitor,PlatformAgentDraftRecord} from "#shared/agents";
import {useI18n} from "../../../i18n/context";
import type {AgentCaseActions} from "../hooks/useAgentCaseActions";
import {useAgentResponseCatalog} from "../hooks/useAgentResponseCatalog";
import {caseCanStartWork,investigationConfiguration,isImpactSpecialist,responseConfiguration,responseTeam,type ResponseSetupDraft} from "../model/situationWork";
import {situationWorkCopy} from "./agentSituationWorkCopy";
import "./AgentCaseWorkPanel.css";

export type CaseWorkFrame={kind:"investigate"|"respond"|"dismiss"|"reopen";revision:number;evidenceSeq?:number;selection?:{reference:AgentSituationImpactSelection;title:string}};
export function AgentCaseWorkDialog({agent,monitor,value,identity,frame,actions,onUpdated,onRefresh,onClose,onStop}:{agent:PlatformAgentDraftRecord;monitor:AgentSituationMonitor;value:AgentSituationCaseView;identity:string;frame:CaseWorkFrame;actions:AgentCaseActions;onUpdated:(value:AgentSituationCaseView)=>void;onRefresh:()=>void;onClose:()=>void;onStop:()=>void}){
  const label=situationWorkCopy[useI18n().locale],catalog=useAgentResponseCatalog(agent,identity,frame.kind==="respond"),initialTeam=responseTeam(monitor,"");
  const [draft,setDraft]=useState<ResponseSetupDraft>(()=>{const specialistId=initialTeam.responders[0]?.id??"";return {question:"",specialistId,verifierId:responseTeam(monitor,specialistId).verifiers[0]?.id??"",criteria:""};});
  const [impact,setImpact]=useState(""),[actionId,setActionId]=useState(""),[reason,setReason]=useState(""),[limit,setLimit]=useState(50);
  const busy=actions.busy||actions.stopping,stale=value.revision!==frame.revision||value.lastEvidenceSeq!==frame.evidenceSeq;
  const team=responseTeam(monitor,draft.specialistId),action=catalog.pins.find(pin=>pin.actionTypeId===actionId)??null;
  const investigation=investigationConfiguration(monitor,draft.question,impact),response=responseConfiguration(monitor,draft,action,frame.selection?.reference);
  const control=frame.kind==="dismiss"||frame.kind==="reopen",valid=control?!!reason.trim()&&reason.trim().length<=2000:caseCanStartWork(monitor,value)&&(frame.kind==="respond"?!!response:!!investigation);
  const title=frame.kind==="investigate"?label.investigationTitle:frame.kind==="respond"?label.responseTitle:label[frame.kind];
  async function submit(){
    if(!valid||busy||stale)return;
    const result=control?await actions.command(frame.kind as "dismiss"|"reopen",reason):frame.kind==="investigate"?await actions.investigate(investigation!):await actions.respond(response!);
    if(result){onUpdated(result);onClose();}else onRefresh();
  }
  return <Dialog isOpen className="agent-team-setup-dialog agent-monitor-setup-dialog agent-case-work-dialog" title={title} icon={frame.kind==="respond"?"document-share":"search"} onClose={onClose} canOutsideClickClose={!busy} canEscapeKeyClose={!busy} isCloseButtonShown={!busy}>
    <div className={Classes.DIALOG_BODY}>
      {value.visible?<div className="agent-case-work__subject"><strong>{value.subject?.objectId}</strong><span>{value.subject?.objectTypeId}</span></div>:null}
      {stale?<Callout intent="warning">{label.stale}</Callout>:null}
      {actions.error||catalog.error?<Callout intent="danger">{actions.error||catalog.error}</Callout>:null}
      {control?<FormGroup label={label.reason}><TextArea fill autoFocus rows={3} maxLength={2000} aria-label={label.reason} value={reason} disabled={busy||stale} onChange={event=>setReason(event.target.value)}/></FormGroup>:<>
        {frame.kind==="respond"?<p className="agent-team-setup__hint">{label.prepareOnly}</p>:null}
        {frame.selection?<Callout><strong>{label.selectedOption}</strong><p>{frame.selection.title}</p></Callout>:null}
        <FormGroup label={label.question}><TextArea fill rows={2} maxLength={4000} aria-label={label.question} value={draft.question} disabled={busy||stale} onChange={event=>{const question=event.target.value;setDraft(old=>({...old,question}));}}/></FormGroup>
        {frame.kind==="investigate"?<FormGroup label={label.impact}><HTMLSelect fill aria-label={label.impact} value={impact} disabled={busy||stale} onChange={event=>setImpact(event.target.value)} options={[{value:"",label:label.none},...monitor.specialists.filter(isImpactSpecialist).map(member=>({value:member.id,label:member.description||member.id}))]}/></FormGroup>:<>
          <FormGroup label={label.action}><HTMLSelect fill aria-label={label.action} value={actionId} disabled={busy||stale||catalog.loading} onChange={event=>setActionId(event.target.value)} options={[{value:"",label:label.action},...catalog.pins.slice(0,limit).map(pin=>({value:pin.actionTypeId,label:`${pin.title} · ${pin.actionTypeVersion}`}))]}/></FormGroup>
          {!catalog.loading&&!catalog.pins.length?<Callout>{label.emptyActions}</Callout>:null}
          {catalog.pins.length>limit?<Button small minimal disabled={busy} onClick={()=>setLimit(old=>old+50)}>{label.more}</Button>:null}
          {action?<p className="agent-case-work__pin"><Tag minimal>{label.version} {action.actionTypeVersion}</Tag> {action.description}</p>:null}
          <div className="agent-monitor-setup__grid"><FormGroup label={label.responder}><HTMLSelect fill aria-label={label.responder} disabled={busy||stale} value={draft.specialistId} onChange={event=>{const specialistId=event.target.value;setDraft(old=>{const verifiers=responseTeam(monitor,specialistId).verifiers;return {...old,specialistId,verifierId:verifiers.some(member=>member.id===old.verifierId)?old.verifierId:verifiers[0]?.id??""};});}} options={[{value:"",label:label.responder},...team.responders.map(member=>({value:member.id,label:member.description||member.id}))]}/></FormGroup>
            <FormGroup label={label.verifier}><HTMLSelect fill aria-label={label.verifier} disabled={busy||stale} value={draft.verifierId} onChange={event=>{const verifierId=event.target.value;setDraft(old=>({...old,verifierId}));}} options={[{value:"",label:label.verifier},...team.verifiers.map(member=>({value:member.id,label:member.description||member.id}))]}/></FormGroup></div>
          {!team.responders.length||!team.verifiers.length||monitor.investigationBudget.maxProviderCalls<8||monitor.investigationBudget.maxTotalTokens<6000?<Callout intent="warning">{label.teamMissing}</Callout>:null}
          <FormGroup label={label.criteria}><TextArea fill rows={3} maxLength={8007} aria-label={label.criteria} value={draft.criteria} disabled={busy||stale} onChange={event=>{const criteria=event.target.value;setDraft(old=>({...old,criteria}));}}/></FormGroup>
        </>}
      </>}
    </div>
    <div className={Classes.DIALOG_FOOTER}><div className={Classes.DIALOG_FOOTER_ACTIONS}>
      <Button minimal intent="danger" icon="stop" disabled={actions.stopping} loading={actions.stopping} onClick={onStop}>{label.stop}</Button><Button disabled={busy} onClick={onClose}>{label.close}</Button>
      <Button intent="primary" icon={frame.kind==="respond"?"document-share":"tick"} loading={actions.busy} disabled={!valid||busy||stale} onClick={()=>void submit()}>{frame.kind==="investigate"?label.investigate:frame.kind==="respond"?label.respond:label[frame.kind]}</Button>
    </div></div>
  </Dialog>;
}
