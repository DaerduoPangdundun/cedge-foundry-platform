import {createHash} from "node:crypto";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE} from "#shared/applications";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformAuthService} from "../../identity/platform_auth.js";
import type {PlatformProjectService} from "../../projects/platform_project_contract.js";
import {copyPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import {resolvePlatformOperationProjectAuthority} from "../../operations/platform_operation_project_authority.js";
import {freeApplicationPublication} from "./free_application_publication.js";

export interface PublishedApplicationIdentity {
  organizationId:string;spaceId:string;projectId:string;applicationResourceId:string;
  version:number;artifactSha256:string;sourceTransactionId:string;
}
const fail=(message="The published application artifact is unavailable.",status=403):never=>{throw Object.assign(new Error(message),{status});};
/** Actual current publication and immutable artifact; does not mint a native/PDF grant. */
export async function readPublishedApplicationArtifact(services:{auth():PlatformAuthService|undefined;projects():PlatformProjectService|undefined},access:PlatformObjectSetAccessRequest,identity:PublishedApplicationIdentity,purpose:"read"|"use"="read"){
  if(identity.organizationId!==access.organizationId||identity.spaceId!==access.spaceId||identity.projectId!==access.projectId||!access.principal?.id)return fail();
  const app={...access,resourceId:identity.applicationResourceId,resourceType:PLATFORM_FREE_APPLICATION_RESOURCE_TYPE};copyPlatformModelAccessContext(access,app);
  const authority=await resolvePlatformOperationProjectAuthority(services,{actor:access.principal.id,organizationId:identity.organizationId,spaceId:identity.spaceId,access:app,surface:"application"},{mode:purpose==="use"?"write":"read",requireResource:true,requireActiveResource:true,resourceTypes:[PLATFORM_FREE_APPLICATION_RESOURCE_TYPE],allowedPrincipalSources:["verified_session"]});
  const value=authority.resource&&freeApplicationPublication(authority.resource);
  if(!value||value.version!==identity.version||value.artifact.sha256!==identity.artifactSha256||value.sourceTransactionId!==identity.sourceTransactionId)return fail();
  const projects=services.projects();if(!projects?.readResourceFileAtTransaction)return fail("Immutable application artifact reads are unavailable.",503);
  let cursor:string|undefined,manifest:Awaited<ReturnType<typeof projects.listResourceFiles>>["items"][number]|undefined;
  for(let pageNumber=0;pageNumber<20;pageNumber++){
    const page=await projects.listResourceFiles(identity.projectId,identity.applicationResourceId,{...authority.projectAccess,endTransactionId:value.artifact.transactionId,limit:200,...(cursor?{cursor}:{})});
    manifest=page.items.find(file=>file.fileId===value.artifact.fileId);if(manifest)break;if(!page.page.nextCursor)break;cursor=page.page.nextCursor;
  }
  if(!manifest||manifest.sha256!==value.artifact.sha256||manifest.sizeBytes>8*1024*1024||manifest.sizeBytes<1)return fail("Published artifact manifest is unavailable or oversized.",409);
  const artifact=await projects.readResourceFileAtTransaction(identity.projectId,identity.applicationResourceId,value.artifact.transactionId,value.artifact.fileId,authority.projectAccess);
  if(artifact.content.byteLength>8*1024*1024||artifact.file.sha256!==value.artifact.sha256||artifact.file.sizeBytes!==manifest.sizeBytes||artifact.file.sizeBytes!==artifact.content.byteLength||createHash("sha256").update(artifact.content).digest("hex")!==value.artifact.sha256)return fail("Published application artifact changed.",409);
  return value;
}
