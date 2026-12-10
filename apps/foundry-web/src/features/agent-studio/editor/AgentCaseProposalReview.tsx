import {useEffect,useState} from "react";
import {AnchorButton,Button,Callout,Checkbox,Tag} from "@blueprintjs/core";
import type {AgentSituationCaseView,AgentSituationMonitor,PlatformAgentDraftRecord} from "#shared/agents";
import {useI18n} from "../../../i18n/context";
import {useAgentCaseProposal} from "../hooks/useAgentCaseProposal";
import {projectApprovalHref} from "../model/situationWork";
import {situationWorkCopy} from "./agentSituationWorkCopy";
import "./AgentCaseWorkPanel.css";
export function AgentCaseProposalReview({agent,monitor,value,identity}:{agent:PlatformAgentDraftRecord;monitor:AgentSituationMonitor;value:AgentSituationCaseView;identity:string}){
  const i18n=useI18n(),label=situationWorkCopy[i18n.locale],state=useAgentCaseProposal(agent,monitor,value,identity),[attested,setAttested]=useState(false),proposal=state.proposal;
  useEffect(()=>setAttested(false),[state.key]);
  if(!value.visible||!value.response?.proposalId)return null;
  return <div className="agent-case-work__proposal">
    <div className="agent-case-work__toolbar"><h4>{label.proposal}</h4><Button small minimal icon="refresh" loading={state.loading} disabled={state.busy} onClick={()=>void state.refresh()}>{label.refresh}</Button></div>
    {state.error?<Callout intent="danger">{state.error}</Callout>:null}
    {proposal?<><div className="agent-case-work__subject"><strong>{proposal.title}</strong><Tag minimal>{i18n.status(proposal.status)}</Tag></div>
      <p>{label.requester}: {proposal.requestedBy} · {label.version}: {proposal.actionTypeVersion}</p><code>{proposal.proposalId}</code>
      <h5>{label.rationale}</h5><p>{proposal.rationale}</p>
      <details><summary>{label.parameters}</summary><pre>{JSON.stringify({target:proposal.target,parameters:proposal.parameters??{}},null,2)}</pre></details>
      {state.readiness&&!state.readiness.canDecide&&proposal.status==="draft"?<Callout intent="warning"><p>{label.approvalBlocked}</p><ul>{state.readiness.checks.filter(check=>check.status==="blocked").map(check=><li key={check.id}>{check.message}</li>)}</ul></Callout>:null}
      <AnchorButton small icon="endorsed" role="link" href={projectApprovalHref(monitor.projectId)} target="_blank" rel="noopener noreferrer">{label.inbox}</AnchorButton>
      {state.execution?.executed||proposal.status==="executed"?<Callout intent="primary">{label.executed}</Callout>:state.pendingExecution?<Callout>{label.pendingExecution} {state.execution?.result?.outbox?i18n.status(state.execution.result.outbox.status):null}</Callout>:null}
      {proposal.status==="approved"&&state.active?<div className="agent-case-work__execution"><Checkbox label={label.attest} checked={attested} disabled={state.busy||state.dispatched} onChange={event=>setAttested(event.currentTarget.checked)}/>
        <div className="agent-case-work__toolbar"><Button small icon="predictive-analysis" disabled={state.busy||state.dispatched} loading={state.busy} onClick={()=>void state.dryRun()}>{label.dryRun}</Button><Button small intent="primary" icon="play" disabled={state.busy||!state.ready||!attested||state.dispatched} onClick={()=>void state.execute(attested)}>{label.execute}</Button></div>
      </div>:null}
    </>:null}
  </div>;
}
