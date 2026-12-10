import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {OntologyRegistryResponse} from "#shared/ontology";
import type {PlatformObjectService} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformProjectService,PlatformProjectAccessOptions} from "../../platform/projects/platform_project_contract.js";
import {readPlatformModelAccessContext,copyPlatformModelAccessContext,capturePlatformModelAuthorityCredential,platformModelAccessHasAdditionalAuthority} from "../../platform/model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../../platform/identity/access/platform_principal_authority.js";
import {projectPrincipalOntologyResourceCapabilities} from "../../platform/projects/model/platform_project_model.js";
import {projectManageAccessElevation} from "../../platform/projects/access/platform_project_access_elevation.js";
import {authorizeOntologyObjectTypeSources} from "../sources/ontology_object_source_authority.js";
import {parseOntologyProjectDatasetDataSourceId} from "./platform_ontology_dataset_sources.js";
import {ontologyCodeDependencyUnavailable as fail} from "./ontology_code_dependencies.js";
import {ontologySourceDigest as hash} from "../sources/ontology_source_errors.js";
import {ontologyCodeReadProjection} from "./ontology_code_read_projection.js";
import type {OntologyCodeDependencySelection} from "./ontology_code_dependencies.js";

export interface OntologyCodeDependencyServices {projects():PlatformProjectService|undefined;objects():PlatformObjectService|undefined}
export interface OntologyCodeDependencyReadTarget {projectId:string;resourceId?:string;resourceType?:string;dataSourceId?:string}
const registryAuthority=new WeakMap<OntologyRegistryResponse,string>();
const registryReaders=new WeakMap<OntologyRegistryResponse,PlatformObjectSetAccessRequest>();
/** Issued only by the actual native authority closure below; transport JSON cannot create a source witness. */
export const ontologyCodeDependencyAuthorityRevision=(registry:OntologyRegistryResponse):string|undefined=>registryAuthority.get(registry);
/** Projection permissions can only come from a successful native authorization, never a supplied principal DTO. */
export function projectAuthorizedOntologyCodeRegistry(registry:OntologyRegistryResponse,selection:OntologyCodeDependencySelection):OntologyRegistryResponse {
 const access=registryReaders.get(registry),authority=registryAuthority.get(registry);if(!access||!authority)return fail();
 const projected=ontologyCodeReadProjection(registry,access,selection);
 registryAuthority.set(projected,hash({authority,projection:ontologyCodeDependencyContracts(projected)}));return projected;
}
export const ontologyCodeDependencyContracts=(registry:OntologyRegistryResponse)=>({objectTypes:registry.objectTypes,links:registry.links,dataSources:registry.dataSources,sourceMappings:registry.sourceMappings??[],queryPatterns:registry.queryPatterns,sharedProperties:registry.sharedProperties??[],groups:registry.groups??[],interfaces:registry.interfaces??[],valueTypes:registry.valueTypes??[],ontologyCodeRepositories:registry.ontologyCodeRepositories??[]});
function projectOptions(access:PlatformObjectSetAccessRequest):PlatformProjectAccessOptions {
 const principal=access.principal!;return {actor:principal.id,organizationId:access.organizationId,spaceId:access.spaceId,actorGroups:principal.groups,actorPermissions:principal.permissions,actorMarkingIds:principal.markingIds,...(principal.permissions?.includes("project.manage")?projectManageAccessElevation(principal.id!):{})};
}
/** Native primary credentials derive metadata targets through current ACLs. Existing datasourceAccess is a read receipt, never an enduring delegated grant. */
export async function deriveOntologyCodeDependencyReadAccess(access:PlatformObjectSetAccessRequest,target:OntologyCodeDependencyReadTarget,services:Pick<OntologyCodeDependencyServices,"projects">):Promise<{access:PlatformObjectSetAccessRequest;sourceRevision:string;revalidate():Promise<void>}>{
 target=structuredClone(target);
 const model=readPlatformModelAccessContext(access),projects=services.projects();
 if(!model||!projects||!target.projectId||platformModelAccessHasAdditionalAuthority(access)||!["verified_session","api_key"].includes(access.principal?.source??""))return fail();
 const original=await capturePlatformModelAuthorityCredential(access);if(!original)return fail();
 const floor=intersectPlatformPrincipal(original.principal,intersectPlatformPrincipal(model.principal,access.principal!));
 let sourceRevision:string|undefined;
 const check=async()=>{
  const captured=await capturePlatformModelAuthorityCredential(access),fresh=await model.resolvePrincipal(model.actorId,{organizationId:model.organizationId,spaceId:model.spaceId});
  if(!captured||!fresh||hash(captured.reference)!==hash(original.reference)||captured.expiresAt&&Date.parse(captured.expiresAt)<=Date.now())return fail();
  const principal=intersectPlatformPrincipal(floor,intersectPlatformPrincipal(captured.principal,intersectPlatformPrincipal(fresh,model.principal)));
  if(hash(principal)!==hash(floor))return fail("Original Code dependency reader permissions changed.");
  const derived:PlatformObjectSetAccessRequest={...access,projectId:target.projectId,resourceId:target.resourceId,resourceType:target.resourceType,mode:"read",scope:"project",principal};copyPlatformModelAccessContext(access,derived);
  const options=projectOptions(derived),project=(await projects.getProject(target.projectId,options)).project;if(!project)return fail();
  let source:unknown={projectId:target.projectId};
  if(target.resourceId){if(!projects.getResource)return fail();const resource=(await projects.getResource(target.projectId,target.resourceId,options)).resource;
   if(!resource||resource.projectId!==target.projectId||resource.status!=="active"||target.resourceType&&resource.resourceType!==target.resourceType)return fail();
   const files:Array<{fileId:string;sha256:string;sizeBytes:number;fileName:string}>=[];let transactionId:string|undefined;
   if(resource.resourceType==="dataset"){
    let cursor:string|undefined;const seen=new Set<string>();
    for(let page=0;page<100;page++){const manifest=await projects.listResourceFiles(target.projectId,target.resourceId,{...options,limit:200,...(cursor?{cursor}:{})});
     const active=manifest.kernel?.activeView?.transactionId;if(transactionId&&active!==transactionId)return fail("Code Dataset source transaction changed during manifest read.");transactionId=active;
     for(const file of manifest.items){if(file.projectId!==target.projectId||file.resourceId!==target.resourceId)return fail();files.push({fileId:file.fileId,fileName:file.fileName,sha256:file.sha256,sizeBytes:file.sizeBytes});}
     cursor=manifest.page.nextCursor??undefined;if(!cursor)break;if(seen.has(cursor)||page===99)return fail("Code Dataset source manifest exceeds its bounded native read.");seen.add(cursor);
    }
   }
   source={resource,transactionId,files:files.sort((a,b)=>a.fileId.localeCompare(b.fileId))};
  }
  const revision=hash({target,source});if(sourceRevision!==undefined&&sourceRevision!==revision)return fail("Native Code dependency source changed during the read.");sourceRevision=revision;
  const after=await capturePlatformModelAuthorityCredential(access);if(!after||hash(after.reference)!==hash(original.reference)||hash(intersectPlatformPrincipal(after.principal,floor))!==hash(floor))return fail();
  // Issued only after actual Project/Resource owner ACL checks under the original private reader.
  derived.datasourceAccess={source:"project_acl",projectIds:[target.projectId],...(target.dataSourceId?{dataSourceIds:[target.dataSourceId]}:{}),verifiedAt:new Date().toISOString()};return derived;
 };
 const derived=await check();return {access:derived,sourceRevision:sourceRevision!,revalidate:async()=>{await check();}};
}

