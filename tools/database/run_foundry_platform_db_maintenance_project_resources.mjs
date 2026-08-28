import { randomUUID } from "node:crypto";

import {
  DEFAULT_DB_MAINTENANCE_CREATED_BY,
  DEFAULT_PLATFORM_NAMESPACE,
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  enqueueMaterializationJobRows,
  nonEmptyText,
  numberOrZero
} from "./run_foundry_platform_db_maintenance_job_queue.mjs";

export function projectResourceFileCompactionMaterializationId(candidate) {
  const projectId = nonEmptyText(candidate.projectId);
  const resourceId = nonEmptyText(candidate.resourceId);
  if (!projectId || !resourceId) return "";
  return `project-resource-files:project:${projectId}:resource:${resourceId}`;
}

export function projectResourceFileBlobCleanupMaterializationId(candidate) {
  const baseId = projectResourceFileCompactionMaterializationId(candidate);
  return baseId ? `${baseId}:blob-cleanup` : "";
}

function normalizeProjectResourceFileCompactionQueueCandidate(candidate) {
  if (!candidate || candidate.status !== "candidate") return undefined;
  const namespace = nonEmptyText(candidate.namespace, "foundry");
  const projectId = nonEmptyText(candidate.projectId);
  const resourceId = nonEmptyText(candidate.resourceId);
  if (!namespace || !projectId || !resourceId) return undefined;
  return {
    organizationId: nonEmptyText(candidate.organizationId, DEFAULT_PLATFORM_ORGANIZATION_ID),
    spaceId: nonEmptyText(candidate.spaceId, DEFAULT_PLATFORM_SPACE_ID),
    namespace,
    projectId,
    resourceId,
    reasons: Array.isArray(candidate.reasons) ? candidate.reasons.filter((reason) => typeof reason === "string") : [],
    transactionCount: numberOrZero(candidate.transactionCount),
    appendTransactionCount: numberOrZero(candidate.appendTransactionCount),
    manifestFileRows: numberOrZero(candidate.manifestFileRows),
    activeFileRows: numberOrZero(candidate.activeFileRows),
    manifestToActiveViewRatio: candidate.manifestToActiveViewRatio !== null &&
      candidate.manifestToActiveViewRatio !== undefined &&
      Number.isFinite(Number(candidate.manifestToActiveViewRatio))
      ? Number(candidate.manifestToActiveViewRatio)
      : null,
    latestCommittedAt: nonEmptyText(candidate.latestCommittedAt)
  };
}

function projectResourceFileCompactionJobDiagnostics(candidate) {
  return [
    `reasons=${candidate.reasons.length ? candidate.reasons.join(",") : "storage_pressure"}`,
    `transactionCount=${candidate.transactionCount}`,
    `appendTransactionCount=${candidate.appendTransactionCount}`,
    `manifestFileRows=${candidate.manifestFileRows}`,
    `activeFileRows=${candidate.activeFileRows}`,
    `manifestToActiveViewRatio=${candidate.manifestToActiveViewRatio ?? "n/a"}`,
    ...(candidate.latestCommittedAt ? [`latestCommittedAt=${candidate.latestCommittedAt}`] : [])
  ];
}

export function buildProjectResourceFileCompactionJobRows(candidates, options = {}) {
  const now = options.now ?? new Date().toISOString();
  const priority = Number.isFinite(Number(options.priority)) ? Math.floor(Number(options.priority)) : 0;
  const createdBy = nonEmptyText(options.createdBy, DEFAULT_DB_MAINTENANCE_CREATED_BY);
  const rows = [];

  for (const [index, rawCandidate] of candidates.entries()) {
    const candidate = normalizeProjectResourceFileCompactionQueueCandidate(rawCandidate);
    if (!candidate) continue;
    const materializationId = projectResourceFileCompactionMaterializationId(candidate);
    if (!materializationId) continue;
    const jobIdSuffix = typeof options.jobIdSuffix === "function"
      ? options.jobIdSuffix(candidate, index)
      : randomUUID();
    const job = {
      jobId: `${materializationId}:compact:${now}:${jobIdSuffix}`,
      materializationId,
      kind: "project_resource_compaction",
      status: "queued",
      target: {
        kind: "project_resource",
        stream: "project-resource-files",
        projectId: candidate.projectId,
        resourceId: candidate.resourceId
      },
      trigger: "scheduled",
      requestedAt: now,
      queuedAt: now,
      updatedAt: now,
      priority,
      createdBy,
      output: {
        kind: "project_resource",
        projectId: candidate.projectId,
        resourceId: candidate.resourceId
      },
      progress: {
        phase: "queued",
        message: "queued by db:maintenance:run from project resource file compaction diagnostics"
      },
      diagnostics: projectResourceFileCompactionJobDiagnostics(candidate)
    };
    rows.push({
      organization_id: candidate.organizationId,
      space_id: candidate.spaceId,
      namespace: candidate.namespace,
      job_id: job.jobId,
      materialization_id: job.materializationId,
      kind: job.kind,
      status: job.status,
      target_kind: job.target.kind,
      project_id: job.target.projectId,
      resource_id: job.target.resourceId,
      resource_type: null,
      object_type_id: null,
      object_set_id: null,
      projection_id: null,
      stream: job.target.stream,
      runtime_id: null,
      priority: job.priority,
      trigger: job.trigger,
      requested_at: job.requestedAt,
      queued_at: job.queuedAt,
      started_at: null,
      finished_at: null,
      updated_at: job.updatedAt,
      created_by: job.createdBy,
      worker_id: null,
      lease_token: null,
      lease_until: null,
      input_snapshot_id: null,
      input_checkpoint_seq: null,
      output_kind: job.output.kind,
      output_dataset_id: null,
      output_blob_ref: null,
      output_project_id: job.output.projectId,
      output_resource_id: job.output.resourceId,
      output_transaction_id: null,
      output_snapshot_id: null,
      progress: job.progress,
      diagnostics: job.diagnostics,
      payload: job
    });
  }

  return rows;
}

