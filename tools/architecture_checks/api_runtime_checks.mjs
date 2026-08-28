import {
  isPlatformRouteContributionSource,
  isPlatformRouteRegistryFile,
  isPlatformRouteTypesFile
} from "./platform_feature_check_helpers.mjs";

function sourceWithoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

export function checkApiRouterServiceDispatch(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/http/api_router.ts") {
    if (source.includes("runtime.services.")) {
      errors.push(`${file}: API router must not access runtime services directly`);
    }
    if (source.includes("runtimeCapabilityService")) {
      errors.push(`${file}: API router must delegate capability route wiring to the platform route registry`);
    }
    if (/handle[A-Z]\w*Routes/.test(source)) {
      errors.push(`${file}: API router must not import or wire route handlers directly`);
    }
    if (source.includes("routeWithService")) {
      errors.push(`${file}: API router must use buildPlatformRouteEntries, not local service route helpers`);
    }
    if (!source.includes("buildPlatformRouteEntries")) {
      errors.push(`${file}: API router must dispatch entries built by the platform route registry`);
    }
    return;
  }

  if (isPlatformRouteContributionSource(file) || isPlatformRouteTypesFile(file)) {
    if (source.includes("runtime.services.")) {
      errors.push(`${file}: service-backed route wiring must use runtime capabilities, not direct runtime.services access`);
    }
    if (source.includes("handlePresetRoute") || source.includes("presetRoute()")) {
      errors.push(`${file}: source-specific routes must be contributed by plugins, not runtime.handlePresetRoute`);
    }
    if (source.includes("runtimeCapabilityService(runtime, service)")) {
      errors.push(`${file}: service dispatch must pass the route capability id, not only the service key`);
    }
    if (source.includes('"core.code.foundry"')) {
      errors.push(`${file}: foundry code routes must be mounted by the declared core.code capability`);
    }
  }

  if (isPlatformRouteTypesFile(file)) {
    if (!source.includes("runtimeCapabilityService(runtime, capabilityId, service)")) {
      errors.push(`${file}: missing capability-id-resolved service dispatch helper`);
    }
    if (!source.includes("PlatformRouteContribution")) {
      errors.push(`${file}: route registry must expose route contribution contracts`);
    }
  }

  if (isPlatformRouteRegistryFile(file)) {
    if (!source.includes("activePluginRouteEntries")) {
      errors.push(`${file}: route registry must mount active plugin route contributions`);
    }
    if (source.includes("context.presets.find") || source.includes("preset.pluginIds")) {
      errors.push(`${file}: plugin route activation must come from runtime plugin composition, not preset pluginIds`);
    }
  }
}

export function checkPlatformAuthBypassDisabled(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/platform/identity/platform_auth.ts" && source.includes("const FORCE_PLATFORM_AUTH_BYPASS = true")) {
    errors.push(`${file}: platform auth bypass must not be forced on; use PLATFORM_AUTH_DEV_ADMIN_BYPASS in .env for local development`);
  }
  if (file === "apps/api/src/platform/identity/platform_auth_service_session_helpers.ts") {
    for (const token of [
      "devAdminBypassPermittedForRuntime",
      'process.env.NODE_ENV?.trim().toLowerCase() !== "production"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: development administrator bypass must fail closed in production (${token})`);
      }
    }
  }
  if (file !== "apps/api/src/server.ts") return;
  for (const token of [
    "process.env.PLATFORM_AUTH_REQUIRED",
    "process.env.PLATFORM_AUTH_REQUIRED",
    "process.env.PLATFORM_AUTH_DEV_ADMIN_BYPASS",
    "process.env.PLATFORM_AUTH_DEV_ADMIN_BYPASS"
  ]) {
    if (source.includes(token)) {
      errors.push(`${file}: API server startup must not override auth env flags (${token}); use .env instead`);
    }
  }
}

