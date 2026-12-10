import {isDeepStrictEqual} from "node:util";
import type {CodeBuildArtifact,CodeBuildRecord,CodeBuildResourceImport,CodeBuildResourceImports,CodeRepository} from "#shared/code";
import type {PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import {projectManageAccessElevation} from "../../platform/projects/access/platform_project_access_elevation.js";
import {deriveOntologyCodeDependencyReadAccess} from "../../ontology/registry/ontology_code_dependency_authority.js";
import {FoundryCodeError} from "../core/foundry_code_model.js";
import {resolveCodeBuildOntologyImports} from "../imports/code_build_ontology_imports.js";
import {resolveCodeBuildQueryImports} from "../imports/code_build_query_imports.js";
import {resolveCodeBuildSourceImports} from "../imports/code_build_source_imports.js";
import type {CodeBuildAuthorityOptions,CodeBuildDependencySource,ResolveCodeBuildDependencies} from "./code_build_dependency_contract.js";
import type {CodeBuildBundleV1} from "./code_build_artifact.js";

const denied=(message="Current native Code dependency metadata is unavailable"):never=>{throw new FoundryCodeError(message,409);};
function selection(build:CodeBuildRecord,artifact:CodeBuildArtifact):{imports:CodeBuildResourceImports;source:CodeBuildDependencySource}{
 const declared=artifact.resourceImports,imports:CodeBuildResourceImports={formatVersion:1,objectTypes:[...(declared?.objectTypes??[])],linkTypes:[...(declared?.linkTypes??[])],sources:[...(declared?.sources??[])],functions:[...(declared?.functions??[])],valueTypes:[...(declared?.valueTypes??[])],functionInterfaces:[...(declared?.functionInterfaces??[])]};
 const add=(target:CodeBuildResourceImport[],rid:string,version?:string)=>{if(!rid||typeof rid!=="string")return denied("Historical Code dependency reference is incomplete");if(!target.some(item=>item.rid===rid&&item.version===version))target.push({rid,...(version?{version}:{})});};
 // These are real persisted native artifact hints, never caller selections.
 // Legacy repository imports must not disappear merely because their old
 // resources.json omitted an explicit import declaration.
 for(const type of artifact.ontologyImports?.objectTypes??[])add(imports.objectTypes,type.rid);
 for(const link of artifact.ontologyImports?.linkTypes??[])add(imports.linkTypes,link.rid);
 for(const item of artifact.ontologyImports?.interfaces??[])add(imports.objectTypes,item.rid);
 for(const query of artifact.queryImports?.queries??[])add(imports.functions,query.rid,query.version);
 for(const item of artifact.sourceImports?.sources??[])add(imports.sources,item.rid??item.sourceId);
 const content=JSON.stringify({version:1,...Object.fromEntries(Object.entries(imports).filter(([key])=>key!=="formatVersion"))});
 return{imports,source:{branch:build.branch,files:[{repoId:build.repoId,path:"resources.json",language:"json",content,size:Buffer.byteLength(content),modifiedAt:build.completedAt}]}};
}
const hasReferences=(value:CodeBuildResourceImports)=>Object.entries(value).some(([key,items])=>key!=="formatVersion"&&Array.isArray(items)&&items.length>0);

/** Sensitive native read owner. The requester is this read's actual private
 * caller, not the build creator. Reopening an old artifact never mints a new
 * producer receipt or reruns its computation. */
export async function openCodeRepositoryRead(repository:CodeRepository,projects:PlatformProjectService|undefined,authority:CodeBuildAuthorityOptions){
 const access=authority.access,projectId=repository.projectBinding?.projectId??repository.projectId??repository.projectContext?.projectId,resourceId=repository.projectBinding?.resourceId??repository.resourceId;
 if(!access||!projects?.getResource||!projectId||!resourceId||repository.status==="archived")return denied("Native Code read requires its actual current repository reader");
 const codeScope=await deriveOntologyCodeDependencyReadAccess(access,{projectId},{projects:()=>projects});
 const authorizeCode=async()=>{
  authority.signal?.throwIfAborted();await codeScope.revalidate();const principal=codeScope.access.principal!;
  const resource=(await projects.getResource!(projectId,resourceId,{organizationId:access.organizationId,spaceId:access.spaceId,actor:principal.id,actorGroups:principal.groups,actorPermissions:principal.permissions,actorMarkingIds:principal.markingIds,...(principal.permissions?.includes("project.manage")?projectManageAccessElevation(principal.id!):{})})).resource;
  if(resource.resourceType!=="code-repository"||!["active","draft"].includes(resource.status))return denied();await codeScope.revalidate();
 };
 await authorizeCode();
 return authorizeCode;
}
export async function openCodeBuildArtifactRead(options:{build:CodeBuildRecord;repository:CodeRepository;projects?:PlatformProjectService;authority:CodeBuildAuthorityOptions;resolveDependencies?:ResolveCodeBuildDependencies;readBundle():Promise<CodeBuildBundleV1>;currentBuild():Promise<CodeBuildRecord>}){
 const {build,repository,authority,projects}=options,authorizeCode=await openCodeRepositoryRead(repository,projects,authority);
 if(!build.artifact)return denied("Historical build has no verifiable artifact; rerun checks to read sensitive diagnostics under current authority");
 const expected=selection(build,build.artifact);
 if(!options.resolveDependencies&&hasReferences(expected.imports))return denied("Native sensitive Code dependency read owner is unavailable");
 const lease=await options.resolveDependencies?.(repository,expected.source,{...authority,purpose:"read"});
 let bundle:CodeBuildBundleV1;try{bundle=await options.readBundle();}catch{return denied("Native Code artifact EOF/SHA/manifest validation failed");}
 if(bundle.repoId!==build.repoId||bundle.branch!==build.branch||!isDeepStrictEqual(bundle.resourceImports??null,build.artifact.resourceImports??null))return denied("Native Code artifact declaration differs from its persisted build");
 const query=resolveCodeBuildQueryImports(expected.imports,lease?.logic),ontology=resolveCodeBuildOntologyImports(build.repoId,build.branch,expected.imports,lease?.ontology,query.imports),sources=resolveCodeBuildSourceImports(expected.imports,lease?.dataConnections);
 if([...query.diagnostics,...ontology.diagnostics,...sources.diagnostics].some(item=>item.severity==="error")
  ||!isDeepStrictEqual(query.imports??null,build.artifact.queryImports??null)||!isDeepStrictEqual(ontology.imports??null,build.artifact.ontologyImports??null)||!isDeepStrictEqual(sources.imports??null,build.artifact.sourceImports??null))return denied("Stored compiler metadata is not the current reader's native projection; rebuild under current authority");
 for(const expectedFile of ontology.files){const actual=bundle.files.find(file=>file.path===expectedFile.path);if(!actual||actual.content!==expectedFile.content||actual.sourceSha256!==expectedFile.sourceSha256)return denied("Stored generated IDL is not the current native compiler projection");}
 const retained=structuredClone(build);
 const revalidate=async()=>{await lease?.revalidate();if(!isDeepStrictEqual(await options.currentBuild(),retained))return denied("Native Code build changed during its read");await authorizeCode();await lease?.revalidateRequester?.();authority.signal?.throwIfAborted();};
 await revalidate();return{build:retained,revalidate};
}
