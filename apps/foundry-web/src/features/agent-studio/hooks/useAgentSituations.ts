import {useEffect, useRef, useState} from "react";
import type {PageEnvelope} from "#shared";
import {CAD_WALL_SITUATION_APPLICATION,type AgentCadWallInventory,type AgentCadWallReviewSource,type AgentSituationCaseView,type AgentSituationMonitor,type PlatformAgentDraftRecord} from "#shared/agents";
import {apiGet} from "../../../shared/api";
import {runtimeAgentBindingFromDraft} from "../model/resourceBinding";
import {publicSituationCase as publicCase} from "../model/situationWork";

type WallSourceStatus={inventory:AgentCadWallInventory;reviewSource?:AgentCadWallReviewSource};
type Snapshot = {key:string; monitors:AgentSituationMonitor[]; monitorId:string|null; wallSource:WallSourceStatus|null; cases:AgentSituationCaseView[]; detail:AgentSituationCaseView|null; monitorCursor:string|null; caseCursor:string|null; loading:boolean; error:string|null};
const empty = (key:string):Snapshot => ({key,monitors:[],monitorId:null,wallSource:null,cases:[],detail:null,monitorCursor:null,caseCursor:null,loading:false,error:null});
const merge = <T,>(old:T[],next:T[],id:(value:T)=>string) => [...new Map([...old,...next].map(value=>[id(value),value])).values()];

