import { randomUUID } from "node:crypto";

import {
  DEFAULT_DB_MAINTENANCE_CREATED_BY,
  DEFAULT_PLATFORM_NAMESPACE,
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  enqueueMaterializationJobRows,
  nonEmptyText
} from "./run_foundry_platform_db_maintenance_job_queue.mjs";

const projectionCompactionDefinitions = [
  {
    projectionId: "object-index",
    materializationId: "object-index:snapshots",
    kind: "object_index_compaction",
    targetKind: "projection",
    stream: "objects",
    tableNames: ["platform_object_index_snapshots"],
    rowPressure: [{
      tableName: "platform_dataset_kernel_primitives",
      minimumRows: 150_000,
      reason: "object_index_history_row_guard"
    }]
  },
  {
    projectionId: "workflow-lineage",
    materializationId: "workflow-lineage:project:all:resource:all:type:all",
    kind: "workflow_lineage_compaction",
    targetKind: "workflow_lineage",
    stream: "workflow-lineage",
    tableNames: [
      "platform_workflow_lineage_relationships",
      "platform_workflow_lineage_removed_edges"
    ]
  },
  {
    projectionId: "global-search",
    materializationId: "global-search:documents",
    kind: "global_search_compaction",
    targetKind: "global_search",
    stream: "global-search",
    tableNames: [
      "platform_global_search_snapshots",
      "platform_global_search_documents"
    ]
  },
  {
    projectionId: "resource-summary",
    materializationId: "resource-summary:global",
    kind: "resource_summary_compaction",
    targetKind: "resource_summary",
    stream: "resource-management",
    tableNames: ["platform_resource_management_summary_snapshots"]
  }
];

function projectionCompactionCandidates(storage) {
  const tablesByName = new Map((storage?.tables ?? []).map((table) => [table.table, table]));
  return projectionCompactionDefinitions.map((definition) => {
    const statusPressureTables = definition.tableNames
      .map((tableName) => tablesByName.get(tableName))
      .filter((table) => table?.present && (table.status === "attention" || table.status === "critical"));
    const rowPressureTables = (definition.rowPressure ?? [])
      .map((rule) => ({ rule, table: tablesByName.get(rule.tableName) }))
      .filter(({ rule, table }) => table?.present && table.rowEstimate >= rule.minimumRows);
    const pressureTables = [...new Map([
      ...statusPressureTables,
      ...rowPressureTables.map(({ table }) => table)
    ].map((table) => [table.table, table])).values()];
    return pressureTables.length
      ? {
          ...definition,
          status: "candidate",
          tables: pressureTables,
          reasons: [
            ...statusPressureTables.flatMap((table) =>
              (table.reasons?.length ? table.reasons : [table.status]).map((reason) => `${table.table}:${reason}`)
            ),
            ...rowPressureTables.map(({ rule, table }) => `${table.table}:${rule.reason}`)
          ]
        }
      : {
          ...definition,
          status: "ok",
          tables: [],
          reasons: []
        };
  }).filter((candidate) => candidate.status === "candidate");
}
function projectionCompactionJobDiagnostics(candidate) {
  return [
    `projectionId=${candidate.projectionId}`,
    `pressureTables=${candidate.tables.map((table) => table.table).join(",")}`,
    `reasons=${candidate.reasons.length ? candidate.reasons.join(",") : "storage_pressure"}`,
    ...candidate.tables.map((table) =>
      `${table.table}: rows=${table.rowEstimate} deadTuples=${table.deadTuples} totalBytes=${table.totalBytes}`
    )
  ];
}

