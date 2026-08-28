import assert from "node:assert/strict";
import test from "node:test";

import {
  buildIndexRepairPlan,
  canonicalIndexDefinition,
  compareIndexCoverage,
  criticalPostgresIndexes,
  indexCoverageStatus,
  toConcurrentCreateIndexSql,
  validateCriticalIndexDefinitions
} from "./check_foundry_platform_db_indexes.mjs";

test("criticalPostgresIndexes covers the high-volume persistence read families", () => {
  const indexNames = new Set(criticalPostgresIndexes.map((index) => index.indexName));

  for (const name of [
    "platform_notepad_ai_jobs_document_history_idx",
    "platform_notepad_ai_jobs_claim_idx",
    "platform_notepad_ai_sessions_document_owner_idx",
    "platform_notepad_ai_audit_records_document_history_idx",
    "platform_dataset_kernel_dc_retention_idx",
    "platform_dataset_kernel_marketplace_retention_idx",
    "platform_tool_results_created_idx",
    "platform_transactions_stream_seq_idx",
    "platform_transaction_idempotency_ledger_idx",
    "platform_auth_users_organization_user_uidx",
    "platform_auth_sessions_expiry_idx",
    "platform_auth_events_created_idx",
    "platform_materialization_jobs_queue_idx",
    "platform_materialization_jobs_project_updated_idx",
    "platform_materialization_jobs_target_idx",
    "platform_materialization_jobs_lease_idx",
    "platform_governed_external_task_runs_queue_idx",
    "platform_governed_external_task_runs_task_queue_idx",
    "platform_governed_external_task_runs_task_lease_idx",
    "platform_governed_external_task_workers_heartbeat_idx",
    "platform_simulation_worker_registrations_health_idx",
    "platform_simulation_worker_registrations_principal_idx",
    "platform_simulation_worker_registrations_pool_idx",
    "platform_simulation_worker_fleet_alert_events_observation_idx",
    "platform_governed_external_task_alerts_active_idx",
    "platform_global_search_snapshots_generated_idx",
    "platform_global_search_snapshots_latest_idx",
    "platform_global_search_documents_scope_idx",
    "platform_global_search_documents_resource_idx",
    "platform_global_search_documents_search_gin_idx",
    "platform_projects_status_updated_idx",
    "platform_project_resource_search_project_status_idx",
    "platform_project_resource_search_project_type_status_idx",
    "platform_project_resource_search_text_gin_idx",
    "platform_prf_tx_refs_committed_idx",
    "platform_prf_tx_resource_committed_idx",
    "platform_prf_manifest_tx_created_idx",
    "platform_prf_manifest_blob_ref_idx",
    "platform_dc_writeback_proposals_project_created_idx",
    "platform_data_connection_writeback_proposals_status_updated_idx",
    "platform_dc_writeback_terminal_retention_idx",
    "platform_dc_source_mirror_resolved_retention_idx",
    "platform_dc_stream_resolved_retention_idx",
    "platform_dc_source_access_retention_idx",
    "platform_dc_mirror_generations_expiry_idx",
    "platform_dc_mirror_retired_generation_retention_idx",
    "platform_dc_mirror_schema_snapshot_retention_idx",
    "platform_dc_mirror_schema_review_retention_idx",
    "platform_dc_source_mirror_alert_event_retention_idx",
    "platform_dc_source_mirror_alert_note_retention_idx",
    "platform_dc_stream_record_retention_idx",
    "platform_dc_stream_records_archive_fk_idx",
    "platform_dc_stream_archive_retention_idx",
    "platform_dc_stream_alert_event_retention_idx",
    "platform_dc_stream_alert_note_retention_idx",
    "platform_object_index_snapshot_provider_refs_physical_idx",
    "platform_object_index_snapshot_link_refs_physical_idx",
    "platform_data_connection_sync_schedules_project_next_run_idx",
    "platform_data_connection_sync_schedules_status_next_run_idx",
    "platform_dcsmc_source_status_mode_next_idx",
    "platform_dcsmc_lease_expiry_idx",
    "platform_dcmss_source_change_recorded_idx",
    "platform_dcmss_target_fingerprint_idx",
    "platform_dc_mirror_reviews_status_requested_idx",
    "platform_dc_mirror_reviews_source_status_idx",
    "platform_dc_mirror_generation_rows_project_source_updated_idx",
    "platform_memory_ingest_jobs_status_updated_idx",
    "platform_memory_ingest_jobs_project_updated_idx",
    "platform_memory_ingest_job_queue_status_updated_idx",
    "platform_memory_ingest_job_queue_project_updated_idx",
    "platform_governed_write_proposals_project_created_idx",
    "platform_governed_write_proposals_status_created_idx",
    "platform_governed_write_outbox_project_updated_idx",
    "platform_governed_write_outbox_status_updated_idx",
    "platform_governed_write_outbox_retry_idx",
    "platform_governed_write_outbox_claim_idx",
    "platform_governed_write_outbox_lease_token_uidx",
    "platform_agent_job_terminal_history_agent_idx",
    "platform_agent_job_terminal_history_project_idx",
    "platform_agent_runtime_sessions_cleanup_idx",
    "platform_agent_runtime_session_files_session_updated_idx",
    "platform_agent_node_term_project_idx",
    "platform_agent_node_term_owner_idx",
    "platform_execution_kinds_scope_idx",
    "platform_executions_kind_updated_idx",
    "platform_executions_kind_started_idx",
    "platform_executions_project_resource_kind_started_idx",
    "platform_executions_project_kind_started_idx",
    "platform_executions_correlation_started_idx",
    "platform_executions_kind_finished_idx",
    "platform_executions_project_resource_kind_finished_idx",
    "platform_executions_correlation_finished_idx",
    "platform_executions_metadata_gin_idx",
    "platform_executions_project_kind_updated_idx",
    "platform_executions_resource_kind_updated_idx",
    "platform_execution_attempt_refs_started_idx",
    "platform_execution_attempts_kind_started_idx",
    "platform_execution_attempts_execution_started_idx",
    "platform_execution_leases_expiry_idx",
    "platform_execution_idempotency_execution_idx",
    "platform_execution_outbox_drain_idx",
    "platform_execution_outbox_execution_idx",
    "platform_marketplace_installations_project_installed_idx",
    "platform_marketplace_installations_installed_idx",
    "platform_marketplace_installations_status_installed_idx",
    "platform_marketplace_installations_product_installed_idx",
    "platform_marketplace_installations_project_product_idx",
    "platform_marketplace_catalog_projection_source_idx",
    "platform_object_index_snapshots_latest_idx",
    "platform_indexed_objects_type_updated_idx",
    "platform_indexed_objects_search_scope_gin_idx",
    "platform_object_links_source_idx",
    "platform_object_set_members_lookup_idx",
    "platform_object_set_members_object_idx",
    "platform_ontology_definitions_lookup_idx",
    "platform_ontology_definitions_published_idx",
    "platform_workflow_lineage_relationships_runtime_idx",
    "platform_wlr_tombstones_runtime_idx",
    "platform_wlre_tombstones_runtime_idx"
  ]) {
    assert.equal(indexNames.has(name), true, `${name} should be treated as a critical persistence index`);
  }
});

