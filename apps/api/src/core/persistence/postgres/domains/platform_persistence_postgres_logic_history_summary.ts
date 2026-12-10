import pg from "pg";
import {
  createPlatformDatasetKernelLogicRunHistoryDigestAccumulator,
  createPlatformDatasetKernelLogicRunHistoryDigestAccumulatorFromContentDigest,
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  platformDatasetKernelDatasetRefFromLogicRunHistory,
  platformDatasetKernelLogicEvalRunContentDigestEntry,
  platformDatasetKernelLogicRunContentDigestEntry,
  platformDatasetKernelPrimitiveRecordId
} from "#shared/platform-dataset-kernel";
import type {
  PlatformLogicDraftListFilters,
  PlatformLogicRunHistorySummary,
  PlatformLogicRunHistorySummaryPending
} from "../../../../platform/logic/drafts/platform_logic_draft_persistence.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { withPostgresTenantClient } from "../platform_persistence_postgres_tenant.js";
import {
  LOGIC_EVAL_RUN_EXECUTION_KIND,
  LOGIC_RUN_EXECUTION_KIND,
  logicEvalRunExecutionId,
  logicRunExecutionId
} from "./platform_persistence_postgres_logic_draft_writes.js";

export const POSTGRES_LOGIC_HISTORY_SUMMARY_PAGE_SIZE = 1_024;

interface LogicHistoryDigestRow extends pg.QueryResultRow {
  kind_id: string;
  cursor_id: string;
  record_id: string | null;
  digest_entry: string | null;
}

interface LogicHistoryCursor {
  kindId: string;
  executionId: string;
}

export async function summarizePostgresLogicRunHistory(options: {
  pool: pg.Pool;
  namespace: string;
  filters?: PlatformLogicDraftListFilters;
  pending?: PlatformLogicRunHistorySummaryPending;
}): Promise<PlatformLogicRunHistorySummary> {
  const filters = options.filters ?? {};
  const tenant = platformTenantScope(filters);
  return withPostgresTenantClient(options.pool, tenant, async (client) => {
    let transactionStarted = false;
    try {
      await client.query("begin transaction isolation level repeatable read read only");
      transactionStarted = true;
      const summary = await summarizeFromPages(client, {
        namespace: options.namespace,
        filters,
        pending: options.pending ?? {}
      });
      await client.query("commit");
      transactionStarted = false;
      return summary;
    } catch (error) {
      if (transactionStarted) {
        try {
          await client.query("rollback");
        } catch {
          // Preserve the scan failure; connection cleanup will discard an unusable client.
        }
      }
      throw error;
    }
  });
}

async function summarizeFromPages(
  client: pg.PoolClient,
  options: {
    namespace: string;
    filters: PlatformLogicDraftListFilters;
    pending: PlatformLogicRunHistorySummaryPending;
  }
): Promise<PlatformLogicRunHistorySummary> {
  const pendingRuns = pendingRunDigestEntries(options.pending);
  const pendingEvalRuns = pendingEvalRunDigestEntries(options.pending);
  const seenPendingRuns = new Set<string>();
  const seenPendingEvalRuns = new Set<string>();
  const incremental = await summarizeFromCurrentActiveView(
    client,
    options.namespace,
    options.filters,
    pendingRuns,
    pendingEvalRuns
  );
  if (incremental) return incremental;
  const accumulator = createPlatformDatasetKernelLogicRunHistoryDigestAccumulator();
  let persistedRowCount = 0;
  let cursor: LogicHistoryCursor | undefined;

  while (true) {
    const rows = await readHistoryDigestPage(client, options.namespace, options.filters, cursor);
    for (const row of rows) {
      assertHistoryDigestRow(row);
      persistedRowCount += 1;
      if (row.kind_id === LOGIC_RUN_EXECUTION_KIND) {
        if (pendingRuns.has(row.record_id)) seenPendingRuns.add(row.record_id);
        else accumulator.addRunEntry(row.digest_entry);
      } else {
        if (pendingEvalRuns.has(row.record_id)) seenPendingEvalRuns.add(row.record_id);
        else accumulator.addEvalRunEntry(row.digest_entry);
      }
    }
    if (rows.length < POSTGRES_LOGIC_HISTORY_SUMMARY_PAGE_SIZE) break;
    const last = rows.at(-1)!;
    const nextCursor = { kindId: last.kind_id, executionId: last.cursor_id };
    if (cursor?.kindId === nextCursor.kindId && cursor.executionId === nextCursor.executionId) {
      throw new Error("PostgreSQL Logic history summary cursor did not advance");
    }
    cursor = nextCursor;
  }

  for (const entry of pendingRuns.values()) accumulator.addRunEntry(entry);
  for (const entry of pendingEvalRuns.values()) accumulator.addEvalRunEntry(entry);
  return {
    rowCount: persistedRowCount
      + pendingRuns.size
      + pendingEvalRuns.size
      - seenPendingRuns.size
      - seenPendingEvalRuns.size,
    contentDigest: accumulator.contentDigest()
  };
}

