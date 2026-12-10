import {useEffect,useRef,useState} from "react";
import type {AgentSituationMonitor,PlatformAgentDraftRecord} from "#shared/agents";
import {apiPost} from "../../../shared/api";
import type {MonitorSetupInput,SituationPolicyInput} from "../model/situationSetup";
import {runtimeAgentBindingFromDraft} from "../model/resourceBinding";

type State={key:string;busy:boolean;stopping:boolean;error:string|null};
type Operation={abort:AbortController;key:string;stopping:boolean};
/** Native admission only. Acknowledgements are fenced by actor, resource, operation and monitor identity. */
export function useAgentSituationActions(agent:PlatformAgentDraftRecord|null,options:{enabled:boolean;identity:string}){
  const binding=runtimeAgentBindingFromDraft(agent),key=JSON.stringify([options.enabled,options.identity,agent?.agentId,binding?.projectId,binding?.resourceId]);
  const scope=useRef(key);scope.current=key;
  const [state,setState]=useState<State>({key,busy:false,stopping:false,error:null}),operations=useRef(new Map<string,Operation>()),alive=useRef(true);
  const update=(change:Partial<State>)=>{if(alive.current&&scope.current===key)setState(old=>({...old,...change,key}));};
  const belongs=(monitor:AgentSituationMonitor)=>monitor.agentId===agent?.agentId&&monitor.projectId===binding?.projectId&&monitor.resourceId===binding?.resourceId;
  async function mutate(path:string,input:unknown,monitor?:AgentSituationMonitor,stopping=false,accept?:(value:AgentSituationMonitor)=>boolean):Promise<AgentSituationMonitor|null>{
    if(!alive.current||!options.enabled||!agent||!binding||scope.current!==key||monitor&&!belongs(monitor))return null;
    if(operations.current.has("stop")||!stopping&&operations.current.has("write"))return null;
    if(stopping){operations.current.get("write")?.abort.abort();operations.current.delete("write");}
    const slot=stopping?"stop":"write",operation:Operation={abort:new AbortController(),key,stopping};operations.current.set(slot,operation);update({busy:!stopping,stopping,error:null});
    const body=structuredClone(input),query=new URLSearchParams(binding);
    try{
      const result=await apiPost<{ok:true;kind:"agent_situation_monitor";monitor:AgentSituationMonitor}>(`/api/agents/${encodeURIComponent(agent.agentId)}/supervision/monitors${path}?${query}`,body,{signal:operation.abort.signal,retry:false});
      if(!alive.current||scope.current!==key||operation.abort.signal.aborted||operations.current.get(slot)!==operation)return null;
      if(result.ok!==true||result.kind!=="agent_situation_monitor"||!belongs(result.monitor)||!Number.isSafeInteger(result.monitor.revision)||result.monitor.revision<1
        ||monitor&&(result.monitor.monitorId!==monitor.monitorId||result.monitor.actor!==monitor.actor||result.monitor.organizationId!==monitor.organizationId||result.monitor.spaceId!==monitor.spaceId||result.monitor.revision<=monitor.revision)
        ||accept&&!accept(result.monitor))throw new Error("Situation monitor acknowledgement changed scope or operation");
      return result.monitor;
    }catch(error){if(alive.current&&scope.current===key&&!operation.abort.signal.aborted&&operations.current.get(slot)===operation)update({error:error instanceof Error?error.message:String(error)});return null;}
    finally{if(operations.current.get(slot)===operation)operations.current.delete(slot);if(scope.current===key)update({busy:operations.current.has("write"),stopping:operations.current.has("stop")});}
  }
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;for(const operation of operations.current.values())operation.abort.abort();operations.current.clear();};},[key]);
  const current=state.key===key?state:{key,busy:false,stopping:false,error:null};
  return {...current,
    create:(input:MonitorSetupInput,clientRequestId:string)=>{
      const snapshot=structuredClone(input);
      return agent?.status==="published"?mutate("",{...snapshot,clientRequestId},undefined,false,value=>value.name===snapshot.name&&value.objective===snapshot.objective&&value.source.applicationId===snapshot.source.applicationId&&value.source.applicationVersion===snapshot.source.applicationVersion&&value.source.objectSetId===snapshot.source.objectSetId&&value.source.bindingId===snapshot.source.bindingId&&value.source.intervalMs===snapshot.source.intervalMs):Promise.resolve(null);
    },
    command:(monitor:AgentSituationMonitor,command:"pause"|"resume"|"stop"|"reauthorize")=>{const target=structuredClone(monitor);return mutate(`/${encodeURIComponent(target.monitorId)}/commands`,{command,expectedRevision:target.revision},target,command==="stop",value=>value.status===(command==="stop"?"stopped":command==="pause"?"paused":command==="resume"?"active":target.status));},
    policy:(monitor:AgentSituationMonitor,input:SituationPolicyInput)=>{const snapshot=structuredClone(input),target=structuredClone(monitor);return mutate(`/${encodeURIComponent(target.monitorId)}/policy`,{...snapshot,expectedRevision:target.revision},target,false,value=>value.policy?.mode===snapshot.mode&&value.policy.version===(target.policy?.version??0)+1);},
  };
}
export type AgentSituationActions=ReturnType<typeof useAgentSituationActions>;