test("validateCriticalIndexDefinitions verifies canonical createSql coverage and names", () => {
  assert.deepEqual(validateCriticalIndexDefinitions(criticalPostgresIndexes), []);
  assert.deepEqual(validateCriticalIndexDefinitions([{
    table: "platform_records",
    indexName: "platform_records_area_updated_idx",
    purpose: "records",
    createSql: ""
  }]), ["platform_records_area_updated_idx: missing canonical createSql"]);
  assert.deepEqual(validateCriticalIndexDefinitions([{
    table: "platform_records",
    indexName: "platform_records_area_updated_idx",
    purpose: "records",
    createSql: "create index wrong_name on platform_records (organization_id)"
  }]), ["platform_records_area_updated_idx: canonical createSql index name mismatch (wrong_name)"]);
  assert.deepEqual(validateCriticalIndexDefinitions([{
    table: "platform_records",
    indexName: "platform_records_area_updated_idx",
    purpose: "records",
    createSql: "create index platform_records_area_updated_idx on platform_events (organization_id)"
  }]), ["platform_records_area_updated_idx: canonical createSql table mismatch (platform_events)"]);
  assert.deepEqual(validateCriticalIndexDefinitions([
    {
      table: "platform_records",
      indexName: "platform_records_area_updated_idx",
      purpose: "records",
      createSql: "create index platform_records_area_updated_idx on platform_records (organization_id)"
    },
    {
      table: "platform_records",
      indexName: "platform_records_area_updated_idx",
      purpose: "records",
      createSql: "create index platform_records_area_updated_idx on platform_records (record_id)"
    }
  ]), ["platform_records_area_updated_idx: duplicate critical index definition"]);
});

