import { configurePlatformBuiltInContent, type PlatformBuiltInContent } from "./core/runtime/platform_builtin_content.js";
import {ActionPrincipalIneligibleError} from "./actions/validation/action_principal_assignment_service.js";
// CEDGE-RL-PROVENANCE: FP-API-7F3C91A2 | Powered by Cedge Research Lab.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadDotEnv } from "#agent";
import { createPlatformApiRouter } from "./http/api_router.js";
import { createApp } from "./http/app.js";
import { createPlatformAuthService, type PlatformAuthService } from "./platform/identity/platform_auth.js";
import type { PlatformAuthServiceOptions } from "./platform/identity/service/platform_auth_service.js";
import type { ApiRouteHandler } from "./http/platform_route_types.js";
import type { PlatformOpenApiExtension } from "./http/platform_openapi.js";
import type { PlatformSignedHttpCallback } from "./http/signed_http_callbacks.js";
import type { PlatformRuntime, PlatformRuntimeCompositionOptions } from "./core/runtime/platform_runtime_core.js";
import { WriteOutboxScheduler, writeOutboxScopes } from "./actions/execution/write_outbox_scheduler.js";
import { createAutomaticIntakeWorker } from "./actions/execution/automatic_intake_worker.js";
import { createProjectActionAutomationRunner } from "./actions/execution/project_action_automation_runner.js";
import { actionRegistryForScopeWithOverlays } from "./actions/registry/service.js";
import { requireGovernedActionExecutionAccess } from "./routes/governed-write/governed_write_route_common.js";
import { currentGovernedWriteExecutionPrincipal } from "./routes/governed-write/governed_write_outbox_routes.js";
import { createActionAttachmentObjectAccessResolver } from "./actions/attachments/action_attachment_object_access_resolver.js";
import {
  createPlatformRuntime,
  listPlatformRuntimePresets
} from "./core/runtime/runtime.js";
import {
  getPlatformPluginRegistryStatus,
  loadPlatformPluginRegistrySnapshot,
  listPlatformPluginDescriptors,
  listPlatformPlugins
} from "./core/runtime/plugins/platform_runtime_plugins.js";
import {
  applyRuntimeEnvAliases,
  platformApiHost,
  platformApiPort,
} from "./core/runtime/runtime_env.js";
import {
  startPlatformRuntimeSchedulersIfEnabled,
  stopPlatformRuntimeSchedulers
} from "./core/runtime/lifecycle/platform_runtime_scheduler_lifecycle.js";
import {
  PlatformRuntimeLifecycle,
  platformShutdownTimeoutMs,
  runPlatformRuntimeShutdown
} from "./core/runtime/lifecycle/platform_runtime_shutdown.js";
import {
  handlePlatformRuntimeControlRequest,
  platformRuntimeControlToken
} from "./core/runtime/lifecycle/platform_runtime_control.js";
import {
  PlatformRuntimeLifecycleEventStore,
  previousRuntimeWasUnclean,
  type PlatformRuntimeLifecycleEventInput
} from "./core/runtime/diagnostics/platform_runtime_lifecycle_events.js";
import {
  PlatformRuntimeDiagnosticMonitor,
  platformRuntimeDiagnosticMonitorOptionsFromEnv
} from "./core/runtime/diagnostics/platform_runtime_diagnostics.js";
import { PlatformRuntimeDiagnosticAlertStore } from "./core/runtime/diagnostics/platform_runtime_diagnostic_alerts.js";
import { PlatformRuntimeRequestDiagnostics } from "./core/runtime/diagnostics/platform_runtime_request_diagnostics.js";
import {
  PlatformRuntimeDependencyHealthService,
  platformRuntimeDependencyTimeoutMs
} from "./core/runtime/diagnostics/platform_runtime_dependency_health.js";
import { PlatformRuntimeDependencyAlertStore } from "./core/runtime/diagnostics/platform_runtime_dependency_alerts.js";
import {
  PlatformRuntimeDependencyMonitor,
  platformRuntimeDependencyMonitorIntervalMs
} from "./core/runtime/diagnostics/platform_runtime_dependency_monitor.js";
import { createStaticAssetHandler, type PlatformStaticAssetMount } from "./http/static_assets.js";
import { runtimeCapabilityService } from "./core/runtime/runtime_capabilities.js";
import {
  createPlatformNotepadCollaborationRuntime,
  platformNotepadCollaborationEnabled,
  type PlatformNotepadCollaborationRuntime
} from "./notepad/collaboration/platform_notepad_collaboration_runtime.js";
import { platformDataConnectionAgentProxyHub } from "./data_connection/egress/agent_proxy_hub.js";
import { platformMapRuntimeDependencyProbe } from "./platform/maps/platform_map_runtime.js";
import {
  attachDataConnectionAgentProxyWebSocketServer,
  type DataConnectionAgentProxyWebSocketServer
} from "./data_connection/egress/agent_proxy_websocket_server.js";

