import type {
  DataConnectionSource,
  DataConnectionSync
} from "#shared/data-connection";
import type { PipelineGraphOperationalState } from "#shared/pipeline";

export const PIPELINE_SOURCE_HEALTH_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function uniqueMessages(values: Array<string | undefined>): string[] {
  return [...new Set(
    values
      .map((value) => value?.trim())
      .filter((value): value is string => Boolean(value))
  )];
}

export function pipelineSourceOperationalState(
  source: DataConnectionSource,
  nowMs = Date.now()
): PipelineGraphOperationalState {
  const configuredSource = source.projectBindings?.some(
    (binding) => binding.origin === "configured_source"
  ) ?? false;
  const configured = source.health.configured;
  const lastCheckedAtMs = source.health.lastCheckedAt
    ? Date.parse(source.health.lastCheckedAt)
    : NaN;
  const stale = configured
    && Number.isFinite(lastCheckedAtMs)
    && nowMs - lastCheckedAtMs > PIPELINE_SOURCE_HEALTH_MAX_AGE_MS;
  const blockers = configured && source.status === "ready" && !stale
    ? []
    : uniqueMessages([
        ...(stale ? ["Source health evidence is stale; run a connection test."] : []),
        ...source.health.diagnostics,
        source.health.summary
      ]);
  return {
    kind: !configured
      ? "configuration_required"
      : stale
        ? "stale"
      : configuredSource
        ? "configured_source"
        : "catalog_template",
    runnable: configured && source.status === "ready" && !stale,
    configured,
    blockers,
    ...(source.health.lastCheckedAt ? { lastCheckedAt: source.health.lastCheckedAt } : {})
  };
}

export function pipelineSyncOperationalState(
  sync: DataConnectionSync,
  source: DataConnectionSource | undefined,
  materialization?: { latestUpdatedAt?: string }
): PipelineGraphOperationalState {
  const sourceState = source ? pipelineSourceOperationalState(source) : undefined;
  const blockers = uniqueMessages([
    ...sync.blockers,
    ...(sync.readiness?.missingObjectRefs.map(
      (objectRef) => `Required source object is unavailable: ${objectRef}.`
    ) ?? []),
    ...(sync.readiness?.unknownDomains.map(
      (domain) => `Source domain could not be verified: ${domain}.`
    ) ?? []),
    ...(sourceState && !sourceState.runnable ? sourceState.blockers : []),
    !source ? `Data Connection source ${sync.sourceId} is unavailable.` : undefined
  ]);
  const runnable = Boolean(sourceState?.runnable)
    && sync.status === "ready"
    && blockers.length === 0;
  return {
    kind: runnable
      ? "runnable_sync"
      : sourceState?.kind === "configuration_required"
        ? "configuration_required"
        : sourceState?.kind === "stale"
          ? "stale"
        : "blocked",
    runnable,
    configured: sourceState?.configured,
    blockers,
    ...(sourceState?.lastCheckedAt ? { lastCheckedAt: sourceState.lastCheckedAt } : {}),
    ...(sync.lastRunAt || materialization?.latestUpdatedAt
      ? { lastRunAt: sync.lastRunAt ?? materialization?.latestUpdatedAt }
      : {})
  };
}

export function pipelineOutputOperationalState(
  syncs: DataConnectionSync[],
  materialization?: { activeRowCount: number; latestUpdatedAt?: string }
): PipelineGraphOperationalState {
  if (materialization) {
    return {
      kind: "materialized_output",
      runnable: false,
      blockers: [],
      activeRowCount: materialization.activeRowCount,
      ...(materialization.latestUpdatedAt
        ? { latestMaterializedAt: materialization.latestUpdatedAt }
        : {})
    };
  }
  return {
    kind: "declared_output",
    runnable: false,
    blockers: uniqueMessages(syncs.flatMap((sync) => sync.blockers))
  };
}
