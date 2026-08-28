import { checkPersistenceProjectionDomainBoundary } from "./persistence_fallback_projection_domain_checks.mjs";
import { checkPersistenceKernelDomainBoundary } from "./persistence_fallback_kernel_domain_checks.mjs";

const atomicJsonbBoundedFiles = new Set([
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_core_audit.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_execution_kernel.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_logic_draft_writes.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_materializations.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_memory.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_objects.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_resource_kernel.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_sql_studio.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_workflow_lineage.ts"
]);
const directJsonSerializationAllowances = new Map([
  [
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_aggregation.ts",
    'return JSON.stringify(canonicalAggregationKey(value)) ?? "undefined";'
  ],
  [
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_resources.ts",
    "return JSON.stringify(value);"
  ]
]);
const productionPostgresJsonSerializationAllowances = new Map([
  ["apps/api/src/core/persistence/postgres/platform_governed_external_task_claim_benchmark.ts", 2],
  ["apps/api/src/core/persistence/postgres/platform_persistence_postgres_benchmark.ts", 5],
  ["apps/api/src/core/persistence/postgres/platform_persistence_postgres_jsonb_batches.ts", 2],
  ["apps/api/src/core/persistence/postgres/platform_persistence_postgres_model.ts", 1],
  ["apps/api/src/core/persistence/postgres/platform_persistence_postgres_write_operation_dispatch.ts", 1],
  ["apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_aggregation.ts", 1],
  ["apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_resources.ts", 1]
]);