interface PlatformServerBackgroundWork {
  id: string;
  stop(): Promise<void>;
}

export interface PlatformServerExtension {
  authOptions?: Pick<PlatformAuthServiceOptions, "isPublicExtensionRoute" | "onRegistrationTransaction" | "permissionContributions">;
  signedCallbacks?: readonly PlatformSignedHttpCallback[];
  staticMounts?: readonly PlatformStaticAssetMount[];
  openApiExtension?: PlatformOpenApiExtension;
  accountUsageReadPermissions?: readonly string[];
  createAuthExtension?(auth: PlatformAuthService): ApiRouteHandler;
  startBackgroundWork?(): PlatformServerBackgroundWork | undefined;
}

export type PlatformServerExtensionFactory = (context: { appRoot: string; runtime: PlatformRuntime }) => PlatformServerExtension;

const APP_ROOT = resolveAppRoot();
process.env.PLATFORM_APP_ROOT ??= APP_ROOT;
loadDotEnv(join(APP_ROOT, ".env"));
applyRuntimeEnvAliases();

const PORT = platformApiPort();
const HOST = platformApiHost();
const API_RATE_LIMIT_MAX_REQUESTS = positiveIntegerEnv("PLATFORM_API_RATE_LIMIT_MAX_REQUESTS", 2400);
const API_RATE_LIMIT_WINDOW_MS = positiveIntegerEnv("PLATFORM_API_RATE_LIMIT_WINDOW_MS", 60000);
const SHUTDOWN_TIMEOUT_MS = platformShutdownTimeoutMs();
const runtimeLifecycle = new PlatformRuntimeLifecycle(SHUTDOWN_TIMEOUT_MS);
const runtimeLifecycleEvents = new PlatformRuntimeLifecycleEventStore(APP_ROOT);
const runtimeRequestDiagnostics = new PlatformRuntimeRequestDiagnostics();
const runtimeDiagnosticAlerts = new PlatformRuntimeDiagnosticAlertStore(
  APP_ROOT,
  runtimeLifecycleEvents.runtimeInstanceId
);
const runtimeDependencyAlerts = new PlatformRuntimeDependencyAlertStore(
  APP_ROOT,
  runtimeLifecycleEvents.runtimeInstanceId
);
const runtimeDiagnostics = new PlatformRuntimeDiagnosticMonitor({
  ...platformRuntimeDiagnosticMonitorOptionsFromEnv(),
  onStatusChange: (change) => runtimeDiagnosticAlerts.record({
    ...change,
    requestContext: runtimeRequestDiagnostics.snapshot()
  })
});
let runtime: Awaited<ReturnType<typeof createPlatformRuntime>>;
let app: Awaited<ReturnType<typeof createApp>> | undefined;
let notepadCollaboration: PlatformNotepadCollaborationRuntime | undefined;
let dataConnectionAgentProxyServer: DataConnectionAgentProxyWebSocketServer | undefined;
let runtimeDependencyMonitor: PlatformRuntimeDependencyMonitor | undefined;
let shuttingDown = false;
let writeOutboxScheduler: WriteOutboxScheduler | undefined;
let extensionBackgroundWork: PlatformServerBackgroundWork | undefined;