function projectResourceFileBlobCleanupJobDiagnostics(candidate) {
  return [
    `source=project_resource_file_compaction_candidate`,
    `reasons=${candidate.reasons.length ? candidate.reasons.join(",") : "orphan_blob_scan"}`,
    `transactionCount=${candidate.transactionCount}`,
    `appendTransactionCount=${candidate.appendTransactionCount}`,
    `manifestFileRows=${candidate.manifestFileRows}`,
    `activeFileRows=${candidate.activeFileRows}`,
    `manifestToActiveViewRatio=${candidate.manifestToActiveViewRatio ?? "n/a"}`,
    ...(candidate.latestCommittedAt ? [`latestCommittedAt=${candidate.latestCommittedAt}`] : [])
  ];
}

export function buildProjectResourceFileBlobCleanupJobRows(candidates, options = {}) {
  const now = options.now ?? new Date().toISOString();
  const priority = Number.isFinite(Number(options.priority)) ? Math.floor(Number(options.priority)) : 0;
  const createdBy = nonEmptyText(options.createdBy, DEFAULT_DB_MAINTENANCE_CREATED_BY);
  const rows = [];

  for (const [index, rawCandidate] of candidates.entries()) {
    const candidate = normalizeProjectResourceFileCompactionQueueCandidate(rawCandidate);
    if (!candidate) continue;
    const materializationId = projectResourceFileBlobCleanupMaterializationId(candidate);
    if (!materializationId) continue;
    const jobIdSuffix = typeof options.jobIdSuffix === "function"
      ? options.jobIdSuffix(candidate, index)
      : randomUUID();
    const job = {
      jobId: `${materializationId}:cleanup:${now}:${jobIdSuffix}`,
      materializationId,
      kind: "project_resource_blob_cleanup",
      status: "queued",
      target: {
        kind: "project_resource",
        stream: "project-resource-files",
        projectId: candidate.projectId,
        resourceId: candidate.resourceId
      },
      trigger: "scheduled",
      requestedAt: now,
      queuedAt: now,
      updatedAt: now,
      priority,
      createdBy,
      output: {
        kind: "project_resource",
        projectId: candidate.projectId,
        resourceId: candidate.resourceId
      },
      progress: {
        phase: "queued",
        message: "queued by db:maintenance:run from project resource file blob cleanup diagnostics"
      },
      diagnostics: projectResourceFileBlobCleanupJobDiagnostics(candidate)
    };
    rows.push({
      organization_id: candidate.organizationId,
      space_id: candidate.spaceId,
      namespace: candidate.namespace,
      job_id: job.jobId,
      materialization_id: job.materializationId,
      kind: job.kind,
      status: job.status,
      target_kind: job.target.kind,
      project_id: job.target.projectId,
      resource_id: job.target.resourceId,
      resource_type: null,
      object_type_id: null,
      object_set_id: null,
      projection_id: null,
      stream: job.target.stream,
      runtime_id: null,
      priority: job.priority,
      trigger: job.trigger,
      requested_at: job.requestedAt,
      queued_at: job.queuedAt,
      started_at: null,
      finished_at: null,
      updated_at: job.updatedAt,
      created_by: job.createdBy,
      worker_id: null,
      lease_token: null,
      lease_until: null,
      input_snapshot_id: null,
      input_checkpoint_seq: null,
      output_kind: job.output.kind,
      output_dataset_id: null,
      output_blob_ref: null,
      output_project_id: job.output.projectId,
      output_resource_id: job.output.resourceId,
      output_transaction_id: null,
      output_snapshot_id: null,
      progress: job.progress,
      diagnostics: job.diagnostics,
      payload: job
    });
  }

  return rows;
}

