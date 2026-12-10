import type {
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  LogicFunctionMonitoringSummary,
  LogicFunctionVersionRecord,
  ObjectType,
  SectionId
} from "../../../shared/types";
import { aipLogicPublishedSourcePath } from "../../../shared/aip-logic-route";
import { codeRepositoryResourcePath } from "../../../shared/code-repository-route";
import { localizedText } from "../../../shared/localized-text";
import { sqlStudioPublishedFunctionPath } from "../../sql-studio/model/sqlStudioRoute";

export type FunctionOverviewSource = {
  kind: "code_repository" | "aip_logic" | "sql_studio" | "generated" | "runtime" | "unbound";
  label: string;
  detail?: string;
  filePath?: string;
  className?: string;
  targetSection: SectionId | null;
  href?: string;
};

export type FunctionDefinitionPreview = {
  content: string;
  language: string;
  sourceBacked: boolean;
};

export type FunctionDailyMetric = {
  date: string;
  runs: number;
  successes: number;
  failures: number;
  durationP95Ms: number | null;
};

export type FunctionObjectTypeBinding = {
  id: string;
  label: string;
  objectType: ObjectType | null;
};

export function functionObjectTypeBindings(
  objectTypeIds: string[],
  objectTypes: ObjectType[],
  locale: string
): FunctionObjectTypeBinding[] {
  return objectTypeIds.map((id) => {
    const objectType = objectTypes.find((item) => item.id === id) ?? null;
    return {
      id,
      label: localizedText(objectType?.label, locale) ?? objectType?.name ?? id,
      objectType
    };
  });
}

export function functionOverviewSource(
  definition: LogicFunctionDefinition,
  workspaceProjectId?: string,
  branchName?: string
): FunctionOverviewSource {
  const source = definition.source;
  const projectId = source?.projectId ?? definition.projectBinding?.projectId ?? workspaceProjectId;
  if (source?.kind === "code_repository") {
    const { repositoryId, resourceId, filePath } = source;
    return {
      kind: source.kind,
      label: source.repositoryName ?? source.repositoryId ?? source.resourceId ?? definition.id,
      detail: source.repositoryId ?? source.resourceId,
      filePath: source.filePath,
      className: source.className,
      targetSection: repositoryId || resourceId ? "code" : null,
      ...(projectId && (repositoryId || resourceId)
        ? { href: codeRepositoryResourcePath({
          projectId, repoId: repositoryId, resourceId, filePath, buildId: source.artifact?.buildId,
          artifactSha256: source.artifact?.artifactSha256, entrypoint: filePath ? undefined : source.artifact?.entrypoint
        }) }
        : {})
    };
  }
  if (source?.kind === "aip_logic" || (!source && definition.runtime?.language === "aip_logic")) {
    const owningProjectId = definition.projectBinding?.projectId ?? source?.projectId;
    const resourceId = definition.projectBinding?.resourceId ?? source?.resourceId;
    const href = owningProjectId && resourceId ? aipLogicPublishedSourcePath({
      projectId: owningProjectId, resourceId, functionId: definition.id, version: definition.version, branchName
    }) : undefined;
    return {
      kind: "aip_logic",
      label: resourceId ?? definition.apiName ?? definition.id,
      detail: owningProjectId,
      filePath: source?.filePath,
      className: source?.className,
      targetSection: href ? "aipLogic" : null,
      ...(href ? { href } : {})
    };
  }
  if (source?.kind === "sql_studio") {
    const href = projectId && source.resourceId ? sqlStudioPublishedFunctionPath({
      projectId, worksheetId: source.resourceId, functionId: definition.id, version: definition.version,
      functionResourceId: definition.projectBinding?.resourceId
    }) : undefined;
    return {
      kind: source.kind,
      label: source.resourceId ?? definition.apiName ?? definition.id,
      detail: source.projectId ?? definition.projectBinding?.projectId,
      filePath: source.filePath,
      className: source.className,
      targetSection: href ? "sqlStudio" : null,
      ...(href ? { href } : {})
    };
  }
  if (source) {
    return {
      kind: source.kind,
      label: source.resourceId ?? source.repositoryId ?? definition.apiName ?? definition.id,
      detail: source.projectId ?? definition.projectBinding?.projectId,
      filePath: source.filePath,
      className: source.className,
      targetSection: null
    };
  }
  return {
    kind: "unbound",
    label: definition.apiName ?? definition.id,
    targetSection: null
  };
}