function resolveAppRoot(): string {
  const configuredRoot = process.env.PLATFORM_APP_ROOT;
  if (configuredRoot) return resolve(configuredRoot);
  let current = resolve(process.cwd());
  while (true) {
    if (
      existsSync(join(current, "apps", "api", "package.json")) &&
      existsSync(join(current, "packages", "shared", "package.json"))
    ) {
      return current;
    }
    const parent = resolve(current, "..");
    if (parent === current) return resolve(process.cwd());
    current = parent;
  }
}

function positiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

async function main(createExtension?: PlatformServerExtensionFactory, runtimeOptions?: PlatformRuntimeCompositionOptions): Promise<void> {
  const previousEvent = await runtimeLifecycleEvents.latest().catch(() => undefined);
  await recordLifecycleEvent({
    event: "starting",
    state: "starting",
    ...(previousEvent ? {
      details: {
        previousRuntimeInstanceId: previousEvent.runtimeInstanceId,
        previousEvent: previousEvent.event,
        previousEventAt: previousEvent.timestamp
      }
    } : {})
  });
  runtime = await createPlatformRuntime(APP_ROOT, undefined, runtimeOptions);
  const extension = createExtension?.({ appRoot: APP_ROOT, runtime });
  const runtimeDependencyHealth = new PlatformRuntimeDependencyHealthService(runtime.services, {
    timeoutMs: platformRuntimeDependencyTimeoutMs(),
    additionalProbes: [platformMapRuntimeDependencyProbe()]
  });
  runtimeDependencyMonitor = new PlatformRuntimeDependencyMonitor(runtimeDependencyHealth, {
    intervalMs: platformRuntimeDependencyMonitorIntervalMs(),
    initialStatuses: await runtimeDependencyAlerts.latestStatuses(),
    onTransition: (transition) => runtimeDependencyAlerts.record(transition)
  });
  const system = runtimeCapabilityService(runtime, "core.system", "system");
  if (system) {
    system.runtimeLifecycleEvents = (limit) => runtimeLifecycleEvents.list(limit);
    system.runtimeDiagnostics = (limit) => ({
      ...runtimeDiagnostics.snapshot(limit),
      requestContext: runtimeRequestDiagnostics.snapshot()
    });
    system.runtimeDiagnosticAlerts = (limit) => runtimeDiagnosticAlerts.list(limit);
    system.runtimeDependencyHealth = () => runtimeDependencyMonitor?.current() ?? runtimeDependencyHealth.inspect();
    system.runtimeDependencyMonitorStatus = () => runtimeDependencyMonitor?.status() ?? {
      ok: true,
      kind: "platform_runtime_dependency_monitor_status",
      generatedAt: new Date().toISOString(),
      status: "starting",
      intervalMs: platformRuntimeDependencyMonitorIntervalMs(),
      staleAfterMs: platformRuntimeDependencyMonitorIntervalMs() * 3,
      consecutiveFailures: 0
    };
    system.runtimeDependencyAlerts = (limit) => runtimeDependencyAlerts.list(limit);
  }
  const auth = createPlatformAuthService(APP_ROOT, {}, runtime.services.persistence, {
    ...extension?.authOptions,
    signedCallbacks: extension?.signedCallbacks,
    rateLimits: runtime.services.rateLimits,
    objectSecurityReferenceUsage: (request, tenant) => {
      const foundryConfig = runtime.services.foundryConfig?.forTenant(tenant);
      if (!foundryConfig?.objectSecurityReferenceUsage) {
        throw new Error("tenant-scoped object security reference usage is unavailable");
      }
      return foundryConfig.objectSecurityReferenceUsage(request);
    },
    grantApprovals: (tenant) => {
      const controlPanel = runtime.services.controlPanel;
      if (!controlPanel) throw new Error("tenant-scoped authentication approval service is unavailable");
      return controlPanel.forTenant(tenant);
    }
  });
  await auth.ready();
  runtime.services.tools?.attachIdentityResolver?.(()=>auth);
  const workflowApiHost = HOST === "0.0.0.0" ? "127.0.0.1" : HOST === "::" ? "[::1]" : HOST.includes(":") && !HOST.startsWith("[") ? `[${HOST}]` : HOST;
  runtime.services.workflowExecution?.attach(auth, `http://${workflowApiHost}:${PORT}`);

  const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
  runtime.services.actionPrincipals?.attachAuthorizer(async (actorId, recipientId, scope, config) => {
    if (!auth.resolveHumanObjectSecurityPrincipal || !auth.resolveObjectSecurityPrincipal) throw new Error("Current human identity resolution is unavailable");
    const actor = await auth.resolveObjectSecurityPrincipal(actorId, scope);
    if (!actor?.permissions?.includes(config.assignerPermission)) throw new ActionPrincipalIneligibleError("Assignment permission is required");
    const recipient = await auth.resolveHumanObjectSecurityPrincipal(recipientId, scope);
    if (!recipient || config.requiredGroupIds.some(group => !recipient.groups?.includes(group))) throw new ActionPrincipalIneligibleError("Recipient is not an eligible active human operator");
    try {
      const current = await currentGovernedWriteExecutionPrincipal({auth, projects, executions: runtime.services.writeExecutions!, proposals: runtime.services.writeProposals!}, recipientId, scope);
      if (!current) throw new ActionPrincipalIneligibleError("Recipient project access is unavailable");
      return current;
    } catch (error) {
      if (error && typeof error === "object" && "status" in error && (error.status === 403 || error.status === 404)) throw new ActionPrincipalIneligibleError("Recipient lacks project write access");
      throw error;
    }
  });
  const outboxScopes = writeOutboxScopes(process.env.FOUNDRY_WRITE_OUTBOX_SCOPES_JSON);
  if (outboxScopes.length) {
    const executions = runtime.services.writeExecutions;
    const proposals = runtime.services.writeProposals;
    if (!executions || !proposals || !auth.resolveObjectSecurityPrincipal) throw new Error("Configured write outbox scheduler requires execution, proposal and identity services");
    const actions = runtime.services.actions;
    const dryRuns = runtime.services.writeDryRuns;
    const foundryConfig = runtime.services.foundryConfig;
    if (!actions || !dryRuns || !foundryConfig) throw new Error("Configured automatic intake requires published actions and dry-run services");
    const readActions = async (scope: typeof outboxScopes[number]) => (await actionRegistryForScopeWithOverlays(
      { actions, foundryConfig: foundryConfig.forTenant({ organizationId: scope.organizationId, spaceId: scope.spaceId }) },
      { projectId: scope.projectId, scope: "project" }
    )).registry.actionTypes;
    const intakeWorker = createAutomaticIntakeWorker({
      proposals, executions, dryRuns,
      hasCandidates: scope => proposals.hasPendingIntakeCandidates?.(scope) ?? Promise.resolve(true),
      actions: readActions,
      authorize: async (principalId, actionTypeId, scope) => {
        const principal = await currentGovernedWriteExecutionPrincipal({ auth, projects, executions, proposals }, principalId, scope);
        if (!principal) return null;
        await requireGovernedActionExecutionAccess({
          projectId: scope.projectId, actionTypeId, principal,
          persistence: runtime.services.persistence, tenant: scope,
        });
        return principal;
      },
      onError: (error, proposalId) => console.error("Foundry automatic intake failed", proposalId, error),
    });
    const objects = runtime.services.objects;
    const runProjectAutomations = createProjectActionAutomationRunner({
      enabledScopes: outboxScopes, readActions, proposals, agents: runtime.services.agents,
      followupSource: objects && projects ? { objects, projects } : undefined,
      persistence: runtime.services.persistence,
      namespace: process.env.PLATFORM_PRESET_ID ?? "foundry-platform",
      resolvePrincipal: (id, scope) => auth.resolveObjectSecurityPrincipal!(id, scope),
      authorizeFollowup: async workflow => {
        const scope = { organizationId: workflow.organizationId, spaceId: workflow.spaceId, projectId: workflow.operationsProjectId };
        const principal = await currentGovernedWriteExecutionPrincipal({auth,projects,executions,proposals}, workflow.operationsPrincipalId, scope);
        if (!principal) return null;
        await requireGovernedActionExecutionAccess({ projectId: scope.projectId, actionTypeId: workflow.createActionTypeId,
          principal, persistence: runtime.services.persistence, tenant: scope });
        return principal;
      },
      onError: (error, context) => console.error("Foundry project intake automation failed", context, error)
    });
    writeOutboxScheduler = new WriteOutboxScheduler(executions, outboxScopes,
      (principalId, scope) => currentGovernedWriteExecutionPrincipal({ auth, projects, executions, proposals }, principalId, scope),
      (error, context) => console.error("Foundry governed write scheduler failed", context, error), 5000, async (scope, signal) => {
        try { await intakeWorker(scope, signal); }
        finally { await runProjectAutomations(scope, signal); }
      });
  }
  const agents = runtime.services.agents;
  if (runtime.services.agentJobScheduler) {
    if (!agents?.attachObjectSecurityPrincipalResolver || !auth.resolveObjectSecurityPrincipal) {
      throw new Error("agent background authorization refresh is unavailable");
    }
    agents.attachObjectSecurityPrincipalResolver((actor, tenant) =>
      auth.resolveObjectSecurityPrincipal!(actor, tenant)
    );
  }
  if (runtime.services.notepadAiJobScheduler) {
    if (!runtime.services.notepadAiJobScheduler.attachObjectSecurityPrincipalResolver
      || !auth.resolveObjectSecurityPrincipal) {
      throw new Error("Notepad AI background authorization refresh is unavailable");
    }
    runtime.services.notepadAiJobScheduler.attachObjectSecurityPrincipalResolver((actor, tenant) =>
      auth.resolveObjectSecurityPrincipal!(actor, tenant)
    );
  }
  if (runtime.services.materializationWorkerScheduler) {
    if (!runtime.services.materializationWorkerScheduler.attachObjectSecurityPrincipalResolver
      || !auth.resolveObjectSecurityPrincipal) {
      throw new Error("materialization background authorization refresh is unavailable");
    }
    runtime.services.materializationWorkerScheduler.attachObjectSecurityPrincipalResolver((actor, tenant) =>
      auth.resolveObjectSecurityPrincipal!(actor, tenant)
    );
  }
  if (runtime.services.actionAttachmentCleanupScheduler) {
    if (!auth.resolveObjectSecurityPrincipal || !projects) {
      throw new Error("action attachment background authorization refresh is unavailable");
    }
    runtime.services.actionAttachmentCleanupScheduler.attachObjectAccessResolver(
      createActionAttachmentObjectAccessResolver({
        resolvePrincipal: (principalId, tenant) =>
          auth.resolveObjectSecurityPrincipal!(principalId, tenant),
        projects
      })
    );
  }
  if (runtime.services.foundryConfig?.attachObjectSecurityReferenceValidator) {
    if (!auth.validateObjectSecurityReferencesForTenant) {
      throw new Error("authoritative object security reference validation is unavailable");
    }
    runtime.services.foundryConfig.attachObjectSecurityReferenceValidator(
      (request, tenant) => auth.validateObjectSecurityReferencesForTenant!(request, tenant)
    );
  }
  if (platformNotepadCollaborationEnabled() && projects) {
    notepadCollaboration = createPlatformNotepadCollaborationRuntime({
      appRoot: APP_ROOT,
      projects,
      persistence: runtime.services.persistence
    });
  }
  const handlePlatformApi = createPlatformApiRouter({
    appRoot: APP_ROOT,
    runtime,
    presets: listPlatformRuntimePresets(),
    plugins: listPlatformPlugins(),
    pluginDescriptors: listPlatformPluginDescriptors(),
    pluginRegistry: getPlatformPluginRegistryStatus(),
    pluginRegistrySnapshot: () => loadPlatformPluginRegistrySnapshot(APP_ROOT),
    auth,
    authExtension: extension?.createAuthExtension?.(auth),
    accountUsageReadPermissions: extension?.accountUsageReadPermissions,
    openApiExtension: extension?.openApiExtension,
    ...(notepadCollaboration ? { notepadCollaboration } : {})
  });
  app = await createApp({
    signedCallbacks: extension?.signedCallbacks,
    handleApi: async (request, response, url) => {
      const requestDiagnostic = runtimeRequestDiagnostics.begin(request.method ?? "GET", url.pathname);
      try {
        const handled = await handlePlatformRuntimeControlRequest(request, response, url, {
          token: platformRuntimeControlToken(),
          requestShutdown: () => { void shutdown("RUNTIME_CONTROL"); }
        });
        if (!handled) await handlePlatformApi(request, response, url);
      } finally {
        requestDiagnostic.end(response.statusCode);
      }
    },
    readiness: () => runtimeLifecycle.readiness(),
    rateLimit: {
      maxRequests: API_RATE_LIMIT_MAX_REQUESTS,
      onRejected: (event) => {
        runtimeRequestDiagnostics.recordRejected(event.method, event.pathname);
      },
      service: runtime.services.rateLimits,
      windowMs: API_RATE_LIMIT_WINDOW_MS
    },
    serveStatic: createStaticAssetHandler({
      webDist: resolve(APP_ROOT, "apps/foundry-web/dist"),
      mounts: extension?.staticMounts
    })
  });
  dataConnectionAgentProxyServer = attachDataConnectionAgentProxyWebSocketServer(
    app.server,
    platformDataConnectionAgentProxyHub
  );
  registerShutdownHandlers();
  try {
    await notepadCollaboration?.start(app.server);
    if (shuttingDown) return;
    await app.listen({ port: PORT, host: HOST });
  } catch (error) {
    if (shuttingDown) return;
    await notepadCollaboration?.stop().catch(() => undefined);
    throw error;
  }
  if (shuttingDown) return;
  startPlatformRuntimeSchedulersIfEnabled(runtime);
  extensionBackgroundWork = extension?.startBackgroundWork?.();
  writeOutboxScheduler?.start();
  runtime.services.workflowExecution?.start();
  await runtimeDependencyMonitor.start();
  runtimeLifecycle.markReady();
  runtimeDiagnostics.start();
  await recordLifecycleEvent({ event: "ready", state: "ready", runtimeId: runtime.id });
  if (previousRuntimeWasUnclean(previousEvent)) {
    await recordLifecycleEvent({
      event: "recovered",
      state: "ready",
      runtimeId: runtime.id,
      details: {
        previousRuntimeInstanceId: previousEvent.runtimeInstanceId,
        previousEvent: previousEvent.event,
        previousEventAt: previousEvent.timestamp
      }
    });
  }
  console.log(`Foundry runtime app listening on http://${HOST}:${PORT}`);
  console.log(`Runtime: ${runtime.title} (${runtime.id})`);
  if (notepadCollaboration?.isStarted()) {
    console.log(
      `Notepad collaboration: self-hosted Hocuspocus/Yjs runtime active (${notepadCollaboration.storageBackend()} store, ${notepadCollaboration.fanoutBackend()} fan-out)`
    );
  }
  if (runtime.dataLabel) {
    console.log(`Data: ${runtime.dataLabel}`);
  }
}

