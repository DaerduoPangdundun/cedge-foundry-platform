import {useEffect,useRef,useState} from "react";
import type {ActionTypeRegistryResponse} from "#shared/actions";
import type {PlatformAgentDraftRecord} from "#shared/agents";
import {apiGet} from "../../../shared/api";
import {runtimeAgentBindingFromDraft} from "../model/resourceBinding";
import type {SituationActionPin} from "../model/situationWork";
type State={key:string;pins:SituationActionPin[];loading:boolean;error:string|null};
/** Uses the existing project Action registry; only public selector metadata is retained. */
export function useAgentResponseCatalog(agent:PlatformAgentDraftRecord,identity:string,enabled=true){
  const binding=runtimeAgentBindingFromDraft(agent),key=JSON.stringify([enabled,identity,agent.agentId,binding?.projectId,binding?.resourceId]),scope=useRef(key);scope.current=key;
  const [state,setState]=useState<State>({key,pins:[],loading:!!binding,error:null});
  useEffect(()=>{
    const abort=new AbortController();setState({key,pins:[],loading:enabled&&!!binding,error:null});if(!binding||!enabled)return;
    void apiGet<ActionTypeRegistryResponse>(`/api/action-types?${new URLSearchParams({projectId:binding.projectId,scope:"project"})}`,{signal:abort.signal,retry:false,dedupe:false}).then(result=>{
      if(scope.current!==key||abort.signal.aborted)return;
      if(!result.ok||result.kind!=="action_type_registry")throw new Error("The project Action registry is unavailable");
      const pins:SituationActionPin[]=[];
      for(const action of result.actionTypes){
        const projectId=action.projectId??action.projectBinding?.projectId,resourceId=action.resourceId??action.projectBinding?.resourceId,resourceType=action.resourceType??action.projectBinding?.resourceType;
        if(projectId!==binding.projectId||action.projectBinding?.projectId!==undefined&&action.projectBinding.projectId!==binding.projectId||!resourceId||!resourceType||!action.version)continue;
        pins.push({projectId,resourceId,resourceType,actionTypeId:action.id,actionTypeVersion:action.version,title:action.title,description:action.description});
      }
      const counts=new Map<string,number>();for(const pin of pins)counts.set(pin.actionTypeId,(counts.get(pin.actionTypeId)??0)+1);
      setState({key,pins:pins.filter(pin=>counts.get(pin.actionTypeId)===1),loading:false,error:null});
    }).catch(error=>{if(scope.current===key&&!abort.signal.aborted)setState({key,pins:[],loading:false,error:error instanceof Error?error.message:String(error)});});
    return()=>abort.abort();
  },[key]);
  return state.key===key?state:{key,pins:[],loading:!!binding,error:null};
}
