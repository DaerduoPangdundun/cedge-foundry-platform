import assert from "node:assert/strict";
import test from "node:test";
import { checkRuntimeLifecycleObservabilityBoundary } from "./api_runtime_checks.mjs";

test("runtime lifecycle architecture accepts persisted cross-restart observability", () => {
  const errors = [];
  checkRuntimeLifecycleObservabilityBoundary("apps/api/src/server.ts", [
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
  ].join("\n"), errors);
  assert.deepEqual(errors, []);
});

test("runtime lifecycle architecture rejects diagnostics without request attribution", () => {
  const errors = [];
  checkRuntimeLifecycleObservabilityBoundary(
    "apps/api/src/server.ts",
    "PlatformRuntimeDiagnosticMonitor runtimeDiagnostics.start() runtimeDiagnostics.stop()",
    errors
  );
  assert(errors.some((error) => error.includes("PlatformRuntimeRequestDiagnostics")));
});

test("runtime request attribution architecture rejects query-unsafe or unbounded collectors", () => {
  const errors = [];
  checkRuntimeLifecycleObservabilityBoundary(
    "apps/api/src/core/runtime/platform_runtime_request_diagnostics.ts",
    "class PlatformRuntimeRequestDiagnostics {}",
    errors
  );
  assert(errors.some((error) => error.includes("query-safe, bounded, and completion-aware")));
});

test("runtime lifecycle architecture rejects diagnostics without admin governance", () => {
  const errors = [];
  checkRuntimeLifecycleObservabilityBoundary(
    "apps/api/src/routes/system.ts",
    [
      'url.pathname === "/api/runtime/lifecycle-events"',
      "PLATFORM_PERMISSION_PLATFORM_ADMIN",
      "runtime lifecycle history requires platform admin permission",
      "context.system.runtimeLifecycleEvents",
      'url.pathname === "/api/runtime/diagnostics"',
      'url.pathname === "/api/runtime/diagnostic-alerts"',
      'url.pathname === "/api/runtime/dependencies"',
      'url.pathname === "/api/runtime/dependency-alerts"'
    ].join("\n"),
    errors
  );
  assert(errors.some((error) => error.includes("live runtime diagnostics")));
});

test("runtime lifecycle architecture rejects an ungoverned or incomplete history route", () => {
  const errors = [];
  checkRuntimeLifecycleObservabilityBoundary(
    "apps/api/src/routes/system.ts",
    'url.pathname === "/api/runtime/lifecycle-events"',
    errors
  );
  assert(errors.some((error) => error.includes("administrator-only")));
});

test("runtime diagnostics UI requires visibility-aware single-flight polling", () => {
  const errors = [];
  checkRuntimeLifecycleObservabilityBoundary(
    "apps/foundry-web/src/features/control-panel/panels/RuntimeCapabilitiesPanel.tsx",
    [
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
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("runtime diagnostics UI rejects legacy interval polling", () => {
  const errors = [];
  checkRuntimeLifecycleObservabilityBoundary(
    "apps/foundry-web/src/features/control-panel/panels/RuntimeCapabilitiesPanel.tsx",
    "window.setInterval(() => refresh(), 15_000)",
    errors
  );
  assert(errors.some((error) => error.includes("must not use overlapping or background-blind interval polling")));
  assert(errors.some((error) => error.includes("useVisibilityAwarePolling")));
});