test("compareIndexCoverage reports ok when every critical index is present", () => {
  const expected = [
    {
      table: "platform_records",
      indexName: "platform_records_area_updated_idx",
      purpose: "records",
      createSql: "create index platform_records_area_updated_idx on platform_records (organization_id)"
    },
    {
      table: "platform_events",
      indexName: "platform_events_area_created_idx",
      purpose: "events",
      createSql: "create index platform_events_area_created_idx on platform_events (organization_id)"
    }
  ];
  const result = compareIndexCoverage(expected, [
    {
      tablename: "platform_records",
      indexname: "platform_records_area_updated_idx",
      indexdef: "create index platform_records_area_updated_idx on platform_records (organization_id)"
    },
    {
      tablename: "platform_events",
      indexname: "platform_events_area_created_idx",
      indexdef: "create index platform_events_area_created_idx on platform_events (organization_id)"
    }
  ]);

  assert.equal(result.status, "ok");
  assert.deepEqual(result.summary, {
    expected: 2,
    present: 2,
    missing: 0,
    definitionDrift: 0,
    invalid: 0
  });
  assert.equal(result.present[0].definition.includes("platform_records"), true);
});

test("compareIndexCoverage treats omitted ASC as PostgreSQL canonical output", () => {
  const expected = [{
    table: "platform_project_resource_files",
    indexName: "platform_project_resource_files_resource_created_idx",
    purpose: "files",
    createSql: "create index platform_project_resource_files_resource_created_idx\n  on platform_project_resource_files (organization_id, created_at asc, file_id asc)"
  }];
  const result = compareIndexCoverage(expected, [{
    tablename: "platform_project_resource_files",
    indexname: "platform_project_resource_files_resource_created_idx",
    indexdef: "CREATE INDEX platform_project_resource_files_resource_created_idx ON public.platform_project_resource_files USING btree (organization_id, created_at, file_id)"
  }]);

  assert.equal(result.status, "ok");
  assert.deepEqual(result.summary, {
    expected: 1,
    present: 1,
    missing: 0,
    definitionDrift: 0,
    invalid: 0
  });
});

test("compareIndexCoverage reports missing critical indexes", () => {
  const expected = [
    {
      table: "platform_records",
      indexName: "platform_records_area_updated_idx",
      purpose: "records",
      createSql: "create index platform_records_area_updated_idx on platform_records (organization_id)"
    },
    {
      table: "platform_events",
      indexName: "platform_events_area_created_idx",
      purpose: "events",
      createSql: "create index platform_events_area_created_idx on platform_events (organization_id)"
    }
  ];
  const result = compareIndexCoverage(expected, [{
    tablename: "platform_records",
    indexname: "platform_records_area_updated_idx",
    indexdef: "create index platform_records_area_updated_idx on platform_records (organization_id)"
  }]);

  assert.equal(result.status, "missing_indexes");
  assert.deepEqual(result.summary, {
    expected: 2,
    present: 1,
    missing: 1,
    definitionDrift: 0,
    invalid: 0
  });
  assert.deepEqual(result.missing, [{
    table: "platform_events",
    indexName: "platform_events_area_created_idx",
    purpose: "events"
  }]);
});