function projectResourceFileCompactionJobSummary(row) {
  return {
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    jobId: row.job_id,
    materializationId: row.materialization_id,
    projectId: row.project_id,
    resourceId: row.resource_id
  };
}

export function summarizeProjectResourceFileCompactionEnqueue(plan) {
  const plannedJobs = plan.plannedJobs ?? plan.jobs?.length ?? 0;
  const queuedJobs = plan.queuedJobs ?? 0;
  const skippedJobs = plan.skippedJobs ?? Math.max(0, plannedJobs - queuedJobs);
  const status = plannedJobs === 0
    ? "noop"
    : queuedJobs > 0
      ? "queued"
      : skippedJobs > 0
        ? "deduplicated"
        : "planned";
  return {
    enabled: Boolean(plan.enabled),
    mode: plan.enabled ? plan.mode ?? "dry-run" : "disabled",
    status,
    candidateCount: plan.candidateCount ?? plannedJobs,
    plannedJobs,
    queuedJobs,
    skippedJobs,
    jobs: plan.jobs ?? []
  };
}

export function summarizeProjectResourceFileBlobCleanupEnqueue(plan) {
  return summarizeProjectResourceFileCompactionEnqueue(plan);
}

export function projectResourceFileCompactionCandidates(storage) {
  return storage?.projectResourceFileCompaction?.candidates ?? [];
}

export function planProjectResourceFileCompactionJobs(storage, options = {}) {
  const rows = buildProjectResourceFileCompactionJobRows(projectResourceFileCompactionCandidates(storage), {
    now: options.now,
    priority: options.priority,
    createdBy: options.createdBy
  });
  return summarizeProjectResourceFileCompactionEnqueue({
    enabled: Boolean(options.enabled),
    mode: options.execute && options.enabled ? "apply" : "dry-run",
    candidateCount: rows.length,
    plannedJobs: rows.length,
    queuedJobs: 0,
    skippedJobs: 0,
    jobs: rows.map(projectResourceFileCompactionJobSummary)
  });
}

export function planProjectResourceFileBlobCleanupJobs(storage, options = {}) {
  const rows = buildProjectResourceFileBlobCleanupJobRows(projectResourceFileCompactionCandidates(storage), {
    now: options.now,
    priority: options.priority,
    createdBy: options.createdBy
  });
  return summarizeProjectResourceFileBlobCleanupEnqueue({
    enabled: Boolean(options.enabled),
    mode: options.execute && options.enabled ? "apply" : "dry-run",
    candidateCount: rows.length,
    plannedJobs: rows.length,
    queuedJobs: 0,
    skippedJobs: 0,
    jobs: rows.map(projectResourceFileCompactionJobSummary)
  });
}

function projectResourceFileCompactionJobInsertSql() {
  return `with rows as (
            select *
            from jsonb_to_recordset($1::jsonb) as rows(
              organization_id text,
              space_id text,
              namespace text,
              job_id text,
              materialization_id text,
              kind text,
              status text,
              target_kind text,
              project_id text,
              resource_id text,
              resource_type text,
              object_type_id text,
              object_set_id text,
              projection_id text,
              stream text,
              runtime_id text,
              priority integer,
              trigger text,
              requested_at text,
              queued_at text,
              started_at text,
              finished_at text,
              updated_at text,
              created_by text,
              worker_id text,
              lease_token text,
              lease_until text,
              input_snapshot_id text,
              input_checkpoint_seq bigint,
              output_kind text,
              output_dataset_id text,
              output_blob_ref text,
              output_project_id text,
              output_resource_id text,
              output_transaction_id text,
              output_snapshot_id text,
              progress jsonb,
              diagnostics jsonb,
              payload jsonb
            )
          )
          insert into platform_materialization_jobs
            (organization_id, space_id, namespace, job_id, materialization_id, kind, status, target_kind,
             project_id, resource_id, resource_type, object_type_id, object_set_id, projection_id, stream,
             runtime_id, priority, trigger, requested_at, queued_at, started_at, finished_at, updated_at,
             created_by, worker_id, lease_token, lease_until, input_snapshot_id, input_checkpoint_seq,
             output_kind, output_dataset_id, output_blob_ref, output_project_id, output_resource_id,
             output_transaction_id, output_snapshot_id, progress, diagnostics, payload)
          select rows.organization_id,
                 rows.space_id,
                 rows.namespace,
                 rows.job_id,
                 rows.materialization_id,
                 rows.kind,
                 rows.status,
                 rows.target_kind,
                 rows.project_id,
                 rows.resource_id,
                 rows.resource_type,
                 rows.object_type_id,
                 rows.object_set_id,
                 rows.projection_id,
                 rows.stream,
                 rows.runtime_id,
                 rows.priority,
                 rows.trigger,
                 rows.requested_at::timestamptz,
                 rows.queued_at::timestamptz,
                 rows.started_at::timestamptz,
                 rows.finished_at::timestamptz,
                 rows.updated_at::timestamptz,
                 rows.created_by,
                 rows.worker_id,
                 rows.lease_token,
                 rows.lease_until::timestamptz,
                 rows.input_snapshot_id,
                 rows.input_checkpoint_seq,
                 rows.output_kind,
                 rows.output_dataset_id,
                 rows.output_blob_ref,
                 rows.output_project_id,
                 rows.output_resource_id,
                 rows.output_transaction_id,
                 rows.output_snapshot_id,
                 rows.progress,
                 rows.diagnostics,
                 rows.payload
          from rows
          where rows.kind = 'project_resource_compaction'
            and rows.target_kind = 'project_resource'
            and not exists (
              select 1
              from platform_materialization_jobs existing
              where existing.organization_id = rows.organization_id
                and existing.space_id = rows.space_id
                and existing.namespace = rows.namespace
                and existing.kind = 'project_resource_compaction'
                and existing.materialization_id = rows.materialization_id
                and existing.status in ('queued', 'running')
            )
          on conflict (organization_id, space_id, namespace, job_id) do nothing
          returning job_id, materialization_id, project_id, resource_id`;
}