export function checkMcpProtocolBatchBoundary(file, text, errors) {
  if (file !== "apps/api/src/platform/mcp/platform_mcp_protocol.ts") return;
  const source = sourceWithoutComments(text);
  for (const token of [
    "MAX_MCP_JSON_RPC_BATCH_SIZE = 100",
    "MAX_MCP_JSON_RPC_BATCH_CONCURRENCY = 8",
    "payload.length > MAX_MCP_JSON_RPC_BATCH_SIZE",
    "handleBatchRequests(payload, context)",
    "offset += MAX_MCP_JSON_RPC_BATCH_CONCURRENCY",
    ".slice(offset, offset + MAX_MCP_JSON_RPC_BATCH_CONCURRENCY)"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: MCP JSON-RPC batches must remain size-limited and concurrency-bounded (${token})`);
    }
  }
  if (/Promise\.all\(payload\.map\(/.test(source)) {
    errors.push(`${file}: MCP JSON-RPC batches must not dispatch the full client-controlled payload concurrently`);
  }
}

export function checkBoundedRouteQueryParameters(file, text, errors) {
  const source = sourceWithoutComments(text);
  const requiredTokens = new Map([
    ["apps/api/src/http/route_helpers.ts", [
      "DEFAULT_MAX_POSITIVE_INTEGER_QUERY_PARAM = 5_000",
      "parsed > effectiveMaximum",
      "must be at most"
    ]],
    ["apps/api/src/asset_graph/route_model.ts", [
      "MAX_ASSET_GRAPH_LIMIT = 5_000",
      "MAX_ASSET_GRAPH_DEPTH = 64",
      "validatePositiveInteger(params, [\"limit\"], MAX_ASSET_GRAPH_LIMIT, errors)",
      "validatePositiveInteger(params, [\"depth\"], MAX_ASSET_GRAPH_DEPTH, errors)"
    ]],
    ["apps/api/src/workflow_lineage/routes/route_model.ts", [
      "MAX_WORKFLOW_LINEAGE_RELATIONSHIP_LIMIT = 5_000",
      "parsed > MAX_WORKFLOW_LINEAGE_RELATIONSHIP_LIMIT",
      "limit must be at most"
    ]]
  ]);
  for (const token of requiredTokens.get(file) ?? []) {
    if (!source.includes(token)) {
      errors.push(`${file}: client-controlled positive integer query parameters must remain bounded (${token})`);
    }
  }
}

export function checkMaritimeSimulationBindingBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  const requiredTokens = new Map([
    ["apps/api/src/routes/simulation.ts", [
      'requiredSimulationMaritimeObject(body, "ontologyBindings")',
      'requiredSimulationMaritimeObject(body, "simulationBinding")'
    ]],
    ["apps/api/src/platform/simulation/capabilities/maritime-port-call/maritime_port_call_ontology_materializer.ts", [
      'readonly ontologyBindings: unknown',
      'source: "request_v1"'
    ]],
    ["apps/api/src/platform/simulation/capabilities/maritime-port-call/maritime_port_call_bootstrap.ts", [
      'readonly simulationBinding: unknown',
      'requiredRecord(value, "simulationBinding")',
      'profiles[0]!.manifestDigest',
      'source: "request_v1"'
    ]],
    ["apps/api/src/platform/simulation/platform_simulation.ts", [
      "manifestDigest: simulationCapabilityProfileDigest(manifest)"
    ]],
    ["apps/foundry-web/src/features/gotham/services/gothamSimulationLaunchClient.ts", [
      "new Map((capabilities.profiles ?? []).map((profile) => [profile.profileId, profile]))",
      "assertLaunchSimulationBinding(body, profileId, readyProfiles.get(profileId))",
      "selectLatestGothamSimulationLaunchFiles(files.items)",
      "if (!latestByFileName.has(file.fileName))"
    ]]
  ]);
  for (const token of requiredTokens.get(file) ?? []) {
    if (!source.includes(token)) {
      errors.push(`${file}: maritime Simulation must require versioned request bindings (${token})`);
    }
  }
  if (
    file === "apps/api/src/platform/simulation/capabilities/maritime-port-call/maritime_port_call_ontology_materializer.ts"
    || file === "apps/api/src/platform/simulation/capabilities/maritime-port-call/maritime_port_call_bootstrap.ts"
  ) {
    for (const retiredToken of ["legacy_compatibility_v1", "legacy_registry_adapter", "LEGACY_ONTOLOGY_BINDING_CONTRACT"]) {
      if (source.includes(retiredToken)) {
        errors.push(`${file}: maritime Simulation must not restore hard-coded binding fallback ${retiredToken}`);
      }
    }
  }
}

export function checkRuntimeLifecycleObservabilityBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/server.ts") {
    for (const token of [
      "PlatformRuntimeLifecycleEventStore",
      'event: "starting"',
      'event: "ready"',
      'event: "recovered"',
      'event: "draining"',
      "shutdownSteps: result.steps",
      "runtimeLifecycleEvents = (limit)",
      "PlatformRuntimeDiagnosticMonitor",
      "runtimeDiagnostics = (limit)",
      "runtimeDiagnostics.start()",
      "runtimeDiagnostics.stop()",
      "PlatformRuntimeDiagnosticAlertStore",
      "runtimeDiagnosticAlerts = (limit)",
      "PlatformRuntimeRequestDiagnostics",
      "runtimeRequestDiagnostics.begin",
      "requestDiagnostic.end",
      "requestContext: runtimeRequestDiagnostics.snapshot()",
      "PlatformRuntimeDependencyHealthService",
      "runtimeDependencyHealth = ()",
      "PlatformRuntimeDependencyMonitor",
      "runtimeDependencyMonitor.start()",
      "runtimeDependencyMonitor?.stop()",
      "runtimeDependencyMonitorStatus = ()",
      "PlatformRuntimeDependencyAlertStore",
      "runtimeDependencyAlerts = (limit)",
      "initialStatuses: await runtimeDependencyAlerts.latestStatuses()"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime startup and shutdown must persist lifecycle observability (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/system.ts") {
    for (const token of [
      'url.pathname === "/api/runtime/lifecycle-events"',
      "PLATFORM_PERMISSION_PLATFORM_ADMIN",
      "runtime lifecycle history requires platform admin permission",
      "context.system.runtimeLifecycleEvents"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime lifecycle history must remain an administrator-only system-service route (${token})`);
      }
    }
    for (const token of [
      'url.pathname === "/api/runtime/dependency-alerts"',
      "runtime dependency alert history requires platform admin permission",
      "context.system.runtimeDependencyAlerts"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime dependency alert history must remain an administrator-only system-service route (${token})`);
      }
    }
    for (const token of [
      'url.pathname === "/api/runtime/dependency-monitor"',
      "runtime dependency monitor status requires platform admin permission",
      "context.system.runtimeDependencyMonitorStatus"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: dependency monitor self-health must remain an administrator-only system-service route (${token})`);
      }
    }
    for (const token of [
      'url.pathname === "/api/runtime/dependencies"',
      "runtime dependency health requires platform admin permission",
      "context.system.runtimeDependencyHealth"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime dependency health must remain an administrator-only system-service route (${token})`);
      }
    }
    for (const token of [
      'url.pathname === "/api/runtime/diagnostic-alerts"',
      "runtime diagnostic alert history requires platform admin permission",
      "context.system.runtimeDiagnosticAlerts"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime diagnostic alert history must remain an administrator-only system-service route (${token})`);
      }
    }
    for (const token of [
      'url.pathname === "/api/runtime/diagnostics"',
      "runtime diagnostics requires platform admin permission",
      "context.system.runtimeDiagnostics"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: live runtime diagnostics must remain an administrator-only system-service route (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/runtime_capabilities.ts") {
    if (!source.includes('"/api/runtime/lifecycle-events"')) {
      errors.push(`${file}: core.system must declare the runtime lifecycle history route`);
    }
    if (!source.includes('"/api/runtime/diagnostics"')) {
      errors.push(`${file}: core.system must declare the live runtime diagnostics route`);
    }
    if (!source.includes('"/api/runtime/diagnostic-alerts"')) {
      errors.push(`${file}: core.system must declare the runtime diagnostic alert history route`);
    }
    if (!source.includes('"/api/runtime/dependencies"')) {
      errors.push(`${file}: core.system must declare the runtime dependency health route`);
    }
    if (!source.includes('"/api/runtime/dependency-alerts"')) {
      errors.push(`${file}: core.system must declare the runtime dependency alert history route`);
    }
    if (!source.includes('"/api/runtime/dependency-monitor"')) {
      errors.push(`${file}: core.system must declare the dependency monitor self-health route`);
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/panels/RuntimeCapabilitiesPanel.tsx") {
    for (const token of [
      "apiGetWithSignal<PlatformRuntimeDiagnosticsResponse>",
      '"/api/runtime/diagnostics?limit=30"',
      "apiGetWithSignal<PlatformRuntimeDiagnosticAlertEventsResponse>",
      '"/api/runtime/diagnostic-alerts?limit=20"',
      "apiGetWithSignal<PlatformRuntimeDependencyHealthResponse>",
      '"/api/runtime/dependencies"',
      "apiGetWithSignal<PlatformRuntimeDependencyMonitorStatusResponse>",
      '"/api/runtime/dependency-monitor"',
      "apiGetWithSignal<PlatformRuntimeDependencyAlertEventsResponse>",
      '"/api/runtime/dependency-alerts?limit=20"',
      "useVisibilityAwarePolling({",
      "intervalMs: 15_000",
      "leading: false",
      "loadRuntimeDiagnostics(signal)",
      "loadDiagnosticAlerts(signal)",
      "loadDependencyHealth(signal)",
      "loadDependencyMonitor(signal)",
      "loadDependencyAlerts(signal)",
      "runtimeDiagnosticIntent",
      "runtimeDiagnosticAlertIntent",
      "runtimeDependencyIntent",
      "runtimeDependencyMonitorIntent",
      "runtimeDependencyAlertIntent"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Control Panel must expose automatically refreshed live runtime diagnostics (${token})`);
      }
    }
    if (source.includes("window.setInterval")) {
      errors.push(`${file}: Control Panel runtime diagnostics must not use overlapping or background-blind interval polling`);
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_dependency_health.ts") {
    for (const token of [
      "this.services.persistence.ping()",
      "this.services.redis.status()",
      "this.services.vectorStore.status()",
      "this.services.projectionScheduler?.status()",
      "this.services.materializationWorkerScheduler?.status()",
      "this.services.agentJobScheduler?.status()",
      "Promise.race",
      "safeErrorMessage",
      'reason: "scheduler_disabled"',
      'reason: error instanceof DependencyProbeTimeoutError ? "probe_timed_out" : "probe_error"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: dependency health must compose bounded official runtime service probes (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_dependency_monitor.ts") {
    for (const token of [
      "await this.inspectNow()",
      "this.health.inspect()",
      "this.lastStatuses",
      "this.notificationTail",
      "platformRuntimeDependencyMonitorIntervalMs",
      "consecutiveFailures",
      "lastSuccessAt",
      "staleAfterMs",
      "safeMonitorErrorMessage"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: background dependency monitoring must serialize samples and state transitions (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_dependency_alerts.ts") {
    for (const token of [
      "dependency-alert-events.jsonl",
      "latestStatuses()",
      "runtimeDependencyAlertAction",
      "MAX_STORED_EVENTS"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: dependency alerts must remain bounded, persistent, and restart-aware (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_request_diagnostics.ts") {
    for (const token of [
      "diagnosticPathname(pathname)",
      "pathname.split(\"?\", 1)",
      "IGNORED_DIAGNOSTIC_PATHS.has(normalizedPathname)",
      "recentHighCostRequests",
      "memoryGrowthBytes",
      "maxRecentRequests",
      "this.active.delete(request.requestId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime request diagnostics must remain query-safe, bounded, and completion-aware (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_diagnostic_alerts.ts") {
    for (const token of ["change.requestContext", "activeRequests", "recentHighCostRequests"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime diagnostic alerts must persist request attribution (${token})`);
      }
    }
  }
}

export function checkRouteHandlersDoNotBindAppRoot(file, text, errors) {
  if (!file.startsWith("apps/api/src/routes/")) return;
  const source = sourceWithoutComments(text);
  if (/\bappRoot\b/.test(source)) {
    errors.push(`${file}: platform route handlers must receive runtime services, not appRoot`);
  }
}

export function checkRouteHandlersDoNotOwnPostgres(file, text, errors) {
  if (!file.startsWith("apps/api/src/routes/") || /(?:\.test|\.integration\.test)\.ts$/u.test(file)) return;
  const source = sourceWithoutComments(text);
  const violations = [
    [/(?:from|import\s*)\s*["'][^"']*\/core\/persistence\/postgres\//u, "import concrete PostgreSQL persistence"],
    [/\bqueryPostgresTenant\b/u, "call queryPostgresTenant"],
    [/\bnew\s+(?:pg\.)?Pool\s*\(/u, "create a PostgreSQL pool"],
    [/\b(?:pool|client)\.query\s*\(/u, "execute raw SQL"]
  ];
  for (const [pattern, action] of violations) {
    if (pattern.test(source)) {
      errors.push(`${file}: route handlers must call a domain service and must not ${action}`);
    }
  }
}

export function checkRouteSessionSnapshotBoundary(file, text, errors) {
  const isHttpRoute = file.startsWith("apps/api/src/routes/")
    || (file.startsWith("apps/api/src/notepad/") && file.endsWith("_routes.ts"))
    || (file.startsWith("apps/api/src/notepad_ai/") && file.endsWith("_routes.ts"));
  if (!isHttpRoute || file === "apps/api/src/http/route_session_auth.ts") return;
  const source = sourceWithoutComments(text);
  if (/\.currentSession\s*\(/.test(source)) {
    errors.push(`${file}: route handlers must resolve request auth through route_auth session helpers`);
  }
}

export function checkJsonObjectBodyBoundary(file, text, errors) {
  if (file !== "apps/api/src/routes/agent_lite_public.ts") return;
  const source = sourceWithoutComments(text);
  if (!source.includes("readJsonObjectBody") && !source.includes("readJsonBodyWithSchema")) {
    errors.push(`${file}: public Agent Lite mutation routes must require a JSON object envelope`);
  }
}

export function checkNotepadRouteErrorBoundary(file, text, errors) {
  const notepadRoutes = new Set([
    "apps/api/src/notepad_ai/audit/platform_notepad_ai_audit_routes.ts",
    "apps/api/src/notepad_ai/jobs/platform_notepad_ai_job_routes.ts",
    "apps/api/src/notepad_ai/platform_notepad_ai_routes.ts",
    "apps/api/src/notepad_ai/sessions/platform_notepad_ai_session_routes.ts"
  ]);
  if (!notepadRoutes.has(file)) return;
  const source = sourceWithoutComments(text);
  if (!source.includes("sendRouteError")) {
    errors.push(`${file}: Notepad AI routes must use the shared route error boundary`);
  }
  if (source.includes("sendJson(response, { error: error instanceof Error ? error.message")) {
    errors.push(`${file}: Notepad AI routes must not expose raw internal error messages`);
  }
}

export function checkSimulationWorkerObservabilityBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  const observabilityRoutes = [
    "SIMULATION_WORKER_METRICS_ROUTE",
    "SIMULATION_WORKER_TELEMETRY_OBSERVATIONS_ROUTE",
    "SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_ROUTE",
    "SIMULATION_WORKER_TELEMETRY_ALERT_EVENTS_ROUTE",
    "SIMULATION_WORKER_OPERATIONS_ROUTE",
    "SIMULATION_WORKER_FLEET_SCALING_RECOMMENDATION_ROUTE",
    "SIMULATION_WORKER_FLEET_SCALING_EVALUATIONS_ROUTE",
    "SIMULATION_WORKER_FLEET_SCALING_PROPOSAL_DRAFT_ROUTE",
    "SIMULATION_WORKER_FLEET_CAPACITY_HANDOFF_ROUTE"
  ];
  if (file === "apps/api/src/routes/simulation.ts") {
    if (!source.includes("handleSimulationWorkerObservabilityRoutes(")) {
      errors.push(`${file}: Simulation Worker observability routes must be delegated to the observability route module`);
    }
    for (const token of observabilityRoutes) {
      if (source.includes(token)) {
        errors.push(`${file}: Simulation Worker observability route ${token} must remain owned by simulation_worker_observability_routes.ts`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/simulation_worker_observability_routes.ts") return;
  for (const token of [
    "export async function handleSimulationWorkerObservabilityRoutes(",
    ...observabilityRoutes,
    "PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE",
    "PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE",
    "requireRoutePermission(",
    "readJsonBodyWithSchema(",
    "simulationWorkerFleetOpenMetrics(metrics)",
    "sendRouteError(response, error)"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Simulation Worker observability routes must keep the bounded shared route boundary (${token})`);
    }
  }
}

export function checkAuthAccountSecurityRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/auth.ts") {
    if (!source.includes("handleAuthAccountSecurityRoutes(")) {
      errors.push(`${file}: Auth MFA, WebAuthn registration, and self-session routes must be delegated to the dedicated security module`);
    }
    for (const token of [
      'url.pathname === "/api/auth/mfa"',
      'url.pathname === "/api/auth/mfa/totp/setup"',
      'url.pathname === "/api/auth/mfa/totp/enable"',
      'url.pathname === "/api/auth/mfa/totp"',
      'url.pathname === "/api/auth/webauthn/register/options"',
      'url.pathname === "/api/auth/webauthn/register"',
      'const webAuthnCredentialRoute',
      'url.pathname === "/api/auth/me/sessions"',
      'url.pathname === "/api/auth/me/sessions/revoke-others"',
      'const sessionRoute',
      "auth.mfaStatus(",
      "auth.setupTotp(",
      "auth.enableTotp(",
      "auth.disableTotp(",
      "auth.startWebAuthnRegistration(",
      "auth.completeWebAuthnRegistration(",
      "auth.deleteWebAuthnCredential(",
      "auth.listOwnSessions(",
      "auth.revokeOtherOwnSessions(",
      "auth.revokeOwnSession(",
      "readOwnSessionListQuery(",
      "requireAuthenticatedUser("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Auth account-security implementation must remain owned by auth_account_security_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/auth_account_security_routes.ts") return;
  for (const token of [
    "export async function handleAuthAccountSecurityRoutes(",
    '"/api/auth/mfa"',
    '"/api/auth/mfa/totp/setup"',
    '"/api/auth/mfa/totp/enable"',
    '"/api/auth/mfa/totp"',
    '"/api/auth/webauthn/register/options"',
    '"/api/auth/webauthn/register"',
    '"/api/auth/webauthn/credentials/:credentialId"',
    '"/api/auth/me/sessions"',
    '"/api/auth/me/sessions/revoke-others"',
    '"/api/auth/me/sessions/:sessionId"',
    "requireAuthenticatedUser(",
    "readRouteSession(",
    "routeSessionHasVerifiedIdentity(",
    "dependencies.requestOrigin(",
    "dependencies.clearSessionCookie(",
    "auth.mfaStatus(",
    "auth.setupTotp(",
    "auth.enableTotp(",
    "auth.disableTotp(",
    "auth.startWebAuthnRegistration(",
    "auth.completeWebAuthnRegistration(",
    "auth.deleteWebAuthnCredential(",
    "auth.listOwnSessions(",
    "auth.revokeOtherOwnSessions(",
    "auth.revokeOwnSession(",
    "readOwnSessionListQuery(",
    "sendRouteError(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Auth account-security routes must keep verified-session checks, origin/cookie controls, and security operations in the dedicated module (${token})`);
    }
  }
}

export function checkAgentHarnessRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/agents.ts") {
    if (!source.includes("handleAgentHarnessRoutes(")) {
      errors.push(`${file}: Agent Harness routes must be delegated to the dedicated harness route module`);
    }
    for (const token of ["const harnessSuitesRoute", "const harnessSuiteJobRoute", "const harnessRoute"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Agent Harness route matching must remain owned by agent_harness_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/agent_harness_routes.ts") return;
  for (const token of [
    "export async function handleAgentHarnessRoutes(",
    "enqueueHarnessSuiteJob(",
    "runHarnessSuite(",
    "listHarnessSuites(",
    "listHarnessRuns(",
    "requireAgentProjectAccess(",
    "withCurrentAgentActor(",
    "requireAgentResourceScope("
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Agent Harness routes must keep project-scoped actor and service dispatch in the dedicated module (${token})`);
    }
  }
}

export function checkAgentJobRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/agents.ts") {
    if (!source.includes("handleAgentJobRoutes(")) {
      errors.push(`${file}: Agent Job lifecycle routes must be delegated to the dedicated job route module`);
    }
    for (const token of [
      "const jobProgressRoute",
      "const jobProgressStreamRoute",
      "const jobRunnerHandoffRoute",
      "const jobDetailRoute",
      "const jobCancelRoute",
      "const jobsRoute"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Agent Job route matching must remain owned by agent_job_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/agent_job_routes.ts") return;
  for (const token of [
    "export async function handleAgentJobRoutes(",
    '"/api/agents/:agentId/jobs/:jobId/progress"',
    '"/api/agents/:agentId/jobs/:jobId/progress/stream"',
    '"/api/agents/:agentId/jobs/:jobId/runner-handoff"',
    '"/api/agents/:agentId/jobs/:jobId"',
    '"/api/agents/:agentId/jobs/:jobId/cancel"',
    '"/api/agents/:agentId/jobs"',
    "requireAgentProjectAccess(",
    "requireAgentResourceScope(",
    "withCurrentAgentActor(",
    "subscribeJobProgress",
    "agentJobsDiagnostics(",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Agent Job routes must keep scoped lifecycle, progress, and diagnostic behavior in the dedicated module (${token})`);
    }
  }
}

export function checkAgentRunRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/agents.ts") {
    if (!source.includes("handleAgentRunRoutes(")) {
      errors.push(`${file}: Agent Run lifecycle routes must be delegated to the dedicated run route module`);
    }
    for (const token of [
      "const runFeedbackRoute",
      "const runJobsRoute",
      "const runsStreamRoute",
      "const runsRoute",
      "context.agents.submitRunFeedback(",
      "context.agents.enqueueRunJob(",
      "context.agents.listRuns(",
      "context.agents.run(",
      "standardAgentRunRequestBody("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Agent Run lifecycle implementation must remain owned by agent_run_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/agent_run_routes.ts") return;
  for (const token of [
    "export async function handleAgentRunRoutes(",
    '"/api/agents/:agentId/runs/:runId/feedback"',
    '"/api/agents/:agentId/runs/jobs"',
    '"/api/agents/:agentId/runs/stream"',
    '"/api/agents/:agentId/runs"',
    "PLATFORM_PERMISSION_AGENT_RUN",
    "requireRoutePermission(",
    "requireAgentProjectAccess(",
    "requireAgentResourceScope(",
    "withCurrentAgentActor(",
    "standardAgentRunRequestBody(",
    "streamAgentRuntimeRun(",
    "context.agents.submitRunFeedback(",
    "context.agents.enqueueRunJob(",
    "context.agents.listRuns(",
    "context.agents.run(",
    "projectContextMatches(",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Agent Run routes must keep permission, actor, project/resource scope, and run dispatch in the dedicated module (${token})`);
    }
  }
}

export function checkSimulationTownRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/simulation.ts") {
    if (!source.includes("handleSimulationTownRoutes(")) {
      errors.push(`${file}: Simulation Town and Scenario routes must be delegated to the dedicated town route module`);
    }
    for (const token of [
      "const scenarioMatch",
      "const scenarioRunsMatch",
      "const townSnapshotMatch",
      "const townWorldMatch",
      "const townStatusMatch",
      "const townResidentDetailMatch",
      "const townResidentsMatch",
      "const townAdvanceMatch",
      "const townBackgroundAdvanceMatch"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Simulation Town and Scenario route matching must remain owned by simulation_town_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/simulation_town_routes.ts") return;
  for (const token of [
    "export async function handleSimulationTownRoutes(",
    "SIMULATION_SCENARIOS_ROUTE",
    "SIMULATION_SCENARIO_ROUTE",
    "SIMULATION_SCENARIO_RUNS_ROUTE",
    "SIMULATION_TOWN_DRAFT_PREVIEW_ROUTE",
    "SIMULATION_TOWN_BOOTSTRAP_ROUTE",
    "SIMULATION_TOWN_SNAPSHOT_ROUTE",
    "SIMULATION_TOWN_WORLD_ROUTE",
    "SIMULATION_TOWN_STATUS_ROUTE",
    "SIMULATION_TOWN_RESIDENT_DETAIL_ROUTE",
    "SIMULATION_TOWN_RESIDENTS_ROUTE",
    "SIMULATION_TOWN_ADVANCE_ROUTE",
    "SIMULATION_TOWN_BACKGROUND_ADVANCE_ROUTE",
    "dependencies.requireProjectAccess(",
    "materializeTownOntologySimulationDraft(",
    "bootstrapTownSimulationRun(",
    "loadTownSnapshot(",
    "routeObjectSetAccessRequest(",
    "...access.accessOptions",
    "sendRouteError(response, error)"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Simulation Town routes must keep project/object-set scoped ledger behavior in the dedicated module (${token})`);
    }
  }
}

export function checkSimulationRunRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/simulation.ts") {
    if (!source.includes("handleSimulationRunRoutes(")) {
      errors.push(`${file}: Simulation Run lifecycle routes must be delegated to the dedicated run route module`);
    }
    for (const token of [
      "const runMatch",
      "const tickMatch",
      "const tickPreviewMatch",
      "const eventsMatch",
      "matchSimulationMetricRollupQueryRoute(",
      "matchSimulationMetricSeriesQueryRoute(",
      "const metricsMatch",
      "const shadowCompareMatch",
      "const stateMatch",
      "context.simulation.getRun(",
      "context.simulation.advanceRunTick(",
      "context.simulation.listEvents(",
      "context.simulation.rollupMetrics(",
      "context.simulation.metricSeries(",
      "context.simulation.listMetrics(",
      "context.simulation.compareShadow(",
      "context.simulation.listState("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Simulation Run lifecycle implementation must remain owned by simulation_run_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/simulation_run_routes.ts") return;
  for (const token of [
    "export async function handleSimulationRunRoutes(",
    "SIMULATION_RUN_ROUTE",
    "SIMULATION_RUN_TICKS_ROUTE",
    "SIMULATION_RUN_TICK_PREVIEW_ROUTE",
    '"/api/simulation-runs/:runId/events"',
    "matchSimulationMetricRollupQueryRoute(",
    "matchSimulationMetricSeriesQueryRoute(",
    '"/api/simulation-runs/:runId/metrics"',
    "SIMULATION_RUN_SHADOW_COMPARE_ROUTE",
    '"/api/simulation-runs/:runId/state"',
    "dependencies.requireProjectAccess(",
    "...access.accessOptions",
    "sendRouteError(response, error)"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Simulation Run routes must keep scoped run, event, metric, shadow, and state behavior in the dedicated module (${token})`);
    }
  }
}

export function checkSimulationWorkerLifecycleRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/simulation.ts") {
    if (!source.includes("handleSimulationWorkerLifecycleRoutes(")) {
      errors.push(`${file}: Simulation Worker lifecycle routes must be delegated to the dedicated lifecycle route module`);
    }
    for (const token of [
      "SIMULATION_WORKER_HEARTBEAT_ROUTE",
      "SIMULATION_WORKER_REGISTRATIONS_ROUTE",
      "matchSimulationWorkerCallbackRoute(",
      "matchSimulationWorkerClaimRoute(",
      "matchSimulationWorkerJobEnqueueRoute(",
      "matchSimulationWorkerJobQueryRoute(",
      "matchSimulationWorkerOutputReplayQueryRoute(",
      "matchSimulationWorkerResultQueryRoute("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Simulation Worker lifecycle route matching must remain owned by simulation_worker_lifecycle_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/simulation_worker_lifecycle_routes.ts") return;
  for (const token of [
    "export async function handleSimulationWorkerLifecycleRoutes(",
    "SIMULATION_WORKER_HEARTBEAT_ROUTE",
    "SIMULATION_WORKER_REGISTRATIONS_ROUTE",
    "matchSimulationWorkerCallbackRoute(",
    "matchSimulationWorkerClaimRoute(",
    "matchSimulationWorkerJobEnqueueRoute(",
    "matchSimulationWorkerJobQueryRoute(",
    "matchSimulationWorkerOutputReplayQueryRoute(",
    "matchSimulationWorkerResultQueryRoute(",
    "dependencies.requireProjectAccess(",
    "normalizeSimulationWorkerClaimRequest(",
    "normalizeSimulationWorkerCallbackRequest(",
    "requireRoutePermission(",
    "...access.accessOptions",
    "sendRouteError(response, error)"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Simulation Worker lifecycle routes must keep scoped queue, lease, callback, and worker identity behavior in the dedicated module (${token})`);
    }
  }
}

export function checkDataConnectionSourceRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/data_connection.ts") {
    if (!source.includes("handleDataConnectionSourceRoutes(")) {
      errors.push(`${file}: Data Connection source lifecycle routes must be delegated to the dedicated source route module`);
    }
    for (const token of [
      "const sourceDeleteMatch",
      "normalizeDataConnectionCreateSourceRequest(",
      "normalizeDataConnectionSaveDiscoveredSourceRequest(",
      "requireDataConnectionSourcePolicyAccess("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection source lifecycle implementation must remain owned by data_connection_source_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/data_connection_source_routes.ts") return;
  for (const token of [
    "export async function handleDataConnectionSourceRoutes(",
    '"/api/data-connection/sources/:sourceId"',
    '"/api/data-connection/sources/save-discovered"',
    '"/api/data-connection/sources/:resourceId/identity"',
    '"/api/data-connection/sources/:resourceId/security"',
    '"/api/data-connection/sources/:resourceId/configuration"',
    "requireDataConnectionSourcePolicyAccess(",
    "context.dataConnection.deleteSourceCredential(",
    "context.dataConnection.deleteSourceSyncSchedules(",
    "context.projects.deleteResource("
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Data Connection source lifecycle must keep project-resource cleanup and policy checks in the dedicated module (${token})`);
    }
  }
}

export function checkDataConnectionCatalogRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/data_connection.ts") {
    if (!source.includes("handleDataConnectionCatalogRoutes(")) {
      errors.push(`${file}: Data Connection catalog and preview routes must be delegated to the dedicated catalog route module`);
    }
    for (const token of [
      'url.pathname === "/api/data-connection"',
      'url.pathname === "/api/data-connection/discover"',
      "const sourceAccessMatch",
      "const sourceSchemaMatch",
      "const objectSchemaMatch",
      "const sourcePreviewMatch",
      "const objectPreviewMatch",
      "normalizeDataConnectionPreviewRequest("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection catalog and preview implementation must remain owned by data_connection_catalog_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/data_connection_catalog_routes.ts") return;
  for (const token of [
    "export async function handleDataConnectionCatalogRoutes(",
    'url.pathname === "/api/data-connection"',
    'url.pathname === "/api/data-connection/discover"',
    '"/api/data-connection/sources/:sourceId/schema"',
    '"/api/data-connection/connector-objects/:objectRef/schema"',
    '"/api/data-connection/sources/:sourceId/preview"',
    '"/api/data-connection/connector-objects/:objectRef/preview"',
    "dataConnectionPreviewFieldNames(",
    "normalizeDataConnectionPreviewRequest(",
    "controller.connectorObjectPreview("
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Data Connection catalog and preview routes must keep the dedicated controller boundary (${token})`);
    }
  }
}

export function checkDataConnectionSourceMirrorRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/data_connection.ts") {
    if (!source.includes("handleDataConnectionSourceMirrorRoutes(")) {
      errors.push(`${file}: Data Connection Source Mirror and schema governance routes must be delegated to the dedicated mirror route module`);
    }
    for (const token of [
      "controller.sourceMirrors(",
      "controller.sourceMirrorHealth(",
      "controller.sourceMirrorAlerts(",
      "controller.sourceMirrorGovernance(",
      "controller.sourceMirrorRuns(",
      "controller.sourceMirrorCheckpoints(",
      "controller.mirrorSchemaSnapshots(",
      "controller.mirrorSchemaReviews(",
      "controller.recordSourceMirrorRun(",
      "controller.decideMirrorSchemaReview(",
      "sourceMirrorCheckpointControlMatch",
      "mirrorSchemaReviewDecisionMatch",
      "dataConnectionSourceMirrorScopeFromUrl(",
      "dataConnectionMirrorSchemaReviewScopeFromUrl("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection Source Mirror and schema governance implementation must remain owned by data_connection_source_mirror_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/data_connection_source_mirror_routes.ts") return;
  for (const token of [
    "export async function handleDataConnectionSourceMirrorRoutes(",
    '"/api/data-connection/source-mirrors"',
    '"/api/data-connection/source-mirror-health"',
    '"/api/data-connection/source-mirror-alerts"',
    '"/api/data-connection/source-mirror-alert-subscription"',
    '"/api/data-connection/source-mirror-governance"',
    '"/api/data-connection/source-mirror-runs"',
    '"/api/data-connection/source-mirror-checkpoints"',
    '"/api/data-connection/mirror-schema-snapshots"',
    '"/api/data-connection/mirror-schema-reviews"',
    "controller.sourceMirrors(",
    "controller.sourceMirrorHealth(",
    "controller.sourceMirrorAlerts(",
    "controller.sourceMirrorGovernance(",
    "controller.sourceMirrorRuns(",
    "controller.sourceMirrorCheckpoints(",
    "controller.mirrorSchemaSnapshots(",
    "controller.mirrorSchemaReviews(",
    "controller.recordSourceMirrorRun(",
    "controller.decideMirrorSchemaReview(",
    "dataConnectionSourceMirrorSummaryScopeIsBounded(",
    "dataConnectionSourceMirrorSummaryRequiresExplicitScope(",
    "sendDataConnectionControllerJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Data Connection Source Mirror routes must keep mirror, checkpoint, and schema governance behavior in the dedicated module (${token})`);
    }
  }
}

export function checkDataConnectionSyncRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/data_connection.ts") {
    if (!source.includes("handleDataConnectionSyncRoutes(")) {
      errors.push(`${file}: Data Connection sync and operation lifecycle routes must be delegated to the dedicated sync route module`);
    }
    for (const token of [
      "syncScheduleDeleteMatch",
      "dataConnectionSyncRunCursorFromUrl(",
      "dataConnectionSyncScheduleCursorFromUrl(",
      "dataConnectionOperationCursorFromUrl(",
      "dataConnectionSyncSnapshotCursorFromUrl(",
      "controller.syncs(",
      "controller.runs(",
      "controller.syncSchedules(",
      "controller.upsertSyncSchedule(",
      "controller.deleteSyncSchedule(",
      "controller.drainSyncSchedules(",
      "controller.operations(",
      "controller.snapshots(",
      "controller.runSyncs(",
      "controller.planSyncs(",
      "controller.runOperation("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection sync and operation lifecycle implementation must remain owned by data_connection_sync_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/data_connection_sync_routes.ts") return;
  for (const token of [
    "export async function handleDataConnectionSyncRoutes(",
    '"/api/data-connection/syncs"',
    '"/api/data-connection/runs"',
    '"/api/data-connection/sync-schedules"',
    '"/api/data-connection/sync-schedules/drain"',
    '"/api/data-connection/operations"',
    '"/api/data-connection/snapshots"',
    '"/api/data-connection/syncs/run"',
    '"/api/data-connection/syncs/plan"',
    "context.controller.syncs(",
    "context.controller.runs(",
    "context.controller.syncSchedules(",
    "context.controller.upsertSyncSchedule(",
    "context.controller.deleteSyncSchedule(",
    "context.controller.drainSyncSchedules(",
    "context.controller.operations(",
    "context.controller.snapshots(",
    "context.controller.runSyncs(",
    "context.controller.planSyncs(",
    "context.controller.runOperation(",
    "dataConnectionSyncRunCursorFromUrl(",
    "dataConnectionSyncScheduleCursorFromUrl(",
    "dataConnectionOperationCursorFromUrl(",
    "dataConnectionSyncSnapshotCursorFromUrl(",
    "sendDataConnectionControllerJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Data Connection sync routes must keep cursor-bounded controller lifecycle behavior in the dedicated module (${token})`);
    }
  }
}

export function checkDataConnectionMirrorWritebackRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/data_connection.ts") {
    if (!source.includes("handleDataConnectionMirrorWritebackRoutes(")) {
      errors.push(`${file}: Data Connection mirrored dataset and writeback routes must be delegated to the dedicated mirror/writeback route module`);
    }
    for (const token of [
      "controller.mirroredDatasetRows(",
      "controller.governedDatasetQuery(",
      "controller.mirroredDatasetRowEvents(",
      "controller.writeBackProposals(",
      "controller.drainWriteBackProposals(",
      "controller.executeWriteBackProposal(",
      "controller.reconcileWriteBackProposalRevision(",
      "controller.decideWriteBackProposal(",
      "controller.writeBackRecords(",
      "writeBackProposalDecisionMatch",
      "dataConnectionMirroredDatasetRowScopeFromUrl(",
      "dataConnectionGovernedDatasetQueryScopeFromUrl(",
      "dataConnectionMirroredDatasetRowEventScopeFromUrl(",
      "dataConnectionMirroredDatasetRowCursorFromUrl("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection mirrored dataset and writeback implementation must remain owned by data_connection_mirror_writeback_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/data_connection_mirror_writeback_routes.ts") return;
  for (const token of [
    "export async function handleDataConnectionMirrorWritebackRoutes(",
    '"/api/data-connection/mirrored-dataset/rows"',
    '"/api/data-connection/mirrored-dataset/query"',
    '"/api/data-connection/mirrored-dataset/row-events"',
    '"/api/data-connection/writeback/proposals"',
    '"/api/data-connection/writeback/proposals/drain"',
    '"/api/data-connection/writeback/proposals/:proposalId/:decision"',
    '"/api/data-connection/writeback"',
    "context.controller.mirroredDatasetRows(",
    "context.controller.governedDatasetQuery(",
    "context.controller.mirroredDatasetRowEvents(",
    "context.controller.writeBackProposals(",
    "context.controller.drainWriteBackProposals(",
    "context.controller.executeWriteBackProposal(",
    "context.controller.reconcileWriteBackProposalRevision(",
    "context.controller.decideWriteBackProposal(",
    "context.controller.writeBackRecords(",
    "dataConnectionMirroredDatasetRowCursorFromUrl(",
    "cursorUpdatedAt",
    "cursorRowId",
    "sendDataConnectionControllerJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Data Connection mirrored dataset and writeback routes must keep cursor-scoped controller behavior in the dedicated module (${token})`);
    }
  }
}

export function checkActionMediaRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/actions.ts") {
    if (!source.includes("handleActionMediaRoutes(")) {
      errors.push(`${file}: Action media and attachment routes must be delegated to the dedicated media route module`);
    }
    for (const token of [
      "const mediaItemsRoute",
      "const mediaContentRoute",
      "const attachmentContentRoute",
      "const actionTypeAttachmentRoute",
      "const actionTypeMediaRoute",
      "readBoundedBinaryBody(",
      "attachmentContentDisposition("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Action media and attachment implementation must remain owned by action_media_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/http/platform_core_route_contributions.ts") {
    if (source.includes('route("core.actions"') && !source.includes('"/api/media-sets"')) {
      errors.push(`${file}: core.actions route registration must include the Media Set path prefix`);
    }
    return;
  }
  if (file !== "apps/api/src/routes/action_media_routes.ts") return;
  for (const token of [
    "export async function handleActionMediaRoutes(",
    '"/api/media-sets/:mediaSourceRid/items"',
    '"/api/media-sets/:mediaSourceRid/items/:mediaId/content"',
    '"/api/action-attachments/:attachmentId/content"',
    '"/api/action-types/:actionTypeId/parameters/:parameterId/attachments"',
    '"/api/action-types/:actionTypeId/parameters/:parameterId/media"',
    "requireRouteProjectAccess(",
    "routeObjectSetAccessRequest(",
    'routeObjectSetAccessRequest(request, url, "use", context)',
    "requireMultipartFile(",
    "context.attachments.stageStream(",
    "context.media.stageStream(",
    "sendRouteError(response, error)"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Action media and attachment routes must keep governed streaming and project access in the dedicated module (${token})`);
    }
  }
}

export function checkMultipartUploadBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  const productionUploadSources = new Set([
    "apps/api/src/routes/action_media_routes.ts",
    "apps/api/src/routes/developer_applications.ts",
    "apps/foundry-web/src/features/developer-console/developerConsoleClient.ts",
    "apps/foundry-web/src/features/vertex/client/vertexClient.ts",
    "apps/foundry-web/src/features/workshop/clients/workshopClient.ts"
  ]);
  if (productionUploadSources.has(file) && /x-file-name/i.test(source)) {
    errors.push(`${file}: file uploads must use standard multipart/form-data; the retired x-file-name raw-body protocol must not return`);
  }
  const requiredTokens = new Map([
    ["apps/api/src/http/app.ts", [
      "MAX_MULTIPART_REQUEST_BODY_BYTES",
      "parseSingleFileMultipart(request.headers, payload)",
      "readBody(payload, MAX_REQUEST_BODY_BYTES)",
      "cleanupMultipartBody(request)"
    ]],
    ["apps/api/src/routes/action_media_routes.ts", [
      "requireMultipartFile(",
      "context.attachments.stageStream(",
      "context.media.stageStream("
    ]],
    ["apps/api/src/routes/developer_applications.ts", [
      "requireMultipartFile(",
      "upload.readBuffer(DEVELOPER_APPLICATION_HOSTING_ASSET_MAX_BYTES)"
    ]],
    ["apps/foundry-web/src/features/developer-console/developerConsoleClient.ts", ["new FormData()"]],
    ["apps/foundry-web/src/features/vertex/client/vertexClient.ts", ["new FormData()"]],
    ["apps/foundry-web/src/features/workshop/clients/workshopClient.ts", ["new FormData()"]]
  ]);
  for (const token of requiredTokens.get(file) ?? []) {
    if (!source.includes(token)) {
      errors.push(`${file}: multipart upload contract is incomplete (${token})`);
    }
  }
}

export function checkActionScheduleRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/actions.ts") {
    if (!source.includes("handleActionScheduleRoutes(")) {
      errors.push(`${file}: Action schedule catalog routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      "context.schedules?.providerKind",
      "context.schedules.list",
      'kind: "action_schedule_catalog"',
      "Project schedule catalog returned unauthorized scope"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Action schedule catalog implementation must remain owned by action_schedule_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/action_schedule_routes.ts") return;
  for (const token of [
    "export async function handleActionScheduleRoutes(",
    'url.pathname !== "/api/action-schedules"',
    "context.schedules?.providerKind",
    "context.schedules.list",
    "actionScopeFromUrl(url)",
    "routeObjectSetAccessRequest(",
    "routeObjectSetPrincipal(",
    "actionTenant.organizationId",
    "actionTenant.spaceId",
    "authorizedActorId",
    'kind: "action_schedule_catalog"',
    "sendRouteError(response, error)"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Action schedule catalog routes must keep governed project scope in the dedicated module (${token})`);
    }
  }
}

export function checkActionTrainingLabelRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/actions.ts") {
    if (!source.includes("handleActionTrainingLabelRoutes(")) {
      errors.push(`${file}: Action training-label, model handoff, and preflight routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      "const actionTypePreflightRoute",
      '"/api/action-types/:actionTypeId/training-label-approvals"',
      '"/api/action-types/:actionTypeId/training-label-dataset-projection"',
      '"/api/action-types/:actionTypeId/training-label-derived-dataset-projection"',
      '"/api/action-types/:actionTypeId/model-training-handoff"',
      "actionTypePreflightPolicyRegistered(",
      "listActionTrainingLabelApprovals(",
      "buildActionTrainingLabelApprovalRequest(",
      "handoffActionModelTraining("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Action training-label, model handoff, and preflight implementation must remain owned by action_training_label_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/action_training_label_routes.ts") return;
  for (const token of [
    "export async function handleActionTrainingLabelRoutes(",
    '"/api/action-types/:actionTypeId/preflight"',
    '"/api/action-types/:actionTypeId/training-label-approvals"',
    '"/api/action-types/:actionTypeId/training-label-approvals/:approvalId/:decision"',
    '"/api/action-types/:actionTypeId/training-label-dataset-projection"',
    '"/api/action-types/:actionTypeId/training-label-derived-dataset-projection"',
    '"/api/action-types/:actionTypeId/model-training-handoff"',
    "routeObjectSetAccessRequest(",
    'routeObjectSetAccessRequest(request, url, "write", context)',
    "buildActionTypePreflight(",
    "listActionTrainingLabelApprovals(",
    "buildActionTrainingLabelApprovalRequest(",
    "projectApprovedActionTrainingLabels(",
    "projectApprovedActionTrainingLabelDerivedDatasets(",
    "handoffActionModelTraining(",
    "sendRouteError(response, error)"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Action training-label and preflight routes must keep governed behavior in the dedicated module (${token})`);
    }
  }
}

export function checkActionRegistryRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/actions.ts") {
    if (!source.includes("handleActionRegistryRoutes(")) {
      errors.push(`${file}: Action registry and validation routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      "actionTypeAccessRoute",
      "actionTypeParameterOptionsRoute",
      "actionValidationRoute",
      "actionTypeInlineEditEligibilityRoute",
      "actionTypeValidationRoute",
      "actionRegistryForScopeWithOverlays(",
      "validateActionRegistryForScopeWithOverlays(",
      "actionTypeForScopeWithOverlays(",
      "actions.validateRequest(",
      "actionParameterOptions(",
      "routeObjectSetAccessRequest(",
      "routeObjectSetPrincipal("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Action registry and validation implementation must remain owned by action_registry_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/action_registry_routes.ts") return;
  for (const token of [
    "export async function handleActionRegistryRoutes(",
    '"/api/action-types"',
    '"/api/action-types/config"',
    '"/api/action-types/validation"',
    '"/api/action-types/registry-validation"',
    '"/api/action-types/:actionTypeId/parameters/:parameterId/options"',
    '"/api/action-validations"',
    '"/api/action-validations/:validationId"',
    '"/api/action-types/:actionTypeId/inline-edit-eligibility"',
    '"/api/action-types/:actionTypeId"',
    '"/api/action-types/:actionTypeId/validate"',
    "actionRegistryForScopeWithOverlays(",
    "validateActionRegistryForScopeWithOverlays(",
    "actionTypeForScopeWithOverlays(",
    "actionParameterOptions(",
    "actions.listValidations(",
    "actions.getValidation(",
    "actions.validateRequest(",
    "requireApplicationRestriction(",
    "routeObjectSetAccessRequest(",
    "routeObjectSetPrincipal(",
    "sendRouteError(response, error)"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Action registry and validation routes must retain governed behavior in the dedicated module (${token})`);
    }
  }
}

export function checkObjectSetGovernanceRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/objects.ts") {
    if (!source.includes("handleObjectSetGovernanceRoutes(")) {
      errors.push(`${file}: Saved ObjectSet history, rebuild, replay, and materialization routes must be delegated to the dedicated governance module`);
    }
    for (const token of [
      "const savedObjectSetIndexRebuildPreflightRoute",
      '"/api/object-sets/saved/:objectSetId/event-replay-preflight"',
      '"/api/object-sets/saved/:objectSetId/event-replay-approvals"',
      '"/api/object-event-replay-approvals/:approvalId/:decision"',
      '"/api/object-event-replay-materializations/:jobId/reconciliation"',
      '"/api/object-sets/saved/:objectSetId/index-rebuild-approvals"',
      '"/api/object-index-rebuild-approvals/:approvalId/:decision"',
      '"/api/object-index-rebuild-materializations/:jobId/reconciliation"',
      "createPlatformObjectEventReplayPreflightService(",
      "createPlatformObjectEventReplayGovernanceService(",
      "createPlatformObjectIndexRebuildGovernanceService("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Saved ObjectSet governance implementation must remain owned by object_set_governance_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/object_set_governance_routes.ts") return;
  for (const token of [
    "export async function handleObjectSetGovernanceRoutes(",
    '"/api/object-sets/saved/:objectSetId/history-frame"',
    '"/api/object-sets/saved/:objectSetId/index-rebuild-preflight"',
    '"/api/object-sets/saved/:objectSetId/event-replay-preflight"',
    '"/api/object-sets/saved/:objectSetId/event-replay-approvals"',
    '"/api/object-event-replay-approvals/:approvalId/:decision"',
    '"/api/object-event-replay-approvals/:approvalId"',
    '"/api/object-sets/saved/:objectSetId/event-replay-materializations"',
    '"/api/object-event-replay-materializations/:jobId/reconciliation"',
    '"/api/object-sets/saved/:objectSetId/index-rebuild-approvals"',
    '"/api/object-index-rebuild-approvals/:approvalId/:decision"',
    '"/api/object-index-rebuild-approvals/:approvalId"',
    '"/api/object-sets/saved/:objectSetId/index-rebuild-materializations"',
    '"/api/object-index-rebuild-materializations/:jobId/cancel"',
    '"/api/object-index-rebuild-materializations/:jobId/reconciliation"',
    "createPlatformObjectEventReplayPreflightService(",
    "createPlatformObjectEventReplayGovernanceService(",
    "createPlatformObjectIndexRebuildGovernanceService(",
    "requireObjectScopeAccess(",
    "routeObjectReadAccessRequest(",
    "routeObjectSetPrincipal(",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Saved ObjectSet governance routes must keep preflight, approval, and materialization behavior in the dedicated module (${token})`);
    }
  }
}

export function checkObjectLinkRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/objects.ts") {
    if (!source.includes("handleObjectLinkRoutes(")) {
      errors.push(`${file}: Object Link traversal and aggregation routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      "readTraversalRequestBody(",
      "readLinkAggregationRequestBody(",
      "objectLinkTraversalRequestSchema",
      "objectLinkAggregationRequestSchema",
      "objectLinkTraversalRouteRequest(",
      'operation: "objects.traverse"',
      "const objectLinkRoute"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Object Link traversal and aggregation implementation must remain owned by object_link_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/object_link_routes.ts") return;
  for (const token of [
    "export async function handleObjectLinkRoutes(",
    '"/api/object-links/traverse"',
    '"/api/object-links/aggregate"',
    '"/api/objects/:objectTypeId/:objectId/links/:linkTypeId"',
    "readJsonBodyWithSchema(",
    "objectLinkTraversalRequestSchema",
    "objectLinkAggregationRequestSchema",
    "objectLinkTraversalRouteRequest(",
    'operation: "objects.traverse"',
    "requireApplicationRestriction(",
    "requireObjectScopeAccess(",
    "routeObjectReadAccessRequest(",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Object Link routes must keep traversal, aggregation, and link reads in the dedicated module (${token})`);
    }
  }
}

export function checkObjectSetRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/objects.ts") {
    if (!source.includes("handleObjectSetRoutes(")) {
      errors.push(`${file}: Saved ObjectSet read/write and query routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      '"/api/object-sets/saved"',
      '"/api/object-sets/save"',
      '"/api/object-sets/search"',
      '"/api/object-sets/query"',
      "const savedObjectSetRoute",
      "readSaveObjectSetRequestBody(",
      "readObjectSetQueryRequestBody(",
      "objects.listSavedObjectSets(",
      "objects.getSavedObjectSet(",
      "objects.saveObjectSet(",
      "objects.objectSet("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Saved ObjectSet read/write and query implementation must remain owned by object_set_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/object_set_routes.ts") return;
  for (const token of [
    "export async function handleObjectSetRoutes(",
    '"/api/object-sets/saved"',
    '"/api/object-sets/saved/:objectSetId"',
    '"/api/object-sets/save"',
    '"/api/object-sets/search"',
    '"/api/object-sets/query"',
    "savedObjectSetRouteLimit(",
    "savedObjectSetReadRouteOptions(",
    "readSaveObjectSetRequestBody(",
    "readObjectSetQueryRequestBody(",
    "routeObjectSetAccessRequest(",
    "routeObjectSetPrincipal(",
    "routeObjectReadAccessRequest(",
    "requireObjectScopeAccess(",
    "objects.listSavedObjectSets(",
    "objects.getSavedObjectSet(",
    "objects.saveObjectSet(",
    "objects.objectSet(",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Saved ObjectSet routes must keep read/write and query behavior in the dedicated module (${token})`);
    }
  }
}

export function checkDeveloperApplicationAuthorizationClientRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/developer_applications.ts") {
    if (!source.includes("handleDeveloperApplicationAuthorizationClientRoutes(")) {
      errors.push(`${file}: authorization-client credential lifecycle routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      "authorizationClientCollectionRoute",
      "authorizationClientRotateRoute",
      "authorizationClientTokenRoute",
      "authorizationClientRoute",
      '"/api/developer-applications/:applicationId/authorization-clients"',
      "listAuthorizationClients(",
      "createAuthorizationClient(",
      "rotateAuthorizationClient(",
      "exchangeAuthorizationClientToken(",
      "revokeAuthorizationClient("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: authorization-client credential lifecycle implementation must remain owned by developer_application_authorization_client_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/developer_application_authorization_client_routes.ts") return;
  for (const token of [
    "export async function handleDeveloperApplicationAuthorizationClientRoutes(",
    '"/api/developer-applications/:applicationId/authorization-clients"',
    '"/api/developer-applications/:applicationId/authorization-clients/:clientId/rotate"',
    '"/api/developer-applications/:applicationId/authorization-clients/:clientId/tokens"',
    '"/api/developer-applications/:applicationId/authorization-clients/:clientId"',
    "routeAccess(",
    "readPositiveIntegerQueryParam(",
    "authorizationClientCreateRequestSchema",
    "authorizationClientTokenRequestSchema",
    "developerApplications.listAuthorizationClients(",
    "developerApplications.createAuthorizationClient(",
    "developerApplications.rotateAuthorizationClient(",
    "developerApplications.exchangeAuthorizationClientToken(",
    "developerApplications.revokeAuthorizationClient(",
    "authorizationClientCredentialResponse(",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: authorization-client routes must keep credential lifecycle behavior in the dedicated module (${token})`);
    }
  }
}

export function checkOperationalApplicationRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/applications.ts") {
    if (!source.includes("handleOperationalApplicationRoutes(")) {
      errors.push(`${file}: Operational Application runtime routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      "const awarenessRoute",
      "const activityRoute",
      "const decisionsRoute",
      "const situationRoute",
      "const situationScopePreviewRoute",
      "const bootstrapRoute",
      "buildOperationalApplication",
      "runOperationalApplicationAwareness(",
      "parseOperationalApplicationSituationScopePreviewRequest(",
      "routeObjectReadAccessRequest(",
      "withCurrentAgentActor("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Operational Application runtime implementation must remain owned by operational_application_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/operational_application_routes.ts") return;
  for (const token of [
    "export async function handleOperationalApplicationRoutes(",
    '"/api/operational-apps/:appId/awareness-runs"',
    '"/api/operational-apps/:appId/activity"',
    '"/api/operational-apps/:appId/decisions"',
    '"/api/operational-apps/:appId/situation"',
    '"/api/operational-apps/:appId/situation-scope-preview"',
    '"/api/operational-apps/:appId/bootstrap"',
    "buildOperationalApplicationBootstrap(",
    "buildOperationalApplicationSituation(",
    "buildOperationalApplicationDecisions(",
    "buildOperationalApplicationActivity(",
    "runOperationalApplicationAwareness(",
    "parseOperationalApplicationAwarenessRunRequest(",
    "parseOperationalApplicationSituationScopePreviewRequest(",
    "previewOperationalApplicationSituationScope",
    "requireRoutePermission(",
    "routeObjectReadAccessRequest(",
    "withCurrentAgentActor(",
    "runtimeHooks: { signal: abortController.signal }",
    "situationScopePreview:",
    "sendRouteError(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Operational Application routes must keep governed runtime behavior in the dedicated module (${token})`);
    }
  }
}

export function checkProjectGeneratedJoinTableRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/projects.ts") {
    if (!source.includes("handleProjectGeneratedJoinTableRoutes(")) {
      errors.push(`${file}: Generated Join Table maintenance and approval routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      "const generatedJoinTableRoute",
      '"/api/projects/:projectId/resources/:resourceId/generated-join-table"',
      "loadPlatformGeneratedJoinTableMaintenance(",
      "listGeneratedJoinTableCandidates(",
      "createGeneratedJoinTableCandidate(",
      "appendGeneratedJoinTableCandidateMutations(",
      "requestGeneratedJoinTableCandidateApproval(",
      "activateGeneratedJoinTableCandidate(",
      "loadGeneratedJoinTableActivationEvidence("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Generated Join Table maintenance and approval implementation must remain owned by project_generated_join_table_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/project_generated_join_table_routes.ts") return;
  for (const token of [
    "export async function handleProjectGeneratedJoinTableRoutes(",
    '"/api/projects/:projectId/resources/:resourceId/generated-join-table"',
    '"/api/projects/:projectId/resources/:resourceId/generated-join-table/candidates"',
    '"/api/projects/:projectId/resources/:resourceId/generated-join-table/candidates/:approvalId/activate"',
    '"/api/projects/:projectId/resources/:resourceId/generated-join-table/candidates/:approvalId/evidence"',
    '"/api/projects/:projectId/resources/:resourceId/generated-join-table/candidates/:candidateId/mutations"',
    '"/api/projects/:projectId/resources/:resourceId/generated-join-table/candidates/:candidateId/seal"',
    "loadPlatformGeneratedJoinTableMaintenance(",
    "listGeneratedJoinTableCandidates(",
    "createGeneratedJoinTableCandidate(",
    "appendGeneratedJoinTableCandidateMutations(",
    "requestGeneratedJoinTableCandidateApproval(",
    "activateGeneratedJoinTableCandidate(",
    "loadGeneratedJoinTableActivationEvidence(",
    "routeObjectSetAccessRequest(",
    "context.controlPanel.forTenant(access)",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Generated Join Table routes must keep project-scoped maintenance and approval behavior in the dedicated module (${token})`);
    }
  }
}

export function checkProjectResourceReleaseRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/projects.ts") {
    if (!source.includes("handleProjectResourceReleaseRoutes(")) {
      errors.push(`${file}: project resource release routes must be delegated to the dedicated lifecycle module`);
    }
    for (const token of [
      "const resourceReleaseValidationRoute",
      "const resourceReleasePublishRoute",
      "const resourceReleaseRollbackExecuteRoute",
      "const resourceReleaseRollbackRoute",
      "const resourceReleasesRoute",
      '"/api/projects/:projectId/resource-releases/validate"',
      '"/api/projects/:projectId/resource-releases/:releaseId/publish"',
      '"/api/projects/:projectId/resource-releases/:releaseId/rollback"',
      '"/api/projects/:projectId/resource-releases"',
      "validateProjectResourceRelease(",
      "publishProjectResourceRelease(",
      "executeProjectResourceReleaseRollback(",
      "requestProjectResourceReleaseRollback(",
      "requestProjectResourceRelease(",
      "listProjectResourceReleases("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: project resource release lifecycle implementation must remain owned by project_resource_release_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/project_resource_release_routes.ts") return;
  for (const token of [
    "export async function handleProjectResourceReleaseRoutes(",
    '"/api/projects/:projectId/resource-releases/validate"',
    '"/api/projects/:projectId/resource-releases/:releaseId/publish"',
    '"/api/projects/:projectId/resource-releases/:releaseId/rollback/execute"',
    '"/api/projects/:projectId/resource-releases/:releaseId/rollback"',
    '"/api/projects/:projectId/resource-releases"',
    "requireReleaseApprovals(",
    "projectRouteActorContext(",
    "projectAccessOptions(",
    "projectReadOptions(",
    "approvals.forTenant(",
    "validateProjectResourceRelease(",
    "publishProjectResourceRelease(",
    "executeProjectResourceReleaseRollback(",
    "requestProjectResourceReleaseRollback(",
    "requestProjectResourceRelease(",
    "listProjectResourceReleases(",
    "projectResourceReleaseValidationRequestBodySchema",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: project resource release routes must keep approval service, tenant, project access, and shared DTO behavior in the dedicated module (${token})`);
    }
  }
}

export function checkWorkshopPublishRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/workshop.ts") {
    if (!source.includes("handleWorkshopPublishRoutes(")) {
      errors.push(`${file}: Workshop publish and approval routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      "const draftPublishApprovalRoute",
      "const draftPublishRoute",
      '"/api/workshop/drafts/:draftId/publish-approval"',
      '"/api/workshop/drafts/:draftId/publish"',
      "validateWorkshopDraftForPublish(",
      "publishValidatedWorkshopDraft(",
      "requireApprovedWorkshopPublishApproval("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workshop publish and approval implementation must remain owned by workshop_publish_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/workshop_publish_routes.ts") return;
  for (const token of [
    "export async function handleWorkshopPublishRoutes(",
    '"/api/workshop/drafts/:draftId/publish-approval"',
    '"/api/workshop/drafts/:draftId/publish"',
    "requireWorkshopResourceScope(",
    "requireWorkshopProjectAccess(",
    "validateWorkshopDraftForPublish(",
    "publishValidatedWorkshopDraft(",
    "routeObjectSetAccessRequest(",
    "context.controlPanel.forTenant(",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Workshop publish routes must keep scoped validation, approval, and publish behavior in the dedicated module (${token})`);
    }
  }
}

export function checkCodeBuildDebugRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/code.ts") {
    if (!source.includes("handleCodeBuildDebugRoutes(")) {
      errors.push(`${file}: Code Build and Debug routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      "const buildRoute",
      "const debugSessionRoute",
      '"/api/code/builds"',
      '"/api/code/debug-sessions/:sessionId"',
      'action === "checks"',
      'action === "builds"',
      'action === "debug-sessions"',
      'action === "migrations"'
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code Build and Debug implementation must remain owned by code_build_debug_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/code_build_debug_routes.ts") return;
  for (const token of [
    "export async function handleCodeBuildDebugRoutes(",
    '"/api/code/builds"',
    '"/api/code/builds/:buildId"',
    '"/api/code/debug-sessions/:sessionId"',
    '"/api/code/repos/:repoId/:action"',
    "PLATFORM_PERMISSION_PLATFORM_ADMIN",
    "requireCodeRouteProjectAccess(",
    "context.code.repositories.getRepository(",
    "executeBuild(",
    "builds.listBuilds(",
    "builds.runChecks(",
    "builds.startDebugSession(",
    "builds.commandDebugSession(",
    "builds.evaluateDebugSession(",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Code Build and Debug routes must keep scoped lifecycle behavior in the dedicated module (${token})`);
    }
  }
}

export function checkCodeProposalRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/code.ts") {
    if (!source.includes("handleCodeProposalRoutes(")) {
      errors.push(`${file}: Code proposal, review, and merge routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      "const proposalActionRoute",
      '"/api/code/repos/:repoId/proposals/:proposalId/:proposalAction"',
      'action === "proposals"',
      "builds.createProposal(",
      "builds.commentOnProposal(",
      "builds.reviewProposal(",
      "builds.assertProposalMergeAllowed(",
      "builds.completeProposalMerge("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code proposal and merge implementation must remain owned by code_proposal_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/code_proposal_routes.ts") return;
  for (const token of [
    "export async function handleCodeProposalRoutes(",
    '"/api/code/repos/:repoId/proposals"',
    '"/api/code/repos/:repoId/proposals/:proposalId"',
    '"/api/code/repos/:repoId/proposals/:proposalId/:proposalAction"',
    "requireRepositoryProjectAccess(",
    "provider.getRepository(",
    "provider.listBranches(",
    "provider.compareBranches(",
    "provider.mergeBranch(",
    "builds.createProposal(",
    "builds.getProposal(",
    "builds.listProposals(",
    "builds.commentOnProposal(",
    "builds.reviewProposal(",
    "builds.assertProposalMergeAllowed(",
    "builds.completeProposalMerge(",
    "routeCodeActor(",
    "readJsonBodyWithSchema(",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Code proposal routes must keep scoped review and merge behavior in the dedicated module (${token})`);
    }
  }
}

export function checkCodeRepositoryFileRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/code.ts") {
    if (!source.includes("handleCodeRepositoryFileRoutes(")) {
      errors.push(`${file}: Code repository file and resource-import routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      'action === "tree"',
      'action === "resource-imports"',
      'action === "search"',
      'action === "file"',
      'subAction === "discard"',
      'subAction === "rename"',
      'subAction === "delete"',
      "provider.getTree(",
      "provider.searchFiles(",
      "provider.readFile(",
      "provider.saveFile(",
      "builds.resourceImports(",
      "builds.updateResourceImports("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code repository file implementation must remain owned by code_repository_file_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/code_repository_file_routes.ts") return;
  for (const token of [
    "export async function handleCodeRepositoryFileRoutes(",
    '"/api/code/repos/:repoId/:action/:subAction"',
    '"/api/code/repos/:repoId/:action"',
    'action === "tree"',
    'action === "resource-imports"',
    'action === "search"',
    'action === "file"',
    'subAction === "discard"',
    'subAction === "rename"',
    'subAction === "delete"',
    "provider.getTree(",
    "provider.searchFiles(",
    "provider.readFile(",
    "provider.saveFile(",
    "provider.discardFile(",
    "provider.renameFile(",
    "provider.deleteFile(",
    "builds.resourceImports(",
    "builds.updateResourceImports(",
    "requireRepositoryProjectAccess(",
    "routeCodeActor(",
    "readJsonBodyWithSchema(",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Code repository file routes must keep scoped content behavior in the dedicated module (${token})`);
    }
  }
}

export function checkMarketplaceInstallationRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/marketplace.ts") {
    if (!source.includes("handleMarketplaceInstallationRoutes(")) {
      errors.push(`${file}: Marketplace installation and uninstall routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      "const uninstallDraftRoute",
      "const uninstallPreviewRoute",
      "const retryUninstallRoute",
      "const forceDeleteUninstallRoute",
      "const retryInstallationRoute",
      "const reconcileInstallationRoute",
      'url.pathname === "/api/marketplace/installations"',
      'url.pathname === "/api/marketplace/installations/preflight"',
      'url.pathname === "/api/marketplace/installation-batches/preflight"',
      'url.pathname === "/api/marketplace/installation-batches"',
      "marketplace.previewUninstall(",
      "marketplace.install(",
      "marketplace.installBatch("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Marketplace installation lifecycle implementation must remain owned by marketplace_installation_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/marketplace_installation_routes.ts") return;
  for (const token of [
    "export async function handleMarketplaceInstallationRoutes(",
    '"/api/marketplace/installations"',
    '"/api/marketplace/installations/:installationId/uninstall-drafts"',
    '"/api/marketplace/installations/:installationId/uninstall-preview"',
    '"/api/marketplace/uninstalls/:uninstallId/retry"',
    '"/api/marketplace/uninstalls/:uninstallId/force-delete"',
    '"/api/marketplace/installations/:installationId/retry"',
    '"/api/marketplace/installations/:installationId/reconcile"',
    '"/api/marketplace/installations/preflight"',
    '"/api/marketplace/installation-batches/preflight"',
    '"/api/marketplace/installation-batches"',
    "requireMarketplaceProjectScope(",
    "requireRouteProjectAccess(",
    "requireRoutePermission(",
    "const { marketplace, filters, userTenant } = context",
    "marketplace.previewUninstall(",
    "marketplace.createUninstallDraft(",
    "marketplace.retryUninstall(",
    "marketplace.forceDeleteUninstall(",
    "marketplace.retryInstallation(",
    "marketplace.reconcileInstallation(",
    "marketplace.installations(",
    "marketplace.preflightInstall(",
    "marketplace.preflightBatch(",
    "marketplace.installBatch(",
    "marketplace.install(",
    "userTenant",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Marketplace installation routes must keep tenant-bound lifecycle and project authorization in the dedicated module (${token})`);
    }
  }
}

export function checkMemoryGovernanceRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/memory.ts") {
    if (!source.includes("handleMemoryGovernanceRoutes(")) {
      errors.push(`${file}: Memory skill and proposal governance routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      'url.pathname === "/api/memory/skills"',
      'url.pathname === "/api/memory/proposals"',
      "const memorySkillRoute",
      "const memoryProposalRoute",
      "memory.listSkillsPage(",
      "memory.getSkill(",
      "memory.listProposalsPage(",
      "memory.createProposal(",
      "memory.getProposal(",
      "memory.approveProposal(",
      "memory.rejectProposal(",
      "memorySkillCursorFromUrl(",
      "memoryProposalCursorFromUrl("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Memory skill and proposal governance implementation must remain owned by memory_governance_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/memory_governance_routes.ts") return;
  for (const token of [
    "export async function handleMemoryGovernanceRoutes(",
    '"/api/memory/skills"',
    '"/api/memory/skills/:name"',
    '"/api/memory/proposals"',
    '"/api/memory/proposals/:proposalId"',
    '"/api/memory/proposals/:proposalId/approve"',
    '"/api/memory/proposals/:proposalId/reject"',
    "requireMemoryAdmin(",
    "memoryTenant(",
    "memory.listSkillsPage(",
    "memory.getSkill(",
    "memory.listProposalsPage(",
    "memory.createProposal(",
    "memory.getProposal(",
    "memory.approveProposal(",
    "memory.rejectProposal(",
    "memoryProposalRequestSchema",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Memory governance routes must keep shared DTOs, admin permission, tenant scope, and service operations in the dedicated module (${token})`);
    }
  }
}

export function checkMemoryLongTurnRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/memory.ts") {
    if (!source.includes("handleMemoryLongTurnRoutes(")) {
      errors.push(`${file}: Memory long-turn lifecycle routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      '"/api/memory/long-turn',
      "requireLongTurnProjectAccess(",
      "buildProjectFilesIngestRequest(",
      "assertRequestScopeMatchesRoute(",
      "memory.listLongTurn(",
      "memory.deleteLongTurnDataset(",
      "memory.listLongTurnIngestJobs(",
      "memory.runLongTurnIngestJobs(",
      "memory.getLongTurnIngestJobMetrics(",
      "memory.startLongTurnIngestJob(",
      "memory.searchLongTurn(",
      "memory.readLongTurnSourceMedia(",
      "memory.ingestLongTurn("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Memory long-turn lifecycle implementation must remain owned by memory_long_turn_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/memory_long_turn_routes.ts") return;
  for (const token of [
    "export async function handleMemoryLongTurnRoutes(",
    '"/api/memory/long-turn',
    '"/api/memory/long-turn/datasets/:datasetId"',
    '"/api/memory/long-turn/ingest-jobs"',
    '"/api/memory/long-turn/ingest-jobs/drain"',
    '"/api/memory/long-turn/ingest-jobs/metrics"',
    '"/api/memory/long-turn/ingest-jobs/from-project-files"',
    '"/api/memory/long-turn/ingest-jobs/:jobId"',
    '"/api/memory/long-turn/ingest-jobs/:jobId/replay"',
    '"/api/memory/long-turn/search"',
    '"/api/memory/long-turn/source-media"',
    '"/api/memory/long-turn/ingest"',
    "requireLongTurnProjectAccess(",
    "buildProjectFilesIngestRequest(",
    "memory.listLongTurn(",
    "memory.deleteLongTurnDataset(",
    "memory.listLongTurnIngestJobs(",
    "memory.runLongTurnIngestJobs(",
    "memory.getLongTurnIngestJobMetrics(",
    "memory.startLongTurnIngestJob(",
    "memory.getLongTurnIngestJob(",
    "memory.replayLongTurnIngestJob(",
    "memory.searchLongTurn(",
    "memory.readLongTurnSourceMedia(",
    "memory.ingestLongTurn(",
    "assertRequestScopeMatchesRoute(",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Memory long-turn routes must keep project authorization, bounded ingestion, and lifecycle service operations in the dedicated module (${token})`);
    }
  }
}

export function checkProjectLogicRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/projects.ts") {
    if (!source.includes("handleProjectLogicRoutes(")) {
      errors.push(`${file}: project Logic resource and draft routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      "const projectLogicRoute",
      "PROJECT_LOGIC_RESOURCE_TYPE",
      "projectLogicBinding(",
      "projectLogicListRouteResponse(",
      "projectLogicMutationRouteResponse(",
      "context.logic.listDrafts(",
      "context.logic.upsertDraft(",
      "projectLogicDraftUpsertRequest(",
      "projectLogicResourceCreateRequest(",
      "projectLogicResourceUpdateRequest(",
      "projectLogicDraftIdFromResource("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: project Logic resource and draft implementation must remain owned by project_logic_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/project_logic_routes.ts") return;
  for (const token of [
    "export async function handleProjectLogicRoutes(",
    '"/api/projects/:projectId/logic"',
    "PROJECT_LOGIC_RESOURCE_TYPE",
    "projectLogicBinding(",
    "projectLogicListRouteResponse(",
    "projectLogicMutationRouteResponse(",
    "projectLogicDraftUpsertRequest(",
    "projectLogicResourceCreateRequest(",
    "projectLogicResourceUpdateRequest(",
    "projectLogicDraftIdFromResource(",
    "projectReadOptions(",
    "projectRouteActorContext(",
    "projectAccessOptions(",
    "context.projects.searchResources({",
    "context.logic.listDrafts(",
    "context.logic.upsertDraft(",
    "context.projects.getProject(",
    "context.projects.createResource(",
    "context.projects.updateResource(",
    "authorizeProjectLogicResourceUpdate(",
    "projectLogicDraftRouteRequestSchema",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: project Logic routes must keep project authorization, projection search, and resource/draft binding in the dedicated module (${token})`);
    }
  }
}

export function checkProjectResourceFileRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/projects.ts") {
    if (!source.includes("handleProjectResourceFileRoutes(")) {
      errors.push(`${file}: project resource file routes must be delegated to the dedicated file route module`);
    }
    for (const token of [
      "const resourceFileBranchesRoute",
      "const resourceFileTransactionsRoute",
      "const resourceFilesCompactRoute",
      "const parquetPreviewRoute",
      "const resourceFileRoute",
      "contentDispositionFileName(",
      "readPlatformProjectParquetPreview("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: project resource file implementation must remain owned by project_resource_file_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/project_resource_file_routes.ts") return;
  for (const token of [
    "export async function handleProjectResourceFileRoutes(",
    '"/api/projects/:projectId/resources/:resourceId/files"',
    '"/api/projects/:projectId/resources/:resourceId/file-branches"',
    '"/api/projects/:projectId/resources/:resourceId/file-transactions"',
    '"/api/projects/:projectId/resources/:resourceId/files/compact"',
    '"/api/projects/:projectId/resources/:resourceId/files/:fileId/tabular-preview"',
    '"/api/projects/:projectId/resources/:resourceId/files/:fileId"',
    "projectRouteFallbackBranchNames(",
    "projectReadOptions(",
    "projectRouteActorContext(",
    "context.projects.streamResourceFile",
    "context.projects.readResourceFile",
    "readPlatformProjectParquetPreview(",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: project resource file routes must keep governed file access and streaming in the dedicated module (${token})`);
    }
  }
}

export function checkGovernedWriteOutboxRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/governed_write.ts") {
    if (!source.includes("handleGovernedWriteOutboxRoutes(")) {
      errors.push(`${file}: governed write outbox routes must be delegated to the dedicated outbox route module`);
    }
    for (const token of [
      "const outboxRetryRoute",
      "const outboxRevertRoute",
      'url.pathname === "/api/proposals/execution-outbox"',
      'url.pathname === "/api/proposals/notifications"',
      'url.pathname === "/api/proposals/execution-outbox/drain"',
      "actionNotificationInbox(",
      "executions.listOutbox("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: governed write outbox implementation must remain owned by governed_write_outbox_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/governed_write_outbox_routes.ts") return;
  for (const token of [
    "export async function handleGovernedWriteOutboxRoutes(",
    '"/api/proposals/execution-outbox"',
    '"/api/proposals/notifications"',
    '"/api/proposals/execution-outbox/drain"',
    '"/api/proposals/execution-outbox/:outboxId/retry"',
    '"/api/proposals/execution-outbox/:outboxId/revert"',
    "governedWriteProjectScope(",
    "executions.listOutbox(",
    "executions.drainOutbox",
    "executions.retryOutbox",
    "executions.revertOutbox",
    "requireGovernedActionExecutionAccess(",
    "routeObjectSetPrincipal("
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: governed write outbox routes must keep scoped execution lifecycle and principal checks in the dedicated module (${token})`);
    }
  }
}

export function checkGovernedWriteOutcomeRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/governed_write.ts") {
    if (!source.includes("handleGovernedWriteOutcomeRoutes(")) {
      errors.push(`${file}: governed write shadow, outcome, review, and execution routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      "const shadowExecuteRoute",
      "const outcomeEvidenceSourcesRoute",
      "const outcomeObservationRoute",
      "const decisionReviewRoute",
      "const executeRoute",
      '"/api/proposals/:proposalId/shadow-execute"',
      '"/api/proposals/:proposalId/outcome-evidence-sources"',
      '"/api/proposals/:proposalId/outcome-observations"',
      '"/api/proposals/:proposalId/decision-reviews"',
      '"/api/proposals/:proposalId/execute"',
      "listPlatformOutcomeEvidenceSources(",
      "context.proposals.shadowExecute(",
      "context.proposals.observeOutcome(",
      "context.proposals.reviewDecision(",
      "context.executions.execute("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: governed write outcome lifecycle implementation must remain owned by governed_write_outcome_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/governed_write_outcome_routes.ts") return;
  for (const token of [
    "export async function handleGovernedWriteOutcomeRoutes(",
    '"/api/proposals/:proposalId/shadow-execute"',
    '"/api/proposals/:proposalId/outcome-evidence-sources"',
    '"/api/proposals/:proposalId/outcome-observations"',
    '"/api/proposals/:proposalId/decision-reviews"',
    '"/api/proposals/:proposalId/execute"',
    "governedWriteProjectScope(",
    "routeObjectSetPrincipal(",
    "requireGovernedActionExecutionAccess(",
    "listPlatformOutcomeEvidenceSources(",
    "context.proposals.shadowExecute(",
    "context.proposals.observeOutcome(",
    "context.proposals.reviewDecision(",
    "context.executions.execute(",
    "sendRouteError(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: governed write outcome routes must keep scoped lifecycle and evidence behavior in the dedicated module (${token})`);
    }
  }
}

export function checkPersistenceDatasetKernelRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/persistence.ts") {
    if (!source.includes("handlePersistenceDatasetKernelRoutes(")) {
      errors.push(`${file}: Dataset Kernel inventory and repair routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      'url.pathname === "/api/runtime/persistence/dataset-kernel"',
      "readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory",
      "dispatchPlatformDatasetKernelRepairIntents",
      "writePlatformDatasetKernelRepairReviewLifecycle",
      "writePlatformDatasetKernelRepairReviewExternalReference"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Dataset Kernel inventory and repair implementation must remain owned by persistence_dataset_kernel_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/persistence_dataset_kernel_routes.ts") return;
  for (const token of [
    "export async function handlePersistenceDatasetKernelRoutes(",
    '"/api/runtime/persistence/dataset-kernel"',
    '"/api/runtime/persistence/dataset-kernel/repairs/dispatch"',
    '"/api/runtime/persistence/dataset-kernel/repairs/reviews/lifecycle"',
    '"/api/runtime/persistence/dataset-kernel/repairs/reviews/external-reference"',
    "requirePersistenceAdminContext(",
    "readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(",
    "dispatchPlatformDatasetKernelRepairIntents(",
    "writePlatformDatasetKernelRepairReviewLifecycle(",
    "writePlatformDatasetKernelRepairReviewExternalReference(",
    "...tenant"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Dataset Kernel routes must keep the tenant-aware repair boundary in the dedicated module (${token})`);
    }
  }
}

export function checkPersistenceMaterializationRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/persistence.ts") {
    if (!source.includes("handlePersistenceMaterializationRoutes(")) {
      errors.push(`${file}: projection and materialization lifecycle routes must be delegated to the dedicated materialization route module`);
    }
    for (const token of [
      'url.pathname === "/api/runtime/persistence/projections/rebuild"',
      'url.pathname === "/api/runtime/persistence/projections/compact"',
      'url.pathname === "/api/runtime/persistence/project-resources/compact"',
      'url.pathname === "/api/runtime/persistence/materializations/worker/run"',
      'url.pathname === "/api/runtime/persistence/materializations"',
      "projectionRebuildMaterializationJob(",
      "projectionCompactMaterializationJob(",
      "projectResourceCompactionMaterializationJob(",
      "transitionPlatformMaterializationFailureReview("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: projection and materialization lifecycle implementation must remain owned by persistence_materialization_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/persistence_materialization_routes.ts") return;
  for (const token of [
    "export async function handlePersistenceMaterializationRoutes(",
    '"/api/runtime/persistence/projections/rebuild"',
    '"/api/runtime/persistence/projections/compact"',
    '"/api/runtime/persistence/project-resources/compact"',
    '"/api/runtime/persistence/materializations/worker/run"',
    '"/api/runtime/persistence/materializations"',
    '"/api/runtime/persistence/materializations/failures/reviews/lifecycle"',
    "requirePersistenceAdminContext(",
    "context.persistence.materializations",
    "context.materializationWorker",
    "upsertMaterializationJob(",
    "listMaterializationJobs(",
    "transitionPlatformMaterializationFailureReview(",
    "...tenant"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: materialization lifecycle routes must keep tenant-aware job governance in the dedicated module (${token})`);
    }
  }
}

export function checkLogicRunHistoryRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/logic.ts") {
    if (!source.includes("handleLogicRunHistoryRoutes(")) {
      errors.push(`${file}: Logic execution and run history routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      'url.pathname === "/api/logic/eval-runs"',
      "const evalRunCompareRoute",
      "const evalRunRoute",
      "const runRoute",
      "logic.runHistoryKernelRead"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Logic execution and run history implementation must remain owned by logic_run_history_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/logic_run_history_routes.ts") return;
  for (const token of [
    "export async function handleLogicRunHistoryRoutes(",
    '"/api/logic/runs"',
    '"/api/logic/runs/:runId"',
    '"/api/logic/eval-runs"',
    '"/api/logic/eval-runs/:evalRunId"',
    '"/api/logic/eval-runs/:candidateEvalRunId/compare"',
    "requireProjectAccess(",
    "logicHistoryScope(",
    "requireApplicationRestriction(",
    "resolveLogicRunInputBindings(",
    "PLATFORM_PERMISSION_LOGIC_RUN",
    "organizationId: access.organizationId",
    "spaceId: access.spaceId"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Logic execution and run history routes must keep scoped execution and tenant evidence in the dedicated module (${token})`);
    }
  }
}

export function checkLogicDraftRouteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/logic.ts") {
    if (!source.includes("handleLogicDraftRoutes(")) {
      errors.push(`${file}: Logic draft routes must be delegated to the dedicated route module`);
    }
    for (const token of [
      'url.pathname === "/api/logic/drafts"',
      '"/api/logic/drafts/:draftId"',
      "const draftRoute",
      "logic.listDrafts(",
      "logic.upsertDraft(",
      "logic.getDraft(",
      "logic.deleteDraft("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Logic draft implementation must remain owned by logic_draft_routes.ts (${token})`);
      }
    }
    return;
  }
  if (file !== "apps/api/src/routes/logic_draft_routes.ts") return;
  for (const token of [
    "export async function handleLogicDraftRoutes(",
    '"/api/logic/drafts"',
    '"/api/logic/drafts/:draftId"',
    "requireProjectAccess(",
    "withCurrentActor(",
    "PLATFORM_PERMISSION_LOGIC_MANAGE",
    "requireRoutePermission(",
    "logic.listDrafts(",
    "logic.upsertDraft(",
    "logic.getDraft(",
    "logic.deleteDraft(",
    "routeLogicBranchContext(url)",
    "routeErrorBody(error)",
    "sendJson(response"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Logic draft routes must keep project scope, management permission, and shared error/DTO behavior in the dedicated module (${token})`);
    }
  }
}

export function checkHighRiskRouteErrorBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  const jsonRoutes = new Set([
    "apps/api/src/routes/action_registry_routes.ts",
    "apps/api/src/routes/ai.ts",
    "apps/api/src/routes/governed_write.ts",
    "apps/api/src/routes/governed_write_outcome_routes.ts",
    "apps/api/src/routes/workshop.ts"
  ]);
  if (jsonRoutes.has(file)) {
    for (const token of ["readJsonBody", "sendRouteError", "../http/route_helpers.js"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: high-risk write route must use shared route JSON/error helper (${token})`);
      }
    }
    if (source.includes("JSON.parse(raw") || source.includes("readBody(request)")) {
      errors.push(`${file}: high-risk write route must not duplicate raw JSON parsing`);
    }
  }
  if (file === "apps/api/src/routes/objects.ts" && !source.includes("sendRouteError")) {
    errors.push(`${file}: ObjectSet routes must use shared route error handling`);
  }
}

export function checkRuntimeRouteBusinessValidationBoundary(file, text, errors) {
  if (file !== "apps/api/src/routes/runtime.ts") return;
  const source = sourceWithoutComments(text);
  if (source.includes("runtime.services.")) {
    errors.push(`${file}: runtime routes must use runtime-level validation helpers, not direct service access`);
  }
  if (source.includes("validateBusinessCapabilities")) {
    errors.push(`${file}: runtime routes must not call the low-level business capability validator directly`);
  }
  if (!source.includes("validateRuntimeBusinessCapabilities")) {
    errors.push(`${file}: runtime routes must use validateRuntimeBusinessCapabilities`);
  }
}

export function checkRuntimeBusinessCapabilityValidationBoundary(file, text, errors) {
  if (file !== "apps/api/src/core/runtime/runtime_business_capability_validation.ts") return;
  const source = sourceWithoutComments(text);
  if (!source.includes("runtime.services.dataConnection") || !source.includes("dataConnection,")) {
    errors.push(`${file}: runtime business capability validation must include the active Data Connection registry`);
  }
}

export function checkPluginRegistryBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/core/plugins/platform_plugins.ts") {
    if (!source.includes("routeContext?:")) {
      errors.push(`${file}: platform plugin descriptor must support plugin-owned route context extraction`);
    }
    if (!source.includes("dataConnectionConnectorAdapters?:")) {
      errors.push(`${file}: platform plugin descriptor must support plugin-owned Data Connection connectors`);
    }
    return;
  }
  if (isPlatformRouteRegistryFile(file)) {
    for (const token of [
      "pluginRouteContext",
      "activePluginRouteEntries",
      "activeRuntimePluginDescriptors",
      "resolveRuntimePluginContext",
      "runtimePluginRouteContributionEnabled"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform route registry must pass plugin-owned route context to active route contributions`);
      }
    }
    return;
  }
  if (file === "apps/api/src/plugins/index.ts") {
    if (!source.includes("loadPlatformPluginRegistry")) {
      errors.push(`${file}: platform plugin registry must load descriptors through the registry loader`);
    }
    if (!source.includes("platformPluginRegistry")) {
      errors.push(`${file}: platform plugin registry must expose registry provenance`);
    }
    if (source.includes("from \"./windchill") || source.includes("windchillPluginDescriptor")) {
      errors.push(`${file}: platform plugin registry must not statically import Windchill plugin descriptors`);
    }
    return;
  }
  if (file === "apps/api/src/core/plugins/platform_plugin_registry.ts") {
    for (const token of [
      "PLATFORM_PLUGIN_REGISTRY_KIND",
      "platform_plugin_registry",
      "registry.json",
      "loadPlatformPluginRegistry",
      "await import",
      "platformStoragePath",
      "runtimePresets",
      "platformRuntimePresets",
      "exportName",
      "enabled",
      "explicit compiled .js artifact"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform plugin registry loader must support manifest-backed dynamic plugin discovery (${token})`);
      }
    }
    if (source.toLowerCase().includes("windchill")) {
      errors.push(`${file}: platform plugin registry kernel must not hard-code Windchill plugin ids, paths, or export names`);
    }
    if (source.includes('resolve(appRoot, "build"') || source.includes('appRootPath.replace(/\\.ts$/')) {
      errors.push(`${file}: plugin loading must not remap source modules into the legacy root build tree`);
    }
    return;
  }
  if (file === "apps/api/src/core/runtime/runtime.ts") {
    if (source.includes("platformPluginSummary") || source.includes("platformPlugins")) {
      errors.push(`${file}: runtime preset entrypoint must not own plugin registry projection helpers`);
    }
    return;
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_plugins.ts") {
    if (!source.includes("listPlatformPlugins")) {
      errors.push(`${file}: runtime plugin module must expose registered platform plugin summaries`);
    }
    if (!source.includes("listPlatformPluginDescriptors")) {
      errors.push(`${file}: runtime plugin module must expose plugin descriptors for route contribution wiring`);
    }
    if (!source.includes("platformPluginSummary")) {
      errors.push(`${file}: runtime plugin module must summarize plugin descriptors before exposing them`);
    }
    if (!source.includes("getPlatformPluginRegistryStatus")) {
      errors.push(`${file}: runtime plugin module must expose platform plugin registry provenance`);
    }
    return;
  }
  if (file === "apps/api/src/routes/runtime.ts" && !source.includes('"/api/runtime/plugins"')) {
    errors.push(`${file}: runtime routes must expose the platform plugin registry`);
  }
  if (file === "apps/api/src/routes/runtime.ts") {
    if (!source.includes("buildRuntimePluginsResponse")) {
      errors.push(`${file}: runtime plugin API must use the shared runtime plugin projection`);
    }
    if (!source.includes("pluginRegistry")) {
      errors.push(`${file}: runtime plugin API must expose registry provenance and diagnostics`);
    }
    if (source.includes("selectedPreset?.pluginIds")) {
      errors.push(`${file}: runtime plugin API must not derive active plugins from preset pluginIds`);
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_plugin_summary.ts") {
    if (!source.includes("runtimePluginStates")) {
      errors.push(`${file}: runtime plugin projection must report runtime composition state`);
    }
    if (!source.includes("pluginRegistry")) {
      errors.push(`${file}: runtime plugin projection must expose registry provenance and diagnostics`);
    }
  }
}
