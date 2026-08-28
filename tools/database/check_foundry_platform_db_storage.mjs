import {
  isStorageStatusMainModule,
  runPostgresStorageStatusCli
} from "./check_foundry_platform_db_storage_cli.mjs";
import {
  loadObjectIndexDeltaHealth,
  normalizeObjectIndexDeltaHealth,
  objectIndexDeltaTablesPresent,
  objectIndexStorageWatchTables
} from "./check_foundry_platform_db_storage_object_index.mjs";
import {
  defaultDataConnectionMirrorChurnThresholds,
  loadDataConnectionMirrorChurnRows,
  normalizeDataConnectionMirrorChurnCandidate,
  resolveDataConnectionMirrorRetentionPolicy,
  summarizeDataConnectionMirrorChurn
} from "./check_foundry_platform_db_storage_data_connection.mjs";
import {
  readPostgresStorageFootprint
} from "./check_foundry_platform_db_storage_footprint.mjs";
import {
  readPostgresTempIo
} from "./check_foundry_platform_db_storage_temp_io.mjs";
import {
  readPostgresHostStorage
} from "./check_foundry_platform_db_storage_host.mjs";
import {
  buildPostgresStorageSummary,
  skippedHostStorageSummary
} from "./check_foundry_platform_db_storage_summary.mjs";
import {
  readPostgresWalStorage
} from "./check_foundry_platform_db_storage_wal.mjs";
import {
  defaultProjectResourceFileCompactionThresholds,
  loadProjectResourceFileCompactionRows,
  normalizeProjectResourceFileCompactionCandidate,
  projectResourceFileTablesPresent,
  summarizeProjectResourceFileCompaction
} from "./check_foundry_platform_db_storage_project_files.mjs";

export {
  defaultDataConnectionMirrorChurnThresholds,
  normalizeDataConnectionMirrorChurnCandidate,
  resolveDataConnectionMirrorRetentionPolicy,
  summarizeDataConnectionMirrorChurn
};
export {
  defaultProjectResourceFileCompactionThresholds,
  normalizeProjectResourceFileCompactionCandidate,
  summarizeProjectResourceFileCompaction
};