test("compareIndexCoverage reports definition drift for present indexes", () => {
  const expected = [{
    table: "platform_project_resource_files",
    indexName: "platform_project_resource_files_resource_created_idx",
    purpose: "files",
    createSql: "create index platform_project_resource_files_resource_created_idx\n  on platform_project_resource_files (organization_id, created_at asc, file_id asc)"
  }];
  const result = compareIndexCoverage(expected, [{
    tablename: "platform_project_resource_files",
    indexname: "platform_project_resource_files_resource_created_idx",
    indexdef: "CREATE INDEX platform_project_resource_files_resource_created_idx ON public.platform_project_resource_files USING btree (organization_id, created_at DESC, file_id)"
  }]);

  assert.equal(result.status, "index_definition_drift");
  assert.deepEqual(result.summary, {
    expected: 1,
    present: 1,
    missing: 0,
    definitionDrift: 1,
    invalid: 0
  });
  assert.equal(result.definitionDrift[0].indexName, "platform_project_resource_files_resource_created_idx");
});

test("compareIndexCoverage reports combined missing and definition drift state", () => {
  const expected = [
    {
      table: "platform_project_resource_files",
      indexName: "platform_project_resource_files_resource_created_idx",
      purpose: "files",
      createSql: "create index platform_project_resource_files_resource_created_idx\n  on platform_project_resource_files (organization_id, created_at asc, file_id asc)"
    },
    {
      table: "platform_object_links",
      indexName: "platform_object_links_source_idx",
      purpose: "links",
      createSql: "create index platform_object_links_source_idx on platform_object_links (organization_id)"
    }
  ];
  const result = compareIndexCoverage(expected, [{
    tablename: "platform_project_resource_files",
    indexname: "platform_project_resource_files_resource_created_idx",
    indexdef: "CREATE INDEX platform_project_resource_files_resource_created_idx ON public.platform_project_resource_files USING btree (organization_id, created_at DESC, file_id)"
  }]);

  assert.equal(result.status, "missing_and_definition_drift");
  assert.deepEqual(result.summary, {
    expected: 2,
    present: 1,
    missing: 1,
    definitionDrift: 1,
    invalid: 0
  });
});

test("compareIndexCoverage reports invalid or not-ready indexes", () => {
  const expected = [{
    table: "platform_records",
    indexName: "platform_records_area_updated_idx",
    purpose: "records",
    createSql: "create index platform_records_area_updated_idx on platform_records (organization_id)"
  }];
  const result = compareIndexCoverage(expected, [{
    tablename: "platform_records",
    indexname: "platform_records_area_updated_idx",
    indexdef: "create index platform_records_area_updated_idx on platform_records (organization_id)",
    is_valid: false,
    is_ready: true
  }]);

  assert.equal(result.status, "invalid_indexes");
  assert.deepEqual(result.summary, {
    expected: 1,
    present: 1,
    missing: 0,
    definitionDrift: 0,
    invalid: 1
  });
  assert.deepEqual(result.invalid, [{
    table: "platform_records",
    indexName: "platform_records_area_updated_idx",
    purpose: "records",
    valid: false,
    ready: true
  }]);
});

test("indexCoverageStatus preserves explicit drift categories", () => {
  assert.equal(indexCoverageStatus({ missing: 0, definitionDrift: 0, invalid: 0 }), "ok");
  assert.equal(indexCoverageStatus({ missing: 1, definitionDrift: 0, invalid: 0 }), "missing_indexes");
  assert.equal(indexCoverageStatus({ missing: 0, definitionDrift: 1, invalid: 0 }), "index_definition_drift");
  assert.equal(indexCoverageStatus({ missing: 0, definitionDrift: 0, invalid: 1 }), "invalid_indexes");
  assert.equal(indexCoverageStatus({ missing: 1, definitionDrift: 1, invalid: 0 }), "missing_and_definition_drift");
  assert.equal(indexCoverageStatus({ missing: 1, definitionDrift: 0, invalid: 1 }), "missing_and_invalid_drift");
  assert.equal(indexCoverageStatus({ missing: 0, definitionDrift: 1, invalid: 1 }), "definition_and_invalid_drift");
  assert.equal(indexCoverageStatus({ missing: 1, definitionDrift: 1, invalid: 1 }), "missing_definition_and_invalid_drift");
});