export function checkPersistenceDomainFallbackBoundary(file, source, errors) {
  if (file.startsWith("apps/api/src/core/persistence/postgres/")
    && !file.includes("/tests/")
    && !file.endsWith(".test.ts")) {
    const directSerializations = source.match(/JSON\.stringify\(/g)?.length ?? 0;
    const allowedSerializations = productionPostgresJsonSerializationAllowances.get(file) ?? 0;
    if (directSerializations !== allowedSerializations) {
      errors.push(`${file}: direct JSON serialization count ${directSerializations} must match the reviewed non-write allowance ${allowedSerializations}; PostgreSQL JSONB parameters must use shared bounded serializers`);
    }
  }
  if (file.startsWith("apps/api/src/core/persistence/postgres/domains/")) {
    const directSerializations = source.match(/JSON\.stringify\(/g)?.length ?? 0;
    const allowedSerialization = directJsonSerializationAllowances.get(file);
    if (allowedSerialization) {
      if (directSerializations !== 1 || !source.includes(allowedSerialization)) {
        errors.push(`${file}: direct JSON serialization must remain limited to its one bounded non-write canonicalization`);
      }
    } else if (directSerializations > 0) {
      errors.push(`${file}: PostgreSQL domain JSONB parameters must use shared row-and-byte bounded serializers`);
    }
  }
  if (atomicJsonbBoundedFiles.has(file)) {
    if (!source.includes("serializedPostgresJsonbValue")) {
      errors.push(`${file}: atomic PostgreSQL JSONB values must use the shared encoded-byte guard`);
    }
    if (/JSON\.stringify\(/.test(source)) {
      errors.push(`${file}: atomic PostgreSQL JSONB values must not bypass the shared encoded-byte guard`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_writes.ts") {
    if (!source.includes("serializedPostgresJsonbValue")) {
      errors.push(`${file}: atomic Data Connection JSONB writes must use the shared encoded-byte guard`);
    }
  }
  if (file.startsWith("apps/api/src/core/persistence/postgres/domains/")
    && /upsertPostgresPlatformExecutions\(client,\s*operations\.map\(/.test(source)) {
    errors.push(`${file}: Execution Kernel bulk writers must map execution payloads lazily instead of copying the whole operation array`);
  }
  if (file.startsWith("apps/api/src/core/persistence/postgres/domains/")
    && /upsertPostgresPlatformResource(?:s|Relations)\(\s*client,\s*group\.map\(/s.test(source)) {
    errors.push(`${file}: Resource Kernel adapters must map tenant-group payloads lazily instead of copying the whole group`);
  }
  if (file === "apps/api/src/routes/persistence_materialization_routes.ts") {
    for (const token of [
      "/api/runtime/persistence/project-resources/compact",
      "projectResourceCompactionMaterializationJob",
      "project_resource_compaction",
      "project_resource",
      "projectId is required",
      "resourceId is required"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project resource file compaction must stay queued through materialization jobs instead of only inline request handling (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/persistence.ts") {
    for (const token of [
      "healthQuery",
      "optionalSearchParam(url, \"namespace\")",
      "optionalSearchParam(url, \"area\")",
      "optionalSearchParam(url, \"stream\")",
      "optionalSearchParam(url, \"projectionId\")",
      "boundedLimit(url.searchParams.get(\"limit\"), 200, 500)",
      "projectionHealth(healthQuery)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: projection health route must pass bounded scope filters into persistence instead of reading every projection stream (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/data_connection.ts") {
    for (const token of [
      "dataConnectionSourceMirrorSummaryRequiresExplicitScope(url, scope)",
      "dataConnectionProjectlessSourceMirrorSummaryRequested(url, scope)",
      "requireProjectlessSourceMirrorSummaryAccess(request, context)",
      "requireRouteSessionUser(request, context.auth)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source mirror summary routes must reject unbounded health/governance scans unless explicitly global (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/data_connection_source_mirror_routes.ts"
    && (source.includes("handleDataConnectionSourceMirrorRoutes(")
      || source.includes("dataConnectionSourceMirrorHealthScopeFromUrl("))) {
    for (const token of [
      "dataConnectionSourceMirrorSummaryScopeIsBounded(summaryScope)",
      "sourceMirrorSummaryGlobalRequested(url)",
      "source mirror summary requires bounded scope or global=true",
      "scope\") === \"global\"",
      "scope.sourceId && scope.sourceInstanceId",
      "scope.targetDatasetId && scope.schemaDigest",
      "dataConnectionProjectlessSourceMirrorSummaryScopeIsBounded(url)",
      "dataConnectionSourceMirrorSummaryRequiresExplicitScope",
      "dataConnectionSourceMirrorSummaryScopeIsBounded"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source mirror summary routes must reject unbounded health/governance scans unless explicitly global (${token})`);
      }
    }
  }
  if (file === "apps/api/src/http/platform_core_route_contributions.ts") {
    for (const token of [
      "createPlatformCoreMaterializationWorkerService",
      "materializationWorker"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: persistence routes must delegate materialization worker wiring through the core preset service (${token})`);
      }
    }
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_materialization.ts") {
    for (const token of [
      "projectResourceFileCompactionMaterializationHandler",
      "project_resource_compaction"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: core materialization worker preset must register project resource file compaction handler (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/projects/platform_project_resource_file_materialization.ts") {
    for (const token of [
      "projectResourceFileCompactionMaterializationHandler",
      "compactResourceFiles",
      "project_resource_compaction",
      "projectServiceAccessElevation",
      "transactionId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project resource file compaction materialization must execute through the project service and report transaction output (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_projection.ts") {
    for (const token of [
      "getPostgresProjectionCheckpoint",
      "setPostgresProjectionCheckpoint",
      "claimPostgresProjectionLease",
      "claimPostgresProjectionBatch",
      "releasePostgresProjectionLease",
      "completePostgresProjectionBatch",
      "setProjectionCheckpointSql",
      "claimProjectionBatchSql",
      "claimProjectionLeaseSql",
      "releaseProjectionLeaseSql",
      "writeBatchTransactionGuardStatements",
      "projectionBatchLimit",
      "platform_projection_checkpoints",
      "claimProjectionBatchSql",
      "claimProjectionLeaseSql",
      "rollback",
      "commit"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: projection PostgreSQL leases, checkpoints, and batch claims must stay in the dedicated helper while preserving transaction guards (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_audit.ts") {
    for (const token of [
      "requireSourceMirrorSummaryScope(filters, \"health\")",
      "requireSourceMirrorSummaryScope(filters, \"governance\")",
      "sourceMirrorSummaryScopeIsBounded(filters)",
      "filters.global === true",
      "source mirror ${summary} summary requires bounded scope or global=true",
      "filters.sourceId && filters.sourceInstanceId",
      "filters.targetDatasetId && filters.schemaDigest"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source mirror PostgreSQL summaries must require bounded scope or explicit global reads before count aggregates (${token})`);
      }
    }
    for (const token of [
      "DATA_CONNECTION_SYNC_SNAPSHOT_EXECUTION_KIND",
      "dataConnectionSyncSnapshotExecutionId(options.snapshotId)",
      "appendDataConnectionExecutionProjectFilters(where, params, options, {",
      "where.push(`execution_id = $${params.length}`)",
      "sourceId: options.sourceId",
      "appendDataConnectionExecutionMetadataFilters",
      "serializedPostgresJsonbValue(metadata, { valueLabel: 'Data Connection audit metadata filter' }).json",
      "where.push(`metadata @> $${params.length}::jsonb`)",
      "where.push(`correlation_id = $${params.length}`)",
      "from platform_execution_records"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync snapshot PostgreSQL artifact lookups must push snapshot, source, and sync filters into SQL (${token})`);
      }
    }
    if (/listSyncSnapshots[\s\S]{0,500}this\.listPayloads<DataConnectionSyncSnapshot>/.test(source)) {
      errors.push(`${file}: Data Connection sync snapshot PostgreSQL artifact lookups must not use the generic project-only listPayloads reader`);
    }
    if (/where\.push\(`[^`]*=\s*\$\{params\.length\}`\)/.test(source) || /limit\s+\$\{params\.length\}/.test(source)) {
      errors.push(`${file}: Data Connection Execution Kernel SQL must keep PostgreSQL dollar placeholders for dynamic parameter positions`);
    }
    for (const token of [
      "platform_data_connection_operations",
      "platform_data_connection_sync_runs",
      "platform_data_connection_sync_snapshots",
      "platform_data_connection_source_mirror_runs"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection runtime reads must not restore legacy dedicated history storage (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/storage/source_mirror_store.ts") {
    for (const token of [
      "requireSourceMirrorSummaryScope(filters, \"health\")",
      "requireSourceMirrorSummaryScope(filters, \"governance\")",
      "sourceMirrorSummaryScopeIsBounded(filters)",
      "filters.global === true",
      "source mirror ${summary} summary requires bounded scope or global=true",
      "filters.sourceId && filters.sourceInstanceId",
      "filters.targetDatasetId && filters.schemaDigest"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source mirror store summaries must require bounded scope or explicit global reads before fallback list scans (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_aip_control.ts") {
    for (const token of [
      "upsertPostgresAipControlSettings",
      "PostgresPlatformAipControlPersistence",
      "AIP_CONTROL_SETTINGS_RESOURCE_KIND",
      "registerPostgresPlatformResourceKind",
      "upsertPostgresPlatformResource",
      "PostgresPlatformResourceKernelPersistence",
      "registeredModels.length",
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AIP Control PostgreSQL reads and writes must use the governed resource kernel (${token})`);
      }
    }
    for (const token of [
      "platform_aip_control_settings",
      "default_chat_model_id",
      "default_embedding_model_id"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: AIP Control PostgreSQL persistence must not restore the legacy dedicated settings table (${token})`);
      }
    }
  }
  const logicDraftFacade = "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_logic_drafts.ts";
  const logicDraftWrites = "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_logic_draft_writes.ts";
  const logicDraftRepository = "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_logic_draft_repository.ts";
  const logicHistorySummary = "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_logic_history_summary.ts";
  const logicMonitoringWrites = "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_logic_monitoring_writes.ts";
  const requiredLogicTokens = file === logicDraftFacade
    ? [
        "platform_persistence_postgres_logic_draft_writes.js",
        "platform_persistence_postgres_logic_draft_repository.js",
        "platform_persistence_postgres_logic_monitoring_writes.js",
        "upsertPostgresLogicDrafts",
        "PostgresPlatformLogicDraftPersistence",
        "publishPostgresLogicFunctionVersion"
      ]
    : file === logicDraftWrites
      ? [
          "upsertPostgresLogicDraft",
          "upsertPostgresLogicDrafts",
          "upsertPostgresLogicRun",
          "upsertPostgresLogicRuns",
          "upsertPostgresLogicEvalRun",
          "upsertPostgresLogicEvalRuns",
          "upsertPostgresLogicEvalComparison",
          "upsertPostgresLogicEvalComparisons",
          "platform_logic_drafts",
          "platform_logic_draft_summary",
          "readPostgresLogicDraftSummaryScopes",
          "refreshPostgresLogicDraftSummaries",
          "LOGIC_RUN_EXECUTION_KIND",
          "LOGIC_EVAL_RUN_EXECUTION_KIND",
          "logicRunExecutionId",
          "logicEvalRunExecutionId",
          "registerPostgresPlatformExecutionKind",
          "upsertPostgresPlatformExecution",
          "upsertPostgresPlatformExecutions",
          "platform_logic_eval_comparisons",
          "jsonb_to_recordset",
          "serializedPostgresJsonbBatches",
          "logicOperationTenantGroups",
          "batch.json",
          "logicDraftTitleText",
          "\"zh-CN\"",
          "pass_rate_delta"
        ]
      : file === logicDraftRepository
        ? [
            "PostgresPlatformLogicDraftPersistence",
            "PostgresPlatformExecutionKernelPersistence",
            "platform_execution_records",
            "kind_id = $4",
            "summarizePostgresLogicRunHistory",
            "queryPostgresTenant"
          ]
        : file === logicHistorySummary
          ? [
              "POSTGRES_LOGIC_HISTORY_SUMMARY_PAGE_SIZE",
              "begin transaction isolation level repeatable read read only",
              "(kind_id, execution_id) >",
              "order by kind_id, execution_id",
              "metadata ->> 'logicHistoryRecordId'",
              "metadata ->> 'logicHistoryDigestEntry'",
              "createPlatformDatasetKernelLogicRunHistoryDigestAccumulator"
            ]
        : file === logicMonitoringWrites
          ? [
              "publishPostgresLogicFunctionVersion",
              "upsertPostgresLogicFunctionVersionConfiguration",
              "upsertPostgresLogicFunctionMonitor",
              "upsertPostgresLogicFunctionMonitoringAlert",
              "upsertPostgresLogicFunctionAlertSubscription",
              "upsertPostgresLogicFunctionAlertNotification",
              "platform_logic_function_versions",
              "platform_logic_function_monitors"
            ]
          : [];
  for (const token of requiredLogicTokens) {
    if (!source.includes(token)) {
      errors.push(`${file}: split Logic persistence modules must preserve their facade, dedicated tables, and Execution Kernel boundaries (${token})`);
    }
  }
  if (file === logicDraftWrites && (
    /chunks\((?:rows|operations\.map)/.test(source)
    || /JSON\.stringify\((?:batch|uniqueIdentities|uniqueScopes)\)/.test(source)
  )) {
    errors.push(`${file}: Logic Draft and comparison writes must not materialize whole transformed arrays or unmeasured summary parameters`);
  }
  if ([logicDraftFacade, logicDraftWrites, logicDraftRepository, logicHistorySummary, logicMonitoringWrites].includes(file)) {
    for (const token of [
      "platform_logic_run_refs",
      "platform_logic_runs",
      "platform_logic_eval_run_refs",
      "platform_logic_eval_runs"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Logic run/eval persistence must not restore legacy dedicated history storage (${token})`);
      }
    }
  }
  if (file === logicHistorySummary && /body\s*(?:->|#>>)/.test(source)) {
    errors.push(`${file}: Logic history summaries must read narrow digest metadata without loading execution JSONB bodies`);
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_connector_agents.ts") {
    for (const token of [
      "upsertPostgresDataConnectionConnectorAgent",
      "upsertPostgresDataConnectionConnectorAgents",
      "platform_data_connection_connector_agents",
      "jsonb_to_recordset",
      "serializedPostgresJsonbBatches",
      "batch.json",
      "const groups = new Map",
      "last_heartbeat_at"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection connector-agent PostgreSQL writes must stay in the dedicated helper while preserving bulk upsert paths (${token})`);
      }
    }
    if (/chunks\(operations\.map\(/.test(source) || /JSON\.stringify\(batch\)/.test(source)) {
      errors.push(`${file}: Data Connection connector-agent writes must not materialize whole transformed arrays or use row-only batches`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_agents_writes.ts") {
    for (const token of [
      "upsertPostgresAgentDraft",
      "upsertPostgresAgentDrafts",
      "upsertPostgresAgentRun",
      "upsertPostgresAgentRuns",
      "platform_agent_drafts",
      "upsertPostgresPlatformExecution",
      "upsertPostgresPlatformExecutions",
      "agentRunExecutionInput",
      "agentHarnessRunExecutionInput",
      "registerAgentExecutionKind",
      "registerAgentExecutionKindsForOperations",
      "AGENT_RUN_EXECUTION_KIND",
      "AGENT_HARNESS_RUN_EXECUTION_KIND",
      "jsonb_to_recordset",
      "serializedPostgresJsonbBatches",
      "batch.json"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent drafts must keep dedicated persistence while run and harness history use the shared Execution Kernel with bulk paths (${token})`);
      }
    }
    if (/chunks\(operations\.map/.test(source) || /JSON\.stringify\(batch\)/.test(source)) {
      errors.push(`${file}: Agent bulk writes must not materialize whole transformed arrays or use row-only batches`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_agents_executions.ts") {
    for (const token of [
      "AGENT_RUN_EXECUTION_KIND",
      "AGENT_HARNESS_RUN_EXECUTION_KIND",
      "agentRunExecutionId",
      "agentHarnessRunExecutionId",
      "agentRunExecutionInput",
      "agentHarnessRunExecutionInput",
      "registerAgentExecutionKind",
      "registerAgentExecutionKindsForOperations",
      "registerPostgresPlatformExecutionKind",
      "correlationId: run.agentId",
      "attempt: 1"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent run and harness history must stay adapted to the shared Execution Kernel (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_agents_repository.ts") {
    for (const token of [
      "platform_execution_records",
      "correlation_id",
      "AGENT_RUN_EXECUTION_KIND",
      "AGENT_HARNESS_RUN_EXECUTION_KIND",
      "order by started_at desc, execution_id desc"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent run and harness reads must use correlation-scoped execution heads (${token})`);
      }
    }
    for (const token of [
      "platform_agent_run_refs",
      "platform_agent_runs",
      "platform_agent_harness_run_refs",
      "platform_agent_harness_runs"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Agent execution reads must not restore legacy dedicated run history (${token})`);
      }
    }
    for (const token of [
      "platform_agent_context_compactions",
      "platform_agent_scheduler_fairness",
      "platform_agent_provider_usage_state",
      "insert into platform_agent_context_compactions",
      "insert into platform_agent_scheduler_fairness",
      "insert into platform_agent_provider_usage_state"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent runtime state PostgreSQL writes must stay in the repository helper with dedicated Agent tables (${token})`);
      }
    }
    if (source.includes("platform_key_values")) {
      errors.push(`${file}: Agent runtime state must use dedicated Agent tables instead of generic platform_key_values`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_core_audit.ts") {
    for (const token of [
      "upsertPostgresAgentSession",
      "upsertPostgresAgentSessions",
      "upsertPostgresToolResult",
      "upsertPostgresToolResults",
      "PostgresPlatformCoreAuditPersistence",
      "platform_agent_sessions",
      "platform_tool_results",
      "jsonb_to_recordset",
      "serializedPostgresJsonbBatches",
      "batch.json",
      "coreAuditOperationTenantGroups",
      "evidence_count",
      "sha256",
      "maxRows: 1000"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Core audit PostgreSQL reads and agent-session writes must stay in the dedicated helper while preserving bulk upsert paths (${token})`);
      }
    }
    if (/chunks\(operations\.map\(/.test(source) || /JSON\.stringify\(batch\)/.test(source)) {
      errors.push(`${file}: Core audit bulk writes must not materialize whole transformed arrays or use row-only batches`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_memory.ts") {
    for (const token of [
      "upsertPostgresMemoryEntry",
      "upsertPostgresMemoryEntries",
      "upsertPostgresMemoryProposal",
      "upsertPostgresMemoryProposals",
      "upsertPostgresMemorySettings",
      "upsertPostgresMemorySkill",
      "upsertPostgresMemorySkills",
      "PostgresPlatformMemoryPersistence",
      "MEMORY_SETTINGS_RESOURCE_KIND",
      "registerPostgresPlatformResourceKind",
      "upsertPostgresPlatformResource",
      "PostgresPlatformResourceKernelPersistence",
      "platform_memory_entries",
      "platform_memory_proposals",
      "platform_memory_skills",
      "platform_memory_ingest_jobs",
      "platform_memory_ingest_job_queue",
      "update platform_memory_ingest_jobs",
      "PlatformPersistenceConflictError",
      "memoryPayloadProjectScope",
      "jsonb_to_recordset",
      "serializedPostgresJsonbBatches",
      "batch.json",
      "memoryOperationTenantGroups",
      "proposedEntry.scope"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Memory PostgreSQL reads and writes must stay in the dedicated helper while preserving bulk upsert paths (${token})`);
      }
    }
    if (source.includes("platform_memory_settings")) {
      errors.push(`${file}: Memory settings must use the governed resource kernel instead of the legacy singleton table`);
    }
    if (/chunks\(operations\.map\(/.test(source) || /JSON\.stringify\(batch\)/.test(source)) {
      errors.push(`${file}: Memory bulk writes must not materialize whole transformed arrays or use row-only batches`);
    }
    if (
      source.includes("LONG_TURN_INGEST_JOB_RECORD_TYPE")
      || source.includes("LONG_TURN_INGEST_JOB_QUEUE_RECORD_TYPE")
      || source.includes("upsertPostgresRecord")
      || source.includes("getPostgresRecord")
      || source.includes("listPostgresRecords")
      || source.includes("from platform_records")
    ) {
      errors.push(`${file}: Memory long-turn ingest jobs must use dedicated Memory tables instead of generic platform_records`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_write_proposals.ts") {
    for (const token of [
      "PostgresPlatformWriteProposalPersistence",
      "platform_governed_write_proposals",
      "platform_governed_write_execution_outbox",
      "insert into platform_governed_write_proposals",
      "insert into platform_governed_write_execution_outbox",
      "getWriteExecutionOutbox",
      "listWriteExecutionOutboxForDrain",
      "outbox_id = $4",
      "status in ('waiting_executor', 'ready_for_retry')",
      "next_retry_at is null or next_retry_at <=",
      "pushGovernedWriteScopeFilters",
      "appendPostgresEvent",
      "governedWriteEvent"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Governed write proposal PostgreSQL persistence must use dedicated governed-write tables (${token})`);
      }
    }
    if (
      source.includes("WRITE_PROPOSAL_RECORD_TYPE")
      || source.includes("WRITE_EXECUTION_OUTBOX_RECORD_TYPE")
      || source.includes("upsertPostgresRecord")
      || source.includes("getPostgresRecord")
      || source.includes("listPostgresRecords")
      || source.includes("from platform_records")
    ) {
      errors.push(`${file}: Governed write proposals and execution outbox must not route through generic platform_records`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_governed_external_tasks.ts") {
    for (const token of [
      "PostgresPlatformGovernedExternalTaskPersistence",
      "platform_governed_external_task_runs",
      "platform_governed_external_task_workers",
      "platform_governed_external_task_alerts",
      "for update of runs skip locked",
      "governedTaskCandidateTasksSql",
      "join lateral",
      "pg_try_advisory_xact_lock",
      "!row && !acquiredTaskLock && fallback",
      "pg_advisory_xact_lock",
      "appendPostgresEvent",
      "PLATFORM_GOVERNED_EXTERNAL_TASK_MAX_CLAIM_TASKS",
      "assertGovernedTaskClaimOptionsBounded(options)",
      "options.taskConcurrency.length !== taskIds.size",
      "PlatformPersistenceConflictError"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed external task PostgreSQL persistence must keep dedicated tables, atomic claims, events, and optimistic fences (${token})`);
      }
    }
    if (
      source.includes("createPlatformGovernedExternalTaskPersistence")
      || source.includes("upsertPostgresRecord")
      || source.includes("getPostgresRecord")
      || source.includes("listPostgresRecords")
      || source.includes("from platform_records")
    ) {
      errors.push(`${file}: governed external task PostgreSQL persistence must not route state through generic platform_records`);
    }
    if (source.includes("pg_advisory_xact_lock") && source.includes("from unnest(")) {
      errors.push(`${file}: governed external task claims must not lock every supported task; select ordered candidates and lock only the claimed task`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_subscriptions.ts") {
    for (const token of [
      "PostgresPlatformSubscriptionPersistence",
      "platform_subscriptions",
      "platform_subscription_checkout_intents",
      "insert into platform_subscriptions",
      "insert into platform_subscription_checkout_intents",
      "queryPostgresTenant",
      "withPostgresTenantClient"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Subscription PostgreSQL persistence must use dedicated billing tables (${token})`);
      }
    }
    if (
      source.includes("createPlatformSubscriptionRecordPersistence")
      || source.includes("SUBSCRIPTION_RECORD_TYPE")
      || source.includes("CHECKOUT_INTENT_RECORD_TYPE")
      || source.includes("upsertPostgresRecord")
      || source.includes("getPostgresRecord")
      || source.includes("platform_records")
    ) {
      errors.push(`${file}: Subscription and checkout intent state must not route through generic platform_records`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_model_studio.ts") {
    for (const token of [
      "upsertPostgresModelStudioModel",
      "upsertPostgresModelStudioModels",
      "upsertPostgresModelStudioTrainingJob",
      "upsertPostgresModelStudioTrainingJobs",
      "PostgresPlatformModelStudioPersistence",
      "platform_model_studio_models",
      "platform_execution_records",
      "MODEL_TRAINING_EXECUTION_KIND",
      "upsertPostgresModelTrainingExecution",
      "upsertPostgresModelTrainingExecutions",
      "jsonb_to_recordset",
      "serializedPostgresJsonbBatches",
      "modelStudioOperationTenantGroups",
      "batch.json",
      "latest_version_id",
      "MODEL_TRAINING_EXECUTION_PREFIX"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Model Studio models remain dedicated while training jobs use the shared Execution Kernel (${token})`);
      }
    }
    if (source.includes("platform_model_studio_training_jobs")) {
      errors.push(`${file}: Model Studio persistence must not restore the legacy dedicated training-job table`);
    }
    if (/chunks\(operations\.map/.test(source) || /JSON\.stringify\(batch\)/.test(source)) {
      errors.push(`${file}: Model Studio bulk writes must not materialize whole transformed arrays or use row-only batches`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_scenario_runs.ts") {
    for (const token of [
      "upsertPostgresScenarioRun",
      "upsertPostgresScenarioRuns",
      "PostgresPlatformScenarioRunPersistence",
      "platform_execution_records",
      "AI_SCENARIO_RUN_EXECUTION_KIND",
      "aiScenarioRunExecutionId",
      "upsertPostgresAiScenarioRunExecution",
      "upsertPostgresAiScenarioRunExecutions"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Scenario run PostgreSQL reads and writes must stay adapted to the shared Execution Kernel (${token})`);
      }
    }
    if (source.includes("platform_ai_scenario_runs")) {
      errors.push(`${file}: Scenario run persistence must not restore the legacy dedicated run table`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_application_workbench.ts") {
    for (const token of [
      "upsertPostgresApplicationWorkbench",
      "upsertPostgresApplicationWorkbenches",
      "PostgresPlatformApplicationWorkbenchPersistence",
      "APPLICATION_WORKBENCH_RESOURCE_KIND",
      "applicationWorkbenchResourceId",
      "upsertPostgresPlatformResources",
      "applicationWorkbenchOperationGroups",
      "draftVersion",
      "publishedAt"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Application Workbench PostgreSQL reads and writes must stay in the dedicated helper while preserving bulk upsert paths (${token})`);
      }
    }
    if (source.includes("platform_application_workbench_apps")) {
      errors.push(`${file}: Application Workbench must use the resource kernel instead of restoring its legacy table`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_experience.ts") {
    for (const token of [
      "upsertPostgresMarketplaceInstallation",
      "upsertPostgresMarketplaceInstallations",
      "upsertPostgresControlPanelApproval",
      "upsertPostgresWorkshopDraft",
      "upsertPostgresWorkshopDrafts",
      "upsertPostgresWorkshopPublishedApp",
      "upsertPostgresWorkshopPublishedApps",
      "PostgresPlatformExperiencePersistence",
      "platform_marketplace_installations",
      "platform_control_panel_approvals",
      "WORKSHOP_DRAFT_RESOURCE_KIND",
      "WORKSHOP_PUBLISHED_APP_RESOURCE_KIND",
      "WORKSHOP_PUBLISHED_FROM_RELATION_KIND",
      "PostgresPlatformResourceKernelPersistence",
      "registerPostgresPlatformResourceKind",
      "upsertPostgresPlatformResource",
      "upsertPostgresPlatformResources",
      "upsertPostgresPlatformResourceRelations",
      "workshopDraftOperationGroups",
      "workshopPublishedAppOperationGroups",
      "workshopPublishedFromRelationInput",
      "jsonb_to_recordset",
      "serializedPostgresJsonbBatches",
      "experienceOperationTenantGroups",
      "batch.json",
      "resourceId ?? \"\"",
      "draftVersion",
      "installed_by",
      "PlatformPersistenceConflictError"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Experience marketplace/workshop PostgreSQL reads and writes must stay in the dedicated helper while preserving bulk upsert paths (${token})`);
      }
    }
    for (const legacyToken of [
      "platform_workshop_drafts",
      "platform_workshop_published_apps",
      "draft_version"
    ]) {
      if (source.includes(legacyToken)) {
        errors.push(`${file}: Workshop experience persistence must use the resource kernel instead of restoring legacy storage (${legacyToken})`);
      }
    }
    if (/chunks\(operations\.map/.test(source) || /JSON\.stringify\(batch\)/.test(source)) {
      errors.push(`${file}: Experience bulk writes must not materialize whole transformed arrays or use row-only batches`);
    }
  }
  if (file === "apps/api/src/code/repositories/code_persistence.ts") {
    for (const token of [
      "PlatformCodePersistenceFilters",
      "cursor?:",
      "name: string",
      "repoId: string"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code repository persistence filters must expose the name/repoId keyset cursor (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_code.ts") {
    for (const token of [
      "upsertPostgresCodeBuild",
      "upsertPostgresCodeBuilds",
      "upsertPostgresCodeProposal",
      "upsertPostgresCodeProposals",
      "upsertPostgresCodeRepository",
      "upsertPostgresCodeRepositories",
      "upsertPostgresCodeBranch",
      "upsertPostgresCodeBranches",
      "upsertPostgresCodeFile",
      "upsertPostgresCodeFiles",
      "upsertPostgresCodeCommit",
      "upsertPostgresCodeCommits",
      "listFileMetadata",
      "searchFileMetadata",
      "platform_execution_records",
      "CODE_BUILD_EXECUTION_KIND",
      "upsertPostgresCodeBuildExecution",
      "upsertPostgresCodeBuildExecutions",
      "platform_code_proposals",
      "platform_code_repositories",
      "platform_code_branches",
      "platform_code_files",
      "platform_code_commits",
      "search_text",
      "with matched_files as materialized",
      "mapCodeFileMetadataRow",
      "jsonb_to_recordset",
      "codeFileId",
      "Buffer.from(path, \"utf8\").toString(\"base64url\")",
      "serializedPostgresJsonbBatches",
      "batch.json",
      "codeOperationTenantGroups",
      "filters.cursor",
      "filters.cursor.name",
      "filters.cursor.repoId",
      "(name > $",
      "repo_id > $",
      "order by name asc, repo_id asc",
      "boundedLimit(limit, 20, 500)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code PostgreSQL writes must stay in the dedicated helper while preserving bulk upsert paths (${token})`);
      }
    }
    if (/chunks\(operations\.map\(/.test(source) || /JSON\.stringify\(batch\)/.test(source)) {
      errors.push(`${file}: Code bulk writes must not materialize whole transformed arrays or use row-only batches`);
    }
    if (source.includes("platform_code_builds")) {
      errors.push(`${file}: Code build persistence must not restore the legacy dedicated build table`);
    }
    if (/boundedLimit\s*\(\s*limit\s*,\s*20\s*,\s*5000\s*\)/.test(source)) {
      errors.push(`${file}: Code repository list reads must stay capped at 500 rows per keyset page`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_foundry_config.ts") {
    for (const token of [
      "upsertPostgresFoundryConfigDraft",
      "upsertPostgresFoundryConfigPublishedDraft",
      "setPostgresFoundryConfigWorkspace",
      "PostgresFoundryConfigPersistence",
      "FOUNDRY_CONFIG_DRAFT_RESOURCE_KIND",
      "FOUNDRY_CONFIG_PUBLISHED_DRAFT_RESOURCE_KIND",
      "FOUNDRY_CONFIG_WORKSPACE_RESOURCE_KIND",
      "FOUNDRY_CONFIG_PUBLISHED_FROM_RELATION_KIND",
      "FOUNDRY_CONFIG_LATEST_PUBLISHED_RELATION_KIND",
      "foundryConfigDraftResourceId",
      "foundryConfigPublishedDraftResourceId",
      "PostgresPlatformResourceKernelPersistence",
      "registerPostgresPlatformResourceKind",
      "upsertPostgresPlatformResource",
      "upsertPostgresPlatformResourceRelation",
      "platform_resources",
      "platform_resource_relations",
      "appendPostgresFoundryConfigAudit",
      "upsertPostgresFoundryConfigOverlayApproval",
      "appendPostgresFoundryConfigTransaction",
      "foundryConfigTransactionId",
      "PlatformPersistenceConflictError",
      "platform_foundry_config_audit_events",
      "platform_foundry_config_overlay_approvals",
      "area: \"foundry-config\"",
      "stream: \"foundry-config\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config PostgreSQL persistence must use the resource kernel while preserving dedicated audit transactions (${token})`);
      }
    }
    for (const legacyToken of [
      "platform_foundry_config_drafts",
      "platform_foundry_config_published_drafts",
      "platform_foundry_config_workspace"
    ]) {
      if (source.includes(legacyToken)) {
        errors.push(`${file}: Foundry Config persistence must use the resource kernel instead of restoring legacy storage (${legacyToken})`);
      }
    }
  }
  checkPersistenceProjectionDomainBoundary(file, source, errors);
  checkPersistenceKernelDomainBoundary(file, source, errors);
}
