import assert from "node:assert/strict";
import test from "node:test";
import {
  checkObjectServiceBoundary,
  hasObjectTypeSecurityDraftSerialization,
  publicObjectQueryExposesSecurityPlan
} from "./object_service_checks.mjs";

test("Object Index online reads require the lightweight projection-head proof path", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/objects/platform_object_index_dataset_kernel_read.ts",
    "class PlatformObjectIndex { queryIndexedObjects() {} }",
    errors
  );
  assert(errors.some((error) => error.includes("datasetKernelProjectionHeads?.getLatest")));
  assert(errors.some((error) => error.includes("readPlatformDatasetKernelActiveView")));
});

test("persisted Object Service online reads cannot scan canonical source records", () => {
  for (const unsafeRead of [
    "const authorizedSourceRecords = async () => securePlatformObjectRecords(await index.records(access));",
    "const records = await index.records(access);"
  ]) {
    const errors = [];
    checkObjectServiceBoundary(
      "apps/api/src/platform/objects/platform_object_service.ts",
      unsafeRead,
      errors
    );
    assert(errors.some((error) => error.includes("must fail closed instead of scanning canonical source records")));
  }
});

test("object runtime contracts have one canonical owner", () => {
  const facadeErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/core/runtime/platform_runtime_services.ts",
    [
      'import type { PlatformObjectService } from "./platform_runtime_object_services.js";',
      'export type { PlatformObjectService } from "./platform_runtime_object_services.js";',
      "export interface PlatformIdentityService { resolveRequestPrincipal(): void }",
      "export interface PlatformRuntimeServices { objects?: PlatformObjectService; identity?: PlatformIdentityService }"
    ].join("\n"),
    facadeErrors
  );
  assert.deepEqual(facadeErrors, []);

  const duplicateErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/core/runtime/platform_runtime_services.ts",
    [
      'import type { PlatformObjectService } from "./platform_runtime_object_services.js";',
      "export interface PlatformObjectService {}",
      "export interface PlatformIdentityService { resolveRequestPrincipal(): void }",
      "export interface PlatformRuntimeServices { objects?: PlatformObjectService; identity?: PlatformIdentityService }"
    ].join("\n"),
    duplicateErrors
  );
  assert(duplicateErrors.some((error) => error.includes("owned only by platform_runtime_object_services.ts")));
});

test("Logic object scans cannot fall back to ObjectSet materialization", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/logic/platform_logic_object_query_reader.ts",
    "objects.objectSet();",
    errors
  );
  assert(errors.some((error) => error.includes("must not materialize ObjectSets")));
  assert(errors.some((error) => error.includes("objects.query(")));
});

test("public object query contracts cannot accept a server-owned security plan", () => {
  assert.equal(publicObjectQueryExposesSecurityPlan(`
    export interface PlatformObjectQueryRequest {
      objectTypeId?: string;
      securityContextDigest?: string;
    }
  `), false);
  assert.equal(publicObjectQueryExposesSecurityPlan(`
    export interface PlatformObjectQueryRequest {
      security?: { principal: unknown };
    }
  `), true);
});

test("legacy role names cannot restore unrestricted object authority", () => {
  for (const [file, source] of [
    ["apps/api/src/platform/objects/platform_object_scope_access.ts", 'roles: ["admin", "platform-admin"]'],
    ["apps/api/src/platform/objects/platform_object_set_access.ts", 'roles: ["admin", "security"]'],
    ["apps/api/src/platform/objects/platform_object_set_policies.ts", 'roles: ["admin", "security"]']
  ]) {
    const errors = [];
    checkObjectServiceBoundary(file, source, errors);
    assert(errors.some((error) => error.includes("platform.admin") || error.includes("legacy role names")));
  }
});

test("ordinary ObjectSet write authority cannot become policy administration", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/objects/platform_object_set_policies.ts",
    `
      PLATFORM_PERMISSION_PLATFORM_ADMIN;
      request.roles?.length;
      "Saved ObjectSet policy roles are retired";
      groupIds: normalizeList(request.groupIds);
      PLATFORM_PERMISSION_OBJECT_SET_POLICY_MANAGE;
      existing?.status ?? "draft";
      normalizeObjectSetPolicySaveModes;
      existingModes ?? ["read"];
      "must allow at least one access mode";
      "object-sets:write:all";
    `,
    errors
  );
  assert(errors.some((error) => error.includes("must never imply policy administration")));
});

test("attachment orphan reconciliation cannot fall back to tenant-only reads", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/actions/attachments/action_attachment_service.ts",
    "objects.get(link.objectTypeId, link.objectId, { organizationId, spaceId });",
    errors
  );
  assert(errors.some((error) => error.includes("refresh current principal")));
  assert(errors.some((error) => error.includes("tenant-only object access")));
});

test("attachment cleanup authorization must be attached before scheduler startup", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/server.ts",
    "startPlatformRuntimeSchedulersIfEnabled(runtime);",
    errors
  );
  assert(errors.some((error) => error.includes("refresh current identity and project access")));
  assert(errors.some((error) => error.includes("before background schedulers start")));
});

