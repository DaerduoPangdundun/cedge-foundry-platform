import {useEffect,useRef,useState} from "react";
import {CAD_WALL_INVENTORY_REASONS,CAD_WALL_SITUATION_APPLICATION,CAD_WALL_SITUATION_SUBJECT,type AgentCadWallSnapshotChoice,type AgentCadWallSnapshotChoices,type AgentGoalBusinessSource,type PlatformAgentDraftRecord} from "#shared/agents";
import type {PlatformApplicationResponse,PlatformApplicationSummary,PlatformApplicationsResponse,PlatformOperationalApplicationSituationResponse} from "#shared/applications";
import {apiGet,ApiError} from "../../../shared/api";
import type {CadWallSnapshotReference} from "../../../shared/cadWallSnapshotReference";
import {runtimeAgentBindingFromDraft} from "../model/resourceBinding";

export const monitorSourceKey=(source:AgentGoalBusinessSource)=>JSON.stringify([source.applicationId,source.applicationVersion,source.objectSetId,source.bindingId??null,
  ...(source.applicationResourceId!==undefined?[source.applicationResourceId,source.applicationResourceType]:[])]);
type WallInventory=AgentCadWallSnapshotChoice['inventory'];
export type MonitorSourceOption={key:string;source:AgentGoalBusinessSource;title:string;label:string;role:"risk"|"event";projectId:string;resourceId:string;resourceType:string;wallInventory?:WallInventory};
type SourceInfo={source:AgentGoalBusinessSource;label:string;objectTypeId?:string;coverage:"complete"|"partial"|"unavailable";wallInventory?:WallInventory};
type State={key:string;choices:MonitorSourceOption[];info:SourceInfo|null;loading:boolean;inspecting:boolean;truncated:boolean;error:string|null};
const empty=(key:string):State=>({key,choices:[],info:null,loading:false,inspecting:false,truncated:false,error:null});

function sourceChoices(applications:PlatformApplicationSummary[],projectId:string,original?:AgentGoalBusinessSource):MonitorSourceOption[]{
  if(applications.some(app=>app.projectId!==projectId||app.projectBinding&&app.projectBinding.projectId!==projectId))throw new Error("Monitoring application project changed");
  const choices:MonitorSourceOption[]=[];
  for(const app of applications){
    const binding=app.projectBinding??app;
    if(app.status!=="published"||!Number.isSafeInteger(app.version)||app.version<1||!binding.resourceId||!binding.resourceType)continue;
    for(const ref of app.assetReferences){
      if(ref.kind!=="saved_object_set"||ref.operationalRole!=="risk"&&ref.operationalRole!=="event")continue;
      const source:AgentGoalBusinessSource={applicationId:app.applicationId,applicationVersion:app.version,objectSetId:ref.id,...(ref.bindingId?{bindingId:ref.bindingId}:{}),
        ...(!original||original.applicationResourceId!==undefined?{applicationResourceId:binding.resourceId,applicationResourceType:binding.resourceType}:{})};
      choices.push({key:monitorSourceKey(source),source,title:app.title,label:ref.label||ref.id,role:ref.operationalRole,projectId,resourceId:binding.resourceId,resourceType:binding.resourceType});
    }
  }
  // Ambiguous declarations require correction in the publication, not a guessed binding.
  const counts=new Map<string,number>();for(const value of choices)counts.set(value.key,(counts.get(value.key)??0)+1);
  return choices.filter(value=>counts.get(value.key)===1);
}

function wallChoices(result:AgentCadWallSnapshotChoices,projectId:string):MonitorSourceOption[]{
  if(!Array.isArray(result.items)||result.items.length>30||result.items.some(item=>item.projectId!==projectId||
    !/^[a-f0-9]{64}$/u.test(item.jobId)||!item.resourceId||!item.fileName||!Number.isFinite(Date.parse(item.finishedAt))))
    throw Error("CAD wall snapshot project or selection changed");
  return result.items.map(item=>{
    const source:AgentGoalBusinessSource={applicationId:CAD_WALL_SITUATION_APPLICATION,applicationVersion:1,
      objectSetId:item.jobId,applicationResourceId:item.resourceId,applicationResourceType:"upload-files"};
    const inventory=item.inventory;
    if(inventory&&(!['complete_within_policy','partial','unknown'].includes(inventory.coverage)||!Number.isSafeInteger(inventory.candidateCount)||inventory.candidateCount<0||
      !Array.isArray(inventory.reasons)||inventory.reasons.length>CAD_WALL_INVENTORY_REASONS.length||
      inventory.reasons.some(reason=>!CAD_WALL_INVENTORY_REASONS.includes(reason))||new Set(inventory.reasons).size!==inventory.reasons.length))
      throw Error("Invalid CAD wall snapshot coverage evidence");
    return {key:monitorSourceKey(source),source,title:item.fileName,label:item.finishedAt,role:"risk",wallInventory:inventory,
      projectId,resourceId:item.resourceId,resourceType:"upload-files"};
  });
}