async function summarizeFromCurrentActiveView(
  client: pg.PoolClient,
  namespace: string,
  filters: PlatformLogicDraftListFilters,
  pendingRuns: Map<string, string>,
  pendingEvalRuns: Map<string, string>
): Promise<PlatformLogicRunHistorySummary | null> {
  const contentDigest = await readCurrentLogicHistoryContentDigest(client, namespace, filters);
  if (!contentDigest) return null;
  const accumulator = createPlatformDatasetKernelLogicRunHistoryDigestAccumulatorFromContentDigest(contentDigest);
  if (!accumulator) return null;
  const persisted = await readPendingHistoryDigestEntries(
    client,
    namespace,
    filters,
    pendingRuns,
    pendingEvalRuns
  );
  for (const row of persisted) {
    assertHistoryDigestRow(row);
    if (row.kind_id === LOGIC_RUN_EXECUTION_KIND && pendingRuns.has(row.record_id)) {
      accumulator.removeRunEntry(row.digest_entry);
    } else if (row.kind_id === LOGIC_EVAL_RUN_EXECUTION_KIND && pendingEvalRuns.has(row.record_id)) {
      accumulator.removeEvalRunEntry(row.digest_entry);
    }
  }
  for (const entry of pendingRuns.values()) accumulator.addRunEntry(entry);
  for (const entry of pendingEvalRuns.values()) accumulator.addEvalRunEntry(entry);
  return {
    rowCount: accumulator.runCount + accumulator.evalRunCount,
    contentDigest: accumulator.contentDigest()
  };
}

async function readCurrentLogicHistoryContentDigest(
  client: pg.PoolClient,
  namespace: string,
  filters: PlatformLogicDraftListFilters
): Promise<string | null> {
  const tenant = platformTenantScope(filters);
  const dataset = platformDatasetKernelDatasetRefFromLogicRunHistory(filters);
  const viewId = `logic-run-history:active-view:${dataset.datasetId}`;
  const primitiveId = platformDatasetKernelPrimitiveRecordId("active_view", { dataset, viewId });
  const result = await client.query<{ content_digest: string | null }>(
    `select payload ->> 'contentDigest' as content_digest
     from platform_dataset_kernel_primitives
     where organization_id = $1 and space_id = $2 and namespace = $3
       and primitive_type = $4 and primitive_id = $5
     limit 1`,
    [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view,
      primitiveId
    ]
  );
  return result.rows[0]?.content_digest ?? null;
}

