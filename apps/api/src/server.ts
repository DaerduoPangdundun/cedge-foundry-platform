import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadDotEnv } from "#agent";
import { createPlatformApiRouter } from "./http/api_router.js";
import { createApp } from "./http/app.js";
import { createPlatformAuthService } from "./platform/identity/platform_auth.js";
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
} from "./core/runtime/platform_runtime_plugins.js";
import {
  applyRuntimeEnvAliases,
  platformApiHost,
  platformApiPort,
} from "./core/runtime/runtime_env.js";
import {
  startPlatformRuntimeSchedulersIfEnabled,
  stopPlatformRuntimeSchedulers
} from "./core/runtime/platform_runtime_scheduler_lifecycle.js";
import {
  PlatformRuntimeLifecycle,
  platformShutdownTimeoutMs,
  runPlatformRuntimeShutdown
} from "./core/runtime/platform_runtime_shutdown.js";
import {
  handlePlatformRuntimeControlRequest,
  platformRuntimeControlToken
} from "./core/runtime/platform_runtime_control.js";
import {
  PlatformRuntimeLifecycleEventStore,
  previousRuntimeWasUnclean,
  type PlatformRuntimeLifecycleEventInput
} from "./core/runtime/platform_runtime_lifecycle_events.js";
import {
  PlatformRuntimeDiagnosticMonitor,
  platformRuntimeDiagnosticMonitorOptionsFromEnv
} from "./core/runtime/platform_runtime_diagnostics.js";
import { PlatformRuntimeDiagnosticAlertStore } from "./core/runtime/platform_runtime_diagnostic_alerts.js";
import { PlatformRuntimeRequestDiagnostics } from "./core/runtime/platform_runtime_request_diagnostics.js";
import {
  PlatformRuntimeDependencyHealthService,
  platformRuntimeDependencyTimeoutMs
} from "./core/runtime/platform_runtime_dependency_health.js";
import { PlatformRuntimeDependencyAlertStore } from "./core/runtime/platform_runtime_dependency_alerts.js";
import {
  PlatformRuntimeDependencyMonitor,
  platformRuntimeDependencyMonitorIntervalMs
} from "./core/runtime/platform_runtime_dependency_monitor.js";
import { createStaticAssetHandlers } from "./http/static_assets.js";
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
const { serveStatic, serveMicroportStatic, serveWeichaiStatic } = createStaticAssetHandlers({
  webDist: resolve(APP_ROOT, "apps/foundry-web/dist"),
  microportDist: resolve(APP_ROOT, "apps/wcligin_for_microport/dist"),
  weichaiDist: resolve(APP_ROOT, "apps/wcligin_for_weichai/dist")
});

let runtime: Awaited<ReturnType<typeof createPlatformRuntime>>;
let app: Awaited<ReturnType<typeof createApp>> | undefined;
let notepadCollaboration: PlatformNotepadCollaborationRuntime | undefined;
let dataConnectionAgentProxyServer: DataConnectionAgentProxyWebSocketServer | undefined;
let runtimeDependencyMonitor: PlatformRuntimeDependencyMonitor | undefined;
let shuttingDown = false;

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

async function main(): Promise<void> {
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
  runtime = await createPlatformRuntime(APP_ROOT);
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
  const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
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
    ...(notepadCollaboration ? { notepadCollaboration } : {})
  });
  app = await createApp({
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
    serveStatic,
    serveMicroportStatic,
    serveWeichaiStatic
  });
  dataConnectionAgentProxyServer = attachDataConnectionAgentProxyWebSocketServer(
    app.server,
    platformDataConnectionAgentProxyHub
  );
  registerShutdownHandlers();
  try {
    await notepadCollaboration?.start(app.server);
    await app.listen({ port: PORT, host: HOST });
  } catch (error) {
    await notepadCollaboration?.stop().catch(() => undefined);
    throw error;
  }
  startPlatformRuntimeSchedulersIfEnabled(runtime);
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
  await recordLifecycleEvent({ event: "draining", state: "draining", runtimeId: runtime.id, signal });
  stopPlatformRuntimeSchedulers(runtime);
  const result = await runPlatformRuntimeShutdown({
    signal,
    timeoutMs: SHUTDOWN_TIMEOUT_MS,
    steps: [{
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

try {
  await main();
} catch (error) {
  await recordLifecycleEvent({
    event: "failed",
    state: "failed",
    details: { error: error instanceof Error ? error.message : String(error) }
  });
  throw error;
}
