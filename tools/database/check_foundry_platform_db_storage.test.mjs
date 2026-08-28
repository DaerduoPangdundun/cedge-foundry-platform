import assert from "node:assert/strict";
import test from "node:test";

import {
  defaultDataConnectionMirrorChurnThresholds,
  normalizeDataConnectionMirrorChurnCandidate,
  normalizeProjectResourceFileCompactionCandidate,
  normalizeStorageTables,
  readPostgresStorageStatus,
  resolveDataConnectionMirrorRetentionPolicy,
  storageWatchTables,
  summarizeProjectResourceFileCompaction,
  summarizeDataConnectionMirrorChurn,
  summarizeStorageStatus,
  summarizeStorageTables
} from "./check_foundry_platform_db_storage.mjs";

test("storageWatchTables covers high-growth persistence families", () => {
  const names = new Set(storageWatchTables.map((table) => table.table));
  for (const name of [
    "platform_transactions",
    "platform_transaction_payload_blobs",
    "platform_tool_results",
    "platform_project_resource_files",
    "platform_project_resource_file_transactions",
    "platform_project_resource_file_transaction_refs",
    "platform_project_resource_file_manifests",
    "platform_auth_users",
    "platform_auth_groups",
    "platform_auth_user_group_memberships",
    "platform_auth_sessions",
    "platform_auth_events",
    "platform_auth_service_accounts",
    "platform_auth_api_keys",
    "platform_marketplace_catalog_projection",
    "platform_marketplace_installations",
    "platform_data_connection_writeback_proposals",
    "platform_data_connection_sync_schedules",
    "platform_data_connection_source_mirrors",
    "platform_data_connection_source_mirror_checkpoints",
    "platform_data_connection_mirror_schema_snapshots",
    "platform_data_connection_mirror_schema_reviews",
    "platform_indexed_objects",
    "platform_object_providers",
    "platform_object_links",
    "platform_active_indexed_objects",
    "platform_active_object_providers",
    "platform_active_object_links",
    "platform_materialization_jobs",
    "platform_object_set_members",
    "platform_global_search_snapshots",
    "platform_global_search_documents",
    "platform_agent_runtime_sessions",
    "platform_agent_runtime_session_files",
    "platform_agent_job_terminal_history",
    "platform_agent_runtime_dynamic_nodes",
    "platform_agent_runtime_dynamic_node_terminal_history",
    "platform_execution_kinds",
    "platform_executions",
    "platform_execution_payload_blobs",
    "platform_execution_attempt_refs",
    "platform_execution_attempts",
    "platform_execution_leases",
    "platform_execution_idempotency",
    "platform_execution_outbox",
    "platform_memory_entries",
    "platform_workflow_lineage_relationships",
    "platform_workflow_lineage_relationship_tombstones",
    "platform_workflow_lineage_removed_edge_tombstones",
    "platform_resource_management_aip_usage",
    "platform_resource_management_usage_records",
    "platform_resource_management_budgets",
    "platform_resource_management_anomaly_detectors",
    "platform_resource_management_resource_queues",
    "platform_resource_management_summary_snapshots",
    "platform_memory_ingest_jobs",
    "platform_memory_ingest_job_queue",
    "platform_governed_write_proposals",
    "platform_governed_write_execution_outbox",
    "platform_resources",
    "platform_ontology_definitions",
    "platform_resource_versions"
  ]) {
    assert.equal(names.has(name), true, `${name} should be watched by db:storage:status`);
  }
});

test("normalizeStorageTables marks missing and dead-tuple-heavy tables", () => {
  const definitions = [
    {
      table: "platform_transactions",
      area: "core",
      purpose: "transactions"
    },
    {
      table: "platform_missing",
      area: "test",
      purpose: "missing"
    }
  ];
  const tables = normalizeStorageTables([
    {
      table_name: "platform_transactions",
      present: true,
      live_tuples: 10000,
      dead_tuples: 6000,
      table_bytes: 1000,
      index_bytes: 200,
      total_bytes: 1200
    }
  ], definitions, {
    warnTotalBytes: 1000000,
    criticalTotalBytes: 10000000,
    warnDeadTupleRatio: 0.2,
    criticalDeadTupleRatio: 0.5,
    minDeadTuplesForRatio: 1000,
    warnIndexToTableRatio: 3,
    minIndexBytesForRatio: 1000000
  });

  assert.equal(tables[0].status, "attention");
  assert.equal(tables[0].deadTupleRatio, 0.375);
  assert.deepEqual(tables[0].reasons, ["high_dead_tuple_ratio"]);
  assert.equal(tables[1].status, "missing");
  assert.deepEqual(tables[1].reasons, ["missing_table"]);

  const summary = summarizeStorageTables(tables);
  assert.equal(summary.status, "critical");
  assert.equal(summary.presentTables, 1);
  assert.equal(summary.missingTables, 1);
  assert.equal(summary.attentionTables, 1);
  assert.equal(summary.criticalTables, 1);
});

