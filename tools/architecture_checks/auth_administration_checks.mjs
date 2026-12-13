export function checkAuthAdministrationPermissionBoundary(file, text, errors) {
  if ((file.startsWith("apps/api/src/") || file.startsWith("apps/foundry-web/src/") || file.startsWith("packages/shared/src/"))
    && /["'](?:platform_admin_override|project_owner)["']/.test(text)) {
    errors.push(`${file}: Ontology access reasons must not imply a platform administrator or project owner bypass; account and project authority must both be evaluated`);
  }
  if ((file.startsWith("apps/api/src/") || file.startsWith("apps/foundry-web/src/") || file.startsWith("packages/shared/src/"))
    && ([
      "ontology_resource_role",
      "ontologyResourceRole",
      "OntologyResourceRole",
      "resource-role-grants",
      "resource-role-groups",
      "ontologyExecuteAllowed"
    ].some((token) => text.includes(token))
    || /["'](?:definition_viewer|definition_editor|data_viewer|action_executor)["']/.test(text))) {
    errors.push(`${file}: legacy Ontology resource roles are forbidden; definition permissions must inherit from the containing project`);
  }
  if (["apps/api/src/routes/code.ts", "apps/api/src/routes/foundry_code.ts"].includes(file)) {
    if (!text.includes("requireRouteSessionUser(request, context.auth)")
      || !text.includes("context.code.forTenant?.(routeSessionTenantScope(session))")) {
      errors.push(`${file}: Code services must be scoped from the verified request tenant before persistence access`);
    }
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_services.ts" && (
    !text.includes("foundryCodeOperations = (tenant?: PlatformTenantScope)")
    || !text.includes("codeService?.forTenant(tenant ?? {}).foundry")
  )) {
    errors.push(`${file}: Agent Code consumers must resolve Foundry Code through a tenant-scoped service`);
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_code_tools.ts" && !text.includes("dependencies.code?.({")) {
    errors.push(`${file}: Agent Code tools must pass verified organization and space scope to the Code resolver`);
  }
  if (file === "apps/api/src/platform/agents/platform_agent_awareness_provider.ts" && !text.includes("resolveCode(options.code, tenantScopeFromAccess(access))")) {
    errors.push(`${file}: Agent awareness must resolve Code from the verified tenant access scope`);
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_tools.ts" && (
    !text.includes("organizationId: access.organizationId")
    || !text.includes("spaceId: access.spaceId")
  )) {
    errors.push(`${file}: Agent application tools must pass verified organization and space scope to the Application Registry`);
  }
  if (file === "apps/api/src/platform/agents/platform_agent_awareness_provider.ts" && (
    !text.includes("const applicationTenant = tenantScopeFromAccess(access)")
    || !text.includes("{ ...applicationTenant, projectId: visibleProjectId }")
  )) {
    errors.push(`${file}: Agent awareness must read applications from the verified tenant access scope`);
  }
  if (file === "apps/api/src/platform/analysis/platform_analysis.ts" && (
    !text.includes("options.organizationId ? { organizationId: options.organizationId }")
    || !text.includes("options.spaceId ? { spaceId: options.spaceId }")
    || !text.includes("options.principal ? { principal: options.principal }")
  )) {
    errors.push(`${file}: Analysis ObjectSet access must preserve tenant and principal scope`);
  }
  if (file === "apps/api/src/platform/applications/platform_operational_application_access.ts" && (
    !text.includes("!access.principal?.id?.trim()")
    || !text.includes("access.projectId.trim() !== normalizedProjectId")
    || !text.includes("access.datasourceAccess")
  )) {
    errors.push(`${file}: Operational Application object reads must preserve the verified principal, project, and datasource proof`);
  }
  if (file === "apps/api/src/platform/simulation/simulation_object_access.ts" && (
    !text.includes("input.defaultAccess ?? input.requestAccess")
    || !text.includes("actor !== principalId")
    || !text.includes("verified.datasourceAccess")
  )) {
    errors.push(`${file}: Simulation object reads must use one verified principal boundary and preserve datasource proof`);
  }
  if ([
    "apps/api/src/platform/simulation/object_set_snapshot_materializer.ts",
    "apps/api/src/platform/simulation/snapshot-adapters/ontology_resource_network_snapshot_adapter.ts"
  ].includes(file) && (
    !text.includes("simulationObjectSetAccess({")
    || text.includes("...input.objectSetAccess")
  )) {
    errors.push(`${file}: Simulation snapshot consumers must not merge caller object access over the authoritative boundary`);
  }
  if (file === "apps/api/src/platform/logic/platform_logic_object_access.ts" && (
    !text.includes("runtime.principal ?? runtime.objectAccess?.principal")
    || !text.includes("principal.id.trim() !== actor")
    || !text.includes("datasourceAccess: runtime.objectAccess.datasourceAccess")
  )) {
    errors.push(`${file}: Logic object access must use the server-verified principal and preserve authoritative datasource proof`);
  }
  if ([
    "apps/api/src/platform/logic/platform_logic_object_query_execution.ts",
    "apps/api/src/platform/logic/platform_logic_ontology_sql_execution.ts",
    "apps/api/src/platform/logic/platform_logic_identity_resolution_execution.ts",
    "apps/api/src/platform/logic/platform_logic_semantic_search_execution.ts"
  ].includes(file) && (
    !text.includes("logicObjectReadAccess(definition, request, runtime)")
    || /principal\s*:\s*\{\s*id\s*:\s*actor/u.test(text)
  )) {
    errors.push(`${file}: Logic object consumers must use the complete server-verified execution principal`);
  }
  if (file === "apps/api/src/platform/logic/platform_logic.ts"
    && (text.match(/requireLogicFunctionExecutionAccessForRun\(/g) ?? []).length < 2) {
    errors.push(`${file}: Logic previews and runs must propagate server-owned object access into execution`);
  }
  if (file === "apps/api/src/platform/logic/platform_logic.ts" && (
    (text.match(/requireLogicFunctionExecutionAccessForRun\(/g) ?? []).length < 2
  )) {
    errors.push(`${file}: every direct Function preview and run must reauthorize its published repository or governed Action authority`);
  }
  if (file === "apps/api/src/platform/logic/platform_logic_function_execution_access.ts" && (
    !text.includes('options.principal.source === "unknown"')
    || !text.includes("options.request.actor?.trim() !== actor")
    || !text.includes("options.projects.getResource(binding.projectId, binding.resourceId")
    || !text.includes('resource.status !== "active"')
  )) {
    errors.push(`${file}: published Function execution must fail closed on identity mismatch and inactive or unreadable repositories`);
  }
  const actionFunctionAuthorityFiles = new Set([
    "apps/api/src/actions/execution/logic_function_action_executor.ts",
    "apps/api/src/actions/execution/action_side_effect_dispatcher.ts"
  ]);
  if (file.startsWith("apps/api/src/")
    && !file.endsWith(".test.ts")
    && /executionAuthority\s*:\s*\{\s*kind\s*:\s*"action_type"/u.test(text)
    && !actionFunctionAuthorityFiles.has(file)) {
    errors.push(`${file}: Function repository bypass authority is reserved for governed Action execution modules`);
  }
  if ([
    "apps/api/src/actions/execution/logic_function_action_executor.ts",
    "apps/api/src/actions/execution/action_side_effect_dispatcher.ts"
  ].includes(file) && (
    !text.includes("executionAuthority:")
    || !text.includes("principal:")
    || !text.includes("objectAccess:")
  )) {
    errors.push(`${file}: Function-backed Action execution must preserve the end-user principal and object access with its Action authority`);
  }
  const ordinaryFunctionConsumers = new Map([
    ["apps/api/src/workshop/workshop_run_service.ts", ["principal: dependencies.principal", "objectAccess: dependencies.objectAccess"]],
    ["apps/api/src/platform/mcp/platform_mcp_protocol.ts", ["principal: context.principal", "objectAccess: context.objectAccess"]],
    ["apps/api/src/platform/agents/platform_agent_function_retrieval.ts", ["principal: input.objectAccess?.principal", "objectAccess: input.objectAccess"]],
    ["apps/api/src/presets/core/platform_core_runtime_catalog_tools.ts", ["principal: verifiedAccess?.principal", "objectAccess: objectAccessFromAgentInput("]]
  ]);
  const ordinaryFunctionTokens = ordinaryFunctionConsumers.get(file);
  if (ordinaryFunctionTokens && ordinaryFunctionTokens.some((token) => !text.includes(token))) {
    errors.push(`${file}: ordinary internal Function calls must preserve the verified principal and object access for repository authorization`);
  }
  if (file === "apps/api/src/routes/logic.ts" && !text.includes("await functionPlatformRunOptions(request, context, previewDefinition, url)")) {
    errors.push(`${file}: Logic preview routes must attach the authenticated principal and object access`);
  }
  if (file === "apps/api/src/routes/analysis.ts" && !text.includes("routeObjectReadAccessRequest(request, url, context)")) {
    errors.push(`${file}: Analysis routes must pass the authenticated tenant and principal to workspace reads`);
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_tool_helpers.ts" && (
    !text.includes("const verifiedAccess = verifiedAgentObjectAccess(input)")
    || !text.includes("agentObjectReadAccess(")
    || !text.includes("verifiedAccess.principal?.id")
  )) {
    errors.push(`${file}: Agent object access must preserve verified tenant and group scope`);
  }
  if (file === "apps/api/src/platform/agents/platform_agent_object_access.ts" && (
    !text.includes("const principal = verified?.principal")
    || !text.includes("principal.id.trim() !== actor")
    || !text.includes("verified?.datasourceAccess")
    || !text.includes("VERIFIED_AGENT_OBJECT_ACCESS")
  )) {
    errors.push(`${file}: Agent object reads must use the complete server-verified principal and datasource proof`);
  }
  if ([
    "apps/api/src/platform/agents/platform_agent_runtime_context.ts",
    "apps/api/src/platform/agents/platform_agent_ontology_context.ts"
  ].includes(file) && (
    !text.includes("agentObjectReadAccess")
    || /roles\s*:\s*\[\][\s\S]*groups\s*:\s*\[\][\s\S]*permissions\s*:\s*\[\]/u.test(text)
  )) {
    errors.push(`${file}: Agent Ontology consumers must not reconstruct a partial principal from actor input`);
  }
  if (file === "apps/api/src/platform/agents/platform_agent_validation.ts" && (
    !text.includes("agentObjectReadAccess(")
    || !text.includes("objectAccess?: PlatformObjectSetAccessRequest")
    || text.includes('id: "agent-studio"')
    || text.includes('source: "system"')
  )) {
    errors.push(`${file}: Agent validation must use the current verified principal instead of a synthetic system identity`);
  }
  if (file === "apps/api/src/platform/agents/platform_agent_run_execution.ts"
    && (text.match(/context\?\.objectAccess/g)?.length ?? 0) < 3) {
    errors.push(`${file}: Agent run paths must propagate server-owned object access into runtime retrieval`);
  }
  if (file === "apps/api/src/platform/agents/platform_agent_runtime.ts"
    && !text.includes("bindVerifiedAgentObjectAccess(request, objectAccess)")) {
    errors.push(`${file}: Agent runtime tools must inherit the same server-owned object access as retrieval`);
  }
  if (file === "apps/api/src/platform/agents/platform_agent_background_object_access.ts" && (
    !text.includes("const principal = await resolvePrincipal(actor, tenant)")
    || !text.includes("principal.groups ?? []")
    || !text.includes('source: "project_acl"')
    || !text.includes("agent background job actor is no longer active")
  )) {
    errors.push(`${file}: background Agent jobs must refresh the current principal and project ACL instead of using queued grant snapshots`);
  }
  if (file === "apps/api/src/platform/agents/platform_agent_job_execution.ts" && (
    !text.includes("backgroundAgentOperationContext(")
    || (text.match(/executionContext/g)?.length ?? 0) < 3
  )) {
    errors.push(`${file}: queued Agent execution must replace caller or queued authorization with execution-time access`);
  }
  if (file === "apps/api/src/platform/agents/platform_agent_service_scope.ts" && (
    !text.includes("actorGroups: string[] = []")
    || !text.includes("...(actorGroups.length ? { actorGroups } : {})")
  )) {
    errors.push(`${file}: Agent project authorization must preserve current group membership`);
  }
  if (file === "apps/api/src/server.ts" && (
    !text.includes("agents.attachObjectSecurityPrincipalResolver")
    || !text.includes("notepadAiJobScheduler.attachObjectSecurityPrincipalResolver")
    || (text.match(/auth\.resolveObjectSecurityPrincipal!\(actor, tenant\)/g)?.length ?? 0) < 2
  )) {
    errors.push(`${file}: background Agent and Notepad schedulers must bind authoritative principal refresh before workers start`);
  }
  if (file === "apps/api/src/notepad_ai/jobs/platform_notepad_ai_job_access.ts" && (
    !text.includes("const principal = await resolvePrincipal(actor, tenant)")
    || !text.includes("Notepad AI job requester is no longer active")
    || !text.includes("principal.groups ?? []")
  )) {
    errors.push(`${file}: Notepad AI jobs must refresh active account and group membership at execution time`);
  }
  if (file === "apps/api/src/notepad_ai/jobs/platform_notepad_ai_job_runtime.ts" && (
    (text.match(/await accessFor\(job\)/g)?.length ?? 0) < 2
    || !text.includes("attachObjectSecurityPrincipalResolver")
  )) {
    errors.push(`${file}: Notepad AI authorization and retrieval must share execution-time principal access`);
  }
  if (file === "apps/api/src/routes/foundry_config.ts" && (
    !text.includes("resolveRouteOntologyProjectAccess")
    || !text.includes("resolved.capabilities.manageObjectSecurity")
    || !text.includes("requireFoundryConfigObjectSecurityOwnerAccess")
  )) {
    errors.push(`${file}: ontology object-security management must require project write access plus owner or explicit delegated permission`);
  }
  if (file === "apps/api/src/platform/identity/platform_auth_model.ts" && (
    !text.includes('PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE = "ontology.object-security.manage"')
    || !text.includes('category: "Ontology security"')
  )) {
    errors.push(`${file}: object-security administration must remain an independently assignable authorization grant`);
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_tool_helpers.ts" && (
    !text.includes("const verifiedAccess = verifiedAgentObjectAccess(input)")
    || !text.includes("agentObjectReadAccess(")
  )) {
    errors.push(`${file}: Agent object tools must prefer hidden server-owned access over reconstructed actor fields`);
  }
  if (file === "apps/api/src/routes/tools.ts" && (
    !text.includes("routeObjectSetAccessRequest(request, url, \"use\", context, principal)")
    || !text.includes("bindVerifiedAgentObjectAccess(")
  )) {
    errors.push(`${file}: direct tool execution must bind the complete authenticated object principal`);
  }
  if (["apps/api/src/routes/agents.ts", "apps/api/src/routes/agent_run_routes.ts"].includes(file)
    && !text.includes("currentAgentObjectSecurityContext(request, url, context)")) {
    errors.push(`${file}: authenticated Agent runs must attach the current complete object principal`);
  }
  if (file === "apps/api/src/routes/agent_lite_public.ts" && (
    !text.includes("publicAgentLiteObjectSecurity(access, actor)")
    || !text.includes("accessChannel: \"agent_lite_public\"")
  )) {
    errors.push(`${file}: public Agent runs must use a bounded token-derived visitor principal`);
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_workspace_tools.ts" && !text.includes("...objectAccessFromAgentInput(")) {
    errors.push(`${file}: Agent Analysis tools must pass verified object access into workspace reads`);
  }
  if (file === "apps/api/src/core/runtime/control_plane_services.ts" && (
    !text.includes("forTenant: (tenant) => createFoundryConfigService(")
    || !text.includes("tenantLocked ? { ...filters, ...context.tenant }")
  )) {
    errors.push(`${file}: Foundry Config must expose a locked call-scoped tenant service`);
  }
  if (file === "apps/api/src/routes/foundry_config.ts" && (
    !text.includes("routeObjectReadAccessRequest(request, url, context)")
    || !text.includes("context.foundryConfig.forTenant(routeTenant)")
  )) {
    errors.push(`${file}: Foundry Config routes must bind all reads and writes to the authenticated request tenant`);
  }
  if (file === "apps/api/src/routes/ontology.ts" && (
    !text.includes("const foundryConfig = context.foundryConfig?.forTenant(tenant)")
    || text.includes("context.foundryConfig.createDraft(")
    || text.includes("context.foundryConfig.getOntologyWorkingState(")
    || text.includes("context.foundryConfig.listOntologyWorkingStates(")
  )) {
    errors.push(`${file}: Ontology working-state routes must bind Foundry Config to the authenticated request tenant`);
  }
  if (file === "apps/api/src/platform/foundry-config/foundry_config.ts" && (
    !text.includes("listPublishedFoundryConfigOntologyDrafts(appRoot, storage, persistence, tenant)")
    || !text.includes("getFoundryConfigWorkspaceLatestPublished(appRoot, storage, persistence, tenant)")
  )) {
    errors.push(`${file}: Foundry Config workspace and overlay exports must preserve tenant scope`);
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_foundry_config_tools.ts" && (
    !text.includes("organizationId: access.organizationId")
    || !text.includes("spaceId: access.spaceId")
  )) {
    errors.push(`${file}: Agent Foundry Config tools must pass verified organization and space scope`);
  }
  if (file === "apps/api/src/platform/agents/platform_agent_awareness_provider.ts" && !text.includes("const foundryConfigTenant = tenantScopeFromAccess(access)")) {
    errors.push(`${file}: Agent awareness must read Foundry Config from the verified tenant access scope`);
  }
  if (file === "apps/api/src/core/runtime/control_plane_services.ts" && (
    !text.includes("forTenant: (tenant) => createMarketplaceService(")
    || !text.includes("tenantLocked ? { ...filters, ...context.tenant }")
  )) {
    errors.push(`${file}: Marketplace must expose a locked call-scoped tenant service`);
  }
  if (file === "apps/api/src/routes/marketplace.ts" && !text.includes("context.marketplace.forTenant(userTenant)")) {
    errors.push(`${file}: Marketplace routes must bind operations to the authenticated request tenant`);
  }
  if (file === "apps/api/src/routes/ai.ts" && (
    !text.includes("const scope = await requireAiReadScope(")
    || !text.includes("organizationId: access.organizationId")
    || !text.includes("spaceId: access.spaceId")
  )) {
    errors.push(`${file}: AI catalog and scenario reads must preserve the authenticated request tenant`);
  }
  if (file === "apps/api/src/routes/applications.ts" && !text.includes("applicationRouteTenant(projectAccess.accessOptions)")) {
    errors.push(`${file}: Application registry reads must receive the verified request tenant`);
  }
  if (file === "apps/api/src/platform/applications/platform_applications.ts" && (
    !text.includes("function applicationScope(")
    || !text.includes("...platformTenantScope(filters)")
  )) {
    errors.push(`${file}: Application producer filters must preserve tenant scope while normalizing project filters`);
  }
  if (file === "apps/api/src/platform/applications/platform_application_workbench.ts" && !text.includes("platformTenantScope({ ...tenant, ...scope })")) {
    errors.push(`${file}: Application Workbench detail reads must support call-scoped tenant overrides`);
  }
  const accountPanelFiles = [
    "apps/foundry-web/src/features/control-panel/panels/authentication/AuthenticationPanel.tsx",
    "apps/foundry-web/src/features/control-panel/panels/authentication/IdentitySourceProtocolFields.tsx",
    "apps/foundry-web/src/features/control-panel/panels/service-accounts/ServiceAccountsPanel.tsx",
    "apps/foundry-web/src/features/control-panel/panels/OrganizationPermissionsPanel.tsx",
    "apps/foundry-web/src/features/control-panel/panels/SessionManagementPanel.tsx",
    "apps/foundry-web/src/features/control-panel/panels/AuditLogPanel.tsx",
    "apps/foundry-web/src/features/control-panel/panels/AuthorizationChoiceField.tsx"
  ];
  const legacyAccountClassPattern = /aip-control-(?:(?:home-(?:header|heading|body|panel|empty)|task-card-icon)(?![A-Za-z0-9_-])|service-|permission-|permissions-tabs|audit-|auth-session-|authentication-header-actions|auth-check|authorization-choice)/;
  if (file === "apps/api/src/http/route_session_auth.ts") {
    if (!text.includes("new WeakMap<IncomingMessage, RouteSessionCacheEntry>()")
      || (text.match(/readRouteSession\(request, auth\)/g)?.length ?? 0) < 2) {
      errors.push(`${file}: route authentication helpers must share one immutable session snapshot per request`);
    }
  }
  if (accountPanelFiles.includes(file) && text.includes("aip-control-")) {
    errors.push(`${file}: account-administration panels must not depend on legacy AIP CSS classes`);
  }
  if (
    file.startsWith("apps/foundry-web/src/features/control-panel/")
    && legacyAccountClassPattern.test(text)
  ) {
    errors.push(`${file}: migrated account-administration CSS classes must use the control-panel prefix`);
  }
  if (
    file === "apps/foundry-web/src/features/control-panel/home/ControlPanelNav.tsx"
    && (text.includes("onEnrollmentPermissions") || text.includes('id: "enrollment-permissions"'))
  ) {
    errors.push(`${file}: user and permission administration must have one canonical navigation entry`);
  }

  if (file === "apps/api/src/platform/identity/platform_auth_model.ts") {
    const platformAdminStart = text.indexOf('"platform-admin": [');
    const operatorStart = text.indexOf("operator:", platformAdminStart);
    const platformAdminPermissions = platformAdminStart >= 0 && operatorStart > platformAdminStart
      ? text.slice(platformAdminStart, operatorStart)
      : "";
    if (!platformAdminPermissions.includes("PLATFORM_PERMISSION_BILLING_MANAGE")) {
      errors.push(`${file}: platform-admin must retain every built-in platform permission`);
    }
    if (/\badmin\s*:\s*\[/.test(text) || text.includes('case "admin":')) {
      errors.push(`${file}: the removed admin role must not remain in the authorization model`);
    }
    if (!text.includes("DEFAULT_PLATFORM_AUTH_USER_ROLES") || !text.includes("defaultForNewUsers:")) {
      errors.push(`${file}: default new-user roles must come from authorization-model metadata`);
    }
    if (!text.includes('label: "Full platform access"')) {
      errors.push(`${file}: the grants-all permission must not reuse the platform administrator role label`);
    }
  }

  if (
    file === "apps/api/src/platform/identity/platform_auth_postgres_repository.ts"
    && (
      !text.includes("builtInDescriptor?.assignable")
      || !text.includes("builtInDescriptor?.defaultForNewUsers")
    )
  ) {
    errors.push(`${file}: PostgreSQL authorization reads must restore built-in role assignment metadata`);
  }
  if (
    file === "apps/api/src/platform/identity/platform_auth_postgres_repository.ts"
    && (!text.includes("delete from platform_auth_roles") || !text.includes("not (role_id = any($1::text[]))"))
  ) {
    errors.push(`${file}: PostgreSQL authorization sync must delete built-in roles removed from the model`);
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_helpers.ts") {
    if (!text.includes('options.admin ? ["platform-admin"]') || text.includes('options.admin ? ["admin", "operator"]')) {
      errors.push(`${file}: bootstrap administrators must use only the canonical platform-admin role`);
    }
    if (!text.includes("canonicalizeLegacyPlatformAdminUser") || !text.includes("canonicalizeLegacyPlatformAdminGroup") || !text.includes('.concat("platform-admin")')) {
      errors.push(`${file}: removed admin assignments must have explicit user and group migration paths`);
    }
    if (!text.includes("effectiveAccessForUser")) {
      errors.push(`${file}: authenticated sessions must carry backend-described effective access`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_session_helpers.ts") {
    if (!text.includes("assertKnownAndAssignableAuthGrants(desired, existing, authorizationModel)")) {
      errors.push(`${file}: grant checks must validate role and permission descriptors before permission expansion`);
    }
    if (!text.includes('normalizedRole === "admin"') || !text.includes("removed auth role: admin; use platform-admin")) {
      errors.push(`${file}: the removed admin role must be rejected even when it already exists on a record`);
    }
    if (!text.includes("existingPermissions.has(permission)")) {
      errors.push(`${file}: update grant checks must compare permission deltas instead of revalidating preserved grants`);
    }
    const bypassStart = text.indexOf("export async function devAdminBypassUser");
    const bypassEnd = text.indexOf("export function platformAuthRequestContext", bypassStart);
    const bypassBlock = bypassStart >= 0 && bypassEnd > bypassStart ? text.slice(bypassStart, bypassEnd) : "";
    if (
      bypassStart >= 0
      && (!bypassBlock.includes('roles: Array.from(new Set([...(existing.roles ?? []), "platform-admin"]))')
      || bypassBlock.includes("passwordHash: next.passwordHash")
      || bypassBlock.includes("organizationId: next.organizationId")
      || bypassBlock.includes("repository.createUser")
      || bypassBlock.includes("repository.updateUser")
      || bypassBlock.includes("repository.appendEvent"))
    ) {
      errors.push(`${file}: dev-admin bypass may create a missing local admin but must not overwrite persisted credentials or tenant scope`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service.ts") {
    if (!text.includes("createPlatformAuthServiceAccountOperations") || !text.includes("...serviceAccountOperations")) {
      errors.push(`${file}: service-account operations must be composed from their dedicated identity-domain module`);
    }
    if (text.includes("listServiceAccounts: async") || text.includes("createServiceAccountApiKey: async")) {
      errors.push(`${file}: service-account implementation must not be reintroduced into the main auth service factory`);
    }
    if (!text.includes("createPlatformAuthPrincipalOperations") || !text.includes("...principalOperations")) {
      errors.push(`${file}: user and group operations must be composed from their dedicated identity-domain module`);
    }
    if (text.includes("listUsers: async") || text.includes("listGroups: async")) {
      errors.push(`${file}: user and group implementation must not be reintroduced into the main auth service factory`);
    }
    if (!text.includes("createPlatformAuthPasswordOperations") || !text.includes("...passwordOperations")) {
      errors.push(`${file}: password operations must be composed from their dedicated identity-domain module`);
    }
    if (text.includes("changePassword: async") || text.includes("resetUserPassword: async")) {
      errors.push(`${file}: password implementation must not be reintroduced into the main auth service factory`);
    }
    if (!text.includes("createPlatformAuthMfaOperations") || !text.includes("...mfaOperations")) {
      errors.push(`${file}: MFA and passkey operations must be composed from their dedicated identity-domain module`);
    }
    if (text.includes("mfaStatus: async") || text.includes("startWebAuthnRegistration: async")) {
      errors.push(`${file}: MFA implementation must not be reintroduced into the main auth service factory`);
    }
    if (!text.includes("createPlatformAuthIdentitySourceOperations") || !text.includes("...identitySourceOperations")) {
      errors.push(`${file}: identity-source operations must be composed from their dedicated identity-domain module`);
    }
    if (text.includes("listIdentitySources: async") || text.includes("createIdentitySource: async")) {
      errors.push(`${file}: identity-source implementation must not be reintroduced into the main auth service factory`);
    }
    if (!text.includes("createPlatformAuthRegistrationOperations") || !text.includes("...registrationOperations")) {
      errors.push(`${file}: one-time bootstrap must be composed from its dedicated identity-domain module`);
    }
    if (text.includes("bootstrap: async") || text.includes("register: async")) {
      errors.push(`${file}: bootstrap implementation must not be reintroduced into the main auth service factory`);
    }
    if (!text.includes("createPlatformAuthSessionOperations") || !text.includes("...sessionOperations")) {
      errors.push(`${file}: session lifecycle operations must be composed from their dedicated identity-domain module`);
    }
    if (text.includes("logout: async") || text.includes("revokeSessionForActor")) {
      errors.push(`${file}: session lifecycle implementation must not be reintroduced into the main auth service factory`);
    }
    if (!text.includes("createPlatformAuthLocalLoginOperations") || !text.includes("...localLoginOperations")) {
      errors.push(`${file}: local login must be composed from its dedicated identity-domain module`);
    }
    if (text.includes("login: async") || text.includes("passwordRecoveryQuestion: async") || text.includes("resetPasswordWithRecovery: async")) {
      errors.push(`${file}: local login implementation must not be reintroduced into the main auth service factory`);
    }
    if (!text.includes("createPlatformAuthAccessOperations") || !text.includes("...accessOperations")) {
      errors.push(`${file}: authorization, session resolution, audit reads, and principal directories must use the dedicated access module`);
    }
    if (text.includes("authorizationModel: async") || text.includes("grantCatalog: async") || text.includes("currentSession: async") || text.includes("listEvents: async")) {
      errors.push(`${file}: access-layer implementation must not be reintroduced into the main auth service factory`);
    }
    if (!text.includes("createPlatformAuthInitializationOperations") || !text.includes("...initializationOperations")) {
      errors.push(`${file}: auth readiness and legacy migration must use the dedicated initialization module`);
    }
    if (text.includes("ready: async") || text.includes("removeLegacyPlatformAdminAssignments")) {
      errors.push(`${file}: initialization implementation must not be reintroduced into the main auth service factory`);
    }
    if (!text.includes("createPlatformAuthExternalLoginOperations") || !text.includes("...externalLoginOperations")) {
      errors.push(`${file}: external-login operations must be composed from their dedicated identity-domain module`);
    }
    if (text.includes("loginOptions: async") || text.includes("startExternalLogin: async") || text.includes("completeExternalLogin: async")) {
      errors.push(`${file}: external-login implementation must not be reintroduced into the main auth service factory`);
    }
    if (text.includes("createIdentitySource:") && text.includes("deleteIdentitySource:")) {
      const deleteStart = text.indexOf("deleteIdentitySource:");
      const serviceAccountsStart = text.indexOf("...serviceAccountOperations", deleteStart);
      const deleteBlock = deleteStart >= 0 && serviceAccountsStart > deleteStart
        ? text.slice(deleteStart, serviceAccountsStart)
        : "";
      if (!text.includes("persistIdentitySourceWithClientSecret") || !deleteBlock.includes("deleteIdentitySourceWithClientSecret")) {
        errors.push(`${file}: identity source secrets must use the shared compensated lifecycle helpers`);
      }
      const deletionIndex = deleteBlock.includes("deleteIdentitySourceWithClientSecret")
        ? deleteBlock.indexOf("deleteIdentitySourceWithClientSecret")
        : deleteBlock.indexOf("repository.deleteIdentitySource");
      const auditIndex = deleteBlock.indexOf("repository.appendEvent");
      if (auditIndex >= 0 && deletionIndex >= 0 && auditIndex < deletionIndex) {
        errors.push(`${file}: identity source deletion must complete before its audit event is appended`);
      }
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_service_accounts.ts") {
    if (!text.includes("assertGrantableAuthGrants(actor, groups, authorizationModel, request, user)")) {
      errors.push(`${file}: service-account updates must validate grants against the backing user's existing grants`);
    }
    if (!text.includes("PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE")) {
      errors.push(`${file}: service-account operations must enforce auth.service-accounts.manage`);
    }
    for (const token of ["assertNoHighRiskGrantsAtCreation", "requireApprovedHighRiskGrantChange"]) {
      if (!text.includes(token)) errors.push(`${file}: service-account high-risk grants must remain approval-gated (${token})`);
    }
    if (
      !text.includes("revokeServiceAccountApiKey")
      || (text.match(/repository\.commitApiKeyLifecycle\(/g) ?? []).length < 2
      || !text.includes('eventType: "auth.service_account_api_key_revoked"')
    ) {
      errors.push(`${file}: service-account API key creation and revocation must atomically preserve their audit records`);
    }
    if (text.includes("deleteServiceAccountApiKey") || text.includes("repository.deleteApiKey")) {
      errors.push(`${file}: service-account API key revocation must not physically delete the key record`);
    }
    if ((text.match(/repository\.commitServiceAccountLifecycle\(/g) ?? []).length < 2) {
      errors.push(`${file}: service-account creation, update, backing-user persistence, and audit must use the repository atomic lifecycle aggregate`);
    }
    if (!text.includes("repository.commitServiceAccountDeletion(")) {
      errors.push(`${file}: service-account deletion, API-key cascade accounting, and audit must use the repository atomic deletion aggregate`);
    }
    if (
      !text.includes("repository.listServiceAccountDirectory")
      || !text.includes("repository.countServiceAccounts")
      || !text.includes("repository.listApiKeyDirectory")
      || !text.includes("repository.countApiKeys")
      || !text.includes("listServiceAccountApiKeys: async")
    ) {
      errors.push(`${file}: service-account and API-key administration must expose exact summaries and stable bounded cursor pages`);
    }
  }

  if (file === "apps/api/src/platform/identity/administration/platform_auth_service_principals.ts") {
    if ((text.match(/assertGrantableAuthGrants\(actor, groups, authorizationModel, request, existing\)/g) ?? []).length < 2) {
      errors.push(`${file}: user and group updates must validate only newly added grants`);
    }
    if (!text.includes("PLATFORM_PERMISSION_AUTH_USERS_MANAGE")) {
      errors.push(`${file}: user and group operations must enforce auth.users.manage`);
    }
    if ((text.match(/requireApprovedHighRiskGrantChange\(/g) ?? []).length < 2
      || (text.match(/assertNoHighRiskGrantsAtCreation\(/g) ?? []).length < 2) {
      errors.push(`${file}: user and group high-risk grant creation and updates must remain approval-gated`);
    }
    if (!text.includes("repository.commitUserSecurityMutation(")) {
      errors.push(`${file}: user updates and disabling must atomically persist user state, session revocation, and audit`);
    }
    if (!text.includes("repository.commitUserDeletion(")) {
      errors.push(`${file}: user deletion, session cascade accounting, and audit must use the repository atomic deletion aggregate`);
    }
    if ((text.match(/repository\.commitGroupLifecycle\(/g) ?? []).length < 3) {
      errors.push(`${file}: group creation, update, deletion, and audit must use the repository atomic lifecycle aggregate`);
    }
    if (!text.includes("repository.commitUserCreation(")) {
      errors.push(`${file}: principal user creation and audit must use the repository atomic creation aggregate`);
    }
    if (
      !text.includes("repository.listUserDirectory")
      || !text.includes("repository.countUsersByStatus")
      || !text.includes("repository.listGroupDirectory")
      || !text.includes("repository.countGroupsByStatus")
      || (text.match(/limit: limit \+ 1/g) ?? []).length < 2
      || (text.match(/nextCursor/g) ?? []).length < 2
    ) {
      errors.push(`${file}: user and group administration must expose exact summaries and stable bounded cursor pages`);
    }
    const updateUserStart = text.indexOf("updateUser: async");
    const deleteUserStart = text.indexOf("deleteUser: async");
    const listGroupsStart = text.indexOf("listGroups: async", deleteUserStart);
    const deleteUserBlock = deleteUserStart >= 0 && listGroupsStart > deleteUserStart
      ? text.slice(deleteUserStart, listGroupsStart)
      : "";
    const updateUserBlock = updateUserStart >= 0 && deleteUserStart > updateUserStart
      ? text.slice(updateUserStart, deleteUserStart)
      : "";
    const ownership = text.match(/async function requireManagedUser\([\s\S]*?\n\}/)?.[0] ?? "";
    if (!ownership.includes("const home = userTenantScope(user)")
      || !ownership.includes("repository.getServiceAccountByUserId(user.userId, home)")
      || !ownership.includes("repository.listServiceAccounts(home)")
      || !ownership.includes("if (account) throw new PlatformAuthError")) {
      errors.push(`${file}: service-account ownership must be checked in the backing user's home space`);
    }
    for (const [block, operation, commit] of [
      [updateUserBlock, "updated", "repository.commitUserSecurityMutation("],
      [deleteUserBlock, "deleted", "repository.commitUserDeletion("]
    ]) {
      const check = block.indexOf(`await requireManagedUser(repository, existing, "${operation}")`);
      if (check < 0 || check >= block.indexOf(commit)) {
        errors.push(`${file}: principal ${operation === "updated" ? "update" : "deletion"} must not bypass the service-account lifecycle`);
      }
    }
    if (deleteUserBlock.includes("repository.revokeUserSessions")) {
      errors.push(`${file}: user deletion must not partially revoke sessions before the user delete succeeds`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_grant_approval.ts") {
    for (const token of [
      'moduleId: "authentication"',
      'PLATFORM_PERMISSION_PLATFORM_ADMIN',
      'approval.status !== "approved"',
      'approval.consumption',
      'reviewer === input.actor.userId',
      '"authentication.high-risk-grant"',
      'createHash("sha256")'
    ]) {
      if (!text.includes(token)) errors.push(`${file}: high-risk grant approvals must remain exact, two-person, and one-time (${token})`);
    }
  }

  if (file === "apps/api/src/server.ts" && !text.includes("grantApprovals: (tenant)")) {
    errors.push(`${file}: authentication high-risk grants must bind the tenant-scoped Control Panel approval service`);
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_user_mutations.ts") {
    if (
      !text.includes("export async function listAllUserSessionSnapshots")
      || !text.includes("cursorIssuedAt")
      || !text.includes("cursorSessionId")
      || !text.includes("seenCursors")
      || !text.includes("page.map((session) => ({ ...session }))")
    ) {
      errors.push(`${file}: session compensation snapshots must use an immutable full cursor traversal`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_passwords.ts") {
    if ((text.match(/repository\.commitUserSecurityMutation\(/g) ?? []).length < 2) {
      errors.push(`${file}: password change and administrator reset must atomically persist credentials, session revocation, and audit`);
    }
    if (!text.includes("PLATFORM_PERMISSION_AUTH_USERS_MANAGE")) {
      errors.push(`${file}: administrator password reset must enforce auth.users.manage`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_mfa.ts") {
    for (const operation of [
      "setupTotp",
      "enableTotp",
      "disableTotp",
      "startWebAuthnRegistration",
      "completeWebAuthnRegistration",
      "deleteWebAuthnCredential",
      "startWebAuthnAuthentication",
      "completeWebAuthnAuthentication"
    ]) {
      if (!text.includes(`${operation}: async`)) {
        errors.push(`${file}: MFA module must own ${operation}`);
      }
    }
    if (
      !text.includes("preparePlatformAuthSessionForUser")
      || !text.includes("repository.commitProvisionedLogin(")
      || !text.includes('eventType: "auth.login"')
      || !text.includes('eventType: "auth.webauthn_login"')
    ) {
      errors.push(`${file}: passkey credential counters, session, login audit, and passkey audit must use one repository transaction`);
    }
    if (
      !text.includes('eventType: "auth.webauthn_deleted"')
      || !text.includes("updateMfaUserWithAudit")
    ) {
      errors.push(`${file}: passkey deletion must use the shared audited user mutation`);
    }
    if (
      (text.match(/await updateMfaUserWithAudit\(/g) ?? []).length < 6
      || (text.match(/repository\.commitUserSecurityMutation\(/g) ?? []).length < 2
    ) {
      errors.push(`${file}: TOTP, passkey registration, deletion, and authentication challenge mutations must use atomic audited user persistence`);
    }
  }

  if (file === "apps/foundry-web/src/features/auth/AccountSettingsSecurityView.tsx") {
    if (
      !text.includes("<Alert")
      || !text.includes("deletePasskey(passkeyToDelete.credentialId)")
      || !text.includes("account.passkeys.deleteConfirm")
    ) {
      errors.push(`${file}: personal passkeys must expose a Blueprint-confirmed deletion lifecycle`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_sessions.ts") {
    for (const operation of ["logout: async", "listOwnSessions", "revokeOwnSession", "revokeOtherOwnSessions", "listSessions: async", "revokeSession:"]) {
      if (!text.includes(operation)) {
        errors.push(`${file}: session lifecycle module must own ${operation.replace(/[:].*$/, "")}`);
      }
    }
    if (!text.includes("PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE")) {
      errors.push(`${file}: tenant-wide session operations must enforce auth.sessions.manage`);
    }
    if (!text.includes("await repository.commitLogin(session") && !text.includes("await repository.commitLogin(prepared.session")) {
      errors.push(`${file}: login session, user timestamp, and audit persistence must use the repository atomic login aggregate`);
    }
    if (!text.includes("await repository.commitSessionRevocation(session, reason, event)")) {
      errors.push(`${file}: single-session revocation and logout audit must use the repository atomic revocation aggregate`);
    }
    if (
      !text.includes("repository.countSessions(actorScope)")
      || !text.includes("limit: limit + 1")
      || !text.includes("nextCursor")
      || !text.includes("truncated")
    ) {
      errors.push(`${file}: tenant session administration must expose exact totals and stable bounded cursor pages`);
    }
    if (
      !text.includes("repository.countSessions(actorScope, actor.userId)")
      || !text.includes("repository.listSessions(actor.userId, actorScope")
      || !text.includes("const limit = Math.min(100, Math.max(1, Math.trunc(query.limit ?? 25)))")
    ) {
      errors.push(`${file}: personal session reads must expose exact user-scoped totals and stable bounded cursor pages`);
    }
    if (
      !text.includes('eventType: "auth.other_sessions_revoked"')
      || !text.includes("await repository.commitOtherSessionRevocations(")
    ) {
      errors.push(`${file}: bulk personal sign-out and audit must use the repository atomic other-session revocation aggregate`);
    }
  }

  if (file === "apps/foundry-web/src/features/auth/useAccountSettingsController.ts") {
    if (
      !text.includes('new URLSearchParams({ limit: "25", status: "all" })')
      || !text.includes('query.set("cursorIssuedAt"')
      || !text.includes('query.set("cursorSessionId"')
      || !text.includes("response.page.truncated")
      || !text.includes('"/api/auth/me/sessions/revoke-others"')
    ) {
      errors.push(`${file}: personal session UI must traverse the bounded self-session cursor and provide one self-scoped bulk sign-out action`);
    }
    if (text.includes("/api/auth/admin/sessions")) {
      errors.push(`${file}: personal account settings must not load the tenant session directory`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_repository.ts") {
    if (!text.includes("commitLogin(") || !text.includes("PlatformAuthEventAppend")) {
      errors.push(`${file}: auth repositories must expose the atomic login aggregate contract`);
    }
    if (!text.includes("commitSessionRevocation(")) {
      errors.push(`${file}: auth repositories must expose the atomic session revocation contract`);
    }
    if (!text.includes("commitOtherSessionRevocations(")) {
      errors.push(`${file}: auth repositories must expose the atomic other-session revocation contract`);
    }
    if (!text.includes("commitUserSecurityMutation(")) {
      errors.push(`${file}: auth repositories must expose the atomic user security mutation contract`);
    }
    if (!text.includes("commitUserCreation(")) {
      errors.push(`${file}: auth repositories must expose the atomic user creation contract`);
    }
    if (!text.includes("commitUserDeletion(")) {
      errors.push(`${file}: auth repositories must expose the atomic user deletion contract`);
    }
    if (!text.includes("commitGroupLifecycle(")) {
      errors.push(`${file}: auth repositories must expose the atomic group lifecycle contract`);
    }
    if (!text.includes("commitServiceAccountDeletion(")) {
      errors.push(`${file}: auth repositories must expose the atomic service-account deletion contract`);
    }
    if (!text.includes("commitServiceAccountLifecycle(")) {
      errors.push(`${file}: auth repositories must expose the atomic service-account create and update contract`);
    }
    if (!text.includes("commitApiKeyLifecycle(")) {
      errors.push(`${file}: auth repositories must expose the atomic API-key lifecycle contract`);
    }
    if (!text.includes("commitIdentitySourceLifecycle(")) {
      errors.push(`${file}: auth repositories must expose the atomic identity-source lifecycle contract`);
    }
    if (!text.includes("commitProvisionedLogin(")) {
      errors.push(`${file}: auth repositories must expose the atomic provisioned-login contract`);
    }
    if (!text.includes("restoreSession(session: PlatformAuthStoredSession)") || !text.includes("deleteSession(sessionId: string")) {
      errors.push(`${file}: auth repositories must expose explicit session compensation operations`);
    }
    if (!text.includes("PlatformAuthSessionListOptions") || !text.includes("countSessions(scope?")) {
      errors.push(`${file}: auth repositories must expose bounded cursor session reads and exact counts`);
    }
    if (
      !text.includes("listUserDirectory")
      || !text.includes("countUsersByStatus")
      || !text.includes("listGroupDirectory")
      || !text.includes("countGroupsByStatus")
    ) {
      errors.push(`${file}: auth repositories must separate bounded administration directories from full authorization lookups`);
    }
  }

  if (
    file === "apps/api/src/platform/identity/platform_auth_memory_repository.test_support.ts"
    && (!text.includes("this.sessions = this.sessions.filter") || !text.includes("session.userId !== userId"))
  ) {
    errors.push(`${file}: memory user deletion must cascade sessions like PostgreSQL`);
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_identity_sources.ts") {
    if (!text.includes("export async function persistIdentitySourceWithClientSecret") || !text.includes("export async function deleteIdentitySourceWithClientSecret")) {
      errors.push(`${file}: identity source client-secret persistence and deletion must share one lifecycle module`);
    }
    if (text.includes("persistGoogleIdentitySourceWithSecret")) {
      errors.push(`${file}: Google identity sources must not maintain a second client-secret persistence implementation`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_identity_source_operations.ts") {
    if (!text.includes("PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE")) {
      errors.push(`${file}: identity-source operations must enforce auth.identity-sources.manage`);
    }
    if (!text.includes("persistIdentitySourceWithClientSecret") || !text.includes("deleteIdentitySourceWithClientSecret")) {
      errors.push(`${file}: identity-source operations must keep persistence inside the shared secret lifecycle`);
    }
    if ((text.match(/repository\.commitIdentitySourceLifecycle\(/g) ?? []).length < 3) {
      errors.push(`${file}: identity-source record mutations and audit must use the repository atomic lifecycle aggregate`);
    }
    if (!text.includes("repository.listIdentitySourceDirectory") || !text.includes("repository.countIdentitySources") || !text.includes("nextCursor")) {
      errors.push(`${file}: identity-source administration must expose an exact summary and stable bounded cursor pages`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_registration.ts") {
    if (
      !text.includes("preparePlatformAuthSessionForUser")
      || !text.includes("repository.commitProvisionedLogin(")
      || !text.includes('requireNoExistingUsers: operation === "bootstrap"')
      || !text.includes('eventType: "auth.login"')
      || !text.includes('roles: ["account-user"]')
      || !text.includes("auth-registration:")
    ) {
      errors.push(`${file}: bootstrap and rate-limited public registration must remain transactional, tenant-isolated, and least-privileged`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_local_login.ts") {
    if (
      !text.includes("async function rejectLogin")
      || !text.includes("createInMemoryPlatformRateLimitService")
      || !text.includes("consumeLoginAttempt(rateLimits, fallbackRateLimits, throttleKeys)")
      || !text.includes("Authentication rejection and throttling must remain available")
    ) {
      errors.push(`${file}: failed-login rejection and throttling must not depend on audit storage availability`);
    }
    if (!text.includes("passwordRecoveryQuestion") || !text.includes("resetPasswordWithRecovery") || !text.includes("verifyPlatformAuthRecoveryAnswer")) {
      errors.push(`${file}: current public-account recovery must preserve hashed answer verification and shared throttling`);
    }
    if (
      !text.includes("preparePlatformAuthSessionForUser")
      || !text.includes("repository.commitProvisionedLogin(")
      || !text.includes('eventType: "auth.login"')
      || text.includes("createPlatformAuthSessionForUser")
    ) {
      errors.push(`${file}: local password risk, dev-admin changes, session, and login audits must use one repository transaction`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_access.ts") {
    if (!text.includes("grantCatalog: async") || !text.includes("hasAnyPlatformPermission(actor")) {
      errors.push(`${file}: user and service-account editors must share a permission-checked grant catalog`);
    }
    if (!text.includes("PLATFORM_PERMISSION_AUTH_AUDIT_READ") || !text.includes("isPublicRoute(request.method, url.pathname)")) {
      errors.push(`${file}: access operations must enforce audit reads and explicit public-route authorization`);
    }
    if (!text.includes("repository.countEvents") || !text.includes("limit: limit + 1") || !text.includes("nextCursor")) {
      errors.push(`${file}: authentication audit reads must expose exact summaries and stable bounded cursor pages`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_initialization.ts") {
    if (
      !text.includes("repository.commitUserSecurityMutation(migrated, undefined")
      || !text.includes('repository.commitGroupLifecycle(migrated, "update"')
    ) {
      errors.push(`${file}: legacy administrator user and group migrations must use repository atomic aggregates`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_external_login.ts") {
    if (
      !text.includes("PlatformAuthExternalUserProvisioningResult")
      || !text.includes("createdGroups.push(group)")
      || !text.includes('userOperation: "create"')
      || !text.includes('userOperation: "update"')
      || text.includes("await repository.createGroup(group)")
      || text.includes("await repository.createUser(user)")
      || text.includes("await repository.updateUser(updated)")
    ) {
      errors.push(`${file}: external JIT provisioning must plan user and group mutations without partially persisting them`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_external_login_operations.ts") {
    if (
      !text.includes('eventType: "auth.external_login_completed"')
      || !text.includes('eventType: "auth.login"')
      || !text.includes("preparePlatformAuthSessionForUser")
      || !text.includes("repository.commitProvisionedLogin(")
    ) {
      errors.push(`${file}: external JIT principals, session, login audit, and completion audit must use one repository transaction`);
    }
  }

  if (file === "apps/api/src/platform/secrets/platform_secret_store.ts") {
    if (!text.includes("withCompensatedPlatformSecretDelete") || !text.includes("value: previousValue")) {
      errors.push(`${file}: secret deletion must restore secret material when reference deletion fails`);
    }
    for (const token of [
      "tenant?: PlatformTenantScope",
      "getSecret(platformSecretNamespace(storage), ref, tenant)",
      "getSecret(namespace, PLATFORM_SECRET_ROOT_KEY_REF, tenant)",
      "preparePlatformSecretDelete(metadata, storage, tenant)",
      "persistence.withAdvisoryLock(platformSecretRootKeyLock(namespace, tenant), createRootKey)"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: platform secrets, compensation, root keys, metadata, and audit writes must share an explicit tenant scope (${token})`);
      }
    }
    if ((text.match(/platformTenantScope\(options\.tenant\)/g)?.length ?? 0) < 3) {
      errors.push(`${file}: every platform secret compensation path must normalize and preserve its tenant scope`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_identity_sources.ts") {
    const explicitSourceTenant = "tenant: { organizationId: source.organizationId, spaceId: source.defaultSpaceId }";
    if (text.split(explicitSourceTenant).length - 1 < 2) {
      errors.push(`${file}: identity-source secret writes, deletes, and compensation must use the identity source tenant`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_external_login.ts") {
    if (!/getSecret\(source\.clientSecretRef,\s*\{\s*organizationId: source\.organizationId,\s*spaceId: source\.defaultSpaceId\s*\}\)/u.test(text)) {
      errors.push(`${file}: external login must resolve client secrets inside the identity source tenant`);
    }
  }

  if (file === "apps/api/src/platform/developer-applications/developer_application_service.ts") {
    if (
      !text.includes("{ tenant: tenant(context) }")
      || !/getSecret\(\s*client\.secretRef,\s*tenant\(context\),?\s*\)/u.test(text)
    ) {
      errors.push(`${file}: developer-application client secrets and compensation must use the access-context tenant`);
    }
  }

  if (file === "apps/api/src/aip_control/aip_control.ts") {
    for (const token of [
      "getSettings(aipControlNamespace(storage), tenant)",
      "modelResources.registry(tenant)",
      "prepareReplaceFromAipControlSettings(settings, actor, tenant)",
      "secretStore.listSecrets({ purpose: \"aip_model_api_key\" }, tenant)",
      "preparePlatformSecretDelete(credential, storage, tenant)",
      "requireAipTenantScope(tenantScope, \"Read AIP model credential\")"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: AIP settings, model resources, credentials, and runtime resolution must share one request tenant (${token})`);
      }
    }
    if ((text.match(/const tenant = requireAipTenantScope/g)?.length ?? 0) < 10) {
      errors.push(`${file}: every AIP credential and provider runtime path must derive an explicit tenant scope`);
    }
  }

  if (file === "apps/api/src/routes/aip_control.ts") {
    for (const token of [
      "requireRouteSessionPermission",
      "aipRouteActor(session)",
      "readSettings(aipRouteTenant(session))",
      "}, aipRouteTenant(session))"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: AIP routes must propagate the active session tenant into settings and credential services (${token})`);
      }
    }
  }

  if (file === "apps/api/src/platform/model-resources/platform_model_resource_registry.ts") {
    for (const token of [
      "registry(tenant?: PlatformTenantScope)",
      "modelResourceTenant(options, tenantScope)",
      "options.seedSettings(tenant)",
      "prepareModelResourceRegistryWrite(options, settings, actor, tenant)"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: the singleton model resource registry must accept and preserve call-level tenant scope (${token})`);
      }
    }
  }

  if (file === "apps/api/src/routes/model_resources.ts") {
    if (!text.includes("requireRouteSessionPermission")
      || (!text.includes("session.session?.spaceId") && !text.includes("routeSessionTenantScope(session)"))) {
      errors.push(`${file}: model resource routes must query the registry in the active session tenant`);
    }
  }

  if (file === "apps/api/src/routes/logic.ts" || file === "apps/api/src/routes/logic_run_history_routes.ts") {
    if (file === "apps/api/src/routes/logic.ts") {
      for (const token of [
        "requireRouteSessionUser",
        "routeSessionTenantScope(session)",
        "organizationId: tenant.organizationId",
        "spaceId: tenant.spaceId",
        "delete safeBody.organizationId",
        "delete safeBody.spaceId"
      ]) {
        if (!text.includes(token)) {
          errors.push(`${file}: Logic execution routes must replace client tenant input with the active session tenant (${token})`);
        }
      }
      for (const token of [
        "requireLogicFunctionInRequestedProject",
        "await requireLogicProjectAccess(request, context"
      ]) {
        if (!text.includes(token)) {
          errors.push(`${file}: ordinary Function execution must retain Viewer access to its active repository resource (${token})`);
        }
      }
    }
    if (file === "apps/api/src/routes/logic_run_history_routes.ts"
      && ((text.match(/logicHistoryScope\(filters, access\)/g)?.length ?? 0) < 5
        || (text.match(/organizationId: access\.organizationId/g)?.length ?? 0) < 3
        || (text.match(/spaceId: access\.spaceId/g)?.length ?? 0) < 3)) {
      errors.push(`${file}: Logic history reads and post-write active views must preserve the authenticated request tenant`);
    }
  }
  if (file === "apps/api/src/routes/logic_function_project_access.ts") {
    for (const token of [
      "logic Function repository binding is incomplete",
      "logic Function repository authorization is unavailable",
      "logic Function repository update authorization is unavailable",
      'repositoryAction === "update"',
      "projects.authorizeResource!",
      'resource.status !== "active"',
      "resource.resourceType !== binding.resourceType",
      "access.accessOptions"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: Function management must authorize the exact active repository (${token})`);
      }
    }
  }
  if ([
    "apps/api/src/routes/logic_function_branch_routes.ts",
    "apps/api/src/routes/logic_function_release_routes.ts"
  ].includes(file)) {
    if (!text.includes("requireLogicFunctionInRequestedProject") || !text.includes('"update"')) {
      errors.push(`${file}: Function lifecycle mutations must require exact repository update authorization`);
    }
  }
  if (file === "apps/api/src/routes/logic_function_deployment_routes.ts") {
    if (!text.includes("requireLogicFunctionInRequestedProject")
      || !text.includes('request.method === "GET" ? "read" : "update"')) {
      errors.push(`${file}: Function deployment reads and mutations must authorize the exact repository action`);
    }
  }
  if (file === "apps/api/src/routes/logic_function_management_routes.ts"
    && (text.match(/undefined, "update"/g)?.length ?? 0) < 4) {
    errors.push(`${file}: Function monitor, reconciliation, publication, and runtime mutations must require repository update authorization`);
  }
  if (file === "apps/api/src/routes/project_logic_routes.ts") {
    const authorization = text.indexOf("await authorizeProjectLogicResourceUpdate(");
    const draftWrite = text.indexOf("await context.logic.upsertDraft(");
    if (!text.includes("projects.authorizeResource(")
      || !text.includes('"update"')
      || authorization < 0
      || draftWrite < 0
      || authorization > draftWrite) {
      errors.push(`${file}: existing project Logic repositories must authorize update before any draft write`);
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic.ts") {
    if ((text.match(/tenant: platformTenantScope\(request\)/g)?.length ?? 0) < 3) {
      errors.push(`${file}: Logic preview, run, and evaluation runtimes must preserve the request tenant`);
    }
  }

  if (file === "apps/api/src/platform/logic/platform_logic_execution.ts") {
    if (!text.includes("tenantBoundLogicRequest")
      || !text.includes("./platform_logic_object_query_execution.js")
      || !text.includes("./platform_logic_semantic_search_execution.js")) {
      errors.push(`${file}: Logic execution must delegate tenant-sensitive object and vector operations to focused execution modules`);
    }
    if (text.includes("platformTenantScope()") && !text.includes("platformTenantScope(runtime.tenant)")) {
      errors.push(`${file}: Logic semantic object reads, vector writes, and vector searches must share the execution tenant`);
    }
  }

  if (file === "apps/api/src/platform/logic/platform_logic_object_query_execution.ts") {
    if (!text.includes("logicObjectReadAccess(definition, request, runtime)")
      || !text.includes("readLogicObjectQueryRecords(")
      || !text.includes("principal: runtime.principal")
      || !text.includes("objectAccess: runtime.objectAccess")) {
      errors.push(`${file}: Logic object reads must preserve the execution tenant through the governed query reader`);
    }
  }

  if (file === "apps/api/src/platform/logic/platform_logic_semantic_search_execution.ts") {
    if (!text.includes("platformTenantScope(runtime.tenant)")
      || (text.match(/organizationId: tenant\.organizationId/g)?.length ?? 0) < 2
      || (text.match(/spaceId: tenant\.spaceId/g)?.length ?? 0) < 2
      || !text.includes("semanticSearchVectorRecords(")) {
      errors.push(`${file}: Logic semantic object reads, vector writes, and vector searches must share the execution tenant`);
    }
  }

  if (file === "apps/api/src/platform/vector-store/platform_vector_store.ts") {
    if (!text.includes("status(tenant?: PlatformTenantScope)") || !text.includes("modelResources.registry(tenant)")) {
      errors.push(`${file}: vector-store status must resolve model indexes in the request tenant`);
    }
  }

  if (file === "apps/api/src/routes/vector_store.ts") {
    if (!text.includes("requireRouteSessionPermission")
      || (!text.includes("session.session?.spaceId") && !text.includes("routeSessionTenantScope(session)"))) {
      errors.push(`${file}: vector-store routes must use the active session tenant`);
    }
  }

  if (file === "apps/api/src/presets/core/platform_core_runtime_objects.ts"
    && !text.includes("modelResources.objectRecords(access)")) {
    errors.push(`${file}: model resource object projections must use the object access tenant`);
  }

  if (file === "apps/api/src/platform/agents/platform_agent_awareness_provider.ts"
    && !text.includes("options.modelResources.registry(access)")) {
    errors.push(`${file}: agent awareness must read model resources in the run tenant`);
  }

  if (file === "apps/api/src/platform/agents/platform_agent_awareness_common.ts") {
    if (!text.includes("identity?.organizationId ? { organizationId: identity.organizationId }")
      || !text.includes("identity?.spaceId ? { spaceId: identity.spaceId }")) {
      errors.push(`${file}: agent object access must preserve the run tenant`);
    }
  }

  if (file === "apps/api/src/presets/core/platform_core_runtime_catalog_tools.ts"
    && !text.includes("modelResources.registry(projectAccessFromAgentInput(input))")) {
    errors.push(`${file}: model-resource catalog tools must use the verified agent input tenant`);
  }

  if (file === "apps/api/src/platform/agents/platform_agents.ts") {
    if (!text.includes("options.resolveDefaultModel?.(tenant)")) {
      errors.push(`${file}: Agent draft default-model resolution must use the create request tenant`);
    }
  }

  if (file === "apps/api/src/platform/agents/platform_agent_draft_operations.ts"
    && !text.includes("await defaultModel(request)")) {
    errors.push(`${file}: Agent draft default-model resolution must use the create request tenant`);
  }

  if (file === "apps/api/src/platform/resource-management/resource_management_summary.ts"
    && !text.includes("aipControl.readSettings(options.projectAccess)")) {
    errors.push(`${file}: resource-management AIP limits must use the summary access tenant`);
  }

  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_memory.ts"
    && text.includes("listLongTurnIngestJobQueuePointers")
    && !text.includes("tenantScope: PlatformTenantScope = {}\n  ): Promise<TPointer[]>")) {
    errors.push(`${file}: legacy long-turn ingest queue reads must accept an explicit tenant scope`);
  }

  if (file === "apps/api/src/routes/agent_lite_public.ts") {
    if (!text.includes("access.scope.projectId") || !text.includes("access.scope.resourceId")) {
      errors.push(`${file}: public Agent Lite rate-limit keys must include publication project and resource scope`);
    }
  }

  if (file === "apps/api/src/core/persistence/tool_results.ts") {
    if (!text.includes("interface ToolResultScope extends PlatformTenantScope")
      || !text.includes("result: payload,\n        ...tenant")
      || !text.includes("resultId, platformTenantScope(filters)")) {
      errors.push(`${file}: tool-result writes and reads must share one explicit tenant scope`);
    }
  }

  if (file === "apps/api/src/routes/tools.ts") {
    if (!text.includes("requireRouteSessionUser")
      || (text.match(/organizationId: access\.organizationId/g)?.length ?? 0) < 2
      || (text.match(/spaceId: access\.spaceId/g)?.length ?? 0) < 2
      || !text.includes("tools.getResult(resultId, resultScope)")
      || !text.includes("scope: resultScope")) {
      errors.push(`${file}: tool-result reads and writes must preserve the authenticated request tenant`);
    }
  }

  if (file === "apps/api/src/presets/core/platform_core_runtime_tools.ts") {
    if (!text.includes("toolResultScopeFromInput")
      || !text.includes("credentialActor.organizationId")
      || !text.includes("credentialActor.spaceId")
      || !text.includes("...verifiedScope")) {
      errors.push(`${file}: Agent tool-result persistence must inherit the verified execution tenant`);
    }
  }

  if (file === "apps/api/src/routes/agent_job_scheduler.ts") {
    if (!text.includes("requireRouteSessionPermission")
      || !text.includes("routeSessionTenantScope(session)")) {
      errors.push(`${file}: Agent runtime queue diagnostics must query the active administrator tenant`);
    }
  }

  if (file === "apps/api/src/routes/mcp.ts") {
    if (!text.includes("requireRouteSessionUser")
      || (text.match(/\.\.\.mcpRouteTenant\(session\)/g)?.length ?? 0) < 3
      || !text.includes("username: session.user.username")) {
      errors.push(`${file}: MCP surface and RPC dispatch must preserve the active session tenant and credential actor`);
    }
  }

  if (file === "apps/api/src/platform/mcp/platform_mcp_protocol.ts") {
    if (!text.includes("credentialActor: context.actor")
      || !text.includes("organizationId: context.actor?.organizationId")
      || !text.includes("spaceId: context.actor?.spaceId")) {
      errors.push(`${file}: MCP Logic execution must preserve the authenticated tenant and credential actor`);
    }
  }

  if (
    file === "apps/api/src/platform/identity/platform_auth_postgres_repository.ts"
    && text.includes("platform_auth_api_keys")
  ) {
    if (!text.includes("status <> 'revoked'") || !text.includes("return Boolean(result.rowCount)")) {
      errors.push(`${file}: PostgreSQL API key revocation must be an atomic active-to-revoked transition`);
    }
    if (
      /delete from platform_auth_api_keys\s+where api_key_id/i.test(text)
      && !text.includes("async deleteUncommittedApiKey")
    ) {
      errors.push(`${file}: individual API keys must remain available for audit after revocation`);
    }
    if (!text.includes("async restoreApiKey") || !text.includes("async deleteUncommittedApiKey")) {
      errors.push(`${file}: API key repositories must distinguish audit compensation from revocation history`);
    }
    if (/service_account_id = \$3\s+and status <> 'revoked'/i.test(text)) {
      errors.push(`${file}: service-account API key listings must retain revoked audit records`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_postgres_repository.ts") {
    if (!text.includes("attachPostgresPoolErrorBoundary") || !text.includes('label: "platform-auth-postgres"')) {
      errors.push(`${file}: long-lived authentication PostgreSQL pools must consume idle client errors without terminating the API process`);
    }
    if (
      !text.includes("(issued_at, session_id) <")
      || !text.includes("count(*)::int as total")
      || !text.includes("count(*) filter (where revoked_at is null and expires_at > now())::int as active")
    ) {
      errors.push(`${file}: PostgreSQL session administration must page by issued-at/id and return exact active and total counts`);
    }
    if (
      !text.includes("(users.username, users.user_id) >")
      || !text.includes("(name, group_id) >")
      || !text.includes("with_external_identity")
    ) {
      errors.push(`${file}: PostgreSQL principal directories must use indexed tuple cursors and exact status/contact summaries`);
    }
    if (
      !text.includes("(name, source_id) >")
      || !text.includes("(name, service_account_id) >")
      || !text.includes("(created_at, api_key_id) <")
      || !text.includes("countIdentitySources")
      || !text.includes("countServiceAccounts")
      || !text.includes("countApiKeys")
    ) {
      errors.push(`${file}: identity-source, service-account, and API-key directories must use stable tuple cursors and exact summaries`);
    }
    if (!text.includes("(created_at, event_id) <") || !text.includes("countEvents") || !text.includes("group by event_type")) {
      errors.push(`${file}: authentication audit storage must page by created-at/id and return exact event-type summaries`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service.ts") {
    const forbidden = [
      ["identity source management permission is required", "PLATFORM_PERMISSION_AUTH_USERS_MANAGE"],
      ["service account management permission is required", "PLATFORM_PERMISSION_AUTH_USERS_MANAGE"],
      ["auth session management permission is required", "PLATFORM_PERMISSION_AUTH_USERS_MANAGE"],
      ["auth audit permission is required", "PLATFORM_PERMISSION_AUTH_USERS_MANAGE"]
    ];
    for (const [message, oldPermission] of forbidden) {
      const escapedMessage = message.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`${oldPermission}\\s*,\\s*"${escapedMessage}"`).test(text)) {
        errors.push(`${file}: ${message} must not reuse auth.users.manage`);
      }
    }
  }

  if (file === "apps/api/src/routes/auth_administration.ts") {
    if (!text.includes("handleAuthServiceAccountRoutes(request, response, url, auth)")) {
      errors.push(`${file}: auth administration must delegate service-account and API-key routes to their dedicated module`);
    }
    for (const permission of [
      "PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE",
      "PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE",
      "PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE",
      "PLATFORM_PERMISSION_AUTH_AUDIT_READ"
    ]) {
      if (!text.includes(permission)) {
        errors.push(`${file}: auth administration routes must enforce ${permission}`);
      }
    }
    if (!text.includes("requireAuthManagementSession(request, auth, PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE)")) {
      errors.push(`${file}: tenant session routes must require auth.sessions.manage`);
    }
    if (
      !text.includes("readAdminSessionListQuery(url)")
      || !text.includes("cursorIssuedAt")
      || !text.includes("cursorSessionId")
      || !text.includes('status must be active or all')
    ) {
      errors.push(`${file}: tenant session routes must validate bounded status and tuple cursor queries`);
    }
    if (
      !text.includes("readUserDirectoryQuery(url)")
      || !text.includes("cursorUsername")
      || !text.includes("cursorUserId")
      || !text.includes("readGroupDirectoryQuery(url)")
      || !text.includes("cursorName")
      || !text.includes("cursorGroupId")
    ) {
      errors.push(`${file}: user and group routes must validate stable tuple directory cursors`);
    }
    if (
      !text.includes("readIdentitySourceDirectoryQuery(url)")
      || !text.includes("cursorSourceId")
    ) {
      errors.push(`${file}: identity-source routes must validate stable tuple directory cursors`);
    }
    if (!text.includes("readAuditEventDirectoryQuery(url)") || !text.includes("cursorEventId")) {
      errors.push(`${file}: authentication audit routes must validate the created-at/event-id tuple cursor`);
    }
    if (!text.includes('url.pathname === "/api/auth/grant-catalog"') || !text.includes("requireAuthGrantCatalogUser")) {
      errors.push(`${file}: grant choices must use the dedicated user-or-service-account administration endpoint`);
    }
  }

  if (file === "apps/api/src/control_panel/control_panel.ts") {
    const authenticationStart = text.indexOf('if (module.moduleId === "authentication"');
    const sessionStart = text.indexOf('if (module.moduleId === "session-management"');
    const authenticationSummary = authenticationStart >= 0 && sessionStart > authenticationStart
      ? text.slice(authenticationStart, sessionStart)
      : "";
    if (!authenticationSummary || authenticationSummary.includes("identityAccess.sessions")) {
      errors.push(`${file}: authentication summaries must not read tenant sessions`);
    }
    if (!text.includes('moduleId: "session-management"')) {
      errors.push(`${file}: tenant sessions must have a dedicated Control Panel module`);
    }
    if (!text.includes("managePermission: AUTH_SESSIONS_MANAGE_PERMISSION")) {
      errors.push(`${file}: the session-management module must enforce auth.sessions.manage`);
    }
  }

  if (file === "apps/api/src/routes/control_panel.ts") {
    if (!text.includes("const actor = await requireControlPanelModuleReader(request, context, moduleId)")) {
      errors.push(`${file}: Control Panel settings reads must enforce each module readPermission`);
    }
    if (!text.includes("module.readPermission ?? PLATFORM_PERMISSION_PLATFORM_ADMIN")) {
      errors.push(`${file}: Control Panel module reads must fall back to platform.admin`);
    }
  }

  if (file === "apps/foundry-web/src/features/control-panel/panels/authentication/AuthenticationPanel.tsx") {
    if (text.includes("AUTH_USERS_MANAGE_PERMISSION")) {
      errors.push(`${file}: identity sources and tenant sessions must not share auth.users.manage`);
    }
    for (const permission of [
      "AUTH_IDENTITY_SOURCES_MANAGE_PERMISSION"
    ]) {
      if (!text.includes(permission)) errors.push(`${file}: authentication panel must enforce ${permission}`);
    }
    if (text.includes("/api/auth/admin/sessions") || text.includes("AUTH_SESSIONS_MANAGE_PERMISSION")) {
      errors.push(`${file}: identity-provider administration must not own tenant session operations`);
    }
    if (text.includes("controlPanel.authentication") || text.includes("aipControl.authentication")) {
      if (text.includes("aipControl.authentication")) {
        errors.push(`${file}: authentication copy must not remain under the AIP translation namespace`);
      }
      if (!text.includes("<Collapse") || !text.includes("createIdentitySourceOpen")) {
        errors.push(`${file}: identity-provider creation must use a collapsed Blueprint progressive flow`);
      }
      if (!text.includes("controlPanel.authentication.credentialBoundaryTitle")) {
        errors.push(`${file}: authentication UI must explain how identity-provider secrets differ from API and AIP credentials`);
      }
    }
    if (
      !text.includes("directorySummary")
      || !text.includes("directoryPage?.nextCursor")
      || !text.includes("identitySourceDirectoryPath")
      || !text.includes("loadCompleteIdentitySourceDirectory")
      || !text.includes("mergeKeyedItems")
      || !text.includes("new AbortController()")
      || !text.includes("controller.abort()")
      || text.includes("seenCursors")
    ) {
      errors.push(`${file}: identity-source paging and CSV export must delegate to the shared bounded directory client`);
    }
  }

  if (
    [
      "apps/foundry-web/src/features/control-panel/panels/authentication/IdentitySourceProtocolFields.tsx",
      "apps/foundry-web/src/features/control-panel/modules/ModuleSettings.tsx",
      "apps/foundry-web/src/features/control-panel/shared/utils.ts"
    ].includes(file)
    && text.includes("aipControl.authentication")
  ) {
    errors.push(`${file}: authentication helpers must not depend on the AIP translation namespace`);
  }

  if (
    file === "apps/foundry-web/src/features/control-panel/modules/ModuleSettings.tsx"
    && /aipControl\.(serviceAccounts|permissions|sessions|audit|home\.(authentication|sessionManagementDescription|organizationPermissions|serviceAccounts|enrollmentPermissions)|modules\.(registry\.(authentication|organizationPermissions|serviceAccounts|auditLog)|auditSummary))/.test(text)
  ) {
    errors.push(`${file}: account administration module copy must not depend on the AIP translation namespace`);
  }

  if (
    file.startsWith("apps/foundry-web/src/i18n/locales/")
    && (
      /"aipControl\.(authentication|serviceAccounts|permissions|sessions|audit)\./.test(text)
      || /"aipControl\.home\.(authentication|sessionManagementDescription|organizationPermissions|serviceAccounts|enrollmentPermissions)/.test(text)
      || /"aipControl\.modules\.(registry\.(authentication|organizationPermissions|serviceAccounts|auditLog)|auditSummary)/.test(text)
    )
  ) {
    errors.push(`${file}: legacy AIP account-administration translation keys must be removed`);
  }

  if (file === "apps/foundry-web/src/features/control-panel/panels/SessionManagementPanel.tsx") {
    if (text.includes("aipControl.sessions") || !text.includes("controlPanel.sessions")) {
      errors.push(`${file}: tenant-session copy must use the Control Panel translation namespace`);
    }
    if (!text.includes("AUTH_SESSIONS_MANAGE_PERMISSION")) {
      errors.push(`${file}: session management must enforce auth.sessions.manage`);
    }
    if (!text.includes("/api/auth/admin/sessions")) {
      if (!text.includes("adminSessionsPath")) {
        errors.push(`${file}: session management must use the explicit admin sessions directory client`);
      }
    }
    if (
      !text.includes("loadCompleteAdminSessionDirectory")
      || !text.includes("new AbortController()")
      || !text.includes("controller.abort()")
      || text.includes("seenCursors")
    ) {
      errors.push(`${file}: session CSV export must delegate to the shared bounded directory client`);
    }
  }

  if (file === "apps/foundry-web/src/features/control-panel/panels/service-accounts/ServiceAccountsPanel.tsx") {
    if (text.includes("aipControl.serviceAccounts") || text.includes("aipControl.permissions")) {
      errors.push(`${file}: service-account copy must not remain under the AIP translation namespace`);
    }
    if (!text.includes("controlPanel.serviceAccounts") || !text.includes("<Collapse") || !text.includes("createServiceAccountOpen")) {
      errors.push(`${file}: service-account creation must use the Control Panel namespace and collapsed Blueprint flow`);
    }
    if (!text.includes("AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION")) {
      errors.push(`${file}: service-account controls must enforce auth.service-accounts.manage`);
    }
    if (text.includes("onOpenAipSettings") || text.includes("openAipCredentials")) {
      errors.push(`${file}: service-account operations must not embed an AIP settings navigation action`);
    }
    if (
      !text.includes("directorySummary")
      || !text.includes("directoryPage?.nextCursor")
      || !text.includes("loadMoreSelectedApiKeys")
      || !text.includes("serviceAccountDirectoryPath")
      || !text.includes("serviceAccountApiKeyDirectoryPath")
      || !text.includes("loadCompleteServiceAccountDirectory")
      || !text.includes("mergeKeyedItems")
      || !text.includes("new AbortController()")
      || !text.includes("controller.abort()")
      || text.includes("seenAccountCursors")
      || text.includes("seenKeyCursors")
    ) {
      errors.push(`${file}: service-account paging and CSV export must delegate to bounded shared account and API-key clients`);
    }
    if (!text.includes('"/api/auth/grant-catalog"') || !text.includes("<AuthorizationChoiceField")) {
      errors.push(`${file}: service-account grant editors must use the shared Blueprint grant catalog`);
    }
    if (text.includes("updateNewServiceAccountForm({ roles: event.currentTarget.value })")) {
      errors.push(`${file}: service-account roles must not fall back to comma-separated free text`);
    }
    if (text.includes("/api/auth/service-accounts/") && text.includes("/api-keys/")) {
      if (!text.includes("apiKeyPendingRevoke") || !text.includes("onConfirm={() => void revokeApiKey()}")) {
        errors.push(`${file}: API key revocation must use a Blueprint confirmation alert`);
      }
      if (text.includes("async function deleteApiKey") || text.includes("API key deleted")) {
        errors.push(`${file}: service-account API key UI must use revocation terminology`);
      }
      if (!text.includes("apiKeyStatus.${apiKey.status}") || !text.includes("apiKey.revokedAt")) {
        errors.push(`${file}: revoked API keys must remain visible with localized status and audit time`);
      }
      const revokeStart = text.indexOf("async function revokeApiKey");
      const copyStart = text.indexOf("async function copyToken", revokeStart);
      const revokeBlock = revokeStart >= 0 && copyStart > revokeStart ? text.slice(revokeStart, copyStart) : "";
      if (!revokeBlock.includes("setNewApiKeyToken(null)")) {
        errors.push(`${file}: revoking an API key must clear its one-time token from the UI`);
      }
    }
  }

  if (
    file === "apps/foundry-web/src/features/control-panel/panels/AuditLogPanel.tsx"
    && !text.includes("AUTH_AUDIT_READ_PERMISSION")
  ) {
    errors.push(`${file}: authentication audit reads must enforce auth.audit.read`);
  }
  if (file === "apps/foundry-web/src/features/control-panel/panels/AuditLogPanel.tsx") {
    if (text.includes("aipControl.audit") || !text.includes("controlPanel.audit")) {
      errors.push(`${file}: authentication audit copy must use the Control Panel translation namespace`);
    }
    if (text.includes("ControlPanelApprovalsResponse") || text.includes("approvalAuditEvents")) {
      errors.push(`${file}: authentication audit must not synthesize approval records from the separate approval workflow`);
    }
    if (
      !text.includes("summary.total")
      || !text.includes("page?.nextCursor")
      || !text.includes("auditEventDirectoryPath")
      || !text.includes("loadCompleteAuditEventDirectory")
      || !text.includes("mergeKeyedItems")
      || !text.includes("new AbortController()")
      || !text.includes("controller.abort()")
      || text.includes("seenCursors")
    ) {
      errors.push(`${file}: authentication audit paging and CSV export must delegate to the shared bounded directory client`);
    }
  }

  if (file === "apps/foundry-web/src/features/control-panel/panels/UserActivityMetricsPanel.tsx") {
    if (!text.includes("setAuditEventTotal(eventsResponse.summary.total)") || text.includes("{auditEvents.length}</strong>")) {
      errors.push(`${file}: user-activity audit totals must use the exact audit summary, not the bounded recent-event page`);
    }
  }

  if (file === "apps/foundry-web/src/features/control-panel/panels/EmailSettingsPanel.tsx") {
    if (!text.includes("auditSummaryMatchingCount(auditSummary") || text.includes("value={notificationEvents.length}")) {
      errors.push(`${file}: email audit-signal totals must use the exact event-type summary, not the bounded recent-event page`);
    }
  }

  if (file === "apps/foundry-web/src/features/control-panel/panels/GovernanceOverviewPanel.tsx") {
    if (
      !text.includes("count: snapshot.auditSummary.total")
      || !text.includes('auditSummaryCount(snapshot.auditSummary, "user")')
      || text.includes("const approvalEvents = snapshot.auditEvents")
    ) {
      errors.push(`${file}: governance audit and identity counts must use exact identity-audit summaries without projecting approval events`);
    }
  }

  if (file === "packages/shared/src/control_panel.ts") {
    if (!text.includes("extends PageEnvelope<ControlPanelApprovalRecord, ControlPanelApprovalListCursor>") || !text.includes("byStatus")) {
      errors.push(`${file}: approval directory responses must expose exact status summaries and stable bounded cursors`);
    }
  }

  if (file === "apps/api/src/platform/experience_persistence.ts") {
    if (!text.includes("listControlPanelApprovalPage") || !text.includes("countControlPanelApprovals")) {
      errors.push(`${file}: approval persistence must expose a dedicated bounded page and exact count contract`);
    }
  }

  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_experience.ts") {
    if (!text.includes("(created_at, approval_id) <") || !text.includes("group by status")) {
      errors.push(`${file}: PostgreSQL approval storage must use tuple cursors and grouped exact status counts`);
    }
  }

  if (file === "apps/api/src/routes/control_panel.ts") {
    if (!text.includes("readControlPanelApprovalListQuery") || !text.includes("cursorApprovalId") || !text.includes("limit > 500")) {
      errors.push(`${file}: approval routes must validate bounded filters and paired cursor fields`);
    }
  }

  if (file === "apps/api/src/control_panel/control_panel.ts") {
    const auditStart = text.indexOf('module.moduleId === "audit-log"');
    const auditEnd = text.indexOf("return {", auditStart + 40);
    const auditBlock = auditStart >= 0 && auditEnd > auditStart ? text.slice(auditStart, auditEnd) : "";
    if (!text.includes("listControlPanelApprovalDirectory") || !text.includes("countControlPanelApprovals")) {
      errors.push(`${file}: approval service must compose bounded pages with exact status summaries`);
    }
    if (auditBlock.includes("approval")) {
      errors.push(`${file}: identity audit module summaries must not load the separate approval workflow`);
    }
  }

  if (file === "apps/foundry-web/src/features/control-panel/panels/ApprovalsPanel.tsx") {
    if (text.includes("aipControl.approvals") || text.includes("aip-control-approval")) {
      errors.push(`${file}: general approval workflow must use Control Panel-owned copy and CSS classes`);
    }
    if (
      !text.includes("approvalSummary.byStatus")
      || !text.includes("approvalPage?.nextCursor")
      || !text.includes("controlPanelApprovalDirectoryPath")
      || !text.includes("loadCompleteControlPanelApprovalDirectory")
      || !text.includes("mergeKeyedItems")
      || !text.includes("new AbortController()")
      || !text.includes("controller.abort()")
      || text.includes("seenCursors")
    ) {
      errors.push(`${file}: approval paging and CSV export must delegate to the shared bounded directory client`);
    }
  }

  if (file === "apps/foundry-web/src/features/control-panel/shared/approvals.ts") {
    if (!text.includes("collectCursorPages") || !text.includes("ended early") || !text.includes("maxItems: 100_000") || text.includes("seenCursors")) {
      errors.push(`${file}: shared approval traversal must use bounded, cancellable cursor pagination`);
    }
  }

  if (file === "apps/foundry-web/src/features/control-panel/shared/authDirectories.ts") {
    for (const token of [
      "collectCursorPages",
      "loadCompleteAdminSessionDirectory",
      "loadCompleteIdentitySourceDirectory",
      "loadCompleteAuditEventDirectory",
      "loadCompleteServiceAccountDirectory",
      "loadCompleteServiceAccountApiKeyDirectory",
      "loadCompleteUserDirectory",
      "loadCompleteGroupDirectory",
      "mapWithConcurrency",
      "maxItems",
      "signal: options.signal",
      "ended early"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: authentication directories must centralize bounded, cancellable cursor traversal (${token})`);
      }
    }
  }

  if (file === "apps/foundry-web/src/features/control-panel/panels/ContactInformationPanel.tsx") {
    if (
      !text.includes("AUTH_USERS_MANAGE_PERMISSION")
      || !text.includes("userDirectoryPath")
      || !text.includes("loadCompleteUserDirectory")
      || !text.includes("mergeKeyedItems")
      || !text.includes("new AbortController()")
      || !text.includes("controller.abort()")
      || text.includes("contact directory pagination returned a repeated cursor")
    ) {
      errors.push(`${file}: contact directory paging and export must use the cancellable shared user directory client`);
    }
  }

  if (file === "apps/foundry-web/src/features/control-panel/marketplace/RemoteMarketplaceStoresPanel.tsx") {
    if (
      !text.includes("loadCompleteGroupDirectory")
      || !text.includes("new AbortController()")
      || !text.includes("controller.abort()")
      || text.includes("/api/auth/groups")
    ) {
      errors.push(`${file}: remote marketplace group policy reads must use the cancellable shared group directory client`);
    }
  }

  const moduleApprovalConsumers = new Map([
    ["apps/foundry-web/src/features/control-panel/panels/PluginRegistryPanel.tsx", "plugin-registry"],
    ["apps/foundry-web/src/features/control-panel/panels/NetworkEgressPanel.tsx", "network-egress"],
    ["apps/foundry-web/src/features/control-panel/panels/ContentSecurityPolicyPanel.tsx", "content-security-policy"],
    ["apps/foundry-web/src/features/control-panel/panels/EmailSettingsPanel.tsx", "email-settings"],
    ["apps/foundry-web/src/features/control-panel/panels/ModelingObjectivePanel.tsx", "modeling-objective"],
    ["apps/foundry-web/src/features/control-panel/panels/ObjectDatabasesPanel.tsx", "object-databases"],
    ["apps/foundry-web/src/features/control-panel/panels/ActionRegistryPanel.tsx", "actions"],
    ["apps/foundry-web/src/features/control-panel/panels/ToolboxRegistryPanel.tsx", "toolboxes"],
    ["apps/foundry-web/src/features/control-panel/panels/DataConnectionGovernancePanel.tsx", "data-connection"],
    ["apps/foundry-web/src/features/control-panel/panels/LogicGovernancePanel.tsx", "aip-logic"]
  ]);
  const approvalModuleId = moduleApprovalConsumers.get(file);
  if (approvalModuleId && (
    !text.includes("loadCompleteControlPanelApprovalDirectory")
    || !text.includes(`moduleId: "${approvalModuleId}"`)
    || text.includes('apiGet<ControlPanelApprovalsResponse>("/api/control-panel/approvals')
  )) {
    errors.push(`${file}: module approval lookups must traverse the complete module-scoped pending directory`);
  }

  if ([
    "apps/foundry-web/src/features/control-panel/panels/UserActivityMetricsPanel.tsx",
    "apps/foundry-web/src/features/control-panel/panels/FoundrySuitePanel.tsx",
    "apps/foundry-web/src/features/control-panel/panels/PlatformExperiencePanel.tsx",
    "apps/foundry-web/src/features/control-panel/panels/GovernanceOverviewPanel.tsx"
  ].includes(file) && !text.includes('loadCompleteControlPanelApprovalDirectory({ status: "pending" })')) {
    errors.push(`${file}: global pending-approval metrics must traverse the complete pending directory`);
  }

  if (
    [
      "apps/foundry-web/src/features/control-panel/home/ControlPanelNav.tsx",
      "apps/foundry-web/src/features/control-panel/home/ControlPanelHomeModel.tsx"
    ].includes(file)
  ) {
    if (/aipControl\.home\.(authentication|sessionManagementDescription|organizationPermissions|serviceAccounts|enrollmentPermissions)/.test(text)) {
      errors.push(`${file}: account-administration navigation copy must not remain under the AIP namespace`);
    }
    if (!text.includes("controlPanel.navigation") || !text.includes("controlPanel.sessions")) {
      errors.push(`${file}: account-administration navigation must use Control Panel-owned translation keys`);
    }
  }

  if (file === "apps/foundry-web/src/features/control-panel/panels/OrganizationPermissionsPanel.tsx") {
    if (text.includes("aipControl.permissions")) {
      errors.push(`${file}: user and group copy must not remain under the AIP translation namespace`);
    }
    if (
      !text.includes("controlPanel.permissions")
      || !text.includes("<Collapse")
      || !text.includes("createUserOpen")
      || !text.includes("createGroupOpen")
    ) {
      errors.push(`${file}: user and group creation must use collapsed Blueprint progressive flows`);
    }
    if (!text.includes("<Tabs") || !text.includes('activeSection === "authorization"')) {
      errors.push(`${file}: users, groups, and the authorization model must remain separated by Blueprint tabs`);
    }
    if (!text.includes("assignable: role.assignable !== false")) {
      errors.push(`${file}: role choices must preserve backend assignability metadata`);
    }
    if (!text.includes("defaultSelected: role.defaultForNewUsers === true")) {
      errors.push(`${file}: new-user defaults must be derived from authorization-model metadata`);
    }
    if (!text.includes("id: group.groupId")) {
      errors.push(`${file}: group choices must use stable group ids rather than mutable names`);
    }
  }

  if (file === "apps/foundry-web/src/features/control-panel/panels/AuthorizationChoiceField.tsx") {
    if (!text.includes("option?.assignable !== false || selected")) {
      errors.push(`${file}: legacy roles must be removable without allowing new assignments`);
    }
    if (!text.includes("<MenuDivider") || !text.includes("option.description")) {
      errors.push(`${file}: permission choices must display backend categories and descriptions`);
    }
  }

  if (file === "apps/foundry-web/src/features/auth/AccountSettingsProfileView.tsx") {
    if (!text.includes("authRoleLabel") || !text.includes("authPermissionLabel")) {
      errors.push(`${file}: account access summaries must render localized grant labels instead of raw ids`);
    }
    if (!text.includes("permissionGroups") || !text.includes("permission.grantsAll")) {
      errors.push(`${file}: account access summaries must separate full access from grouped effective permissions`);
    }
  }

  if (file === "apps/api/src/routes/auth.ts") {
    for (const publicRoute of ["/api/auth/register", "/api/auth/password-recovery/question", "/api/auth/password-recovery/reset"]) {
      if (!text.includes(publicRoute)) errors.push(`${file}: governed public-account route must remain available (${publicRoute})`);
    }
  }

  if (file === "apps/foundry-web/src/features/auth/FoundryAuthScreen.tsx") {
    for (const removedPattern of ["googleProvider", "loginTenantScopeFromLocation"]) {
      if (text.includes(removedPattern)) errors.push(`${file}: current login design must not restore provider special-casing or browser tenant routing (${removedPattern})`);
    }
    if (!text.includes("useFoundryAuthController") || !text.includes("FoundryAuthForm")) {
      errors.push(`${file}: login screen must delegate the current provider-driven sign-in flow to its bounded controller and form`);
    }
  }

  if (file === "apps/foundry-web/src/features/auth/sign-in/FoundryAuthForm.tsx") {
    if (!text.includes("externalProviders.map") || !text.includes("signInWithPasskey") || !text.includes('onModeChange("recover")')) {
      errors.push(`${file}: account entry must preserve provider, passkey, registration, and recovery choices`);
    }
  }

  if (file === "apps/foundry-web/src/features/auth/sign-in/useFoundryAuthController.ts") {
    for (const removedPattern of ["googleProvider", "loginTenantScopeFromLocation"]) {
      if (text.includes(removedPattern)) errors.push(`${file}: current sign-in controller must not restore provider special-casing or browser tenant routing (${removedPattern})`);
    }
    if (!text.includes("signInWithPasskey") || !text.includes("signInWithProvider") || !text.includes('"/api/auth/register"') || !text.includes('"/api/auth/password-recovery/reset"')) {
      errors.push(`${file}: auth controller must preserve generic provider, passkey, public registration, and recovery flows`);
    }
  }

  if (file === "apps/api/src/http/route_session_auth.ts") {
    if (text.includes("requireStrongInteractiveAuthentication(session);") || !text.includes('session.session?.assurance === "phishing_resistant"')) {
      errors.push(`${file}: read permission checks must not impose a global strong-authentication gate; sensitive routes must opt in explicitly`);
    }
  }

  if (file === "apps/api/src/platform/identity/platform_auth_service_access.ts") {
    if (!text.includes("if (resolution.authenticated) return { allowed: true, publicRoute: false, resolution };") || text.includes("mutationRequiresStrongAuthentication")) {
      errors.push(`${file}: the router boundary must not impose MFA on every authenticated mutation; high-risk routes must opt into strong authentication explicitly`);
    }
  }
}

export function checkAuthServiceAccountRouteBoundary(file, text, errors) {
  if (file !== "apps/api/src/routes/auth_service_account_routes.ts") return;

  for (const token of [
    "handleAuthServiceAccountRoutes(",
    '"/api/auth/service-accounts"',
    '"/api/auth/service-accounts/:serviceAccountId"',
    '"/api/auth/service-accounts/:serviceAccountId/api-keys"',
    '"/api/auth/service-accounts/:serviceAccountId/api-keys/:apiKeyId"',
    "PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE",
    "requireAuthServiceAccountManagementUser(",
    "readServiceAccountDirectoryQuery(",
    "cursorServiceAccountId",
    "readApiKeyDirectoryQuery(",
    "cursorApiKeyId",
    "auth.listServiceAccounts",
    "auth.createServiceAccount",
    "auth.updateServiceAccount",
    "auth.deleteServiceAccount",
    "auth.listServiceAccountApiKeys",
    "auth.createServiceAccountApiKey",
    "auth.revokeServiceAccountApiKey",
    "sendRouteError(response"
  ]) {
    if (!text.includes(token)) {
      errors.push(`${file}: dedicated service-account routes must retain ${token}`);
    }
  }
  if (!text.includes("cursorName and cursorServiceAccountId must be provided together")) {
    errors.push(`${file}: service-account directory routes must validate paired tuple cursors`);
  }
  if (!text.includes("cursorCreatedAt and cursorApiKeyId must be provided together")) {
    errors.push(`${file}: API-key directory routes must validate paired tuple cursors`);
  }
  if (!text.includes("cursorCreatedAt must be an ISO timestamp")) {
    errors.push(`${file}: API-key directory routes must validate ISO cursor timestamps`);
  }
  if (
    text.includes("/api/auth/service-accounts/:serviceAccountId/api-keys/:apiKeyId")
    && !text.includes("auth.revokeServiceAccountApiKey")
  ) {
    errors.push(`${file}: DELETE on an individual service-account API key must invoke revocation semantics`);
  }
}
