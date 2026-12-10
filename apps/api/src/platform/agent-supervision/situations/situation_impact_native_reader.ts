import type {AgentGoalScope,AgentSituationImpactAnalysis,AgentSituationImpactSnapshot,AgentSituationSubject} from "#shared/agents";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import {operationalApplicationProjectObjectAccess} from "../../applications/operational/platform_operational_application_access.js";
import {copyPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import {agentPublicationDigest as digest} from "../../agents/platform_agent_contract.js";
import {IMPACT_READ_TOOLS,impactObjectKey,impactLinkKey,type SituationImpactReadPort} from "./situation_impact_contracts.js";
import {impactAnalysisSchema,impactFail} from "../goals/supervisor_impact_schema.js";
import type {PlatformOperationRegistry} from "../../operations/platform_operation_registry.js";
import type {PlatformToolService} from "../../../core/runtime/platform_runtime_services.js";
import type {ToolResultRecord} from "#shared";
import type {PlatformOperationResult} from "#shared/platform-operations";
import {authorizeOperationToolResult} from "../../operations/platform_operation_tool_adapter.js";

type RecordValue={objectTypeId:string;objectId:string;properties:Record<string,unknown>};
const isObject=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const isRecord=(v:unknown,o:AgentSituationSubject):v is RecordValue=>isObject(v)&&v.objectTypeId===o.objectTypeId&&v.objectId===o.objectId&&isObject(v.properties);
async function boundedMap<T,R>(items:T[],fn:(value:T)=>Promise<R>):Promise<R[]>{
  const result:R[]=[];for(let i=0;i<items.length;i+=4)result.push(...await Promise.all(items.slice(i,i+4).map(fn)));return result;
}
/** The same native published Ontology/source-authority implementation used by public transports. */
export function createSituationImpactReadPort(services:{tools():Pick<PlatformToolService,"operations"|"getResult">|undefined}):SituationImpactReadPort {
  const port:SituationImpactReadPort={snapshot:async(scope:AgentGoalScope,value:AgentSituationImpactAnalysis,original:PlatformObjectSetAccessRequest)=>{
    const analysis=impactAnalysisSchema.parse(value),access=operationalApplicationProjectObjectAccess(original,scope.projectId);
    if(!access||access.principal?.id!==scope.actor||access.organizationId!==scope.organizationId||access.spaceId!==scope.spaceId)impactFail("Impact evidence needs current original project authority",403);
    copyPlatformModelAccessContext(original,access);
    const registry=services.tools()?.operations;if(!registry)impactFail("Native published impact operations are unavailable",503);
    const checks:Array<()=>Promise<void>>=[];
    async function read(name:typeof IMPACT_READ_TOOLS[number],input:Record<string,unknown>){
      const definition=registry!.describe(name);
      if(definition?.owner.kind!=="platform"||definition.owner.id!=="ontology"||definition.effect!=="read"||definition.scope!=="project")impactFail("Impact witness requires the native published Ontology owner",503);
      const result=await registry!.invoke(name,input,access!,{surface:"agent"});
      if(!result.ok)impactFail("Current published impact Object/source access is unavailable",403);
      const data=result.data as {authorityFingerprint:string;value:unknown};
      if(!data||typeof data.authorityFingerprint!=="string")impactFail("Native impact source authority is unavailable",409);
      checks.push(async()=>{await registry!.authorizeResult(name,input,result,access!);});return data;
    }
    const objects=new Map<string,AgentSituationSubject>([[impactObjectKey(analysis.subject),analysis.subject]]),edges=new Map<string,AgentSituationImpactSnapshot["links"][number]>();
    for(const row of analysis.affected){let source=analysis.subject;for(const step of row.path){objects.set(impactObjectKey(step.target),step.target);
      const edge={source,linkTypeId:step.linkTypeId,direction:step.direction,target:step.target,present:false,digest:"",valueDigest:""};edges.set(impactLinkKey(edge),edge);source=step.target;}}
    const records=new Map<string,RecordValue>();
    const observed=await boundedMap([...objects.values()],async object=>{
      const result=await read(IMPACT_READ_TOOLS[0],{...object});if(!isRecord(result.value,object))impactFail("A referenced impact Object is unavailable",403);
      const record=result.value as RecordValue;records.set(impactObjectKey(object),record);
      return {object:structuredClone(object),digest:digest(record),valueDigest:digest(record),propertyIds:Object.keys(record.properties).sort()};
    });
    const links=await boundedMap([...edges.values()],async edge=>{
      const result=await read(IMPACT_READ_TOOLS[1],{...edge.source,linkTypeId:edge.linkTypeId,direction:edge.direction,limit:100}),v=result.value;
      if(!isObject(v)||!isRecord(v.source,edge.source)||v.linkTypeId!==edge.linkTypeId||v.direction!==edge.direction||!Array.isArray(v.items)||v.items.length>100)impactFail("Published impact relationship is unavailable",409);
      const target=(v as {items:unknown[]}).items.find(item=>isRecord(item,edge.target));
      if(digest(v.source)!==digest(records.get(impactObjectKey(edge.source)))||target&&digest(target)!==digest(records.get(impactObjectKey(edge.target))))impactFail("Impact Objects changed during their dependency read",409);
      const value={source:v.source,linkTypeId:edge.linkTypeId,direction:edge.direction,target:target??null};
      return {...edge,present:!!target,digest:digest(value),valueDigest:digest(value)};
    });
    // Revalidate every saved native operation after the whole bounded graph read.
    await boundedMap(checks,check=>check());
    return {objects:observed.sort((a,b)=>impactObjectKey(a.object).localeCompare(impactObjectKey(b.object))),links:links.sort((a,b)=>impactLinkKey(a).localeCompare(impactLinkKey(b)))};
  },qualify:async(scope,analysis,original,receipts,snapshot)=>{
    const tools=services.tools(),access=operationalApplicationProjectObjectAccess(original,scope.projectId);
    if(!tools?.operations||!access||access.principal?.id!==scope.actor||access.organizationId!==scope.organizationId||access.spaceId!==scope.spaceId||receipts.length>128)impactFail("Impact Run evidence or original source authority is unavailable",403);
    copyPlatformModelAccessContext(original,access);
    const nodes=new Map<string,{value:RecordValue;record:ToolResultRecord}>(),queries=new Map<string,{value:{source:RecordValue;linkTypeId:string;direction:string;items:unknown[]};record:ToolResultRecord}>();
    const records=new Map<string,ToolResultRecord>(),objects=new Map<string,{object:AgentSituationSubject;propertyIds:Set<string>}>();
    const remember=(value:RecordValue,record:ToolResultRecord)=>{const key=impactObjectKey(value),old=objects.get(key)??{object:{objectTypeId:value.objectTypeId,objectId:value.objectId},propertyIds:new Set<string>()};
      for(const propertyId of Object.keys(value.properties))old.propertyIds.add(propertyId);objects.set(key,old);nodes.set(key,{value,record});
      if(objects.size>128||old.propertyIds.size>256)impactFail("Impact exploratory read footprint exceeds its bounded witness");};
    const queryKey=(source:AgentSituationSubject,linkTypeId:string,direction:string)=>JSON.stringify([source.objectTypeId,source.objectId,linkTypeId,direction]);
    // Preserve this Run's chronological read order; later reads supersede the same Object/query.
    for(const receipt of receipts){
      if(!IMPACT_READ_TOOLS.includes(receipt.name as typeof IMPACT_READ_TOOLS[number])||!receipt.resultId||!receipt.resultSha256)impactFail("Impact native reads need their durable own-Run result references");
      const record=await tools!.getResult(receipt.resultId!,{organizationId:scope.organizationId,spaceId:scope.spaceId,projectId:scope.projectId});
      const result=record?.result as PlatformOperationResult|undefined;
      if(!record||record.resultId!==receipt.resultId||record.sha256!==receipt.resultSha256||record.projectId!==scope.projectId||record.tool.name!==receipt.name||record.toolCall.name!==receipt.name||record.toolCall.permission!=="read"
        ||!result?.ok||result.kind!=="platform_operation_result"||result.operation.apiName!==receipt.name||result.operation.owner.kind!=="platform"||result.operation.owner.id!=="ontology")impactFail("Impact receipt is not this Run's exact native published read result");
      records.set(record!.resultId,record!);const data=result!.data as {value:unknown},v=data.value;
      if(receipt.name===IMPACT_READ_TOOLS[0]){
        if(!isObject(v)||typeof v.objectTypeId!=="string"||typeof v.objectId!=="string"||!isRecord(v,{objectTypeId:v.objectTypeId,objectId:v.objectId}))impactFail("Impact Object read has no typed native record");
        remember(v as RecordValue,record!);
      }else{
        if(!isObject(v)||!isObject(v.source)||typeof v.source.objectTypeId!=="string"||typeof v.source.objectId!=="string"||!isRecord(v.source,{objectTypeId:v.source.objectTypeId,objectId:v.source.objectId})
          ||typeof v.linkTypeId!=="string"||!["incoming","outgoing"].includes(String(v.direction))||!Array.isArray(v.items)||v.items.length>100)impactFail("Impact traversal has no exact typed source/result page");
        const row=v as {source:RecordValue;linkTypeId:string;direction:string;items:unknown[]};
        queries.set(queryKey(row.source,row.linkTypeId,row.direction),{value:row,record:record!});remember(row.source,record!);
        for(const item of row.items){if(!isObject(item)||typeof item.objectTypeId!=="string"||typeof item.objectId!=="string"||!isRecord(item,{objectTypeId:item.objectTypeId,objectId:item.objectId}))impactFail("Impact traversal returned an untyped Object");remember(item as RecordValue,record!);}
      }
    }
    for(const observation of analysis.observations){const observed=nodes.get(impactObjectKey(observation.object));
      if(!observed||!Object.hasOwn(observed.value.properties,observation.propertyId)||digest(observed.value.properties[observation.propertyId])!==digest(observation.value))impactFail("A claimed impact property value was not returned by its own current native read");}
    for(const object of snapshot.objects){const observed=nodes.get(impactObjectKey(object.object));if(!observed||digest(observed.value)!==object.valueDigest)impactFail("The impact Agent did not read this exact current Object value");}
    for(const edge of snapshot.links){const observed=queries.get(queryKey(edge.source,edge.linkTypeId,edge.direction)),target=observed?.value.items.find(item=>isRecord(item,edge.target));
      if(!observed||!target||digest({source:observed.value.source,linkTypeId:edge.linkTypeId,direction:edge.direction,target})!==edge.valueDigest)impactFail("The impact Agent did not read this exact current dependency edge");}
    const executionAccess={...access!,resourceId:scope.resourceId,resourceType:"runtime-agent"};copyPlatformModelAccessContext(original,executionAccess);
    for(const record of records.values()){const result=record.result as PlatformOperationResult;if(result.execution.resourceId!==scope.resourceId||result.execution.resourceType!=="runtime-agent")impactFail("Impact read belongs to a different execution resource");}
    // All exploratory reads remain part of the private history, including Objects omitted from the final report.
    await boundedMap([...records.values()],record=>authorizeOperationToolResult(tools!.operations,record,executionAccess,{surface:"agent"}));
    const readAccess={objects:[...objects.values()].map(row=>({object:row.object,propertyIds:[...row.propertyIds].sort()})).sort((a,b)=>impactObjectKey(a.object).localeCompare(impactObjectKey(b.object))),
      queries:[...queries.values()].map(({value})=>({source:{objectTypeId:value.source.objectTypeId,objectId:value.source.objectId},linkTypeId:value.linkTypeId,direction:value.direction as "outgoing"|"incoming"}))};
    if(!await port.readable(scope,readAccess,original))impactFail("Impact exploratory evidence is no longer readable",403);
    return {readReceipts:[...records.values()].map(record=>({name:record.tool.name,resultId:record.resultId,sha256:record.sha256})),readAccess};
  },readable:async(scope,footprint,original)=>{
    const access=operationalApplicationProjectObjectAccess(original,scope.projectId),registry=services.tools()?.operations;
    if(!registry||!access||access.principal?.id!==scope.actor||access.organizationId!==scope.organizationId||access.spaceId!==scope.spaceId||footprint.objects.length>128||footprint.queries.length>128)return false;
    copyPlatformModelAccessContext(original,access);const checks:Array<()=>Promise<void>>=[];
    try{
      async function read(name:typeof IMPACT_READ_TOOLS[number],input:Record<string,unknown>){
        const definition=registry!.describe(name);if(definition?.owner.kind!=="platform"||definition.owner.id!=="ontology"||definition.effect!=="read"||definition.scope!=="project")impactFail("Native impact operation is unavailable",503);
        const result=await registry!.invoke(name,input,access!,{surface:"agent"});if(!result.ok)impactFail("Impact read access is unavailable",403);
        checks.push(async()=>{await registry!.authorizeResult(name,input,result,access!);});return (result.data as {value:unknown}).value;
      }
      const visible=await boundedMap(footprint.objects,async row=>{const value=await read(IMPACT_READ_TOOLS[0],{...row.object});
        return isRecord(value,row.object)&&row.propertyIds.every(key=>Object.hasOwn(value.properties,key));});
      if(visible.some(ok=>!ok))return false;
      await boundedMap(footprint.queries,async row=>{const value=await read(IMPACT_READ_TOOLS[1],{...row.source,linkTypeId:row.linkTypeId,direction:row.direction,limit:1});
        if(!isObject(value)||!isRecord(value.source,row.source)||value.linkTypeId!==row.linkTypeId||value.direction!==row.direction||!Array.isArray(value.items))impactFail("Published impact relationship is no longer readable",403);});
      await boundedMap(checks,check=>check());return true;
    }catch{return false;}
  }};return port;
}
