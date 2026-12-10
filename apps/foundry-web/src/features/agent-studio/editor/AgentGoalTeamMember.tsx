import {Button,Callout,Checkbox,FormGroup,HTMLSelect,InputGroup,NumericInput,Tag,TextArea} from "@blueprintjs/core";
import {useI18n} from "../../../i18n/context";
import type {GoalTeamMemberDraft} from "../model/goalTeamSetup";
import {goalSetupCopy} from "./agentGoalSetupCopy";
import {selectedSpecialistRole,setSpecialistRole,situationSpecialistRoles,type SituationSpecialistRole} from "../model/situationWork";
import {situationWorkCopy} from "./agentSituationWorkCopy";

export function AgentGoalTeamMember({member,disabled,onChange,onRemove}:{member:GoalTeamMemberDraft;disabled:boolean;onChange:(patch:Partial<GoalTeamMemberDraft>|((current:GoalTeamMemberDraft)=>Partial<GoalTeamMemberDraft>))=>void;onRemove:()=>void}){
 const locale=useI18n().locale,label=goalSetupCopy[locale],work=situationWorkCopy[locale],role=selectedSpecialistRole(member.capabilities);
 return <article className="agent-team-setup__member">
  <header><div><strong>{member.candidate.name}</strong><Tag minimal>{label.version} {member.candidate.publication.version}</Tag></div><Button small minimal icon="cross" aria-label={`${label.remove} ${member.candidate.name}`} disabled={disabled} onClick={onRemove}/></header>
  <FormGroup label={label.role}><TextArea aria-label={`${label.role} · ${member.candidate.name}`} fill rows={2} maxLength={2000} value={member.description} disabled={disabled} onChange={event=>onChange({description:event.target.value})}/></FormGroup>
  <FormGroup label={work.role}><HTMLSelect fill aria-label={`${work.role} · ${member.candidate.name}`} value={role} disabled={disabled} options={[{value:"",label:work.custom},...situationSpecialistRoles.map(value=>({value,label:work[value]}))]} onChange={event=>{const selected=event.target.value as SituationSpecialistRole|"";onChange(current=>({capabilities:setSpecialistRole(current.capabilities,selected)}));}}/></FormGroup>
  {role==="business_impact_analysis"?<Callout compact>{work.impactTools}</Callout>:null}
  <details><summary>{label.capabilities}</summary><InputGroup aria-label={`${label.capabilities} · ${member.candidate.name}`} fill value={member.capabilities} disabled={disabled} onChange={event=>onChange({capabilities:event.target.value})}/></details>
  <details><summary>{label.tools} ({member.toolNames.length})</summary><div className="agent-team-setup__tools">{member.candidate.allowedToolNames.map(tool=><Checkbox key={tool} label={tool} checked={member.toolNames.includes(tool)} disabled={disabled} onChange={event=>{const checked=event.currentTarget.checked;onChange(current=>({toolNames:checked?[...new Set([...current.toolNames,tool])]:current.toolNames.filter(value=>value!==tool)}));}}/>)}</div></details>
  <details><summary>{label.memberBudget}</summary><div className="agent-team-setup__budget">
   <FormGroup label={label.calls}><NumericInput aria-label={`${label.calls} · ${member.candidate.name}`} min={1} max={1000} value={member.calls} disabled={disabled} onValueChange={(_value,text)=>onChange({calls:text})}/></FormGroup>
   <FormGroup label={label.tokens}><NumericInput aria-label={`${label.tokens} · ${member.candidate.name}`} min={1000} max={10000000} stepSize={1000} majorStepSize={10000} minorStepSize={100} value={member.tokens} disabled={disabled} onValueChange={(_value,text)=>onChange({tokens:text})}/></FormGroup>
  </div></details>
 </article>;
}