test("normalizeStorageTables marks critical total bytes and large index ratios", () => {
  const definitions = [{
    table: "platform_indexed_objects",
    area: "object-index",
    purpose: "objects"
  }];
  const [table] = normalizeStorageTables([
    {
      table_name: "platform_indexed_objects",
      present: true,
      live_tuples: 1,
      dead_tuples: 0,
      table_bytes: 100,
      index_bytes: 400,
      total_bytes: 1000
    }
  ], definitions, {
    warnTotalBytes: 500,
    criticalTotalBytes: 900,
    warnDeadTupleRatio: 0.2,
    criticalDeadTupleRatio: 0.5,
    minDeadTuplesForRatio: 1000,
    warnIndexToTableRatio: 3,
    minIndexBytesForRatio: 300
  });

  assert.equal(table.status, "critical");
  assert.deepEqual(table.reasons, ["critical_total_bytes", "high_index_to_table_ratio"]);
  assert.equal(table.indexToTableRatio, 4);
});

test("normalizeStorageTables includes TOAST storage in the index-to-table ratio", () => {
  const definitions = [{
    table: "platform_dataset_kernel_primitives",
    area: "dataset-kernel",
    purpose: "primitive store"
  }];
  const [table] = normalizeStorageTables([{
    table_name: "platform_dataset_kernel_primitives",
    present: true,
    live_tuples: 500000,
    dead_tuples: 0,
    heap_bytes: 400,
    table_bytes: 2800,
    index_bytes: 1400,
    total_bytes: 4200
  }], definitions, {
    warnTotalBytes: Number.MAX_SAFE_INTEGER,
    criticalTotalBytes: Number.MAX_SAFE_INTEGER,
    warnDeadTupleRatio: 0.2,
    criticalDeadTupleRatio: 0.5,
    minDeadTuplesForRatio: 1000,
    warnIndexToTableRatio: 3,
    minIndexBytesForRatio: 1000
  });

  assert.equal(table.status, "ok");
  assert.equal(table.heapBytes, 400);
  assert.equal(table.tableBytes, 2800);
  assert.equal(table.toastAndAuxiliaryBytes, 2400);
  assert.equal(table.indexToTableRatio, 0.5);
});

test("normalizeStorageTables flags large index allocation left behind on an empty table", () => {
  const [table] = normalizeStorageTables([{
    table_name: "platform_object_index_snapshot_object_refs",
    present: true,
    live_tuples: 0,
    dead_tuples: 0,
    heap_bytes: 0,
    table_bytes: 24576,
    index_bytes: 7 * 1024 * 1024,
    total_bytes: 7 * 1024 * 1024 + 24576
  }], [{
    table: "platform_object_index_snapshot_object_refs",
    area: "object-index",
    purpose: "snapshot references"
  }], {
    warnTotalBytes: Number.MAX_SAFE_INTEGER,
    criticalTotalBytes: Number.MAX_SAFE_INTEGER,
    warnDeadTupleRatio: 0.2,
    criticalDeadTupleRatio: 0.5,
    minDeadTuplesForRatio: 1000,
    warnIndexToTableRatio: 3,
    minIndexBytesForRatio: 1024 * 1024 * 1024,
    warnEmptyIndexBytes: 4 * 1024 * 1024
  });

  assert.equal(table.status, "attention");
  assert.deepEqual(table.reasons, ["large_empty_index_allocation"]);
});

