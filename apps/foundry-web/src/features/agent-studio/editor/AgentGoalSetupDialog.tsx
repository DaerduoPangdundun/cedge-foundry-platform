import {useRef,useState} from "react";
import {Button,Callout,Classes,Dialog,FormGroup,NumericInput,TextArea} from "@blueprintjs/core";
import type {PlatformAgentDraftRecord} from "#shared/agents";
import {useI18n} from "../../../i18n/context";
import type {AgentSupervisionController} from "../hooks/useAgentSupervision";
import {useAgentGoalCandidates,type GoalCandidateRow} from "../hooks/useAgentGoalCandidates";
import {goalTeamConfiguration,initialGoalTeamBudget,type GoalTeamMemberDraft} from "../model/goalTeamSetup";
import {AgentGoalTeamMember} from "./AgentGoalTeamMember";
import {goalSetupCopy} from "./agentGoalSetupCopy";
import {goalCopy} from "./agentGoalCopy";
import "./AgentGoalSetupDialog.css";

export function AgentGoalSetupDialog({agent,controller,identity,onClose}:{agent:PlatformAgentDraftRecord;controller:AgentSupervisionController;identity:string;onClose:()=>void}){
 const i18n=useI18n(),label=goalSetupCopy[i18n.locale],goals=goalCopy[i18n.locale];
 const candidates=useAgentGoalCandidates(agent,{enabled:true,identity});
 const [objective,setObjective]=useState(""),[members,setMembers]=useState<GoalTeamMemberDraft[]>([]),[budget,setBudget]=useState({...initialGoalTeamBudget});
 const sequence=useRef(0),configuration=goalTeamConfiguration(members,budget),busy=controller.busy||controller.stopping;
 const active=controller.view&&!['completed','stopped'].includes(controller.view.goal.status);
 const create=async()=>{if(!configuration||!objective.trim()||active||busy)return;const result=await controller.startGoal(objective,configuration);if(result.accepted)onClose();};
 const add=async(row:GoalCandidateRow)=>{
  if(busy||members.length>=8||members.some(value=>value.candidate.agentId===row.agentId))return;
  const candidate=await candidates.inspect(row);if(!candidate)return;
  const id=`specialist-${++sequence.current}`;
  setMembers(old=>old.length>=8||old.some(value=>value.candidate.agentId===candidate.agentId)?old:[...old,{id,candidate,description:candidate.description.trim()||candidate.name,capabilities:candidate.name,toolNames:[...candidate.allowedToolNames],calls:"8",tokens:"20000"}]);
 };
 const error=controller.error==="/goal-publication"?label.publication:controller.error==="/goal-binding"?goals.binding:controller.error==="/goal-save"?goals.saveFailed:controller.error;
 return <Dialog isOpen className="agent-team-setup-dialog" title={label.title} icon="people" onClose={onClose} canOutsideClickClose={!busy} canEscapeKeyClose={!busy} isCloseButtonShown={!busy}>
  <div className={Classes.DIALOG_BODY}>
   <p className="agent-team-setup__hint">{label.boundary}</p>
   {error||candidates.error?<Callout intent="danger">{error||candidates.error}</Callout>:null}
   {active?<Callout intent="warning">{label.frozen}</Callout>:null}
   <FormGroup label={label.objective}><TextArea autoFocus aria-label={label.objective} fill rows={2} maxLength={20000} placeholder={label.objectivePlaceholder} value={objective} disabled={busy} onChange={event=>setObjective(event.target.value)}/></FormGroup>
   <section className="agent-team-setup__discovery"><header><h4>{label.publishedAgents}</h4><Button small minimal icon="refresh" loading={candidates.loading} disabled={busy} onClick={()=>void candidates.load()}>{label.refresh}</Button></header>
    {!candidates.loading&&!candidates.rows.length?<p>{label.empty}</p>:candidates.rows.map(row=><article key={row.agentId}><div><strong>{row.name}</strong><span>{row.description}</span></div><Button small minimal icon="plus" aria-label={`${label.add} ${row.name}`} disabled={busy||members.length>=8||members.some(value=>value.candidate.agentId===row.agentId)} loading={candidates.inspecting.includes(row.agentId)} onClick={()=>void add(row)}>{label.add}</Button></article>)}
    {candidates.cursor?<Button small minimal disabled={busy||candidates.loading} onClick={()=>void candidates.more()}>{label.more}</Button>:null}
   </section>
   <h4>{label.selected} <span>{members.length} / 8</span></h4>
   {members.map(member=><AgentGoalTeamMember key={member.id} member={member} disabled={busy} onRemove={()=>setMembers(old=>old.filter(value=>value.id!==member.id))} onChange={patch=>setMembers(old=>old.map(value=>value.id===member.id?{...value,...(typeof patch==="function"?patch(value):patch)}:value))}/>)}
   <details className="agent-team-setup__overall" open><summary>{label.budget}</summary><div className="agent-team-setup__budget">
    <FormGroup label={label.calls}><NumericInput aria-label={label.calls} min={3} max={1000} value={budget.calls} disabled={busy} onValueChange={(_value,text)=>setBudget(old=>({...old,calls:text}))}/></FormGroup>
    <FormGroup label={label.tokens}><NumericInput aria-label={label.tokens} min={3000} max={10000000} stepSize={1000} majorStepSize={10000} minorStepSize={100} value={budget.tokens} disabled={busy} onValueChange={(_value,text)=>setBudget(old=>({...old,tokens:text}))}/></FormGroup>
    <FormGroup label={label.workers}><NumericInput aria-label={label.workers} min={1} max={8} value={budget.workers} disabled={busy} onValueChange={(_value,text)=>setBudget(old=>({...old,workers:text}))}/></FormGroup>
    <FormGroup label={label.minutes}><NumericInput aria-label={label.minutes} min={1/60} max={1440} value={budget.minutes} disabled={busy} onValueChange={(_value,text)=>setBudget(old=>({...old,minutes:text}))}/></FormGroup>
   </div></details>
   {members.length&&!configuration?<Callout intent="warning">{label.invalid}</Callout>:null}
  </div>
  <div className={Classes.DIALOG_FOOTER}>{configuration?<div className="agent-team-setup__limit-summary"><span>{label.calls} <strong>{budget.calls}</strong></span><span>{label.tokens} <strong>{new Intl.NumberFormat(i18n.locale,{notation:"compact"}).format(Number(budget.tokens))}</strong></span><span>{label.workers} <strong>{budget.workers}</strong></span></div>:null}<div className={Classes.DIALOG_FOOTER_ACTIONS}><Button disabled={busy} onClick={onClose}>{label.cancel}</Button><Button intent="primary" icon="play" loading={controller.busy} disabled={!configuration||!objective.trim()||objective.trim().length>20000||busy||!!active||controller.loading||candidates.inspecting.length>0} onClick={()=>void create()}>{label.start}</Button></div></div>
 </Dialog>;
}
