export const defaultDataConnectionMirrorChurnThresholds = {
  sampleDays: 7,
  sampleRuns: 8,
  minimumRuns: 3,
  generationRetentionDays: 30,
  governanceRetentionDays: 365,
  // Retention is intentionally audit-only here.  A high-frequency snapshot
  // should have a dataset/source-scoped policy, but the diagnostic must never
  // silently change the live retention window or delete history.
  retentionPolicyMode: "audit_only",
  highFrequencyIntervalMs: 3_600_000,
  recommendedHighFrequencyGenerationRetentionDays: 7,
  recommendedHighFrequencyGovernanceRetentionDays: 365,
  largeSnapshotEventsPerRun: 1_000,
  recommendedLargeSnapshotGenerationRetentionDays: 30,
  recommendedLargeSnapshotGovernanceRetentionDays: 365,
  warnProjectedGenerationRows: 1_000_000,
  criticalProjectedGenerationRows: 10_000_000,
  warnProjectedGenerationDeletes: 100_000,
  criticalProjectedGenerationDeletes: 1_000_000
};

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function nullableIso(value) {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function jsonObjectValue(value) {
  if (!value) return {};
  if (typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value !== "string") return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function positiveIntegerValue(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function firstObjectValue(...values) {
  return values.find((value) => value && typeof value === "object" && !Array.isArray(value)) ?? null;
}

function firstPositiveInteger(...values) {
  for (const value of values) {
    const parsed = positiveIntegerValue(value);
    if (parsed !== null) return parsed;
  }
  return null;
}

/**
 * Resolve the audit view of a Data Connection retention policy.
 *
 * The live PostgreSQL retention families still use their existing global
 * defaults until an explicitly governed policy is implemented.  This helper
 * only reports the schedule/source/dataset binding, the declared override (if
 * any), and a bounded recommendation for high-frequency snapshot polling.
 * `archiveEligibility` is deliberately blocked because this diagnostic does
 * not prove active-head/cascade protection for a destructive operation.
 */
export function resolveDataConnectionMirrorRetentionPolicy(
  row,
  thresholds = defaultDataConnectionMirrorChurnThresholds
) {
  const payload = jsonObjectValue(row.schedule_payload ?? row.payload);
  const operationalPolicy = jsonObjectValue(payload.operationalPolicy);
  const kernelRead = jsonObjectValue(payload.kernelRead);
  const intervalMs = numberValue(row.interval_ms);
  const averageEventsPerRun = numberValue(row.average_events_per_run);
  const targetDatasetBindingSource = row.target_dataset_id
    ? "source_mirror"
    : row.dataset_id
      ? "row"
      : kernelRead.datasetId || payload.targetDatasetId || payload.datasetId
        ? "schedule_payload"
        : null;
  const targetDatasetId = row.target_dataset_id
    ?? row.dataset_id
    ?? kernelRead.datasetId
    ?? payload.targetDatasetId
    ?? payload.datasetId
    ?? null;
  const syncName = row.sync_name ?? payload.syncName ?? null;
  const sourceName = row.source_name ?? payload.sourceName ?? null;
  const transactionType = String(row.transaction_type ?? payload.transactionType ?? "").toLowerCase() || null;
  const ingestionSemantics = String(
    row.ingestion_semantics
      ?? operationalPolicy.ingestionSemantics
      ?? payload.ingestionSemantics
      ?? ""
  ).toLowerCase() || null;
  const snapshotLike = transactionType === "snapshot" || ingestionSemantics === "snapshot_polling";
  const highFrequency = intervalMs > 0 && intervalMs <= thresholds.highFrequencyIntervalMs;
  const largeSnapshot = snapshotLike && averageEventsPerRun >= thresholds.largeSnapshotEventsPerRun;
  const auditEligible = Boolean(targetDatasetId || payload.syncName || payload.sourceName || payload.transactionType);

  const declaredRetention = firstObjectValue(
    operationalPolicy.retention,
    operationalPolicy.retentionPolicy,
    payload.retention,
    payload.retentionPolicy
  );
  const declaredGenerationRetentionDays = firstPositiveInteger(
    declaredRetention?.generationRetentionDays
  );
  const declaredGovernanceRetentionDays = firstPositiveInteger(
    declaredRetention?.governanceRetentionDays
  );
  const hasDeclaredRetention = Boolean(declaredRetention)
    || declaredGenerationRetentionDays !== null
    || declaredGovernanceRetentionDays !== null;
  const declaredRetentionComplete = declaredGenerationRetentionDays !== null && declaredGovernanceRetentionDays !== null;

  let status = "default_global";
  let source = "global_default";
  const reasons = [];
  if (hasDeclaredRetention && !declaredRetentionComplete) {
    status = "invalid";
    source = "schedule_payload";
    reasons.push("retention_policy_incomplete");
  } else if (declaredRetentionComplete) {
    status = "explicit";
    source = "schedule_payload";
  } else if (auditEligible && (highFrequency || largeSnapshot) && snapshotLike) {
    status = "missing";
    if (highFrequency) reasons.push("high_frequency_snapshot_uses_global_retention");
    if (largeSnapshot) reasons.push("large_snapshot_uses_global_retention");
  }
  if (auditEligible && !targetDatasetId) {
    status = "invalid";
    source = "schedule_payload";
    reasons.unshift("target_dataset_binding_missing");
  }

  const recommendedGenerationRetentionDays = highFrequency && snapshotLike
    ? thresholds.recommendedHighFrequencyGenerationRetentionDays
    : largeSnapshot && snapshotLike
      ? thresholds.recommendedLargeSnapshotGenerationRetentionDays
      : thresholds.generationRetentionDays;
  const recommendedGovernanceRetentionDays = highFrequency && snapshotLike
    ? thresholds.recommendedHighFrequencyGovernanceRetentionDays
    : largeSnapshot && snapshotLike
      ? thresholds.recommendedLargeSnapshotGovernanceRetentionDays
      : thresholds.governanceRetentionDays;
  if (
    declaredRetentionComplete &&
    (highFrequency || largeSnapshot) &&
    snapshotLike &&
    (declaredGenerationRetentionDays > recommendedGenerationRetentionDays
      || declaredGovernanceRetentionDays > recommendedGovernanceRetentionDays)
  ) {
    reasons.push("declared_retention_exceeds_recommendation");
  }
  const mismatch = reasons.length > 0;

  return {
    mode: thresholds.retentionPolicyMode,
    auditEligible,
    status,
    source,
    mismatch,
    reasons,
    targetDatasetId,
    targetDatasetBindingSource,
    syncName,
    sourceName,
    transactionType,
    ingestionSemantics,
    intervalMs,
    highFrequency,
    largeSnapshot,
    snapshotLike,
    currentGenerationRetentionDays: thresholds.generationRetentionDays,
    currentGovernanceRetentionDays: thresholds.governanceRetentionDays,
    declaredGenerationRetentionDays,
    declaredGovernanceRetentionDays,
    recommendedGenerationRetentionDays,
    recommendedGovernanceRetentionDays,
    archiveEligibility: "blocked",
    archiveGuardReasons: ["active_head_and_cascade_ownership_not_verified"]
  };
}

export function normalizeDataConnectionMirrorChurnCandidate(
  row,
  thresholds = defaultDataConnectionMirrorChurnThresholds
) {
  const intervalMs = numberValue(row.interval_ms);
  const sampledRuns = numberValue(row.sampled_runs);
  const zeroEventRuns = numberValue(row.zero_event_runs);
  const averageEventsPerRun = numberValue(row.average_events_per_run);
  const averageDeletesPerRun = numberValue(row.average_deletes_per_run);
  const averageLogicalEventBytes = numberValue(row.average_logical_event_bytes);
  const runsPerDay = intervalMs > 0 ? 86_400_000 / intervalMs : 0;
  const projectionEligible = intervalMs > 0 && sampledRuns >= thresholds.minimumRuns;
  const retentionPolicy = resolveDataConnectionMirrorRetentionPolicy(row, thresholds);
  const projectedRetainedGenerationRows = projectionEligible
    ? Math.round(averageEventsPerRun * runsPerDay * thresholds.generationRetentionDays)
    : 0;
  const projectedRetainedGenerationDeletes = projectionEligible
    ? Math.round(averageDeletesPerRun * runsPerDay * thresholds.generationRetentionDays)
    : 0;
  const projectedLogicalEventBytes = projectionEligible
    ? Math.round(projectedRetainedGenerationRows * averageLogicalEventBytes)
    : 0;
  const recommendedProjectionEligible = projectionEligible && retentionPolicy.auditEligible;
  const recommendedProjectedRetainedGenerationRows = recommendedProjectionEligible
    ? Math.round(
      averageEventsPerRun
      * runsPerDay
      * (retentionPolicy.declaredGenerationRetentionDays ?? retentionPolicy.recommendedGenerationRetentionDays)
    )
    : 0;
  const recommendedProjectedRetainedGenerationDeletes = recommendedProjectionEligible
    ? Math.round(
      averageDeletesPerRun
      * runsPerDay
      * (retentionPolicy.declaredGenerationRetentionDays ?? retentionPolicy.recommendedGenerationRetentionDays)
    )
    : 0;
  const recommendedProjectedLogicalEventBytes = recommendedProjectionEligible
    ? Math.round(recommendedProjectedRetainedGenerationRows * averageLogicalEventBytes)
    : 0;
  const reasons = [];
  if (projectedRetainedGenerationRows >= thresholds.criticalProjectedGenerationRows) {
    reasons.push("projected_generation_rows_exceed_critical_threshold");
  } else if (projectedRetainedGenerationRows >= thresholds.warnProjectedGenerationRows) {
    reasons.push("projected_generation_rows_exceed_warning_threshold");
  }
  if (projectedRetainedGenerationDeletes >= thresholds.criticalProjectedGenerationDeletes) {
    reasons.push("projected_generation_deletes_exceed_critical_threshold");
  } else if (projectedRetainedGenerationDeletes >= thresholds.warnProjectedGenerationDeletes) {
    reasons.push("projected_generation_deletes_exceed_warning_threshold");
  }
  const critical = reasons.some((reason) => reason.includes("critical_threshold"));
  reasons.push(...retentionPolicy.reasons);

  return {
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    projectId: row.project_id,
    sourceId: row.source_id,
    scheduleId: row.schedule_id,
    intervalMs,
    sampledRuns,
    zeroEventRuns,
    averageEventsPerRun,
    averageDeletesPerRun,
    averageLogicalEventBytes,
    runsPerDay,
    projectionEligible,
    retentionPolicy,
    retentionPolicyMismatch: retentionPolicy.mismatch,
    targetDatasetId: retentionPolicy.targetDatasetId,
    syncName: retentionPolicy.syncName,
    sourceName: retentionPolicy.sourceName,
    status: reasons.length ? (critical ? "critical" : "attention") : projectionEligible ? "ok" : "insufficient_sample",
    reasons,
    projectedRetainedGenerationRows,
    projectedRetainedGenerationDeletes,
    projectedLogicalEventBytes,
    recommendedProjectionEligible,
    recommendedProjectedRetainedGenerationRows,
    recommendedProjectedRetainedGenerationDeletes,
    recommendedProjectedLogicalEventBytes
  };
}

export function summarizeDataConnectionMirrorChurn(
  candidates,
  thresholds = defaultDataConnectionMirrorChurnThresholds
) {
  const eligible = candidates.filter((candidate) => candidate.projectionEligible);
  const projectedRetainedGenerationRows = eligible.reduce((sum, candidate) => sum + candidate.projectedRetainedGenerationRows, 0);
  const projectedRetainedGenerationDeletes = eligible.reduce((sum, candidate) => sum + candidate.projectedRetainedGenerationDeletes, 0);
  const projectedLogicalEventBytes = eligible.reduce((sum, candidate) => sum + candidate.projectedLogicalEventBytes, 0);
  const recommendedEligible = candidates.filter((candidate) => candidate.recommendedProjectionEligible);
  const recommendedProjectedRetainedGenerationRows = recommendedEligible.reduce(
    (sum, candidate) => sum + candidate.recommendedProjectedRetainedGenerationRows,
    0
  );
  const recommendedProjectedRetainedGenerationDeletes = recommendedEligible.reduce(
    (sum, candidate) => sum + candidate.recommendedProjectedRetainedGenerationDeletes,
    0
  );
  const recommendedProjectedLogicalEventBytes = recommendedEligible.reduce(
    (sum, candidate) => sum + candidate.recommendedProjectedLogicalEventBytes,
    0
  );
  const aggregateReasons = [];
  if (projectedRetainedGenerationRows >= thresholds.criticalProjectedGenerationRows) {
    aggregateReasons.push("projected_generation_rows_exceed_critical_threshold");
  } else if (projectedRetainedGenerationRows >= thresholds.warnProjectedGenerationRows) {
    aggregateReasons.push("projected_generation_rows_exceed_warning_threshold");
  }
  if (projectedRetainedGenerationDeletes >= thresholds.criticalProjectedGenerationDeletes) {
    aggregateReasons.push("projected_generation_deletes_exceed_critical_threshold");
  } else if (projectedRetainedGenerationDeletes >= thresholds.warnProjectedGenerationDeletes) {
    aggregateReasons.push("projected_generation_deletes_exceed_warning_threshold");
  }
  const retentionPolicyMismatches = candidates.filter((candidate) => candidate.retentionPolicyMismatch);
  if (retentionPolicyMismatches.length) {
    aggregateReasons.push("dataset_retention_policy_mismatch");
  }
  const critical = aggregateReasons.some((reason) => reason.includes("critical_threshold"));
  const attention = candidates.filter((candidate) => candidate.status === "attention" || candidate.status === "critical");
  const criticalCandidates = candidates.filter((candidate) => candidate.status === "critical");
  return {
    status: critical ? "critical" : attention.length || aggregateReasons.length ? "attention" : "ok",
    thresholds,
    sampledSchedules: candidates.length,
    eligibleSchedules: eligible.length,
    insufficientSampleSchedules: candidates.length - eligible.length,
    zeroEventRuns: eligible.reduce((sum, candidate) => sum + candidate.zeroEventRuns, 0),
    attentionSchedules: attention.length,
    criticalSchedules: criticalCandidates.length,
    aggregateReasons,
    projectedRetainedGenerationRows,
    projectedRetainedGenerationDeletes,
    projectedLogicalEventBytes,
    recommendedProjectionSchedules: recommendedEligible.length,
    recommendedProjectedRetainedGenerationRows,
    recommendedProjectedRetainedGenerationDeletes,
    recommendedProjectedLogicalEventBytes,
    retentionPolicyMismatches: retentionPolicyMismatches.length,
    retentionPolicyMode: thresholds.retentionPolicyMode,
    archiveEligibility: "blocked",
    archiveGuardReasons: ["active_head_and_cascade_ownership_not_verified"],
    candidates: attention
  };
}

export async function loadDataConnectionMirrorChurnRows(
  client,
  thresholds = defaultDataConnectionMirrorChurnThresholds,
  tenant
) {
  const organizationId = typeof tenant?.organizationId === "string" && tenant.organizationId.trim()
    ? tenant.organizationId.trim()
    : null;
  const spaceId = typeof tenant?.spaceId === "string" && tenant.spaceId.trim()
    ? tenant.spaceId.trim()
    : null;
  const projectId = typeof tenant?.projectId === "string" && tenant.projectId.trim()
    ? tenant.projectId.trim()
    : null;
  const result = await client.query(
    `with completed_mirror_runs as (
       -- Source-mirror executions are the canonical run ledger.  Joining it
       -- before the row-event journal keeps successful no-op SNAPSHOT runs in
       -- the sample (zero event rows are meaningful evidence of suppression).
       select organization_id,
              space_id,
              namespace,
              body->>'projectId' as project_id,
              body->>'sourceId' as source_id,
              body->>'runId' as run_id,
              coalesce(finished_at, started_at) as committed_at
       from platform_executions
       where kind_id = 'platform.data-connection.source-mirror-run'
         and status = 'completed'
         and body->>'sourceId' is not null
         and coalesce(finished_at, started_at) >= now() - ($1::integer * interval '1 day')
     ), execution_run_event_counts as (
       select runs.organization_id,
              runs.space_id,
              runs.namespace,
              runs.project_id,
              runs.source_id,
              runs.run_id,
              runs.committed_at,
              count(events.event_id) filter (where generations.generation_id is not null)::bigint as event_count,
              count(events.event_id) filter (
                where generations.generation_id is not null and events.operation = 'delete'
              )::bigint as delete_count,
              avg(pg_column_size(events)) filter (where generations.generation_id is not null)::bigint as average_logical_event_bytes
       from completed_mirror_runs runs
       left join platform_data_connection_mirror_generation_events events
         on events.organization_id = runs.organization_id
        and events.space_id = runs.space_id
        and events.namespace = runs.namespace
        and events.project_id is not distinct from runs.project_id
        and events.source_id = runs.source_id
        and events.run_id = runs.run_id
       left join platform_data_connection_mirror_generations generations
         on generations.organization_id = events.organization_id
        and generations.space_id = events.space_id
        and generations.namespace = events.namespace
        and generations.mirror_id = events.mirror_id
        and generations.generation_id = events.generation_id
        and generations.status in ('published', 'retired')
       group by runs.organization_id,
                runs.space_id,
                runs.namespace,
                runs.project_id,
                runs.source_id,
                runs.run_id,
                runs.committed_at
     ), ranked_runs as (
       select execution_run_event_counts.*,
              row_number() over (
                partition by organization_id, space_id, namespace, project_id, source_id
                order by committed_at desc, run_id desc
              ) as run_rank
       from execution_run_event_counts
     ), samples as (
       select organization_id,
              space_id,
              namespace,
              project_id,
              source_id,
              count(*)::integer as sampled_runs,
              count(*) filter (where event_count = 0)::integer as zero_event_runs,
              avg(event_count)::double precision as average_events_per_run,
              avg(delete_count)::double precision as average_deletes_per_run,
              avg(average_logical_event_bytes)::double precision as average_logical_event_bytes
       from ranked_runs
       where run_rank <= $2::integer
       group by organization_id, space_id, namespace, project_id, source_id
     ), current_source_mirrors as (
       select organization_id,
              space_id,
              namespace,
              project_id,
              source_id,
              target_dataset_id,
              row_number() over (
                partition by organization_id, space_id, namespace, project_id, source_id
                order by updated_at desc nulls last, mirror_id desc
              ) as mirror_rank
       from platform_data_connection_source_mirrors
     )
     select schedules.organization_id,
            schedules.space_id,
            schedules.namespace,
            schedules.project_id,
            schedules.source_id,
            schedules.schedule_id,
            schedules.interval_ms,
            mirrors.target_dataset_id,
            schedules.payload as schedule_payload,
            coalesce(samples.sampled_runs, 0)::integer as sampled_runs,
            coalesce(samples.zero_event_runs, 0)::integer as zero_event_runs,
            coalesce(samples.average_events_per_run, 0)::double precision as average_events_per_run,
            coalesce(samples.average_deletes_per_run, 0)::double precision as average_deletes_per_run,
            coalesce(samples.average_logical_event_bytes, 0)::double precision as average_logical_event_bytes
     from platform_data_connection_sync_schedules schedules
     left join samples
      on samples.organization_id = schedules.organization_id
      and samples.space_id = schedules.space_id
      and samples.namespace = schedules.namespace
      and samples.project_id is not distinct from schedules.project_id
      and samples.source_id = schedules.source_id
     left join current_source_mirrors mirrors
      on mirrors.organization_id = schedules.organization_id
      and mirrors.space_id = schedules.space_id
      and mirrors.namespace = schedules.namespace
      and mirrors.project_id is not distinct from schedules.project_id
      and mirrors.source_id = schedules.source_id
      and mirrors.mirror_rank = 1
     where schedules.status = 'active'
       and ($3::text is null or schedules.organization_id = $3)
       and ($4::text is null or schedules.space_id = $4)
       and ($5::text is null or schedules.project_id = $5)
     order by schedules.interval_ms asc, schedules.source_id asc`,
    [thresholds.sampleDays, thresholds.sampleRuns, organizationId, spaceId, projectId]
  );
  return result.rows;
}