test("buildIndexRepairPlan emits canonical create-index statements for missing indexes", () => {
  const expected = [{
    table: "platform_projection_leases",
    indexName: "platform_projection_leases_expiry_idx",
    purpose: "leases",
    createSql: "create index platform_projection_leases_expiry_idx\n  on platform_projection_leases (organization_id)"
  }];
  const comparison = compareIndexCoverage(expected, []);
  const plan = buildIndexRepairPlan(comparison, expected);

  assert.deepEqual(plan, [{
    action: "create_missing",
    table: "platform_projection_leases",
    indexName: "platform_projection_leases_expiry_idx",
    purpose: "leases",
    transactionMode: "no_transaction_block",
    createSql: "create index concurrently platform_projection_leases_expiry_idx\n  on platform_projection_leases (organization_id);",
    steps: [{
      order: 1,
      sql: "create index concurrently platform_projection_leases_expiry_idx\n  on platform_projection_leases (organization_id);",
      note: "Run outside an explicit transaction block because CREATE INDEX CONCURRENTLY requires autocommit."
    }]
  }]);
});

test("buildIndexRepairPlan emits drop-and-create statements for drifted indexes", () => {
  const expected = [{
    table: "platform_project_resource_files",
    indexName: "platform_project_resource_files_resource_created_idx",
    purpose: "files",
    createSql: "create index platform_project_resource_files_resource_created_idx\n  on platform_project_resource_files (organization_id, created_at asc, file_id asc)"
  }];
  const comparison = compareIndexCoverage(expected, [{
    tablename: "platform_project_resource_files",
    indexname: "platform_project_resource_files_resource_created_idx",
    indexdef: "CREATE INDEX platform_project_resource_files_resource_created_idx ON public.platform_project_resource_files USING btree (organization_id, created_at DESC, file_id)"
  }]);
  const plan = buildIndexRepairPlan(comparison, expected);

  assert.deepEqual(plan, [{
    action: "recreate_drifted",
    table: "platform_project_resource_files",
    indexName: "platform_project_resource_files_resource_created_idx",
    purpose: "files",
    transactionMode: "no_transaction_block",
    createSql: "create index concurrently platform_project_resource_files_resource_created_idx__repair\n  on platform_project_resource_files (organization_id, created_at asc, file_id asc);",
    dropSql: "drop index concurrently platform_project_resource_files_resource_created_idx;",
    renameSql: "alter index platform_project_resource_files_resource_created_idx__repair rename to platform_project_resource_files_resource_created_idx;",
    steps: [
      {
        order: 1,
        sql: "create index concurrently platform_project_resource_files_resource_created_idx__repair\n  on platform_project_resource_files (organization_id, created_at asc, file_id asc);",
        note: "Build the replacement index concurrently under a temporary name outside an explicit transaction block."
      },
      {
        order: 2,
        sql: "drop index concurrently platform_project_resource_files_resource_created_idx;",
        note: "Drop the drifted index concurrently outside an explicit transaction block after the replacement is valid."
      },
      {
        order: 3,
        sql: "alter index platform_project_resource_files_resource_created_idx__repair rename to platform_project_resource_files_resource_created_idx;",
        note: "Rename is a short metadata operation; run it only after the concurrent drop completes."
      }
    ]
  }]);
});

test("buildIndexRepairPlan emits drop-and-create statements for invalid indexes", () => {
  const expected = [{
    table: "platform_records",
    indexName: "platform_records_area_updated_idx",
    purpose: "records",
    createSql: "create index platform_records_area_updated_idx on platform_records (organization_id)"
  }];
  const comparison = compareIndexCoverage(expected, [{
    tablename: "platform_records",
    indexname: "platform_records_area_updated_idx",
    indexdef: "create index platform_records_area_updated_idx on platform_records (organization_id)",
    is_valid: true,
    is_ready: false
  }]);
  const plan = buildIndexRepairPlan(comparison, expected);

  assert.deepEqual(plan, [{
    action: "recreate_invalid",
    table: "platform_records",
    indexName: "platform_records_area_updated_idx",
    purpose: "records",
    transactionMode: "no_transaction_block",
    dropSql: "drop index concurrently platform_records_area_updated_idx;",
    createSql: "create index concurrently platform_records_area_updated_idx on platform_records (organization_id);",
    steps: [
      {
        order: 1,
        sql: "drop index concurrently platform_records_area_updated_idx;",
        note: "Drop the invalid or not-ready index concurrently outside an explicit transaction block."
      },
      {
        order: 2,
        sql: "create index concurrently platform_records_area_updated_idx on platform_records (organization_id);",
        note: "Recreate the critical index concurrently outside an explicit transaction block."
      }
    ]
  }]);
});

