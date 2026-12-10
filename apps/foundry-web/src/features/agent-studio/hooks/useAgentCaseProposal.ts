import {useEffect,useRef,useState} from "react";
import type {AgentSituationCaseView,AgentSituationMonitor,PlatformAgentDraftRecord} from "#shared/agents";
import type {WriteDryRunResponse,WriteExecutionResponse,WriteProposalApprovalReadinessResponse,WriteProposalDetailResponse,WriteProposalRecord} from "#shared/actions";
import {apiGet,apiPost} from "../../../shared/api";
import {runtimeAgentBindingFromDraft} from "../model/resourceBinding";
import {caseExecutionDispatched,pendingCaseExecution} from "../model/situationWork";
type State={key:string;proposal:WriteProposalRecord|null;readiness:WriteProposalApprovalReadinessResponse|null;loading:boolean;busy:boolean;ready:boolean;execution:WriteExecutionResponse|null;error:string|null};
const empty=(key:string):State=>({key,proposal:null,readiness:null,loading:false,busy:false,ready:false,execution:null,error:null});
/** Native proposal review and explicit dispatch. Human decisions stay in the existing project approval inbox. */
export function useAgentCaseProposal(agent:PlatformAgentDraftRecord,monitor:AgentSituationMonitor,value:AgentSituationCaseView,identity:string){
  const binding=runtimeAgentBindingFromDraft(agent),response=value.visible?value.response:undefined,enabled=!!binding&&!!response?.proposalId&&value.monitorId===monitor.monitorId;
  const key=JSON.stringify([enabled,identity,agent.agentId,binding?.projectId,binding?.resourceId,value.monitorId,value.caseId,value.lastEvidenceSeq,value.status,response?.id,response?.proposalId,response?.proposalStatus,response?.state]);
  const scope=useRef(key);scope.current=key;const [state,setState]=useState(()=>empty(key)),alive=useRef(true),latest=useRef(empty(key)),requests=useRef(new Map<string,AbortController>());
  const update=(patch:Partial<State>)=>{if(alive.current&&scope.current===key){const next={...(latest.current.key===key?latest.current:empty(key)),...patch,key};latest.current=next;setState(old=>alive.current&&scope.current===key?next:old);}};
  const path=enabled?`/api/proposals/${encodeURIComponent(response!.proposalId!)}`:null,query=new URLSearchParams(binding?{projectId:binding.projectId}:{});
  function validate(proposal:WriteProposalRecord){const pin=response!.action;if(proposal.proposalId!==response!.proposalId||proposal.projectId!==binding?.projectId||proposal.actionTypeId!==pin.actionTypeId||proposal.actionTypeVersion!==pin.actionTypeVersion||proposal.resourceId!==pin.resourceId||proposal.resourceType!==pin.resourceType||proposal.requestedBy!==monitor.actor
      ||proposal.organizationId!==undefined&&proposal.organizationId!==monitor.organizationId||proposal.spaceId!==undefined&&proposal.spaceId!==monitor.spaceId)throw new Error("The response proposal differs from this Case and its frozen Action");}
  const active=()=>value.visible&&!["stopping","stopped","dismissed"].includes(value.status)&&response?.state==="prepared";
  async function refresh(){
    if(!alive.current||!path||scope.current!==key)return;requests.current.get("read")?.abort();const abort=new AbortController();requests.current.set("read",abort);update({loading:true,error:null,ready:false});
    try{
      const [detail,readiness]=await Promise.all([apiGet<WriteProposalDetailResponse>(`${path}?${query}`,{signal:abort.signal,retry:false,dedupe:false}),apiGet<WriteProposalApprovalReadinessResponse>(`${path}/approval-readiness?${query}`,{signal:abort.signal,retry:false,dedupe:false})]);
      if(scope.current!==key||abort.signal.aborted||requests.current.get("read")!==abort)return;validate(detail.proposal);
      if(readiness.proposalId!==response!.proposalId||readiness.projectId!==undefined&&readiness.projectId!==binding?.projectId)throw new Error("Approval readiness changed its proposal scope");
      update({proposal:detail.proposal,readiness});
    }catch(error){if(scope.current===key&&!abort.signal.aborted)update({proposal:null,readiness:null,ready:false,error:error instanceof Error?error.message:String(error)});}
    finally{if(requests.current.get("read")===abort)requests.current.delete("read");if(scope.current===key&&!abort.signal.aborted)update({loading:false});}
  }
  async function run(operation:"dry-run"|"execute",attested=false){
    const current=latest.current;if(!alive.current||!path||scope.current!==key||current.key!==key||requests.current.has("write")||!current.proposal||!active()||operation==="execute"&&(!attested||!current.ready||current.proposal.status!=="approved"||caseExecutionDispatched(current.execution)))return false;
    requests.current.get("read")?.abort();const abort=new AbortController();requests.current.set("write",abort);update({busy:true,ready:false,error:null});
    try{
      const result=await apiPost<WriteDryRunResponse|WriteExecutionResponse>(`${path}/${operation}?${query}`,operation==="execute"?{attestation:"execute_as_current_principal",confirmRealWrite:true}:{},{signal:abort.signal,retry:false});
      if(scope.current!==key||abort.signal.aborted||requests.current.get("write")!==abort)return false;
      if(result.proposalId!==response!.proposalId||result.mode!==(operation==="execute"?"execute":"dry_run"))throw new Error("Proposal operation receipt changed its target");
      if(operation==="dry-run"){update({ready:result.ok&&!caseExecutionDispatched(current.execution),error:result.ok?null:result.blockedReason??result.validation.summary});return result.ok;}
      const execution=result as WriteExecutionResponse;if(execution.result?.outbox&&execution.result.outbox.proposalId!==response!.proposalId)throw new Error("Execution outbox changed its proposal");const accepted=execution.ok||pendingCaseExecution(execution);update({execution,error:accepted?null:execution.blockedReason??execution.validation.summary});return accepted;
    }catch(error){if(scope.current===key&&!abort.signal.aborted)update({ready:false,error:error instanceof Error?error.message:String(error)});return false;}
    finally{if(requests.current.get("write")===abort)requests.current.delete("write");if(scope.current===key&&!abort.signal.aborted)update({busy:false});}
  }
  useEffect(()=>{alive.current=true;latest.current=empty(key);setState(empty(key));if(enabled)void refresh();return()=>{alive.current=false;latest.current=empty(key);for(const abort of requests.current.values())abort.abort();requests.current.clear();};},[key]);
  const current=state.key===key?state:empty(key);return {...current,active:active(),dispatched:caseExecutionDispatched(current.execution),pendingExecution:pendingCaseExecution(current.execution),refresh,dryRun:()=>run("dry-run"),execute:(attested:boolean)=>run("execute",attested)};
}
