import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {LogicFunctionVersionRecord} from "#shared/logic";
import type {StaticLogicServiceOptions} from "../platform_logic.js";
import {LogicServiceError} from "../models/platform_logic_errors.js";
import {deriveOntologyCodeDependencyReadAccess} from "../../../ontology/registry/ontology_code_dependency_authority.js";
import {persistenceNamespace} from "../../../core/persistence/platform_persistence_helpers.js";
import {ontologySourceDigest} from "../../../ontology/sources/ontology_source_errors.js";
import {visibleFunctionVersions} from "../functions/platform_logic_function_branching.js";

/** Exact native immutable lookup. The RID selects a record, while the original
 * private requester and actual Function resource owner authorize its schema. */
export function createLogicCodeDependencyReader(options:StaticLogicServiceOptions){
 return async(reference:{rid:string;version:string},access:PlatformObjectSetAccessRequest):Promise<LogicFunctionVersionRecord>=>{
  const read=options.persistence?.logicDrafts?.getFunctionVersionByRid;
  if(!read||!options.projects||!access.organizationId||!access.spaceId||!reference.rid||!reference.version)throw new LogicServiceError("Native exact Function dependency owner is unavailable",503);
  const namespace=persistenceNamespace(options.storage?.namespace),tenant={organizationId:access.organizationId,spaceId:access.spaceId};
  const get=()=>read.call(options.persistence!.logicDrafts,namespace,reference.rid,reference.version,tenant);
  const record=await get(),definition=record?.definition,binding=definition?.projectBinding;
  if(!record||!definition||!binding||record.version!==reference.version||definition.version!==reference.version||definition.rid!==reference.rid||record.functionId!==definition.id||!visibleFunctionVersions([record]).length)throw new LogicServiceError("Imported immutable Function RID/version is unavailable",409);
  const lease=await deriveOntologyCodeDependencyReadAccess(access,{projectId:binding.projectId,resourceId:binding.resourceId,resourceType:binding.resourceType??"runtime-logic"},{projects:()=>options.projects});
  const current=await get();if(!current||ontologySourceDigest(current)!==ontologySourceDigest(record))throw new LogicServiceError("Immutable Function dependency changed during its read",409);
  await lease.revalidate();return structuredClone(record);
 };
}
