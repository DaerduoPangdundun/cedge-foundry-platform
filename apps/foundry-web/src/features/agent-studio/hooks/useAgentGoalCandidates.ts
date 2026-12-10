import {useEffect,useRef,useState} from "react";
import type {AgentGoalSpecialistCandidate,PlatformAgentDraftRecord,PlatformAgentListCursor,PlatformAgentListResponse} from "#shared/agents";
import {apiGet} from "../../../shared/api";
import {agentLibraryQuery} from "../model/agentStudioModel";
import {runtimeAgentBindingFromDraft} from "../model/resourceBinding";

export type GoalCandidateRow=Pick<AgentGoalSpecialistCandidate,"agentId"|"resourceId"|"name"|"description">;
type State={key:string;rows:GoalCandidateRow[];cursor:PlatformAgentListCursor|null;loading:boolean;inspecting:string[];error:string|null};
const empty=(key:string):State=>({key,rows:[],cursor:null,loading:false,inspecting:[],error:null});
/** Discovery is bounded project library access. Inspection supplies the host's actual immutable publication pin. */
export function useAgentGoalCandidates(agent:PlatformAgentDraftRecord|null,options:{enabled:boolean;identity:string}){
  const binding=runtimeAgentBindingFromDraft(agent),enabled=options.enabled&&agent?.status==="published"&&!!binding;
  const key=JSON.stringify([enabled,options.identity,agent?.agentId,binding?.projectId,binding?.resourceId]);
  const scope=useRef(key);scope.current=key;
  const [state,setState]=useState(()=>empty(key)),requests=useRef(new Map<string,AbortController>());
  const update=(change:(value:State)=>State)=>setState(old=>change(old.key===key?old:empty(key)));
  async function load(cursor?:PlatformAgentListCursor){
    if(!enabled||!binding||!agent||scope.current!==key)return;
    requests.current.get("page")?.abort();const abort=new AbortController();requests.current.set("page",abort);update(value=>({...value,loading:true,error:null}));
    try{
      const result=await apiGet<PlatformAgentListResponse>(`/api/agents?${agentLibraryQuery(binding.projectId,25,cursor)}`,{signal:abort.signal,retry:false,dedupe:false});
      if(scope.current!==key||abort.signal.aborted)return;
      if(result.items.some(value=>value.projectId!==binding.projectId))throw new Error("Agent library project changed");
      const rows=result.items.filter(value=>value.agentId!==agent.agentId&&value.status==="published"&&!!runtimeAgentBindingFromDraft(value)).map(value=>({agentId:value.agentId,resourceId:value.resourceId,name:value.name,description:value.description}));
      update(value=>({...value,rows:cursor?[...new Map([...value.rows,...rows].map(row=>[row.agentId,row])).values()]:rows,cursor:result.page.nextCursor}));
    }catch(error){if(scope.current===key&&!abort.signal.aborted)update(value=>({...value,rows:[],cursor:null,error:error instanceof Error?error.message:String(error)}));}
    finally{if(requests.current.get("page")===abort)requests.current.delete("page");if(scope.current===key&&!abort.signal.aborted)update(value=>({...value,loading:false}));}
  }
  async function inspect(row:GoalCandidateRow):Promise<AgentGoalSpecialistCandidate|null>{
    if(!enabled||!binding||!agent||scope.current!==key||row.agentId===agent.agentId)return null;
    const slot=`inspect:${row.agentId}`;requests.current.get(slot)?.abort();const abort=new AbortController();requests.current.set(slot,abort);
    update(value=>({...value,inspecting:[...new Set([...value.inspecting,row.agentId])],error:null}));
    try{
      const query=new URLSearchParams({...binding,specialistResourceId:row.resourceId});
      const {candidate}=await apiGet<{candidate:AgentGoalSpecialistCandidate}>(`/api/agents/${encodeURIComponent(agent.agentId)}/supervision/specialists/${encodeURIComponent(row.agentId)}?${query}`,{signal:abort.signal,retry:false,dedupe:false});
      if(scope.current!==key||abort.signal.aborted)return null;
      if(candidate.agentId!==row.agentId||candidate.resourceId!==row.resourceId||!candidate.publication||!Number.isSafeInteger(candidate.publication.version)||candidate.publication.version<1||!/^[a-f0-9]{64}$/u.test(candidate.publication.digest)||!Array.isArray(candidate.allowedToolNames))throw new Error("Published specialist binding changed");
      if(!candidate.compatible){update(value=>({...value,error:candidate.reason??"Specialist configuration is incompatible"}));return null;}
      const {agentId,resourceId,name,description,publication,allowedToolNames,compatible}=candidate;
      return {agentId,resourceId,name,description,publication:structuredClone(publication),allowedToolNames:[...allowedToolNames],compatible};
    }catch(error){if(scope.current===key&&!abort.signal.aborted)update(value=>({...value,error:error instanceof Error?error.message:String(error)}));return null;}
    finally{if(requests.current.get(slot)===abort)requests.current.delete(slot);if(scope.current===key&&!abort.signal.aborted)update(value=>({...value,inspecting:value.inspecting.filter(id=>id!==row.agentId)}));}
  }
  useEffect(()=>{if(enabled)void load();else setState(empty(key));return()=>{for(const abort of requests.current.values())abort.abort();requests.current.clear();};},[key]);
  const current=state.key===key?state:empty(key);
  return {...current,load,inspect,more:()=>current.cursor?load(current.cursor):Promise.resolve()};
}