/** Reopen current metadata visibility and physical sources through their existing native owners. */
export async function authorizeOntologyCodeDependencies(registry:OntologyRegistryResponse,access:PlatformObjectSetAccessRequest,services:OntologyCodeDependencyServices){
 const projects=services.projects();if(!projects||!access.projectId)return fail();
 const leases:Array<{sourceRevision:string;revalidate():Promise<void>}>=[];
 const metadataChecks:Array<()=>Promise<void>>=[],sourceChecks:Array<()=>Promise<void>>=[];
 const nativeRevisions=new Map<string,string>();
 const root=await deriveOntologyCodeDependencyReadAccess(access,{projectId:access.projectId},services);leases.push(root);
 for(const [kind,definitions] of [["object_type",registry.objectTypes],["link_type",registry.links],["interface",registry.interfaces??[]]] as const)for(const definition of definitions){
  const targetProject=definition.projectId??definition.projectBinding?.projectId??access.projectId,lease=await deriveOntologyCodeDependencyReadAccess(access,{projectId:targetProject},services);leases.push(lease);
  const check=async()=>{const options=projectOptions(lease.access);let project=(await projects.getProject(targetProject,options)).project;if(!project)return fail();
   if(projects.hydrateOntologyResourceAccess)project=await projects.hydrateOntologyResourceAccess(project,[{resourceKind:kind,resourceId:definition.id}],options);
   if(!projectPrincipalOntologyResourceCapabilities(project,{actor:lease.access.principal!.id,groups:lease.access.principal!.groups},{resourceKind:kind,resourceId:definition.id}).has("view"))return fail();};
  await check();metadataChecks.push(check);
 }
 for(const type of registry.objectTypes){const projectId=type.projectId??type.projectBinding?.projectId??access.projectId,lease=await deriveOntologyCodeDependencyReadAccess(access,{projectId},services);leases.push(lease);const check=async()=>{const revision=await authorizeOntologyObjectTypeSources(projects,type,lease.access,projectOptions(lease.access),services.objects());if(revision!==undefined){const key=hash({projectId,type:type.rid??type.id}),before=nativeRevisions.get(key);if(before!==undefined&&before!==revision)return fail("Native Code dependency installation changed during the read.");nativeRevisions.set(key,revision);}};await check();sourceChecks.push(check);}
 for(const source of registry.dataSources){const binding=parseOntologyProjectDatasetDataSourceId(source.id);if(binding)leases.push(await deriveOntologyCodeDependencyReadAccess(access,{projectId:binding.projectId,resourceId:binding.resourceId,resourceType:"dataset",dataSourceId:source.id},services));}
 for(const definition of Object.values(ontologyCodeDependencyContracts(registry)).flat()){
  const bound=definition as {projectId?:string;resourceId?:string;resourceType?:string;projectBinding?:{projectId:string;resourceId?:string;resourceType?:string};visibility?:string};
  const projectId=bound.projectId??bound.projectBinding?.projectId,resourceId=bound.resourceId??bound.projectBinding?.resourceId;
  if(projectId)leases.push(await deriveOntologyCodeDependencyReadAccess(access,{projectId,resourceId,resourceType:bound.resourceType??bound.projectBinding?.resourceType},services));
 }
 for(const lease of leases)await lease.revalidate();for(const check of sourceChecks)await check();for(const check of metadataChecks)await check();await root.revalidate();
 registryReaders.set(registry,root.access);
 registryAuthority.set(registry,hash({sources:[...new Set(leases.map(lease=>lease.sourceRevision))].sort(),native:[...nativeRevisions].sort(([a],[b])=>a.localeCompare(b)),contracts:ontologyCodeDependencyContracts(registry),reader:root.access.principal}));return root.access.principal!;
}