export const storageWatchTables = [
  {
    table: "platform_dataset_kernel_primitives",
    area: "dataset-kernel",
    purpose: "governed Dataset Kernel primitive store"
  },
  {
    table: "platform_dataset_kernel_projection_heads",
    area: "dataset-kernel",
    purpose: "bounded current Dataset Kernel projection heads"
  },
  {
    table: "platform_events",
    area: "core",
    purpose: "append-only control-plane events"
  },
  {
    table: "platform_transactions",
    area: "core",
    purpose: "append-only transaction and projection stream ledger with inline legacy or content-addressed payload references"
  },
  {
    table: "platform_transaction_payload_blobs",
    area: "core",
    purpose: "tenant-scoped content-addressed transaction payloads retained by live ledger rows and safely rehydrated for archived idempotency receipts"
  },
  {
    table: "platform_tool_results",
    area: "core-audit",
    purpose: "retention-governed full raw tool execution audit results"
  },
  {
    table: "platform_projection_checkpoints",
    area: "projection",
    purpose: "projection checkpoint state"
  },
  {
    table: "platform_projection_leases",
    area: "projection",
    purpose: "projection worker leases"
  },
  {
    table: "platform_auth_users",
    area: "auth",
    purpose: "identity user directory"
  },
  {
    table: "platform_auth_groups",
    area: "auth",
    purpose: "identity group directory"
  },
  {
    table: "platform_auth_user_group_memberships",
    area: "auth",
    purpose: "identity user-group membership projection"
  },
  {
    table: "platform_auth_sessions",
    area: "auth",
    purpose: "identity session history"
  },
  {
    table: "platform_auth_events",
    area: "auth",
    purpose: "identity audit event history"
  },
  {
    table: "platform_auth_service_accounts",
    area: "auth",
    purpose: "identity service account directory"
  },
  {
    table: "platform_auth_api_keys",
    area: "auth",
    purpose: "identity API key state"
  },
  {
    table: "platform_project_resource_search_projection",
    area: "projects",
    purpose: "rebuildable project resource search projection"
  },
  {
    table: "platform_project_resource_files",
    area: "project-files",
    purpose: "project resource file active view"
  },
  {
    table: "platform_project_resource_file_transactions",
    area: "project-files",
    purpose: "project resource file transaction history"
  },
  {
    table: "platform_project_resource_file_transaction_refs",
    area: "project-files",
    purpose: "project resource file transaction idempotency refs"
  },
  {
    table: "platform_project_resource_file_manifests",
    area: "project-files",
    purpose: "project resource file transaction manifests"
  },
  {
    table: "platform_marketplace_catalog_projection",
    area: "marketplace",
    purpose: "bounded current Marketplace catalog projection; publication history remains in Foundry Config"
  },
  {
    table: "platform_marketplace_installations",
    area: "marketplace",
    purpose: "current Marketplace installation ledger; terminal history remains subject to governed retention"
  },
  {
    table: "platform_resources",
    area: "resource-kernel",
    purpose: "current resource heads, including Marketplace and Foundry Config publication bodies"
  },
  {
    table: "platform_ontology_definitions",
    area: "ontology",
    purpose: "draft and published ontology definition history"
  },
  {
    table: "platform_resource_versions",
    area: "resource-kernel",
    purpose: "immutable resource version history; terminal project-resource history is retention-governed and active history requires dedicated compaction"
  },
  {
    table: "platform_pipeline_version_control_heads",
    area: "pipeline-version-control",
    purpose: "bounded current Pipeline version-control settings and optimistic state revision"
  },
  {
    table: "platform_pipeline_version_control_workspaces",
    area: "pipeline-version-control",
    purpose: "content-addressed and de-duplicated Pipeline workspace payloads"
  },
  {
    table: "platform_pipeline_version_control_revisions",
    area: "pipeline-version-control",
    purpose: "immutable bounded Pipeline revision identities referencing de-duplicated workspaces"
  },
  {
    table: "platform_pipeline_version_control_branches",
    area: "pipeline-version-control",
    purpose: "current bounded Pipeline branch heads"
  },
  {
    table: "platform_pipeline_version_control_proposals",
    area: "pipeline-version-control",
    purpose: "bounded governed Pipeline proposal lifecycle"
  },
  {
    table: "platform_pipeline_version_control_fallbacks",
    area: "pipeline-version-control",
    purpose: "ordered bounded Pipeline branch fallback rules"
  },
  {
    table: "platform_data_connection_writeback_proposals",
    area: "data-connection",
    purpose: "governed connector writeback proposal queue"
  },
  {
    table: "platform_data_connection_sync_schedules",
    area: "data-connection",
    purpose: "connector sync schedule queue"
  },
  {
    table: "platform_data_connection_source_mirrors",
    area: "data-connection",
    purpose: "source-to-dataset mirror binding and current mirror health"
  },
  {
    table: "platform_data_connection_source_mirror_checkpoints",
    area: "data-connection",
    purpose: "source mirror checkpoint and replay state"
  },
  {
    table: "platform_data_connection_mirror_generations",
    area: "data-connection",
    purpose: "immutable source mirror generation manifests"
  },
  {
    table: "platform_data_connection_mirror_generation_rows",
    area: "data-connection",
    purpose: "immutable source mirror generation rows"
  },
  {
    table: "platform_data_connection_mirror_generation_events",
    area: "data-connection",
    purpose: "generation-bound changed-row and delete proofs"
  },
  {
    table: "platform_data_connection_mirror_heads",
    area: "data-connection",
    purpose: "authoritative active-generation pointers"
  },
  {
    table: "platform_data_connection_mirror_schema_snapshots",
    area: "data-connection",
    purpose: "source mirror schema history"
  },
  {
    table: "platform_data_connection_mirror_schema_reviews",
    area: "data-connection",
    purpose: "source mirror schema governance review history"
  },
  ...objectIndexStorageWatchTables,
  {
    table: "platform_object_set_members",
    area: "object-sets",
    purpose: "materialized object set membership"
  },
  {
    table: "platform_global_search_snapshots",
    area: "global-search",
    purpose: "global search projection snapshots"
  },
  {
    table: "platform_global_search_documents",
    area: "global-search",
    purpose: "global search projected documents"
  },
  {
    table: "platform_agent_jobs",
    area: "agents",
    purpose: "agent job current state and queue"
  },
  {
    table: "platform_agent_runtime_sessions",
    area: "agents",
    purpose: "ephemeral Agent runtime session lifecycle state"
  },
  {
    table: "platform_agent_runtime_session_files",
    area: "agents",
    purpose: "ephemeral Agent runtime session file metadata"
  },
  {
    table: "platform_agent_job_terminal_history",
    area: "agents",
    purpose: "agent job terminal history"
  },
  {
    table: "platform_agent_runtime_dynamic_nodes",
    area: "agents",
    purpose: "agent runtime dynamic node active queue"
  },
  {
    table: "platform_agent_runtime_dynamic_node_terminal_history",
    area: "agents",
    purpose: "agent runtime dynamic node terminal evidence"
  },
  {
    table: "platform_execution_kinds",
    area: "execution-kernel",
    purpose: "execution kind catalog"
  },
  {
    table: "platform_executions",
    area: "execution-kernel",
    purpose: "shared execution heads with inline legacy or content-addressed body references"
  },
  {
    table: "platform_execution_payload_blobs",
    area: "execution-kernel",
    purpose: "tenant-scoped content-addressed execution and attempt bodies"
  },
  {
    table: "platform_execution_attempt_refs",
    area: "execution-kernel",
    purpose: "shared execution attempt routing"
  },
  {
    table: "platform_execution_attempts",
    area: "execution-kernel",
    purpose: "shared partitioned execution attempt history"
  },
  {
    table: "platform_execution_leases",
    area: "execution-kernel",
    purpose: "execution worker leases and fencing"
  },
  {
    table: "platform_execution_idempotency",
    area: "execution-kernel",
    purpose: "execution request idempotency"
  },
  {
    table: "platform_execution_outbox",
    area: "execution-kernel",
    purpose: "execution delivery outbox"
  },
  {
    table: "platform_memory_entries",
    area: "memory",
    purpose: "long-term memory entries"
  },
  {
    table: "platform_memory_proposals",
    area: "memory",
    purpose: "long-term memory proposal history"
  },
  {
    table: "platform_workflow_lineage_relationships",
    area: "workflow-lineage",
    purpose: "workflow lineage active relationship projection"
  },
  {
    table: "platform_workflow_lineage_relationship_tombstones",
    area: "workflow-lineage",
    purpose: "workflow lineage deleted relationship tombstone history"
  },
  {
    table: "platform_workflow_lineage_removed_edges",
    area: "workflow-lineage",
    purpose: "workflow lineage removed-edge projection"
  },
  {
    table: "platform_workflow_lineage_removed_edge_tombstones",
    area: "workflow-lineage",
    purpose: "workflow lineage inactive removed-edge tombstone history"
  },
  {
    table: "platform_resource_management_aip_usage",
    area: "resource-management",
    purpose: "AIP usage telemetry records"
  },
  {
    table: "platform_resource_management_usage_records",
    area: "resource-management",
    purpose: "usage and cost telemetry records"
  },
  {
    table: "platform_resource_management_budgets",
    area: "resource-management",
    purpose: "resource budget control records"
  },
  {
    table: "platform_resource_management_anomaly_detectors",
    area: "resource-management",
    purpose: "resource anomaly detector control records"
  },
  {
    table: "platform_resource_management_resource_queues",
    area: "resource-management",
    purpose: "resource queue capacity records"
  },
  {
    table: "platform_resource_management_summary_snapshots",
    area: "resource-management",
    purpose: "resource management summary projection snapshots"
  },
  {
    table: "platform_memory_ingest_jobs",
    area: "memory",
    purpose: "long-turn memory ingest job state"
  },
  {
    table: "platform_memory_ingest_job_queue",
    area: "memory",
    purpose: "long-turn memory ingest queue pointers"
  },
  {
    table: "platform_governed_write_proposals",
    area: "governed-write",
    purpose: "governed write proposal queue"
  },
  {
    table: "platform_governed_write_execution_outbox",
    area: "governed-write",
    purpose: "governed write execution outbox"
  },
  {
    table: "platform_agent_context_compactions",
    area: "agents",
    purpose: "agent context compaction packets"
  },
  {
    table: "platform_agent_scheduler_fairness",
    area: "agents",
    purpose: "agent scheduler fairness state"
  },
  {
    table: "platform_agent_provider_usage_state",
    area: "agents",
    purpose: "agent provider usage state"
  },
  {
    table: "platform_subscriptions",
    area: "billing",
    purpose: "current subscription state"
  },
  {
    table: "platform_subscription_checkout_intents",
    area: "billing",
    purpose: "subscription checkout intent state"
  }
];

