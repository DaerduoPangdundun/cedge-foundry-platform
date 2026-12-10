import {useEffect,useState} from "react";
import {Button,Callout} from "@blueprintjs/core";
import type {AgentSituationCaseView,AgentSituationImpactSelection,AgentSituationMonitor,PlatformAgentDraftRecord} from "#shared/agents";
import {useI18n} from "../../../i18n/context";
import {useAgentCaseActions} from "../hooks/useAgentCaseActions";
import {caseCanStartWork,caseHasOpenWork} from "../model/situationWork";
import {AgentCaseWorkDialog,type CaseWorkFrame} from "./AgentCaseWorkDialog";
import {AgentCaseWorkPanel} from "./AgentCaseWorkPanel";
import {AgentCaseProposalReview} from "./AgentCaseProposalReview";
import {situationWorkCopy} from "./agentSituationWorkCopy";

export function AgentSituationCaseControls({agent,monitor,value,identity,onUpdated,onRefresh}:{agent:PlatformAgentDraftRecord;monitor:AgentSituationMonitor;value:AgentSituationCaseView;identity:string;onUpdated:(value:AgentSituationCaseView)=>void;onRefresh:()=>void}){
  const label=situationWorkCopy[useI18n().locale],actions=useAgentCaseActions(agent,value,{enabled:true,identity}),scope=JSON.stringify([identity,agent.agentId,monitor.projectId,monitor.resourceId,monitor.monitorId,value.caseId,value.visible]);
  const [opened,setOpened]=useState<{scope:string;frame:CaseWorkFrame}|null>(null),busy=actions.busy||actions.stopping;
  useEffect(()=>setOpened(null),[scope]);
  const close=()=>setOpened(old=>old?.scope===scope?null:old);
  function open(kind:CaseWorkFrame["kind"],selection?:{reference:AgentSituationImpactSelection;title:string}){setOpened({scope,frame:{kind,revision:value.revision,evidenceSeq:value.lastEvidenceSeq,...(selection?{selection}:{})}});}
  async function stop(){const result=await actions.command("stop",label.stopReason);if(result){onUpdated(result);close();}else onRefresh();}
  const closed=["stopped","dismissed"].includes(value.status),canStart=caseCanStartWork(monitor,value);
  return <div className="agent-case-work">
    {actions.error?<Callout intent="danger">{actions.error}</Callout>:null}
    <div className="agent-case-work__controls" aria-label={label.controls}>
      {value.visible?<><Button small icon="search" disabled={busy||!canStart} onClick={()=>open("investigate")}>{label.investigate}</Button><Button small icon="document-share" intent="primary" disabled={busy||!canStart} onClick={()=>open("respond")}>{label.respond}</Button></>:null}
      {!closed&&value.status!=="resolved"?<><Button small minimal icon="stop" intent="danger" loading={actions.stopping} disabled={actions.stopping||value.status==="stopping"} onClick={()=>void stop()}>{label.stop}</Button><Button small minimal icon="disable" disabled={busy||value.status==="stopping"} onClick={()=>open("dismiss")}>{label.dismiss}</Button></>:null}
      {value.visible&&closed?<Button small minimal icon="reset" disabled={busy||monitor.status!=="active"||caseHasOpenWork(value)} onClick={()=>open("reopen")}>{label.reopen}</Button>:null}
    </div>
    {value.visible?<><AgentCaseWorkPanel key={`${scope}:work`} agent={agent} monitor={monitor} value={value} identity={identity} onPrepare={(reference,title)=>{if(canStart)open("respond",{reference,title});}}/>
      {value.response?.proposalId?<AgentCaseProposalReview key={`${scope}:${value.response.proposalId}`} agent={agent} monitor={monitor} value={value} identity={identity}/>:null}</>:null}
    {opened?.scope===scope?<AgentCaseWorkDialog agent={agent} monitor={monitor} value={value} identity={identity} frame={opened.frame} actions={actions} onUpdated={onUpdated} onRefresh={onRefresh} onClose={close} onStop={()=>void stop()}/>:null}
  </div>;
}