async function readPendingHistoryDigestEntries(
  client: pg.PoolClient,
  namespace: string,
  filters: PlatformLogicDraftListFilters,
  pendingRuns: Map<string, string>,
  pendingEvalRuns: Map<string, string>
): Promise<LogicHistoryDigestRow[]> {
  const executionIds = [
    ...Array.from(pendingRuns.keys(), logicRunExecutionId),
    ...Array.from(pendingEvalRuns.keys(), logicEvalRunExecutionId)
  ];
  if (!executionIds.length) return [];
  const tenant = platformTenantScope(filters);
  const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, executionIds];
  const where = [
    "organization_id = $1",
    "space_id = $2",
    "namespace = $3",
    "execution_id = any($4::text[])"
  ];
  if (filters.projectId) {
    params.push(filters.projectId);
    where.push(`project_id = $${params.length}`);
  }
  if (filters.resourceId) {
    params.push(filters.resourceId);
    where.push(`resource_id = $${params.length}`);
  }
  const result = await client.query<LogicHistoryDigestRow>(
    `select kind_id,
            execution_id as cursor_id,
            metadata ->> 'logicHistoryRecordId' as record_id,
            metadata ->> 'logicHistoryDigestEntry' as digest_entry
     from platform_executions
     where ${where.join(" and ")}`,
    params
  );
  return result.rows;
}

async function readHistoryDigestPage(
  client: pg.PoolClient,
  namespace: string,
  filters: PlatformLogicDraftListFilters,
  cursor?: LogicHistoryCursor
): Promise<LogicHistoryDigestRow[]> {
  const tenant = platformTenantScope(filters);
  const params: unknown[] = [
    tenant.organizationId,
    tenant.spaceId,
    namespace
  ];
  const where = [
    "organization_id = $1",
    "space_id = $2",
    "namespace = $3",
    `kind_id in ('${LOGIC_RUN_EXECUTION_KIND}', '${LOGIC_EVAL_RUN_EXECUTION_KIND}')`
  ];
  if (filters.projectId) {
    params.push(filters.projectId);
    where.push(`project_id = $${params.length}`);
  }
  if (filters.resourceId) {
    params.push(filters.resourceId);
    where.push(`resource_id = $${params.length}`);
  }
  if (cursor) {
    params.push(cursor.kindId, cursor.executionId);
    where.push(`(kind_id, execution_id) > ($${params.length - 1}, $${params.length})`);
  }
  params.push(POSTGRES_LOGIC_HISTORY_SUMMARY_PAGE_SIZE);
  const result = await client.query<LogicHistoryDigestRow>(
    `select kind_id,
            execution_id as cursor_id,
            metadata ->> 'logicHistoryRecordId' as record_id,
            metadata ->> 'logicHistoryDigestEntry' as digest_entry
     from platform_executions
     where ${where.join(" and ")}
     order by kind_id, execution_id
     limit $${params.length}`,
    params
  );
  return result.rows;
}

function assertHistoryDigestRow(
  row: LogicHistoryDigestRow
): asserts row is LogicHistoryDigestRow & { record_id: string; digest_entry: string } {
  if (row.record_id && row.digest_entry) return;
  throw new Error(
    `PostgreSQL Logic history digest metadata is missing for ${row.kind_id}/${row.cursor_id}`
  );
}

function pendingRunDigestEntries(
  pending: PlatformLogicRunHistorySummaryPending
): Map<string, string> {
  const entries = new Map<string, string>();
  if (pending.run) {
    entries.set(pending.run.runId, platformDatasetKernelLogicRunContentDigestEntry(pending.run));
  }
  for (const run of pending.runs ?? []) {
    entries.set(run.runId, platformDatasetKernelLogicRunContentDigestEntry(run));
  }
  return entries;
}

function pendingEvalRunDigestEntries(
  pending: PlatformLogicRunHistorySummaryPending
): Map<string, string> {
  const entries = new Map<string, string>();
  if (pending.evalRun) {
    entries.set(
      pending.evalRun.evalRunId,
      platformDatasetKernelLogicEvalRunContentDigestEntry(pending.evalRun)
    );
  }
  for (const evalRun of pending.evalRuns ?? []) {
    entries.set(
      evalRun.evalRunId,
      platformDatasetKernelLogicEvalRunContentDigestEntry(evalRun)
    );
  }
  return entries;
}
