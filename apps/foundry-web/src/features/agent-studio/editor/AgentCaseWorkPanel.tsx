import {useState} from "react";
import {Button,Callout,HTMLSelect,Tag} from "@blueprintjs/core";
import type {AgentSituationCaseView,AgentSituationImpactSelection,AgentSituationMonitor,PlatformAgentDraftRecord} from "#shared/agents";
import {useI18n} from "../../../i18n/context";
import {useAgentSituationWork} from "../hooks/useAgentSituationWork";
import {caseCanStartWork} from "../model/situationWork";
import {AgentTeamPanel} from "./AgentTeamPanel";
import {situationWorkCopy} from "./agentSituationWorkCopy";
import {situationCopy} from "./agentSituationCopy";
import "./AgentCaseWorkPanel.css";

function Work({agent,monitor,value,goalId,identity,onPrepare}:{agent:PlatformAgentDraftRecord;monitor:AgentSituationMonitor;value:AgentSituationCaseView;goalId:string;identity:string;onPrepare:(reference:AgentSituationImpactSelection,title:string)=>void}){
  const i18n=useI18n(),label=situationWorkCopy[i18n.locale],situations=situationCopy[i18n.locale],work=useAgentSituationWork(agent,monitor,value,goalId,identity),view=work.view;
  return <div className="agent-case-work__reports">
    <div className="agent-case-work__toolbar"><p>{label.workHelp}</p><Button small minimal icon="refresh" loading={work.loading} disabled={work.busy} onClick={()=>void work.refresh()}>{label.refresh}</Button></div>
    {work.error?<Callout intent="danger">{work.error}</Callout>:null}
    {view?<><AgentTeamPanel view={view} controller={work}/>{view.tickets.filter(ticket=>ticket.revision===view.goal.revision&&ticket.report).map(ticket=>{
      const report=ticket.report!,analysis=report.impactAnalysis,verification=report.businessVerification;
      return <div key={ticket.id}>
        {analysis?<div className="agent-case-work__impact"><h5>{label.business_impact_analysis}</h5><p>{analysis.coverage} · {analysis.limitations.join(" · ")}</p>
          <ul>{analysis.affected.map(item=><li key={item.id}><strong>{item.object.objectId}</strong> <Tag minimal>{i18n.status(item.severity)}</Tag><p>{item.impact}</p></li>)}</ul>
          {analysis.options.map(option=><article key={option.id}><h5>{option.title}</h5><p>{option.expectedEffect}</p><ul>{[...option.preconditions,...option.tradeoffs].map((text,index)=><li key={index}>{text}</li>)}</ul>
            <Button small intent="primary" icon="document-share" disabled={!caseCanStartWork(monitor,value)||view.goal.status!=="completed"||report.status!=="ready"||value.investigation?.stale===true||value.investigation?.goalId!==view.goal.goalId} onClick={()=>onPrepare({goalId:view.goal.goalId,assignmentId:report.assignmentId,runId:report.runId,optionId:option.id},option.title)}>{label.useOption}</Button>
          </article>)}
        </div>:null}
        {verification?<details className="agent-case-work__verification"><summary>{label.verification}</summary><ul>{verification.criteria.map(item=><li key={item.id}><strong>{view.goal.criteria.find(criterion=>criterion.id===item.id)?.text??item.id}</strong> <Tag minimal intent={item.status==="passed"?"success":item.status==="failed"?"danger":"warning"}>{i18n.status(item.status)}</Tag><p>{item.reason}</p><details><summary>{situations.evidence}</summary>{item.evidence.map((text,index)=><code key={index}>{text}</code>)}</details></li>)}</ul></details>:null}
      </div>;
    })}</>:null}
  </div>;
}
export function AgentCaseWorkPanel(props:{agent:PlatformAgentDraftRecord;monitor:AgentSituationMonitor;value:AgentSituationCaseView;identity:string;onPrepare:(reference:AgentSituationImpactSelection,title:string)=>void}){
  const {value}=props,label=situationWorkCopy[useI18n().locale],[open,setOpen]=useState(false),[selected,setSelected]=useState("");
  const choices=([{value:value.verification?.goalId,label:label.verification},{value:value.investigation?.goalId,label:label.work},{value:value.assessment?.goalId,label:label.assessment},{value:value.response?.goalId,label:label.proposal}]).filter((item,index,items)=>!!item.value&&items.findIndex(other=>other.value===item.value)===index);
  const goalId=choices.find(item=>item.value===selected)?.value??choices[0]?.value;
  if(!value.visible||!goalId)return null;
  return <details className="agent-case-work__work" open={open} onToggle={event=>setOpen(event.currentTarget.open)}><summary>{label.work}</summary>
    {open?<><HTMLSelect fill aria-label={label.work} value={goalId} onChange={event=>setSelected(event.target.value)} options={choices.map(item=>({value:item.value!,label:item.label}))}/><Work key={goalId} {...props} goalId={goalId}/></>:null}
  </details>;
}