test("toConcurrentCreateIndexSql preserves unique indexes and can replace the index name", () => {
  assert.equal(
    toConcurrentCreateIndexSql(
      "create unique index platform_object_index_snapshots_latest_idx\n  on platform_object_index_snapshots (organization_id, space_id, namespace)\n  where is_latest",
      "platform_object_index_snapshots_latest_idx__repair"
    ),
    "create unique index concurrently platform_object_index_snapshots_latest_idx__repair\n  on platform_object_index_snapshots (organization_id, space_id, namespace)\n  where is_latest"
  );
});

test("canonicalIndexDefinition ignores schema, index name, whitespace, and semicolon", () => {
  assert.equal(
    canonicalIndexDefinition("create index a on table_name (organization_id, updated_at desc);"),
    canonicalIndexDefinition("CREATE INDEX b ON public.table_name USING btree (organization_id, updated_at DESC)")
  );
  assert.equal(
    canonicalIndexDefinition("create index a on table_name (organization_id, updated_at desc);"),
    canonicalIndexDefinition("CREATE INDEX b ON ONLY public.table_name USING btree (organization_id, updated_at DESC)")
  );
  assert.equal(
    canonicalIndexDefinition("create index a on table_name (organization_id) where project_id is not null"),
    canonicalIndexDefinition("CREATE INDEX b ON public.table_name USING btree (organization_id) WHERE (project_id IS NOT NULL)")
  );
  assert.equal(
    canonicalIndexDefinition("create index a on table_name using gin (search_text gin_trgm_ops) where search_text <> ''"),
    canonicalIndexDefinition("CREATE INDEX b ON public.table_name USING gin (search_text gin_trgm_ops) WHERE (search_text <> ''::text)")
  );
  assert.equal(
    canonicalIndexDefinition("create index a on table_name using gin (status, search_text gin_trgm_ops) where status <> 'archived' and search_text <> ''"),
    canonicalIndexDefinition("CREATE INDEX b ON public.table_name USING gin (status, search_text gin_trgm_ops) WHERE ((status <> 'archived'::text) AND (search_text <> ''::text))")
  );
  assert.equal(
    canonicalIndexDefinition("create index a on table_name (organization_id) where project_id is not null and resource_id is not null and finished_at is not null"),
    canonicalIndexDefinition("CREATE INDEX b ON public.table_name USING btree (organization_id) WHERE ((project_id IS NOT NULL) AND (resource_id IS NOT NULL) AND (finished_at IS NOT NULL))")
  );
});

test("Marketplace retention index uses PostgreSQL's canonical ANY predicate", () => {
  const expected = criticalPostgresIndexes.find(
    (index) => index.indexName === "platform_dataset_kernel_marketplace_retention_idx"
  );
  const databaseDefinition = `CREATE INDEX platform_dataset_kernel_marketplace_retention_idx
    ON public.platform_dataset_kernel_primitives USING btree
      (created_at, organization_id, space_id, namespace, payload_dataset_id, payload_transaction_id)
    WHERE ((payload_source_provider = 'marketplace_installation'::text)
      AND (primitive_type = ANY (ARRAY['platform_storage_kernel.primitive.dataset_transaction'::text,
        'platform_storage_kernel.primitive.row_event'::text])))`;

  const result = compareIndexCoverage([expected], [{
    indexname: expected.indexName,
    indexdef: databaseDefinition,
    is_valid: true,
    is_ready: true
  }]);

  assert.equal(result.status, "ok");
  assert.equal(result.summary.definitionDrift, 0);
});