function projectResourceFileBlobCleanupJobInsertSql() {
  return projectResourceFileCompactionJobInsertSql()
    .replace("where rows.kind = 'project_resource_compaction'", "where rows.kind = 'project_resource_blob_cleanup'")
    .replace("and existing.kind = 'project_resource_compaction'", "and existing.kind = 'project_resource_blob_cleanup'");
}

export async function enqueueProjectResourceFileCompactionJobs(client, candidates, options = {}) {
  const rows = buildProjectResourceFileCompactionJobRows(candidates, {
    now: options.now,
    priority: options.priority,
    createdBy: options.createdBy
  });
  if (rows.length === 0) {
    return summarizeProjectResourceFileCompactionEnqueue({
      enabled: true,
      mode: "apply",
      candidateCount: 0,
      plannedJobs: 0,
      queuedJobs: 0,
      skippedJobs: 0,
      jobs: []
    });
  }

  const queuedJobs = await enqueueMaterializationJobRows(client, rows, {
    insertSql: projectResourceFileCompactionJobInsertSql(),
    mapQueuedRow: (row, group) => ({
      organizationId: group.organizationId,
      spaceId: group.spaceId,
      namespace: group.rows.find((candidate) => candidate.job_id === row.job_id)?.namespace ?? "foundry",
      jobId: row.job_id,
      materializationId: row.materialization_id,
      projectId: row.project_id,
      resourceId: row.resource_id
    })
  });

  return summarizeProjectResourceFileCompactionEnqueue({
    enabled: true,
    mode: "apply",
    candidateCount: rows.length,
    plannedJobs: rows.length,
    queuedJobs: queuedJobs.length,
    skippedJobs: Math.max(0, rows.length - queuedJobs.length),
    jobs: queuedJobs
  });
}

export async function enqueueProjectResourceFileBlobCleanupJobs(client, candidates, options = {}) {
  const rows = buildProjectResourceFileBlobCleanupJobRows(candidates, {
    now: options.now,
    priority: options.priority,
    createdBy: options.createdBy
  });
  if (rows.length === 0) {
    return summarizeProjectResourceFileBlobCleanupEnqueue({
      enabled: true,
      mode: "apply",
      candidateCount: 0,
      plannedJobs: 0,
      queuedJobs: 0,
      skippedJobs: 0,
      jobs: []
    });
  }

  const queuedJobs = await enqueueMaterializationJobRows(client, rows, {
    insertSql: projectResourceFileBlobCleanupJobInsertSql(),
    mapQueuedRow: (row, group) => ({
      organizationId: group.organizationId,
      spaceId: group.spaceId,
      namespace: group.rows.find((candidate) => candidate.job_id === row.job_id)?.namespace ?? "foundry",
      jobId: row.job_id,
      materializationId: row.materialization_id,
      projectId: row.project_id,
      resourceId: row.resource_id
    })
  });

  return summarizeProjectResourceFileBlobCleanupEnqueue({
    enabled: true,
    mode: "apply",
    candidateCount: rows.length,
    plannedJobs: rows.length,
    queuedJobs: queuedJobs.length,
    skippedJobs: Math.max(0, rows.length - queuedJobs.length),
    jobs: queuedJobs
  });
}
