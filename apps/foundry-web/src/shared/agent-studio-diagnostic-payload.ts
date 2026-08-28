import type {
  PlatformAgentResumeRecoveryAction,
  PlatformAgentResumeRecoveryReason,
  PlatformAgentResumeSafety
} from "#shared/agents";
import type {
  AgentStudioDiagnosticFocus,
  AgentStudioDiagnosticProgressActionExecutionPreflight,
  AgentStudioDiagnosticProgressActionPlan,
  AgentStudioDiagnosticProgressActionRunnerAuditPlan,
  AgentStudioDiagnosticProgressActionRunnerResultFollowUp,
  AgentStudioDiagnosticProgressActionRunnerResultOutcome,
  AgentStudioDiagnosticProgressViewAction
} from "./agent-studio-diagnostic-focus";

export function recordPayload(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export function parseJsonRecord(value: string): Record<string, unknown> | null {
  try {
    return recordPayload(JSON.parse(value));
  } catch {
    return null;
  }
}

export function strictStringPayloadValue(record: Record<string, unknown> | null, key: string): string | undefined {
  if (!record) return undefined;
  const value = record[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function textPayloadValue(record: Record<string, unknown> | null, ...keys: string[]): string | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" || typeof value === "boolean") return String(value);
  }
  return undefined;
}

export function booleanPayloadValue(record: Record<string, unknown> | null, key: string): boolean | undefined {
  if (!record) return undefined;
  const value = record[key];
  return typeof value === "boolean" ? value : undefined;
}

export function numberPayloadValue(record: Record<string, unknown> | null, key: string): number | undefined {
  if (!record) return undefined;
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function stringArrayPayload(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function isDiagnosticFocusMode(value: unknown): value is AgentStudioDiagnosticFocus["mode"] {
  return value === "job" || value === "progress" || value === "detail";
}

export function isDiagnosticFocusSource(value: unknown): value is AgentStudioDiagnosticFocus["source"] {
  return value === "route" || value === "operator";
}

export function isResumeSafetyStatus(value: unknown): value is PlatformAgentResumeSafety["status"] {
  return value === "ok" || value === "warning" || value === "critical";
}

export function isResumeRecoveryAction(value: unknown): value is PlatformAgentResumeRecoveryAction {
  return value === "continue_from_cursor" ||
    value === "refresh_snapshot" ||
    value === "refresh_progress" ||
    value === "inspect_payload";
}

export function isResumeRecoveryReason(value: unknown): value is PlatformAgentResumeRecoveryReason {
  return value === "missing_diagnostic_payload" ||
    value === "snapshot_required" ||
    value === "replay_gap" ||
    value === "event_history_capped" ||
    value === "after_event_missing" ||
    value === "resume_retry_not_allowed" ||
    value === "failed_plan_nodes" ||
    value === "blocked_plan_nodes" ||
    value === "compaction_missing" ||
    value === "compaction_unusable" ||
    value === "compaction_not_model_renderable" ||
    value === "compaction_reference_only" ||
    value === "compaction_ready" ||
    value === "compaction_not_compacted" ||
    value === "compaction_unsupported_version" ||
    value === "compaction_missing_summary" ||
    value === "compaction_reference_only_store" ||
    value === "cursor_missing";
}

export function isProgressActionId(value: unknown): value is AgentStudioDiagnosticProgressViewAction["id"] {
  return value === "refresh_snapshot" || value === "continue_stream" || value === "open_route";
}

export function isProgressActionTransport(value: unknown): value is AgentStudioDiagnosticProgressViewAction["transport"] {
  return value === "http_get" || value === "sse_subscribe" || value === "route";
}

export function isProgressActionTransportForId(
  id: AgentStudioDiagnosticProgressViewAction["id"],
  transport: AgentStudioDiagnosticProgressViewAction["transport"]
): boolean {
  return (
    (id === "refresh_snapshot" && transport === "http_get") ||
    (id === "continue_stream" && transport === "sse_subscribe") ||
    (id === "open_route" && transport === "route")
  );
}

export function isProgressActionPlanReason(value: unknown): value is AgentStudioDiagnosticProgressActionPlan["reasons"][number] {
  return (
    value === "snapshot_required" ||
    value === "replay_gap" ||
    value === "refresh_available" ||
    value === "stream_available" ||
    value === "route_available" ||
    value === "missing_actions"
  );
}

export function isProgressActionPreflightReason(
  value: unknown
): value is AgentStudioDiagnosticProgressActionExecutionPreflight["reasons"][number] {
  return (
    value === "missing_intent" ||
    value === "not_runnable" ||
    value === "missing_focus" ||
    value === "missing_target" ||
    value === "invalid_http_target" ||
    value === "invalid_sse_target" ||
    value === "invalid_route_target"
  );
}

export function isRunnerAuditPlanKind(value: unknown): value is AgentStudioDiagnosticProgressActionRunnerAuditPlan["kind"] {
  return value === "blocked" || value === "http_request" || value === "sse_subscribe" || value === "route_navigation";
}

export function isRunnerResultStatus(value: unknown): value is AgentStudioDiagnosticProgressActionRunnerResultOutcome["status"] {
  return value === "pending" || value === "blocked" || value === "completed" || value === "failed";
}

export function isRunnerFollowUpAction(value: unknown): value is AgentStudioDiagnosticProgressActionRunnerResultFollowUp["action"] {
  return value === "inspect_result" || value === "retry_execution" || value === "refresh_snapshot" || value === "continue_stream" || value === "open_route";
}

export function isRunnerFollowUpTransport(value: unknown): value is AgentStudioDiagnosticProgressActionRunnerResultFollowUp["transport"] {
  return value === "manual_inspection" || value === "http_get" || value === "sse_subscribe" || value === "route";
}
