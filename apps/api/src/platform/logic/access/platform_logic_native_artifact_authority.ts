import type {LogicFunctionDefinition} from "#shared/logic";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {StaticLogicServiceOptions} from "../support/platform_logic_service_options.js";
import {readPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import {assertFunctionBuildReference} from "../execution/platform_logic_isolated_execution.js";
import {assertPureCodeBuildArtifact} from "../../../code/build/code_build_capabilities.js";
import {readCodeBuildSourceSnapshot} from "../../../code/providers/postgres_code_branch_snapshot.js";
import {LogicResultAuthorityError} from "./platform_logic_result_authority.js";
import {readVerifiedCodeBuildBundle} from "../../../code/build/code_build_artifact.js";
import {createPlatformBlobStore} from "../../../core/persistence/platform_blob_store.js";

/** Reopen the immutable Code source using its actual project resource, not Function JSON as an ACL. */
export async function authorizeLogicNativeArtifact(options:StaticLogicServiceOptions,definition:LogicFunctionDefinition,access:PlatformObjectSetAccessRequest):Promise<void> {
  if(!definition.source?.artifact)return;
  const consumer=readPlatformModelAccessContext(access),tenant={organizationId:access.organizationId,spaceId:access.spaceId};
  const code=options.code?.()?.forTenant(tenant),projectId=access.projectId,artifact=definition.source.artifact;
  const getResource=options.projects?.getResource?.bind(options.projects),repositoryId=definition.source.repositoryId;
  if(!consumer||!tenant.organizationId||!tenant.spaceId||!projectId||!code||!getResource||!repositoryId)throw new LogicResultAuthorityError();
  const fresh=await consumer.resolvePrincipal(consumer.actorId,{organizationId:tenant.organizationId,spaceId:tenant.spaceId});
  if(!fresh||fresh.id!==consumer.actorId)throw new LogicResultAuthorityError();
  const projectAccess={...tenant,actor:consumer.actorId,actorGroups:fresh.groups??[],actorPermissions:fresh.permissions??[],actorMarkingIds:fresh.markingIds??[]};
  const repo=await code.repositories.getRepository(repositoryId,{projectId,name:projectId,location:projectId,pathSegments:[]});
  const resourceId=repo.resourceId??repo.projectBinding?.resourceId;
  if(repo.status==="archived"||(repo.projectId??repo.projectBinding?.projectId??repo.projectContext?.projectId)!==projectId||!resourceId)throw new LogicResultAuthorityError();
  const resource=(await getResource(projectId,resourceId,projectAccess)).resource;
  if(!resource||resource.projectId!==projectId||resource.resourceId!==resourceId||resource.resourceType!=="code-repository"||resource.status!=="active")throw new LogicResultAuthorityError();
  const build=await code.builds.getBuild(artifact.buildId);assertFunctionBuildReference(definition,build);
  if(!build.sourceCommitHash||!build.artifact)throw new LogicResultAuthorityError();
  await readCodeBuildSourceSnapshot(code.repositories,build);
  assertPureCodeBuildArtifact(build.artifact,artifact.entrypoint);
  await readVerifiedCodeBuildBundle(build.artifact,createPlatformBlobStore(options.appRoot,options.storage));
  const current=await consumer.resolvePrincipal(consumer.actorId,{organizationId:tenant.organizationId,spaceId:tenant.spaceId});
  if(!current)throw new LogicResultAuthorityError();
  const check=(await getResource(projectId,resourceId,{...projectAccess,actorGroups:current.groups??[],actorPermissions:current.permissions??[],actorMarkingIds:current.markingIds??[]})).resource;
  if(!check||check.status!=="active"||check.resourceType!=="code-repository")throw new LogicResultAuthorityError();
}
