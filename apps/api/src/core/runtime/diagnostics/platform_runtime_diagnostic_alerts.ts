import { randomUUID } from "node:crypto";
import { appendFile, mkdir, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type {
  PlatformRuntimeDiagnosticAlertAction,
  PlatformRuntimeDiagnosticAlertEvent,
  PlatformRuntimeDiagnosticAlertEventsResponse,
  PlatformRuntimeDiagnosticStatus
} from "#shared/runtime";
import { platformStoragePath } from "../../persistence/platform_storage.js";
import type { PlatformRuntimeDiagnosticStatusChange } from "./platform_runtime_diagnostics.js";
import {
  readPlatformRuntimeEventLines,
  serializePlatformRuntimeEvent,
  serializePlatformRuntimeEventHistory
} from "./platform_runtime_event_file.js";

const MAX_STORED_EVENTS = 1_000;
const MAX_LIST_LIMIT = 200;
const COMPACTION_THRESHOLD_BYTES = 1024 * 1024;

export function runtimeDiagnosticAlertAction(
  previousStatus: PlatformRuntimeDiagnosticStatus,
  status: PlatformRuntimeDiagnosticStatus
): PlatformRuntimeDiagnosticAlertAction {
  if (status === "healthy") return "resolved";
  if (previousStatus === "healthy") return "opened";
  if (previousStatus === "warning" && status === "critical") return "escalated";
  return "deescalated";
}

export class PlatformRuntimeDiagnosticAlertStore {
  private readonly path: string;
  private writeTail: Promise<void> = Promise.resolve();

  constructor(
    appRoot: string,
    private readonly runtimeInstanceId: string,
    private readonly now: () => Date = () => new Date(),
    private readonly processId: number = process.pid
  ) {
    this.path = platformStoragePath(appRoot, "runtime", "diagnostic-alert-events.jsonl");
  }

  async list(limit = 50): Promise<PlatformRuntimeDiagnosticAlertEventsResponse> {
    const boundedLimit = Math.min(MAX_LIST_LIMIT, Math.max(1, Math.trunc(limit)));
    const events = await this.readEvents();
    return {
      ok: true,
      kind: "platform_runtime_diagnostic_alert_events",
      generatedAt: this.now().toISOString(),
      currentRuntimeInstanceId: this.runtimeInstanceId,
      events: events.slice(-boundedLimit).reverse()
    };
  }

  record(change: PlatformRuntimeDiagnosticStatusChange): Promise<void> {
    const event: PlatformRuntimeDiagnosticAlertEvent = {
      eventId: randomUUID(),
      runtimeInstanceId: this.runtimeInstanceId,
      timestamp: this.now().toISOString(),
      processId: this.processId,
      action: runtimeDiagnosticAlertAction(change.previousStatus, change.status),
      previousStatus: change.previousStatus,
      status: change.status,
      issues: change.issues.map((issue) => ({ ...issue })),
      sample: { ...change.sample },
      ...(change.requestContext ? {
        requestContext: {
          activeRequests: change.requestContext.activeRequests.map((request) => ({ ...request })),
          recentHighCostRequests: change.requestContext.recentHighCostRequests.map((request) => ({ ...request }))
        }
      } : {})
    };
    const write = this.writeTail.then(async () => {
      await mkdir(dirname(this.path), { recursive: true });
      await appendFile(this.path, serializePlatformRuntimeEvent(event), "utf8");
      await this.compactIfNeeded();
    });
    this.writeTail = write.catch(() => undefined);
    return write;
  }

  private async compactIfNeeded(): Promise<void> {
    const info = await stat(this.path);
    if (info.size <= COMPACTION_THRESHOLD_BYTES) return;
    const events = await this.readEvents();
    await writeFile(
      this.path,
      serializePlatformRuntimeEventHistory(events, MAX_STORED_EVENTS),
      "utf8"
    );
  }

  private async readEvents(): Promise<PlatformRuntimeDiagnosticAlertEvent[]> {
    return (await readPlatformRuntimeEventLines(this.path))
      .flatMap((line) => {
        try {
          const event = JSON.parse(line) as PlatformRuntimeDiagnosticAlertEvent;
          return validAlertEvent(event) ? [event] : [];
        } catch {
          return [];
        }
      });
  }
}

function validAlertEvent(event: PlatformRuntimeDiagnosticAlertEvent): boolean {
  return Boolean(
    event &&
    typeof event.eventId === "string" &&
    typeof event.runtimeInstanceId === "string" &&
    typeof event.timestamp === "string" &&
    typeof event.processId === "number" &&
    ["opened", "escalated", "deescalated", "resolved"].includes(event.action) &&
    ["healthy", "warning", "critical"].includes(event.previousStatus) &&
    ["healthy", "warning", "critical"].includes(event.status) &&
    Array.isArray(event.issues) &&
    typeof event.sample === "object"
  );
}