test("readPostgresStorageStatus reads heap and full table storage separately", async () => {
  const queries = [];
  const query = async (sql) => {
      queries.push(sql);
      if (sql.includes("database_bytes")) {
        return { rows: [{
          database_bytes: 20_000,
          user_relations: storageWatchTables.length,
          current_schema_relations: storageWatchTables.length,
          other_schema_relations: 0,
          user_relation_bytes: 15_000,
          current_schema_relation_bytes: 15_000,
          other_schema_relation_bytes: 0,
          temp_files: 0,
          temp_bytes: 0
        }] };
      }
      if (sql.includes("from pg_stat_database") && sql.includes("observation_age_hours")) {
        return { rows: [{ temp_files: 0, temp_bytes: 0, observation_age_hours: 1 }] };
      }
      if (sql.includes("from pg_extension") && sql.includes("pg_stat_statements")) return { rows: [] };
      if (sql.includes("inet_server_addr")) return { rows: [{
        server_addr: "127.0.0.1/32",
        server_port: 5432,
        data_directory: "/data",
        track_io_timing: "on",
        track_wal_io_timing: "on",
        server_clock: new Date().toISOString()
      }] };
      if (sql.includes("pg_stat_io")) return { rows: [{ value: {
        reads: 0,
        read_bytes: 0,
        read_time: 0,
        writes: 0,
        write_bytes: 0,
        write_time: 0,
        fsyncs: 0,
        fsync_time: 0
      } }] };
      if (sql.includes("relation_name")) {
        return { rows: [{
          schema_name: "public",
          relation_name: "platform_events",
          relation_kind: "r",
          current_schema_name: "public",
          row_estimate: 0,
          heap_bytes: 80,
          table_bytes: 100,
          index_bytes: 50,
          total_bytes: 150
        }] };
      }
      if (sql.includes("server_version_num")) {
        return { rows: [{ server_version_num: 180004, server_version: "18.4", archive_mode: "off", fsync: "on", full_page_writes: "on", synchronous_commit: "on", data_checksums: "on", wal_level: "replica", wal_compression: "lz4", max_wal_size: "1GB", max_slot_wal_keep_size: "-1" }] };
      }
      if (sql.includes("pg_replication_slots")) return { rows: [] };
      if (sql.includes("pg_stat_archiver")) return { rows: [{ archived_count: 0, failed_count: 0 }] };
      if (sql.includes("pg_ls_waldir")) return { rows: [{ files: 1, bytes: 16 * 1024 * 1024 }] };
      if (sql.includes("pg_tablespace")) return { rows: [{ tablespace: "pg_default", bytes: 1000 }] };
      if (sql.includes("pg_stat_user_tables")) {
        return {
          rows: storageWatchTables.map((definition) => ({
            table_name: definition.table,
            present: true,
            live_tuples: 0,
            dead_tuples: 0,
            heap_bytes: 80,
            table_bytes: 100,
            index_bytes: 50,
            total_bytes: 150
          }))
        };
      }
      if (sql.includes("transaction_summary")) return { rows: [] };
      if (sql.includes("run_event_counts")) return { rows: [] };
      if (sql.includes("object_index_delta_health_summary")) {
        return { rows: [{ latest_namespaces: 0 }] };
      }
      if (sql.includes("object_index_delta_health_candidates")) return { rows: [] };
      throw new Error(`unexpected SQL: ${sql}`);
  };
  let activeQueries = 0;
  let maxActiveQueries = 0;
  const client = {
    async query(sql) {
      assert.equal(activeQueries, 0, "storage diagnostics must not overlap queries on one PostgreSQL client");
      activeQueries += 1;
      maxActiveQueries = Math.max(maxActiveQueries, activeQueries);
      try {
        await new Promise((resolve) => setImmediate(resolve));
        return await query(sql);
      } finally {
        activeQueries -= 1;
      }
    }
  };

  const status = await readPostgresStorageStatus(client);
  assert.equal(status.status, "ok");
  assert.equal(status.summary.databaseStatus, "ok");
  assert.equal(status.tables[0].heapBytes, 80);
  assert.equal(status.tables[0].tableBytes, 100);
  assert.equal(status.tables[0].toastAndAuxiliaryBytes, 20);
  assert.equal(status.summary.storageMetric, "database_physical_bytes_v1");
  assert.equal(status.summary.databaseBytes, 20_000);
  assert.equal(status.summary.capturedRelationBytes, 150);
  assert.equal(status.summary.uncapturedUserRelationBytes, 14_850);
  assert.equal(status.footprint.relations[0].table, "platform_events");
  assert.equal(status.summary.walStorageStatus, "ok");
  assert.equal(status.summary.replicationSlots, 0);
  assert.equal(status.summary.pgStatIoAvailable, true);
  assert.equal(status.summary.hostDiskStatus, "skipped");
  assert.equal(maxActiveQueries, 1);
  assert.ok(queries.some((sql) => sql.includes("pg_relation_size")));
  assert.ok(queries.some((sql) => sql.includes("pg_table_size")));
  assert.ok(queries.some((sql) => sql.includes("pg_partitioned_table")));
  assert.ok(queries.some((sql) => sql.includes("pg_inherits")));
  assert.ok(queries.some((sql) => sql.includes("child.reltuples")));
  assert.ok(queries.some((sql) => sql.includes("current_source_mirrors")));
  assert.ok(queries.some((sql) => sql.includes("object_index_delta_health_summary")));
  assert.ok(queries.some((sql) => sql.includes("pg_database_size(current_database())")));
});

