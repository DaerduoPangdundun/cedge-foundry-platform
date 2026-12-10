import {createHash} from "node:crypto";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE,type PlatformApplicationLaunchResponse} from "#shared/applications";
import type {ApplicationResultShareLease,ApplicationResultShareScope} from "../../../core/persistence/platform_application_result_share_persistence.js";
import type {FreeApplicationContext} from "../runtime/free_application_context.js";
import type {PlatformProjectAccessOptions} from "../../projects/platform_project_contract.js";
import {projectManageAccessElevation} from "../../projects/access/platform_project_access_elevation.js";
import {assertProjectLifecycleOperation} from "../../projects/lifecycle/platform_project_lifecycle.js";
import {freeApplicationPublication,resolveFreeApplicationBridge} from "../publication/free_application_publication.js";
import {HttpRouteError} from "../../../http/route_helpers.js";

export const FREE_APPLICATION_SHARE_CAPABILITY="free-application-runtime";
// Public links delegate bounded analysis, never arbitrary write/Action tools.
export const FREE_APPLICATION_PUBLIC_TOOLS=new Set(["agent.cad","agent.inspect_drawing_document","agent.calculate_price","agent.plan_readonly_task",
  "agent.georeference_drawing","agent.ocr_drawing_page"]);
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==="object"
  ?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)])):value;
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
export const unavailablePublicApplication=()=>new HttpRouteError("The shared application is unavailable, expired or revoked.",404);

export async function loadFreeApplicationShareAuthority(context:FreeApplicationContext,scope:ApplicationResultShareScope,lease?:ApplicationResultShareLease,includeArtifact=true){
  const {auth,projects,agents}=context;
  if(!auth?.resolveObjectSecurityPrincipal||!projects?.getResource)throw unavailablePublicApplication();
  const principal=await auth.resolveObjectSecurityPrincipal(scope.actor,{organizationId:scope.organizationId,spaceId:scope.spaceId});
  if(!principal||principal.id!==scope.actor)throw unavailablePublicApplication();
  const access:PlatformProjectAccessOptions={organizationId:scope.organizationId,spaceId:scope.spaceId,actor:scope.actor,
    actorGroups:principal.groups,actorPermissions:principal.permissions,actorMarkingIds:principal.markingIds,
    ...((principal.permissions??[]).includes("project.manage")?projectManageAccessElevation(scope.actor):{})};
  const project=(await projects.getProject(scope.projectId,access)).project;
  if(!project)throw unavailablePublicApplication();assertProjectLifecycleOperation(project,"read");
  const resource=(await projects.getResource(scope.projectId,scope.applicationResourceId,access)).resource;
  const publication=resource&&freeApplicationPublication(resource);
  if(!resource||resource.status!=="active"||resource.resourceType!==PLATFORM_FREE_APPLICATION_RESOURCE_TYPE||!publication)throw unavailablePublicApplication();
  const bridge=await resolveFreeApplicationBridge({projects,agents,projectId:scope.projectId,bridge:publication.bridge,access});
  if(bridge.tools.some(tool=>!FREE_APPLICATION_PUBLIC_TOOLS.has(tool))
    ||["governedActions","readonlyFunctions"].some(key=>Array.isArray(bridge.publicConfiguration?.[key])&&(bridge.publicConfiguration![key] as unknown[]).length>0))
    throw new HttpRouteError("This application uses capabilities that are not enabled for anonymous application links.",422);
  const authority={applicationVersion:publication.version,artifactSha256:publication.artifact.sha256,
    policySha256:hash({bridge,slug:publication.slug})};
  if(lease&&(lease.capability!==FREE_APPLICATION_SHARE_CAPABILITY||hash(lease.authority)!==hash(authority)))throw unavailablePublicApplication();
  if(!projects.readResourceFileAtTransaction)throw unavailablePublicApplication();
  const stored=includeArtifact?await projects.readResourceFileAtTransaction(scope.projectId,scope.applicationResourceId,publication.artifact.transactionId,publication.artifact.fileId,access):null;
  if(stored&&(stored.file.sha256!==publication.artifact.sha256||createHash("sha256").update(stored.content).digest("hex")!==publication.artifact.sha256
    ||stored.content.length>8*1024*1024))throw unavailablePublicApplication();
  const launch:PlatformApplicationLaunchResponse={ok:true,kind:"platform_application_launch",generatedAt:new Date().toISOString(),
    application:{slug:publication.slug,title:publication.title,description:publication.description,experience:"react",maturity:publication.maturity,
      publicationStatus:"published",availability:"available",launchPath:`/apps/${publication.slug}`},
    binding:{applicationId:`free:${resource.resourceId}`,applicationVersion:publication.version,producer:"free-application",producerAppId:resource.resourceId,
      projectId:scope.projectId,resourceId:resource.resourceId,resourceType:PLATFORM_FREE_APPLICATION_RESOURCE_TYPE},
    artifact:{...publication.artifact,loadPath:`/api/free-apps/${encodeURIComponent(resource.resourceId)}/artifact?${new URLSearchParams({projectId:scope.projectId,version:String(publication.version)})}`},
    bridge:{...bridge,toolConfigurations:{},uploadResourceId:undefined,
      publicConfiguration:{...bridge.publicConfiguration,sharedApplication:true}},provenance:{source:"platform.application-directory"}};
  return {principal,access,resource,publication,bridge,authority,launch,html:stored?.content.toString("utf8")??""};
}
