import assert from "node:assert/strict";
import test from "node:test";
import {
  checkBoundedRouteQueryParameters,
  checkPlatformAuthBypassDisabled,
  checkJsonObjectBodyBoundary,
  checkMaritimeSimulationBindingBoundary,
  checkMcpProtocolBatchBoundary,
  checkNotepadRouteErrorBoundary,
  checkRouteHandlersDoNotOwnPostgres,
  checkRouteSessionSnapshotBoundary,
  checkAuthAccountSecurityRouteBoundary,
  checkAgentHarnessRouteBoundary,
  checkAgentJobRouteBoundary,
  checkAgentRunRouteBoundary,
  checkSimulationRunRouteBoundary,
  checkSimulationTownRouteBoundary,
  checkSimulationWorkerLifecycleRouteBoundary,
  checkDataConnectionSourceRouteBoundary,
  checkDataConnectionCatalogRouteBoundary,
  checkDataConnectionSourceMirrorRouteBoundary,
  checkDataConnectionSyncRouteBoundary,
  checkDataConnectionMirrorWritebackRouteBoundary,
  checkActionMediaRouteBoundary,
  checkMultipartUploadBoundary,
  checkActionScheduleRouteBoundary,
  checkActionTrainingLabelRouteBoundary,
  checkActionRegistryRouteBoundary,
  checkObjectSetGovernanceRouteBoundary,
  checkObjectLinkRouteBoundary,
  checkObjectSetRouteBoundary,
  checkDeveloperApplicationAuthorizationClientRouteBoundary,
  checkOperationalApplicationRouteBoundary,
  checkProjectGeneratedJoinTableRouteBoundary,
  checkProjectResourceReleaseRouteBoundary,
  checkWorkshopPublishRouteBoundary,
  checkCodeBuildDebugRouteBoundary,
  checkCodeProposalRouteBoundary,
  checkCodeRepositoryFileRouteBoundary,
  checkMarketplaceInstallationRouteBoundary,
  checkMemoryGovernanceRouteBoundary,
  checkMemoryLongTurnRouteBoundary,
  checkGovernedWriteOutcomeRouteBoundary,
  checkProjectLogicRouteBoundary,
  checkProjectResourceFileRouteBoundary,
  checkGovernedWriteOutboxRouteBoundary,
  checkPersistenceDatasetKernelRouteBoundary,
  checkPersistenceMaterializationRouteBoundary,
  checkLogicRunHistoryRouteBoundary,
  checkLogicDraftRouteBoundary,
  checkSimulationWorkerObservabilityBoundary
} from "./api_runtime_checks.mjs";

test("route architecture rejects concrete PostgreSQL ownership", () => {
  const errors = [];
  checkRouteHandlersDoNotOwnPostgres(
    "apps/api/src/routes/support.ts",
    [
      'import { queryPostgresTenant } from "../core/persistence/postgres/platform_persistence_postgres_tenant.js";',
      "const pool = new pg.Pool();",
      "await queryPostgresTenant(pool, tenant, `insert into support values ($1)`, [value]);"
    ].join("\n"),
    errors
  );
  assert.equal(errors.length, 3);
  assert.match(errors.join("\n"), /must call a domain service/);
});

test("route architecture permits injected domain services and integration fixtures", () => {
  const serviceErrors = [];
  checkRouteHandlersDoNotOwnPostgres(
    "apps/api/src/routes/support.ts",
    "await context.support.createAdminContactRequest(body, requestContext);",
    serviceErrors
  );
  assert.deepEqual(serviceErrors, []);

  const fixtureErrors = [];
  checkRouteHandlersDoNotOwnPostgres(
    "apps/api/src/routes/simulation_postgres.integration.test.ts",
    "await queryPostgresTenant(pool, tenant, sql, params);",
    fixtureErrors
  );
  assert.deepEqual(fixtureErrors, []);
});

test("development administrator bypass cannot be enabled in production", () => {
  const errors = [];
  checkPlatformAuthBypassDisabled(
    "apps/api/src/platform/identity/platform_auth_service_session_helpers.ts",
    "if (!envFlag(PLATFORM_AUTH_DEV_ADMIN_BYPASS_ENV_FLAG)) return null;",
    errors
  );
  assert.match(errors.join("\n"), /must fail closed in production/);
});

test("route architecture rejects direct auth session reads outside the shared route helper", () => {
  const errors = [];
  checkRouteSessionSnapshotBoundary(
    "apps/api/src/routes/projects.ts",
    "const session = await auth.currentSession(request);",
    errors
  );
  assert.match(errors.join("\n"), /route_auth session helpers/);
});

test("route architecture permits the shared auth session cache implementation", () => {
  const errors = [];
  checkRouteSessionSnapshotBoundary(
    "apps/api/src/http/route_session_auth.ts",
    "const session = auth.currentSession(request);",
    errors
  );
  assert.deepEqual(errors, []);
});

