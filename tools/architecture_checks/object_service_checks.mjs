import { isPlatformRouteContributionSource } from "./platform_feature_check_helpers.mjs";

const PROJECT_SERVICE_ELEVATION_OWNERS = new Map([
  ["data-connection-registry", "apps/api/src/data_connection/connectors/registry_materialization_service.ts"],
  ["global-search-materialization", "apps/api/src/presets/core/platform_core_runtime_search_materialization.ts"],
  ["logic-eval-results-dataset", "apps/api/src/platform/logic/platform_logic_eval_results_dataset.ts"],
  ["logic-function-monitor-scheduler", "apps/api/src/platform/logic/platform_logic_monitor_scopes.ts"],
  ["marketplace-installation", "apps/api/src/core/runtime/control_plane_services.ts"],
  ["mobile-workspace-provisioning", "apps/api/src/platform/mobile/platform_mobile_workspace_provisioning_service.ts"],
  ["marketplace-runtime-recovery", "apps/api/src/core/runtime/control_plane_services.ts"],
  ["marketplace-installation-reconciliation-scheduler", "apps/api/src/marketplace/installation/marketplace_installation_reconciliation_scheduler.ts"],
  ["marketplace-uninstall", "apps/api/src/marketplace/uninstall/marketplace_uninstall_reconciliation.ts"],
  ["object-index-materialization", "apps/api/src/platform/objects/platform_project_dataset_objects.ts"],
  ["pipeline-event-replay-governance-scheduler", "apps/api/src/pipeline/scheduling/event_replay_governance_scheduler.ts"],
  ["platform-agent-job-scheduler", "apps/api/src/platform/agents/platform_agent_job_scheduler.ts"],
  ["platform-agent-lite-public-link", "apps/api/src/routes/agent_lite_public.ts"],
  ["platform:pipeline-build-scheduler", "apps/api/src/pipeline/scheduling/build_schedule_scheduler.ts"],
  ["project-resource-file-materialization", "apps/api/src/platform/projects/platform_project_resource_file_materialization.ts"],
  ["resource-management-materialization", "apps/api/src/platform/resource-management/resource_management_materialization.ts"]
]);

function sourceWithoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
}

function projectServiceElevationIds(source) {
  const constants = new Map(Array.from(source.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*"([^"]+)"/g))
    .map((match) => [match[1], match[2]]));
  const serviceIds = [];
  for (const match of source.matchAll(/\bprojectServiceAccessElevation\(\s*(?:"([^"]+)"|([A-Za-z_$][\w$]*))/g)) {
    const serviceId = match[1] || constants.get(match[2]);
    serviceIds.push(serviceId ?? "");
  }
  return serviceIds;
}

function interfaceBody(source, name) {
  const declaration = source.indexOf(`export interface ${name}`);
  if (declaration < 0) return "";
  const open = source.indexOf("{", declaration);
  if (open < 0) return "";
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(open + 1, index);
  }
  return "";
}

export function publicObjectQueryExposesSecurityPlan(source) {
  return /(^|\s)security\??\s*:/.test(interfaceBody(sourceWithoutComments(source), "PlatformObjectQueryRequest"));
}

export function hasObjectTypeSecurityDraftSerialization(source) {
  const start = source.indexOf("export function objectTypeDraftPayload(");
  const end = source.indexOf("export function objectTypeConfigChanged(", start);
  if (start < 0 || end < 0) return false;
  const serializer = source.slice(start, end);
  return serializer.includes("objectType.security")
    && serializer.includes("security:")
    && serializer.includes("inheritance: objectType.security.inheritance")
    && serializer.includes("objectPolicies")
    && serializer.includes("propertyPolicies");
}

export function hasSavedObjectSetWriteAccessGuard(source) {
  return /const\s+principal\s*=\s*await\s+routeObjectSetPrincipal\(request,\s*url,\s*context\)/.test(source)
    && /routeObjectSetAccessRequest\(request,\s*url,\s*"write",\s*context(?:,\s*principal)?\)/.test(source)
    && /owner:\s*principal\.id/.test(source);
}

export function hasSavedObjectSetTenantIsolation(source) {
  return source.includes("platformTenantScope(access)")
    && source.includes("this.objectSetKey(objectSetId, access)")
    && /this\.objectSets\.entries\(\)[\s\S]*?key\.startsWith\(prefix\)/.test(source)
    && /this\.policyRecords\.entries\(\)[\s\S]*?key\.startsWith\(prefix\)/.test(source)
    && /tenantPrefix\(access\)[\s\S]*?objectSetPolicyKey\(request\.policyId\)/.test(source);
}

export function hasObjectSetRouteTenantBinding(source) {
  return (source.includes("session.session?.organizationId")
    && source.includes("session.user.organizationId")
    && source.includes("session.session?.spaceId")
    && source.includes("session.user.defaultSpaceId"))
    || (source.includes("routeSessionTenantScope(session)") && source.includes("...tenant"));
}

export function hasPersistedObjectSetTenantPropagation(source) {
  return objectIndexMethodUsesAccessTenant(source, "async upsertObjectSet(", "async upsertSavedObjectSet(")
    && objectIndexMethodUsesAccessTenant(source, "async upsertSavedObjectSet(", "async upsertObjectSetPolicy(")
    && objectIndexMethodUsesAccessTenant(source, "async upsertObjectSetPolicy(", "async listSavedObjectSets(")
    && objectIndexPolicyListUsesAccess(source);
}

function objectIndexMethodUsesAccessTenant(source, startToken, endToken) {
  const start = source.indexOf(startToken);
  const end = source.indexOf(endToken, start + startToken.length);
  if (start < 0 || end < 0) return false;
  const method = source.slice(start, end);
  return method.includes("access?: PlatformObjectSetAccessRequest")
    && method.includes("this.tenantScope(access)");
}

function objectIndexPolicyListUsesAccess(source) {
  const start = source.indexOf("async listObjectSetPolicies(");
  const end = source.indexOf("async listObjectSetPolicyRecords(", start);
  if (start < 0 || end < 0) return false;
  const method = source.slice(start, end);
  return method.includes("access?: PlatformObjectSetAccessRequest")
    && method.includes("this.listAllSavedObjectSetRecords(access)")
    && method.includes("this.listObjectSetPolicyRecords(access)");
}

