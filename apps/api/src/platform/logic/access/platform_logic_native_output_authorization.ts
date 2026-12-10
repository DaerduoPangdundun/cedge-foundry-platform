import type {LogicFunctionDefinition,LogicFunctionRunRecord} from "#shared/logic";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {StaticLogicServiceOptions} from "../support/platform_logic_service_options.js";
import {readPlatformModelAccessContext,copyPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import {authorizeLogicNativeArtifact} from "./platform_logic_native_artifact_authority.js";
import {authorizePublishedLogicRunOutput,LogicResultAuthorityError} from "./platform_logic_result_authority.js";
import {withLogicGraphSourceAuthority} from "./platform_logic_graph_source_authority.js";
import type {InternalLogicFunctionRunRecord} from "../execution/platform_logic_native_output_proof.js";

export async function authorizeNativeLogicOutput(options:StaticLogicServiceOptions,runId:string,definition:LogicFunctionDefinition,access:PlatformObjectSetAccessRequest,
  read:(id:string)=>Promise<LogicFunctionRunRecord|null>):Promise<LogicFunctionRunRecord> {
  async function current() {
    const consumer=readPlatformModelAccessContext(access);
    if(!consumer||!access.organizationId||!access.spaceId||!access.projectId||!options.projects?.getResource)throw new LogicResultAuthorityError();
    const principal=await consumer.resolvePrincipal(consumer.actorId,{organizationId:access.organizationId,spaceId:access.spaceId});
    if(!principal||principal.id!==consumer.actorId)throw new LogicResultAuthorityError();
    const binding=definition.projectBinding;if(!binding?.resourceId||binding.projectId!==access.projectId)throw new LogicResultAuthorityError();
    const resource=(await options.projects.getResource(access.projectId,binding.resourceId,{organizationId:access.organizationId,spaceId:access.spaceId,actor:principal.id,
      actorGroups:principal.groups??[],actorPermissions:principal.permissions??[],actorMarkingIds:principal.markingIds??[]})).resource;
    if(!resource||resource.status!=="active"||resource.resourceType!==(binding.resourceType??"runtime-logic"))throw new LogicResultAuthorityError();
    const fresh={...access,principal};copyPlatformModelAccessContext(access,fresh);return fresh;
  }
  async function sources(fresh:PlatformObjectSetAccessRequest) {
    const actor=fresh.principal?.id,stored=await read(runId);if(!actor||!stored)throw new LogicResultAuthorityError();
    return withLogicGraphSourceAuthority(options,definition,{input:stored.input},fresh,async receipt=>{
      const previous=(stored as InternalLogicFunctionRunRecord).nativeOutputAuthority?.sourceReceipt;
      if(receipt ? !previous||receipt.sourceSha256!==previous.sourceSha256||receipt.producerViewSha256!==previous.producerViewSha256
        ||receipt.organizationId!==previous.organizationId||receipt.spaceId!==previous.spaceId||receipt.projectId!==previous.projectId : previous!==undefined)throw new LogicResultAuthorityError();
      return authorizePublishedLogicRunOutput({definition,actor,access:fresh,objects:options.objects,
      filters:{organizationId:fresh.organizationId,spaceId:fresh.spaceId,projectId:fresh.projectId,resourceId:definition.projectBinding?.resourceId,resourceType:definition.projectBinding?.resourceType},
      logic:{getRun:read}},runId);
    });
  }
  let fresh=await current();await authorizeLogicNativeArtifact(options,definition,fresh);
  const run=await sources(fresh);
  // Persistence, native object and blob reads are asynchronous. Repeat actual owner/source fences after them.
  fresh=await current();await sources(fresh);await authorizeLogicNativeArtifact(options,definition,fresh);await current();
  return run;
}