test("Auth account-security routes stay behind a dedicated route module", () => {
  const errors = [];
  checkAuthAccountSecurityRouteBoundary(
    "apps/api/src/routes/auth.ts",
    'await handleAuthAccountSecurityRoutes(request, response, url, auth, dependencies); if (request.method === "GET" && url.pathname === "/api/auth/mfa") {}',
    errors
  );
  assert.match(errors.join("\n"), /must remain owned by auth_account_security_routes\.ts/);

  const valid = [];
  checkAuthAccountSecurityRouteBoundary(
    "apps/api/src/routes/auth_account_security_routes.ts",
    [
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
    ].join("\n"),
    valid
  );
  assert.deepEqual(valid, []);
});

test("public Agent Lite routes require an object request envelope", () => {
  const errors = [];
  checkJsonObjectBodyBoundary(
    "apps/api/src/routes/agent_lite_public.ts",
    "const body = await readJsonBody<Record<string, unknown>>(request);",
    errors
  );
  assert.match(errors.join("\n"), /JSON object envelope/);

  const valid = [];
  checkJsonObjectBodyBoundary(
    "apps/api/src/routes/agent_lite_public.ts",
    "const body = await readJsonObjectBody(request);",
    valid
  );
  assert.deepEqual(valid, []);
});

test("Notepad AI routes keep errors behind the shared route boundary", () => {
  const errors = [];
  checkNotepadRouteErrorBoundary(
    "apps/api/src/notepad_ai/jobs/platform_notepad_ai_job_routes.ts",
    "catch (error) { sendJson(response, { error: error instanceof Error ? error.message : 'failed' }); }",
    errors
  );
  assert.match(errors.join("\n"), /shared route error boundary/);
  assert.match(errors.join("\n"), /must not expose raw internal error messages/);

  const valid = [];
  checkNotepadRouteErrorBoundary(
    "apps/api/src/notepad_ai/jobs/platform_notepad_ai_job_routes.ts",
    "catch (error) { sendRouteError(response, error); }",
    valid
  );
  assert.deepEqual(valid, []);
});

