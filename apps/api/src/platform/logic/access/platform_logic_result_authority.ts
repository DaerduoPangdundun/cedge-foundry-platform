import type {LogicFunctionDefinition,LogicFunctionRunRecord} from "#shared/logic";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformLogicService,PlatformObjectService} from "../../../core/runtime/platform_runtime_services.js";
import type {PlatformLogicRunHistoryFilters} from "../../../core/runtime/services/platform_runtime_logic_service_options.js";
import {functionUsesIsolatedExecutor} from "../functions/platform_logic_function_management.js";
import {logicNativePureOutputMatches} from "../execution/platform_logic_native_output_proof.js";
import {platformOperationAuthorityDigest as hash} from "../../operations/platform_operation_project_authority.js";

export class LogicResultAuthorityError extends Error {readonly status=403;constructor(){super("The published Function or its current output authority is unavailable.");}}
const denied=():never=>{throw new LogicResultAuthorityError();};
export interface LogicNativeResultAuthority {definition:LogicFunctionDefinition|undefined;logic:Pick<PlatformLogicService,"getRun">;
  filters:PlatformLogicRunHistoryFilters;actor:string;access:PlatformObjectSetAccessRequest;objects?:Pick<PlatformObjectService,"get"|"query">}
export function logicNativeOutputUnavailableReason(definition:LogicFunctionDefinition):string|undefined {
  return nativeNodeUnavailableReason(definition,false);
}
/** Shallow eligibility only. The closed native owner must still resolve every
 * immutable dependency and attest every actual invocation. This is not a grant. */
export function logicNativeClosedNodeUnavailableReason(definition:LogicFunctionDefinition):string|undefined {
  return nativeNodeUnavailableReason(definition,true);
}
function nativeNodeUnavailableReason(definition:LogicFunctionDefinition,closed:boolean):string|undefined {
  if(!definition.execution.allowedModes.includes("read_only"))return "Function does not publish a read-only execution mode.";
  if(definition.ontologyBinding.readPolicy==="service")return "Service-scope source reads require a dedicated server-owned source credential.";
  if(definition.platformSdk)return "Platform SDK execution requires server-issued broker credentials and source receipts.";
  if(!closed&&definition.execution.scope==="project_scoped")return "Project-scoped execution requires a server-issued project runtime credential.";
  if(definition.toolBindings.length||definition.actionBindings.length)return "Function tool/Action bindings require provider-owned dependency receipts before public result delivery.";
  if(functionUsesIsolatedExecutor(definition)) {
    if(!definition.source?.artifact?.artifactSha256||!definition.source.artifact.buildId)return "Function has no immutable executable artifact.";
    if(definition.runtime?.deployment==="deployed")return "Deployed Function host has no verified pure execution protocol.";
    if(definition.ontologyBinding.objectTypeIds.length)return "Isolated source reads require broker-owned source receipts before public result delivery.";
    return undefined;
  }
  if(closed&&definition.execution.scope==="project_scoped")return "Project-scoped pure Graph sources require a dedicated native source authority.";
  for(const block of definition.blocks) {
    if(!["create_variable","condition","loop","array_to_list","create_array","query_objects",...(closed?["execute_function"]:[])].includes(block.kind))return "This executable provider has no complete immutable dependency receipt for public execution.";
    if(block.identityResolution||block.semanticSearch||block.governedMutationProposal||block.objectQuery?.ontologySql||block.objectQuery?.resultMode==="aggregation"||block.objectQuery?.searchAround)return "This source-reading block requires a provider-owned source receipt for public result delivery.";
    if(block.toolName||block.functionId&&(!closed||block.kind!=="execute_function"))return "Nested calls require exact transitive Function/tool version bindings.";
    if(closed&&block.kind==="execute_function"&&!block.functionId)return "Native child calls require an exact Function dependency.";
  }
}
export async function readPublishedLogicRunMetadata(authority:LogicNativeResultAuthority,runId:string) {
  const definition=authority.definition;if(!definition)return denied();
  const run=await authority.logic.getRun(runId,{...authority.filters,actorId:authority.actor});
  if(!run||run.actor!==authority.actor||run.functionId!==definition.id||run.functionVersion!==definition.version||run.projectId!==authority.filters.projectId
    ||run.resourceId&&run.resourceId!==authority.filters.resourceId)return denied();
  return run;
}
/** Complete native run input/block/output sources, never a cleaned DTO or a returned run-shaped claim. */
export async function authorizePublishedLogicRunOutput(authority:LogicNativeResultAuthority,runId:string):Promise<LogicFunctionRunRecord> {
  const definition=authority.definition;if(!definition||logicNativeOutputUnavailableReason(definition))return denied();
  const run=await readPublishedLogicRunMetadata(authority,runId);if(run.mode!=="read_only")return denied();
  if(!authority.filters.organizationId||!authority.filters.spaceId||!authority.filters.projectId||!authority.filters.resourceId
    ||!logicNativePureOutputMatches(run,definition,{actor:authority.actor,organizationId:authority.filters.organizationId,spaceId:authority.filters.spaceId,projectId:authority.filters.projectId,resourceId:authority.filters.resourceId}))return denied();
  for(const block of definition.blocks)if(block.objectQuery) {
    if(!authority.objects||!definition.ontologyBinding.objectTypeIds.includes(block.objectQuery.objectTypeId))return denied();
    await authority.objects.query({objectTypeId:block.objectQuery.objectTypeId,projectId:authority.filters.projectId,scope:"project",limit:1},
      {...authority.access,resourceId:undefined,resourceType:undefined,scope:"project"});
  }
  const references=new Map<string,{objectTypeId:string;objectId:string;properties:Map<string,string>}>();
  function collect(value:unknown,depth=0) {
    if(depth>40||references.size>1000)return denied();
    if(Array.isArray(value)){for(const item of value)collect(item,depth+1);return;}
    if(!value||typeof value!=="object")return;const record=value as Record<string,unknown>;
    if(typeof record.objectTypeId==="string"&&typeof record.objectId==="string") {
      const key=`${record.objectTypeId}\0${record.objectId}`,prior=references.get(key)??{objectTypeId:record.objectTypeId,objectId:record.objectId,properties:new Map<string,string>()};
      if(record.properties&&typeof record.properties==="object"&&!Array.isArray(record.properties))for(const [key,value] of Object.entries(record.properties)) {
        const digest=hash({value}),previous=prior.properties.get(key);if(previous!==undefined&&previous!==digest)return denied();prior.properties.set(key,digest);
      }
      references.set(key,prior);
    }
    for(const item of Object.values(record))collect(item,depth+1);
  }
  collect(run.input);for(const block of run.blocks)collect(block.outputPreview);collect(run.outputs);
  for(const reference of references.values()) {
    if(!authority.objects||!definition.ontologyBinding.objectTypeIds.includes(reference.objectTypeId))return denied();
    const record=await authority.objects.get(reference.objectTypeId,reference.objectId,{...authority.access,resourceId:undefined,resourceType:undefined,scope:"project"},{scope:"project"});
    if(!record||record.objectId!==reference.objectId||record.objectTypeId!==reference.objectTypeId||[...reference.properties].some(([key,digest])=>!Object.hasOwn(record.properties,key)||hash({value:record.properties[key]})!==digest))return denied();
  }
  return run;
}
