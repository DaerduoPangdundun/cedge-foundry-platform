export const defaultProjectResourceFileCompactionThresholds = {
  transactionCount: 50,
  appendTransactionCount: 25,
  manifestRows: 10000,
  manifestToActiveViewRatio: 5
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

export function normalizeProjectResourceFileCompactionCandidate(
  row,
  thresholds = defaultProjectResourceFileCompactionThresholds
) {
  const transactionCount = numberValue(row.transaction_count);
  const appendTransactionCount = numberValue(row.append_transaction_count);
  const manifestRows = numberValue(row.manifest_file_rows);
  const activeRows = numberValue(row.active_file_rows);
  const manifestToActiveViewRatio = activeRows > 0 ? manifestRows / activeRows : null;
  const reasons = [];
  if (transactionCount >= thresholds.transactionCount) reasons.push("many_transactions");
  if (appendTransactionCount >= thresholds.appendTransactionCount) reasons.push("many_append_transactions");
  if (manifestRows >= thresholds.manifestRows) reasons.push("many_manifest_rows");
  if (activeRows > 0 && manifestToActiveViewRatio >= thresholds.manifestToActiveViewRatio && transactionCount > 1) {
    reasons.push("manifest_history_exceeds_active_view");
  }
  if (activeRows === 0 && manifestRows > 0) reasons.push("orphan_manifest_history");

  return {
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    projectId: row.project_id,
    resourceId: row.resource_id,
    status: reasons.length ? "candidate" : "ok",
    reasons,
    ...(row.history_compaction_blocked_reason ? { historyCompactionBlockedReason: row.history_compaction_blocked_reason } : {}),
    transactionCount,
    appendTransactionCount,
    manifestFileRows: manifestRows,
    activeFileRows: activeRows,
    manifestToActiveViewRatio,
    latestCommittedAt: nullableIso(row.latest_committed_at)
  };
}

export function summarizeProjectResourceFileCompaction(
  candidates,
  thresholds = defaultProjectResourceFileCompactionThresholds
) {
  const candidateRows = candidates.filter((candidate) => candidate.status === "candidate");
  return {
    status: candidateRows.length ? "attention" : "ok",
    thresholds,
    scannedResources: candidates.length,
    candidateCount: candidateRows.length,
    candidates: candidateRows
  };
}

export function projectResourceFileTablesPresent(tables) {
  const required = new Set([
    "platform_project_resource_files",
    "platform_project_resource_file_transactions",
    "platform_project_resource_file_manifests",
    "platform_resources",
    "platform_transactions"
  ]);
  for (const table of tables) {
    if (table.present) required.delete(table.table);
  }
  return required.size === 0;
}

export async function loadProjectResourceFileCompactionRows(client, limit) {
  const result = await client.query(
    `with transaction_summary as (
       select organization_id, space_id, namespace, project_id, resource_id,
              count(*)::integer as transaction_count,
              count(*) filter (where transaction_type = 'APPEND')::integer as append_transaction_count,
              max(committed_at) as latest_committed_at
       from platform_project_resource_file_transactions
       where status = 'committed'
       group by organization_id, space_id, namespace, project_id, resource_id
     ),
     manifest_summary as (
       select organization_id, space_id, namespace, project_id, resource_id,
              count(*)::integer as manifest_file_rows
       from platform_project_resource_file_manifests
       group by organization_id, space_id, namespace, project_id, resource_id
     ),
     active_summary as (
       select organization_id, space_id, namespace, project_id, resource_id,
              count(*)::integer as active_file_rows
       from platform_project_resource_files
       group by organization_id, space_id, namespace, project_id, resource_id
     )
     select tx.organization_id, tx.space_id, tx.namespace, tx.project_id, tx.resource_id,
            tx.transaction_count, tx.append_transaction_count,
            coalesce(manifest.manifest_file_rows, 0)::integer as manifest_file_rows,
            coalesce(active.active_file_rows, 0)::integer as active_file_rows,
            tx.latest_committed_at,
            case when resource.resource_id is null then 'missing_resource'
                 when resource.status in ('archived', 'deleted') then 'inactive_resource'
                 when resource.body ->> 'resourceType' = 'runtime-free-application' and (
                   coalesce(resource.body #> '{metadata,freeApplicationPublication}', 'null'::jsonb) <> 'null'::jsonb
                   or coalesce(resource.body #> '{metadata,freeApplicationPublicationHistory}', 'null'::jsonb)
                     not in ('null'::jsonb, '[]'::jsonb)
                 ) then 'published_application_history'
                 when exists (
                   select 1 from platform_transactions journal
                   where (journal.organization_id, journal.space_id, journal.namespace) =
                     (tx.organization_id, tx.space_id, tx.namespace)
                     and journal.area = 'object-edits'
                     and journal.stream = 'dataset:' || replace(tx.project_id, ':', '%3A') || ':' || replace(tx.resource_id, ':', '%3A')
                 ) then 'object_edit_journal_history'
            end as history_compaction_blocked_reason
     from transaction_summary tx
     left join manifest_summary manifest
       on manifest.organization_id = tx.organization_id
      and manifest.space_id = tx.space_id
      and manifest.namespace = tx.namespace
      and manifest.project_id = tx.project_id
      and manifest.resource_id = tx.resource_id
     left join active_summary active
       on active.organization_id = tx.organization_id
      and active.space_id = tx.space_id
      and active.namespace = tx.namespace
      and active.project_id = tx.project_id
      and active.resource_id = tx.resource_id
     left join platform_resources resource
       on (resource.organization_id, resource.space_id, resource.namespace, resource.project_id) =
          (tx.organization_id, tx.space_id, tx.namespace, tx.project_id)
      and resource.kind_id = 'platform.project-resource'
      and resource.resource_id = 'project-resource/' || tx.project_id || '/' || tx.resource_id
     where tx.transaction_count > 1
        or coalesce(manifest.manifest_file_rows, 0) > coalesce(active.active_file_rows, 0)
     order by history_compaction_blocked_reason asc nulls first,
              tx.transaction_count desc, coalesce(manifest.manifest_file_rows, 0) desc, tx.latest_committed_at asc
     limit $1`,
    [limit]
  );
  return result.rows;
}
