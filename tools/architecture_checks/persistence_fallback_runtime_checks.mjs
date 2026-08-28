export function hasMaterializationTerminalWriteLeaseGuard(source) {
  return /set\s+status\s*=\s*\$\d+/.test(source)
    && /(?:where|and)\s+status\s*=\s*'running'/.test(source)
    && /and\s+worker_id\s*=\s*\$\d+/.test(source)
    && /and\s+lease_token\s*=\s*\$\d+/.test(source)
    && /materializationJobCompleteParams\(row\)/.test(source)
    && /row\.worker_id\s*,\s*row\.lease_token/.test(source)
    && /return\s+result\.rowCount\s*===\s*1/.test(source);
}

export function hasMaterializationTerminalWriteTestCoverage(source) {
  return source.includes("completes materialization jobs only when the running lease still matches")
    && /assert\.match\(update\.sql,\s*\/and worker_id = \\\$\d+\//.test(source)
    && /assert\.match\(update\.sql,\s*\/and lease_token = \\\$\d+\//.test(source)
    && /assert\.equal\(stale,\s*false\)/.test(source);
}

export function checkPersistenceRuntimeFallbackBoundary(file, source, errors) {
  // SQL Studio parses the user's managed CREATE/ALTER TABLE statements into
  // governed workspace mutations; these modules do not execute database DDL.
  // Keep the runtime DDL guard for routes/services while excluding the parser
  // boundary so its grammar strings are not mistaken for schema migrations.
  const sqlStudioStatementParsers = new Set([
    "apps/api/src/platform/sql-studio/platform_sql_studio_alter_sql.ts",
    "apps/api/src/platform/sql-studio/platform_sql_studio_create_sql.ts",
    "apps/api/src/platform/sql-studio/platform_sql_studio_write_sql.ts",
    "apps/api/src/platform/sql-studio/platform_sql_studio_write_support.ts"
  ]);
  if (file.startsWith("apps/api/src/")
      && !file.endsWith(".test.ts")
      && file !== "apps/api/src/core/persistence/postgres/platform_persistence_postgres_schema_model.ts"
      && !sqlStudioStatementParsers.has(file)
      && /\b(?:create|alter|drop)\s+table\b/i.test(source)) {
    errors.push(`${file}: API runtime code must not execute table DDL; schema changes belong to the release migration job`);
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_model.ts") {
    for (const token of [
      "POSTGRES_WRITE_BATCH_LOCK_TIMEOUT_MS",
      "POSTGRES_WRITE_BATCH_IDLE_TRANSACTION_TIMEOUT_MS",
      "POSTGRES_PROJECTION_BATCH_DEFAULT_LIMIT",
      "POSTGRES_PROJECTION_BATCH_MAX_LIMIT",
      "writeBatchTransactionGuardStatements",
      "projectionBatchLimit",
      "setProjectionCheckpointSql",
      "claimProjectionBatchSql",
      "claimProjectionLeaseSql",
      "releaseProjectionLeaseSql",
      "persistenceTransactionContentMatches",
      "do nothing",
      "saved as materialized",
      "insert into platform_dataset_kernel_projection_heads",
      "excluded.transaction_seq > platform_dataset_kernel_projection_heads.transaction_seq",
      "platform_projection_checkpoints.checkpoint_seq < excluded.checkpoint_seq",
      "platform_projection_checkpoints.updated_at <= excluded.updated_at",
      "platform_projection_leases.lease_until <= excluded.claimed_at",
      "platform_projection_leases.lease_token = excluded.lease_token",
      "lock_timeout",
      "idle_in_transaction_session_timeout",
      "DATASET_KERNEL_PAYLOAD_TEXT_FILTER_COLUMNS",
      "payload_dataset_id",
      "payload_dataset_project_id",
      "payload_dataset_resource_id",
      "payload_dataset_resource_type",
      "payload_dataset_object_type_id",
      "payload_transaction_id",
      "payload_source_provider",
      "payload_record_id"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL write batches must keep transaction-local high-concurrency guards (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres.ts") {
    if (source.includes("WithClient")) {
      errors.push(`${file}: main PostgreSQL persistence service should call dedicated helper functions directly instead of reintroducing same-file *WithClient delegators`);
    }
    for (const token of [
      "attachPostgresPoolErrorBoundary",
      'label: "platform-persistence-postgres"',
      'this.state = "ready"',
      "this.error = undefined",
      "writeBatchTransactionGuardStatements",
      "applyPostgresBulkWriteBatch",
      "applyPostgresWriteOperation",
      "await client.query(\"begin\")",
      "await client.query(statement)",
      "await applyPostgresWriteOperation(client, operation)",
      "setPostgresProjectionCheckpoint",
      "appendPostgresEvent",
      "appendPostgresTransaction"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: writeBatch must keep transaction guards, bulk dispatch, and single-operation fallback in the main service (${token})`);
      }
    }
    for (const forbidden of [
      "function contiguousEventAppends",
      "function contiguousTransactionAppends",
      "function contiguousProjectResourceUpserts",
      "function contiguousObjectSetUpserts",
      "function contiguousSavedObjectSetUpserts",
      "function platformObjectIndexSearchText",
      "function objectSetMemberIndexedObjectWhere",
      "function pruneObjectIndexSnapshots",
      "function foundryConfigTransactionId",
      "insert into platform_aip_control_settings",
      "insert into platform_foundry_config_drafts",
      "insert into platform_foundry_config_published_drafts",
      "insert into platform_foundry_config_workspace",
      "insert into platform_foundry_config_audit_events",
      "insert into platform_foundry_config_overlay_approvals",
      "insert into platform_ontology_definitions",
      "insert into platform_events",
      "insert into platform_transactions",
      "insert into platform_records",
      "insert into platform_key_values",
      "update platform_records",
      "from platform_records",
      "from platform_key_values",
      "createPlatformSubscriptionRecordPersistence",
      "from platform_transactions",
      "insert into platform_projects",
      "insert into platform_resources",
      "insert into platform_project_resource_search_projection",
      "insert into platform_secrets",
      "insert into platform_model_resource_registries",
      "insert into platform_code_builds",
      "insert into platform_code_proposals",
      "insert into platform_code_repositories",
      "insert into platform_code_branches",
      "insert into platform_code_files",
      "insert into platform_code_commits",
      "insert into platform_data_connection_operations",
      "insert into platform_data_connection_sync_runs",
      "insert into platform_data_connection_sync_snapshots",
      "insert into platform_data_connection_connector_agents",
      "insert into platform_logic_drafts",
      "insert into platform_logic_runs",
      "insert into platform_logic_eval_runs",
      "insert into platform_logic_eval_comparisons",
      "insert into platform_agent_drafts",
      "insert into platform_agent_runs",
      "insert into platform_agent_sessions",
      "insert into platform_tool_results",
      "insert into platform_memory_entries",
      "insert into platform_memory_proposals",
      "insert into platform_memory_settings",
      "insert into platform_memory_skills",
      "insert into platform_materialization_jobs",
      "insert into platform_model_studio_models",
      "insert into platform_model_studio_training_jobs",
      "insert into platform_ai_scenario_runs",
      "insert into platform_project_resource_files",
      "decode(rows.content_base64, 'base64')",
      "insert into platform_workflow_lineage_relationships",
      "insert into platform_workflow_lineage_relationship_tombstones",
      "insert into platform_workflow_lineage_removed_edges",
      "insert into platform_workflow_lineage_removed_edge_tombstones",
      "insert into platform_workflow_lineage_settings",
      "insert into platform_workflow_lineage_snapshots",
      "insert into platform_control_panel_approvals",
      "insert into platform_marketplace_installations",
      "insert into platform_workshop_drafts",
      "insert into platform_workshop_published_apps",
      "delete from platform_object_providers where organization_id = $1 and space_id = $2 and namespace = $3",
      "delete from platform_indexed_objects where organization_id = $1 and space_id = $2 and namespace = $3",
      "delete from platform_object_links where organization_id = $1 and space_id = $2 and namespace = $3",
      "delete from platform_object_index_snapshots where organization_id = $1 and space_id = $2 and namespace = $3",
      "delete from platform_ontology_definitions",
      "insert into platform_projection_checkpoints",
      "insert into platform_projection_leases",
      "delete from platform_projection_leases",
      "chunks(events.map",
      "chunks(transactions.map",
      "for (const definition of operation.definitions)",
      "for (const file of operation.files)"
    ]) {
      if (source.includes(forbidden)) {
        errors.push(`${file}: persistence service must keep batch segmentation and large replace writes behind dedicated helpers (${forbidden})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_write_batch_dispatch.ts") {
    for (const token of [
      "applyPostgresBulkWriteBatch",
      "appendPostgresEvents",
      "appendPostgresTransactions",
      "upsertPostgresProjectResources",
      "upsertPostgresProjects",
      "upsertPostgresPlatformSecrets",
      "upsertPostgresCodeBuilds",
      "upsertPostgresCodeProposals",
      "upsertPostgresCodeRepositories",
      "upsertPostgresCodeBranches",
      "upsertPostgresCodeFiles",
      "upsertPostgresCodeCommits",
      "upsertPostgresDataConnectionConnectorAgents",
      "upsertPostgresDataConnectionOperations",
      "upsertPostgresDataConnectionSyncRuns",
      "upsertPostgresDataConnectionSyncSnapshots",
      "upsertPostgresObjectSetPolicies",
      "upsertPostgresObjectSets",
      "upsertPostgresSavedObjectSets",
      "upsertPostgresAgentDrafts",
      "upsertPostgresAgentRuns",
      "upsertPostgresLogicDrafts",
      "upsertPostgresLogicRuns",
      "upsertPostgresLogicEvalRuns",
      "upsertPostgresLogicEvalComparisons",
      "upsertPostgresModelStudioModels",
      "upsertPostgresModelStudioTrainingJobs",
      "upsertPostgresToolResults",
      "upsertPostgresMemoryEntries",
      "upsertPostgresMemoryProposals",
      "upsertPostgresMemorySkills",
      "upsertPostgresMaterializationJobs",
      "upsertPostgresAgentSessions",
      "upsertPostgresScenarioRuns",
      "upsertPostgresSqlStudioWorkspaceStates",
      "upsertPostgresApplicationWorkbenches",
      "upsertPostgresMarketplaceInstallations",
      "upsertPostgresWorkshopDrafts",
      "upsertPostgresWorkshopPublishedApps",
      "upsertPostgresWorkflowLineageRelationships",
      "upsertPostgresWorkflowLineageRemovedEdges",
      "contiguousEventAppends",
      "contiguousTransactionAppends",
      "contiguousProjectUpserts",
      "contiguousProjectResourceUpserts",
      "contiguousPlatformSecretUpserts",
      "contiguousCodeBuildUpserts",
      "contiguousCodeProposalUpserts",
      "contiguousCodeRepositoryUpserts",
      "contiguousCodeBranchUpserts",
      "contiguousCodeFileUpserts",
      "contiguousCodeCommitUpserts",
      "contiguousDataConnectionConnectorAgentUpserts",
      "contiguousDataConnectionOperationUpserts",
      "contiguousDataConnectionSyncRunUpserts",
      "contiguousDataConnectionSyncSnapshotUpserts",
      "contiguousObjectSetPolicyUpserts",
      "contiguousObjectSetUpserts",
      "contiguousSavedObjectSetUpserts",
      "contiguousAgentDraftUpserts",
      "contiguousAgentRunUpserts",
      "contiguousLogicDraftUpserts",
      "contiguousLogicRunUpserts",
      "contiguousLogicEvalRunUpserts",
      "contiguousLogicEvalComparisonUpserts",
      "contiguousModelStudioModelUpserts",
      "contiguousModelStudioTrainingJobUpserts",
      "contiguousToolResultUpserts",
      "contiguousMemoryEntryUpserts",
      "contiguousMemoryProposalUpserts",
      "contiguousMemorySkillUpserts",
      "contiguousMaterializationJobUpserts",
      "contiguousAgentSessionUpserts",
      "contiguousScenarioRunUpserts",
      "contiguousSqlStudioWorkspaceStateUpserts",
      "contiguousApplicationWorkbenchUpserts",
      "contiguousMarketplaceInstallationUpserts",
      "contiguousWorkshopDraftUpserts",
      "contiguousWorkshopPublishedAppUpserts",
      "contiguousWorkflowLineageRelationshipUpserts",
      "contiguousWorkflowLineageRemovedEdgeUpserts"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL write-batch dispatch must preserve contiguous bulk helper routing (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_write_operation_dispatch.ts") {
    for (const token of [
      "applyPostgresWriteOperation",
      "upsertPostgresRecord",
      "setPostgresValue",
      "upsertPostgresAipControlSettings",
      "upsertPostgresPlatformSecret",
      "upsertPostgresWorkflowLineageSettings",
      "upsertPostgresWorkflowLineageSnapshot",
      "replacePostgresOntologyDefinitionProjections",
      "clearPostgresOntologyDefinitionProjections",
      "upsertPostgresObjectSet",
      "upsertPostgresSavedObjectSet",
      "upsertPostgresObjectSetPolicy",
      "replacePostgresObjectSetMembersFromQuery",
      "replacePostgresObjectIndex",
      "upsertPostgresFoundryConfigDraft",
      "upsertPostgresFoundryConfigPublishedDraft",
      "setPostgresFoundryConfigWorkspace",
      "appendPostgresFoundryConfigAudit",
      "upsertPostgresFoundryConfigOverlayApproval",
      "upsertPostgresCodeBuild",
      "upsertPostgresCodeProposal",
      "upsertPostgresCodeRepository",
      "upsertPostgresCodeBranch",
      "upsertPostgresCodeFile",
      "upsertPostgresCodeCommit",
      "upsertPostgresProject",
      "upsertPostgresProjectResource",
      "upsertPostgresModelResourceRegistry",
      "upsertPostgresAgentDraft",
      "upsertPostgresAgentRun",
      "upsertPostgresLogicDraft",
      "upsertPostgresLogicRun",
      "upsertPostgresLogicEvalRun",
      "upsertPostgresLogicEvalComparison",
      "upsertPostgresDataConnectionConnectorAgent",
      "upsertPostgresDataConnectionOperation",
      "upsertPostgresDataConnectionSyncRun",
      "upsertPostgresDataConnectionSyncSnapshot",
      "upsertPostgresAgentSession",
      "upsertPostgresToolResult",
      "upsertPostgresMemoryEntry",
      "upsertPostgresMemoryProposal",
      "upsertPostgresMemorySkill",
      "upsertPostgresMaterializationJob",
      "upsertPostgresScenarioRun",
      "upsertPostgresSqlStudioWorkspaceState",
      "upsertPostgresApplicationWorkbench",
      "upsertPostgresModelStudioModel",
      "upsertPostgresModelStudioTrainingJob",
      "upsertPostgresMarketplaceInstallation",
      "upsertPostgresWorkshopDraft",
      "upsertPostgresWorkshopPublishedApp",
      "upsertPostgresControlPanelApproval",
      "replacePostgresProjectResourceFiles",
      "appendPostgresProjectResourceFiles",
      "compactPostgresProjectResourceFiles",
      "deletePostgresProjectResourceFiles",
      "upsertPostgresWorkflowLineageRelationship",
      "upsertPostgresWorkflowLineageRemovedEdge",
      "appendPostgresEvent",
      "appendPostgresTransaction",
      "setPostgresProjectionCheckpoint",
      "upsertPostgresMemorySettings",
      "const exhaustive: never = operation"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL single-operation dispatch must preserve every write operation routing path (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_domains.ts") {
    for (const token of [
      "createPostgresPlatformPersistenceDomains",
      "PostgresPlatformPersistenceDomains",
      "PostgresPlatformAssetGraphPersistence",
      "PostgresPlatformAipControlPersistence",
      "PostgresPlatformCodePersistence",
      "PostgresDataConnectionConnectorAgentPersistence",
      "PostgresPlatformWorkflowLineagePersistence",
      "PostgresPlatformOntologyDefinitionPersistence",
      "PostgresPlatformObjectIndexPersistence",
      "PostgresFoundryConfigPersistence",
      "PostgresPlatformAgentPersistence",
      "PostgresPlatformLogicDraftPersistence",
      "PostgresPlatformModelResourceRegistryPersistence",
      "PostgresDataConnectionAuditPersistence",
      "PostgresPlatformCoreAuditPersistence",
      "PostgresPlatformMemoryPersistence",
      "PostgresPlatformMaterializationPersistence",
      "PostgresPlatformScenarioRunPersistence",
      "PostgresPlatformSqlStudioPersistence",
      "PostgresPlatformApplicationWorkbenchPersistence",
      "PostgresPlatformModelStudioPersistence",
      "PostgresPlatformSecretPersistence",
      "PostgresPlatformExperiencePersistence",
      "PostgresPlatformProjectResourcePersistence",
      "PostgresPlatformProjectResourceFilePersistence"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL domain persistence wiring must keep every domain service registered (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_domains.test.ts") {
    for (const token of [
      "createPostgresPlatformPersistenceDomains",
      "PostgresPlatformPersistenceDomains",
      "Object.keys(domains).sort()",
      "Object.keys(expected).sort()",
      "instanceof implementation",
      "PostgresPlatformMaterializationPersistence",
      "PostgresPlatformProjectResourceFilePersistence",
      "PostgresPlatformWorkflowLineagePersistence"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL domain wiring test must verify complete domain helper registration (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_benchmark.ts") {
    for (const token of [
      "platformDatabaseUrl",
      "PostgresPlatformPersistenceService",
      "export async function main",
      "pathToFileURL",
      "import.meta.url === pathToFileURL(resolve(process.argv[1])).href",
      "export function benchmarkOperations",
      "export function summarizeBenchmarkOperationGeneration",
      "export function benchmarkWorkerBatchIndexes",
      "export function summarizeBenchmarkConcurrency",
      "export function estimateBenchmarkWriteImpact",
      "export function parseBenchmarkOptions",
      "export function resolveAppRoot",
      "export function countOperationKinds",
      "benchmarkCleanupVacuumTables",
      "writeBatch(operations)",
      "project.upsert",
      "project-resource.upsert",
      "project-resource-files.append",
      "object-index.replace",
      "event.append",
      "transaction.append",
      "--dry-run",
      "--assume-schema-current",
      "db:benchmark:current-schema",
      "db:benchmark:cleanup:dry-run",
      "--cleanup",
      "--yes",
      "--profile",
      "--concurrency",
      "control-plane-100k",
      "control-plane-1m",
      "mixed-object-file",
      "writeImpact",
      "concurrencyPlan",
      "totalWallClockMs",
      "sequentialOperationsPerSecond",
      "estimatedRows",
      "estimatedPayloadBytes",
      "critical_batch_operations",
      "critical_batch_estimated_rows",
      "critical_batch_payload_bytes",
      "Dry-run output includes writeImpact",
      "Concurrent workers sharing the total batch count",
      "--batch-size",
      "--help",
      "printBenchmarkHelp",
      "resolveAppRoot",
      "apps\", \"api\", \"schema\", \"baseline",
      "appRoot",
      "loadDotEnv",
      "writeBatchTransactionGuardStatements",
      "applyPostgresBulkWriteBatch",
      "countBenchmarkRows",
      "deleteBenchmarkRows",
      "organization_id = $1 and space_id = $2 and namespace = $3",
      "metadata @> '{\\\"benchmark\\\": true}'::jsonb",
      "sourceMetadata",
      "payload @> '{\\\"benchmark\\\": true}'::jsonb",
      "snapshot_id like 'benchmark-object-index:%'",
      "project_id like 'benchmark-project-%'",
      "delete from platform_events",
      "delete from platform_transactions",
      "delete from platform_project_resource_file_manifests",
      "delete from platform_project_resource_file_transactions",
      "delete from platform_project_resource_file_transaction_refs",
      "delete from platform_project_resource_files",
      "delete from platform_object_links",
      "delete from platform_indexed_objects",
      "delete from platform_object_providers",
      "delete from platform_object_index_snapshots",
      "delete from platform_resources",
      "delete from platform_projects",
      "vacuum (analyze)",
      "vacuumedTables",
      "operationsPerSecond",
      "FOUNDRY_DATABASE_URL or DATABASE_URL is required"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL persistence benchmark must preserve optional DB-gated writeBatch coverage (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_governed_external_task_claim_benchmark.ts") {
    for (const token of [
      "parseGovernedTaskClaimBenchmarkOptions",
      "createGovernedTaskClaimWorkerPlans",
      "governedTaskClaimBenchmarkViolations",
      "shared-capabilities",
      "partitioned-capabilities",
      "generate_series",
      "claimNextRun",
      "performance.now()",
      "duplicateClaims",
      "genericRows",
      "cleanupResidualRows",
      "governedTaskBenchmarkResidualRows",
      "--max-p95-ms",
      "--min-throughput",
      "Real governed-task claim benchmark writes require --yes",
      "cleanupGovernedTaskBenchmark",
      "delete from platform_governed_external_task_runs",
      "delete from platform_events",
      "Promise.allSettled([persistence.close(), adminPool.end()])"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed-task claim benchmark must preserve isolated seeding, contention modes, correctness checks, thresholds, and cleanup (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/tests/platform_governed_external_task_claim_benchmark.test.ts") {
    for (const token of [
      "parses bounded workload and regression gate options",
      "rejects unsafe or impossible workloads",
      "distributes claims across worker lanes and exposes lock affinity",
      "rejects correctness or performance drift",
      "--max-p95-ms",
      "duplicate run claims",
      "governed-task rows leaked outside dedicated task storage"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed-task claim benchmark tests must preserve workload, lock-affinity, correctness, and threshold coverage (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_benchmark.test.ts") {
    for (const token of [
      "parseBenchmarkOptions([])",
      "--assume-schema-current",
      "control-plane-100k",
      "mixed-object-file",
      "summarizeBenchmarkOperationGeneration",
      "benchmarkWorkerBatchIndexes",
      "estimateBenchmarkWriteImpact",
      "benchmarkCleanupVacuumTables",
      "assert.throws",
      "benchmarkOperations(options, 1, \"run-test\")",
      "countOperationKinds(operations)",
      "transaction-size review",
      "without multiplying workload",
      "critical_batch_operations",
      "critical_batch_estimated_rows",
      "critical_batch_payload_bytes",
      "\"project-resource-files.append\": 2",
      "\"object-index.replace\": 1",
      "benchmark-object-index:run-test:1",
      "platform_project_resource_file_transaction_refs",
      "platform_indexed_objects",
      "platform_object_links",
      "resolveAppRoot(process.cwd())",
      "benchmark-transaction-run-test-3"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL benchmark helper tests must cover option parsing, operation generation, and repo-root resolution (${token})`);
      }
    }
  }
  if (file === "apps/api/package.json") {
    for (const token of [
      "test:postgres-persistence",
      "src/core/persistence/postgres/tests/*.test.ts",
      "postgres:benchmark",
      "platform_persistence_postgres_benchmark.ts",
      "postgres:benchmark:dry-run",
      "--dry-run --batches 2 --batch-size 3",
      "postgres:benchmark:current-schema",
      "--assume-schema-current --batches 3 --batch-size 1000",
      "postgres:benchmark:cleanup:dry-run",
      "--cleanup --dry-run",
      "postgres:benchmark:help",
      "postgres:governed-task-claim-benchmark",
      "platform_governed_external_task_claim_benchmark.ts",
      "postgres:governed-task-claim-benchmark:dry-run",
      "postgres:governed-task-claim-benchmark:gate"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: API package must expose PostgreSQL persistence benchmark scripts (${token})`);
      }
    }
  }
  if (file === "package.json") {
    for (const token of [
      "db:benchmark",
      "npm --prefix apps/api run postgres:benchmark --",
      "db:benchmark:dry-run",
      "npm --prefix apps/api run postgres:benchmark:dry-run",
      "db:benchmark:current-schema",
      "npm --prefix apps/api run postgres:benchmark:current-schema",
      "db:benchmark:cleanup:dry-run",
      "npm --prefix apps/api run postgres:benchmark:cleanup:dry-run",
      "db:benchmark:help",
      "db:governed-tasks:claim-benchmark",
      "npm --prefix apps/api run postgres:governed-task-claim-benchmark --",
      "db:governed-tasks:claim-benchmark:dry-run",
      "db:governed-tasks:claim-benchmark:gate",
      "db:benchmark:soak",
      "node tools/database/run_foundry_platform_db_benchmark_soak.mjs",
      "db:benchmark:soak:series",
      "node tools/database/run_foundry_platform_db_benchmark_soak.mjs --iterations 3",
      "db:benchmark:soak:test",
      "node --test tools/database/run_foundry_platform_db_benchmark_soak.test.mjs",
      "db:scale:gate",
      "node tools/database/run_foundry_platform_db_scale_gate.mjs",
      "db:scale:gate:test",
      "node --test tools/database/run_foundry_platform_db_scale_gate.test.mjs",
      "db:scale:snapshot",
      "node tools/database/run_foundry_platform_db_scale_snapshot.mjs",
      "db:scale:snapshot:test",
      "node --test tools/database/run_foundry_platform_db_scale_snapshot.test.mjs",
      "db:storage:trend",
      "node tools/database/check_foundry_platform_db_storage_trend.mjs",
      "db:storage:trend:test",
      "node --test tools/database/platform_time_evidence.test.mjs tools/database/check_foundry_platform_db_storage_trend.test.mjs",
      "db:scale:evidence",
      "node tools/database/run_foundry_platform_db_scale_evidence.mjs",
      "db:scale:evidence:smoke",
      "node tools/database/run_foundry_platform_db_scale_evidence.mjs --profile smoke",
      "db:scale:evidence:multi-hour",
      "node tools/database/run_foundry_platform_db_scale_evidence.mjs --profile multi-hour",
      "db:scale:evidence:status",
      "node tools/database/run_foundry_platform_db_scale_evidence.mjs --status",
      "db:scale:evidence:test",
      "node --test tools/database/run_foundry_platform_db_scale_evidence.test.mjs tools/database/run_foundry_platform_db_scale_evidence_status.test.mjs tools/database/run_foundry_platform_db_scale_evidence_health_contract.test.mjs tools/database/run_foundry_platform_db_scale_evidence_summary.test.mjs",
      "db:index:status",
      "node tools/database/check_foundry_platform_db_indexes.mjs",
      "db:index:repair-plan",
      "node tools/database/check_foundry_platform_db_indexes.mjs --repair-plan",
      "db:index:status:test",
      "db:readiness:status",
      "node tools/database/check_foundry_platform_db_readiness.mjs",
      "db:readiness:status:test",
      "db:storage:status",
      "node tools/database/check_foundry_platform_db_storage.mjs",
      "db:storage:status:test",
      "db:capacity:status",
      "node tools/database/check_foundry_platform_db_capacity.mjs",
      "db:capacity:status:test",
      "db:conflict-keys:status",
      "node tools/database/check_foundry_platform_db_conflict_keys.mjs",
      "db:conflict-keys:status:test",
      "db:retention:status",
      "node tools/database/check_foundry_platform_db_retention.mjs",
      "db:retention:status:test",
      "db:retention:policy",
      "node tools/database/check_foundry_platform_db_retention_policy.mjs",
      "db:retention:policy:test",
      "node --test tools/database/check_foundry_platform_db_retention_policy.test.mjs",
      "db:retention:archive",
      "node tools/database/archive_foundry_platform_db_retention.mjs",
      "db:retention:archive:probe",
      "node tools/database/run_foundry_platform_db_retention_archive_probe.mjs",
      "db:retention:archive:probe:test",
      "node --test tools/database/run_foundry_platform_db_retention_archive_probe.test.mjs",
      "db:locks:status",
      "node tools/database/check_foundry_platform_db_locks.mjs",
      "db:locks:status:test",
    "db:query-plans:status",
    "node tools/database/check_foundry_platform_db_query_plans.mjs",
    "db:query-plans:coverage",
    "node tools/database/check_foundry_platform_db_query_plans.mjs --coverage --strict",
    "db:query-plans:production-review",
    "node tools/database/check_foundry_platform_db_query_plans.mjs --production-review",
    "db:query-plans:status:test",
      "db:query-plans:evidence",
      "node tools/database/run_foundry_platform_db_query_plan_evidence.mjs",
      "db:query-plans:evidence:series",
      "node tools/database/run_foundry_platform_db_query_plan_evidence.mjs --iterations 3",
      "db:query-plans:evidence:test",
      "node --test tools/database/run_foundry_platform_db_query_plan_evidence.test.mjs",
      "db:query-plans:probe",
      "node tools/database/run_foundry_platform_db_query_plan_probe.mjs",
      "db:query-plans:probe:test",
      "node --test tools/database/run_foundry_platform_db_query_plan_probe.test.mjs",
      "db:projections:status",
      "node tools/database/check_foundry_platform_db_projections.mjs",
      "db:projections:status:test"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: root package must expose PostgreSQL persistence benchmark scripts near database tooling (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_writes.ts") {
    for (const token of [
      "upsertPostgresDataConnectionOperation",
      "upsertPostgresDataConnectionOperations",
      "upsertPostgresDataConnectionSyncRun",
      "upsertPostgresDataConnectionSyncRuns",
      "upsertPostgresDataConnectionSyncSnapshot",
      "upsertPostgresDataConnectionSyncSnapshots",
      "upsertPostgresDataConnectionWriteBackProposal",
      "upsertPostgresDataConnectionSyncSchedule",
      "upsertPostgresDataConnectionSourceMirror",
      "upsertPostgresDataConnectionSourceMirrorRun",
      "upsertPostgresDataConnectionMirrorSchemaReview",
      "upsertPostgresPlatformExecution",
      "upsertPostgresPlatformExecutions",
      "registerDataConnectionExecutionKind",
      "registerDataConnectionExecutionKindsForOperations",
      "dataConnectionOperationExecutionInput",
      "dataConnectionSyncRunExecutionInput",
      "dataConnectionSyncSnapshotExecutionInput",
      "dataConnectionSourceMirrorRunExecutionInput",
      "DATA_CONNECTION_OPERATION_EXECUTION_KIND",
      "DATA_CONNECTION_SYNC_RUN_EXECUTION_KIND",
      "DATA_CONNECTION_SYNC_SNAPSHOT_EXECUTION_KIND",
      "DATA_CONNECTION_SOURCE_MIRROR_RUN_EXECUTION_KIND",
      "platform_data_connection_writeback_proposals",
      "platform_data_connection_sync_schedules",
      "platform_data_connection_source_mirrors",
      "platform_data_connection_mirror_schema_reviews"
    ]) {
      if (!source.includes(token)) {
      errors.push(`${file}: Data Connection audit PostgreSQL writes must stay in the dedicated helper while preserving bulk upsert paths (${token})`);
    }
    for (const token of [
      "platform_data_connection_operations",
      "platform_data_connection_operation_refs",
      "platform_data_connection_sync_runs",
      "platform_data_connection_sync_run_refs",
      "platform_data_connection_sync_snapshots",
      "platform_data_connection_sync_snapshot_refs",
      "platform_data_connection_source_mirror_runs",
      "platform_data_connection_source_mirror_run_refs"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection runtime writes must not restore legacy dedicated history storage (${token})`);
      }
    }
    }
    if (
      source.includes("WRITEBACK_PROPOSAL_RECORD_TYPE")
      || source.includes("SYNC_SCHEDULE_RECORD_TYPE")
      || source.includes("upsertPostgresRecord")
      || source.includes("getPostgresRecord")
      || source.includes("listPostgresRecords")
    ) {
      errors.push(`${file}: Data Connection writeback proposals and sync schedules must use dedicated tables instead of generic platform_records`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_executions.ts") {
    for (const token of [
      "DATA_CONNECTION_OPERATION_EXECUTION_KIND",
      "DATA_CONNECTION_SYNC_RUN_EXECUTION_KIND",
      "DATA_CONNECTION_SYNC_SNAPSHOT_EXECUTION_KIND",
      "DATA_CONNECTION_SOURCE_MIRROR_RUN_EXECUTION_KIND",
      "dataConnectionOperationExecutionId",
      "dataConnectionSyncRunExecutionId",
      "dataConnectionSyncSnapshotExecutionId",
      "dataConnectionSourceMirrorRunExecutionId",
      "dataConnectionOperationExecutionInput",
      "dataConnectionSyncRunExecutionInput",
      "dataConnectionSyncSnapshotExecutionInput",
      "dataConnectionSourceMirrorRunExecutionInput",
      "registerDataConnectionExecutionKind",
      "registerDataConnectionExecutionKindsForOperations",
      "registerPostgresPlatformExecutionKind",
      "attempt: 1",
      "owner: \"data-connection\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection runtime history must stay adapted to the shared Execution Kernel (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/postgres_simulation_store.ts") {
    for (const token of [
      "platform_simulation_run_cursors",
      "platform_execution_records",
      "SIMULATION_RUN_EXECUTION_KIND",
      "simulationRunExecutionId",
      "registerPostgresSimulationRunKind",
      "upsertPostgresSimulationRunExecution",
      "for update"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation run lifecycle must stay on the shared Execution Kernel with an atomic cursor projection (${token})`);
      }
    }
    if (source.includes("platform_simulation_runs")) {
      errors.push(`${file}: Simulation runtime must not restore the legacy dedicated run table`);
    }
  }
  if (file === "apps/api/src/platform/simulation/postgres_simulation_executions.ts") {
    for (const token of [
      "SIMULATION_RUN_EXECUTION_KIND",
      "platform.simulation.run",
      "simulation/run/",
      "registerPostgresPlatformExecutionKind",
      "upsertPostgresPlatformExecution",
      "attempt: 1",
      "owner: \"simulation\"",
      "projection: \"platform_simulation_run_cursors\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation execution adapter must preserve the canonical run kind and one-attempt contract (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_scenario_executions.ts") {
    for (const token of [
      "AI_SCENARIO_RUN_EXECUTION_KIND",
      "platform.ai.scenario-run",
      "ai/scenario-run/",
      "registerPostgresPlatformExecutionKind",
      "upsertPostgresPlatformExecution",
      "upsertPostgresPlatformExecutions",
      "attempt: 1",
      "owner: \"ai-scenarios\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AI scenario execution adapter must preserve the canonical kind and one-attempt bulk contract (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_code_executions.ts") {
    for (const token of ["CODE_BUILD_EXECUTION_KIND", "platform.code.build", "code/build/", "registerPostgresPlatformExecutionKind", "upsertPostgresPlatformExecutions", "owner: \"code\""]) {
      if (!source.includes(token)) errors.push(`${file}: Code build adapter must preserve the canonical execution contract (${token})`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_model_studio_executions.ts") {
    for (const token of ["MODEL_TRAINING_EXECUTION_KIND", "platform.model-studio.training-job", "model-studio/training-job/", "registerPostgresPlatformExecutionKind", "upsertPostgresPlatformExecutions", "runtimeAuthority: \"external_worker\""]) {
      if (!source.includes(token)) errors.push(`${file}: Model Studio training adapter must preserve external-runtime lifecycle mirroring (${token})`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_append.ts") {
    for (const token of [
      "appendPostgresEvent",
      "appendPostgresEvents",
      "appendPostgresTransaction",
      "appendPostgresTransactions",
      "listPostgresTransactions",
      "appendTransactionSql",
      "persistenceTransactionContentMatches",
      "platform_events",
      "platform_transactions",
      "platform_transaction_idempotency",
      "platform_transaction_payload_blobs",
      "platform_transaction_payload_blobs.payload = excluded.payload",
      "persisted_payloads",
      "digest collision",
      "platform_transaction_receipts",
      "from platform_transaction_records",
      "jsonb_to_recordset",
      "serializedPostgresJsonbBatches(events,",
      "serializedPostgresJsonbBatches(transactions,",
      "batch.json",
      "with raw_requested as",
      "requested as (",
      "request_rank = 1",
      "pg_get_serial_sequence('platform_transactions', 'transaction_seq')",
      "join lateral",
      "saved_rows as materialized",
      "insert into platform_dataset_kernel_projection_heads",
      "excluded.transaction_seq > platform_dataset_kernel_projection_heads.transaction_seq"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: append-only PostgreSQL events and transactions must stay in the dedicated helper while preserving bulk append paths (${token})`);
      }
    }
    if (/chunks\((?:events|transactions)\.map/.test(source) || /JSON\.stringify\(batch\)/.test(source)) {
      errors.push(`${file}: append-only PostgreSQL bulk writes must map and serialize bounded JSONB batches without whole-input copies`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_core_store.ts") {
    for (const token of [
      "upsertPostgresRecord",
      "getPostgresRecord",
      "listPostgresRecords",
      "setPostgresValue",
      "getPostgresValue",
      "listPostgresValues",
      "PlatformPersistenceConflictError",
      "platform_dataset_kernel_primitives",
      "platform.materialization.failure-review",
      "PostgreSQL generic key-value persistence has been removed",
      "payloadTextFilterExpression",
      "decodePersistenceRecordCursor",
      "primitive_id <",
      "update platform_dataset_kernel_primitives",
      "payload->>'status'",
      "on conflict (organization_id, space_id, namespace, primitive_type, primitive_id)",
      "platform_resource_versions",
      "serializedPostgresJsonbBatches(recordsByKey.values()",
      "serializedPostgresJsonbBatches(summary.values()",
      "batch.json"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Kernel primitives and materialization review resources must preserve guarded writes while generic key-values remain removed (${token})`);
      }
    }
    if (/\boffset\s+(?:\$\d+|\d+|all\b|\$\{)/i.test(source)) {
      errors.push(`${file}: generic record/value PostgreSQL pages must use cursor-only keyset pagination without SQL offset`);
    }
    if (/JSON\.stringify\(\[\.\.\.summary\.values\(\)\]/.test(source)) {
      errors.push(`${file}: Dataset Kernel summary writes must not serialize one whole transformed summary array`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_generic_summary.ts") {
    for (const token of [
      "incrementPostgresEventSummary",
      "serializedPostgresJsonbBatches(increments",
      "batch.json",
      "platform_event_summary"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: event summary increments must use bounded JSONB batches (${token})`);
      }
    }
    if (/JSON\.stringify\(increments\.map/.test(source)) {
      errors.push(`${file}: event summary increments must not materialize one whole transformed array`);
    }
  }
  if (file === "apps/api/src/core/persistence/platform_persistence_helpers.ts") {
    for (const token of [
      "encodePersistenceRecordCursor",
      "decodePersistenceRecordCursor",
      "persistenceRecordAfterCursor",
      "cursor = encodePersistenceRecordCursor",
      "...(cursor ? { cursor } : {})"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: listAllPersistenceRecords must keep cursor continuation for large generic record scans (${token})`);
      }
    }
    if (/\boffset\b/i.test(source)) {
      errors.push(`${file}: listAllPersistenceRecords must ignore legacy offset and use cursor-only continuation`);
    }
  }
  if (file === "apps/api/src/core/persistence/platform_materialization_worker.ts") {
    for (const token of [
      "completeMaterializationJob",
      "status: \"lost_lease\"",
      "materialization job lease was lost before terminal update"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: materialization workers must fence terminal writes and report lost leases instead of overwriting reclaimed jobs (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_materializations.ts") {
    if (!source.includes("completePostgresMaterializationJob") || !hasMaterializationTerminalWriteLeaseGuard(source)) {
      errors.push(`${file}: PostgreSQL materialization terminal writes must be guarded by status, worker id, and lease token using the dedicated completion parameter list`);
    }
  }
  if (file === "apps/api/src/core/persistence/platform_materialization_worker.test.ts") {
    for (const token of [
      "does not write terminal success after another worker reclaims the lease",
      "lost_lease",
      "lease-token-two"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: materialization worker tests must cover stale terminal writes after lease reclaim (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_materializations.test.ts") {
    if (!hasMaterializationTerminalWriteTestCoverage(source)) {
      errors.push(`${file}: PostgreSQL materialization tests must cover status, worker-id, lease-token, and stale-worker terminal fencing`);
    }
  }
}