export function checkObjectServiceBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file.startsWith("apps/api/src/")
    && file !== "apps/api/src/platform/projects/platform_project_access_elevation.ts"
    && !file.endsWith(".test.ts")
    && !file.endsWith(".test_support.ts")
    && source.includes("projectTestServiceAccessElevation")) {
    errors.push(`${file}: test-only project elevation cannot be imported by production code`);
  }
  if (file !== "apps/api/src/platform/projects/platform_project_access_elevation.ts"
    && !file.endsWith(".test.ts")
    && !file.endsWith(".test_support.ts")) {
    for (const serviceId of projectServiceElevationIds(source)) {
      if (!serviceId) {
        errors.push(`${file}: project service elevation identity must resolve to a static registered service`);
        continue;
      }
      const owner = PROJECT_SERVICE_ELEVATION_OWNERS.get(serviceId);
      if (!owner) {
        errors.push(`${file}: project service elevation '${serviceId}' is not registered`);
      } else if (owner !== file) {
        errors.push(`${file}: project service elevation '${serviceId}' belongs to ${owner}`);
      }
    }
  }
  if (file === "apps/api/src/platform/projects/platform_project_service_elevation_registry.ts") {
    for (const [serviceId, owner] of PROJECT_SERVICE_ELEVATION_OWNERS) {
      if (!source.includes(`serviceId: "${serviceId}"`) || !source.includes(`owner: "${owner}"`)) {
        errors.push(`${file}: project service elevation registry must retain ${serviceId} ownership`);
      }
    }
    for (const token of [
      "purposes:",
      "capabilities:",
      "scope:",
      "registeredProjectServiceElevationPurpose",
      "registeredProjectServiceElevationAllows",
      '"project.read"',
      '"resource.read"',
      '"resource.write"',
      '"resource.delete"',
      '"resource.files.read"',
      '"resource.files.write"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: service elevation registry must bind each exact purpose to bounded capabilities (${token})`);
      }
    }
    for (const retiredServiceId of [
      "marketplace-agent-installer",
      "marketplace-code-template-installer",
      "marketplace-data-source-installer",
      "marketplace-function-installer",
      "marketplace-project-file-authoring",
      "marketplace-project-file-installer",
      "marketplace-scenario-installer",
      "marketplace-workshop-installer",
      "platform-agent-draft-store"
    ]) {
      if (source.includes(`serviceId: "${retiredServiceId}"`)) {
        errors.push(`${file}: interactive Marketplace service identity '${retiredServiceId}' is retired`);
      }
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_draft_store.ts"
    && source.includes("projectServiceAccessElevation")) {
    errors.push(`${file}: Agent draft storage cannot mint project service authority`);
  }
  if (file === "apps/api/src/routes/agent_route_common.ts") {
    for (const token of [
      "delete safeBody.actorGroups",
      "delete safeBody.actorPermissions",
      "delete safeBody.credentialActor",
      "delete safeBody.elevation",
      "delete safeBody.permissions",
      "delete safeBody.principal",
      "delete safeBody.projectAccess",
      "delete safeBody.roles",
      "delete safeBody.unrestricted",
      "withVerifiedAgentProjectAccess"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent routes must strip client project authority and propagate only verified route access (${token})`);
      }
    }
  }
  if ([
    "apps/api/src/routes/agents.ts",
    "apps/api/src/routes/agent_harness_routes.ts",
    "apps/api/src/routes/agent_job_routes.ts",
    "apps/api/src/routes/agent_run_routes.ts",
    "apps/api/src/routes/agent_session_log_routes.ts",
    "apps/api/src/routes/agent_session_routes.ts"
  ].includes(file) && source.includes("requireAgentProjectAccess")) {
    if (/(^|\n)\s*await\s+requireAgentProjectAccess\s*\(/.test(source)) {
      errors.push(`${file}: verified Agent project access cannot be discarded after route authorization`);
    }
    if (!source.includes("withVerifiedAgentProjectAccess")) {
      errors.push(`${file}: Agent project-scoped service calls must receive verified route access`);
    }
  }
  if (file === "apps/api/src/pipeline/outputs/media_set_deployment_artifact.ts") {
    for (const token of [
      "access: PlatformProjectAccessOptions",
      "const access = { ...input.access, actor }",
      "getResource(input.projectId, upload.resourceId, access)",
      "listResourceFiles(input.projectId, upload.resourceId, { ...access, limit: 100 })",
      "readResourceFile(input.projectId, upload.resourceId, file.fileId, access)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline media materialization must preserve verified project access (${token})`);
      }
    }
  }
  if (file === "apps/api/src/pipeline/deployment/deployment.ts") {
    if (source.includes("projectActor")) {
      errors.push(`${file}: Pipeline deployment cannot collapse verified project access to an actor string`);
    }
    for (const token of [
      "pipelineDeploymentProjectAccess(scope)",
      "propagatedProjectAccessElevation(scope)",
      "listResourceFiles(projectId, projectResourceId, access)",
      "readResourceFile(projectId, projectResourceId, sourceFile.fileId, access)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline project file materialization must preserve group and elevation access (${token})`);
      }
    }
  }
  if (file === "apps/api/src/ontology/promotion/platform_ontology_generated_join_tables.ts") {
    for (const token of [
      "access?: PlatformProjectAccessOptions",
      "input.access.actor !== input.actor",
      "actorGroups: input.access.actorGroups",
      "propagatedProjectAccessElevation(input.access ?? {})",
      "existingResource(projects, plan, access)",
      "...access"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: generated ontology Join Tables must preserve verified project access (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/foundry_config.ts") {
    const draftAccessStart = source.indexOf("async function requireFoundryConfigDraftWriteAccess(");
    const draftAccessEnd = source.indexOf("function foundryConfigDraftUsesOntologyGovernance", draftAccessStart);
    const draftAccess = draftAccessStart >= 0
      ? source.slice(draftAccessStart, draftAccessEnd >= 0 ? draftAccessEnd : source.length)
      : "";
    for (const token of [
      "Promise<RouteProjectAccessResult>",
      "requireRouteProjectAccess",
      "requireRouteOntologyProjectAccess",
      "requireRouteOntologyProjectResourcesAccess"
    ]) {
      if (!draftAccess.includes(token)) {
        errors.push(`${file}: Foundry Config draft mutations must retain verified project access (${token})`);
      }
    }
    if (!source.includes("{ ...scope, ...access.accessOptions }")) {
      errors.push(`${file}: Foundry Config lifecycle calls must propagate verified project access`);
    }
  }
  if (file === "apps/api/src/routes/ontology/ontology_working_state_routes.ts") {
    const propagatedAccessCount = (
      source.match(/\{\s*\.\.\.scope,\s*\.\.\.access\.accessOptions\s*\}/g) ?? []
    ).length;
    if (propagatedAccessCount < 4) {
      errors.push(`${file}: Ontology working-state mutations must preserve verified project access`);
    }
  }
  if (file === "apps/api/src/platform/foundry-config/foundry_config.ts"
    && !source.includes("access: filters")) {
    errors.push(`${file}: Foundry Config publication must pass verified access to generated project resources`);
  }
  if (file === "apps/api/src/workshop/workshop.ts") {
    if (source.includes("async function projectActor(")) {
      errors.push(`${file}: Workshop cannot use a no-op project lookup as actor verification`);
    }
    for (const token of [
      "accessOptions.actor !== actor",
      "workshop project access actor does not match the operation actor",
      "{ ...accessOptions, actor }"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workshop project operations must preserve one verified audit actor (${token})`);
      }
    }
  }
  if (file.startsWith("apps/api/src/")
    && !file.endsWith(".test.ts")
    && ![
      "apps/api/src/platform/projects/platform_project_access_elevation.ts",
      "apps/api/src/data_connection/scope/project_scope.ts",
      "apps/api/src/workshop/workshop.ts"
    ].includes(file)
    && /\bunrestricted\s*:\s*true\b/.test(source)) {
    errors.push(`${file}: naked unrestricted access is forbidden; use a verified permission or named service elevation`);
  }
  if (file === "apps/api/src/routes/ontology/ontology_project_access.ts") {
    for (const token of [
      "PLATFORM_PERMISSION_ONTOLOGY_EDIT",
      "PLATFORM_PERMISSION_ONTOLOGY_REVIEW",
      "PLATFORM_PERMISSION_ONTOLOGY_PUBLISH",
      "PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE",
      "requireRouteProjectAccess",
      'mode: "write"',
      "projectPrincipalRole",
      'projectRole === "owner" || projectRole === "member"',
      "projectPrincipalOntologyCapabilities",
      "sessionHasPlatformPermission",
      "projectCapabilities.has(permission)",
      "throw new HttpRouteError"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ontology mutation authority must intersect account permission, project membership, and project capability (${token})`);
      }
    }
    if (source.includes("requireRoutePermission")) {
      errors.push(`${file}: ontology project capability denial must not fall back to account-wide permission`);
    }
    if (/platformAdmin\s*=/.test(source) || /platformAdmin\s*\|\|\s*owner/.test(source)) {
      errors.push(`${file}: platform administrators and project owners must not bypass the dual-grant ontology chain`);
    }
  }
  if (file === "apps/api/src/platform/projects/platform_projects_helpers.ts") {
    const start = source.indexOf("export async function assertResourceProjectPermission");
    const end = source.indexOf("export async function readManageableProjectForMembers", start);
    const writeGate = start >= 0 ? source.slice(start, end >= 0 ? end : source.length) : "";
    if (!writeGate.includes("readProjectRecord") || !writeGate.includes("assertProjectResourcePermission")) {
      errors.push(`${file}: project resource writes must resolve authoritative project membership`);
    }
    if (writeGate.includes("BUILT_IN_RESOURCE_PROJECT_IDS")) {
      errors.push(`${file}: public built-in project readability must never bypass project resource write authorization`);
    }
    if (!source.includes("projectAccessAuditEvidence") || !source.includes("authorization")) {
      errors.push(`${file}: project and project-resource events must retain authorization evidence`);
    }
    for (const token of [
      'projectAccessAuditEvidence(tenantScope, "project.manage",',
      'projectAccessAuditEvidence(tenantScope, "resource.write",',
      'projectAccessAuditEvidence(tenantScope, "resource.delete",',
      'projectAccessAuditEvidence(request, "resource.files.write",'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: elevated project write audit evidence must name the exact granted capability (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/projects/platform_projects.ts") {
    for (const token of [
      "projectRecordWithEffectiveAccess",
      "projectAccessIsElevated",
      "projectPrincipalRole",
      "projectAccessPrincipalIds",
      "matchedMemberPrincipalIds",
      "canWriteResources",
      "canManageProject",
      "canManageMembers"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project responses must carry server-derived effective access (${token})`);
      }
    }
    if (/\b(?:options|request)\.unrestricted\b/.test(source)) {
      errors.push(`${file}: project service authorization must validate elevation evidence, never consume unrestricted directly`);
    }
  }
  if (file === "apps/api/src/platform/projects/platform_project_access_elevation.ts") {
    for (const token of [
      "projectPermissionAccessElevation",
      "projectServiceAccessElevation",
      "registeredProjectServiceElevationPurpose",
      "registeredProjectServiceElevationAllows",
      "requiredCapability",
      "serviceElevationScope",
      "assertServiceElevationTarget",
      "scoped project service elevation requires an explicit access target",
      "project service elevation is not registered",
      "projectTestServiceAccessElevation",
      "test project service elevation is unavailable outside tests",
      "assertProjectAccessElevation",
      "projectAccessIsElevated",
      "propagatedProjectAccessElevation",
      "projectAccessAuditEvidence",
      "issuedProjectAccessElevations",
      "trusted server boundary",
      "elevated project access requires authorization evidence",
      "project permission elevation does not match the verified actor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project elevation must stay identity-bound and fail closed (${token})`);
      }
    }
  }
  if (file === "apps/api/src/pipeline/core/service.ts") {
    if ((source.match(/assertProjectAccessElevation\([^;]+"pipeline\.execute",\s*filters\)/g) ?? []).length < 3) {
      errors.push(`${file}: scheduled Pipeline reads, governance evaluation, and deploy must require pipeline.execute with an explicit target`);
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_job_operations.ts"
    && !source.includes('assertProjectAccessElevation(filters, "agent.execute", filters)')) {
    errors.push(`${file}: scheduled Agent enqueue must require agent.execute with an explicit target`);
  }
  if (file === "apps/api/src/platform/agents/platform_agent_job_execution.ts"
    && !source.includes('assertProjectAccessElevation(filters, "agent.execute", filters)')) {
    errors.push(`${file}: scheduled Agent execution must require agent.execute with an explicit target`);
  }
  if (file === "apps/api/src/platform/agents/platform_agent_registry_operations.ts"
    && !source.includes('assertProjectAccessElevation(filters, "agent.public-link.verify", filters)')) {
    errors.push(`${file}: public Agent Lite lookup must require its dedicated service capability and target`);
  }
  if (file === "apps/api/src/notepad/collaboration/platform_notepad_collaboration_project_bridge.ts") {
    for (const token of [
      "actorGroups: [...context.actorGroups]",
      "context.projectManage ? projectManageAccessElevation(context.principalId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Notepad collaboration projection must preserve signed user project authority (${token})`);
      }
    }
    if (source.includes("projectServiceAccessElevation")) {
      errors.push(`${file}: Notepad collaboration cannot replace the signed user with a service elevation`);
    }
  }
  if (file === "apps/api/src/code/providers/postgres_code.ts") {
    for (const token of [
      "project-bound repository writes require verified project access",
      "repository actor does not match verified project access",
      'projectAccessIsElevated(projectAccess, "resource.write",'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code project resources must retain server-verified user project access (${token})`);
      }
    }
    if (source.includes("projectServiceAccessElevation")) {
      errors.push(`${file}: user-driven Code repository writes cannot switch to a service elevation`);
    }
  }
  if (file === "apps/api/src/routes/code.ts") {
    if (!source.includes("projectAccess: access.accessOptions")
      || !source.includes("projectAccess: _projectAccess")) {
      errors.push(`${file}: Code routes must strip client project access and attach only the verified route result`);
    }
  }
  if ([
    "apps/api/src/routes/governed_write.ts",
    "apps/api/src/actions/evidence/outcome_evidence_resolver.ts",
    "apps/api/src/actions/evidence/outcome_evidence_catalog.ts"
  ].includes(file)) {
    if (!source.includes("propagatedProjectAccessElevation")) {
      errors.push(`${file}: governed evidence scope must preserve only server-issued project elevation evidence`);
    }
    if (/scope\??\.unrestricted|scope\.unrestricted/.test(source)) {
      errors.push(`${file}: governed evidence scope must not propagate a naked unrestricted boolean`);
    }
    if (file === "apps/api/src/routes/governed_write.ts") {
      const resourceGate = source.indexOf("await requireGovernedActionOntologyResourceViewAccess");
      const proposalCreate = source.indexOf("await proposals.create");
      if (resourceGate < 0 || proposalCreate < 0 || resourceGate > proposalCreate) {
        errors.push(`${file}: governed Action resources must be authorized before proposal creation`);
      }
      if (!source.includes("requireGovernedProposalActionResourceAccess")) {
        errors.push(`${file}: governed Action lifecycle mutations must refresh current Action resource access`);
      }
    }
  }
  if (file === "packages/shared/src/projects.ts") {
    for (const token of ["interface PlatformProjectStorageRecord", "interface PlatformProjectRecord extends PlatformProjectStorageRecord"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: canonical project storage must remain separate from request-principal access (${token})`);
      }
    }
    const storageRecord = interfaceBody(source, "PlatformProjectStorageRecord");
    const apiRecord = interfaceBody(source, "PlatformProjectRecord");
    if (/\b(role|effectiveAccess)\??\s*:/.test(storageRecord)
      || !/\brole\s*:/.test(apiRecord)
      || !/\beffectiveAccess\??\s*:/.test(apiRecord)) {
      errors.push(`${file}: role and effectiveAccess belong only to the API project view, never canonical storage`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_resources.ts") {
    for (const token of [
      "projectStorageRecord(project)",
      "role: _compatibilityRole",
      "effectiveAccess: _effectiveAccess",
      "payload: storedProject"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL project payloads must exclude response-derived authorization state (${token})`);
      }
    }
    if (/\bpayload\s*:\s*project\s*[,}]/.test(source)) {
      errors.push(`${file}: PostgreSQL project payloads must never serialize the API project view directly`);
    }
  }
  if (file === "apps/api/src/routes/projects.ts") {
    for (const token of [
      '"/api/projects/:projectId/ontology-access/:principalId"',
      "requireProjectAccessAdministration",
      "resolveProjectPrincipal",
      "projectOntologyAccessResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project ontology effective-access diagnostics must remain owner or project-manager governed (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/route_project_access.ts") {
    const accessStart = source.indexOf("const accessOptions: PlatformProjectAccessOptions");
    const accessEnd = source.indexOf("const project =", accessStart);
    const accessConstruction = accessStart >= 0
      ? source.slice(accessStart, accessEnd >= 0 ? accessEnd : source.length)
      : "";
    if (!accessConstruction.includes("actor,")
      || !accessConstruction.includes("actorGroups")
      || !accessConstruction.includes("unrestricted ? projectManageAccessElevation(actor)")) {
      errors.push(`${file}: elevated project access must preserve the verified actor and group identity`);
    }
  }
  if (file === "apps/foundry-web/src/shared/project-records.ts") {
    for (const token of [
      "effectiveAccess?.canWriteResources",
      "effectiveAccess?.canManageProject",
      "effectiveAccess?.canManageMembers",
      "projectEffectiveRole(project)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project UI authorization must consume server-derived effective access (${token})`);
      }
    }
    if (source.includes("project.role")
      || !source.includes("effectiveAccess?.canWriteResources === true")
      || !source.includes("effectiveAccess?.canManageProject === true")
      || !source.includes("effectiveAccess?.canManageMembers === true")
      || !source.includes('effectiveAccess?.role ?? "viewer"')) {
      errors.push(`${file}: project UI authorization must fail closed when server-derived effective access is absent`);
    }
  }
  if (file === "apps/foundry-web/src/features/files/project/ProjectWorkspaceView.tsx"
    && !source.includes("handleOntologyAccessCheck(resource)")) {
    errors.push(`${file}: project effective-access checks must forward the selected ontology resource target`);
  }
  if (file === "apps/foundry-web/src/features/files/project/ProjectOverviewDetailsPanel.tsx"
    && !source.includes("onOntologyAccessCheck: (resource?: ResourceOption) => void")) {
    errors.push(`${file}: project effective-access panel must preserve the selected ontology resource contract`);
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_project_resource_tools.ts"
    && (!source.includes('project.effectiveAccess?.role ?? "viewer"') || source.includes(": project.role"))) {
    errors.push(`${file}: project resource tools must not report authority from the compatibility project role`);
  }
  if (file === "apps/api/src/platform/agents/platform_agent_awareness_common.ts"
    && source.includes("project?.role")) {
    errors.push(`${file}: Agent project awareness must not report authority from the compatibility project role`);
  }
  if (file === "apps/api/src/workflow_lineage/workflow_lineage_service.ts") {
    const start = source.indexOf("function canWriteWorkflowLineage");
    const end = source.indexOf("function workflowLineageRelationshipsKernel", start);
    const writeGate = start >= 0 ? source.slice(start, end >= 0 ? end : source.length) : "";
    if (!writeGate.includes('permissions.has("platform.admin")')
      || writeGate.includes('roles.has("admin")')
      || writeGate.includes('roles.has("platform-admin")')) {
      errors.push(`${file}: Workflow Lineage writes must use canonical permissions, never legacy role strings`);
    }
  }
  if (file === "apps/api/src/platform/assets/platform_asset_graph_visibility.ts") {
    const start = source.indexOf("function principalCanReadRestricted");
    const end = source.indexOf("function nodeVisibilityDecision", start);
    const visibilityGate = start >= 0 ? source.slice(start, end >= 0 ? end : source.length) : "";
    if (!visibilityGate.includes('permissions: ["asset-graph:*", "asset-graph:read:restricted"]')
      || visibilityGate.includes("roles:")) {
      errors.push(`${file}: restricted asset graph visibility must use canonical permissions, never legacy role strings`);
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/shared/access.ts") {
    if (!source.includes("permissions.has(PLATFORM_ADMIN_PERMISSION)") || source.includes('roles.has("platform-admin")')) {
      errors.push(`${file}: Control Panel authorization must consume effective permissions, never raw role strings`);
    }
  }
  if (file === "apps/api/src/platform/objects/platform_project_dataset_objects.ts") {
    if (!source.includes("accessCanUseFullObjectScope(access)")) {
      errors.push(`${file}: project dataset reads must not elevate caller-selected all scope without platform-admin authority`);
    }
    if (source.includes('access?.scope === "all"')) {
      errors.push(`${file}: raw all-scope input must not mint project service elevation`);
    }
  }
  if (file === "apps/api/src/platform/objects/platform_object_saved_sets.ts") {
    if (!source.includes('access?.scope === "all" && !accessCanUseFullObjectScope(access)')) {
      errors.push(`${file}: object service scope propagation must reject unprivileged all-scope access`);
    }
  }
  if (file === "apps/api/src/actions/registry/service.ts") {
    if (!source.includes('scope.scope === "all" && accessCanUseFullObjectScope(access)')) {
      errors.push(`${file}: full Action registry scope must require verified platform-admin authority inside the service boundary`);
    }
    if (source.includes('if (scope.scope === "all") return true')) {
      errors.push(`${file}: raw all-scope Action input must not expose project-scoped definitions`);
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_semantic_search_execution.ts") {
    if (source.includes("runtime.objects.rebuildIndex")) {
      errors.push(`${file}: request-scoped Logic semantic search must not trigger tenant Object Index rebuilds`);
    }
  }
  if (file === "apps/api/src/platform/objects/platform_object_index_materialization.ts") {
    if (!source.includes("objectFullScopeServiceAccess(")
      || !source.includes('"object-index-materialization"')
      || source.includes('{ mode: "read", scope: "all" }')) {
      errors.push(`${file}: tenant Object Index rebuilds must use issued named-service full-scope access`);
    }
  }
  if (file === "apps/api/src/routes/foundry_config.ts") {
    for (const token of [
      "foundryConfigDraftUsesOntologyGovernance",
      "requireFoundryConfigOntologyProjectAccess",
      'capability: OntologyProjectCapability = "edit"',
      'draftId, scope, "publish"',
      'draftId, scope, "review"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ontology draft edit, review, and publish transitions must use explicit capability gates (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/pipeline.ts") {
    for (const token of [
      "resolveRouteOntologyProjectAccess",
      "ontologyAccess.capabilities",
      "access.principalSource",
      "ontologyAuthorization"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline ontology publication must pass server-resolved principal capabilities (${token})`);
      }
    }
  }
  if (file === "apps/api/src/pipeline/core/service.ts") {
    const authorizationGate = source.indexOf("requirePipelineOntologyAuthorization(request.deployedBy");
    const execution = source.indexOf("executePipelineDeployment", authorizationGate);
    if (!source.includes("pipelineDeploymentRequiresOntologyPublication")
      || authorizationGate < 0
      || execution < 0
      || authorizationGate > execution) {
      errors.push(`${file}: Pipeline ontology authorization must fail closed before deployment execution`);
    }
  }
  if (file === "apps/api/src/routes/marketplace_installation_routes.ts") {
    for (const token of [
      "resolveRouteOntologyProjectAccess",
      "ontologyAccess.capabilities",
      "access.principalSource",
      "ontologyAuthorization"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace ontology uninstall must pass server-resolved edit capability (${token})`);
      }
    }
    if (!source.includes("access.accessOptions")) {
      errors.push(`${file}: interactive Marketplace operations must propagate server-verified project access`);
    }
  }
  if (file.startsWith("apps/api/src/marketplace/installers/marketplace_")
    && file.endsWith("_resource_installer.ts")
    && source.includes("MarketplaceProjectAccessRuntimeContext")) {
    if (!source.includes("marketplaceProjectAccess(")) {
      errors.push(`${file}: Marketplace installer must require server-supplied project authority`);
    }
    if (source.includes("projectServiceAccessElevation")) {
      errors.push(`${file}: Marketplace installer cannot mint its own project service elevation`);
    }
  }
  if (file === "apps/api/src/marketplace/products/marketplace_project_file_authoring.ts") {
    if (!source.includes("marketplaceProjectAccess(")
      || source.includes("projectServiceAccessElevation")) {
      errors.push(`${file}: Marketplace project-file authoring must preserve interactive project authority`);
    }
  }
  if (file === "apps/api/src/routes/marketplace.ts"
    && !source.includes("access.accessOptions")) {
    errors.push(`${file}: Marketplace authoring must propagate server-verified project access`);
  }
  if (file === "apps/api/src/core/runtime/control_plane_services.ts") {
    const authorizationGate = source.indexOf("requireMarketplaceUninstallOntologyAuthorization(");
    const draftCreation = source.indexOf("createFoundryConfigDraft(appRoot", authorizationGate);
    if (authorizationGate < 0 || draftCreation < 0 || authorizationGate > draftCreation) {
      errors.push(`${file}: Marketplace uninstall must authorize ontology edits before creating its governed request draft`);
    }
    const operationAccessCount = (source.match(/requireMarketplaceProjectOperationAccess\s*\(/g) ?? []).length;
    const projectAccessCount = (source.match(/marketplaceProjectAccess\s*\(\{\s*projectAccess\s*\}\)/g) ?? []).length;
    if (operationAccessCount < 5 || projectAccessCount < 4) {
      errors.push(`${file}: Marketplace lifecycle operations must authorize server-issued project access before persisted side effects`);
    }
  }
  if (file === "apps/api/src/marketplace/uninstall/marketplace_uninstall_reconciliation.ts") {
    const authorizationGate = source.indexOf("requireRecordedMarketplaceUninstallOntologyAuthorization(");
    const cleanupCreation = source.indexOf("createOntologyResourcesDeleteDraft(", authorizationGate);
    if (authorizationGate < 0 || cleanupCreation < 0 || authorizationGate > cleanupCreation) {
      errors.push(`${file}: Marketplace reconciliation must verify persisted ontology authorization before cleanup draft creation`);
    }
    for (const token of [
      "projectServiceAccessElevation(",
      '"marketplace-uninstall",',
      '"reconcile governed Marketplace uninstall"',
      "context: { ...context, projectAccess }",
      "marketplaceProjectAccess(scope.context)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace uninstall reconciliation must use one registered service authority (${token})`);
      }
    }
    if (/\.\.\.projectServiceAccessElevation[\s\S]{0,300}actor:\s*scope\.reconciledBy/.test(source))
      errors.push(`${file}: Marketplace uninstall project reads cannot overwrite the registered service actor`);
  }
  if (file === "apps/api/src/routes/data_connection_source_routes.ts") {
    const deleteRoute = source.indexOf('request.method === "DELETE" && sourceDeleteMatch');
    const authorizeDelete = source.indexOf('context.projects.authorizeResource(', deleteRoute);
    const credentialCleanup = source.indexOf('context.dataConnection.deleteSourceCredential(', deleteRoute);
    const scheduleCleanup = source.indexOf('context.dataConnection.deleteSourceSyncSchedules(', deleteRoute);
    const resourceDelete = source.indexOf('context.projects.deleteResource(', deleteRoute);
    if (deleteRoute < 0
      || authorizeDelete < deleteRoute
      || credentialCleanup < authorizeDelete
      || scheduleCleanup < credentialCleanup
      || resourceDelete < scheduleCleanup) {
      errors.push(`${file}: Data Connection source deletion must authorize the exact resource before cleanup side effects`);
    }
  }
  if (file === "apps/api/src/server.ts") {
    const attachmentAccessBinding = source.indexOf("actionAttachmentCleanupScheduler.attachObjectAccessResolver");
    const materializationAccessBinding = source.indexOf("materializationWorkerScheduler.attachObjectSecurityPrincipalResolver");
    const schedulerStart = source.indexOf("startPlatformRuntimeSchedulersIfEnabled(runtime)");
    for (const token of [
      "auth.resolveObjectSecurityPrincipal",
      "createActionAttachmentObjectAccessResolver"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: attachment cleanup startup must refresh current identity and project access (${token})`);
      }
    }
    if (attachmentAccessBinding < 0 || schedulerStart < 0 || attachmentAccessBinding > schedulerStart) {
      errors.push(`${file}: attachment cleanup access resolver must be attached before background schedulers start`);
    }
    if (materializationAccessBinding < 0 || schedulerStart < 0 || materializationAccessBinding > schedulerStart) {
      errors.push(`${file}: materialization access resolver must be attached before background schedulers start`);
    }
  }
  if (file === "apps/api/src/routes/objects.ts") {
    const start = source.indexOf('url.pathname === "/api/objects/security/explain"');
    const end = source.indexOf("if (request.method", start + 1);
    const explanationRoute = start >= 0 ? source.slice(start, end >= 0 ? end : source.length) : "";
    if (!explanationRoute.includes("requireObjectSecurityManagementAccess")
      || !source.includes("resolveRouteOntologyProjectAccess")
      || !source.includes("resolved.capabilities.manageObjectSecurity")
      || explanationRoute.includes("principalCanManageObjectSetPolicies(actor)")) {
      errors.push(`${file}: object-security explanation must use project-scoped ontology.object-security.manage authorization`);
    }
  }
  if (file === "apps/api/src/actions/attachments/action_attachment_object_access_resolver.ts") {
    for (const token of [
      "resolvePrincipal",
      "options.projects.getProject",
      "PLATFORM_PERMISSION_PLATFORM_ADMIN",
      "PLATFORM_PERMISSION_PROJECT_MANAGE",
      'scope: "project"',
      'mode: "read"',
      "principal"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: attachment background authorization must refresh identity and project ACL (${token})`);
      }
    }
    if (source.includes('roles: ["admin"]') || source.includes('roles: ["security"]')) {
      errors.push(`${file}: attachment background authorization must not use legacy role-name bypasses`);
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_object_event_replay_materialization.ts") {
    for (const token of [
      "resolveObjectSecurityPrincipal",
      "requester is no longer active",
      "requester does not match the current principal",
      'source: "project_acl"',
      "principal,"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: historical replay must refresh current principal and project proof (${token})`);
      }
    }
    if (source.includes("principal: { id: actor }")) {
      errors.push(`${file}: historical replay must not authorize execution from a stale actor string`);
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_object_index_materialization.ts") {
    for (const token of [
      "resolveObjectSecurityPrincipal",
      "authorization refresh is unavailable",
      "requester is no longer active",
      "requester does not match the current principal",
      'scope: "project"',
      "principal,"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project Object Index rebuild must refresh its current requester (${token})`);
      }
    }
    if (source.includes("principal: { id: job.createdBy }")) {
      errors.push(`${file}: project Object Index rebuild must not authorize from a stale createdBy string`);
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_project_dataset_objects.ts") {
    if (!source.includes("access.principal.groups") || !source.includes("actorGroups")) {
      errors.push(`${file}: project dataset object reads must preserve current group-derived project access`);
    }
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_tool_helpers.ts") {
    const start = source.indexOf("export function objectAccessFromAgentInput(");
    const end = source.indexOf("export function platformSearchScopeFromAgentInput", start);
    const objectAccess = start >= 0 ? source.slice(start, end >= 0 ? end : source.length) : "";
    const projectStart = source.indexOf("export function platformSearchScopeFromAgentInput");
    const projectEnd = source.indexOf("export function agentIdFromAgentInput", projectStart);
    const projectAccess = projectStart >= 0 ? source.slice(projectStart, projectEnd >= 0 ? projectEnd : source.length) : "";
    for (const token of [
      "verifiedAgentObjectAccess(input)",
      "agentObjectReadAccess(",
      "server-owned authorization context"
    ]) {
      if (!objectAccess.includes(token)) {
        errors.push(`${file}: Agent tools must derive object access only from server-owned context (${token})`);
      }
    }
    if (objectAccess.includes("credentialActor") || objectAccess.includes('source: "verified_session"')) {
      errors.push(`${file}: Agent object access must not be reconstructed from serializable tool arguments`);
    }
    for (const token of [
      "verifiedAgentObjectAccess(input)",
      "server-owned authorization context",
      "server-verified project scope"
    ]) {
      if (!projectAccess.includes(token)) {
        errors.push(`${file}: Agent project and search access must use server-owned context (${token})`);
      }
    }
    if (projectAccess.includes("credentialActor")) {
      errors.push(`${file}: Agent project and search access must not trust serialized credentialActor fields`);
    }
    const providerStart = source.indexOf("export function agentRuntimeProviderActorFromAgentInput");
    const providerEnd = source.indexOf("export function projectIdsFromAgentInput", providerStart);
    const providerAndTenantAccess = providerStart >= 0
      ? source.slice(providerStart, providerEnd >= 0 ? providerEnd : source.length)
      : "";
    if (
      !providerAndTenantAccess.includes("verifiedAgentObjectAccess(input)")
      || !providerAndTenantAccess.includes("server-owned authorization context")
      || providerAndTenantAccess.includes("credentialActor")
    ) {
      errors.push(`${file}: Agent provider and tenant identity must use only server-owned context`);
    }
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_catalog_tools.ts") {
    const start = source.indexOf("function assetGraphVisibilityFromAgentInput");
    const end = source.indexOf("function assetGraphQueryFromAgentInput", start);
    const visibility = start >= 0 ? source.slice(start, end >= 0 ? end : source.length) : "";
    for (const token of [
      "verifiedAgentObjectAccess(input)",
      "principalHasAnyRoleOrPermission",
      'requestedMode === "full" && canReadRestricted'
    ]) {
      if (!visibility.includes(token)) {
        errors.push(`${file}: Agent asset-graph full visibility must come from the verified principal (${token})`);
      }
    }
    if (visibility.includes("credentialActor") || visibility.includes("record.permissions") || visibility.includes("record.roles")) {
      errors.push(`${file}: Agent asset-graph visibility must not trust serialized roles or permissions`);
    }
  }
  if (file === "apps/api/src/actions/execution/data_connection_function_edit_plan_applier.ts") {
    if (source.includes("principal: { id: context.actor }")) {
      errors.push(`${file}: Function link deletion must not reconstruct object access from an actor string`);
    }
    for (const token of [
      "__deferred_until_authorized_execution__",
      "if (!executionAccess)",
      "{ ...executionAccess, mode: \"read\" }"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Function link deletion must defer object resolution to authorized execution (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/ontology/ontology_registry_read_model.ts") {
    for (const token of [
      "projects.getProject(projectId",
      "project = response.project",
      "if (!project)",
      "ontology project access is forbidden",
      "actor: user.userId",
      "actorGroups: user.groups"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project-scoped ontology metadata reads must verify current project access (${token})`);
      }
    }
    for (const token of [
      "projectPrincipalOntologyResourceCapabilities",
      'canView("object_type"',
      'canView("link_type"',
      '.has("view")'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ontology metadata reads must enforce per-resource view access (${token})`);
      }
    }
    if (source.includes("projectManageAccessElevation") || source.includes("projectPermissionAccessElevation")) {
      errors.push(`${file}: project managers and platform administrators must not bypass ontology resource view ACLs`);
    }
  }
  if (file === "apps/api/src/routes/ontology/ontology_project_access.ts") {
    for (const token of [
      "OntologyProjectResourceTarget",
      "projectPrincipalOntologyResourceCapabilities",
      "resourceAllows(PLATFORM_PERMISSION_ONTOLOGY_EDIT)",
      "resourceAllows(PLATFORM_PERMISSION_ONTOLOGY_REVIEW)",
      "resourceAllows(PLATFORM_PERMISSION_ONTOLOGY_PUBLISH)",
      "resourceAllows(PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ontology mutations must intersect project grants with per-resource access (${token})`);
      }
    }
    for (const token of [
      "requireRouteOntologyProjectResourcesAccess",
      "resolveRouteOntologyProjectResourceVisibility",
      "dedupeOntologyProjectResourceTargets",
      'capabilities.has("view")'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: bulk ontology authorization must remain one-request scoped and fail closed (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/foundry_config.ts") {
    for (const token of [
      "ontologyProjectTargetsFromDraft",
      "ontologyResourceDeleteTargets",
      'request.actionTypeIds.map((resourceId) => ({ resourceKind: "action_type"',
      "requireFoundryConfigOntologyProjectResourcesAccess",
      "foundryConfigWorkspaceForVisibleDrafts",
      "listVisibleFoundryConfigDrafts",
      "foundry config draft resource was not found"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config must enforce ontology ACLs across batch writes and metadata reads (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/projects.ts") {
    for (const token of [
      "/api/projects/:projectId/ontology-resources/:resourceKind/:resourceId/access-policy",
      "expectedPolicyRevision",
      "ontologyResourceAccessResponse",
      "resolveOntologyResourceGrantPrincipals",
      "resolveProjectMemberPrincipal",
      "normalizeProjectOntologyResourceAccess",
      "ontology resource access must use the dedicated access-policy endpoint",
      "ontologyResourceOwnedByProject",
      "projectOntologyResourceInventory",
      "requireProjectOntologyResourceInventoryEntry"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project routes must expose a concurrency-safe ontology resource ACL administration boundary with identity-validated grants (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/projects/platform_project_resource_persistence.ts") {
    if (!source.includes("expectedUpdatedAt?: string | null")) {
      errors.push(`${file}: project writes must carry an atomic persistence version expectation`);
    }
    if (!source.includes('kind: "project-ontology-resource-access.replace"')
      || !source.includes("expectedRevision: number | null")) {
      errors.push(`${file}: ontology resource ACL writes must carry an independent policy revision expectation`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_resources.ts") {
    for (const token of [
      "where platform_projects.updated_at = $17::timestamptz",
      "PlatformPersistenceConflictError",
      "conditional project upserts must use the atomic single-row write path",
      "replacePostgresProjectOntologyResourceAccess",
      "and revision = $10::bigint",
      "resource_id_key = lower($6)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL project updates must compare versions inside the write transaction (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/projects/platform_projects.ts") {
    for (const token of [
      "updateOntologyResourceAccessPolicy",
      "project.ontology-resource-access.updated",
      "expectedPolicyRevision",
      'kind: "project-ontology-resource-access.replace"',
      "hydrateOntologyResourceAccess"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ontology resource ACL updates must be isolated, concurrent, and audited (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/files/project/ProjectOntologyResourceAccessManager.tsx") {
    for (const token of [
      "PLATFORM_PROJECT_ONTOLOGY_RESOURCE_CAPABILITIES",
      "expectedPolicyRevision",
      "resourceKind",
      "resourceAccess.decisions"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ontology resource ACL administration must expose resource grants and effective decisions (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/projects.ts") {
    for (const token of [
      "PlatformProjectOntologyResourceAccessPolicy",
      "PlatformProjectOntologyResourceGrant",
      "PLATFORM_PROJECT_ONTOLOGY_RESOURCE_KINDS",
      '"action_type"',
      '"ontology_code_repository"',
      '"view"',
      "ontologyResourceAccess?",
      "policyRevision"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project contracts must preserve authoritative ontology resource ACLs (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/projects/platform_project_model.ts") {
    for (const token of [
      "normalizeProjectOntologyResourceAccess",
      "projectPrincipalOntologyResourceCapabilities",
      'inheritance === "project"',
      "request.ontologyResourceAccess"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project persistence must normalize and evaluate ontology resource ACLs (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/shared/foundry-model.ts") {
    if (!hasObjectTypeSecurityDraftSerialization(source)) {
      errors.push(`${file}: object type drafts must preserve authoritative object and property security policies`);
    }
    return;
  }
  if (file === "packages/shared/src/objects.ts") {
    for (const token of [
      "PlatformPrincipal",
      "PlatformObjectProviderLineage",
      "PlatformObjectSourceReference",
      "PlatformObjectSetAccessDecision",
      "PlatformObjectSetAccessRequest",
      "PlatformObjectSetPrincipal",
      "PlatformObjectDatasourceAccessProof",
      "datasourceAccess?: PlatformObjectDatasourceAccessProof",
      "PlatformObjectSecurityDecision",
      "PlatformObjectSecurityExplainResponse",
      "PlatformObjectSetPolicyDescriptor",
      "PlatformObjectSetPolicyRegistryResponse",
      "PlatformObjectSetPolicyResponse",
      "PlatformObjectSetPolicySaveRequest",
      "PlatformObjectSetPolicyStatus",
      "PlatformObjectSetLineage",
      "PlatformSavedObjectSetRecord",
      "PlatformObjectProviderMetadata",
      "PlatformObjectProviderRegistryResponse",
      "PlatformObjectRecordResponse",
      "PlatformObjectQueryResponse extends PageEnvelope<PlatformObjectRecord, string>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared object contracts must define ${token}`);
      }
    }
    if (publicObjectQueryExposesSecurityPlan(source)) {
      errors.push(`${file}: public object query requests must not expose the server-owned object security plan`);
    }
    return;
  }
  if (file === "apps/api/src/platform/logic/platform_logic_object_query_reader.ts") {
    for (const token of ["objects.query(", "response.page.nextCursor", "logic_object_query_cursor_stalled"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic object scans must use complete read-only cursor pagination (${token})`);
      }
    }
    if (source.includes("objects.objectSet(")) {
      errors.push(`${file}: Logic Function reads must not materialize ObjectSets`);
    }
    return;
  }
  if (file === "packages/shared/src/identity.ts") {
    for (const token of [
      "PlatformPrincipal",
      "PlatformPrincipalSource",
      "PlatformIdentityCredentialSource",
      "PlatformIdentityProviderMode",
      "PlatformIdentitySessionDescriptor",
      "PlatformIdentitySessionTokenFormat",
      "PlatformPrincipalResolutionInput",
      "PlatformIdentityStatusResponse",
      "PlatformPrincipalResponse",
      "PlatformAuthUser",
      "PlatformAuthSession",
      "PlatformAuthStatusResponse",
      "PlatformAuthSessionResponse",
      "PlatformAuthSessionStartResponse",
      "PlatformAuthLoginResponse",
      "PlatformAuthLogoutResponse",
      "PlatformAuthPasswordChangeResponse",
      "roles?: string[]",
      "permissions?: string[]",
      "source?: PlatformPrincipalSource"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared identity contract must define platform principal token ${token}`);
      }
    }
    return;
  }
  if (file === "apps/api/src/platform/identity/platform_auth_model.ts") {
    if (!source.includes("#shared/identity")) {
      errors.push(`${file}: Platform auth public DTOs must come from #shared/identity`);
    }
    for (const token of [
      "export interface PlatformAuthUser",
      "export interface PlatformAuthSession {",
      "export interface PlatformAuthStatusResponse",
      "export interface PlatformAuthSessionResponse",
      "export interface PlatformAuthLoginResponse",
      "export interface PlatformAuthSessionStartResponse",
      "export interface PlatformAuthLogoutResponse",
      "export interface PlatformAuthPasswordChangeResponse"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Platform auth model must not duplicate public auth DTOs locally (${token})`);
      }
    }
    for (const token of [
      "Promise<PlatformAuthLogoutResponse>",
      "Promise<PlatformAuthUsersResponse>",
      "Promise<PlatformAuthUserResponse>",
      "Promise<PlatformAuthPasswordChangeResponse>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Platform auth service must expose shared response DTO ${token}`);
      }
    }
    for (const token of [
      "logout(request: IncomingMessage): Promise<{ ok: true }>",
      "listUsers(actor: PlatformAuthUser): Promise<{ ok: true; users: PlatformAuthUser[] }>",
      "createUser(request: PlatformAuthCreateUserRequest, actor: PlatformAuthUser): Promise<{ ok: true; user: PlatformAuthUser }>",
      "updateUser(userId: string, request: PlatformAuthUpdateUserRequest, actor: PlatformAuthUser): Promise<{ ok: true; user: PlatformAuthUser }>",
      "changePassword(request: IncomingMessage, body: PlatformAuthChangePasswordRequest): Promise<{ ok: true }>"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Platform auth service must not expose anonymous success responses (${token})`);
      }
    }
    if (!source.includes("authorizationModel(actor: PlatformAuthUser): Promise<PlatformAuthAuthorizationModelResponse>")) {
      errors.push(`${file}: authorization model access must require an authenticated actor`);
    }
  }
  if (file === "apps/api/src/platform/identity/platform_auth_service_access.ts") {
    for (const token of [
      "authorizationModel: async (actor)",
      "PLATFORM_PERMISSION_AUTH_USERS_MANAGE",
      "authorization model permission is required"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: authorization model access must be gated by user management permission (${token})`);
      }
    }
    const authorizeStart = source.indexOf("authorizeRequest: async");
    const authorizeEnd = source.indexOf("listEvents: async", authorizeStart);
    const authorizeBoundary = authorizeStart >= 0
      ? source.slice(authorizeStart, authorizeEnd >= 0 ? authorizeEnd : source.length)
      : "";
    if (authorizeBoundary.includes("platformAuthStatus") || authorizeBoundary.includes("warning:")) {
      errors.push(`${file}: anonymous authentication failures must not expose status, counts, persistence, or configuration detail`);
    }
  }
  if (file === "apps/api/src/routes/auth.ts") {
    if (!source.includes("#shared/identity")) {
      errors.push(`${file}: auth routes must type public API contracts from #shared/identity`);
    }
    for (const token of [
      "PlatformAuthStatusResponse",
      "PlatformAuthSessionResponse",
      "PlatformAuthSessionStartResponse",
      "PlatformAuthLogoutResponse",
      "PlatformAuthPasswordChangeResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: auth routes must type API responses with shared identity DTO ${token}`);
      }
    }
    for (const token of [
      "sendJson(response, {\\n        ok: true",
      "sendJson(response, { ok: true })",
      "sendJson(response, await auth."
    ]) {
      if (source.includes(token.replaceAll("\\n", "\n"))) {
        errors.push(`${file}: auth routes must not send anonymous successful auth responses inline (${token})`);
      }
    }
    if (!source.includes("handleAuthAdministrationRoutes(request, response, url, auth)")) {
      errors.push(`${file}: auth routes must delegate platform identity administration to auth_administration.ts`);
    }
  }
  if (file === "apps/api/src/routes/auth_administration.ts") {
    if (!source.includes("#shared/identity")) {
      errors.push(`${file}: auth administration routes must type public API contracts from #shared/identity`);
    }
    for (const token of [
      "PlatformAuthAuthorizationModelResponse",
      "PlatformAuthUsersResponse",
      "PlatformAuthUserResponse",
      "PlatformAuthGroupsResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: auth administration routes must type API responses with shared identity DTO ${token}`);
      }
    }
    if (!source.includes("requireRouteUser")
      || !source.includes("const actor = await requireRouteUser(request, auth);")
      || !source.includes("await auth.authorizationModel(actor)")) {
      errors.push(`${file}: authorization model route must resolve an authenticated actor before calling the auth service`);
    }
  }
  if (file === "apps/api/src/routes/auth_service_account_routes.ts") {
    if (!source.includes("#shared/identity")) {
      errors.push(`${file}: service-account routes must type public API contracts from #shared/identity`);
    }
    for (const token of [
      "PlatformAuthServiceAccountsResponse",
      "PlatformAuthServiceAccountResponse",
      "PlatformAuthServiceAccountDeleteResponse",
      "PlatformAuthApiKeysResponse",
      "PlatformAuthApiKeyCreateResponse",
      "PlatformAuthApiKeyRevokeResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: service-account routes must type API responses with shared identity DTO ${token}`);
      }
    }
  }
  if (file === "apps/api/src/routes/code.ts") {
    for (const token of [
      'url.pathname === "/api/code/workspaces"',
      'url.pathname === "/api/code/repository-templates"',
      "requireRouteUser",
      "stripClientRepositoryScope",
      "projectBinding: _projectBinding",
      "resourceId: _resourceId",
      "resourceType: _resourceType"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: code repository routes must guard metadata and strip client-supplied project binding (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/code_build_debug_routes.ts") {
    for (const token of [
      'url.pathname === "/api/code/builds"',
      'matchRoutePath(url, "/api/code/builds/:buildId")',
      "requireRoutePermission",
      "PLATFORM_PERMISSION_PLATFORM_ADMIN",
      "code global build access requires platform admin permission"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: global code build routes must require platform admin permission (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/foundry_code.ts") {
    for (const token of [
      'url.pathname === "/api/foundry-code/builds"',
      'matchRoutePath(url, "/api/foundry-code/builds/:buildId")',
      "requireRoutePermission",
      "PLATFORM_PERMISSION_PLATFORM_ADMIN",
      "foundry code global build access requires platform admin permission"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: global foundry code build routes must require platform admin permission (${token})`);
      }
    }
    for (const token of [
      'url.pathname === "/api/foundry-code/workspaces"',
      "requireRouteUser"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: foundry code workspace metadata must require a verified session (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/model_studio.ts") {
    for (const token of [
      'url.pathname === "/api/model-studio/runtime"',
      "requireRouteUser"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: model studio runtime metadata must require a verified session (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/tools.ts") {
    for (const token of [
      "requireUnscopedToolResultAccess",
      "PLATFORM_PERMISSION_PLATFORM_ADMIN",
      "unscoped tool result access requires platform admin permission",
      "if (!requiresScopedToolResult(record))"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: unscoped tool result reads must require platform admin permission (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/workshop.ts") {
    for (const token of [
      'url.pathname === "/api/workshop/bindings"',
      "await requireRouteUser(request, context.auth)",
      "await requireWorkshopProjectAccess(request, context, filters, \"read\")",
      "projectId: filters.projectId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: workshop bindings must require verified project access when scoped (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/types.ts") {
    if (!source.includes("#shared/identity")) {
      errors.push(`${file}: foundry-web auth DTOs must be re-exported from #shared/identity`);
    }
    for (const token of [
      "export type PlatformAuthUser =",
      "export type PlatformAuthStatusResponse =",
      "export type PlatformAuthSessionResponse ="
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: foundry-web must not duplicate auth API DTOs locally (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/asset_graph.ts") {
    for (const token of [
      '"object_provider"',
      '"objects.providers"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared asset graph contracts must include object provider lineage token ${token}`);
      }
    }
    return;
  }
  if (file === "apps/api/src/ontology/platform_ontology_registry.ts") {
    for (const token of [
      "PlatformOntologyRegistryProvider",
      "OntologyRegistryResponse",
      "createRuntimeOntologyRegistryProvider",
      "PlatformOntologyOverlayStore",
      "overlays.apply"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform ontology registry provider boundary must define ${token}`);
      }
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_object_provider.ts") {
    for (const token of [
      "PlatformObjectProviderDefinition",
      "PlatformObjectProviderLinkResolver",
      "PlatformObjectProviderLinkContext",
      "materializePlatformObjectRecords",
      "platformObjectRecordId",
      "lineage?: PlatformObjectProviderLineage",
      "providerId",
      "dataConnectionSourceId",
      "sourceInstanceId",
      "providerVersion"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform object provider boundary must define ${token}`);
      }
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_object_service.ts") {
    for (const token of [
      "objectSetAccessDecision",
      "PlatformObjectSetAccessDeniedError",
      "./platform_object_set_access.js",
      "PlatformObjectIndex",
      "InMemorySavedObjectSetStore",
      "saveObjectSetPolicy",
      "indexedMembership",
      "queryIndexedObjects",
      "queryIndexedObjectSet",
      "PlatformObjectIndexReadRequiredError",
      "getIndexedObject",
      "traverseIndexedLinks",
      "recordsForSavedObjectSet",
      "PlatformObjectProviderRegistryScope",
      "providerRegistryForScope",
      "validateOntologyProviders",
      "parseOntologyProjectDatasetDataSourceId",
      "securityPushdown",
      "canPushSecurity",
      "supportsObjectSecurityPushdown",
      "securePlatformObjectRecords",
      "sourceSecurity",
      "linkedSecurity",
      "authorizePlatformObjectRecord",
      "explainSecurity",
      "objectSecurityExplainResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform object service facade must wire ObjectSet token ${token}`);
      }
    }
    for (const token of [
      "function publicObjectSetPolicy",
      "function principalHasObjectSetAccess",
      "function requiredObjectSetPermissions"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: ObjectSet policy logic must live in platform_object_set_access.ts, not the object service`);
      }
    }
    for (const token of [
      "authorizedSourceRecords",
      "await index.records(access)"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: persisted Object Service online reads must fail closed instead of scanning canonical source records (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_object_index_persistence.ts") {
    for (const token of [
      "supportsObjectSecurityPushdown?: true",
      "security: PlatformObjectIndexSecurityPlan",
      "kind: \"object_security\"",
      "objectTypes: OntologyObjectTypeDefinition[]",
      "datasourceAccess?",
      "kind: \"object_security_disabled\"",
      "reason: \"registry_not_configured\" | \"trusted_maintenance\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object Index persistence must keep the object security plan server-owned and capability-gated (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_tenant.ts") {
    for (const token of [
      "foundry.object_security_plan",
      "sourceSecurity?",
      "linkedSecurity?",
      "postgresObjectSecurityContext",
      "Object-security plans in one PostgreSQL statement must share one authoritative principal context",
      "set_config('foundry.object_security_plan', '', false)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL checkout and cleanup must bind one fail-closed Object Security principal (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/schema/baseline/zz_object_security_rls.sql") {
    for (const token of [
      "platform_current_object_security_plan",
      "platform_object_security_allows",
      "platform_object_link_row_allows",
      "platform_indexed_objects_object_select",
      "platform_active_indexed_objects_object_select",
      "platform_object_links_object_select",
      "platform_active_object_links_object_select",
      "platform_indexed_object_spatial_points_object_select",
      "platform_indexed_object_spatial_shapes_object_select",
      "platform_indexed_object_spatial_tracks_object_select",
      "security_invoker = true",
      "set row_security = on"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object Security must remain database-enforced across every object projection (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_query.ts") {
    for (const token of [
      "postgresObjectSecurityPredicate",
      "postgresObjectSecurityPredicate(options.security, params)",
      "where.push(securityPredicate)",
      "options.security.kind === \"object_security_disabled\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Object Index reads and count shortcuts must honor server-owned object security (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_history.ts") {
    for (const token of [
      'postgresObjectSecurityPredicate(options.security, coverageParams, "objects")',
      'postgresObjectSecurityPredicate(options.security, params, "objects")',
      'postgresObjectSecurityPredicate(options.security, recordParams, "objects")'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Object Index history and spatial windows must apply server-owned object security (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_object_security_sql.ts") {
    for (const token of [
      "postgresObjectSecurityPredicate",
      "principalRequirementsAllow",
      "conditionUsesRetiredPrincipalAuthority",
      "if (!security) return \"false\"",
      "if (!security.objectTypes.length) return \"false\"",
      "policy.principalRequirements?.roleIds?.length",
      "policy.principalRequirements?.permissionIds?.length",
      "MAX_DEPTH",
      "MAX_NODES",
      "params.push"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL object-security compilation must remain parameterized, bounded, and principal-aware (${token})`);
      }
    }
    if (source.includes("principalHasAnyRoleOrPermission")
      || source.includes('permissions: ["platform.admin"]')
      || source.includes('roles: ["admin", "security"]')) {
      errors.push(`${file}: no account role or platform permission may bypass SQL object or property security evaluation`);
    }
    return;
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_object_services.ts") {
    for (const token of [
      "export interface PlatformObjectService",
      "aggregateLinks?",
      "indexRebuildPreflight?",
      "listObjectSetPolicies?",
      "saveObjectSetPolicy?",
      "validateOntologyProviders?",
      "rebuildProjectIndex?",
      "explainSecurity?"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: canonical PlatformObjectService contract must own ${token}`);
      }
    }
    return;
  }
  if (file === "apps/api/src/core/runtime/runtime_business_capability_validation.ts") {
    if (!source.includes("validateOntologyProviders") || source.includes("objects.validateOntology(ontology)")) {
      errors.push(`${file}: capability validation must use provider-registry validation and must not load the full Object Index record plane`);
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_object_saved_sets.ts") {
    for (const token of [
      "PlatformObjectSetLineage",
      "PlatformObjectSetAccessDecision",
      "objectSetLineage",
      "objectSetLineageVersion",
      "objectSetAccessDecision",
      "objectSetPolicyRegistryResponse",
      "lineageVersion",
      "securityPolicyId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: saved ObjectSet model must preserve lineage and access token ${token}`);
      }
    }
    if (!hasSavedObjectSetTenantIsolation(source)) {
      errors.push(`${file}: in-memory saved ObjectSets and custom policies must be keyed and listed by request tenant`);
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_object_index.ts") {
    const delegatedLinkIndex = source.includes("./platform_object_link_index.js");
    const delegatedQueryOptions = source.includes("./platform_object_index_helpers.js");
    const requiredTokens = [
      "PlatformObjectSetLineage",
      "PlatformObjectSetAccessDecision",
      "./platform_object_set_policies.js",
      "object-set-policy.upsert",
      "queryIndexedObjects",
      "queryIndexedObjectSet",
      "queryObjects",
      "queryObjectIds",
      "getIndexedObject",
      "getObjects",
      "recordsForSavedObjectSet",
      "platformObjectSetQueryMembershipVersion",
      "traverseIndexedLinks",
      "isObjectSqlQuery",
      "indexedObjectQueryOptions",
      "upsertObjectSetPolicy",
      "writeBatch",
      "rethrowConfiguredPersistenceError",
      "readObjectIndexDatasetKernelSnapshot",
      "lineageVersion",
      "securityPolicyId"
    ];
    if (!delegatedLinkIndex) requiredTokens.push("listObjects", "listLinks");
    if (!delegatedQueryOptions) requiredTokens.push("filters: request.filters");
    for (const token of requiredTokens) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform object index must persist ObjectSet lineage token ${token}`);
      }
    }
    if (!hasPersistedObjectSetTenantPropagation(source)) {
      errors.push(`${file}: persisted ObjectSet metadata and policy operations must propagate the request tenant`);
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_object_index_dataset_kernel_read.ts") {
    for (const token of [
      "datasetKernelProjectionHeads?.getLatest",
      "readPlatformDatasetKernelActiveView",
      'proofSource: "projection_head"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform object index must persist ObjectSet lineage token ${token}`);
      }
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_object_link_index.ts") {
    for (const token of [
      "store.listLinks",
      "...tenant",
      "linkedObjectRecordsFromIndex",
      "authorizeRecord",
      "authorizedObjectIds",
      "missingObjectIds: string[] = []",
      "links: undefined"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: delegated ObjectSet link traversal must preserve tenant scope and suppress denied-target existence side channels (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_object_index_helpers.ts") {
    if (!source.includes("filters: request.filters")) {
      errors.push(`${file}: ObjectSet query option helpers must preserve request property filters`);
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_object_set_access.ts") {
    for (const token of [
      "PlatformObjectSetAccessDecision",
      "PlatformObjectSetAccessDeniedError",
      "objectSetListAccessDecision",
      "objectSetAccessDecision",
      "normalizeObjectSetPrincipal",
      "normalizePlatformPrincipal",
      "principalHasAnyRoleOrPermission",
      "principalHasObjectSetAccess",
      "policy?.roles?.length",
      "policy?.groupIds",
      "objectSetPolicyStatus",
      "requiredObjectSetPermissions"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform ObjectSet access policy boundary must define ${token}`);
      }
    }
    if (source.includes('roles: ["admin", "security"]')
      || !source.includes("PLATFORM_PERMISSION_PLATFORM_ADMIN")) {
      errors.push(`${file}: Saved ObjectSet administrator bypass must use only the canonical platform.admin permission`);
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_object_scope_access.ts") {
    if (source.includes('roles: ["admin", "platform-admin"]')
      || !source.includes("PLATFORM_PERMISSION_PLATFORM_ADMIN")) {
      errors.push(`${file}: full object scope must use only the canonical platform.admin permission`);
    }
    for (const token of [
      "issuedFullObjectScopeServiceAccess",
      "objectFullScopeServiceAccess",
      "fullObjectScopeServiceAuditEvidence",
      "issuedFullObjectScopeServiceAccess.has(access)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: worker full scope must use non-serializable named service evidence (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_object_set_policies.ts") {
    if (source.includes('roles: ["admin", "security"]')
      || !source.includes("PLATFORM_PERMISSION_PLATFORM_ADMIN")) {
      errors.push(`${file}: ObjectSet policy management must not grant authority from legacy role names`);
    }
    for (const token of [
      "request.roles?.length",
      "Saved ObjectSet policy roles are retired",
      "groupIds: normalizeList(request.groupIds)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Saved ObjectSet sharing must use groups or explicit permissions and reject retired role policies (${token})`);
      }
    }
    if (source.includes("objectSetPolicyAcceptedRoles")) {
      errors.push(`${file}: Saved ObjectSet policies must not infer authority from policy or account role names`);
    }
    for (const token of [
      "PLATFORM_PERMISSION_OBJECT_SET_POLICY_MANAGE",
      'existing?.status ?? "draft"',
      "normalizeObjectSetPolicySaveModes",
      'existingModes ?? ["read"]',
      "must allow at least one access mode"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Saved ObjectSet policy management must keep its dedicated permission and least-privilege server defaults (${token})`);
      }
    }
    if (source.includes('"object-sets:write:all"')) {
      errors.push(`${file}: ordinary ObjectSet write authority must never imply policy administration`);
    }
    return;
  }
  if (file === "apps/api/src/platform/identity/platform_principal.ts") {
    for (const token of [
      "PlatformPrincipal",
      "ANONYMOUS_PLATFORM_PRINCIPAL",
      "normalizePlatformPrincipal",
      "principalHasAnyRoleOrPermission",
      "trustedPlatformPrincipal",
      "verified_session"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform principal boundary must define verified identity token ${token}`);
      }
    }
    if (source.includes("SYSTEM_PLATFORM_PRINCIPAL") || source.includes('roles: ["operator"]')) {
      errors.push(`${file}: identity boundary must not expose a generic role-based system principal`);
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_object_security.ts") {
    for (const token of [
      "datasourceAccessAllows",
      "access?.datasourceAccess",
      "authoritative server-owned datasource ACL evidence",
      "registryHasActiveObjectPolicies",
      "conditionUsesRetiredPrincipalAuthority",
      "requirements?.roleIds?.length",
      "requirements?.permissionIds?.length"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: datasource-inherited object reads must fail closed without server-owned ACL evidence (${token})`);
      }
    }
    if (source.includes('roles: ["admin", "security"]') || source.includes('permissions: ["platform.admin"]')) {
      errors.push(`${file}: no account role or platform permission may bypass object or property security evaluation`);
    }
    return;
  }
  if (file === "apps/api/src/actions/attachments/action_attachment_service.ts") {
    for (const token of [
      "linkedBy?: string",
      "attachObjectAccessResolver",
      "this.resolveObjectAccess",
      "record.payload.uploadedBy",
      'access.scope !== "project"',
      'access.mode !== "read"',
      'objects.get(link.objectTypeId, link.objectId, access, { scope: "project" })'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: attachment orphan reconciliation must refresh current principal and project-scoped object access (${token})`);
      }
    }
    if (source.includes("objects.get(link.objectTypeId, link.objectId, {")
      && source.includes("organizationId")
      && source.includes("spaceId")) {
      errors.push(`${file}: attachment orphan reconciliation must not use tenant-only object access`);
    }
    return;
  }
  if (file === "apps/api/src/actions/attachments/action_attachment_cleanup_scheduler.ts") {
    if (!source.includes("attachObjectAccessResolver")
      || !source.includes("this.attachments.attachObjectAccessResolver(resolver)")) {
      errors.push(`${file}: attachment cleanup scheduler must expose authoritative object access resolver wiring`);
    }
    return;
  }
  if (file === "apps/api/src/actions/proposals/write_proposal_side_effects.ts") {
    for (const token of [
      "currentOutboxExecutionIdentity",
      "requires a current principal resolver before side effects or object mutation",
      "options.objectWriteAuthorizer",
      "Current object write authorization failed",
      "currentPrincipal: currentIdentity.principal",
      "authorizedExecutionOptions"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed write outbox execution must refresh its requester before any side effect or object mutation (${token})`);
      }
    }
    const identityGate = source.indexOf("const currentIdentity = await currentOutboxExecutionIdentity");
    const objectAuthorizationGate = source.indexOf("await options.objectWriteAuthorizer");
    const firstPreEffect = source.indexOf("for (const effect of preEffects)");
    if (identityGate < 0 || firstPreEffect < 0 || identityGate > firstPreEffect) {
      errors.push(`${file}: governed write requester refresh must precede pre-write side-effect dispatch`);
    }
    if (objectAuthorizationGate < 0 || firstPreEffect < 0 || objectAuthorizationGate > firstPreEffect) {
      errors.push(`${file}: current object and property write authorization must precede pre-write side-effect dispatch`);
    }
    return;
  }
  if (file === "apps/api/src/actions/execution/platform_action_object_write_authorizer.ts") {
    for (const token of [
      "createPlatformActionObjectWriteAuthorizer",
      "authorizePlatformObjectRecord",
      "objects.get",
      "redactedPropertyIds",
      'mode: "write"',
      'scope: "project"',
      "platformActionResourceAccessBlockers"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Action object writes must recheck current object visibility and protected properties (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/actions/execution/platform_action_resource_authorizer.ts") {
    for (const token of [
      "actionOntologyResourceTargets",
      "assertProjectResourcePermission",
      "hydrateOntologyResourceAccess",
      "projectPrincipalOntologyResourceCapabilities",
      '.has("view")'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: queued Actions must recheck project write and every required ontology-resource view grant (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/routes/governed_write_route_common.ts") {
    for (const token of [
      "requireGovernedActionOntologyResourceViewAccess",
      "requireRouteOntologyProjectResourcesViewAccess",
      "actionOntologyResourceTargets"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: interactive Action execution must use the multi-resource ontology visibility boundary (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/platform/logic/platform_logic_action_proposal_persistence.ts") {
    const resourceGate = source.indexOf("await platformActionResourceAccessBlockers");
    const proposalCreate = source.indexOf("await proposalService.create");
    if (resourceGate < 0 || proposalCreate < 0 || resourceGate > proposalCreate) {
      errors.push(`${file}: Function-backed Action proposal persistence must authorize Action resources before proposal creation`);
    }
    return;
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_services.ts") {
    if (!source.includes("objectWriteAuthorizer: createPlatformActionObjectWriteAuthorizer")) {
      errors.push(`${file}: production governed writes must attach the current object and property write authorizer`);
    }
  }
  if (file === "apps/api/src/actions/execution/data_connection_function_edit_plan_applier.ts") {
    for (const token of [
      "Function Ontology mutation requires a current principal resolver at execution time.",
      "options.currentPrincipal ?? await options.resolvePrincipal",
      "executionAccess",
      "{ ...executionAccess, mode: \"read\" }"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Function Ontology mutation and backing-object lookup must share the current complete principal (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/routes/governed_write_outbox_routes.ts") {
    for (const token of [
      "currentGovernedWriteExecutionPrincipal",
      "resolveObjectSecurityPrincipal",
      "context.projects.getProject",
      "assertProjectResourcePermission",
      '}, "update")',
      "dependencies.requireProposalActionResourceAccess"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: outbox drain must reauthorize the current requester against current project write membership (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/routes/governed_write_outcome_routes.ts") {
    const actionResourceGates = source.match(/dependencies\.requireProposalActionResourceAccess/g) ?? [];
    if (actionResourceGates.length < 3) {
      errors.push(`${file}: shadow execution, outcome recording, and execution must each refresh current Action resource access`);
    }
    return;
  }
  if (file === "apps/api/src/routes/objects.ts") {
    for (const token of [
      '"/api/objects/security/explain"',
      "principalCanManageObjectSetPolicies",
      "resolveObjectSecurityPrincipal",
      "crossPrincipalSimulation",
      "crossPrincipalSecurityExplanation",
      "delete decisionOnly.record"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: cross-principal object-security simulation must expose decisions without target-principal record data (${token})`);
      }
    }
    for (const token of [
      "validateObjectSecurityReferences",
      "unknownGroupIds",
      "disabledGroupIds",
      "Saved ObjectSet policy group references are invalid"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Saved ObjectSet group policies must validate active identity references (${token})`);
      }
    }
    for (const token of [
      '"/api/object-sets/policy-groups"',
      "requireObjectSetPolicyManagement",
      "listProjectPrincipals",
      'principalType: "group"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ObjectSet policy managers need a guarded metadata-only group directory (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/platform/identity/platform_identity.ts") {
    for (const token of [
      "PlatformIdentityService",
      "createConfiguredPlatformIdentityService",
      "createPlatformIdentityService",
      "PLATFORM_IDENTITY_REQUEST_HEADERS",
      "PLATFORM_IDENTITY_SESSION_TOKEN_FORMAT",
      "PLATFORM_IDENTITY_SESSION_CREDENTIAL_SOURCES",
      "platform_identity_status",
      "platform_principal",
      "resolveRequestPrincipal",
      "PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG",
      "requireVerifiedPrincipal",
      "acceptsUnverifiedRequestContext",
      "productionReady",
      "verifiedSession",
      "acceptedRequestHeaders",
      "verified_session"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform identity service boundary must define ${token}`);
      }
    }
    return;
  }
  if (file === "apps/api/src/routes/identity.ts") {
    for (const token of [
      '"/api/runtime/identity"',
      '"/api/runtime/principal"',
      "resolveRequestPrincipal",
      "requireRoutePermission",
      "PlatformIdentityService"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: identity routes must expose runtime identity diagnostics token ${token}`);
      }
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/platform_object_set_policies.ts") {
    for (const token of [
      "PlatformObjectSetPolicyDescriptor",
      "PlatformObjectSetPolicyResponse",
      "PlatformObjectSetPolicySaveRequest",
      "PlatformObjectSetPolicyStatus",
      "objectSetPolicyRegistryResponse",
      "objectSetPolicyResponse",
      "normalizeObjectSetPolicySaveRequest",
      "builtInObjectSetPolicy",
      "objectSetPolicyAcceptedPermissions",
      "objectSetPolicyStatus",
      "OBJECT_SET_POLICY_STATUSES",
      "principalHasAnyRoleOrPermission",
      "principalCanManageObjectSetPolicies",
      "object-sets:policy",
      "objectSetPolicyKey"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform ObjectSet policy registry boundary must define ${token}`);
      }
    }
    return;
  }
  if (file === "apps/api/src/routes/route_object_set_principal.ts") {
    for (const token of [
      "normalizeObjectSetPrincipal",
      "PlatformAuthService",
      "requireRouteSessionUser",
      "routeObjectSetAccessRequest",
      "routeObjectSetPrincipal",
      "bindRouteObjectDatasourceAccess",
      "routeDatasourceAccess.get(request)",
      "datasourceAccess"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: object set principal parser must define verified session token ${token}`);
      }
    }
    if (!hasObjectSetRouteTenantBinding(source)) {
      errors.push(`${file}: ObjectSet access must derive organization and space from the verified session`);
    }
    return;
  }
  if (file === "apps/api/src/routes/objects.ts") {
    for (const token of [
      "routeObjectSetAccessRequest",
      "routeObjectSetPrincipal",
      "objectSetPolicyRegistryResponse",
      "principalCanManageObjectSetPolicies",
      "readObjectSetPolicyRequestBody",
      "saveObjectSetPolicy",
      "PlatformObjectRecordResponse",
      "#shared/objects",
      'routeObjectSetAccessRequest(request, url, "read", context)',
      '"/api/object-sets/policies"',
      "bindRouteObjectDatasourceAccess",
      'source: "project_acl"',
      "projectIds: [scope.projectId]",
      "/api/objects/security/explain",
      "resolveObjectSecurityPrincipal",
      "security policy management access"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: object routes must enforce saved ObjectSet access token ${token}`);
      }
    }
    if (source.includes('sendJson(response, {\n        ok: true,\n        kind: "object_record"')) {
      errors.push(`${file}: object routes must type object detail responses with PlatformObjectRecordResponse`);
    }
    if (!source.includes('mode === "write" && !scope.projectId') || !source.includes("objects write access requires projectId")) {
      errors.push(`${file}: object routes must require explicit projectId for saved ObjectSet writes`);
    }
    for (const token of [
      "objectProviderRegistryScopeFromUrl",
      "objects.providers(objectProviderRegistryScopeFromUrl(url), access)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: object provider route must delegate registry scope through PlatformObjectService (${token})`);
      }
    }
    for (const token of [
      "parseOntologyProjectDatasetDataSourceId",
      "scopeObjectProviderRegistry",
      "objectProviderRegistrySummary"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: object connector registry scoping must live in platform_object_service.ts, not the HTTP route (${token})`);
      }
    }
    return;
  }
  if (file === "apps/foundry-web/src/features/ontology/object-detail/ObjectTypeDetail.tsx") {
    for (const token of [
      "ObjectSecurityPolicyTesterDialog",
      "securityTesterOpen",
      "onTestPolicies",
      "ProjectOntologyResourceAccessManager",
      "canManageDefinitionAccess",
      'resourceKind="object_type"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Ontology object security and resource ACL administration must remain wired (${token})`);
      }
    }
    return;
  }
  if (file === "apps/foundry-web/src/features/ontology/link-detail/LinkTypeDetail.tsx") {
    for (const token of [
      "ProjectOntologyResourceAccessManager",
      "canManageDefinitionAccess",
      'resourceKind="link_type"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Ontology Link Type resource ACL administration must remain wired (${token})`);
      }
    }
    return;
  }
  if (file === "apps/foundry-web/src/shared/ontology-authorization-model.ts") {
    if (!source.includes('manageDefinitionAccess: hasCapability("ontology.object-security.manage")')) {
      errors.push(`${file}: ontology resource ACL administration must require matching account and project object-security authority`);
    }
    return;
  }
  if (file === "apps/foundry-web/src/features/ontology/object-detail/ObjectSecurityPolicyTesterDialog.tsx") {
    for (const token of [
      "/api/objects/security/explain",
      "principalId.trim()",
      "PlatformObjectSecurityExplainResponse",
      "redactedPropertyIds"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: object security tester must use the governed explain contract (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/routes/foundry_config.ts") {
    for (const token of [
      "/api/foundry-config/object-security/reference-catalog",
      "requireFoundryConfigObjectSecurityOwnerAccess",
      "validateObjectSecurityReferences",
      "access.authUser",
      "foundryConfigObjectSecurityReferenceIssues"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: object security policy drafts must resolve governed identity references (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/platform/foundry-config/foundry_config.ts") {
    for (const token of [
      "prepareFoundryConfigDraftValidation",
      "validateFoundryConfigObjectSecurityReferences",
      "context.validateObjectSecurityReferences",
      "foundryConfigTenantFromContextOrFilters"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: authoritative Foundry Config validation must reject stale identity references (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/core/runtime/control_plane_services.ts") {
    for (const token of [
      "objectSecurityReferenceUsage",
      "persistence.ontologyDefinitions.objectSecurityReferenceUsage",
      "scopedFilters({})"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config identity-reference usage must stay tenant scoped (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_ontology.ts") {
    for (const token of [
      "objectSecurityReferenceUsage",
      "platformTenantScope(tenantScope)",
      "latest_object_types",
      "organization_id = $1",
      "limit 20"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: active object-security reference usage must use bounded tenant SQL (${token})`);
      }
    }
    const listPublishedStart = source.indexOf("async listPublished(");
    const usageStart = source.indexOf("async objectSecurityReferenceUsage(");
    const listPublishedSource = listPublishedStart >= 0 && usageStart > listPublishedStart
      ? source.slice(listPublishedStart, usageStart)
      : "";
    if (!listPublishedSource.includes("platformTenantScope(tenantScope)") || listPublishedSource.includes('["platform", "platform-default"')) {
      errors.push(`${file}: published ontology projection reads must use the requested tenant`);
    }
    return;
  }
  if (file === "apps/api/src/ontology/storage/platform_ontology_overlays.ts") {
    for (const token of [
      "tenant: PlatformTenantScope",
      "listPublishedFoundryConfigOntologyDrafts(_appRoot, storage, persistence, tenant)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: active ontology overlays must preserve tenant scope (${token})`);
      }
    }
    if (!/ontologyDefinitions\?\.listPublished\([\s\S]{0,200}\btenant\s*\)/u.test(source)) {
      errors.push(`${file}: active ontology projection reads must pass tenant scope`);
    }
    return;
  }
  if (file === "apps/api/src/server.ts") {
    for (const token of [
      "attachObjectSecurityReferenceValidator",
      "validateObjectSecurityReferencesForTenant",
      "objectSecurityReferenceUsage",
      "foundryConfig.objectSecurityReferenceUsage"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime startup must bind authoritative object security reference validation (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/platform/identity/platform_auth_service_principals.ts") {
    for (const token of [
      "assertPrincipalNotReferencedByObjectSecurity",
      "objectSecurityReferenceUsage",
      "userIds: [existing.userId]"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: principal deletion must preserve active object security references (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/platform/identity/platform_auth_service_service_accounts.ts") {
    for (const token of [
      "assertPrincipalNotReferencedByObjectSecurity",
      "objectSecurityReferenceUsage",
      "service account"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: service-account deletion must preserve active object security references (${token})`);
      }
    }
    return;
  }
  if (file === "apps/foundry-web/src/features/ontology/object-detail/ObjectSecurityPolicyEditorDialog.tsx") {
    for (const token of [
      "/api/projects/principals",
      "ReferenceMultiSelect",
      "principalRequirements"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: object security editor must use server-resolved identity references (${token})`);
      }
    }
    for (const retired of ["referenceDirectory.roles", "referenceDirectory.permissions", "roleIds", "permissionIds"]) {
      if (source.includes(retired)) {
        errors.push(`${file}: object security editor must not restore retired account authority inside granular policies (${retired})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/routes/object_set_routes.ts") {
    for (const token of [
      "routeObjectSetAccessRequest",
      "routeObjectSetPrincipal",
      "readSaveObjectSetRequestBody",
      "readObjectSetQueryRequestBody",
      "savedObjectSetReadRouteOptions",
      "savedObjectSetRouteLimit",
      '"/api/object-sets/saved"',
      '"/api/object-sets/save"',
      '"/api/object-sets/search"',
      '"/api/object-sets/query"',
      "saved object set access denied"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Saved ObjectSet routes must enforce access and request parsing token ${token}`);
      }
    }
    if (!hasSavedObjectSetWriteAccessGuard(source)) {
      errors.push(`${file}: Saved ObjectSet routes must bind writes to the verified principal and write access request`);
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/route_model.ts") {
    for (const token of [
      "readObjectSetPolicyRequestBody",
      "objectSetPolicyStatusField",
      "PlatformObjectSetPolicySaveRequest",
      "PlatformObjectSetPolicyStatus",
      "objectQueryRouteRequest",
      "readSaveObjectSetRequestBody"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: object route model must parse saved ObjectSet request token ${token}`);
      }
    }
    return;
  }
  if (file === "apps/api/src/asset_graph/platform_asset_graph.ts") {
    for (const token of [
      '"object_provider"',
      '"objects.providers"',
      "services.objects?.providers",
      "dataConnectionSourceIds",
      "sourceInstanceIds",
      "syncIds",
      "syncSnapshotIds"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform asset graph must project ObjectProvider/ObjectSet lineage token ${token}`);
      }
    }
    return;
  }
  if (file === "apps/api/src/actions/validation/action_target_validation.ts" || file === "apps/api/src/platform/scenarios/scenario_run_target_validation.ts") {
    for (const token of [
      "PlatformObjectSetPrincipal",
      "loadSavedObjectSetTarget",
      '"securityPolicy"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: saved ObjectSet target validation must enforce use access token ${token}`);
      }
    }
    return;
  }
  if (file === "apps/api/src/platform/objects/object_set_target_validation.ts") {
    for (const token of [
      "PlatformObjectSetPrincipal",
      'mode: "use"',
      "savedObjectTargetPreview"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared saved ObjectSet target validation helper must enforce use access token ${token}`);
      }
    }
    return;
  }
  if (file === "apps/api/src/routes/action_registry_routes.ts" || file === "apps/api/src/routes/ai.ts" || file === "apps/api/src/routes/governed_write.ts") {
    if (!source.includes("routeObjectSetPrincipal")) {
      errors.push(`${file}: route must pass request principal into saved ObjectSet target validation`);
    }
    return;
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_services.ts") {
    if (!source.includes("PlatformObjectService")) {
      errors.push(`${file}: platform runtime service contracts must include the core object query service`);
    }
    if (!source.includes('from "./platform_runtime_object_services.js"')) {
      errors.push(`${file}: platform runtime service facade must import and re-export the canonical object service contract`);
    }
    if (source.includes("export interface PlatformObjectService")) {
      errors.push(`${file}: PlatformObjectService must be owned only by platform_runtime_object_services.ts`);
    }
    if (!source.includes("objects?: PlatformObjectService")) {
      errors.push(`${file}: PlatformRuntimeServices must expose objects as an optional capability-backed service`);
    }
    if (!source.includes("PlatformIdentityService")) {
      errors.push(`${file}: PlatformRuntimeServices must expose the core identity service contract`);
    }
    if (!source.includes("identity?: PlatformIdentityService")) {
      errors.push(`${file}: PlatformRuntimeServices must expose identity as an optional capability-backed service`);
    }
    if (!source.includes("resolveRequestPrincipal")) {
      errors.push(`${file}: PlatformIdentityService must expose request/session principal resolution`);
    }
    return;
  }
  if (file === "apps/api/src/core/runtime/runtime_capabilities.ts") {
    if (!source.includes('"core.identity"') || !source.includes('service: "identity"')) {
      errors.push(`${file}: runtime capabilities must declare core.identity mapped to the identity service`);
    }
    if (!source.includes('"/api/runtime/identity"') || !source.includes('"/api/runtime/principal"')) {
      errors.push(`${file}: core.identity must declare runtime identity and principal routes`);
    }
    if (!source.includes('"core.objects"')) {
      errors.push(`${file}: runtime capabilities must declare core.objects`);
    }
    if (!source.includes('service: "objects"')) {
      errors.push(`${file}: core.objects must be mapped to the objects service`);
    }
    if (!source.includes('"/api/object-sets/query"')) {
      errors.push(`${file}: core.objects must declare object set query routes`);
    }
    if (!source.includes('"/api/object-sets/policies"')) {
      errors.push(`${file}: core.objects must declare saved ObjectSet policy registry route`);
    }
    if (!source.includes('"/api/object-links/traverse"')) {
      errors.push(`${file}: core.objects must declare object link traversal routes`);
    }
    if (!source.includes("Duplicate platform runtime capability descriptor")) {
      errors.push(`${file}: runtime capability registry must reject duplicate descriptor ids`);
    }
    if (!source.includes('"core.asset-graph"') || !source.includes('"/api/assets/graph"')) {
      errors.push(`${file}: runtime capabilities must declare the platform asset graph route`);
    }
    for (const token of ['"/api/assets/schema"', '"/api/assets/graph/query"', '"/api/assets/graph/lineage"', '"/api/assets/graph/impact"', '"/api/assets/graph/validate"', '"/api/assets/graph/snapshots/latest"']) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime capabilities must declare the platform asset ontology query route (${token})`);
      }
    }
    return;
  }
  if (isPlatformRouteContributionSource(file)) {
    if (!source.includes('serviceRoute("core.identity", "identity"')) {
      errors.push(`${file}: route registry must wire identity routes through the core.identity capability`);
    }
    if (!source.includes("function objectRoute") || !source.includes('runtimeCapabilityService(runtime, "core.identity", "identity")')) {
      errors.push(`${file}: route registry must pass core.identity into principal-sensitive object/action/scenario/write routes`);
    }
    if (!source.includes("assetGraphRoute") || !source.includes("handleAssetGraphRoutes")) {
      errors.push(`${file}: route registry must wire the backend-owned platform asset graph`);
    }
    return;
  }
  if (file === "apps/api/src/presets/foundry_platform_runtime.ts") {
    if (!source.includes("createPlatformCoreRuntimeServices")) {
      errors.push(`${file}: foundry-platform must use the source-neutral platform core service bundle`);
    }
    if (source.includes("createPlatformDemoRuntimeServices") || source.includes("platform_demo_runtime_services")) {
      errors.push(`${file}: foundry-platform must not depend on the demo runtime service wrapper`);
    }
    if (!source.includes("enableFoundryCoreServices: true")) {
      errors.push(`${file}: foundry-platform must enable the source-neutral Foundry core services for the frontend shell`);
    }
    if (source.includes("plugins: platformPlugins") || source.includes("pluginStateReason")) {
      errors.push(`${file}: foundry-platform may consume plugin-contributed source-type providers, but must not install source-plugin capabilities into the source-neutral runtime composition`);
    }
  }
}