export function buildProjectionCompactionJobRows(storage, options = {}) {
  const now = options.now ?? new Date().toISOString();
  const priority = Number.isFinite(Number(options.priority)) ? Math.floor(Number(options.priority)) : 0;
  const createdBy = nonEmptyText(options.createdBy, DEFAULT_DB_MAINTENANCE_CREATED_BY);
  const organizationId = nonEmptyText(options.organizationId, DEFAULT_PLATFORM_ORGANIZATION_ID);
  const spaceId = nonEmptyText(options.spaceId, DEFAULT_PLATFORM_SPACE_ID);
  const namespace = nonEmptyText(options.namespace, DEFAULT_PLATFORM_NAMESPACE);
  const rows = [];

  for (const [index, candidate] of projectionCompactionCandidates(storage).entries()) {
    const jobIdSuffix = typeof options.jobIdSuffix === "function"
      ? options.jobIdSuffix(candidate, index)
      : randomUUID();
    const job = {
      jobId: `${candidate.materializationId}:compact:${now}:${jobIdSuffix}`,
      materializationId: candidate.materializationId,
      kind: candidate.kind,
      status: "queued",
      target: {
        kind: candidate.targetKind,
        projectionId: candidate.projectionId,
        stream: candidate.stream
      },
      trigger: "scheduled",
      requestedAt: now,
      queuedAt: now,
      updatedAt: now,
      priority,
      createdBy,
      output: { kind: "projection" },
      progress: {
        phase: "queued",
        message: "queued by db:maintenance:run from projection storage diagnostics"
      },
      diagnostics: projectionCompactionJobDiagnostics(candidate)
    };
    rows.push({
      organization_id: organizationId,
      space_id: spaceId,
      namespace,
      job_id: job.jobId,
      materialization_id: job.materializationId,
      kind: job.kind,
      status: job.status,
      target_kind: job.target.kind,
      project_id: null,
      resource_id: null,
      resource_type: null,
      object_type_id: null,
      object_set_id: null,
      projection_id: job.target.projectionId,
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
      output_project_id: null,
      output_resource_id: null,
      output_transaction_id: null,
      output_snapshot_id: null,
      progress: job.progress,
      diagnostics: job.diagnostics,
      payload: job
    });
  }

  return rows;
}

function projectionCompactionJobSummary(row) {
  return {
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    jobId: row.job_id,
    materializationId: row.materialization_id,
    kind: row.kind,
    projectionId: row.projection_id
  };
}

export function summarizeProjectionCompactionEnqueue(plan) {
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

export function planProjectionCompactionJobs(storage, options = {}) {
  const rows = buildProjectionCompactionJobRows(storage, {
    organizationId: options.organizationId,
    spaceId: options.spaceId,
    namespace: options.namespace,
    now: options.now,
    priority: options.priority,
    createdBy: options.createdBy
  });
  return summarizeProjectionCompactionEnqueue({
    enabled: Boolean(options.enabled),
    mode: options.execute && options.enabled ? "apply" : "dry-run",
    candidateCount: rows.length,
    plannedJobs: rows.length,
    queuedJobs: 0,
    skippedJobs: 0,
    jobs: rows.map(projectionCompactionJobSummary)
  });
}

function projectionCompactionJobInsertSql() {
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
          where rows.kind in ('object_index_compaction', 'workflow_lineage_compaction', 'global_search_compaction', 'resource_summary_compaction')
            and rows.target_kind in ('projection', 'workflow_lineage', 'global_search', 'resource_summary')
            and not exists (
              select 1
              from platform_materialization_jobs existing
              where existing.organization_id = rows.organization_id
                and existing.space_id = rows.space_id
                and existing.namespace = rows.namespace
                and existing.kind = rows.kind
                and existing.materialization_id = rows.materialization_id
                and existing.status in ('queued', 'running')
            )
          on conflict (organization_id, space_id, namespace, job_id) do nothing
          returning job_id, materialization_id, kind, projection_id`;
}

export async function enqueueProjectionCompactionJobs(client, storage, options = {}) {
  const rows = buildProjectionCompactionJobRows(storage, {
    organizationId: options.organizationId,
    spaceId: options.spaceId,
    namespace: options.namespace,
    now: options.now,
    priority: options.priority,
    createdBy: options.createdBy
  });
  if (rows.length === 0) {
    return summarizeProjectionCompactionEnqueue({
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
    insertSql: projectionCompactionJobInsertSql(),
    mapQueuedRow: (row, group) => {
      const source = group.rows.find((candidate) => candidate.job_id === row.job_id);
      return {
        organizationId: group.organizationId,
        spaceId: group.spaceId,
        namespace: source?.namespace ?? "foundry",
        jobId: row.job_id,
        materializationId: row.materialization_id,
        kind: row.kind,
        projectionId: row.projection_id
      };
    }
  });

  return summarizeProjectionCompactionEnqueue({
    enabled: true,
    mode: "apply",
    candidateCount: rows.length,
    plannedJobs: rows.length,
    queuedJobs: queuedJobs.length,
    skippedJobs: Math.max(0, rows.length - queuedJobs.length),
    jobs: queuedJobs
  });
}