export const defaultStorageThresholds = {
  warnTotalBytes: 5 * 1024 * 1024 * 1024,
  criticalTotalBytes: 50 * 1024 * 1024 * 1024,
  warnDeadTupleRatio: 0.2,
  criticalDeadTupleRatio: 0.5,
  minDeadTuplesForRatio: 10000,
  warnIndexToTableRatio: 3,
  minIndexBytesForRatio: 1024 * 1024 * 1024,
  warnEmptyIndexBytes: 4 * 1024 * 1024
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

export function normalizeStorageTableRow(row, definition, thresholds = defaultStorageThresholds) {
  const tableBytes = numberValue(row.table_bytes);
  const heapBytes = numberValue(row.heap_bytes, tableBytes);
  const indexBytes = numberValue(row.index_bytes);
  const totalBytes = numberValue(row.total_bytes);
  const liveTuples = numberValue(row.live_tuples);
  const deadTuples = numberValue(row.dead_tuples);
  const present = row.present !== false && Boolean(row.table_name);
  const deadTupleRatio = liveTuples + deadTuples > 0 ? deadTuples / (liveTuples + deadTuples) : 0;
  const indexToTableRatio = tableBytes > 0 ? indexBytes / tableBytes : null;
  const reasons = [];
  let status = "ok";

  if (!present) {
    status = "missing";
    reasons.push("missing_table");
  } else {
    if (totalBytes >= thresholds.criticalTotalBytes) reasons.push("critical_total_bytes");
    else if (totalBytes >= thresholds.warnTotalBytes) reasons.push("large_total_bytes");

    if (deadTuples >= thresholds.minDeadTuplesForRatio && deadTupleRatio >= thresholds.criticalDeadTupleRatio) {
      reasons.push("critical_dead_tuple_ratio");
    } else if (deadTuples >= thresholds.minDeadTuplesForRatio && deadTupleRatio >= thresholds.warnDeadTupleRatio) {
      reasons.push("high_dead_tuple_ratio");
    }

    if (liveTuples === 0 && indexBytes >= (thresholds.warnEmptyIndexBytes ?? Number.POSITIVE_INFINITY)) {
      reasons.push("large_empty_index_allocation");
    } else if (
      indexToTableRatio !== null &&
      indexBytes >= thresholds.minIndexBytesForRatio &&
      indexToTableRatio >= thresholds.warnIndexToTableRatio
    ) {
      reasons.push("high_index_to_table_ratio");
    }

    if (reasons.some((reason) => reason.startsWith("critical_"))) status = "critical";
    else if (reasons.length) status = "attention";
  }

  return {
    table: definition.table,
    area: definition.area,
    purpose: definition.purpose,
    present,
    status,
    reasons,
    rowEstimate: liveTuples,
    deadTuples,
    deadTupleRatio,
    heapBytes,
    tableBytes,
    indexBytes,
    totalBytes,
    toastAndAuxiliaryBytes: Math.max(0, tableBytes - heapBytes),
    indexToTableRatio,
    lastVacuum: nullableIso(row.last_vacuum),
    lastAutovacuum: nullableIso(row.last_autovacuum),
    lastAnalyze: nullableIso(row.last_analyze),
    lastAutoanalyze: nullableIso(row.last_autoanalyze)
  };
}

export function normalizeStorageTables(rows, definitions = storageWatchTables, thresholds = defaultStorageThresholds) {
  const rowsByTable = new Map(rows.map((row) => [row.table_name, row]));
  return definitions.map((definition) => normalizeStorageTableRow(
    rowsByTable.get(definition.table) ?? { table_name: definition.table, present: false },
    definition,
    thresholds
  ));
}

export function summarizeStorageTables(tables) {
  const presentTables = tables.filter((table) => table.present);
  const missingTables = tables.filter((table) => !table.present);
  const attentionTables = tables.filter((table) => table.status === "attention");
  const criticalTables = tables.filter((table) => table.status === "critical" || table.status === "missing");
  return {
    status: criticalTables.length ? "critical" : attentionTables.length ? "attention" : "ok",
    watchedTables: tables.length,
    presentTables: presentTables.length,
    missingTables: missingTables.length,
    attentionTables: attentionTables.length,
    criticalTables: criticalTables.length,
    rowEstimate: tables.reduce((total, table) => total + table.rowEstimate, 0),
    deadTuples: tables.reduce((total, table) => total + table.deadTuples, 0),
    tableBytes: tables.reduce((total, table) => total + table.tableBytes, 0),
    indexBytes: tables.reduce((total, table) => total + table.indexBytes, 0),
    totalBytes: tables.reduce((total, table) => total + table.totalBytes, 0)
  };
}

export function summarizeStorageStatus(
  tableSummary,
  projectResourceFileCompaction,
  dataConnectionMirrorChurn = { status: "ok" },
  objectIndexDeltaHealth = { status: "ok" },
  walStorage = { status: "ok" },
  hostStorage = { status: "ok" },
  tempIo = { effectiveStatus: "ok" }
) {
  if (tableSummary.status === "critical") return "critical";
  if (dataConnectionMirrorChurn.status === "critical") return "critical";
  if (objectIndexDeltaHealth.status === "critical") return "critical";
  if (walStorage.status === "critical") return "critical";
  if (hostStorage.status === "critical") return "critical";
  if (tempIo.effectiveStatus === "critical") return "critical";
  if (
    tableSummary.status === "attention" ||
    projectResourceFileCompaction.status === "attention" ||
    dataConnectionMirrorChurn.status === "attention" ||
    objectIndexDeltaHealth.status === "attention" ||
    walStorage.status === "attention" ||
    hostStorage.status === "attention" ||
    tempIo.effectiveStatus === "attention"
  ) return "attention";
  return "ok";
}

async function loadDatabaseStorageTableRows(client) {
  const result = await client.query(
    `with watched(table_name) as (
       select unnest($1::text[])
     )
     select watched.table_name,
            cls.oid is not null as present,
            case when partitioned.partrelid is not null
              then coalesce(children.child_live_tuples, 0)::bigint
              else greatest(coalesce(stats.n_live_tup, 0)::numeric, greatest(coalesce(cls.reltuples, 0), 0))::bigint
            end as live_tuples,
            case when partitioned.partrelid is not null
              then coalesce(children.child_dead_tuples, 0)::bigint
              else coalesce(stats.n_dead_tup, 0)::bigint
            end as dead_tuples,
            case when partitioned.partrelid is not null then children.last_vacuum else stats.last_vacuum end as last_vacuum,
            case when partitioned.partrelid is not null then children.last_autovacuum else stats.last_autovacuum end as last_autovacuum,
            case when partitioned.partrelid is not null then children.last_analyze else stats.last_analyze end as last_analyze,
            case when partitioned.partrelid is not null then children.last_autoanalyze else stats.last_autoanalyze end as last_autoanalyze,
            case when partitioned.partrelid is null
              then case when cls.oid is null then 0 else pg_relation_size(cls.oid) end
              else coalesce(children.heap_bytes, 0)
            end::bigint as heap_bytes,
            case when partitioned.partrelid is null
              then case when cls.oid is null then 0 else pg_table_size(cls.oid) end
              else coalesce(children.table_bytes, 0)
            end::bigint as table_bytes,
            case when partitioned.partrelid is null
              then case when cls.oid is null then 0 else pg_indexes_size(cls.oid) end
              else coalesce(children.index_bytes, 0)
            end::bigint as index_bytes,
            case when partitioned.partrelid is null
              then case when cls.oid is null then 0 else pg_total_relation_size(cls.oid) end
              else coalesce(children.total_bytes, 0)
            end::bigint as total_bytes
     from watched
     left join pg_namespace namespace
       on namespace.nspname = current_schema()
     left join pg_class cls
      on cls.relname = watched.table_name
      and cls.relnamespace = namespace.oid
      and cls.relkind in ('r', 'p')
     left join pg_partitioned_table partitioned
       on partitioned.partrelid = cls.oid
     left join pg_stat_user_tables stats
       on stats.relid = cls.oid
     left join lateral (
       select coalesce(sum(
                greatest(coalesce(child_stats.n_live_tup, 0)::numeric, greatest(coalesce(child.reltuples, 0), 0))
              ), 0)::bigint as child_live_tuples,
              coalesce(sum(coalesce(child_stats.n_dead_tup, 0)), 0)::bigint as child_dead_tuples,
              max(child_stats.last_vacuum) as last_vacuum,
              max(child_stats.last_autovacuum) as last_autovacuum,
              max(child_stats.last_analyze) as last_analyze,
              max(child_stats.last_autoanalyze) as last_autoanalyze,
              coalesce(sum(pg_relation_size(child.oid)), 0)::bigint as heap_bytes,
              coalesce(sum(pg_table_size(child.oid)), 0)::bigint as table_bytes,
              coalesce(sum(pg_indexes_size(child.oid)), 0)::bigint as index_bytes,
              coalesce(sum(pg_total_relation_size(child.oid)), 0)::bigint as total_bytes
       from pg_inherits
       join pg_class child
         on child.oid = pg_inherits.inhrelid
       left join pg_stat_user_tables child_stats
         on child_stats.relid = child.oid
       where inhparent = cls.oid
     ) children on true
     order by total_bytes desc, watched.table_name asc`,
    [storageWatchTables.map((table) => table.table)]
  );
  return result.rows;
}

export async function readPostgresStorageStatus(client, options = {}) {
  const candidateLimit = Math.max(1, Math.min(Number(options.candidateLimit ?? 25), 250));
  const areaByTable = new Map(storageWatchTables.map((definition) => [definition.table, definition.area]));
  const tableRows = await loadDatabaseStorageTableRows(client);
  const footprint = await readPostgresStorageFootprint(client, {
    relationLimit: options.relationLimit ?? 250,
    areaByTable
  });
  const tempIo = await readPostgresTempIo(client, {
    limit: options.tempIoLimit ?? 20,
    transactionSavepoint: options.optionalQuerySavepoints === true
  });
  const walStorage = await readPostgresWalStorage(client);
  const hostStorage = await readPostgresHostStorage(client, {
    connectionString: options.connectionString,
    requireDiskEvidence: options.requireHostDisk,
    skipDiskEvidence: options.skipHostStorage === true || !options.connectionString
  });
  const tables = normalizeStorageTables(tableRows);
  const tableSummary = summarizeStorageTables(tables);
  const compactionRows = projectResourceFileTablesPresent(tables)
    ? await loadProjectResourceFileCompactionRows(client, candidateLimit)
    : [];
  const compaction = summarizeProjectResourceFileCompaction(
    compactionRows.map((row) => normalizeProjectResourceFileCompactionCandidate(row))
  );
  const dataConnectionTablesPresent = [
    "platform_data_connection_sync_schedules",
    "platform_data_connection_source_mirrors",
    "platform_data_connection_mirror_generations",
    "platform_data_connection_mirror_generation_events",
    "platform_data_connection_mirror_heads"
  ].every((tableName) => tables.some((table) => table.table === tableName && table.present));
  const mirrorChurnRows = dataConnectionTablesPresent
    ? await loadDataConnectionMirrorChurnRows(client, defaultDataConnectionMirrorChurnThresholds, options.tenant)
    : [];
  const mirrorChurn = summarizeDataConnectionMirrorChurn(
    mirrorChurnRows.map((row) => normalizeDataConnectionMirrorChurnCandidate(row))
  );
  const objectIndexDeltaHealth = objectIndexDeltaTablesPresent(tables)
    ? await loadObjectIndexDeltaHealth(client, candidateLimit)
    : normalizeObjectIndexDeltaHealth();
  const databaseStatus = summarizeStorageStatus(
    tableSummary,
    compaction,
    mirrorChurn,
    objectIndexDeltaHealth,
    walStorage,
    skippedHostStorageSummary(),
    tempIo
  );
  const status = summarizeStorageStatus(
    tableSummary,
    compaction,
    mirrorChurn,
    objectIndexDeltaHealth,
    walStorage,
    hostStorage,
    tempIo
  );
  return {
    status,
    summary: buildPostgresStorageSummary({
      databaseStatus,
      tableSummary,
      footprint,
      walStorage,
      hostStorage,
      objectIndexDeltaHealth,
      compaction,
      mirrorChurn,
      tempIo
    }),
    tables,
    footprint,
    tempIo,
    walStorage,
    hostStorage,
    objectIndexDeltaHealth,
    projectResourceFileCompaction: compaction,
    dataConnectionMirrorChurn: mirrorChurn
  };
}

if (isStorageStatusMainModule(import.meta.url)) {
  runPostgresStorageStatusCli(readPostgresStorageStatus).catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