test("identity boundary cannot expose a generic role-based system principal", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/identity/platform_principal.ts",
    `
      export const SYSTEM_PLATFORM_PRINCIPAL = {
        id: "platform-runtime",
        roles: ["operator"],
        source: "system"
      };
    `,
    errors
  );
  assert(errors.some((error) => error.includes("generic role-based system principal")));
});

test("object security explanation cannot reuse ObjectSet policy management authority", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/objects.ts",
    `
      if (request.method === "POST" && url.pathname === "/api/objects/security/explain") {
        if (!principalCanManageObjectSetPolicies(actor)) throw new Error("denied");
      }
    `,
    errors
  );
  assert(errors.some((error) => error.includes("project-scoped ontology.object-security.manage")));
});

test("interactive Marketplace installers cannot discard verified project authority", () => {
  const routeErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/marketplace_installation_routes.ts",
    `
      resolveRouteOntologyProjectAccess;
      ontologyAccess.capabilities;
      access.principalSource;
      ontologyAuthorization;
      marketplace.install(body, scope);
    `,
    routeErrors
  );
  assert(routeErrors.some((error) => error.includes("propagate server-verified project access")));

  const installerErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/marketplace/installers/marketplace_example_resource_installer.ts",
    `
      interface Context extends MarketplaceProjectAccessRuntimeContext {}
      import { projectServiceAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
      projects.getProject(projectId, {
        ...projectServiceAccessElevation("marketplace-agent-installer", "inspect target agent resource")
      });
    `,
    installerErrors
  );
  assert(installerErrors.some((error) => error.includes("require server-supplied project authority")));
  assert(installerErrors.some((error) => error.includes("cannot mint its own project service elevation")));
});

test("Marketplace lifecycle services cannot persist before checking project authority", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/core/runtime/control_plane_services.ts",
    `
      requireMarketplaceUninstallOntologyAuthorization();
      createFoundryConfigDraft(appRoot);
      return installMarketplaceProduct(appRoot, catalog, body, storage, persistence, filters, context);
    `,
    errors
  );
  assert(errors.some((error) => error.includes("authorize server-issued project access")));
});

test("Data Connection source cleanup cannot run before exact delete authorization", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/data_connection_source_routes.ts",
    `
      if (request.method === "DELETE" && sourceDeleteMatch) {
        await context.dataConnection.deleteSourceCredential(sourceId, scope);
        await context.dataConnection.deleteSourceSyncSchedules(sourceId, scope);
        return context.projects.deleteResource(projectId, sourceId, access);
      }
    `,
    errors
  );
  assert(errors.some((error) => error.includes("authorize the exact resource before cleanup side effects")));
});

test("Marketplace uninstall reconciliation cannot mint per-resource or actor-overridden elevation", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/marketplace/uninstall/marketplace_uninstall_reconciliation.ts",
    `
      requireRecordedMarketplaceUninstallOntologyAuthorization();
      createOntologyResourcesDeleteDraft();
      projects.getResource(projectId, resourceId, {
        ...projectServiceAccessElevation("marketplace-uninstall", "inspect resource"),
        actor: scope.reconciledBy
      });
    `,
    errors
  );
  assert(errors.some((error) => error.includes("one registered service authority")));
  assert(errors.some((error) => error.includes("cannot overwrite the registered service actor")));
});

test("interactive Marketplace installer service identities stay retired", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/projects/platform_project_service_elevation_registry.ts",
    `
      serviceId: "marketplace-agent-installer";
      owner: "apps/api/src/marketplace/installers/marketplace_agent_resource_installer.ts";
    `,
    errors
  );
  assert(errors.some((error) => error.includes("is retired")));
});

test("Agent draft storage cannot mint project authority", () => {
  const storeErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/agents/platform_agent_draft_store.ts",
    `projectServiceAccessElevation("platform-agent-draft-store", "resolve persisted agent project resource");`,
    storeErrors
  );
  assert(storeErrors.some((error) => error.includes("cannot mint project service authority")));

  const registryErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/projects/platform_project_service_elevation_registry.ts",
    `serviceId: "platform-agent-draft-store";`,
    registryErrors
  );
  assert(registryErrors.some((error) => error.includes("is retired")));
});

test("Agent routes strip client authority and propagate only verified project access", () => {
  const commonErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/agent_route_common.ts",
    `
      export async function withCurrentAgentActor(body) {
        const safeBody = { ...body };
        delete safeBody.credentialActor;
        return safeBody;
      }
    `,
    commonErrors
  );
  assert(commonErrors.some((error) => error.includes("strip client project authority")));

  const routeErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/agent_session_log_routes.ts",
    `
      import { requireAgentProjectAccess } from "./agent_route_common.js";
      await requireAgentProjectAccess(request, context, filters, "read");
      return context.agents.listSessionLogEvents(agentId, 20, filters);
    `,
    routeErrors
  );
  assert(routeErrors.some((error) => error.includes("cannot be discarded")));
  assert(routeErrors.some((error) => error.includes("must receive verified route access")));
});

