import {useEffect,useRef,useState} from "react";
import type {AgentSituationCaseView,AgentSituationImpactRequest,PlatformAgentDraftRecord} from "#shared/agents";
import {apiPost} from "../../../shared/api";
import {runtimeAgentBindingFromDraft} from "../model/resourceBinding";
import {publicSituationCase,type CaseResponseInput} from "../model/situationWork";

type State={key:string;busy:boolean;stopping:boolean;error:string|null};
/** Case controls own their revision and request identity. No Agent is created, approved or executed here. */
export function useAgentCaseActions(agent:PlatformAgentDraftRecord|null,value:AgentSituationCaseView,options:{enabled:boolean;identity:string}){
  const binding=runtimeAgentBindingFromDraft(agent),key=JSON.stringify([options.enabled,options.identity,agent?.agentId,binding?.projectId,binding?.resourceId,value.monitorId,value.caseId,value.visible]);
  const scope=useRef(key);scope.current=key;
  const [state,setState]=useState<State>({key,busy:false,stopping:false,error:null}),requests=useRef(new Map<string,AbortController>()),alive=useRef(true),identities=useRef(new Map<string,{fingerprint:string;id:string}>());
  const update=(change:Partial<State>)=>{if(alive.current&&scope.current===key)setState(old=>({...old,...change,key}));};
  const writable=()=>alive.current&&options.enabled&&!!binding&&!!agent&&scope.current===key;
  function identity(kind:string,input:unknown){const fingerprint=JSON.stringify(input),old=identities.current.get(kind),observed=kind==="response"?value.response?.clientRequestId:value.investigation?.clientRequestId;
    if(old?.fingerprint===fingerprint&&old.id!==observed)return old.id;
    const id=crypto.randomUUID();identities.current.set(kind,{fingerprint,id});return id;
  }
  async function mutate(operation:string,body:unknown,accept:(next:AgentSituationCaseView)=>boolean,stop=false):Promise<AgentSituationCaseView|null>{
    if(!alive.current||!options.enabled||!binding||!agent||scope.current!==key||requests.current.has("stop")||!stop&&requests.current.has("write"))return null;
    if(stop){requests.current.get("write")?.abort();requests.current.delete("write");}
    const target=structuredClone(value),input=structuredClone(body),slot=stop?"stop":"write",abort=new AbortController();requests.current.set(slot,abort);update({busy:!stop,stopping:stop,error:null});
    try{
      const query=new URLSearchParams(binding),result=await apiPost<{ok:true;kind:"agent_situation_case";accepted?:boolean;case:AgentSituationCaseView}>(`/api/agents/${encodeURIComponent(agent.agentId)}/supervision/monitors/${encodeURIComponent(target.monitorId)}/cases/${encodeURIComponent(target.caseId)}/${operation}?${query}`,{...input as object,expectedRevision:target.revision},{signal:abort.signal,retry:false});
      if(!alive.current||scope.current!==key||abort.signal.aborted||requests.current.get(slot)!==abort)return null;
      if(result.ok!==true||result.kind!=="agent_situation_case"||result.case.caseId!==target.caseId||result.case.monitorId!==target.monitorId||!Number.isSafeInteger(result.case.revision)||result.case.revision<target.revision||operation!=="commands"&&result.accepted!==true||result.case.visible&&!accept(result.case))throw new Error("Case acknowledgement changed its target or operation");
      if(operation!=="commands")identities.current.delete(operation==="responses"?"response":"investigation");
      return publicSituationCase(result.case);
    }catch(error){if(alive.current&&scope.current===key&&!abort.signal.aborted&&requests.current.get(slot)===abort)update({error:error instanceof Error?error.message:String(error)});return null;}
    finally{if(requests.current.get(slot)===abort)requests.current.delete(slot);if(scope.current===key)update({busy:requests.current.has("write"),stopping:requests.current.has("stop")});}
  }
  useEffect(()=>{alive.current=true;identities.current.clear();return()=>{alive.current=false;for(const abort of requests.current.values())abort.abort();requests.current.clear();};},[key]);
  return {...(state.key===key?state:{key,busy:false,stopping:false,error:null}),
    investigate:(input:{question?:string;analysis?:AgentSituationImpactRequest})=>{if(!writable()||!value.visible)return Promise.resolve(null);const requestId=identity("investigation",input);return mutate("investigations",{...input,requestId},next=>next.investigation?.clientRequestId===requestId);},
    respond:(input:CaseResponseInput)=>{if(!writable()||!value.visible)return Promise.resolve(null);const requestId=identity("response",input);return mutate("responses",{...input,requestId},next=>next.response?.clientRequestId===requestId);},
    command:(command:"stop"|"dismiss"|"reopen",reason:string)=>{
      if(!reason.trim()||reason.trim().length>2000||command==="reopen"&&!value.visible)return Promise.resolve(null);
      const revision=value.revision;return mutate("commands",{command,reason:reason.trim()},next=>next.revision>revision&&(command==="reopen"?next.status==="observed":["stopping",command==="stop"?"stopped":"dismissed"].includes(next.status)),command==="stop");
    },
  };
}
export type AgentCaseActions=ReturnType<typeof useAgentCaseActions>;
