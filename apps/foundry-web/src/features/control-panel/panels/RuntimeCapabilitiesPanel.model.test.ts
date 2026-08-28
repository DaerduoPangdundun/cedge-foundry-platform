import { Intent } from "@blueprintjs/core";
import { describe, expect, it } from "vitest";
import type { PlatformRuntimeDependencyAlertEvent, PlatformRuntimeDiagnosticAlertEvent, PlatformRuntimeLifecycleEvent } from "../../../shared/types";
import { governedTaskStatusIntent, governedTaskWorkerDesiredStateIntent, governedTaskWorkerStatusIntent, runtimeDependencyAlertIntent, runtimeDependencyIntent, runtimeDependencyMonitorIntent, runtimeDiagnosticAlertIntent, runtimeDiagnosticIntent, runtimeLifecycleEventIntent } from "./RuntimeCapabilitiesPanel";

function lifecycleEvent(event: PlatformRuntimeLifecycleEvent["event"]): PlatformRuntimeLifecycleEvent {
  return {
    eventId: `event-${event}`,
    runtimeInstanceId: "runtime-instance",
    event,
    state: event === "failed" ? "failed" : event === "stopped" ? "stopped" : event === "starting" ? "starting" : event === "draining" ? "draining" : "ready",
    timestamp: "2026-07-15T12:00:00.000Z",
    processId: 42
  };
}

describe("RuntimeCapabilities lifecycle presentation", () => {
  it("distinguishes healthy transitions, active transitions, and failures", () => {
    expect(runtimeLifecycleEventIntent(lifecycleEvent("ready"))).toBe(Intent.SUCCESS);
    expect(runtimeLifecycleEventIntent(lifecycleEvent("recovered"))).toBe(Intent.SUCCESS);
    expect(runtimeLifecycleEventIntent(lifecycleEvent("draining"))).toBe(Intent.WARNING);
    expect(runtimeLifecycleEventIntent(lifecycleEvent("failed"))).toBe(Intent.DANGER);
  });

  it("maps live diagnostic severity to Blueprint intent", () => {
    expect(runtimeDiagnosticIntent("healthy")).toBe(Intent.SUCCESS);
    expect(runtimeDiagnosticIntent("warning")).toBe(Intent.WARNING);
    expect(runtimeDiagnosticIntent("critical")).toBe(Intent.DANGER);
  });

  it("distinguishes diagnostic alert recovery from active severity", () => {
    const event = {
      action: "opened",
      status: "warning"
    } as PlatformRuntimeDiagnosticAlertEvent;
    expect(runtimeDiagnosticAlertIntent(event)).toBe(Intent.WARNING);
    expect(runtimeDiagnosticAlertIntent({ ...event, action: "escalated", status: "critical" })).toBe(Intent.DANGER);
    expect(runtimeDiagnosticAlertIntent({ ...event, action: "resolved", status: "healthy" })).toBe(Intent.SUCCESS);
  });

  it("maps dependency health states to operational intents", () => {
    expect(runtimeDependencyIntent("ready")).toBe(Intent.SUCCESS);
    expect(runtimeDependencyIntent("degraded")).toBe(Intent.WARNING);
    expect(runtimeDependencyIntent("unavailable")).toBe(Intent.DANGER);
    expect(runtimeDependencyIntent("disabled")).toBe(Intent.NONE);
  });

  it("distinguishes active dependency outages from recovery", () => {
    const event = { action: "opened", status: "degraded" } as PlatformRuntimeDependencyAlertEvent;
    expect(runtimeDependencyAlertIntent(event)).toBe(Intent.WARNING);
    expect(runtimeDependencyAlertIntent({ ...event, status: "unavailable" })).toBe(Intent.DANGER);
    expect(runtimeDependencyAlertIntent({ ...event, action: "resolved", status: "ready" })).toBe(Intent.SUCCESS);
  });

  it("makes stale monitor data more severe than a transient sampling failure", () => {
    expect(runtimeDependencyMonitorIntent("starting")).toBe(Intent.WARNING);
    expect(runtimeDependencyMonitorIntent("healthy")).toBe(Intent.SUCCESS);
    expect(runtimeDependencyMonitorIntent("failing")).toBe(Intent.WARNING);
    expect(runtimeDependencyMonitorIntent("stale")).toBe(Intent.DANGER);
  });

  it("maps governed external task lifecycle states to operational intents", () => {
    expect(governedTaskStatusIntent("queued")).toBe(Intent.WARNING);
    expect(governedTaskStatusIntent("running")).toBe(Intent.PRIMARY);
    expect(governedTaskStatusIntent("succeeded")).toBe(Intent.SUCCESS);
    expect(governedTaskStatusIntent("failed")).toBe(Intent.DANGER);
    expect(governedTaskStatusIntent("cancelled")).toBe(Intent.DANGER);
  });

  it("shows offline governed task workers as an operational failure", () => {
    expect(governedTaskWorkerStatusIntent("online")).toBe(Intent.SUCCESS);
    expect(governedTaskWorkerStatusIntent("offline")).toBe(Intent.DANGER);
  });

  it("distinguishes active, draining, and disabled worker lifecycle intent", () => {
    expect(governedTaskWorkerDesiredStateIntent("active")).toBe(Intent.SUCCESS);
    expect(governedTaskWorkerDesiredStateIntent("draining")).toBe(Intent.WARNING);
    expect(governedTaskWorkerDesiredStateIntent("disabled")).toBe(Intent.DANGER);
  });
});