test("Data Connection mirror churn projects retained generation rows from governed schedule cadence", () => {
  const candidate = normalizeDataConnectionMirrorChurnCandidate({
    organization_id: "org",
    space_id: "space",
    namespace: "foundry",
    project_id: "project-1",
    source_id: "source-weather",
    schedule_id: "schedule-weather",
    interval_ms: 600_000,
    sampled_runs: 4,
    average_events_per_run: 222,
    average_deletes_per_run: 111,
    average_logical_event_bytes: 3341
  });

  assert.equal(candidate.projectionEligible, true);
  assert.equal(candidate.projectedRetainedGenerationRows, 959_040);
  assert.equal(candidate.projectedRetainedGenerationDeletes, 479_520);
  assert.equal(candidate.status, "attention");
  assert.deepEqual(candidate.reasons, [
    "projected_generation_deletes_exceed_warning_threshold"
  ]);
  assert.equal(candidate.projectedLogicalEventBytes, 3_204_152_640);
});

test("Data Connection mirror churn preserves successful no-op runs in the sample", () => {
  const candidate = normalizeDataConnectionMirrorChurnCandidate({
    organization_id: "org",
    space_id: "space",
    namespace: "foundry",
    project_id: "project-1",
    source_id: "source-weather",
    schedule_id: "schedule-weather",
    interval_ms: 3_600_000,
    sampled_runs: 4,
    zero_event_runs: 3,
    average_events_per_run: 1,
    average_deletes_per_run: 0,
    average_logical_event_bytes: 1_024
  });

  assert.equal(candidate.projectionEligible, true);
  assert.equal(candidate.zeroEventRuns, 3);
  assert.equal(candidate.projectedRetainedGenerationRows, 720);
  assert.equal(candidate.projectedLogicalEventBytes, 737_280);
});

test("Data Connection mirror churn stays fail-quiet until enough real runs exist", () => {
  const candidate = normalizeDataConnectionMirrorChurnCandidate({
    organization_id: "org",
    space_id: "space",
    namespace: "foundry",
    project_id: "project-1",
    source_id: "source-new",
    schedule_id: "schedule-new",
    interval_ms: 600_000,
    sampled_runs: defaultDataConnectionMirrorChurnThresholds.minimumRuns - 1,
    average_events_per_run: 1_000_000,
    average_deletes_per_run: 500_000,
    average_logical_event_bytes: 10_000
  });
  assert.equal(candidate.projectionEligible, false);
  assert.equal(candidate.status, "insufficient_sample");
  assert.equal(candidate.projectedRetainedGenerationRows, 0);
  assert.deepEqual(candidate.reasons, []);
});

