import { randomUUID } from "node:crypto";
import { appendFile, mkdir, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type {
  PlatformRuntimeDependencyAlertAction,
  PlatformRuntimeDependencyAlertEvent,
  PlatformRuntimeDependencyAlertEventsResponse,
  PlatformRuntimeDependencyHealth,
  PlatformRuntimeDependencyStatus
} from "#shared/runtime";
import { platformStoragePath } from "../../persistence/platform_storage.js";
import {
  readPlatformRuntimeEventLines,
  serializePlatformRuntimeEvent,
  serializePlatformRuntimeEventHistory
} from "./platform_runtime_event_file.js";

const MAX_STORED_EVENTS = 1_000;
const MAX_LIST_LIMIT = 200;
const COMPACTION_THRESHOLD_BYTES = 1024 * 1024;

export interface PlatformRuntimeDependencyTransition {
  previousStatus: PlatformRuntimeDependencyStatus;
  dependency: PlatformRuntimeDependencyHealth;
}

function impaired(status: PlatformRuntimeDependencyStatus): boolean {
  return status === "degraded" || status === "unavailable";
}

export function runtimeDependencyAlertAction(
  previousStatus: PlatformRuntimeDependencyStatus,
  status: PlatformRuntimeDependencyStatus
): PlatformRuntimeDependencyAlertAction | undefined {
  if (previousStatus === status) return undefined;
  if (!impaired(previousStatus) && impaired(status)) return "opened";
  if (previousStatus === "degraded" && status === "unavailable") return "escalated";
  if (previousStatus === "unavailable" && status === "degraded") return "deescalated";
  if (impaired(previousStatus) && !impaired(status)) return "resolved";
  return undefined;
}

export class PlatformRuntimeDependencyAlertStore {
  private readonly path: string;
  private writeTail: Promise<void> = Promise.resolve();

  constructor(
    appRoot: string,
    private readonly runtimeInstanceId: string,
    private readonly now: () => Date = () => new Date(),
    private readonly processId: number = process.pid
  ) {
    this.path = platformStoragePath(appRoot, "runtime", "dependency-alert-events.jsonl");
  }

  async list(limit = 50): Promise<PlatformRuntimeDependencyAlertEventsResponse> {
    const boundedLimit = Math.min(MAX_LIST_LIMIT, Math.max(1, Math.trunc(limit)));
    const events = await this.readEvents();
    return {
      ok: true,
      kind: "platform_runtime_dependency_alert_events",
      generatedAt: this.now().toISOString(),
      currentRuntimeInstanceId: this.runtimeInstanceId,
      events: events.slice(-boundedLimit).reverse()
    };
  }

  async latestStatuses(): Promise<Map<string, PlatformRuntimeDependencyStatus>> {
    const statuses = new Map<string, PlatformRuntimeDependencyStatus>();
    for (const event of await this.readEvents()) statuses.set(event.dependencyId, event.status);
    return statuses;
  }

  record(transition: PlatformRuntimeDependencyTransition): Promise<void> {
    const action = runtimeDependencyAlertAction(transition.previousStatus, transition.dependency.status);
    if (!action) return Promise.resolve();
    const event: PlatformRuntimeDependencyAlertEvent = {
      eventId: randomUUID(),
      runtimeInstanceId: this.runtimeInstanceId,
      timestamp: this.now().toISOString(),
      processId: this.processId,
      action,
      dependencyId: transition.dependency.id,
      dependencyKind: transition.dependency.kind,
      required: transition.dependency.required,
      previousStatus: transition.previousStatus,
      status: transition.dependency.status,
      ...(transition.dependency.reason ? { reason: transition.dependency.reason } : {}),
      latencyMs: transition.dependency.latencyMs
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
    await writeFile(
      this.path,
      serializePlatformRuntimeEventHistory(await this.readEvents(), MAX_STORED_EVENTS),
      "utf8"
    );
  }

  private async readEvents(): Promise<PlatformRuntimeDependencyAlertEvent[]> {
    return (await readPlatformRuntimeEventLines(this.path))
      .flatMap((line) => {
        try {
          const event = JSON.parse(line) as PlatformRuntimeDependencyAlertEvent;
          return validDependencyAlertEvent(event) ? [event] : [];
        } catch {
          return [];
        }
      });
  }
}

function validDependencyAlertEvent(event: PlatformRuntimeDependencyAlertEvent): boolean {
  return Boolean(
    event &&
    typeof event.eventId === "string" &&
    typeof event.runtimeInstanceId === "string" &&
    typeof event.timestamp === "string" &&
    typeof event.processId === "number" &&
    typeof event.dependencyId === "string" &&
    ["opened", "escalated", "deescalated", "resolved"].includes(event.action) &&
    ["ready", "degraded", "unavailable", "disabled"].includes(event.previousStatus) &&
    ["ready", "degraded", "unavailable", "disabled"].includes(event.status)
  );
}
