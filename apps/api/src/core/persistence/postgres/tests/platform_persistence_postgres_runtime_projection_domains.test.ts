import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { PostgresPlatformAipControlPersistence } from "../domains/platform_persistence_postgres_aip_control.js";
import { PostgresPlatformMapControlPersistence } from "../domains/platform_persistence_postgres_map_control.js";
import {
  PostgresPlatformAgentPersistence,
  upsertPostgresAgentJob
} from "../domains/platform_persistence_postgres_agents.js";
import { replacePostgresAgentRuntimeDynamicNodeRows } from "../domains/platform_persistence_postgres_agents_writes.js";
import { POSTGRES_JSONB_BATCH_MAX_BYTES } from "../platform_persistence_postgres_jsonb_batches.js";
import {
  nextApplicationWorkbenchVersionCursor,
  PostgresPlatformApplicationWorkbenchPersistence
} from "../domains/platform_persistence_postgres_application_workbench.js";
import { PostgresDeveloperApplicationPersistence } from "../domains/platform_persistence_postgres_developer_applications.js";
import { PostgresPlatformAssetGraphPersistence } from "../domains/platform_persistence_postgres_asset_graph.js";
import { PostgresPlatformCodePersistence } from "../domains/platform_persistence_postgres_code.js";
import { PostgresDataConnectionConnectorAgentPersistence } from "../domains/platform_persistence_postgres_connector_agents.js";
import { PostgresPlatformCoreAuditPersistence } from "../domains/platform_persistence_postgres_core_audit.js";
import {
  PostgresDataConnectionAuditPersistence,
  PostgresDataConnectionMirrorDatasetPersistence,
  PostgresDataConnectionStreamPersistence
} from "../domains/platform_persistence_postgres_data_connection.js";
import {
  createPostgresPlatformPersistenceDomains,
  type PostgresPlatformPersistenceDomains
} from "../platform_persistence_postgres_domains.js";
import { PostgresPlatformExperiencePersistence } from "../domains/platform_persistence_postgres_experience.js";
import { PostgresPlatformExecutionKernelPersistence } from "../domains/platform_persistence_postgres_execution_kernel.js";
import { PostgresFoundryConfigPersistence } from "../domains/platform_persistence_postgres_foundry_config.js";
import { PostgresPlatformGlobalSearchPersistence } from "../domains/platform_persistence_postgres_global_search.js";
import { PostgresPlatformLogicDraftPersistence } from "../domains/platform_persistence_postgres_logic_drafts.js";
import { PostgresPlatformMemoryPersistence } from "../domains/platform_persistence_postgres_memory.js";
import { PostgresPlatformMaterializationPersistence } from "../domains/platform_persistence_postgres_materializations.js";
import { PostgresPlatformModelResourceRegistryPersistence } from "../domains/platform_persistence_postgres_model_resources.js";
import { PostgresPlatformModelStudioPersistence } from "../domains/platform_persistence_postgres_model_studio.js";
import { PostgresPlatformObjectIndexPersistence } from "../domains/platform_persistence_postgres_object_index.js";
import { PostgresPlatformNotepadAiAuditPersistence } from "../domains/platform_persistence_postgres_notepad_ai_audit.js";
import { PostgresPlatformNotepadAiJobPersistence } from "../domains/platform_persistence_postgres_notepad_ai_jobs.js";
import { PostgresPlatformNotepadAiSessionPersistence } from "../domains/platform_persistence_postgres_notepad_ai_sessions.js";
import { PostgresPlatformOntologyDefinitionPersistence } from "../domains/platform_persistence_postgres_ontology.js";
import { PostgresPlatformOntologyManagerPersistence } from "../domains/platform_persistence_postgres_ontology_manager.js";
import { PostgresPlatformProjectResourceFilePersistence } from "../domains/platform_persistence_postgres_project_file_reads.js";
import { PostgresPlatformProjectResourcePersistence } from "../domains/platform_persistence_postgres_project_resources.js";
import { PostgresPlatformResourceManagementPersistence } from "../domains/platform_persistence_postgres_resource_management.js";
import { PostgresPlatformScenarioRunPersistence } from "../domains/platform_persistence_postgres_scenario_runs.js";
import { PostgresPlatformSecretPersistence } from "../domains/platform_persistence_postgres_secrets.js";
import { PostgresPlatformSqlStudioPersistence } from "../domains/platform_persistence_postgres_sql_studio.js";
import { PostgresPlatformSubscriptionPersistence } from "../domains/platform_persistence_postgres_subscriptions.js";
import { PostgresPlatformWorkflowLineagePersistence } from "../domains/platform_persistence_postgres_workflow_lineage.js";
import { PostgresPlatformWriteProposalPersistence } from "../domains/platform_persistence_postgres_write_proposals.js";
import { PostgresPlatformDatasetKernelProjectionHeadPersistence } from "../domains/platform_persistence_postgres_dataset_kernel.js";
import { PostgresPipelineEventReplayGovernancePersistence } from "../domains/platform_persistence_postgres_pipeline_event_replay.js";
import { PostgresPipelineVersionControlPersistence } from "../domains/platform_persistence_postgres_pipeline_version_control.js";
import { PostgresMarketplaceCatalogProjectionPersistence } from "../domains/platform_persistence_postgres_marketplace_catalog.js";

