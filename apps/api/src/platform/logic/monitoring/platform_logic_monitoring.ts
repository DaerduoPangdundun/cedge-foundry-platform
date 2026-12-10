import type {
  LogicFunctionMonitoringSummary,
  LogicFunctionMonitoringVersionSummary,
  LogicFunctionFailureCategory,
  LogicFunctionFailureCategoryCounts,
  LogicFunctionRunRecord
} from "#shared/logic";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import type { PlatformLogicDraftListFilters } from "../drafts/platform_logic_draft_persistence.js";

export async function getPersistedLogicFunctionMonitoring(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  functionId: string,
  from: string,
  to: string,
  filters: PlatformLogicDraftListFilters & PlatformTenantScope = {}
): Promise<LogicFunctionMonitoringSummary> {
  if (!persistence?.logicDrafts) {
    throw new LogicServiceError("PostgreSQL Logic monitoring persistence is required", 503);
  }
  return persistence.logicDrafts.summarizeFunctionMonitoring(
    persistenceNamespace(storage.namespace),
    functionId,
    from,
    to,
    { ...filters, ...platformTenantScope(filters) }
  );
}

export function summarizeLogicFunctionRuns(
  functionId: string | readonly string[],
  from: string,
  to: string,
  runs: LogicFunctionRunRecord[]
): LogicFunctionMonitoringSummary {
  const functionIds = Array.isArray(functionId) ? functionId : [functionId];
  const summaryFunctionId = functionIds[0] ?? "dynamic-scope";
  const fromMs = Date.parse(from);
  const toMs = Date.parse(to);
  const matched = runs.filter((run) => {
    const startedAt = Date.parse(run.startedAt);
    return functionIds.includes(run.functionId) && startedAt >= fromMs && startedAt <= toMs;
  });
  const versions = new Map<string, LogicFunctionRunRecord[]>();
  for (const run of matched) {
    const version = run.functionVersion ?? "unknown";
    const grouped = versions.get(version) ?? [];
    grouped.push(run);
    versions.set(version, grouped);
  }
  const versionSummaries = [...versions.entries()]
    .map(([version, grouped]) => summarizeVersion(version, grouped))
    .sort((left, right) => right.version.localeCompare(left.version));
  const failures = matched.filter((run) => run.status === "failed");
  const userFacingFailures = failures.filter(isUserFacingFailure).length;
  const durations = matched.map(runDurationMs).filter((value): value is number => value !== undefined);
  return {
    functionId: summaryFunctionId,
    from,
    to,
    runs: matched.length,
    completed: matched.filter((run) => run.status === "completed").length,
    failures: failures.length,
    userFacingFailures,
    nonUserFacingFailures: failures.length - userFacingFailures,
    failureCategories: failureCategoryCounts(failures),
    daily: summarizeDaily(matched),
    ...(durations.length ? { durationP95Ms: percentile(durations, 0.95) } : {}),
    ...(matched[0]?.startedAt ? {
      lastRunAt: matched.reduce(
        (latest, run) => run.startedAt > latest ? run.startedAt : latest,
        matched[0].startedAt
      )
    } : {}),
    versions: versionSummaries
  };
}

function summarizeVersion(
  version: string,
  runs: LogicFunctionRunRecord[]
): LogicFunctionMonitoringVersionSummary {
  const failures = runs.filter((run) => run.status === "failed");
  const userFacingFailures = failures.filter(isUserFacingFailure).length;
  const durations = runs.map(runDurationMs).filter((value): value is number => value !== undefined);
  return {
    version,
    runs: runs.length,
    failures: failures.length,
    userFacingFailures,
    nonUserFacingFailures: failures.length - userFacingFailures,
    failureCategories: failureCategoryCounts(failures),
    daily: summarizeDaily(runs),
    ...(durations.length ? { durationP95Ms: percentile(durations, 0.95) } : {})
  };
}

function summarizeDaily(runs: LogicFunctionRunRecord[]): NonNullable<LogicFunctionMonitoringSummary["daily"]> {
  const byDate = new Map<string, LogicFunctionRunRecord[]>();
  for (const run of runs) {
    const date = run.startedAt.slice(0, 10);
    const grouped = byDate.get(date) ?? [];
    grouped.push(run);
    byDate.set(date, grouped);
  }
  return [...byDate.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, grouped]) => {
      const failures = grouped.filter((run) => run.status === "failed");
      const durations = grouped.map(runDurationMs).filter((value): value is number => value !== undefined);
      return {
        date,
        runs: grouped.length,
        completed: grouped.filter((run) => run.status === "completed").length,
        failures: failures.length,
        ...(durations.length ? { durationP95Ms: percentile(durations, 0.95) } : {})
      };
    });
}

const FAILURE_CATEGORIES: LogicFunctionFailureCategory[] = [
  "runtime_failure",
  "resource_limit_exceeded",
  "user_facing_error",
  "invalid_inputs_error",
  "invalid_output_error",
  "data_loading_not_allowed_error",
  "undeclared_object_types_edited_error",
  "structured_error",
  "deployment_error",
  "consistent_snapshot_error"
];

function failureCategoryCounts(runs: LogicFunctionRunRecord[]): LogicFunctionFailureCategoryCounts {
  const counts = Object.fromEntries(
    FAILURE_CATEGORIES.map((category) => [category, 0])
  ) as LogicFunctionFailureCategoryCounts;
  for (const run of runs) counts[logicFunctionFailureCategory(run)] += 1;
  return counts;
}

export function logicFunctionFailureCategory(run: LogicFunctionRunRecord): LogicFunctionFailureCategory {
  const problems = run.problems.filter((problem) => problem.severity === "error");
  const codes = problems.map((problem) => problem.code.toLowerCase());
  const matches = (...values: string[]) => codes.some((code) => values.some((value) => code.includes(value)));
  if (problems.some((problem) => problem.audience === "user") || matches("user_facing")) {
    return "user_facing_error";
  }
  if (matches("consistent_snapshot", "snapshot_consistency")) return "consistent_snapshot_error";
  if (matches("deployment", "replica", "artifact_unavailable")) return "deployment_error";
  if (matches("structured_error", "functions_result_error")) return "structured_error";
  if (matches("undeclared_object", "object_type_not_declared")) return "undeclared_object_types_edited_error";
  if (matches("data_loading_not_allowed", "ontology_read_not_allowed")) return "data_loading_not_allowed_error";
  if (matches("invalid_output", "output_type", "output_validation")) return "invalid_output_error";
  if (matches("invalid_input", "input_type", "required_input", "input_validation")) return "invalid_inputs_error";
  if (matches("resource_limit", "limit_exceeded", "out_of_memory", "timeout", "too_large")) {
    return "resource_limit_exceeded";
  }
  return "runtime_failure";
}

function isUserFacingFailure(run: LogicFunctionRunRecord): boolean {
  return run.problems.some((problem) => problem.severity === "error" && problem.audience === "user");
}

function runDurationMs(run: LogicFunctionRunRecord): number | undefined {
  if (!run.completedAt) return undefined;
  const duration = Date.parse(run.completedAt) - Date.parse(run.startedAt);
  return Number.isFinite(duration) && duration >= 0 ? duration : undefined;
}

function percentile(values: number[], quantile: number): number {
  const sorted = [...values].sort((left, right) => left - right);
  if (sorted.length === 1) return sorted[0];
  const position = (sorted.length - 1) * quantile;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return Math.round(sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower));
}