test("Data Connection retention audit binds high-frequency snapshots to their target dataset", () => {
  const candidate = normalizeDataConnectionMirrorChurnCandidate({
    organization_id: "org",
    space_id: "space",
    namespace: "foundry",
    project_id: "project-1",
    source_id: "source-weather",
    schedule_id: "schedule-weather",
    interval_ms: 600_000,
    sampled_runs: 4,
    average_events_per_run: 10,
    average_deletes_per_run: 2,
    average_logical_event_bytes: 100,
    schedule_payload: {
      syncName: "Weather snapshots",
      sourceName: "Weather",
      transactionType: "snapshot",
      kernelRead: { datasetId: "dataset:project-1:weather" },
      operationalPolicy: { ingestionSemantics: "snapshot_polling" }
    }
  });

  assert.equal(candidate.targetDatasetId, "dataset:project-1:weather");
  assert.equal(candidate.retentionPolicy.targetDatasetBindingSource, "schedule_payload");
  assert.equal(candidate.retentionPolicy.status, "missing");
  assert.equal(candidate.retentionPolicyMismatch, true);
  assert.deepEqual(candidate.reasons, ["high_frequency_snapshot_uses_global_retention"]);
  assert.equal(candidate.retentionPolicy.archiveEligibility, "blocked");
  assert.equal(candidate.recommendedProjectedRetainedGenerationRows, 10_080);
  assert.equal(candidate.recommendedProjectedRetainedGenerationDeletes, 2_016);
});

test("Data Connection retention audit accepts a complete declared override", () => {
  const policy = resolveDataConnectionMirrorRetentionPolicy({
    interval_ms: 600_000,
    schedule_payload: {
      syncName: "Weather snapshots",
      transactionType: "snapshot",
      kernelRead: { datasetId: "dataset:project-1:weather" },
      operationalPolicy: {
        ingestionSemantics: "snapshot_polling",
        retention: { generationRetentionDays: 7, governanceRetentionDays: 365 }
      }
    }
  });

  assert.equal(policy.status, "explicit");
  assert.equal(policy.source, "schedule_payload");
  assert.equal(policy.mismatch, false);
  assert.equal(policy.declaredGenerationRetentionDays, 7);
  assert.equal(policy.declaredGovernanceRetentionDays, 365);
});

test("Data Connection retention audit catches a large snapshot even on a slower schedule", () => {
  const policy = resolveDataConnectionMirrorRetentionPolicy({
    interval_ms: 43_200_000,
    average_events_per_run: 8_876,
    target_dataset_id: "dataset:project-1:port-codes",
    schedule_payload: {
      syncName: "Port codes snapshots",
      sourceName: "Port codes",
      transactionType: "snapshot",
      operationalPolicy: { ingestionSemantics: "snapshot_polling" }
    }
  });

  assert.equal(policy.highFrequency, false);
  assert.equal(policy.largeSnapshot, true);
  assert.equal(policy.status, "missing");
  assert.deepEqual(policy.reasons, ["large_snapshot_uses_global_retention"]);
  assert.equal(policy.targetDatasetId, "dataset:project-1:port-codes");
});

test("Data Connection retention audit rejects partial overrides fail-closed", () => {
  const policy = resolveDataConnectionMirrorRetentionPolicy({
    interval_ms: 600_000,
    schedule_payload: {
      transactionType: "snapshot",
      kernelRead: { datasetId: "dataset:project-1:weather" },
      operationalPolicy: { retention: { generationRetentionDays: 30 } }
    }
  });

  assert.equal(policy.status, "invalid");
  assert.equal(policy.mismatch, true);
  assert.deepEqual(policy.reasons, ["retention_policy_incomplete"]);
  assert.equal(policy.archiveEligibility, "blocked");
});

test("Data Connection retention audit blocks a schedule without a dataset binding", () => {
  const policy = resolveDataConnectionMirrorRetentionPolicy({
    interval_ms: 600_000,
    schedule_payload: {
      sourceName: "Unbound source",
      transactionType: "snapshot",
      operationalPolicy: { ingestionSemantics: "snapshot_polling" }
    }
  });

  assert.equal(policy.status, "invalid");
  assert.equal(policy.mismatch, true);
  assert.deepEqual(policy.reasons, [
    "target_dataset_binding_missing",
    "high_frequency_snapshot_uses_global_retention"
  ]);
  assert.equal(policy.archiveEligibility, "blocked");
});