const TEST_TENANT = { organizationId: "platform", spaceId: "platform-default" } as const;

function readBaselineSchemaSource(): string {
  const baselineDir = new URL("../../../../../schema/baseline/", import.meta.url);
  return readdirSync(baselineDir)
    .filter((filename) => /^[a-z0-9][a-z0-9_-]*\.sql$/.test(filename))
    .sort()
    .map((filename) => readFileSync(new URL(filename, baselineDir), "utf8"))
    .join("\n");
}

function readAgentRepositorySource(): string {
  return readFileSync(
    new URL("../domains/platform_persistence_postgres_agents_repository.ts", import.meta.url),
    "utf8"
  );
}

function readAgentRuntimeClaimsSource(): string {
  return readFileSync(
    new URL("../domains/platform_persistence_postgres_agents_runtime_claims.ts", import.meta.url),
    "utf8"
  );
}

function readAgentWritesSource(): string {
  return readFileSync(
    new URL("../domains/platform_persistence_postgres_agents_writes.ts", import.meta.url),
    "utf8"
  );
}

describe("PostgresPlatformPersistence runtime projection domains", () => {
  it("stores agent context compaction packets through the agent-owned persistence contract", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const compaction = {
      status: "compacted" as const,
      version: 1 as const,
      compactedAt: "2026-06-16T00:00:00.000Z",
      updatedAt: "2026-06-16T00:00:00.000Z",
      reason: "lease expired",
      retryable: true,
      sourceEventCount: 8,
      retainedEventCount: 2,
      sourceEvidenceRefCount: 4,
      retainedEvidenceRefCount: 1,
      budget: {
        maxEvents: 2,
        maxEvidenceRefs: 1
      },
      summary: {
        resumeNodeId: "agent-plan:model:turn:2",
        retryable: true,
        draftVersion: 3,
        completedNodeIds: ["agent-plan:validate"],
        pendingNodeIds: ["agent-plan:model:turn:2"],
        failedNodeIds: [],
        runningNodeIds: [],
        modelToolCallCheckpoints: [{
          turn: 1,
          finishReason: "tool_calls",
          toolCalls: [{
            id: "tool-call-one",
            name: "agent_query_objects",
            arguments: {
              query: "open work orders"
            }
          }]
        }]
      },
      retainedEvents: [],
      evidenceRefs: []
    };
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("select payload") && sql.includes("from platform_agent_context_compactions")) {
          return { rows: [{ payload: compaction }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformAgentPersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    const pointer = await persistence.saveAgentContextCompaction({
      namespace: "foundry",
      jobId: "job-reference-only",
      updatedAt: "2026-06-16T00:00:01.000Z",
      compaction,
      organizationId: "org-one",
      spaceId: "space-one"
    });
    const loaded = await persistence.loadAgentContextCompaction(
      "foundry",
      "job-reference-only",
      {
        organizationId: "org-one",
        spaceId: "space-one"
      }
    );

    const upsert = queries.find((query) => query.sql.includes("insert into platform_agent_context_compactions"));
    const load = queries.find((query) => query.sql.includes("select payload") && query.sql.includes("from platform_agent_context_compactions"));
    assert.deepEqual(pointer, {
      kind: "persistence_value",
      key: "context-compaction:job-reference-only",
      updatedAt: "2026-06-16T00:00:01.000Z"
    });
    assert.ok(upsert);
    assert.match(upsert.sql, /job_id, compaction_key, updated_at, payload/);
    assert.match(upsert.sql, /on conflict \(organization_id, space_id, namespace, job_id\)/);
    assert.deepEqual(upsert.params, [
      "org-one",
      "space-one",
      "foundry",
      "job-reference-only",
      "context-compaction:job-reference-only",
      "2026-06-16T00:00:01.000Z",
      JSON.stringify(compaction)
    ]);
    assert.ok(load);
    assert.deepEqual(load.params, [
      "org-one",
      "space-one",
      "foundry",
      "job-reference-only"
    ]);
    assert.deepEqual(loaded, compaction);
    assert.equal(queries.some((query) => query.sql.includes("platform_key_values")), false);
  });

  it("stores agent scheduler fairness and provider usage state in dedicated tables", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const providerUsageState = {
      requestWindow: [{ at: 1, value: 1 }],
      tokenWindow: [{ at: 1, value: 1200 }]
    };
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_agent_scheduler_fairness")) {
          return {
            rows: [{
              payload: { recentProjectIds: ["project-a", 7, "project-b"] },
              updated_at: "2026-06-16T00:05:00.000Z"
            }],
            rowCount: 1
          };
        }
        if (sql.includes("from platform_agent_provider_usage_state")) {
          return { rows: [{ payload: providerUsageState }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformAgentPersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    const fairness = await persistence.loadAgentJobSchedulerFairnessState(
      "foundry",
      "scheduler-main",
      { organizationId: "org-one", spaceId: "space-one" }
    );
    await persistence.saveAgentJobSchedulerFairnessState({
      namespace: "foundry",
      key: "scheduler-main",
      recentProjectIds: ["project-b", "project-c"],
      updatedAt: "2026-06-16T00:06:00.000Z",
      organizationId: "org-one",
      spaceId: "space-one"
    });
    const loadedUsage = await persistence.loadAgentProviderUsageState(
      "foundry",
      "agent-provider:agent-one",
      { organizationId: "org-one", spaceId: "space-one" }
    );
    const mutationResult = await persistence.withAgentProviderUsageState(
      "foundry",
      "agent-provider:agent-one",
      async (state) => ({
        state: {
          ...(state ?? {}),
          activeWindow: [{ at: 2, value: 1 }]
        },
        result: "updated"
      }),
      { organizationId: "org-one", spaceId: "space-one" }
    );

    const fairnessLoad = queries.find((query) => query.sql.includes("from platform_agent_scheduler_fairness"));
    const fairnessUpsert = queries.find((query) => query.sql.includes("insert into platform_agent_scheduler_fairness"));
    const usageLoad = queries.find((query) => query.sql.includes("from platform_agent_provider_usage_state"));
    const usageUpsert = queries.find((query) => query.sql.includes("insert into platform_agent_provider_usage_state"));
    assert.deepEqual(fairness, {
      recentProjectIds: ["project-a", "project-b"],
      updatedAt: "2026-06-16T00:05:00.000Z"
    });
    assert.ok(fairnessLoad);
    assert.deepEqual(fairnessLoad.params, ["org-one", "space-one", "foundry", "scheduler-main"]);
    assert.ok(fairnessUpsert);
    assert.match(fairnessUpsert.sql, /recent_project_ids/);
    assert.deepEqual(fairnessUpsert.params, [
      "org-one",
      "space-one",
      "foundry",
      "scheduler-main",
      JSON.stringify(["project-b", "project-c"]),
      "2026-06-16T00:06:00.000Z",
      JSON.stringify({
        recentProjectIds: ["project-b", "project-c"],
        updatedAt: "2026-06-16T00:06:00.000Z"
      })
    ]);
    assert.deepEqual(loadedUsage, providerUsageState);
    assert.ok(usageLoad);
    assert.deepEqual(usageLoad.params, ["org-one", "space-one", "foundry", "agent-provider:agent-one"]);
    assert.ok(usageUpsert);
    assert.deepEqual(usageUpsert.params?.slice(0, 4), ["org-one", "space-one", "foundry", "agent-provider:agent-one"]);
    assert.equal(JSON.parse(String(usageUpsert.params?.[5])).activeWindow[0].value, 1);
    assert.equal(mutationResult, "updated");
    assert.equal(queries.some((query) => query.sql.includes("platform_key_values")), false);
  });

  it("keeps runtime dynamic node queue API ready for independent row storage", () => {
    const helperSource = readFileSync(
      new URL("../../../../platform/agents/platform_agent_runtime_dynamic_subplan.ts", import.meta.url),
      "utf8"
    );

    for (const token of [
      "platformAgentRuntimeDynamicNodeQueueItemId(job.jobId, item.nodeId)",
      "export function platformAgentRuntimeDynamicNodeQueueItemId",
      "`agent-run-dynamic-node:${jobId}:${nodeId}`",
      "ownerJobId: job.jobId",
      "storage: \"platform_agent_jobs_payload\"",
      "platformAgentRuntimeDynamicNodeQueueItemWithActiveRowLifecycle"
    ]) {
      assert.ok(helperSource.includes(token), `runtime dynamic node queue helper must keep stable identity/lifecycle token: ${token}`);
    }
  });

  it("keeps ontology definition persistence aligned with every published projection kind", () => {
    const schemaSource = readBaselineSchemaSource();

    assert.match(schemaSource, /drop constraint if exists platform_ontology_definitions_type_chk/);
    assert.match(schemaSource, /drop constraint if exists platform_ontology_definition_summary_type_chk/);
    for (const definitionType of [
      "object_type",
      "link",
      "data_source",
      "source_mapping",
      "query_pattern",
      "shared_property",
      "group",
      "interface",
      "value_type",
      "ontology_code_repository"
    ]) {
      assert.ok(
        schemaSource.includes(`'${definitionType}'`),
        `ontology definition constraint must allow published projection type: ${definitionType}`
      );
    }
  });

  it("keeps runtime dynamic node queue baseline schema ready for global row storage", () => {
    const schemaSource = readBaselineSchemaSource();

    for (const token of [
      "create table platform_agent_runtime_dynamic_nodes",
      "queue_item_id text not null",
      "owner_job_id text not null",
      "work_item jsonb not null",
      "standalone_execution jsonb not null",
      "check (status in ('queued', 'running'))",
      "check (kind in ('model_turn', 'tool_batch', 'tool_call'))",
      "platform_agent_runtime_dynamic_nodes_project_status_idx",
      "platform_agent_runtime_dynamic_nodes_claim_idx",
      "available_at asc",
      "where status in ('queued', 'running')",
      "platform_agent_runtime_dynamic_nodes_owner_idx",
      "create table platform_agent_runtime_dynamic_node_terminal_history",
      "partition by range (terminal_at)",
      "platform_agent_node_term_project_idx",
      "platform_agent_node_term_owner_idx",
      "terminal_at desc",
      "check (status in ('completed', 'failed', 'canceled'))",
      "alter table platform_agent_runtime_dynamic_nodes enable row level security",
      "create policy platform_agent_runtime_dynamic_nodes_tenant_isolation",
      "alter table platform_agent_runtime_dynamic_node_terminal_history enable row level security",
      "create policy platform_agent_runtime_dynamic_node_terminal_history_tenant_isolation"
    ]) {
      assert.ok(schemaSource.includes(token), `runtime dynamic node queue baseline schema must preserve token: ${token}`);
    }
  });

  it("keeps project resource file baseline schema ready for blob references and transaction manifests", () => {
    const schemaSource = readBaselineSchemaSource();

    for (const token of [
      "storage_kind text not null default 'postgres-bytea'",
      "blob_ref text",
      "blob_metadata jsonb not null default '{}'::jsonb",
      "content bytea",
      "platform_project_resource_files_storage_check",
      "storage_kind = 'postgres-bytea'",
      "storage_kind = 'blob-ref'",
      "blob_ref is not null",
      "create table platform_project_resource_file_transactions",
      "transaction_type in ('SNAPSHOT', 'APPEND', 'UPDATE', 'DELETE')",
      "status in ('open', 'committed', 'aborted')",
      "platform_prf_tx_resource_committed_idx",
      "create table platform_project_resource_file_branches",
      "platform_project_resource_file_branches_name_check",
      "platform_project_resource_file_branches_pointer_check",
      "platform_prf_branches_resource_updated_idx",
      "create table platform_project_resource_file_manifests",
      "platform_project_resource_file_manifests_storage_check",
      "platform_prf_manifest_tx_created_idx",
      "platform_prf_manifest_blob_ref_idx",
      "alter table platform_project_resource_file_branches enable row level security",
      "alter table platform_project_resource_file_transactions enable row level security",
      "alter table platform_project_resource_file_branches force row level security",
      "alter table platform_project_resource_file_manifests force row level security"
    ]) {
      assert.ok(schemaSource.includes(token), `project resource file transaction baseline schema must preserve token: ${token}`);
    }
  });

  it("keeps runtime dynamic node queue rows rebuilt from owning job writes", () => {
    const source = `${readAgentWritesSource()}\n${readAgentRuntimeClaimsSource()}`;

    for (const token of [
      "replacePostgresAgentRuntimeDynamicNodeRows",
      "postgresAgentRuntimeDynamicNodeRows",
      "postgresAgentRuntimeDynamicNodeTerminalRows",
      "platformAgentJobRuntimeDynamicNodeQueueItems(entry.job)",
      "delete from platform_agent_runtime_dynamic_nodes existing",
      "insert into platform_agent_runtime_dynamic_nodes",
      "standalone_execution",
      "work_item jsonb",
      "status: row.status",
      "terminalStatus: row.status",
      "platformAgentRuntimeDynamicNodeQueueItemWithActiveRowLifecycle(item)",
      "on conflict (organization_id, space_id, namespace, queue_item_id)",
      "nodes.status = 'running' and nodes.lease_until <=",
      "await replacePostgresAgentRuntimeDynamicNodeRows(client, ["
    ]) {
      assert.ok(source.includes(token), `runtime dynamic node queue projection writes must preserve token: ${token}`);
    }
  });

  it("does not bypass locked explicit dynamic-node projection rows through owner payload fallback", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const job = agentJobRecord("job-row-presence");
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("select nodes.payload as queue_payload, jobs.payload as job_payload")) {
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes("and nodes.status in ('queued', 'running')")) {
          return { rows: [{ job_payload: job }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformAgentPersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    const claim = await persistence.claimAgentJobRuntimeDynamicNodes("foundry", {
      ...TEST_TENANT,
      jobId: job.jobId,
      workerId: "worker-a",
      leaseMs: 30_000,
      projectId: job.projectId,
      resourceId: job.resourceId,
      resourceType: job.resourceType,
      workItems: [{
        kind: "tool_batch",
        nodeId: "agent-plan:tools:turn:1",
        source: "durable_dynamic_subplan"
      }]
    });

    assert.equal(claim?.job.jobId, job.jobId);
    assert.deepEqual(claim?.claimedWorkItems, []);
    assert.equal(queries.some((query) =>
      query.sql.includes("select payload") &&
      query.sql.includes("from platform_agent_jobs") &&
      query.sql.includes("for update")
    ), false);
    assert.equal(queries.some((query) => query.sql === "commit"), true);
  });

  it("does not bypass locked next dynamic-node projection rows through owner payload fallback", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("with candidate_owner as")) {
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes("and nodes.status in ('queued', 'running')")) {
          return { rows: [{ exists: 1 }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformAgentPersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    const claim = await persistence.claimNextAgentJobRuntimeDynamicNodes("foundry", {
      ...TEST_TENANT,
      workerId: "worker-a",
      leaseMs: 30_000,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "ontology"
    });

    assert.equal(claim, null);
    assert.equal(queries.some((query) =>
      query.sql.includes("with candidate_owner as") &&
      query.sql.includes("for update of nodes, jobs skip locked")
    ), true);
    assert.equal(queries.some((query) =>
      query.sql.includes("select payload") &&
      query.sql.includes("from platform_agent_jobs") &&
      query.sql.includes("jsonb_array_elements_text")
    ), false);
    assert.equal(queries.some((query) => query.sql === "commit"), true);
  });

  it("rebuilds terminal dynamic-node rows from terminal owner jobs", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      }
    };
    const job = {
      ...agentJobRecord("job-terminal"),
      status: "completed" as const,
      completedAt: "2026-06-16T00:01:00.000Z",
      progress: {
        stage: "running" as const,
        message: "Terminal job retains old dynamic progress evidence.",
        updatedAt: "2026-06-16T00:00:02.000Z",
        totalSteps: 1,
        completedSteps: 0,
        failedSteps: 0,
        steps: [],
        plan: {
          planId: "plan-terminal",
          version: 1 as const,
          rootNodeId: "agent-plan:runtime",
          currentNodeId: "agent-plan:tools:turn:1",
          createdAt: "2026-06-16T00:00:00.000Z",
          updatedAt: "2026-06-16T00:00:02.000Z",
          nodes: [{
            nodeId: "agent-plan:tools:turn:1",
            kind: "tool_execution" as const,
            label: "Tool turn",
            status: "completed" as const
          }],
          edges: [],
          scheduling: {
            maxParallelNodes: 1,
            runnableNodeIds: ["agent-plan:tools:turn:1"],
            deferredReadyNodeIds: [],
            pendingNodeIds: ["agent-plan:tools:turn:1"],
            runningNodeIds: [],
            blockedNodeIds: [],
            availableSlots: 1,
            concurrencySaturated: false
          }
        }
      }
    };

    await upsertPostgresAgentJob(client as never, {
      ...TEST_TENANT,
      kind: "agent-job.upsert",
      namespace: "foundry",
      job
    });

    const jobHistoryInsert = queries.find((query) => query.sql.includes("insert into platform_agent_job_terminal_history"));
    assert.ok(jobHistoryInsert, "terminal owner jobs should mirror terminal job history");
    const jobHistoryRows = JSON.parse(String(jobHistoryInsert.params?.[0])) as Array<Record<string, any>>;
    assert.equal(jobHistoryRows.length, 1);
    assert.equal(jobHistoryRows[0]?.job_id, "job-terminal");
    assert.equal(jobHistoryRows[0]?.terminal_at, "2026-06-16T00:01:00.000Z");

    assert.equal(queries.some((query) => query.sql.includes("delete from platform_agent_runtime_dynamic_nodes existing")), true);
    assert.equal(queries.some((query) => query.sql.includes("insert into platform_agent_runtime_dynamic_nodes")), false);
    const queueInsert = queries.find((query) => query.sql.includes("insert into platform_agent_runtime_dynamic_node_terminal_history"));
    assert.ok(queueInsert, "terminal owner jobs should preserve terminal dynamic-node rows in terminal history");
    const rows = JSON.parse(String(queueInsert.params?.[0])) as Array<Record<string, any>>;
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.queue_item_id, "agent-run-dynamic-node:job-terminal:agent-plan:tools:turn:1");
    assert.equal(rows[0]?.owner_job_id, "job-terminal");
    assert.equal(rows[0]?.status, "completed");
    assert.equal(rows[0]?.kind, "tool_batch");
    assert.equal(rows[0]?.terminal_at, "2026-06-16T00:01:00.000Z");
    assert.equal(rows[0]?.updated_at, "2026-06-16T00:00:02.000Z");
    assert.equal(rows[0]?.payload?.lifecycle?.kind, "active_runtime_dynamic_node_row");
    assert.equal(rows[0]?.payload?.lifecycle?.storage, "platform_agent_runtime_dynamic_nodes");
    assert.equal(rows[0]?.payload?.lifecycle?.terminalAuthority, "owning_agent_run_job");
    assert.equal(rows[0]?.payload?.lifecycle?.terminalStatus, "completed");
    assert.equal(rows[0]?.payload?.executable, false);
    assert.equal(rows[0]?.payload?.standaloneExecution?.reason, "not_executable");
  });

  it("bounds large terminal dynamic-node projection writes by rows and encoded bytes", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      }
    };
    const nodeCount = 5_001;
    const job = {
      ...agentJobRecord("job-many-terminal-nodes"),
      status: "completed" as const,
      completedAt: "2026-06-16T00:10:00.000Z",
      progress: {
        stage: "completed" as const,
        message: "Large terminal dynamic plan.",
        updatedAt: "2026-06-16T00:10:00.000Z",
        totalSteps: nodeCount,
        completedSteps: nodeCount,
        failedSteps: 0,
        steps: [],
        plan: {
          planId: "plan-many-terminal-nodes",
          version: 1 as const,
          rootNodeId: "agent-plan:runtime",
          createdAt: "2026-06-16T00:00:00.000Z",
          updatedAt: "2026-06-16T00:10:00.000Z",
          nodes: Array.from({ length: nodeCount }, (_, index) => ({
            nodeId: `agent-plan:tools:turn:${index + 1}`,
            kind: "tool_execution" as const,
            label: `Tool turn ${index + 1}`,
            status: "completed" as const
          })),
          edges: []
        }
      }
    };

    await replacePostgresAgentRuntimeDynamicNodeRows(client as never, [{
      namespace: "foundry",
      tenant: { organizationId: "org-one", spaceId: "space-one" },
      job
    }]);

    const terminalInserts = queries.filter((query) =>
      query.sql.includes("insert into platform_agent_runtime_dynamic_node_terminal_history")
    );
    const rowCounts = terminalInserts.map((query) => JSON.parse(String(query.params?.[0])).length as number);
    assert.equal(terminalInserts.length, 2);
    assert.equal(rowCounts.reduce((total, count) => total + count, 0), nodeCount);
    assert.equal(rowCounts.every((count) => count <= 5_000), true);
    for (const query of terminalInserts) {
      assert.ok(Buffer.byteLength(String(query.params?.[0]), "utf8") <= POSTGRES_JSONB_BATCH_MAX_BYTES);
    }
  });

  it("rebuilds active dynamic-node queue rows from owning job progress", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      }
    };
    const job = {
      ...agentJobRecord("job-active"),
      progress: {
        stage: "running" as const,
        message: "Active job has runnable dynamic model work.",
        updatedAt: "2026-06-16T00:00:02.000Z",
        totalSteps: 1,
        completedSteps: 0,
        failedSteps: 0,
        steps: [],
        plan: {
          planId: "plan-active",
          version: 1 as const,
          rootNodeId: "agent-plan:runtime",
          currentNodeId: "agent-plan:model:turn:2",
          createdAt: "2026-06-16T00:00:00.000Z",
          updatedAt: "2026-06-16T00:00:02.000Z",
          nodes: [{
            nodeId: "agent-plan:model:turn:2",
            kind: "model_turn" as const,
            label: "Model turn",
            status: "pending" as const
          }],
          edges: [],
          scheduling: {
            maxParallelNodes: 1,
            runnableNodeIds: ["agent-plan:model:turn:2"],
            deferredReadyNodeIds: [],
            pendingNodeIds: ["agent-plan:model:turn:2"],
            runningNodeIds: [],
            blockedNodeIds: [],
            availableSlots: 1,
            concurrencySaturated: false
          }
        }
      }
    };

    await upsertPostgresAgentJob(client as never, {
      ...TEST_TENANT,
      kind: "agent-job.upsert",
      namespace: "foundry",
      job
    });

    const queueInsert = queries.find((query) => query.sql.includes("insert into platform_agent_runtime_dynamic_nodes"));
    assert.ok(queueInsert, "active owner jobs should insert dynamic-node queue rows");
    const rows = JSON.parse(String(queueInsert.params?.[0])) as Array<Record<string, any>>;
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.queue_item_id, "agent-run-dynamic-node:job-active:agent-plan:model:turn:2");
    assert.equal(rows[0]?.owner_job_id, "job-active");
    assert.equal(rows[0]?.status, "queued");
    assert.equal(rows[0]?.kind, "model_turn");
    assert.equal(rows[0]?.standalone_execution?.eligible, false);
    assert.equal(rows[0]?.standalone_execution?.reason, "requires_model_loop_context");
    assert.equal(rows[0]?.payload?.lifecycle?.kind, "active_runtime_dynamic_node_row");
    assert.equal(rows[0]?.payload?.lifecycle?.storage, "platform_agent_runtime_dynamic_nodes");
    assert.equal(rows[0]?.payload?.lifecycle?.terminalAuthority, "owning_agent_run_job");
  });

  it("rebuilds claimed dynamic-node queue rows with lease metadata", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      }
    };
    const job = {
      ...agentJobRecord("job-claimed"),
      progress: {
        stage: "running" as const,
        message: "Active job has claimed dynamic tool work.",
        updatedAt: "2026-06-16T00:00:03.000Z",
        totalSteps: 1,
        completedSteps: 0,
        failedSteps: 0,
        steps: [],
        events: [{
          eventId: "event-claim",
          createdAt: "2026-06-16T00:00:03.000Z",
          stage: "running" as const,
          message: "Leased runtime dynamic subplan work item(s).",
          metadata: {
            kind: "runtime_dynamic_subplan_claim",
            workerId: "worker-a",
            leaseToken: "lease-token-one",
            leaseUntil: "2026-06-16T00:05:00.000Z",
            claimedAt: "2026-06-16T00:00:03.000Z",
            nodeIds: ["agent-plan:model:turn:2"],
            workItems: [{
              kind: "model_turn",
              nodeId: "agent-plan:model:turn:2",
              source: "durable_dynamic_subplan"
            }]
          }
        }],
        plan: {
          planId: "plan-claimed",
          version: 1 as const,
          rootNodeId: "agent-plan:runtime",
          currentNodeId: "agent-plan:model:turn:2",
          createdAt: "2026-06-16T00:00:00.000Z",
          updatedAt: "2026-06-16T00:00:03.000Z",
          nodes: [{
            nodeId: "agent-plan:model:turn:2",
            kind: "model_turn" as const,
            label: "Model turn",
            status: "running" as const,
            lease: {
              workerId: "worker-a",
              leaseToken: "lease-token-one",
              leaseUntil: "2026-06-16T00:05:00.000Z",
              claimedAt: "2026-06-16T00:00:03.000Z"
            }
          }],
          edges: [],
          readiness: {
            readyNodeIds: [],
            waitingNodeIds: [],
            blockedNodeIds: [],
            runningNodeIds: ["agent-plan:model:turn:2"],
            completedNodeIds: [],
            failedNodeIds: [],
            canceledNodeIds: []
          },
          scheduling: {
            maxParallelNodes: 1,
            runnableNodeIds: [],
            deferredReadyNodeIds: [],
            pendingNodeIds: [],
            runningNodeIds: ["agent-plan:model:turn:2"],
            blockedNodeIds: [],
            availableSlots: 0,
            concurrencySaturated: true
          }
        }
      }
    };

    await upsertPostgresAgentJob(client as never, {
      ...TEST_TENANT,
      kind: "agent-job.upsert",
      namespace: "foundry",
      job
    });

    const queueInsert = queries.find((query) => query.sql.includes("insert into platform_agent_runtime_dynamic_nodes"));
    assert.ok(queueInsert, "claimed owner jobs should insert running dynamic-node queue rows");
    const rows = JSON.parse(String(queueInsert.params?.[0])) as Array<Record<string, any>>;
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.queue_item_id, "agent-run-dynamic-node:job-claimed:agent-plan:model:turn:2");
    assert.equal(rows[0]?.status, "running");
    assert.equal(rows[0]?.worker_id, "worker-a");
    assert.equal(rows[0]?.lease_token, "lease-token-one");
    assert.equal(rows[0]?.lease_until, "2026-06-16T00:05:00.000Z");
    assert.equal(rows[0]?.claimed_at, "2026-06-16T00:00:03.000Z");
    assert.equal(rows[0]?.payload?.claimed, true);
    assert.equal(rows[0]?.payload?.claim?.eventId, "event-claim");
    assert.equal(rows[0]?.payload?.reason, "running_dynamic_nodes");
  });

  it("lists runtime dynamic-node queue items from projection rows without scanning owner jobs when the page is full", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const queueItem = {
      queueItemId: "agent-run-dynamic-node:job-row:agent-plan:model:turn:2",
      lifecycle: {
        kind: "owning_agent_run_job",
        ownerJobId: "job-row",
        storage: "platform_agent_jobs_payload"
      },
      jobId: "job-row",
      agentId: "agent-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      priority: 50,
      queuedAt: "2026-06-16T00:00:00.000Z",
      nodeId: "agent-plan:model:turn:2",
      kind: "model_turn",
      reason: "worker_consumable",
      executable: true,
      claimed: false,
      standaloneExecution: {
        eligible: false,
        reason: "requires_model_loop_context"
      },
      workItem: {
        kind: "model_turn",
        nodeId: "agent-plan:model:turn:2",
        source: "durable_dynamic_subplan"
      }
    };
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_agent_runtime_dynamic_nodes")) {
          return { rows: [{ payload: queueItem }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformAgentPersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    const items = await persistence.listAgentRuntimeDynamicNodeQueueItems("foundry", 1, {
      ...TEST_TENANT,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    });

    assert.deepEqual(items, [{
      ...queueItem,
      lifecycle: {
        kind: "active_runtime_dynamic_node_row",
        ownerJobId: "job-row",
        storage: "platform_agent_runtime_dynamic_nodes",
        terminalAuthority: "owning_agent_run_job"
      }
    }]);
    assert.equal(queries.some((query) =>
      query.sql.includes("from platform_agent_jobs") &&
      query.sql.includes("payload #> '{progress,plan,nodes}'")
    ), false);
  });

  it("fills runtime dynamic-node queue pages from legacy owner jobs without duplicating projected owners", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const rowItem = {
      queueItemId: "agent-run-dynamic-node:job-row:agent-plan:model:turn:2",
      lifecycle: {
        kind: "owning_agent_run_job",
        ownerJobId: "job-row",
        storage: "platform_agent_jobs_payload"
      },
      jobId: "job-row",
      agentId: "agent-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      priority: 50,
      queuedAt: "2026-06-16T00:00:02.000Z",
      nodeId: "agent-plan:model:turn:2",
      kind: "model_turn",
      reason: "worker_consumable",
      executable: true,
      claimed: false,
      standaloneExecution: {
        eligible: false,
        reason: "requires_model_loop_context"
      },
      workItem: {
        kind: "model_turn",
        nodeId: "agent-plan:model:turn:2",
        source: "durable_dynamic_subplan"
      }
    };
    const legacyJob = {
      ...agentJobRecord("job-legacy"),
      priority: 60,
      queuedAt: "2026-06-16T00:00:01.000Z",
      progress: {
        stage: "running" as const,
        message: "Legacy job has runnable dynamic model work.",
        updatedAt: "2026-06-16T00:00:02.000Z",
        totalSteps: 1,
        completedSteps: 0,
        failedSteps: 0,
        steps: [],
        plan: {
          planId: "plan-legacy",
          version: 1 as const,
          rootNodeId: "agent-plan:runtime",
          currentNodeId: "agent-plan:model:turn:2",
          createdAt: "2026-06-16T00:00:00.000Z",
          updatedAt: "2026-06-16T00:00:02.000Z",
          nodes: [{
            nodeId: "agent-plan:model:turn:2",
            kind: "model_turn" as const,
            label: "Model turn",
            status: "pending" as const
          }],
          edges: [],
          scheduling: {
            maxParallelNodes: 1,
            runnableNodeIds: ["agent-plan:model:turn:2"],
            deferredReadyNodeIds: [],
            pendingNodeIds: ["agent-plan:model:turn:2"],
            runningNodeIds: [],
            blockedNodeIds: [],
            availableSlots: 1,
            concurrencySaturated: false
          }
        }
      }
    };
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_agent_runtime_dynamic_nodes") && !sql.includes("not exists")) {
          return { rows: [{ payload: rowItem }], rowCount: 1 };
        }
        if (sql.includes("from platform_agent_jobs") && sql.includes("payload #> '{progress,plan,nodes}'")) {
          return { rows: [{ payload: legacyJob }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformAgentPersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    const items = await persistence.listAgentRuntimeDynamicNodeQueueItems("foundry", 2, {
      ...TEST_TENANT,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    });

    assert.deepEqual(items.map((item) => item.jobId), ["job-legacy", "job-row"]);
    const fallbackQuery = queries.find((query) =>
      query.sql.includes("from platform_agent_jobs") &&
      query.sql.includes("payload #> '{progress,plan,nodes}'")
    );
    assert.ok(fallbackQuery);
    assert.match(fallbackQuery.sql, /not exists\s*\(/);
    assert.match(fallbackQuery.sql, /nodes\.owner_job_id = platform_agent_jobs\.job_id/);
  });

  it("falls back to owner job payload projection only when runtime dynamic-node rows are absent", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const job = {
      ...agentJobRecord("job-fallback"),
      progress: {
        stage: "running" as const,
        message: "Active job has runnable dynamic model work.",
        updatedAt: "2026-06-16T00:00:02.000Z",
        totalSteps: 1,
        completedSteps: 0,
        failedSteps: 0,
        steps: [],
        plan: {
          planId: "plan-fallback",
          version: 1 as const,
          rootNodeId: "agent-plan:runtime",
          currentNodeId: "agent-plan:model:turn:2",
          createdAt: "2026-06-16T00:00:00.000Z",
          updatedAt: "2026-06-16T00:00:02.000Z",
          nodes: [{
            nodeId: "agent-plan:model:turn:2",
            kind: "model_turn" as const,
            label: "Model turn",
            status: "pending" as const
          }],
          edges: [],
          scheduling: {
            maxParallelNodes: 1,
            runnableNodeIds: ["agent-plan:model:turn:2"],
            deferredReadyNodeIds: [],
            pendingNodeIds: ["agent-plan:model:turn:2"],
            runningNodeIds: [],
            blockedNodeIds: [],
            availableSlots: 1,
            concurrencySaturated: false
          }
        }
      }
    };
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_agent_jobs") && sql.includes("payload #> '{progress,plan,nodes}'")) {
          return { rows: [{ payload: job }], rowCount: 1 };
        }
        if (sql.includes("from platform_agent_runtime_dynamic_nodes")) {
          return { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformAgentPersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    const items = await persistence.listAgentRuntimeDynamicNodeQueueItems("foundry", 10, {
      ...TEST_TENANT,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    });

    assert.equal(items.length, 1);
    assert.equal(items[0]?.queueItemId, "agent-run-dynamic-node:job-fallback:agent-plan:model:turn:2");
    assert.equal(items[0]?.lifecycle.storage, "platform_agent_jobs_payload");
    assert.equal(queries.some((query) =>
      query.sql.includes("from platform_agent_jobs") &&
      query.sql.includes("payload #> '{progress,plan,nodes}'")
    ), true);
  });
});

function agentJobRecord(jobId: string) {
  return {
    jobId,
    agentId: "agent-one",
    jobType: "agent_run" as const,
    status: "running" as const,
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent" as const,
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent" as const
    },
    priority: 50,
    attempts: 1,
    maxAttempts: 3,
    createdAt: "2026-06-16T00:00:00.000Z",
    queuedAt: "2026-06-16T00:00:00.000Z",
    startedAt: "2026-06-16T00:00:01.000Z",
    updatedAt: "2026-06-16T00:00:02.000Z",
    createdBy: "worker-a",
    updatedBy: "worker-a",
    workerId: "worker-a",
    leaseUntil: "2026-06-16T00:05:00.000Z",
    request: {
      actor: "worker-a",
      input: "run"
    }
  };
}