/** Reads belong to one authenticated actor/Agent resource and selected monitor. Native acknowledgements can invalidate older reads. */
export function useAgentSituations(agent:PlatformAgentDraftRecord|null, options:{enabled:boolean;identity:string}) {
  const binding=runtimeAgentBindingFromDraft(agent);
  const key=JSON.stringify([options.enabled,options.identity,agent?.agentId,binding?.projectId,binding?.resourceId]);
  const scope=useRef(key),selection=useRef<{monitor:string|null;caseId:string|null}>({monitor:null,caseId:null});
  if(scope.current!==key){scope.current=key;selection.current={monitor:null,caseId:null};}
  const [snapshot,setSnapshot]=useState(()=>empty(key));
  const requests=useRef(new Map<string,AbortController>());
  const base=options.enabled&&agent&&binding?`/api/agents/${encodeURIComponent(agent.agentId)}/supervision/monitors`:null;
  const query=new URLSearchParams(binding?{projectId:binding.projectId,resourceId:binding.resourceId,resourceType:"runtime-agent"}:{});
  const update=(change:(value:Snapshot)=>Snapshot)=>setSnapshot(old=>change(old.key===key?old:empty(key)));
  async function read<T>(slot:string,path:string,accept:(value:T)=>void,clear:()=>void){
    if(!base||scope.current!==key)return;
    requests.current.get(slot)?.abort();const abort=new AbortController();requests.current.set(slot,abort);
    update(value=>({...value,loading:true,error:null}));
    try{
      const value=await apiGet<T>(path,{signal:abort.signal,retry:false,dedupe:false});
      if(scope.current===key&&!abort.signal.aborted&&requests.current.get(slot)===abort)accept(value);
    }catch(error){
      if(scope.current===key&&!abort.signal.aborted){clear();update(value=>({...value,error:error instanceof Error?error.message:String(error)}));}
    }finally{
      if(requests.current.get(slot)===abort)requests.current.delete(slot);
      if(scope.current===key)update(value=>({...value,loading:requests.current.size>0}));
    }
  }
  function monitorPage(after?:string){
    const params=new URLSearchParams(query);params.set("limit","20");if(after)params.set("after",after);
    return read<PageEnvelope<AgentSituationMonitor>>("monitors",`${base}?${params}`,result=>{
      if(result.items.some(value=>value.agentId!==agent?.agentId||value.projectId!==binding?.projectId||value.resourceId!==binding?.resourceId))throw new Error("Situation monitor scope changed");
      update(value=>{const rows=result.items.map(item=>{const old=value.monitors.find(row=>row.monitorId===item.monitorId);return old&&old.version>item.version?old:item;});const selected=value.monitors.find(item=>item.monitorId===selection.current.monitor);return {...value,monitors:after?merge(value.monitors,rows,item=>item.monitorId):selected&&!rows.some(item=>item.monitorId===selected.monitorId)?[...rows,selected]:rows,monitorCursor:result.page.nextCursor};});
    },()=>{selection.current={monitor:null,caseId:null};requests.current.get("selectedMonitor")?.abort();requests.current.get("cases")?.abort();requests.current.get("detail")?.abort();update(value=>({...empty(key),loading:value.loading}));});
  }
  function casePage(monitorId:string,after?:string){
    const params=new URLSearchParams(query);params.set("limit","20");if(after)params.set("after",after);
    return read<PageEnvelope<AgentSituationCaseView>>("cases",`${base}/${encodeURIComponent(monitorId)}/cases?${params}`,result=>{
      if(selection.current.monitor!==monitorId)return;
      if(result.items.some(value=>value.monitorId!==monitorId))throw new Error("Situation case scope changed");
      update(value=>{const rows=result.items.map(publicCase).map(item=>{const old=value.cases.find(row=>row.caseId===item.caseId);return item.visible&&old&&(!old.visible||old.version>item.version)?old:item;});return {...value,cases:after?merge(value.cases,rows,item=>item.caseId):rows,caseCursor:result.page.nextCursor};});
    },()=>{selection.current.caseId=null;requests.current.get("detail")?.abort();update(value=>({...value,cases:[],detail:null,caseCursor:null}));});
  }
  function selectMonitor(monitorId:string,sourceApplicationId?:string){
    if(!base||scope.current!==key)return;
    requests.current.get("detail")?.abort();
    requests.current.get("selectedMonitor")?.abort();
    selection.current={monitor:monitorId,caseId:null};
    update(value=>({...value,monitorId,wallSource:null,cases:[],detail:null,caseCursor:null}));
    if(sourceApplicationId===CAD_WALL_SITUATION_APPLICATION)void monitorDetail(monitorId);
    void casePage(monitorId);
  }
  function selectCase(caseId:string,keepCurrent=false){
    const monitorId=selection.current.monitor;if(!base||!monitorId||scope.current!==key)return;
    selection.current.caseId=caseId;if(!keepCurrent)update(value=>({...value,detail:null}));
    return read<{case:AgentSituationCaseView}>("detail",`${base}/${encodeURIComponent(monitorId)}/cases/${encodeURIComponent(caseId)}?${query}`,result=>{
      if(selection.current.monitor!==monitorId||selection.current.caseId!==caseId)return;
      if(result.case.caseId!==caseId||result.case.monitorId!==monitorId)throw new Error("Situation detail scope changed");
      const detail=publicCase(result.case);update(value=>({...value,detail,cases:value.cases.map(item=>item.caseId===caseId?detail:item)}));
    },()=>update(value=>({...value,detail:null,cases:value.cases.map(item=>item.caseId===caseId?publicCase({...item,visible:false}):item)})));
  }
  function monitorDetail(monitorId:string){
    return read<{monitor:AgentSituationMonitor;cadWallInventory?:AgentCadWallInventory;cadWallReviewSource?:AgentCadWallReviewSource}>("selectedMonitor",`${base}/${encodeURIComponent(monitorId)}?${query}`,result=>{
      if(selection.current.monitor!==monitorId)return;
      const monitor=result.monitor;
      if(monitor.monitorId!==monitorId||monitor.agentId!==agent?.agentId||monitor.projectId!==binding?.projectId||monitor.resourceId!==binding?.resourceId)throw new Error("Selected monitor scope changed");
      const cadWallInventory=monitor.source.applicationId===CAD_WALL_SITUATION_APPLICATION?result.cadWallInventory??null:null;
      const source=result.cadWallReviewSource;
      const reviewSource=source&&source.projectId===monitor.projectId&&source.resourceId===monitor.source.applicationResourceId&&
        source.fileId&&/^[a-f0-9]{64}$/u.test(source.sourceSha256)?source:undefined;
      const wallSource=cadWallInventory?{inventory:cadWallInventory,reviewSource}:null;
      update(value=>{const old=value.monitors.find(row=>row.monitorId===monitorId);return {...value,wallSource,monitors:merge(value.monitors,[old&&old.version>monitor.version?old:monitor],item=>item.monitorId)};});
    },()=>{if(selection.current.monitor!==monitorId)return;selection.current={monitor:null,caseId:null};requests.current.get("cases")?.abort();requests.current.get("detail")?.abort();update(value=>({...value,monitors:value.monitors.filter(item=>item.monitorId!==monitorId),monitorId:null,wallSource:null,cases:[],detail:null,caseCursor:null}));});
  }
  async function refresh(){
    await monitorPage();if(scope.current!==key)return;
    const {monitor,caseId}=selection.current;
    if(monitor){await monitorDetail(monitor);if(scope.current!==key||selection.current.monitor!==monitor)return;await casePage(monitor);}
    if(caseId&&selection.current.monitor===monitor&&selection.current.caseId===caseId)await selectCase(caseId,true);
  }
  function acceptMonitor(monitor:AgentSituationMonitor){
    if(!base||scope.current!==key||monitor.agentId!==agent?.agentId||monitor.projectId!==binding?.projectId||monitor.resourceId!==binding?.resourceId)return;
    requests.current.get("monitors")?.abort();
    requests.current.get("selectedMonitor")?.abort();
    update(value=>{const old=value.monitors.find(row=>row.monitorId===monitor.monitorId);return {...value,
      wallSource:value.monitorId===monitor.monitorId?null:value.wallSource,
      monitors:merge([old&&old.version>monitor.version?old:monitor],value.monitors.filter(row=>row.monitorId!==monitor.monitorId),item=>item.monitorId),error:null};});
  }
  function acceptCase(next:AgentSituationCaseView){
    if(!base||scope.current!==key||next.monitorId!==selection.current.monitor||next.caseId!==selection.current.caseId)return;
    requests.current.get("cases")?.abort();requests.current.get("detail")?.abort();
    const value=publicCase(next);update(old=>{const prior=old.detail;const detail=value.visible&&prior&&prior.caseId===value.caseId&&(!prior.visible||prior.version>value.version)?prior:value;return {...old,detail,cases:old.cases.map(item=>item.caseId===detail.caseId?detail:item),error:null};});
  }
  useEffect(()=>{
    if(!base){setSnapshot(empty(key));return;}
    let disposed=false,polling=false;let timer:ReturnType<typeof setTimeout>|undefined;
    const poll=async()=>{if(disposed||polling||document.visibilityState==="hidden")return;polling=true;try{await refresh();}finally{polling=false;if(!disposed)timer=setTimeout(()=>void poll(),15000);}};
    const visible=()=>{clearTimeout(timer);if(document.visibilityState!=="hidden")void poll();};
    void poll();document.addEventListener("visibilitychange",visible);
    return()=>{disposed=true;clearTimeout(timer);document.removeEventListener("visibilitychange",visible);for(const abort of requests.current.values())abort.abort();requests.current.clear();};
  },[key]);
  const current=snapshot.key===key?snapshot:empty(key);
  return {...current,refresh,selectMonitor,selectCase,acceptMonitor,acceptCase,moreMonitors:()=>current.monitorCursor?monitorPage(current.monitorCursor):Promise.resolve(),moreCases:()=>current.monitorId&&current.caseCursor?casePage(current.monitorId,current.caseCursor):Promise.resolve()};
}
