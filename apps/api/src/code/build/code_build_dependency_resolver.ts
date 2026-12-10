import type {CodeRepository} from "#shared/code";
import type {LogicRegistryResponse} from "#shared/logic";
import type {PlatformRuntimeServices} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformProjectAccessOptions} from "../../platform/projects/platform_project_contract.js";
import {projectPrincipalRole} from "../../platform/projects/model/platform_project_model.js";
import {projectManageAccessElevation} from "../../platform/projects/access/platform_project_access_elevation.js";
import {deriveOntologyCodeDependencyReadAccess, ontologyCodeDependencyContracts, ontologyCodeDependencyAuthorityRevision} from "../../ontology/registry/ontology_code_dependency_authority.js";
import {resolveDataConnectionSourceResourceAuthority} from "../../data_connection/scope/source_resource_authority.js";
import {platformLogicFunctionInterfaces} from "../../platform/logic/functions/platform_logic_function_interfaces.js";
import {ontologySourceDigest as hash} from "../../ontology/sources/ontology_source_errors.js";
import {extractCodeBuildResourceImports} from "../imports/code_build_resource_imports.js";
import {FoundryCodeError} from "../core/foundry_code.js";
import type {CodeBuildAuthorityOptions,CodeBuildDependencySource, ResolveCodeBuildDependencies} from "./code_build_dependency_contract.js";
import {copyPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";

export interface CodeBuildDependencyServices {
  projects(): PlatformRuntimeServices["projects"];
  ontology(): PlatformRuntimeServices["ontology"];
  dataConnection(): PlatformRuntimeServices["dataConnection"];
  logic(): PlatformRuntimeServices["logic"];
  code(): PlatformRuntimeServices["code"];
}
const fail = (message = "Code build dependency or current requester is unavailable", status = 403): never => {
  throw new FoundryCodeError(message, status);
};
const projectOptions = (access: NonNullable<CodeBuildAuthorityOptions["access"]>): PlatformProjectAccessOptions => {
  const principal = access.principal;
  if (!principal?.id) return fail();
  return {organizationId: access.organizationId, spaceId: access.spaceId, actor: principal.id,
    actorGroups: principal.groups, actorPermissions: principal.permissions, actorMarkingIds: principal.markingIds,
    ...(principal.permissions?.includes("project.manage") ? projectManageAccessElevation(principal.id) : {})};
};

/** Native compiler dependency resolution. The source declarations select metadata;
 * the original transport capability and each real owner authorize every target. */
export function createCodeBuildDependencyResolver(services: CodeBuildDependencyServices): ResolveCodeBuildDependencies {
  return async (repo: CodeRepository, snapshot: CodeBuildDependencySource, invocation) => {
    const presented = invocation?.access,projects = services.projects();
    if (!presented || !projects || !presented.organizationId || !presented.spaceId) return fail();
    let selectedAccess=presented;
    const projectId = repo.projectBinding?.projectId ?? repo.projectId ?? repo.projectContext?.projectId;
    const resourceId = repo.projectBinding?.resourceId ?? repo.resourceId;
    if(!projectId||!resourceId)return fail();
    if(invocation?.purpose==="read"){
      // Native owner selected this repository from persisted state. Preserve
      // the original private reader/floor while its actual Project/Resource
      // owner below authorizes this address; the address is not a new grant.
      const derived=await deriveOntologyCodeDependencyReadAccess(presented,{projectId},{projects:services.projects});
      selectedAccess={...derived.access,resourceId,resourceType:"code-repository"};copyPlatformModelAccessContext(presented,selectedAccess);
    }
    const access=selectedAccess;
    if (access.projectId !== projectId || access.resourceId !== resourceId || access.resourceType !== "code-repository") return fail();
    const parsed = extractCodeBuildResourceImports(snapshot.files);
    if (parsed.diagnostics.some(diagnostic => diagnostic.severity === "error"))
      return fail(parsed.diagnostics.map(diagnostic => diagnostic.message).join("; "), 409);
    const imports = parsed.imports;
    // The current native compiler materializes value types only through the
    // selected Ontology closure. It has no standalone versioned value-type
    // import contract; never silently attest an ignored source declaration.
    if (imports?.valueTypes.length) return fail("Standalone versioned value-type imports are not supported by the native Code compiler", 409);
    const derive = (target: Parameters<typeof deriveOntologyCodeDependencyReadAccess>[1]) =>
      deriveOntologyCodeDependencyReadAccess(access, target, {projects: services.projects});
    const requester = await derive({projectId});
    const checkRequester = async () => {
      invocation.signal?.throwIfAborted();
      await requester.revalidate();
      const fresh = await derive({projectId}), options = projectOptions(fresh.access);
      const current = (await projects.getProject(projectId, options)).project;
      if (!current) return fail();
      const role = projectPrincipalRole(current, {actor: fresh.access.principal!.id, groups: fresh.access.principal!.groups ?? []});
      if (current.status !== "active" || invocation?.purpose!=="read"&&!fresh.access.principal!.permissions?.includes("project.manage") && role !== "owner" && role !== "member") return fail();
      if (!projects.getResource) return fail();
      const resource = (await projects.getResource(projectId, resourceId, options)).resource;
      if (resource.resourceType !== "code-repository" || !["active", "draft"].includes(resource.status)) return fail();
      await fresh.revalidate();
      return fresh.access;
    };
    const read = async () => {
      const currentAccess = await checkRequester();
      const ontologyOwner = services.ontology();
      if (!ontologyOwner?.registryForCodeDependencies) return fail("Native Code Ontology dependency owner is unavailable", 503);
      // This also discovers repository-owned import declarations; a missing
      // resources.json is not proof that no external declaration exists.
      const ontology = await ontologyOwner.registryForCodeDependencies({repositoryId: repo.repoId, branch: snapshot.branch,
        objectTypeRids: imports?.objectTypes.map(item => item.rid) ?? [],
        linkTypeRids: imports?.linkTypes.map(item => item.rid) ?? []}, access);
      const ontologyAuthority = ontologyCodeDependencyAuthorityRevision(ontology);
      if (!ontologyAuthority) return fail("Native Ontology dependency authority witness is unavailable", 503);
      let dataConnections: Awaited<ReturnType<NonNullable<PlatformRuntimeServices["dataConnection"]>["registry"]>> | undefined;
      const sourceRevisions: Array<[string, string]> = [];
      if (imports?.sources.length) {
        const owner = services.dataConnection();
        if (!owner?.readCodeDependencyRegistry) return fail("Native Code Source dependency owner is unavailable", 503);
        const scope = {...projectOptions(currentAccess), projectId, sourceAccessMode: "read" as const};
        dataConnections = await owner.readCodeDependencyRegistry(imports.sources.map(item => item.rid), scope);
        for (const request of imports.sources) {
          const matches = dataConnections.sources.filter(source => source.id === request.rid || source.rid === request.rid);
          if (matches.length !== 1) return fail("Imported Source is missing, hidden or ambiguous", 409);
          const source = matches[0]!, bindings = source.projectBindings ?? [];
          const targetProjects = [...new Set(bindings.map(binding => binding.projectId))];
          const targetProject = targetProjects.includes(projectId) ? projectId : targetProjects.length === 1 ? targetProjects[0] : undefined;
          if (!targetProject) return fail("Imported Source requires an unambiguous current Project binding", 409);
          const target = await derive({projectId: targetProject});
          const proof = await resolveDataConnectionSourceResourceAuthority({source, projects, projectAccess: projectOptions(target.access),
            scope: {...projectOptions(target.access), projectId: targetProject, sourceAccessMode: "read"}});
          if (!proof) return fail();
          const health:typeof source.health&{configurationWitness?:string}=source.health;
          sourceRevisions.push([source.id,hash({revision:proof.revision,status:source.status,configurationWitness:health.configurationWitness})]);
          await target.revalidate();
        }
      }
      let logic: LogicRegistryResponse | undefined;
      const querySourceRevisions: Array<[string, unknown]> = [];
      if (imports?.functions.length || imports?.functionInterfaces.length) {
        const owner = services.logic();
        if (!owner?.resolveCodeDependencyFunctionVersion) return fail("Native immutable Function dependency owner is unavailable", 503);
        const functions: LogicRegistryResponse["functions"] = [];
        for (const request of imports.functions) {
          const record=await owner.resolveCodeDependencyFunctionVersion({rid:request.rid,version:request.version!},access);
          if(record.definition.rid!==request.rid||record.version!==request.version||record.definition.version!==record.version)return fail("Imported immutable Function version is missing or ambiguous",409);
          const definition = record.definition, binding = definition.projectBinding;
          querySourceRevisions.push([request.rid,{immutableVersion:record}]);
          if (!binding) return fail("Imported Function has no native Project binding", 409);
          const target = await derive({projectId: binding.projectId, resourceId: binding.resourceId, resourceType: binding.resourceType ?? "runtime-logic"});
          if (definition.source?.kind === "code_repository") {
            const code = services.code()?.forTenant({organizationId: access.organizationId, spaceId: access.spaceId});
            if (!code || !definition.source.repositoryId || !definition.source.artifact) return fail();
            const sourceRepo = await code.repositories.getRepository(definition.source.repositoryId);
            const sourceProject = sourceRepo.projectBinding?.projectId ?? sourceRepo.projectId;
            const sourceResource = sourceRepo.projectBinding?.resourceId ?? sourceRepo.resourceId;
            if (!sourceProject || !sourceResource) return fail();
            const sourceLease = await derive({projectId: sourceProject, resourceId: sourceResource, resourceType: "code-repository"});
            const build = await code.builds.getBuild(definition.source.artifact.buildId);
            if (build.repoId !== sourceRepo.repoId || build.status !== "succeeded" || build.artifact?.sha256 !== definition.source.artifact.artifactSha256) return fail();
            querySourceRevisions.push([request.rid, {repository: sourceRepo, artifact: build.artifact, sourceCommitHash: build.sourceCommitHash}]);
            await sourceLease.revalidate();
          }
          functions.push(definition); await target.revalidate();
        }
        const functionInterfaces = platformLogicFunctionInterfaces().filter(schema => imports.functionInterfaces.some(item => item.rid === schema.rid && item.version === schema.version));
        if (functionInterfaces.length !== imports.functionInterfaces.length) return fail("Imported Function interface version is unavailable", 409);
        logic = {ok: true, version: "native-code-dependencies-v1", generatedAt: new Date().toISOString(), functions,
          functionInterfaces, evalSuites: [], gaps: [], nextActions: []};
      }
      await checkRequester();
      return {ontology, dataConnections, logic, fingerprint: hash({ontology: ontologyCodeDependencyContracts(ontology), ontologyAuthority,
        sources: sourceRevisions.sort(([a], [b]) => a.localeCompare(b)), functions: logic?.functions,
        webhooks:dataConnections?.webhooks.filter(webhook=>webhook.direction==="outbound"&&webhook.status==="ready"&&Boolean(webhook.execution))
          .map(webhook=>({id:webhook.id,name:webhook.name,sourceId:webhook.sourceId,execution:webhook.execution})),
        interfaces: logic?.functionInterfaces, querySourceRevisions})};
    };
    const first = await read();
    return {ontology: first.ontology, dataConnections: first.dataConnections, logic: first.logic,
      revalidateRequester: async () => {await checkRequester();},
      revalidate: async () => {const current = await read(); if (current.fingerprint !== first.fingerprint) return fail("Code dependency closure changed during the build", 409);}};
  };
}