test("Data Connection mirror churn summary flags aggregate capacity before tables reach it", () => {
  const first = normalizeDataConnectionMirrorChurnCandidate({
    organization_id: "org", space_id: "space", namespace: "foundry", project_id: "project-1",
    source_id: "source-1", schedule_id: "schedule-1", interval_ms: 600_000, sampled_runs: 4,
    average_events_per_run: 154, average_deletes_per_run: 77, average_logical_event_bytes: 3000
  });
  const second = normalizeDataConnectionMirrorChurnCandidate({
    organization_id: "org", space_id: "space", namespace: "foundry", project_id: "project-1",
    source_id: "source-2", schedule_id: "schedule-2", interval_ms: 600_000, sampled_runs: 4,
    average_events_per_run: 68, average_deletes_per_run: 34, average_logical_event_bytes: 3000
  });
  const summary = summarizeDataConnectionMirrorChurn([first, second]);
  assert.equal(summary.status, "attention");
  assert.equal(summary.eligibleSchedules, 2);
  assert.equal(summary.attentionSchedules, 2);
  assert.equal(summary.criticalSchedules, 0);
  assert.ok(summary.projectedRetainedGenerationDeletes > defaultDataConnectionMirrorChurnThresholds.warnProjectedGenerationDeletes);
  assert.deepEqual(summary.aggregateReasons, [
    "projected_generation_deletes_exceed_warning_threshold"
  ]);
});

test("project resource file compaction candidates flag transaction and manifest history", () => {
  const candidate = normalizeProjectResourceFileCompactionCandidate({
    organization_id: "org",
    space_id: "space",
    namespace: "foundry",
    project_id: "project-1",
    resource_id: "resource-1",
    transaction_count: 60,
    append_transaction_count: 40,
    manifest_file_rows: 600,
    active_file_rows: 100,
    latest_committed_at: "2026-06-19T00:00:00.000Z"
  }, {
    transactionCount: 50,
    appendTransactionCount: 25,
    manifestRows: 1000,
    manifestToActiveViewRatio: 5
  });

  assert.equal(candidate.status, "candidate");
  assert.deepEqual(candidate.reasons, [
    "many_transactions",
    "many_append_transactions",
    "manifest_history_exceeds_active_view"
  ]);
  assert.equal(candidate.manifestToActiveViewRatio, 6);

  const summary = summarizeProjectResourceFileCompaction([candidate]);
  assert.equal(summary.status, "attention");
  assert.equal(summary.scannedResources, 1);
  assert.equal(summary.candidateCount, 1);
});

test("project resource file compaction candidates flag orphan manifest history", () => {
  const candidate = normalizeProjectResourceFileCompactionCandidate({
    organization_id: "org",
    space_id: "space",
    namespace: "foundry",
    project_id: "project-1",
    resource_id: "resource-archived",
    transaction_count: 1,
    append_transaction_count: 0,
    manifest_file_rows: 5,
    active_file_rows: 0
  });

  assert.equal(candidate.status, "candidate");
  assert.deepEqual(candidate.reasons, ["orphan_manifest_history"]);
  assert.equal(candidate.manifestToActiveViewRatio, null);
});

test("summarizeStorageStatus rolls table and compaction attention together", () => {
  assert.equal(
    summarizeStorageStatus({ status: "ok" }, { status: "ok" }),
    "ok"
  );
  assert.equal(
    summarizeStorageStatus({ status: "ok" }, { status: "attention" }),
    "attention"
  );
  assert.equal(
    summarizeStorageStatus({ status: "ok" }, { status: "ok" }, { status: "critical" }),
    "critical"
  );
  assert.equal(
    summarizeStorageStatus(
      { status: "ok" },
      { status: "ok" },
      { status: "ok" },
      { status: "attention" }
    ),
    "attention"
  );
  assert.equal(
    summarizeStorageStatus(
      { status: "ok" },
      { status: "ok" },
      { status: "ok" },
      { status: "ok" },
      { status: "critical" }
    ),
    "critical"
  );
  assert.equal(
    summarizeStorageStatus(
      { status: "ok" },
      { status: "ok" },
      { status: "ok" },
      { status: "ok" },
      { status: "ok" },
      { status: "attention" }
    ),
    "attention"
  );
  assert.equal(
    summarizeStorageStatus({ status: "critical" }, { status: "attention" }),
    "critical"
  );
});