test("Pipeline file materialization cannot collapse verified project access to actor-only reads", () => {
  const mediaErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/pipeline/outputs/media_set_deployment_artifact.ts",
    `
      export async function materializePipelineMediaSetArtifact(input) {
        return input.projects.getResource(input.projectId, input.resourceId, { actor: input.actor });
      }
    `,
    mediaErrors
  );
  assert(mediaErrors.some((error) => error.includes("must preserve verified project access")));

  const deploymentErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/pipeline/deployment/deployment.ts",
    `
      async function deploy(options) {
        const actor = options.projectActor;
        return options.projects.readResourceFile(projectId, resourceId, fileId, { actor });
      }
    `,
    deploymentErrors
  );
  assert(deploymentErrors.some((error) => error.includes("cannot collapse verified project access")));
  assert(deploymentErrors.some((error) => error.includes("must preserve group and elevation access")));
});

test("Foundry Config publication cannot collapse Join Table access to an actor string", () => {
  const joinErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/ontology/promotion/platform_ontology_generated_join_tables.ts",
    `
      export async function platformOntologyGeneratedJoinTableOperations(input) {
        return input.projects.getResourceCreateOperations(projectId, { actor: input.actor });
      }
    `,
    joinErrors
  );
  assert(joinErrors.some((error) => error.includes("must preserve verified project access")));

  const routeErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/foundry_config.ts",
    `
      async function requireFoundryConfigDraftWriteAccess() { return actor; }
      function foundryConfigDraftUsesOntologyGovernance() {}
      foundryConfig.publishDraft(draftId, body, scope);
    `,
    routeErrors
  );
  assert(routeErrors.some((error) => error.includes("must retain verified project access")));
  assert(routeErrors.some((error) => error.includes("must propagate verified project access")));

  const publicationErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/foundry-config/foundry_config.ts",
    `platformOntologyGeneratedJoinTableOperations({ actor: publicationActor, tenant, context });`,
    publicationErrors
  );
  assert(publicationErrors.some((error) => error.includes("must pass verified access")));
});

test("Ontology working-state mutations cannot discard verified project access", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/ontology/ontology_working_state_routes.ts",
    `
      const access = await requireRouteOntologyProjectResourcesAccess(request, options);
      return foundryConfig.rebaseOntologyWorkingState(workingStateId, body, scope);
    `,
    errors
  );
  assert(errors.some((error) => error.includes("must preserve verified project access")));
});

test("Workshop project writes cannot use a no-op lookup or conflicting audit actors", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/workshop/workshop.ts",
    `
      async function projectActor(projects, projectId, fallbackActor) {
        await projects.getProject(projectId);
        return fallbackActor;
      }
      return projects.getResource(projectId, resourceId, { actor, ...accessOptions });
    `,
    errors
  );
  assert(errors.some((error) => error.includes("no-op project lookup")));
  assert(errors.some((error) => error.includes("one verified audit actor")));
});

test("ontology mutations cannot collapse edit, review, and publish into project membership", () => {
  const accessErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/ontology/ontology_project_access.ts",
    `
      export async function requireRouteOntologyProjectAccess(request, options) {
        return requireRouteProjectAccess(request, { ...options, mode: "write" });
      }
    `,
    accessErrors
  );
  assert(accessErrors.some((error) => error.includes("project membership")));

  const fallbackErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/ontology/ontology_project_access.ts",
    `
      projectPrincipalOntologyCapabilities(project, principal);
      sessionHasPlatformPermission(session, permission);
      projectCapabilities.has(permission);
      projectRole === "owner";
      requireRouteProjectAccess(request, { mode: "write" });
      requireRoutePermission(request, auth, PLATFORM_PERMISSION_ONTOLOGY_EDIT);
      PLATFORM_PERMISSION_ONTOLOGY_REVIEW;
      PLATFORM_PERMISSION_ONTOLOGY_PUBLISH;
      PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE;
      throw new HttpRouteError("denied", 403);
    `,
    fallbackErrors
  );
  assert(fallbackErrors.some((error) => error.includes("must not fall back to account-wide permission")));

  const projectManageOverrideErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/ontology/ontology_project_access.ts",
    `
      PLATFORM_PERMISSION_ONTOLOGY_EDIT;
      PLATFORM_PERMISSION_ONTOLOGY_REVIEW;
      PLATFORM_PERMISSION_ONTOLOGY_PUBLISH;
      PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE;
      requireRouteProjectAccess(request, { mode: "write" });
      projectPrincipalRole(project, principal);
      projectRole === "owner" || projectRole === "member";
      projectPrincipalOntologyCapabilities(project, principal);
      sessionHasPlatformPermission(session, permission);
      projectCapabilities.has(permission);
      const platformAdmin = access.unrestricted;
      throw new HttpRouteError("denied", 403);
    `,
    projectManageOverrideErrors
  );
  assert(projectManageOverrideErrors.some((error) => error.includes("must not bypass")));

  const transitionErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/foundry_config.ts",
    `
      const actor = await requireFoundryConfigProjectResourceAccess(request, context, scope, "write");
      await foundryConfig.publishDraft(draftId, { actor }, scope);
    `,
    transitionErrors
  );
  assert(transitionErrors.some((error) => error.includes("explicit capability gates")));
});