function registerShutdownHandlers(): void {
  // Preserve Node's default fail-fast semantics while making the reason
  // observable: without these handlers a rejected promise or thrown error
  // kills the process with no structured diagnostic output.
  process.on("unhandledRejection", (reason) => {
    console.error("Unhandled promise rejection; terminating runtime.", reason);
    process.exit(1);
  });
  process.on("uncaughtException", (error) => {
    console.error("Uncaught exception; terminating runtime.", error);
    process.exit(1);
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      void shutdown(signal).catch((error) => {
        console.error(`Runtime shutdown after ${signal} failed.`, error);
        process.exit(1);
      });
    });
  }
}

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  runtimeLifecycle.beginDraining(signal);
  const writeOutboxClose = writeOutboxScheduler?.stop();
  const materializationWorkerClose = runtime.services.materializationWorkerScheduler?.close();
  const projectionSchedulerClose = runtime.services.projectionScheduler?.close?.();
  const backgroundWork = extensionBackgroundWork;
  const extensionClose = backgroundWork ? Promise.resolve().then(() => backgroundWork.stop()) : undefined;
  // The shutdown plan observes these promises within the shared grace period.
  void writeOutboxClose?.catch(() => undefined);
  void materializationWorkerClose?.catch(() => undefined);
  void projectionSchedulerClose?.catch(() => undefined);
  void extensionClose?.catch(() => undefined);
  stopPlatformRuntimeSchedulers(runtime);
  await recordLifecycleEvent({ event: "draining", state: "draining", runtimeId: runtime.id, signal });
  const result = await runPlatformRuntimeShutdown({
    signal,
    timeoutMs: SHUTDOWN_TIMEOUT_MS,
    steps: [{
      id: "native-application-jobs",
      run: async () => { await runtime.services.nativeApplicationJobScheduler?.close(); }
    }, {
      id: "pipeline-build-worker",
      run: async () => { await runtime.services.pipelineBuildWorkerScheduler?.close(); }
    }, {
      id: "workflow-execution",
      run: async () => { await runtime.services.workflowExecution?.stop(); }
    }, {
      id: "write-outbox",
      run: () => writeOutboxClose
    }, ...(backgroundWork ? [{ id: backgroundWork.id, run: () => extensionClose }] : []), {
      id: "materialization-worker",
      run: () => materializationWorkerClose
    }, {
      // Active projections can still be using the Data Connection agent proxy.
      id: "projection-scheduler",
      run: () => projectionSchedulerClose
    }, {
      id: "ingress",
      run: async () => {
        const outcomes = await Promise.allSettled([
          app?.close() ?? Promise.resolve(),
          notepadCollaboration?.stop() ?? Promise.resolve(),
          dataConnectionAgentProxyServer?.close() ?? Promise.resolve(),
          Promise.resolve().then(() => platformDataConnectionAgentProxyHub.close())
        ]);
        const failures = outcomes
          .filter((outcome): outcome is PromiseRejectedResult => outcome.status === "rejected")
          .map((outcome) => outcome.reason);
        if (failures.length) throw new AggregateError(failures, "one or more runtime ingress services failed to close");
      }
    }, {
      id: "runtime-dependency-monitor",
      run: async () => runtimeDependencyMonitor?.stop()
    }, {
      id: "runtime-diagnostics",
      run: async () => runtimeDiagnostics.stop()
    }, {
      id: "redis",
      run: () => runtime.services.redis?.close()
    }, {
      id: "persistence",
      run: () => runtime.services.persistence?.close?.()
    }]
  });
  runtimeLifecycle.complete(result);
  await recordLifecycleEvent({
    event: result.ok ? "stopped" : "failed",
    state: result.ok ? "stopped" : "failed",
    runtimeId: runtime.id,
    signal,
    shutdownStatus: result.status,
    durationMs: result.durationMs,
    shutdownSteps: result.steps
  });
  console.log(JSON.stringify(result));
  console.log(`Foundry runtime app stopped after ${signal} with status ${result.status}.`);
  process.exit(result.ok ? 0 : 1);
}

async function recordLifecycleEvent(input: PlatformRuntimeLifecycleEventInput): Promise<void> {
  try {
    await runtimeLifecycleEvents.record(input);
  } catch (error) {
    console.error("Failed to persist runtime lifecycle event:", error);
  }
}

export async function startPlatformServer(
  createExtension?: PlatformServerExtensionFactory,
  runtimeOptions?: PlatformRuntimeCompositionOptions,
  createBuiltInContent?: (appRoot: string) => PlatformBuiltInContent
): Promise<void> {
  try {
    configurePlatformBuiltInContent(createBuiltInContent?.(APP_ROOT) ?? {});
    await main(createExtension, runtimeOptions);
  } catch (error) {
    await recordLifecycleEvent({
      event: "failed",
      state: "failed",
      details: { error: error instanceof Error ? error.message : String(error) }
    });
    throw error;
  }
}