export function functionDefinitionPreview(
  definition: LogicFunctionDefinition
): FunctionDefinitionPreview {
  const sourceCode = definition.source?.code?.trim();
  if (sourceCode) {
    return {
      content: sourceCode,
      language: definition.source?.language ?? definition.runtime?.language ?? "text",
      sourceBacked: true
    };
  }
  return {
    content: JSON.stringify({
      id: definition.id,
      version: definition.version,
      inputs: definition.inputs,
      outputs: definition.outputs,
      blocks: definition.blocks
    }, null, 2),
    language: definition.runtime?.language ?? definition.source?.language ?? "json",
    sourceBacked: false
  };
}

export function functionPublishedAt(
  definition: LogicFunctionDefinition,
  versions: LogicFunctionVersionRecord[]
): string | null {
  return versions.find((record) => record.version === definition.version)?.publishedAt ?? null;
}

export function functionUsageForVersion(
  monitoring: LogicFunctionMonitoringSummary | null,
  version: string
) {
  return monitoring?.versions.find((record) => record.version === version) ?? null;
}

export function functionDailyMetrics(
  runs: LogicFunctionRunRecord[],
  functionId: string,
  days: number,
  to = new Date()
): FunctionDailyMetric[] {
  const safeDays = Math.max(1, Math.min(30, Math.floor(days)));
  const end = startOfUtcDay(to);
  const buckets = Array.from({ length: safeDays }, (_, index) => {
    const date = new Date(end);
    date.setUTCDate(end.getUTCDate() - (safeDays - index - 1));
    return {
      date: date.toISOString().slice(0, 10),
      runs: [] as LogicFunctionRunRecord[]
    };
  });
  const byDate = new Map(buckets.map((bucket) => [bucket.date, bucket.runs]));
  for (const run of runs) {
    if (run.functionId !== functionId) continue;
    const date = run.startedAt.slice(0, 10);
    byDate.get(date)?.push(run);
  }
  return buckets.map((bucket) => {
    const durations = bucket.runs
      .map((run) => run.telemetry?.metrics.executionDurationMs ?? elapsedDurationMs(run.startedAt, run.completedAt))
      .filter((duration): duration is number => duration !== null)
      .sort((left, right) => left - right);
    return {
      date: bucket.date,
      runs: bucket.runs.length,
      successes: bucket.runs.filter((run) => run.status === "completed").length,
      failures: bucket.runs.filter((run) => run.status === "failed" || run.status === "blocked").length,
      durationP95Ms: percentile95(durations)
    };
  });
}

export function functionMonitoringDailyMetrics(
  daily: NonNullable<LogicFunctionMonitoringSummary["daily"]>,
  days: number,
  to = new Date()
): FunctionDailyMetric[] {
  const safeDays = Math.max(1, Math.min(30, Math.floor(days)));
  const end = startOfUtcDay(to);
  const byDate = new Map(daily.map((item) => [item.date, item]));
  return Array.from({ length: safeDays }, (_, index) => {
    const date = new Date(end);
    date.setUTCDate(end.getUTCDate() - (safeDays - index - 1));
    const dateKey = date.toISOString().slice(0, 10);
    const item = byDate.get(dateKey);
    return {
      date: dateKey,
      runs: item?.runs ?? 0,
      successes: item?.completed ?? 0,
      failures: item?.failures ?? 0,
      durationP95Ms: item?.durationP95Ms ?? null
    };
  });
}

function startOfUtcDay(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

function elapsedDurationMs(startedAt: string, completedAt: string | undefined): number | null {
  if (!completedAt) return null;
  const duration = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  return Number.isFinite(duration) && duration >= 0 ? duration : null;
}

function percentile95(values: number[]): number | null {
  if (!values.length) return null;
  return values[Math.min(values.length - 1, Math.ceil(values.length * 0.95) - 1)] ?? null;
}