test("public built-in projects cannot bypass resource write authorization", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/projects/platform_projects_helpers.ts",
    `
      export async function assertResourceProjectPermission(projectId) {
        if (BUILT_IN_RESOURCE_PROJECT_IDS.has(projectId)) return;
      }
      export async function readManageableProjectForMembers() {}
    `,
    errors
  );
  assert(errors.some((error) => error.includes("must never bypass")));
});

test("project persistence cannot store request-principal access state", () => {
  const contractErrors = [];
  checkObjectServiceBoundary(
    "packages/shared/src/projects.ts",
    "export interface PlatformProjectRecord { role: string; effectiveAccess?: unknown }",
    contractErrors
  );
  assert(contractErrors.some((error) => error.includes("storage must remain separate")));

  const persistenceErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_resources.ts",
    "const row = { payload: project };",
    persistenceErrors
  );
  assert(persistenceErrors.some((error) => error.includes("exclude response-derived authorization state")));
  assert(persistenceErrors.some((error) => error.includes("never serialize the API project view")));
});

test("project manager elevation cannot erase the verified principal", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/route_project_access.ts",
    `
      const accessOptions: PlatformProjectAccessOptions = unrestricted
        ? { unrestricted: true, ...tenant }
        : { actor, ...tenant, actorGroups };
      const project = await projects.getProject(projectId, accessOptions);
    `,
    errors
  );
  assert(errors.some((error) => error.includes("preserve the verified actor")));
});

test("business modules cannot restore naked unrestricted access", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/marketplace/example_installer.ts",
    "await projects.getProject(projectId, { actor, unrestricted: true });",
    errors
  );
  assert(errors.some((error) => error.includes("naked unrestricted access is forbidden")));
});

test("business modules cannot mint another service owner's project elevation", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/marketplace/example_installer.ts",
    `projectServiceAccessElevation(
      "platform:pipeline-build-scheduler",
      "execute approved pipeline build schedule"
    );`,
    errors
  );
  assert(errors.some((error) => error.includes("belongs to apps/api/src/pipeline/scheduling/build_schedule_scheduler.ts")));
});

test("production modules cannot import the test-only project elevation seam", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/example_service.ts",
    `import { projectTestServiceAccessElevation } from "./projects/platform_project_access_elevation.js";`,
    errors
  );
  assert(errors.some((error) => error.includes("test-only project elevation")));
});

test("project service elevation identities cannot stay runtime-dynamic", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/example_service.ts",
    `projectServiceAccessElevation(request.serviceId, "inspect resource");`,
    errors
  );
  assert(errors.some((error) => error.includes("static registered service")));
});

test("service purposes cannot lose operation capabilities at domain boundaries", () => {
  const registryErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/projects/platform_project_service_elevation_registry.ts",
    `
      serviceId: "data-connection-registry";
      owner: "apps/api/src/data_connection/connectors/registry_materialization_service.ts";
    `,
    registryErrors
  );
  assert(registryErrors.some((error) => error.includes("bind each exact purpose to bounded capabilities")));

  const pipelineErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/pipeline/core/service.ts",
    `return loadPipelineBuildSchedules(projects, filters);`,
    pipelineErrors
  );
  assert(pipelineErrors.some((error) => error.includes("require pipeline.execute")));

  const agentErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/agents/platform_agent_job_execution.ts",
    `const executeNextJob = async () => claimNextJob();`,
    agentErrors
  );
  assert(agentErrors.some((error) => error.includes("require agent.execute")));

  const auditErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/projects/platform_projects_helpers.ts",
    `
      export async function assertResourceProjectPermission() { readProjectRecord(); assertProjectResourcePermission(); }
      const authorization = projectAccessAuditEvidence(tenantScope);
    `,
    auditErrors
  );
  assert(auditErrors.some((error) => error.includes("name the exact granted capability")));
});

test("Notepad collaboration cannot replace its signed user with a service identity", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/notepad/collaboration/platform_notepad_collaboration_project_bridge.ts",
    `
      projectServiceAccessElevation("notepad-collaboration", "project authorized update");
      const access = { actorGroups: [...context.actorGroups] };
    `,
    errors
  );
  assert(errors.some((error) => error.includes("cannot replace the signed user")));
});

