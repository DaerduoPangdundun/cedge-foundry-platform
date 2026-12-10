import { randomUUID } from "node:crypto";
import type { PlatformAgentTraceEvent } from "#shared/agents";

export function nowIso(): string {
  return new Date().toISOString();
}

export function traceEvent(
  type: PlatformAgentTraceEvent["type"],
  title: string,
  patch: Omit<PlatformAgentTraceEvent, "id" | "type" | "createdAt" | "title"> = {}
): PlatformAgentTraceEvent {
  return { id: randomUUID(), type, createdAt: nowIso(), title, ...patch };
}