test("Simulation Worker observability routes stay behind a dedicated route module", () => {
  const errors = [];
  checkSimulationWorkerObservabilityBoundary(
    "apps/api/src/routes/simulation.ts",
    "if (url.pathname === SIMULATION_WORKER_METRICS_ROUTE) return true;",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the observability route module/);
  assert.match(errors.join("\n"), /must remain owned by simulation_worker_observability_routes\.ts/);

  const valid = [];
  checkSimulationWorkerObservabilityBoundary(
    "apps/api/src/routes/simulation.ts",
    "await handleSimulationWorkerObservabilityRoutes(request, response, url, context, requireAccess);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkSimulationWorkerObservabilityBoundary(
    "apps/api/src/routes/simulation_worker_observability_routes.ts",
    [
      "export async function handleSimulationWorkerObservabilityRoutes(",
      "SIMULATION_WORKER_METRICS_ROUTE",
      "SIMULATION_WORKER_TELEMETRY_OBSERVATIONS_ROUTE",
      "SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_ROUTE",
      "SIMULATION_WORKER_TELEMETRY_ALERT_EVENTS_ROUTE",
      "SIMULATION_WORKER_OPERATIONS_ROUTE",
      "SIMULATION_WORKER_FLEET_SCALING_RECOMMENDATION_ROUTE",
      "SIMULATION_WORKER_FLEET_SCALING_EVALUATIONS_ROUTE",
      "SIMULATION_WORKER_FLEET_SCALING_PROPOSAL_DRAFT_ROUTE",
      "SIMULATION_WORKER_FLEET_CAPACITY_HANDOFF_ROUTE",
      "PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE",
      "PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE",
      "requireRoutePermission(",
      "readJsonBodyWithSchema(",
      "simulationWorkerFleetOpenMetrics(metrics)",
      "sendRouteError(response, error)"
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Agent Harness routes stay behind a dedicated route module", () => {
  const errors = [];
  checkAgentHarnessRouteBoundary(
    "apps/api/src/routes/agents.ts",
    "const harnessSuitesRoute = matchRoutePath(url, '/api/agents/:agentId/harness-suites');",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated harness route module/);
  assert.match(errors.join("\n"), /must remain owned by agent_harness_routes\.ts/);

  const valid = [];
  checkAgentHarnessRouteBoundary(
    "apps/api/src/routes/agents.ts",
    "await handleAgentHarnessRoutes(request, response, url, context);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkAgentHarnessRouteBoundary(
    "apps/api/src/routes/agent_harness_routes.ts",
    [
      "export async function handleAgentHarnessRoutes(",
      "enqueueHarnessSuiteJob(",
      "runHarnessSuite(",
      "listHarnessSuites(",
      "listHarnessRuns(",
      "requireAgentProjectAccess(",
      "withCurrentAgentActor(",
      "requireAgentResourceScope("
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Agent Job lifecycle routes stay behind a dedicated route module", () => {
  const errors = [];
  checkAgentJobRouteBoundary(
    "apps/api/src/routes/agents.ts",
    "const jobProgressRoute = matchRoutePath(url, '/api/agents/:agentId/jobs/:jobId/progress');",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated job route module/);
  assert.match(errors.join("\n"), /must remain owned by agent_job_routes\.ts/);

  const valid = [];
  checkAgentJobRouteBoundary(
    "apps/api/src/routes/agents.ts",
    "await handleAgentJobRoutes(request, response, url, context);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkAgentJobRouteBoundary(
    "apps/api/src/routes/agent_job_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Agent Run lifecycle routes stay behind a dedicated route module", () => {
  const errors = [];
  checkAgentRunRouteBoundary(
    "apps/api/src/routes/agents.ts",
    "const runsRoute = matchRoutePath(url, '/api/agents/:agentId/runs');",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated run route module/);
  assert.match(errors.join("\n"), /must remain owned by agent_run_routes\.ts/);

  const valid = [];
  checkAgentRunRouteBoundary(
    "apps/api/src/routes/agents.ts",
    "await handleAgentRunRoutes(request, response, url, context);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkAgentRunRouteBoundary(
    "apps/api/src/routes/agent_run_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Simulation Run lifecycle routes stay behind a dedicated route module", () => {
  const errors = [];
  checkSimulationRunRouteBoundary(
    "apps/api/src/routes/simulation.ts",
    "const runMatch = matchRoutePath(url, SIMULATION_RUN_ROUTE);",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated run route module/);
  assert.match(errors.join("\n"), /must remain owned by simulation_run_routes\.ts/);

  const valid = [];
  checkSimulationRunRouteBoundary(
    "apps/api/src/routes/simulation.ts",
    "await handleSimulationRunRoutes(request, response, url, context, dependencies);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkSimulationRunRouteBoundary(
    "apps/api/src/routes/simulation_run_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Simulation Town and Scenario routes stay behind a dedicated route module", () => {
  const errors = [];
  checkSimulationTownRouteBoundary(
    "apps/api/src/routes/simulation.ts",
    "const townSnapshotMatch = matchRoutePath(url, SIMULATION_TOWN_SNAPSHOT_ROUTE);",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated town route module/);
  assert.match(errors.join("\n"), /must remain owned by simulation_town_routes\.ts/);

  const valid = [];
  checkSimulationTownRouteBoundary(
    "apps/api/src/routes/simulation.ts",
    "await handleSimulationTownRoutes(request, response, url, context, dependencies);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkSimulationTownRouteBoundary(
    "apps/api/src/routes/simulation_town_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Simulation Worker lifecycle routes stay behind a dedicated route module", () => {
  const errors = [];
  checkSimulationWorkerLifecycleRouteBoundary(
    "apps/api/src/routes/simulation.ts",
    "const claimMatch = matchSimulationWorkerClaimRoute(request.method, url);",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated lifecycle route module/);
  assert.match(errors.join("\n"), /must remain owned by simulation_worker_lifecycle_routes\.ts/);

  const valid = [];
  checkSimulationWorkerLifecycleRouteBoundary(
    "apps/api/src/routes/simulation.ts",
    "await handleSimulationWorkerLifecycleRoutes(request, response, url, context, dependencies);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkSimulationWorkerLifecycleRouteBoundary(
    "apps/api/src/routes/simulation_worker_lifecycle_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Data Connection source lifecycle routes stay behind a dedicated route module", () => {
  const errors = [];
  checkDataConnectionSourceRouteBoundary(
    "apps/api/src/routes/data_connection.ts",
    "const sourceDeleteMatch = matchRoutePath(url, '/api/data-connection/sources/:sourceId');",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated source route module/);
  assert.match(errors.join("\n"), /must remain owned by data_connection_source_routes\.ts/);

  const valid = [];
  checkDataConnectionSourceRouteBoundary(
    "apps/api/src/routes/data_connection.ts",
    "await handleDataConnectionSourceRoutes(request, response, url, context);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkDataConnectionSourceRouteBoundary(
    "apps/api/src/routes/data_connection_source_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Data Connection catalog and preview routes stay behind a dedicated route module", () => {
  const errors = [];
  checkDataConnectionCatalogRouteBoundary(
    "apps/api/src/routes/data_connection.ts",
    "const sourcePreviewMatch = matchRoutePath(url, '/api/data-connection/sources/:sourceId/preview');",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated catalog route module/);
  assert.match(errors.join("\n"), /must remain owned by data_connection_catalog_routes\.ts/);

  const valid = [];
  checkDataConnectionCatalogRouteBoundary(
    "apps/api/src/routes/data_connection.ts",
    "await handleDataConnectionCatalogRoutes(request, response, url, context);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkDataConnectionCatalogRouteBoundary(
    "apps/api/src/routes/data_connection_catalog_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Data Connection sync and operation lifecycle routes stay behind a dedicated route module", () => {
  const errors = [];
  checkDataConnectionSyncRouteBoundary(
    "apps/api/src/routes/data_connection.ts",
    "if (request.method === 'GET' && url.pathname === '/api/data-connection/runs') { await controller.runs(30, serviceScope); }",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated sync route module/);
  assert.match(errors.join("\n"), /must remain owned by data_connection_sync_routes\.ts/);

  const valid = [];
  checkDataConnectionSyncRouteBoundary(
    "apps/api/src/routes/data_connection.ts",
    "await handleDataConnectionSyncRoutes(request, response, url, { controller, serviceScope });",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkDataConnectionSyncRouteBoundary(
    "apps/api/src/routes/data_connection_sync_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Data Connection mirrored dataset and writeback routes stay behind a dedicated route module", () => {
  const errors = [];
  checkDataConnectionMirrorWritebackRouteBoundary(
    "apps/api/src/routes/data_connection.ts",
    "await controller.writeBackRecords(body, serviceScope);",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated mirror\/writeback route module/);
  assert.match(errors.join("\n"), /must remain owned by data_connection_mirror_writeback_routes\.ts/);

  const valid = [];
  checkDataConnectionMirrorWritebackRouteBoundary(
    "apps/api/src/routes/data_connection.ts",
    "await handleDataConnectionMirrorWritebackRoutes(request, response, url, { controller, serviceScope });",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkDataConnectionMirrorWritebackRouteBoundary(
    "apps/api/src/routes/data_connection_mirror_writeback_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Data Connection Source Mirror and schema governance routes stay behind a dedicated route module", () => {
  const errors = [];
  checkDataConnectionSourceMirrorRouteBoundary(
    "apps/api/src/routes/data_connection.ts",
    "const sourceMirrorCheckpointControlMatch = matchRoutePath(url, '/api/data-connection/source-mirror-checkpoints/:checkpointId/control');",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated mirror route module/);
  assert.match(errors.join("\n"), /must remain owned by data_connection_source_mirror_routes\.ts/);

  const valid = [];
  checkDataConnectionSourceMirrorRouteBoundary(
    "apps/api/src/routes/data_connection.ts",
    "await handleDataConnectionSourceMirrorRoutes(request, response, url, context);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkDataConnectionSourceMirrorRouteBoundary(
    "apps/api/src/routes/data_connection_source_mirror_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Action media and attachment routes stay behind a dedicated route module", () => {
  const errors = [];
  checkActionMediaRouteBoundary(
    "apps/api/src/routes/actions.ts",
    "const mediaItemsRoute = matchRoutePath(url, '/api/media-sets/:mediaSourceRid/items');",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated media route module/);
  assert.match(errors.join("\n"), /must remain owned by action_media_routes\.ts/);

  const valid = [];
  checkActionMediaRouteBoundary(
    "apps/api/src/routes/actions.ts",
    "await handleActionMediaRoutes(request, response, url, context, actionTenant);",
    valid
  );
  assert.deepEqual(valid, []);

  const registrationErrors = [];
  checkActionMediaRouteBoundary(
    "apps/api/src/http/platform_core_route_contributions.ts",
    'route("core.actions", handler, ["/api/action-types"]);',
    registrationErrors
  );
  assert.match(registrationErrors.join("\n"), /must include the Media Set path prefix/);

  const moduleErrors = [];
  checkActionMediaRouteBoundary(
    "apps/api/src/routes/action_media_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("uploads use bounded multipart streams and never restore the raw x-file-name protocol", () => {
  const retiredErrors = [];
  checkMultipartUploadBoundary(
    "apps/api/src/routes/action_media_routes.ts",
    "const fileName = request.headers['x-file-name'];",
    retiredErrors
  );
  assert.match(retiredErrors.join("\n"), /retired x-file-name raw-body protocol/);

  const valid = [];
  checkMultipartUploadBoundary(
    "apps/api/src/routes/action_media_routes.ts",
    "requireMultipartFile(request); context.attachments.stageStream(upload.stream()); context.media.stageStream(upload.stream());",
    valid
  );
  assert.deepEqual(valid, []);
});

test("Action schedule catalog routes stay behind a dedicated route module", () => {
  const errors = [];
  checkActionScheduleRouteBoundary(
    "apps/api/src/routes/actions.ts",
    "const schedules = await context.schedules.list();",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated route module/);
  assert.match(errors.join("\n"), /must remain owned by action_schedule_routes\.ts/);

  const valid = [];
  checkActionScheduleRouteBoundary(
    "apps/api/src/routes/actions.ts",
    "await handleActionScheduleRoutes(request, response, url, context, actionTenant);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkActionScheduleRouteBoundary(
    "apps/api/src/routes/action_schedule_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Action training-label and preflight routes stay behind a dedicated route module", () => {
  const errors = [];
  checkActionTrainingLabelRouteBoundary(
    "apps/api/src/routes/actions.ts",
    "const actionTypePreflightRoute = matchRoutePath(url, '/api/action-types/:actionTypeId/preflight');",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated route module/);
  assert.match(errors.join("\n"), /must remain owned by action_training_label_routes\.ts/);

  const valid = [];
  checkActionTrainingLabelRouteBoundary(
    "apps/api/src/routes/actions.ts",
    "await handleActionTrainingLabelRoutes(request, response, url, context, actionTenant);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkActionTrainingLabelRouteBoundary(
    "apps/api/src/routes/action_training_label_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Action registry and validation routes stay behind a dedicated route module", () => {
  const errors = [];
  checkActionRegistryRouteBoundary(
    "apps/api/src/routes/actions.ts",
    "const actionTypeParameterOptionsRoute = matchRoutePath(url, '/api/action-types/:actionTypeId/parameters/:parameterId/options'); actionParameterOptions();",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated route module/);
  assert.match(errors.join("\n"), /must remain owned by action_registry_routes\.ts/);

  const valid = [];
  checkActionRegistryRouteBoundary(
    "apps/api/src/routes/actions.ts",
    "await handleActionRegistryRoutes(request, response, url, context, actionTenant);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkActionRegistryRouteBoundary(
    "apps/api/src/routes/action_registry_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Saved ObjectSet governance routes stay behind a dedicated route module", () => {
  const errors = [];
  checkObjectSetGovernanceRouteBoundary(
    "apps/api/src/routes/objects.ts",
    "const savedObjectSetIndexRebuildPreflightRoute = matchRoutePath(url, '/api/object-sets/saved/:objectSetId/index-rebuild-preflight');",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated governance module/);
  assert.match(errors.join("\n"), /must remain owned by object_set_governance_routes\.ts/);

  const valid = [];
  checkObjectSetGovernanceRouteBoundary(
    "apps/api/src/routes/objects.ts",
    "await handleObjectSetGovernanceRoutes(request, response, url, context, dependencies);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkObjectSetGovernanceRouteBoundary(
    "apps/api/src/routes/object_set_governance_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Generated Join Table project routes stay behind a dedicated route module", () => {
  const errors = [];
  checkProjectGeneratedJoinTableRouteBoundary(
    "apps/api/src/routes/projects.ts",
    "const generatedJoinTableRoute = matchRoutePath(url, '/api/projects/:projectId/resources/:resourceId/generated-join-table');",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated route module/);
  assert.match(errors.join("\n"), /must remain owned by project_generated_join_table_routes\.ts/);

  const valid = [];
  checkProjectGeneratedJoinTableRouteBoundary(
    "apps/api/src/routes/projects.ts",
    "await handleProjectGeneratedJoinTableRoutes(request, response, url, context);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkProjectGeneratedJoinTableRouteBoundary(
    "apps/api/src/routes/project_generated_join_table_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Project resource release routes stay behind a dedicated lifecycle module", () => {
  const errors = [];
  checkProjectResourceReleaseRouteBoundary(
    "apps/api/src/routes/projects.ts",
    'await handleProjectResourceReleaseRoutes(request, response, url, context); const resourceReleasesRoute = matchRoutePath(url, "/api/projects/:projectId/resource-releases");',
    errors
  );
  assert.match(errors.join("\n"), /must remain owned by project_resource_release_routes\.ts/);

  const valid = [];
  checkProjectResourceReleaseRouteBoundary(
    "apps/api/src/routes/project_resource_release_routes.ts",
    [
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
    ].join("\n"),
    valid
  );
  assert.deepEqual(valid, []);
});

test("Workshop publish and approval routes stay behind a dedicated route module", () => {
  const errors = [];
  checkWorkshopPublishRouteBoundary(
    "apps/api/src/routes/workshop.ts",
    "const draftPublishRoute = matchRoutePath(url, '/api/workshop/drafts/:draftId/publish');",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated route module/);
  assert.match(errors.join("\n"), /must remain owned by workshop_publish_routes\.ts/);

  const valid = [];
  checkWorkshopPublishRouteBoundary(
    "apps/api/src/routes/workshop.ts",
    "await handleWorkshopPublishRoutes(request, response, url, context, dependencies);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkWorkshopPublishRouteBoundary(
    "apps/api/src/routes/workshop_publish_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Code Build and Debug routes stay behind a dedicated route module", () => {
  const errors = [];
  checkCodeBuildDebugRouteBoundary(
    "apps/api/src/routes/code.ts",
    "const buildRoute = matchRoutePath(url, '/api/code/builds/:buildId');",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated route module/);
  assert.match(errors.join("\n"), /must remain owned by code_build_debug_routes\.ts/);

  const valid = [];
  checkCodeBuildDebugRouteBoundary(
    "apps/api/src/routes/code.ts",
    "await handleCodeBuildDebugRoutes(request, response, url, context, projectContext);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkCodeBuildDebugRouteBoundary(
    "apps/api/src/routes/code_build_debug_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Code proposal and merge routes stay behind a dedicated route module", () => {
  const errors = [];
  checkCodeProposalRouteBoundary(
    "apps/api/src/routes/code.ts",
    "const proposalActionRoute = matchRoutePath(url, '/api/code/repos/:repoId/proposals/:proposalId/:proposalAction'); builds.reviewProposal();",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated route module/);
  assert.match(errors.join("\n"), /must remain owned by code_proposal_routes\.ts/);

  const valid = [];
  checkCodeProposalRouteBoundary(
    "apps/api/src/routes/code.ts",
    "await handleCodeProposalRoutes(request, response, url, proposalContext);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkCodeProposalRouteBoundary(
    "apps/api/src/routes/code_proposal_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Code repository file routes stay behind a dedicated route module", () => {
  const errors = [];
  checkCodeRepositoryFileRouteBoundary(
    "apps/api/src/routes/code.ts",
    "const fileRoute = action === 'file'; const body = await provider.readFile(repoId, path);",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated route module/);
  assert.match(errors.join("\n"), /must remain owned by code_repository_file_routes\.ts/);

  const valid = [];
  checkCodeRepositoryFileRouteBoundary(
    "apps/api/src/routes/code.ts",
    "await handleCodeRepositoryFileRoutes(request, response, url, fileContext);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkCodeRepositoryFileRouteBoundary(
    "apps/api/src/routes/code_repository_file_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Marketplace installation lifecycle routes stay behind a dedicated route module", () => {
  const errors = [];
  checkMarketplaceInstallationRouteBoundary(
    "apps/api/src/routes/marketplace.ts",
    "await handleMarketplaceInstallationRoutes(request, response, url, context); const uninstallDraftRoute = matchRoutePath(url, '/api/marketplace/installations/:installationId/uninstall-drafts');",
    errors
  );
  assert.match(errors.join("\n"), /must remain owned by marketplace_installation_routes\.ts/);

  const valid = [];
  checkMarketplaceInstallationRouteBoundary(
    "apps/api/src/routes/marketplace_installation_routes.ts",
    [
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
    ].join("\n"),
    valid
  );
  assert.deepEqual(valid, []);
});

test("Memory skill and proposal governance routes stay behind a dedicated route module", () => {
  const errors = [];
  checkMemoryGovernanceRouteBoundary(
    "apps/api/src/routes/memory.ts",
    "await handleMemoryGovernanceRoutes(request, response, url, context); const memorySkillRoute = matchRoutePath(url, '/api/memory/skills/:name');",
    errors
  );
  assert.match(errors.join("\n"), /must remain owned by memory_governance_routes\.ts/);

  const valid = [];
  checkMemoryGovernanceRouteBoundary(
    "apps/api/src/routes/memory_governance_routes.ts",
    [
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
    ].join("\n"),
    valid
  );
  assert.deepEqual(valid, []);
});

test("Memory long-turn lifecycle routes stay behind a dedicated route module", () => {
  const errors = [];
  checkMemoryLongTurnRouteBoundary(
    "apps/api/src/routes/memory.ts",
    "await handleMemoryLongTurnRoutes(request, response, url, context); const route = \"/api/memory/long-turn/search\";",
    errors
  );
  assert.match(errors.join("\n"), /must remain owned by memory_long_turn_routes\.ts/);

  const valid = [];
  checkMemoryLongTurnRouteBoundary(
    "apps/api/src/routes/memory.ts",
    "await handleMemoryLongTurnRoutes(request, response, url, context);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkMemoryLongTurnRouteBoundary(
    "apps/api/src/routes/memory_long_turn_routes.ts",
    [
      "export async function handleMemoryLongTurnRoutes(",
      '"/api/memory/long-turn"',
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Object Link routes stay behind a dedicated route module", () => {
  const errors = [];
  checkObjectLinkRouteBoundary(
    "apps/api/src/routes/objects.ts",
    "await handleObjectLinkRoutes(request, response, url, context, dependencies); const route = '/api/object-links/traverse'; const traversal = readTraversalRequestBody(body);",
    errors
  );
  assert.match(errors.join("\n"), /must remain owned by object_link_routes\.ts/);

  const valid = [];
  checkObjectLinkRouteBoundary(
    "apps/api/src/routes/objects.ts",
    "await handleObjectLinkRoutes(request, response, url, context, dependencies);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkObjectLinkRouteBoundary(
    "apps/api/src/routes/object_link_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Saved ObjectSet read/write and query routes stay behind a dedicated route module", () => {
  const errors = [];
  checkObjectSetRouteBoundary(
    "apps/api/src/routes/objects.ts",
    "await handleObjectSetRoutes(request, response, url, context, dependencies); const route = '/api/object-sets/save'; const body = readSaveObjectSetRequestBody(raw);",
    errors
  );
  assert.match(errors.join("\n"), /must remain owned by object_set_routes\.ts/);

  const valid = [];
  checkObjectSetRouteBoundary(
    "apps/api/src/routes/objects.ts",
    "await handleObjectSetRoutes(request, response, url, context, dependencies);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkObjectSetRouteBoundary(
    "apps/api/src/routes/object_set_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Developer application authorization-client routes stay behind a dedicated route module", () => {
  const errors = [];
  checkDeveloperApplicationAuthorizationClientRouteBoundary(
    "apps/api/src/routes/developer_applications.ts",
    "await handleDeveloperApplicationAuthorizationClientRoutes(request, response, url, context, dependencies); const route = '/api/developer-applications/:applicationId/authorization-clients'; const client = await context.developerApplications.createAuthorizationClient(id, body, access);",
    errors
  );
  assert.match(errors.join("\n"), /must remain owned by developer_application_authorization_client_routes\.ts/);

  const valid = [];
  checkDeveloperApplicationAuthorizationClientRouteBoundary(
    "apps/api/src/routes/developer_applications.ts",
    "await handleDeveloperApplicationAuthorizationClientRoutes(request, response, url, context, dependencies);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkDeveloperApplicationAuthorizationClientRouteBoundary(
    "apps/api/src/routes/developer_application_authorization_client_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Operational Application runtime routes stay behind a dedicated route module", () => {
  const errors = [];
  checkOperationalApplicationRouteBoundary(
    "apps/api/src/routes/applications.ts",
    "await handleOperationalApplicationRoutes(request, response, url, context, dependencies); const activityRoute = matchRoutePath(url, '/api/operational-apps/:appId/activity'); const result = buildOperationalApplicationActivity();",
    errors
  );
  assert.match(errors.join("\n"), /must remain owned by operational_application_routes\.ts/);

  const valid = [];
  checkOperationalApplicationRouteBoundary(
    "apps/api/src/routes/applications.ts",
    "await handleOperationalApplicationRoutes(request, response, url, context, dependencies);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkOperationalApplicationRouteBoundary(
    "apps/api/src/routes/operational_application_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Project Logic resource and draft routes stay behind a dedicated route module", () => {
  const errors = [];
  checkProjectLogicRouteBoundary(
    "apps/api/src/routes/projects.ts",
    "await handleProjectLogicRoutes(request, response, url, context); const route = \"/api/projects/:projectId/logic\"; const projectLogicRoute = matchRoutePath(url, route);",
    errors
  );
  assert.match(errors.join("\n"), /must remain owned by project_logic_routes\.ts/);

  const valid = [];
  checkProjectLogicRouteBoundary(
    "apps/api/src/routes/projects.ts",
    "await handleProjectLogicRoutes(request, response, url, context);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkProjectLogicRouteBoundary(
    "apps/api/src/routes/project_logic_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Project resource file routes stay behind a dedicated route module", () => {
  const errors = [];
  checkProjectResourceFileRouteBoundary(
    "apps/api/src/routes/projects.ts",
    "const resourceFileRoute = matchRoutePath(url, '/api/projects/:projectId/resources/:resourceId/files/:fileId');",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated file route module/);
  assert.match(errors.join("\n"), /must remain owned by project_resource_file_routes\.ts/);

  const valid = [];
  checkProjectResourceFileRouteBoundary(
    "apps/api/src/routes/projects.ts",
    "await handleProjectResourceFileRoutes(request, response, url, context);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkProjectResourceFileRouteBoundary(
    "apps/api/src/routes/project_resource_file_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Governed Write outbox routes stay behind a dedicated route module", () => {
  const errors = [];
  checkGovernedWriteOutboxRouteBoundary(
    "apps/api/src/routes/governed_write.ts",
    "const outboxRetryRoute = matchRoutePath(url, '/api/proposals/execution-outbox/:outboxId/retry');",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated outbox route module/);
  assert.match(errors.join("\n"), /must remain owned by governed_write_outbox_routes\.ts/);

  const valid = [];
  checkGovernedWriteOutboxRouteBoundary(
    "apps/api/src/routes/governed_write.ts",
    "await handleGovernedWriteOutboxRoutes(request, response, url, context);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkGovernedWriteOutboxRouteBoundary(
    "apps/api/src/routes/governed_write_outbox_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Governed Write outcome lifecycle routes stay behind a dedicated route module", () => {
  const errors = [];
  checkGovernedWriteOutcomeRouteBoundary(
    "apps/api/src/routes/governed_write.ts",
    "const executeRoute = matchRoutePath(url, '/api/proposals/:proposalId/execute');",
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated route module/);
  assert.match(errors.join("\n"), /must remain owned by governed_write_outcome_routes\.ts/);

  const valid = [];
  checkGovernedWriteOutcomeRouteBoundary(
    "apps/api/src/routes/governed_write.ts",
    "await handleGovernedWriteOutcomeRoutes(request, response, url, context, dependencies);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkGovernedWriteOutcomeRouteBoundary(
    "apps/api/src/routes/governed_write_outcome_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Dataset Kernel persistence routes stay behind a dedicated route module", () => {
  const errors = [];
  checkPersistenceDatasetKernelRouteBoundary(
    "apps/api/src/routes/persistence.ts",
    'if (request.method === "GET" && url.pathname === "/api/runtime/persistence/dataset-kernel") {',
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated route module/);
  assert.match(errors.join("\n"), /must remain owned by persistence_dataset_kernel_routes\.ts/);

  const valid = [];
  checkPersistenceDatasetKernelRouteBoundary(
    "apps/api/src/routes/persistence.ts",
    "await handlePersistenceDatasetKernelRoutes(request, response, url, context);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkPersistenceDatasetKernelRouteBoundary(
    "apps/api/src/routes/persistence_dataset_kernel_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Persistence materialization routes stay behind a dedicated route module", () => {
  const errors = [];
  checkPersistenceMaterializationRouteBoundary(
    "apps/api/src/routes/persistence.ts",
    'if (request.method === "POST" && url.pathname === "/api/runtime/persistence/projections/rebuild") {',
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated materialization route module/);
  assert.match(errors.join("\n"), /must remain owned by persistence_materialization_routes\.ts/);

  const valid = [];
  checkPersistenceMaterializationRouteBoundary(
    "apps/api/src/routes/persistence.ts",
    "await handlePersistenceMaterializationRoutes(request, response, url, context);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkPersistenceMaterializationRouteBoundary(
    "apps/api/src/routes/persistence_materialization_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Logic execution and run history routes stay behind a dedicated route module", () => {
  const errors = [];
  checkLogicRunHistoryRouteBoundary(
    "apps/api/src/routes/logic.ts",
    'const runRoute = matchRoutePath(url, "/api/logic/runs/:runId");',
    errors
  );
  assert.match(errors.join("\n"), /must be delegated to the dedicated route module/);
  assert.match(errors.join("\n"), /must remain owned by logic_run_history_routes\.ts/);

  const valid = [];
  checkLogicRunHistoryRouteBoundary(
    "apps/api/src/routes/logic.ts",
    "await handleLogicRunHistoryRoutes(request, response, url, context, dependencies);",
    valid
  );
  assert.deepEqual(valid, []);

  const moduleErrors = [];
  checkLogicRunHistoryRouteBoundary(
    "apps/api/src/routes/logic_run_history_routes.ts",
    [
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
    ].join("\n"),
    moduleErrors
  );
  assert.deepEqual(moduleErrors, []);
});

test("Logic draft routes stay behind a dedicated route module", () => {
  const errors = [];
  checkLogicDraftRouteBoundary(
    "apps/api/src/routes/logic.ts",
    'await handleLogicDraftRoutes(request, response, url, context, dependencies); const draftRoute = matchRoutePath(url, "/api/logic/drafts/:draftId");',
    errors
  );
  assert.match(errors.join("\n"), /must remain owned by logic_draft_routes\.ts/);

  const valid = [];
  checkLogicDraftRouteBoundary(
    "apps/api/src/routes/logic_draft_routes.ts",
    [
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
    ].join("\n"),
    valid
  );
  assert.deepEqual(valid, []);
});

test("maritime Simulation architecture rejects legacy binding fallbacks", () => {
  const errors = [];
  checkMaritimeSimulationBindingBoundary(
    "apps/api/src/platform/simulation/capabilities/maritime-port-call/maritime_port_call_ontology_materializer.ts",
    'const source = "legacy_compatibility_v1"; const LEGACY_ONTOLOGY_BINDING_CONTRACT = {};',
    errors
  );
  assert.match(errors.join("\n"), /must require versioned request bindings/);
  assert.match(errors.join("\n"), /must not restore hard-coded binding fallback/);
});

test("maritime Simulation architecture accepts required request bindings", () => {
  const errors = [];
  checkMaritimeSimulationBindingBoundary(
    "apps/api/src/platform/simulation/capabilities/maritime-port-call/maritime_port_call_bootstrap.ts",
    'readonly simulationBinding: unknown; const configured = requiredRecord(value, "simulationBinding"); const digest = profiles[0]!.manifestDigest; return { source: "request_v1" };',
    errors
  );
  assert.deepEqual(errors, []);
});

test("MCP protocol architecture rejects unbounded client-controlled batch dispatch", () => {
  const errors = [];

  checkMcpProtocolBatchBoundary(
    "apps/api/src/platform/mcp/platform_mcp_protocol.ts",
    "const responses = await Promise.all(payload.map(handleSingleRequest));",
    errors
  );

  assert.match(errors.join("\n"), /size-limited and concurrency-bounded/);
  assert.match(errors.join("\n"), /must not dispatch the full client-controlled payload concurrently/);
});

test("MCP protocol architecture accepts bounded ordered batch dispatch", () => {
  const errors = [];

  checkMcpProtocolBatchBoundary(
    "apps/api/src/platform/mcp/platform_mcp_protocol.ts",
    [
      "const MAX_MCP_JSON_RPC_BATCH_SIZE = 100;",
      "const MAX_MCP_JSON_RPC_BATCH_CONCURRENCY = 8;",
      "if (payload.length > MAX_MCP_JSON_RPC_BATCH_SIZE) return;",
      "await handleBatchRequests(payload, context);",
      "for (let offset = 0; offset < payload.length; offset += MAX_MCP_JSON_RPC_BATCH_CONCURRENCY) {",
      "payload.slice(offset, offset + MAX_MCP_JSON_RPC_BATCH_CONCURRENCY);",
      "}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("route query architecture rejects an unbounded shared positive integer parser", () => {
  const errors = [];
  checkBoundedRouteQueryParameters(
    "apps/api/src/http/route_helpers.ts",
    "const parsed = Number(raw); return parsed;",
    errors
  );
  assert.match(errors.join("\n"), /positive integer query parameters must remain bounded/);
});

test("route query architecture accepts the shared positive integer ceiling", () => {
  const errors = [];
  checkBoundedRouteQueryParameters(
    "apps/api/src/http/route_helpers.ts",
    [
      "const DEFAULT_MAX_POSITIVE_INTEGER_QUERY_PARAM = 5_000;",
      "if (parsed > effectiveMaximum) throw new Error('must be at most');"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});