test("Code repository writes cannot replace verified route access with a service identity", () => {
  const providerErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/code/providers/postgres_code.ts",
    `
      projectServiceAccessElevation("code-repository-provider", "write project resource");
      projectAccessIsElevated(projectAccess);
    `,
    providerErrors
  );
  assert(providerErrors.some((error) => error.includes("cannot switch to a service elevation")));

  const routeErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/code.ts",
    `const request = { projectAccess: body.projectAccess };`,
    routeErrors
  );
  assert(routeErrors.some((error) => error.includes("strip client project access")));
});

test("Agent provider, tenant, and asset-graph authority cannot come from serialized tool fields", () => {
  const helperErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/presets/core/platform_core_runtime_tool_helpers.ts",
    `
      export function objectAccessFromAgentInput(input) {
        const verifiedAccess = verifiedAgentObjectAccess(input);
        return agentObjectReadAccess({}, {}, verifiedAccess);
        throw new Error("server-owned authorization context");
      }
      export function platformSearchScopeFromAgentInput(input) {
        verifiedAgentObjectAccess(input);
        throw new Error("server-owned authorization context server-verified project scope");
      }
      export function agentIdFromAgentInput() {}
      export function agentRuntimeProviderActorFromAgentInput(input) {
        const credentialActor = input.credentialActor;
        return { userId: credentialActor.userId };
      }
      export function tenantScopeFromAgentInput(input) {
        return { organizationId: input.organizationId };
      }
      export function projectIdsFromAgentInput() {}
    `,
    helperErrors
  );
  assert(helperErrors.some((error) => error.includes("provider and tenant identity")));

  const catalogErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/presets/core/platform_core_runtime_catalog_tools.ts",
    `
      function assetGraphVisibilityFromAgentInput(input) {
        const record = input;
        return { principal: { roles: record.roles, permissions: record.permissions }, mode: record.visibilityMode };
      }
      function assetGraphQueryFromAgentInput() {}
    `,
    catalogErrors
  );
  assert(catalogErrors.some((error) => error.includes("verified principal")));
  assert(catalogErrors.some((error) => error.includes("serialized roles or permissions")));
});

test("Function link deletion cannot resolve objects with a reconstructed actor-only principal", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/actions/execution/data_connection_function_edit_plan_applier.ts",
    `objects.query(request, { principal: { id: context.actor } });`,
    errors
  );
  assert(errors.some((error) => error.includes("must not reconstruct object access")));
  assert(errors.some((error) => error.includes("defer object resolution")));
});

test("project-scoped ontology metadata cannot be read from a guessed project id", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/ontology/ontology_registry_read_model.ts",
    `
      export async function ontologyRegistryWithProjectAccess(ontology, url) {
        const projectId = url.searchParams.get("projectId");
        return ontology;
      }
    `,
    errors
  );
  assert(errors.some((error) => error.includes("verify current project access")));
  assert(errors.some((error) => error.includes("per-resource view access")));
});

test("ontology resource ACL contracts and mutation checks cannot collapse back to project-only access", () => {
  const sharedErrors = [];
  checkObjectServiceBoundary("packages/shared/src/projects.ts", "export interface PlatformProjectRecord {}", sharedErrors);
  assert(sharedErrors.some((error) => error.includes("authoritative ontology resource ACLs")));

  const modelErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/projects/platform_project_model.ts",
    "export function projectPrincipalOntologyCapabilities() { return new Set(); }",
    modelErrors
  );
  assert(modelErrors.some((error) => error.includes("normalize and evaluate ontology resource ACLs")));

  const routeErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/ontology/ontology_project_access.ts",
    "return { edit: delegated('ontology.edit'), review: true, publish: true };",
    routeErrors
  );
  assert(routeErrors.some((error) => error.includes("per-resource access")));
});

test("project service cannot consume unrestricted without validating elevation evidence", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/projects/platform_projects.ts",
    `
      function projectRecordWithEffectiveAccess() {}
      function projectPrincipalRole() {}
      function projectAccessPrincipalIds() {}
      const matchedMemberPrincipalIds = [];
      const canWriteResources = options.unrestricted;
      const canManageProject = true;
      const canManageMembers = true;
    `,
    errors
  );
  assert(errors.some((error) => error.includes("validate elevation evidence")));
});

test("project UI authorization cannot fall back to the compatibility project role", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/foundry-web/src/shared/project-records.ts",
    `
      const role = projectEffectiveRole(project);
      const canWrite = project.effectiveAccess?.canWriteResources ?? project.role !== "viewer";
      const canManage = project.effectiveAccess?.canManageProject ?? project.role === "owner";
      const canManageMembers = project.effectiveAccess?.canManageMembers ?? project.role === "owner";
    `,
    errors
  );
  assert(errors.some((error) => error.includes("must fail closed")));
});

test("project summaries cannot report compatibility roles as effective authority", () => {
  const toolErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/presets/core/platform_core_runtime_project_resource_tools.ts",
    'role: project.effectiveAccess ? project.effectiveAccess.role ?? "viewer" : project.role',
    toolErrors
  );
  assert(toolErrors.some((error) => error.includes("must not report authority")));

  const awarenessErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/agents/platform_agent_awareness_common.ts",
    "return project?.role ? { role: project.role } : {};",
    awarenessErrors
  );
  assert(awarenessErrors.some((error) => error.includes("must not report authority")));
});