/** Published metadata and one bounded source read. Business object records are never retained. */
export function useAgentMonitorSources(agent:PlatformAgentDraftRecord|null,options:{enabled:boolean;identity:string;source?:AgentGoalBusinessSource}){
  const binding=runtimeAgentBindingFromDraft(agent),enabled=options.enabled&&!!binding;
  const key=JSON.stringify([enabled,options.identity,agent?.agentId,binding?.projectId,binding?.resourceId,options.source?monitorSourceKey(options.source):null]);
  const scope=useRef(key);scope.current=key;
  const [state,setState]=useState(()=>empty(key)),requests=useRef(new Map<string,AbortController>());
  const update=(change:Partial<State>)=>setState(old=>({...old,...change,key}));
  const valid=(slot:string,abort:AbortController)=>scope.current===key&&!abort.signal.aborted&&requests.current.get(slot)===abort;
  async function readWallChoices(signal:AbortSignal,source?:AgentGoalBusinessSource){
    if(!agent||!binding)return {items:[],truncated:false};
    const query=new URLSearchParams({projectId:binding.projectId,resourceId:binding.resourceId,resourceType:binding.resourceType});
    if(source){
      query.set("jobId",source.objectSetId);
      query.set("sourceResourceId",source.applicationResourceId??"");
    }
    try{
      return await apiGet<AgentCadWallSnapshotChoices>(`/api/agents/${encodeURIComponent(agent.agentId)}/supervision/monitors/cad-wall-sources?${query}`,{signal,retry:false,dedupe:false});
    }catch(error){
      if(error instanceof ApiError&&error.status===404&&!source)return {items:[],truncated:false};
      throw error;
    }
  }
  async function inspect(option:MonitorSourceOption):Promise<SourceInfo|null>{
    if(!enabled||!binding||scope.current!==key||option.projectId!==binding.projectId)return null;
    const slot="inspect";requests.current.get(slot)?.abort();const abort=new AbortController();requests.current.set(slot,abort);update({info:null,inspecting:true,error:null});
    try{
      if(option.source.applicationId===CAD_WALL_SITUATION_APPLICATION){
        const matches=wallChoices(await readWallChoices(abort.signal,option.source),binding.projectId);
        if(!valid(slot,abort))return null;
        if(matches.length!==1||matches[0]?.key!==option.key)throw Error("The completed CAD wall snapshot is unavailable");
        const match=matches[0],wallInventory=match.wallInventory;
        const info:SourceInfo={source:structuredClone(match.source),label:match.title,objectTypeId:CAD_WALL_SITUATION_SUBJECT,
          coverage:wallInventory?.coverage==='complete_within_policy'?'complete':'partial',wallInventory};
        setState(old=>{
          const current=old.key===key?old:empty(key);
          return {...current,info,choices:current.choices.some(choice=>choice.key===match.key)?current.choices:[match,...current.choices]};
        });
        return info;
      }
      const query=new URLSearchParams({projectId:option.projectId,resourceId:option.resourceId,resourceType:option.resourceType,limitPerSource:"1"});
      const result=await apiGet<PlatformOperationalApplicationSituationResponse>(`/api/operational-apps/${encodeURIComponent(option.source.applicationId)}/situation?${query}`,{signal:abort.signal,retry:false,dedupe:false});
      if(!valid(slot,abort))return null;
      if(result.applicationId!==option.source.applicationId||result.applicationVersion!==option.source.applicationVersion||result.scope.projectId!==option.projectId||result.scope.resourceId!==option.resourceId||result.scope.resourceType!==option.resourceType||result.projection.mode!=="current")throw new Error("Monitoring source publication or scope changed");
      const rows=result.sources.filter(value=>value.objectSetId===option.source.objectSetId&&value.bindingId===option.source.bindingId);
      const row=rows[0];if(rows.length!==1||!row||row.operationalRole!==option.role)throw new Error("Monitoring requires one published risk or event binding");
      const complete=result.projection.coverage==="available"&&row.totalMode!=="lower_bound"&&row.total===row.returned&&row.returned===row.items.length&&!row.page?.nextCursor&&row.pagingStatus!=="unavailable";
      const info:SourceInfo={source:structuredClone(option.source),label:row.label,...(row.objectTypeId?{objectTypeId:row.objectTypeId}:{}),coverage:row.status!=="available"||result.projection.coverage==="unavailable"?"unavailable":complete?"complete":"partial"};
      update({info});return info;
    }catch(error){if(valid(slot,abort))update({info:null,error:error instanceof Error?error.message:String(error)});return null;}
    finally{if(requests.current.get(slot)===abort)requests.current.delete(slot);if(scope.current===key&&!abort.signal.aborted)update({inspecting:false});}
  }
  function inspectWallSnapshot(reference:CadWallSnapshotReference){
    const {projectId,resourceId,jobId}=reference;
    const source:AgentGoalBusinessSource={applicationId:CAD_WALL_SITUATION_APPLICATION,applicationVersion:1,
      objectSetId:jobId,applicationResourceId:resourceId,applicationResourceType:"upload-files"};
    return inspect({key:monitorSourceKey(source),source,projectId,resourceId,resourceType:"upload-files",title:"",label:"",role:"risk"});
  }
  async function load(){
    if(!enabled||!binding||scope.current!==key)return;
    requests.current.get("list")?.abort();requests.current.get("inspect")?.abort();const abort=new AbortController();requests.current.set("list",abort);update({choices:[],info:null,loading:true,inspecting:false,error:null});
    try{
      let applications:PlatformApplicationSummary[]=[],cadChoices:MonitorSourceOption[]=[],truncated=false;
      if(options.source){
        if(options.source.applicationId===CAD_WALL_SITUATION_APPLICATION){
          const result=await readWallChoices(abort.signal,options.source);
          if(!valid("list",abort))return;
          cadChoices=wallChoices(result,binding.projectId);
        }else{
          const result=await apiGet<PlatformApplicationResponse>(`/api/apps/${encodeURIComponent(options.source.applicationId)}?${new URLSearchParams({projectId:binding.projectId,
          ...(options.source.applicationResourceId!==undefined&&options.source.applicationResourceType!==undefined?{resourceId:options.source.applicationResourceId,resourceType:options.source.applicationResourceType}:{})})}`,{signal:abort.signal,retry:false,dedupe:false});
          if(!valid("list",abort))return;applications=result.app?[result.app]:[];
        }
      }else{
        const [result,walls]=await Promise.all([
          apiGet<PlatformApplicationsResponse>(`/api/apps?${new URLSearchParams({projectId:binding.projectId,limit:"50"})}`,{signal:abort.signal,retry:false,dedupe:false}),
          readWallChoices(abort.signal),
        ]);
        if(!valid("list",abort))return;
        applications=result.apps.slice(0,50);cadChoices=wallChoices(walls,binding.projectId);truncated=result.total>applications.length||walls.truncated;
      }
      const choices=[...cadChoices,...sourceChoices(applications,binding.projectId,options.source)];update({choices,truncated});
      if(options.source){const option=choices.find(value=>value.key===monitorSourceKey(options.source!));if(!option)throw new Error("The monitor's original published source is unavailable");await inspect(option);}
    }catch(error){if(valid("list",abort))update({choices:[],info:null,error:error instanceof Error?error.message:String(error)});}
    finally{if(requests.current.get("list")===abort)requests.current.delete("list");if(scope.current===key&&!abort.signal.aborted)update({loading:false});}
  }
  useEffect(()=>{if(enabled)void load();else setState(empty(key));return()=>{for(const abort of requests.current.values())abort.abort();requests.current.clear();};},[key]);
  return {...(state.key===key?state:empty(key)),load,inspect,inspectWallSnapshot};
}
