import {useEffect,useRef,useState} from "react";
import type {AgentGoalResponse,AgentGoalView,AgentSituationCaseView,AgentSituationMonitor,PlatformAgentDraftRecord} from "#shared/agents";
import {apiGet,apiPost} from "../../../shared/api";
import {runtimeAgentBindingFromDraft} from "../model/resourceBinding";
import type {GoalSubmitResult} from "./useAgentSupervision";
type State={key:string;view:AgentGoalView|null;loading:boolean;busy:boolean;error:string|null};
/** Exact Goal read/reply for public work linked to this Case. No Goal creation, revision or global command capability. */
export function useAgentSituationWork(agent:PlatformAgentDraftRecord,monitor:AgentSituationMonitor,value:AgentSituationCaseView,goalId:string,identity:string){
  const binding=runtimeAgentBindingFromDraft(agent),linked=[value.investigation?.goalId,value.assessment?.goalId,value.response?.goalId,value.verification?.goalId].includes(goalId);
  const enabled=!!binding&&value.visible&&value.monitorId===monitor.monitorId&&!!goalId&&linked,key=JSON.stringify([enabled,identity,agent.agentId,binding?.projectId,binding?.resourceId,value.monitorId,value.caseId,goalId]);
  const scope=useRef(key);scope.current=key;const [state,setState]=useState<State>({key,view:null,loading:enabled,busy:false,error:null}),alive=useRef(true),current=useRef<AgentGoalView|null>(null),denied=useRef(false),read=useRef<AbortController|null>(null),write=useRef<AbortController|null>(null),pending=useRef<{fingerprint:string;id:string}|null>(null);
  const path=enabled?`/api/agents/${encodeURIComponent(agent.agentId)}/goals/${encodeURIComponent(goalId)}?${new URLSearchParams(binding!)}`:null;
  const valid=(next:AgentGoalView)=>next.goal.goalId===goalId&&next.goal.agentId===agent.agentId&&next.goal.projectId===binding?.projectId&&next.goal.resourceId===binding?.resourceId&&next.goal.actor===monitor.actor&&next.goal.organizationId===monitor.organizationId&&next.goal.spaceId===monitor.spaceId;
  const update=(patch:Partial<State>)=>{if(alive.current&&scope.current===key)setState(old=>alive.current&&scope.current===key?{...old,...patch,key}:old);};
  function accept(next:AgentGoalView,fromRead=false){
    if(!valid(next))throw new Error("Linked work response changed its Case scope");
    if(next.redacted){denied.current=true;current.current=null;update({view:null,error:"Current Case access is required to view this work"});return false;}
    if(denied.current&&!fromRead)return false;if(fromRead)denied.current=false;
    if(current.current&&current.current.goal.version>next.goal.version)return false;
    current.current=next;update({view:next,error:null});return true;
  }
  async function refresh(){
    if(!alive.current||!path||scope.current!==key||document.visibilityState==="hidden")return;
    read.current?.abort();const abort=new AbortController();read.current=abort;update({loading:true});
    try{const result=await apiGet<AgentGoalResponse>(path,{signal:abort.signal,retry:false,dedupe:false});if(scope.current===key&&!abort.signal.aborted&&read.current===abort){if(result.ok!==true||result.kind!=="agent_goal")throw new Error("Linked work response is not a native Goal");accept(result.view,true);}}
    catch(error){if(scope.current===key&&!abort.signal.aborted){denied.current=true;current.current=null;update({view:null,error:error instanceof Error?error.message:String(error)});}}
    finally{if(read.current===abort)read.current=null;if(scope.current===key&&!abort.signal.aborted)update({loading:false});}
  }
  async function answerTicket(ticketId:string,text:string):Promise<GoalSubmitResult>{
    const view=current.current,ticket=view?.tickets.find(ticket=>ticket.id===ticketId&&ticket.revision===view.goal.revision&&ticket.status!=="superseded");
    if(!alive.current||!path||scope.current!==key||write.current||!view||!ticket||!text.trim()||text.length>20000||["completed","stopped","stopping","pausing"].includes(view.goal.status)||["stopping","stopped","dismissed"].includes(value.status))return {handled:true,accepted:false};
    const fingerprint=JSON.stringify([goalId,view.goal.revision,ticketId,text]);if(pending.current?.fingerprint!==fingerprint)pending.current={fingerprint,id:crypto.randomUUID()};const id=pending.current.id;
    read.current?.abort();const abort=new AbortController();write.current=abort;update({busy:true,error:null});
    try{const result=await apiPost<AgentGoalResponse>(path.replace("?","/inputs?"),{id,ticketId,text},{signal:abort.signal,retry:false});
      if(scope.current!==key||abort.signal.aborted||write.current!==abort)return {handled:true,accepted:false};
      if(result.ok!==true||result.kind!=="agent_goal")throw new Error("Linked work response is not a native Goal");const accepted=accept(result.view)&&result.accepted===true&&result.inputId===id;if(accepted)pending.current=null;return {handled:true,accepted,...(accepted?{inputId:id}:{})};
    }catch(error){if(scope.current===key&&!abort.signal.aborted)update({error:error instanceof Error?error.message:String(error)});return {handled:true,accepted:false};}
    finally{if(write.current===abort)write.current=null;if(scope.current===key&&!abort.signal.aborted)update({busy:false});}
  }
  useEffect(()=>{
    alive.current=true;current.current=null;denied.current=false;pending.current=null;setState({key,view:null,loading:enabled,busy:false,error:null});let disposed=false,timer:ReturnType<typeof setTimeout>|undefined;
    const poll=async()=>{if(disposed||!enabled)return;try{if(!write.current)await refresh();}finally{if(!disposed)timer=setTimeout(()=>void poll(),15000);}};
    const visible=()=>{clearTimeout(timer);if(document.visibilityState!=="hidden")void poll();};if(enabled)void poll();document.addEventListener("visibilitychange",visible);
    return()=>{alive.current=false;disposed=true;current.current=null;clearTimeout(timer);document.removeEventListener("visibilitychange",visible);read.current?.abort();write.current?.abort();read.current=null;write.current=null;};
  },[key]);
  return {...(state.key===key?state:{key,view:null,loading:enabled,busy:false,error:null}),stopping:["stopping","stopped","dismissed"].includes(value.status),refresh,answerTicket};
}