test("project effective-access UI cannot drop the selected ontology resource", () => {
  const workspaceErrors = [];
  checkObjectServiceBoundary(
    "apps/foundry-web/src/features/files/project/ProjectWorkspaceView.tsx",
    "onOntologyAccessCheck={() => memberManagement.handleOntologyAccessCheck()}",
    workspaceErrors
  );
  assert(workspaceErrors.some((error) => error.includes("selected ontology resource target")));

  const panelErrors = [];
  checkObjectServiceBoundary(
    "apps/foundry-web/src/features/files/project/ProjectOverviewDetailsPanel.tsx",
    "onOntologyAccessCheck: () => void",
    panelErrors
  );
  assert(panelErrors.some((error) => error.includes("selected ontology resource contract")));
});

test("governed evidence scope cannot drop server-issued project elevation evidence", () => {
  for (const file of [
    "apps/api/src/routes/governed_write.ts",
    "apps/api/src/actions/evidence/outcome_evidence_resolver.ts",
    "apps/api/src/actions/evidence/outcome_evidence_catalog.ts"
  ]) {
    const errors = [];
    checkObjectServiceBoundary(file, "return { unrestricted: scope?.unrestricted };", errors);
    assert(errors.some((error) => error.includes("server-issued project elevation evidence")));
    assert(errors.some((error) => error.includes("naked unrestricted boolean")));
  }
});

test("legacy administrator role strings cannot bypass non-ontology authorization", () => {
  const lineageErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/workflow_lineage/workflow_lineage_service.ts",
    `
      function canWriteWorkflowLineage(user) {
        const roles = new Set(user.roles);
        return roles.has("admin") || roles.has("platform-admin");
      }
      function workflowLineageRelationshipsKernel() {}
    `,
    lineageErrors
  );
  assert(lineageErrors.some((error) => error.includes("never legacy role strings")));

  const graphErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/assets/platform_asset_graph_visibility.ts",
    `
      function principalCanReadRestricted(principal) {
        return principalHasAnyRoleOrPermission(principal, { roles: ["admin", "security"] });
      }
      function nodeVisibilityDecision() {}
    `,
    graphErrors
  );
  assert(graphErrors.some((error) => error.includes("never legacy role strings")));
});

test("Pipeline cannot publish ontology outputs from an actor string alone", () => {
  const routeErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/pipeline.ts",
    "pipeline.deployWorkspace({ deployedBy: access.actor }, access.accessOptions);",
    routeErrors
  );
  assert(routeErrors.some((error) => error.includes("server-resolved principal capabilities")));

  const serviceErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/pipeline/core/service.ts",
    "const execution = await executePipelineDeployment(workspace);",
    serviceErrors
  );
  assert(serviceErrors.some((error) => error.includes("before deployment execution")));
});

test("Marketplace uninstall cannot create ontology cleanup drafts from an actor string alone", () => {
  const routeErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/marketplace_installation_routes.ts",
    "marketplace.createUninstallDraft(installationId, { createdBy: access.actor }, scope);",
    routeErrors
  );
  assert(routeErrors.some((error) => error.includes("server-resolved edit capability")));

  const serviceErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/core/runtime/control_plane_services.ts",
    "await createFoundryConfigDraft(appRoot, request);",
    serviceErrors
  );
  assert(serviceErrors.some((error) => error.includes("before creating its governed request draft")));

  const reconciliationErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/marketplace/uninstall/marketplace_uninstall_reconciliation.ts",
    "await createOntologyResourcesDeleteDraft(appRoot, request);",
    reconciliationErrors
  );
  assert(reconciliationErrors.some((error) => error.includes("before cleanup draft creation")));
});

test("object type drafts cannot erase object or property security policies", () => {
  assert.equal(hasObjectTypeSecurityDraftSerialization(`
    export function objectTypeDraftPayload(objectType) {
      return { id: objectType.id };
    }
    export function objectTypeConfigChanged() {}
  `), false);
  assert.equal(hasObjectTypeSecurityDraftSerialization(`
    export function objectTypeDraftPayload(objectType) {
      return {
        ...(objectType.security ? { security: {
          inheritance: objectType.security.inheritance,
          objectPolicies: objectType.security.objectPolicies,
          propertyPolicies: objectType.security.propertyPolicies
        } } : {})
      };
    }
    export function objectTypeConfigChanged() {}
  `), true);
});

test("object security pushdown cannot lose its persistence capability gate", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/objects/platform_object_index_persistence.ts",
    "export interface PlatformObjectIndexPersistence {}",
    errors
  );
  assert(errors.some((error) => error.includes("capability-gated")));
});

test("datasource inheritance cannot silently return to unproved delegation", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/objects/platform_object_security.ts",
    'if (security.inheritance === "datasource") return allowed(record);',
    errors
  );
  assert(errors.some((error) => error.includes("server-owned ACL evidence")));
});

