import {useRef,type Dispatch,type SetStateAction} from "react";
import {Button} from "@blueprintjs/core";
import {useI18n} from "../../../i18n/context";
import type {GoalTeamMemberDraft} from "../model/goalTeamSetup";
import type {GoalCandidateRow,useAgentGoalCandidates} from "../hooks/useAgentGoalCandidates";
import {AgentGoalTeamMember} from "./AgentGoalTeamMember";
import {goalSetupCopy} from "./agentGoalSetupCopy";

export function AgentPublishedTeamPicker({members,setMembers,candidates,disabled}:{members:GoalTeamMemberDraft[];setMembers:Dispatch<SetStateAction<GoalTeamMemberDraft[]>>;candidates:ReturnType<typeof useAgentGoalCandidates>;disabled:boolean}){
  const label=goalSetupCopy[useI18n().locale],sequence=useRef(0);
  async function add(row:GoalCandidateRow){
    if(disabled||members.length>=8||members.some(value=>value.candidate.agentId===row.agentId))return;
    const candidate=await candidates.inspect(row);if(!candidate)return;
    const id=`specialist-${++sequence.current}`;
    setMembers(old=>old.length>=8||old.some(value=>value.candidate.agentId===candidate.agentId)?old:[...old,{id,candidate,description:candidate.description.trim()||candidate.name,capabilities:candidate.name,toolNames:[...candidate.allowedToolNames],calls:"8",tokens:"20000"}]);
  }
  return <>
    <section className="agent-team-setup__discovery"><header><h4>{label.publishedAgents}</h4><Button small minimal icon="refresh" loading={candidates.loading} disabled={disabled} onClick={()=>void candidates.load()}>{label.refresh}</Button></header>
      {!candidates.loading&&!candidates.rows.length?<p>{label.empty}</p>:candidates.rows.map(row=><article key={row.agentId}><div><strong>{row.name}</strong><span>{row.description}</span></div><Button small minimal icon="plus" aria-label={`${label.add} ${row.name}`} disabled={disabled||members.length>=8||members.some(value=>value.candidate.agentId===row.agentId)} loading={candidates.inspecting.includes(row.agentId)} onClick={()=>void add(row)}>{label.add}</Button></article>)}
      {candidates.cursor?<Button small minimal disabled={disabled||candidates.loading} onClick={()=>void candidates.more()}>{label.more}</Button>:null}
    </section>
    <h4>{label.selected} <span>{members.length} / 8</span></h4>
    {members.map(member=><AgentGoalTeamMember key={member.id} member={member} disabled={disabled} onRemove={()=>setMembers(old=>old.filter(value=>value.id!==member.id))} onChange={patch=>setMembers(old=>old.map(value=>value.id===member.id?{...value,...(typeof patch==="function"?patch(value):patch)}:value))}/>)}
  </>;
}
