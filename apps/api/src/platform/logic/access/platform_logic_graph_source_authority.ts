import type {LogicFunctionDefinition,LogicFunctionRunRequest} from "#shared/logic";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {StaticLogicServiceOptions} from "../support/platform_logic_service_options.js";
import type {PlatformObjectService} from "../../../core/runtime/platform_runtime_services.js";
import {withOntologyNativeSourceReceipt,type OntologyNativeSourceReceipt} from "../../../ontology/sources/ontology_object_source_authority.js";
import {LogicResultAuthorityError} from "./platform_logic_result_authority.js";
import {readPlatformModelAccessContext,copyPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import {platformOperationAuthorityDigest as hash} from "../../operations/platform_operation_project_authority.js";
import {resolveOntologyReadMetadata} from "../../../ontology/sources/ontology_read_metadata.js";
import type {PlatformObjectFilterExpression} from "#shared/objects";
function assertNativeDatasetFilter(expression:PlatformObjectFilterExpression|undefined):void {
  if(!expression)return;
  if(expression.kind==="group"){for(const clause of expression.clauses)assertNativeDatasetFilter(clause);return;}
  if(expression.kind==="not")return assertNativeDatasetFilter(expression.clause);
  if(["link","linked_property","linked_object","time_series","spatial_track"].includes(expression.kind))throw new LogicResultAuthorityError();
}

/** Only actual query blocks and supplied Ontology inputs consume sources. Unused imports are not authority. */
export function logicGraphSourceTypes(definition:LogicFunctionDefinition,input:Record<string,unknown>):string[] {
  return [...new Set([...definition.blocks.flatMap(block=>block.objectQuery?[block.objectQuery.objectTypeId]:[]),
    ...definition.inputs.filter(parameter=>parameter.objectTypeId&&(parameter.type==="object"||parameter.type==="object_set")
      &&input[parameter.id]!=null&&input[parameter.id]!==""&&(!Array.isArray(input[parameter.id])||(input[parameter.id] as unknown[]).length>0)).map(parameter=>parameter.objectTypeId!)])].sort();
}
export async function withLogicGraphSourceAuthority<T>(options:StaticLogicServiceOptions,definition:LogicFunctionDefinition,
  request:Pick<LogicFunctionRunRequest,"input">,access:PlatformObjectSetAccessRequest|undefined,task:(receipt?:Readonly<OntologyNativeSourceReceipt>,access?:PlatformObjectSetAccessRequest,objects?:PlatformObjectService)=>Promise<T>):Promise<T> {
  const ids=logicGraphSourceTypes(definition,request.input);if(!ids.length)return task();
  for(const block of definition.blocks)assertNativeDatasetFilter(block.objectQuery?.filterExpression);
  const consumer=access&&readPlatformModelAccessContext(access);
  if(!access||!consumer||!access.projectId||!options.projects||!options.objects||!options.ontology?.readRegistry)throw new LogicResultAuthorityError();
  const principal=await consumer.resolvePrincipal(consumer.actorId,{organizationId:consumer.organizationId,spaceId:consumer.spaceId});
  if(!principal||principal.id!==consumer.actorId)throw new LogicResultAuthorityError();
  const freshAccess={...access,principal};copyPlatformModelAccessContext(access,freshAccess);
  const filters={organizationId:access.organizationId,spaceId:access.spaceId,projectId:access.projectId,actor:consumer.actorId,
    actorGroups:principal.groups??[],actorPermissions:principal.permissions??[],actorMarkingIds:principal.markingIds??[]};
  const metadataAccess={...freshAccess,resourceId:undefined,resourceType:undefined,scope:"project" as const};
  const readMetadata=()=>resolveOntologyReadMetadata(options.objects!,options.ontology!,metadataAccess,{projects:options.projects!,projectAccess:filters,objectTypeIds:ids,includeLinks:false});
  const metadata=await readMetadata(),registry=metadata.registry,types=ids.map(id=>metadata.types.get(id));
  if(types.some(type=>!type||type.projectId!==access.projectId)||ids.some(id=>!definition.ontologyBinding.objectTypeIds.includes(id)))throw new LogicResultAuthorityError();
  const before=hash(types);
  const result=await withOntologyNativeSourceReceipt({projects:options.projects,objects:options.objects},{registry,types:types.filter((type):type is NonNullable<typeof type>=>Boolean(type)),
    access:{...freshAccess,resourceId:undefined,resourceType:undefined,scope:"project"},projectAccess:filters},async(receipt,objects)=>{
    return task(receipt,freshAccess,objects);
  });
  const fresh=await readMetadata();
  if(hash(ids.map(id=>fresh.types.get(id)))!==before)throw new LogicResultAuthorityError();
  const current=await consumer.resolvePrincipal(consumer.actorId,{organizationId:consumer.organizationId,spaceId:consumer.spaceId});
  if(!current||hash(current)!==hash(principal))throw new LogicResultAuthorityError();
  return result;
}