test("object security cannot restore account-authority bypasses", () => {
  const evaluatorErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/objects/platform_object_security.ts",
    'roles: ["admin", "security"]',
    evaluatorErrors
  );
  assert(evaluatorErrors.some((error) => error.includes("may bypass object or property security")));

  const sqlErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/core/persistence/postgres/platform_object_security_sql.ts",
    'if (principalHasAnyRoleOrPermission(principal, { permissions: ["platform.admin"] })) return undefined;',
    sqlErrors
  );
  assert(sqlErrors.some((error) => error.includes("may bypass SQL object or property security")));
});

test("Saved ObjectSet policies cannot infer access from role names", () => {
  const policyErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/objects/platform_object_set_policies.ts",
    'export function objectSetPolicyAcceptedRoles(policyId) { return ["admin", "security", policyId]; }',
    policyErrors
  );
  assert(policyErrors.some((error) => error.includes("must not infer authority")));
  assert(policyErrors.some((error) => error.includes("must use groups or explicit permissions")));

  const accessErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/objects/platform_object_set_access.ts",
    "function principalHasObjectSetAccess(principal, policy) { return principal.roles.includes(policy.roles[0]); }",
    accessErrors
  );
  assert(accessErrors.some((error) => error.includes("platform ObjectSet access policy boundary")));
});

test("Saved ObjectSet group policies require authoritative identity references", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/objects.ts",
    `
      if (url.pathname === "/api/object-sets/policies") {
        const policyRequest = readObjectSetPolicyRequestBody(body);
        await objects.saveObjectSetPolicy(policyRequest);
      }
    `,
    errors
  );
  assert(errors.some((error) => error.includes("must validate active identity references")));
});

test("governed writes cannot run side effects or Function mutations with stale actor-only identity", () => {
  const outboxErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/actions/proposals/write_proposal_side_effects.ts",
    "for (const effect of preEffects) await dispatchActionSideEffect(effect);",
    outboxErrors
  );
  assert(outboxErrors.some((error) => error.includes("refresh its requester")));
  assert(outboxErrors.some((error) => error.includes("precede pre-write side-effect")));
  assert(outboxErrors.some((error) => error.includes("object and property write authorization")));

  const applierErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/actions/execution/data_connection_function_edit_plan_applier.ts",
    "await writeBackRecords(request);",
    applierErrors
  );
  assert(applierErrors.some((error) => error.includes("current complete principal")));

  const routeErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/governed_write_outbox_routes.ts",
    "executions.drainOutbox(body, scope)",
    routeErrors
  );
  assert(routeErrors.some((error) => error.includes("current project write membership")));

  const authorizerErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/actions/execution/platform_action_object_write_authorizer.ts",
    "return { blockers: [] };",
    authorizerErrors
  );
  assert(authorizerErrors.some((error) => error.includes("protected properties")));

  const resourceAuthorizerErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/actions/execution/platform_action_resource_authorizer.ts",
    "return [];",
    resourceAuthorizerErrors
  );
  assert(resourceAuthorizerErrors.some((error) => error.includes("every required ontology-resource view grant")));

  const routeCommonErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/governed_write_route_common.ts",
    "export async function requireGovernedActionExecutionAccess() {}",
    routeCommonErrors
  );
  assert(routeCommonErrors.some((error) => error.includes("multi-resource ontology visibility boundary")));

  const logicProposalErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/logic/platform_logic_action_proposal_persistence.ts",
    "await proposalService.create(request);",
    logicProposalErrors
  );
  assert(logicProposalErrors.some((error) => error.includes("before proposal creation")));
});

test("cross-principal object-security simulation cannot return target-principal record data", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/objects.ts",
    'sendJson(response, await objects.explainSecurity(objectTypeId, objectId, access));',
    errors
  );
  assert(errors.some((error) => error.includes("without target-principal record data")));
});

test("object security drafts cannot return to unvalidated free-text identity references", () => {
  const routeErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/foundry_config.ts",
    "createDraft(body)",
    routeErrors
  );
  assert(routeErrors.some((error) => error.includes("governed identity references")));

  const editorErrors = [];
  checkObjectServiceBoundary(
    "apps/foundry-web/src/features/ontology/object-detail/ObjectSecurityPolicyEditorDialog.tsx",
    "<InputGroup />",
    editorErrors
  );
  assert(editorErrors.some((error) => error.includes("server-resolved identity references")));
});

test("object security editor cannot restore roles or permissions as granular policy authority", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/foundry-web/src/features/ontology/object-detail/ObjectSecurityPolicyEditorDialog.tsx",
    `
      const choices = referenceDirectory.roles;
      const principalRequirements = { roleIds: ["operator"] };
      fetch("/api/projects/principals");
      function ReferenceMultiSelect() {}
    `,
    errors
  );
  assert(errors.some((error) => error.includes("must not restore retired account authority")));
});

test("internal Foundry Config publishers cannot bypass identity reference validation", () => {
  const serviceErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/foundry-config/foundry_config.ts",
    "export async function publishFoundryConfigDraft() {}",
    serviceErrors
  );
  assert(serviceErrors.some((error) => error.includes("authoritative Foundry Config validation")));

  const startupErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/server.ts",
    "await auth.ready();",
    startupErrors
  );
  assert(startupErrors.some((error) => error.includes("runtime startup must bind")));
});

test("identity deletion cannot leave active object-policy references dangling", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/identity/platform_auth_service_principals.ts",
    "await repository.commitUserDeletion(existing);",
    errors
  );
  assert(errors.some((error) => error.includes("preserve active object security references")));

  const serviceAccountErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/identity/platform_auth_service_service_accounts.ts",
    "await repository.commitServiceAccountDeletion(existing, user);",
    serviceAccountErrors
  );
  assert(serviceAccountErrors.some((error) => error.includes("service-account deletion must preserve")));

  const persistenceErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_ontology.ts",
    "select payload from platform_ontology_definitions limit 20",
    persistenceErrors
  );
  assert(persistenceErrors.some((error) => error.includes("bounded tenant SQL")));

  const overlayErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/ontology/storage/platform_ontology_overlays.ts",
    "const projections = await persistence.ontologyDefinitions.listPublished(namespace);",
    overlayErrors
  );
  assert(overlayErrors.some((error) => error.includes("active ontology overlays must preserve tenant scope")));
});

test("ontology resource ACLs cannot regress to project-only batch checks or whole-project UI writes", () => {
  const accessErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/ontology/ontology_project_access.ts",
    "export async function requireRouteOntologyProjectAccess() {}",
    accessErrors
  );
  assert(accessErrors.some((error) => error.includes("bulk ontology authorization")));

  const foundryConfigErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/foundry_config.ts",
    "await requireRouteOntologyProjectAccess(request, options);",
    foundryConfigErrors
  );
  assert(foundryConfigErrors.some((error) => error.includes("batch writes and metadata reads")));

  const routeErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/projects.ts",
    "context.projects.updateProject(projectId, body);",
    routeErrors
  );
  assert(routeErrors.some((error) => error.includes("concurrency-safe ontology resource ACL")));

  const persistenceContractErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/platform/projects/platform_project_resource_persistence.ts",
    'export interface PlatformProjectUpsertOperation { kind: "project.upsert"; }',
    persistenceContractErrors
  );
  assert(persistenceContractErrors.some((error) => error.includes("atomic persistence version")));

  const postgresErrors = [];
  checkObjectServiceBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_resources.ts",
    "export async function upsertPostgresProject() {}",
    postgresErrors
  );
  assert(postgresErrors.some((error) => error.includes("compare versions inside the write transaction")));

  const uiErrors = [];
  checkObjectServiceBoundary(
    "apps/foundry-web/src/features/files/project/ProjectOntologyResourceAccessManager.tsx",
    "export function ProjectOntologyResourceAccessManager() { return null; }",
    uiErrors
  );
  assert(uiErrors.some((error) => error.includes("effective decisions")));

  const objectDetailErrors = [];
  checkObjectServiceBoundary(
    "apps/foundry-web/src/features/ontology/object-detail/ObjectTypeDetail.tsx",
    "export function ObjectTypeDetail() { return null; }",
    objectDetailErrors
  );
  assert(objectDetailErrors.some((error) => error.includes("resource ACL administration")));

  const linkDetailErrors = [];
  checkObjectServiceBoundary(
    "apps/foundry-web/src/features/ontology/link-detail/LinkTypeDetail.tsx",
    "export function LinkTypeDetail() { return null; }",
    linkDetailErrors
  );
  assert(linkDetailErrors.some((error) => error.includes("Link Type resource ACL")));

  const authorizationModelErrors = [];
  checkObjectServiceBoundary(
    "apps/foundry-web/src/shared/ontology-authorization-model.ts",
    "export function ontologyAuthorization() { return { manageDefinitionAccess: true }; }",
    authorizationModelErrors
  );
  assert(authorizationModelErrors.some((error) => error.includes("matching account and project object-security authority")));
});

test("project ontology ACL administration cannot include globally visible or foreign resources", () => {
  const errors = [];
  checkObjectServiceBoundary(
    "apps/api/src/routes/projects.ts",
    [
      "/api/projects/:projectId/ontology-resources/:resourceKind/:resourceId/access-policy",
      "expectedPolicyRevision",
      "ontologyResourceAccessResponse",
      "resolveOntologyResourceGrantPrincipals",
      "resolveProjectMemberPrincipal",
      "normalizeProjectOntologyResourceAccess",
      "ontology resource access must use the dedicated access-policy endpoint"
    ].join("\n"),
    errors
  );
  assert(errors.some((error) => error.includes("ontologyResourceOwnedByProject")));
  assert(errors.some((error) => error.includes("requireProjectOntologyResourceInventoryEntry")));
});
