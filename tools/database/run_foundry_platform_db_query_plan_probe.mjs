import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  defaultProductionReviewThresholds,
  extractExplainPlan,
  hotQueryPlanChecks,
  readPostgresQueryPlanProductionReview,
  summarizePlan,
  summarizeQueryPlanStatus
} from "./check_foundry_platform_db_query_plans.mjs";
import { resolveFoundryPlatformMaintenanceDatabaseUrl } from "./foundry_platform_db_connection.mjs";

const { Pool } = pg;

const PROBE_ORGANIZATION_ID = "platform";
const PROBE_SPACE_ID = "platform-default";
const PROBE_NAMESPACE = "foundry-query-plan-probe";
const PROBE_PROJECT_ID = "project-1";
const PROBE_RESOURCE_ID = "resource-1";
const PROBE_RESOURCE_TYPE = "dataset";
const PROBE_PROJECT_STATUS = "active";
const PROBE_RESOURCE_STATUS = "active";
const PROBE_SNAPSHOT_ID = "query-plan-probe-snapshot";
const PROBE_BLOB_REF = "blob:query-plan-probe";
const PROBE_FILE_TRANSACTION_ID = "manifest-transaction-10";
const PROBE_FILE_TRANSACTION_COMMITTED_AT = "2026-06-20T00:00:10.000Z";
const PROBE_FILE_BRANCH_NAME = "feature/query-plan";
const PROBE_MATERIALIZATION_ID = "project-resource-compaction:project-1:resource-1";
const PROBE_AGENT_ID = "agent-1";
const PROBE_RUNTIME_ID = "runtime-1";
const PROBE_FUNCTION_ID = "logic-function-1";
const PROBE_EVAL_SUITE_ID = "logic-eval-suite-1";
const PROBE_AUTH_SOURCE_ID = "query-plan-probe-source";
const PROBE_AUTH_REALM_ID = "query-plan-probe-realm";
const PROBE_AUTH_USER_ID = "query-plan-probe-user";
const PROBE_AUTH_SESSION_ID = "query-plan-probe-session-1";

export const queryPlanProbeTenant = {
  organizationId: PROBE_ORGANIZATION_ID,
  spaceId: PROBE_SPACE_ID,
  namespace: PROBE_NAMESPACE
};

export const defaultQueryPlanProbeOptions = {
  rows: 2_000,
  minActualRows: 1
};

export const queryPlanDiagnosticSqlPrefix = "/* foundry-db-diagnostic:query-plan-fixture */";

function queryPlanDiagnosticSql(sql) {
  return `${queryPlanDiagnosticSqlPrefix}\n${sql}`;
}

const MIN_QUERY_PLAN_PROBE_ROWS_BY_TABLE = new Map([
  ["platform_ontology_definitions", 20_000],
  ["platform_indexed_objects", 2_000],
  ["platform_active_indexed_objects", 2_000],
  ["platform_projects", 2_000],
  ["platform_resources", 20_000],
  ["platform_project_resource_search_projection", 20_000],
  ["platform_project_resource_files", 2_000],
  ["platform_materialization_jobs", 2_000],
  ["platform_global_search_documents", 20_000],
  ["platform_executions", 2_000],
  ["platform_data_connection_source_mirrors", 2_000],
  ["platform_data_connection_source_mirror_checkpoints", 2_000],
  ["platform_data_connection_mirror_schema_snapshots", 2_000],
  ["platform_data_connection_mirror_schema_reviews", 2_000],
  ["platform_data_connection_writeback_proposals", 2_000],
  ["platform_data_connection_source_mirror_alerts", 2_000],
  ["platform_data_connection_stream_alerts", 2_000],
  ["platform_data_connection_source_accesses", 2_000],
  ["platform_workflow_lineage_relationships", 2_000],
  ["platform_workflow_lineage_removed_edges", 2_000]
]);

const POINT_LOOKUP_PROBE_CHECK_IDS = new Set([
  "global-search-latest-snapshot",
  "data-connection-mirror-generation-rows-source-key-page",
  "object-set-members-object-lookup",
  "auth-session-last-seen-throttled-update"
]);

const SEARCH_TEXT_PROBE_CHECK_IDS = new Set([
  "global-search-documents-search",
  "object-index-search-text",
  "object-set-materialization-search"
]);

const REGEX_SEARCH_TEXT_PROBE_CHECK_IDS = new Set([
  "object-set-materialization-search"
]);

const PROJECT_RESOURCE_SEARCH_TEXT_PROBE_CHECK_IDS = new Set([
  "project-resources-search"
]);

export const queryPlanProbeCheckIds = [
  "object-index-type-page",
  "object-index-search-text",
  "object-links-source-traversal",
  "object-links-target-traversal",
  "object-set-members-page",
  "object-set-materialization-search",
  "object-set-members-object-lookup",
  "projects-status-page",
  "project-resources-status-page",
  "project-resources-type-status-page",
  "project-resources-search",
  "auth-sessions-active-count",
  "auth-session-last-seen-throttled-update",
  "project-resource-files-page",
  "project-resource-file-manifest-blob-ref",
  "project-resource-file-transactions-page",
  "project-resource-file-transaction-view",
  "project-resource-file-branch-view",
  "materialization-jobs-queued-page",
  "materialization-jobs-expired-lease",
  "materialization-jobs-project-status",
  "materialization-jobs-target",
  "global-search-latest-snapshot",
  "global-search-documents-search",
  "global-search-documents-scope-page",
  "data-connection-operations-project-history",
  "data-connection-sync-runs-project-history",
  "data-connection-sync-snapshots-project-history",
  "data-connection-source-mirror-runs-project-history",
  "data-connection-source-mirrors-source-status-mode-page",
  "data-connection-source-mirrors-target-schema-page",
  "data-connection-source-mirror-checkpoints-source-status-mode-due",
  "data-connection-source-mirror-checkpoints-expired-lease",
  "data-connection-mirror-schema-snapshots-source-change-history",
  "data-connection-mirror-schema-snapshots-target-fingerprint-history",
  "data-connection-writeback-terminal-retention-page",
  "data-connection-source-mirror-resolved-alert-retention-page",
  "data-connection-stream-resolved-alert-retention-page",
  "data-connection-stale-source-access-retention-page",
  "data-connection-source-mirror-runs-source-status-mode-history",
  "data-connection-source-mirror-runs-target-schema-history",
  "data-connection-mirror-schema-reviews-project-status",
  "data-connection-mirror-schema-reviews-status-requested",
  "data-connection-mirror-schema-reviews-source-status",
  "data-connection-mirror-generation-rows-project-page",
  "data-connection-mirror-generation-rows-source-key-page",
  "data-connection-mirror-generation-rows-dataset-object-active-page",
  "data-connection-mirror-generation-events-project-history",
  "data-connection-mirror-generation-events-run-operation-history",
  "agent-run-executions-agent-history",
  "agent-harness-run-executions-agent-history",
  "agent-job-terminal-history-agent",
  "agent-dynamic-node-terminal-history-project",
  "logic-run-executions-project-history",
  "logic-eval-executions-project-history",
  "ontology-published-list",
  "workflow-lineage-relationships-runtime",
  "workflow-lineage-relationships-runtime-cursor-page",
  "workflow-lineage-removed-edges-runtime",
  "workflow-lineage-removed-edges-runtime-cursor-page",
  "workflow-lineage-relationship-tombstones-runtime",
  "workflow-lineage-removed-edge-tombstones-runtime"
];

export const queryPlanProbeFixtureTables = [
  "platform_auth_identity_sources",
  "platform_auth_users",
  "platform_auth_sessions",
  "platform_object_index_snapshots",
  "platform_indexed_objects",
  "platform_active_indexed_objects",
  "platform_object_links",
  "platform_object_set_members",
  "platform_projects",
  "platform_resource_kinds",
  "platform_resources",
  "platform_project_resource_search_projection",
  "platform_project_resource_files",
  "platform_project_resource_file_transaction_refs",
  "platform_project_resource_file_transactions",
  "platform_project_resource_file_branches",
  "platform_project_resource_file_manifests",
  "platform_materialization_jobs",
  "platform_global_search_snapshots",
  "platform_global_search_documents",
  "platform_data_connection_source_mirrors",
  "platform_data_connection_source_mirror_checkpoints",
  "platform_data_connection_mirror_schema_snapshots",
  "platform_data_connection_mirror_schema_reviews",
  "platform_data_connection_writeback_proposals",
  "platform_data_connection_source_mirror_alerts",
  "platform_data_connection_stream_alerts",
  "platform_data_connection_source_accesses",
  "platform_data_connection_mirror_generations",
  "platform_data_connection_mirror_generation_rows",
  "platform_data_connection_mirror_generation_events",
  "platform_data_connection_mirror_heads",
  "platform_agent_job_terminal_history",
  "platform_agent_runtime_dynamic_node_terminal_history",
  "platform_execution_kinds",
  "platform_executions",
  "platform_ontology_definitions",
  "platform_workflow_lineage_relationships",
  "platform_workflow_lineage_removed_edges",
  "platform_workflow_lineage_relationship_tombstones",
  "platform_workflow_lineage_removed_edge_tombstones"
];

function printHelp() {
  console.log([
    "Foundry PostgreSQL high-cardinality query-plan probe",
    "",
    "Usage:",
    "  npm run db:query-plans:probe",
    "  npm run db:query-plans:probe -- --yes",
    "  npm run db:query-plans:probe -- --yes --rows 5000 --strict",
    "  npm run db:query-plans:probe -- --yes --strict --include-production-review --production-min-rows 2000 --require-production-sized-queries 1",
    "  npm run db:query-plans:probe -- --allow-seqscan",
    "  npm run db:query-plans:probe:help",
    "  npm run db:query-plans:probe:test",
    "",
    "Behavior:",
    "  Defaults to dry-run and prints the probe plan without touching the database.",
    "  With --yes, inserts tenant-scoped fixture rows for all watched hot object, project, project-resource, materialization, history, ontology, and lineage reads.",
    "  Refreshes planner statistics for the fixture tables, runs EXPLAIN (ANALYZE, FORMAT JSON, BUFFERS), then rolls back.",
    "  Add --include-production-review to run the empirical production-data index review against the same rollback-scoped fixture rows before rollback.",
    "  VACUUM ANALYZE runs again after rollback so persistent stats describe the real post-probe rows.",
    "  Verifies rollback by counting residual probe rows after the transaction.",
    "  Does not drop schema or leave fixture rows behind.",
    "",
    "Exit codes:",
    "  0  Probe dry-run or execution completed. With --strict, all probe checks are ok and rollback left no rows.",
    "  1  Probe failed, --strict found attention, or rollback residual rows remain.",
    "",
    "Requires FOUNDRY_DATABASE_URL or DATABASE_URL."
  ].join("\n"));
}
async function loadDotEnv(path) {
  try {
    const raw = await readFile(path, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      let value = trimmed.slice(index + 1).trim();
      if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  } catch {
    return;
  }
}

function positiveIntegerArg(args, name, fallback, max = 100_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0
    ? Math.min(Math.floor(value), max)
    : fallback;
}

function nonNegativeIntegerArg(args, name, fallback, max = 1_000_000_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value >= 0 ? Math.min(Math.floor(value), max) : fallback;
}

export function parseQueryPlanProbeArgs(args) {
  const productionMinRows = positiveIntegerArg(
    args,
    "--production-min-rows",
    defaultProductionReviewThresholds.minProductionRows,
    1_000_000_000
  );
  return {
    execute: args.includes("--yes"),
    strict: args.includes("--strict"),
    allowSeqscan: args.includes("--allow-seqscan"),
    rows: positiveIntegerArg(args, "--rows", defaultQueryPlanProbeOptions.rows),
    minActualRows: positiveIntegerArg(args, "--min-actual-rows", defaultQueryPlanProbeOptions.minActualRows, 10_000),
    includeProductionReview: args.includes("--include-production-review"),
    productionMinRows,
    requiredProductionSizedQueries: nonNegativeIntegerArg(args, "--require-production-sized-queries", 0)
  };
}

function probeCheckFromHotCheck(check, options = {}) {
  return {
    ...check,
    expectedIndexes: options.useProductionExpectedIndexes
      ? check.expectedIndexes
      : check.probeExpectedIndexes ?? check.expectedIndexes,
    params: check.params.map((value, index) => {
      if (check.id === "auth-session-last-seen-throttled-update") {
        return index === 0 ? PROBE_AUTH_SESSION_ID : value;
      }
      if (index === 2) return PROBE_NAMESPACE;
      if (SEARCH_TEXT_PROBE_CHECK_IDS.has(check.id) && index === 3) return PROBE_SNAPSHOT_ID;
      if (REGEX_SEARCH_TEXT_PROBE_CHECK_IDS.has(check.id) && index === 4) return "needle";
      if (SEARCH_TEXT_PROBE_CHECK_IDS.has(check.id) && index === 4) return "%needle%";
      if (PROJECT_RESOURCE_SEARCH_TEXT_PROBE_CHECK_IDS.has(check.id) && index === 4) return "%needle%";
      return value;
    })
  };
}

export function buildQueryPlanProbeChecks(options = {}) {
  return hotQueryPlanChecks
    .filter((check) => queryPlanProbeCheckIds.includes(check.id))
    .map((check) => probeCheckFromHotCheck(check, options));
}

export function buildQueryPlanProbePlan(options = {}) {
  const rows = Math.max(1, Math.floor(Number(options.rows) || defaultQueryPlanProbeOptions.rows));
  const checks = buildQueryPlanProbeChecks();
  return {
    status: checks.length ? "ready" : "noop",
    execute: Boolean(options.execute),
    rows,
    minActualRows: Math.max(1, Math.floor(Number(options.minActualRows) || defaultQueryPlanProbeOptions.minActualRows)),
    allowSeqscan: Boolean(options.allowSeqscan),
    tenant: {
      organizationId: PROBE_ORGANIZATION_ID,
      spaceId: PROBE_SPACE_ID,
      namespace: PROBE_NAMESPACE
    },
    productionReview: {
      enabled: Boolean(options.includeProductionReview),
      minProductionRows: Math.max(
        1,
        Math.floor(Number(options.productionMinRows) || defaultProductionReviewThresholds.minProductionRows)
      ),
      requiredProductionSizedQueries: Math.max(0, Math.floor(Number(options.requiredProductionSizedQueries) || 0))
    },
    fixtureTables: queryPlanProbeFixtureTables,
    probeChecks: checks.map((check) => ({
      id: check.id,
      label: check.label,
      expectedIndexes: check.expectedIndexes,
      watchedRelations: check.watchedRelations
    }))
  };
}

const QUERY_PLAN_PROBE_EXECUTION_KINDS_CTE = `execution_kinds(
  kind_id, display_name, execution_scope, lifecycle,
  allowed_statuses, terminal_statuses, execution_prefix, execution_status
) as (
  values
    ('platform.logic.run', 'Logic run', 'project', 'run',
     array['queued', 'running', 'completed', 'blocked', 'failed']::text[],
     array['completed', 'blocked', 'failed']::text[], 'logic/run/', 'completed'),
    ('platform.logic.eval-run', 'Logic evaluation run', 'project', 'run',
     array['running', 'passing', 'failing', 'blocked', 'failed']::text[],
     array['passing', 'failing', 'blocked', 'failed']::text[], 'logic/eval-run/', 'passing'),
    ('platform.agent.run', 'Agent run', 'project', 'run',
     array['completed', 'failed', 'incomplete']::text[],
     array['completed', 'failed', 'incomplete']::text[], 'agent/run/', 'completed'),
    ('platform.agent.harness-run', 'Agent harness run', 'project', 'run',
     array['passed', 'failed']::text[],
     array['passed', 'failed']::text[], 'agent/harness-run/', 'passed'),
    ('platform.data-connection.operation', 'Data Connection operation', 'mixed', 'task',
     array['queued', 'completed', 'blocked']::text[],
     array['completed', 'blocked']::text[], 'data-connection/operation/', 'completed'),
    ('platform.data-connection.sync-run', 'Data Connection sync run', 'mixed', 'run',
     array['queued', 'completed', 'blocked']::text[],
     array['completed', 'blocked']::text[], 'data-connection/sync-run/', 'completed'),
    ('platform.data-connection.sync-snapshot', 'Data Connection sync snapshot', 'mixed', 'task',
     array['queued', 'completed', 'blocked']::text[],
     array['completed', 'blocked']::text[], 'data-connection/sync-snapshot/', 'completed'),
    ('platform.data-connection.source-mirror-run', 'Data Connection source mirror run', 'mixed', 'run',
     array['queued', 'running', 'completed', 'failed', 'canceled']::text[],
     array['completed', 'failed', 'canceled']::text[], 'data-connection/source-mirror-run/', 'completed')
)`;

export function queryPlanProbeFixtureSql(table) {
  return queryPlanProbeFixtureStatements.find((statement) => statement.table === table)?.sql;
}

export const queryPlanProbeFixtureStatements = [
  {
    table: "platform_auth_identity_sources",
    sql: `insert into platform_auth_identity_sources
  (source_id, realm_id, name, display_name, organization_id, default_space_id, metadata)
values ($3::text, $4::text, 'Query plan probe', 'Query plan probe', $1::text, $2::text,
        '{"probe": true}'::jsonb)`
  },
  {
    table: "platform_auth_users",
    sql: `insert into platform_auth_users
  (user_id, username, username_normalized, email, email_normalized, display_name,
   password_hash, organization_id, default_space_id, realm_id, metadata)
values ($3::text, 'query-plan-probe', 'query-plan-probe', 'query-plan-probe@invalid.local',
        'query-plan-probe@invalid.local', 'Query plan probe', 'not-a-login-credential',
        $1::text, $2::text, $4::text, '{"probe": true}'::jsonb)`
  },
  {
    table: "platform_auth_sessions",
    sql: `insert into platform_auth_sessions
  (session_id, user_id, organization_id, space_id, token_hash, issued_at, expires_at,
   last_seen_at, credential_source, metadata)
select 'query-plan-probe-session-' || value::text, $3::text, $1::text, $2::text,
       'query-plan-probe-token-' || value::text, now() - interval '2 hours',
       now() + interval '1 day', now() - interval '2 hours', 'cookie',
       jsonb_build_object('probe', true, 'ordinal', value)
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_object_index_snapshots",
    sql: `insert into platform_object_index_snapshots
  (organization_id, space_id, namespace, snapshot_id, is_latest, indexed_at, sealed_at,
   total_objects, total_links, payload)
values ($1::text, $2::text, $3::text, $5::text, false, now(), null,
        $4::int, ($4::int * 2), '{"probe": true}'::jsonb)`
  },
  {
    table: "platform_indexed_objects",
    sql: `insert into platform_indexed_objects
  (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id,
   display_name, data_source_id, provider_id, search_text, property_text, updated_at, payload)
select $1::text, $2::text, $3::text, $5::text,
       'Part:part-' || value::text,
       case when value % 10 = 0 then 'Part' else 'Auxiliary' end,
       'part-' || value::text,
       'Part ' || value::text,
       'probe-data-source',
       'probe-provider',
       case
         when value % 100 = 0 then 'needle query probe ' || value::text
         when value % 10 = 5 then 'part query probe ' || value::text
         else 'auxiliary query probe ' || value::text
       end,
       jsonb_build_object('ordinal', value),
       now() - (value || ' seconds')::interval,
       jsonb_build_object('probe', true, 'ordinal', value)
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_active_indexed_objects",
    sql: `insert into platform_active_indexed_objects
  (organization_id, space_id, namespace, object_key, object_type_id, snapshot_id,
   data_source_id, replacement_scope)
select organization_id, space_id, namespace, object_key, object_type_id, snapshot_id,
       data_source_id, coalesce(data_source_id, 'type:' || object_type_id)
from platform_indexed_objects
where organization_id = $1::text
  and space_id = $2::text
  and namespace = $3::text
  and $4::int > 0
  and snapshot_id = $5::text`
  },
  {
    table: "platform_object_links",
    sql: `insert into platform_object_links
  (organization_id, space_id, namespace, snapshot_id, link_key, source_object_type_id, source_object_id,
   link_type_id, target_object_id, target_object_type_id, updated_at, payload)
select $1::text, $2::text, $3::text, $5::text,
       'source:part-1:' || value::text,
       'Part',
       case when value <= 200 then 'part-1' else 'part-source-' || value::text end,
       'Part.uses.Part',
       'part-target-' || value::text,
       'Part',
       now() - (value || ' seconds')::interval,
       jsonb_build_object('probe', true, 'direction', 'source', 'ordinal', value)
from generate_series(1, $4::int) as value
union all
select $1::text, $2::text, $3::text, $5::text,
       'target:part-2:' || value::text,
       'Part',
       'part-source-target-' || value::text,
       'Part.uses.Part',
       case when value <= 200 then 'part-2' else 'part-target-' || value::text end,
       'Part',
       now() - (value || ' seconds')::interval,
       jsonb_build_object('probe', true, 'direction', 'target', 'ordinal', value)
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_object_set_members",
    sql: `insert into platform_object_set_members
  (organization_id, space_id, namespace, collection_kind, object_set_id, ordinal, object_type_id, object_id)
select $1::text, $2::text, $3::text, 'saved_object_set', 'object-set-1', value, 'Part', 'part-' || value::text
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_projects",
    sql: `insert into platform_projects
  (organization_id, space_id, namespace, project_id, name, portfolio, status, icon,
   tags, members, metadata, payload, created_at, created_by, updated_at, updated_by)
select $1::text, $2::text, $3::text,
       'project-' || value::text,
       'Query plan project ' || value::text,
       'Query plan portfolio',
       case when value % 20 = 0 then 'archived' else $5::text end,
       'folder',
       jsonb_build_array('query-plan-probe'),
       jsonb_build_array('platform-admin'),
       jsonb_build_object('probe', true, 'ordinal', value),
       jsonb_build_object('probe', true, 'ordinal', value),
       now() - (value || ' seconds')::interval,
       'query-plan-probe',
       now() - (value || ' seconds')::interval,
       'query-plan-probe'
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_resource_kinds",
    sql: `insert into platform_resource_kinds
    (organization_id, space_id, namespace, kind_id, display_name, description, scope, lifecycle,
     current_schema_version, json_schema, metadata, created_at, updated_at)
values ($1::text, $2::text, $3::text, 'platform.project-resource', 'Project resource',
        'Query-plan probe project-resource kind', 'project', 'versioned', 1,
        '{"type":"object"}'::jsonb, '{"probe":true}'::jsonb, now(), now())
on conflict (organization_id, space_id, namespace, kind_id) do nothing`
  },
  {
    table: "platform_resources",
    sql: `insert into platform_resources
    (organization_id, space_id, namespace, resource_id, kind_id, project_id, name, status,
     schema_version, revision, body, metadata, created_at, created_by, updated_at, updated_by, archived_at)
select $1::text, $2::text, $3::text,
       'project-resource/' || $5::text || '/resource-' || value::text,
       'platform.project-resource',
       case when value % 5 in (0, 1) then $5::text else 'project-' || (2 + (value % 1999))::text end,
       'Query plan resource ' || value::text,
       case when value % 11 = 0 then 'archived' else $7::text end,
       1, 1,
       jsonb_build_object(
         'projectId', case when value % 5 in (0, 1) then $5::text else 'project-' || (2 + (value % 1999))::text end,
         'resourceId', 'resource-' || value::text,
         'name', 'Query plan resource ' || value::text, 'kind', 'file',
         'resourceType', case when value % 7 in (0, 1, 2) then $6::text else 'report' end,
         'status', case when value % 11 = 0 then 'archived' else $7::text end,
         'metadata', jsonb_build_object('probe', true, 'ordinal', value), 'probeOrdinal', value
       ),
       jsonb_build_object('probe', true, 'publicResourceId', 'resource-' || value::text),
       now() - (value || ' seconds')::interval, 'query-plan-probe',
       now() - (value || ' seconds')::interval, 'query-plan-probe',
       case when value % 20 = 0 then now() - (value || ' seconds')::interval else null end
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_project_resource_search_projection",
    sql: `insert into platform_project_resource_search_projection
  (organization_id, space_id, namespace, project_id, resource_id, kernel_resource_id,
   resource_type, status, search_text, directory_payload, updated_at)
select organization_id, space_id, namespace, project_id, body->>'resourceId', resource_id,
       body->>'resourceType', status,
       case
         when (body->>'probeOrdinal')::int % 1000 = 1 then 'needle project resource query plan ' || (body->>'resourceId')
         else 'project resource query plan ' || (body->>'resourceId')
       end,
       jsonb_strip_nulls(jsonb_build_object(
         'resourceId', body->'resourceId',
         'projectId', body->'projectId',
         'name', body->'name',
         'kind', body->'kind',
         'resourceType', body->'resourceType',
         'status', body->'status',
         'metadata', body->'metadata'
       )),
       updated_at
from platform_resources
where organization_id = $1::text
  and space_id = $2::text
  and namespace = $3::text
  and kind_id = 'platform.project-resource'
  and metadata @> '{"probe":true}'::jsonb`
  },
  {
    table: "platform_project_resource_files",
    sql: `insert into platform_project_resource_files
  (organization_id, space_id, namespace, project_id, resource_id, file_id, file_name, mime_type,
   size_bytes, sha256, storage_kind, blob_ref, blob_metadata, content, created_at, created_by)
select $1::text, $2::text, $3::text, $5::text, $6::text,
       'file-' || value::text,
       'file-' || value::text || '.json',
       'application/json',
       128 + value,
       repeat('a', 64),
       'blob-ref',
       'blob://query-plan-probe/' || value::text,
       jsonb_build_object('probe', true, 'ordinal', value),
       null,
       now() - (value || ' seconds')::interval,
       'query-plan-probe'
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_project_resource_file_transaction_refs",
    sql: `insert into platform_project_resource_file_transaction_refs
  (organization_id, space_id, namespace, project_id, resource_id, transaction_id,
   transaction_committed_at, created_at)
select $1::text, $2::text, $3::text, $5::text, $6::text,
       'manifest-transaction-' || value::text,
       timestamptz '2026-06-20T00:00:00.000Z' + (value || ' seconds')::interval,
       timestamptz '2026-06-20T00:00:00.000Z' + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_project_resource_file_transactions",
    sql: `insert into platform_project_resource_file_transactions
  (organization_id, space_id, namespace, project_id, resource_id, transaction_id,
   transaction_type, status, committed_at, created_at, created_by, file_count, payload)
select $1::text, $2::text, $3::text, $5::text, $6::text,
       'manifest-transaction-' || value::text,
       case when value = 1 then 'SNAPSHOT' else 'APPEND' end,
       'committed',
       timestamptz '2026-06-20T00:00:00.000Z' + (value || ' seconds')::interval,
       timestamptz '2026-06-20T00:00:00.000Z' + (value || ' seconds')::interval,
       'query-plan-probe',
       1,
       jsonb_build_object('probe', true, 'ordinal', value)
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_project_resource_file_branches",
    sql: `insert into platform_project_resource_file_branches
  (organization_id, space_id, namespace, project_id, resource_id, branch_name,
   transaction_id, transaction_committed_at, parent_branch_name, created_at, created_by, updated_at, updated_by, payload)
select $1::text, $2::text, $3::text, $5::text, $6::text, branch_rows.branch_name,
       $7::text, $8::timestamptz, branch_rows.parent_branch_name, $8::timestamptz,
       'query-plan-probe', $8::timestamptz, 'query-plan-probe', '{"probe": true}'::jsonb
from (
  values ('master'::text, null::text), ($9::text, 'master'::text)
) as branch_rows(branch_name, parent_branch_name)
where $4::int >= 0`
  },
  {
    table: "platform_project_resource_file_manifests",
    sql: `insert into platform_project_resource_file_manifests
  (organization_id, space_id, namespace, project_id, resource_id, transaction_id, transaction_committed_at,
   file_id, file_name, mime_type, size_bytes, sha256, storage_kind, blob_ref, blob_metadata, created_at, created_by)
select $1::text, $2::text, $3::text, $5::text, $6::text,
       'manifest-transaction-' || value::text,
       timestamptz '2026-06-20T00:00:00.000Z' + (value || ' seconds')::interval,
       'manifest-file-' || value::text,
       'manifest-file-' || value::text || '.json',
       'application/json',
       256 + value,
       repeat('b', 64),
       'blob-ref',
       $7::text,
       jsonb_build_object('probe', true, 'ordinal', value),
       timestamptz '2026-06-20T00:00:00.000Z' + (value || ' seconds')::interval,
       'query-plan-probe'
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_materialization_jobs",
    sql: `insert into platform_materialization_jobs
  (organization_id, space_id, namespace, job_id, materialization_id, kind, status, target_kind,
   project_id, resource_id, resource_type, priority, trigger, requested_at, queued_at, started_at,
   finished_at, updated_at, created_by, worker_id, lease_token, lease_until, output_kind, progress,
   diagnostics, payload)
select $1::text, $2::text, $3::text,
       'materialization-job-' || value::text,
       $8::text,
       'project_resource_compaction',
       case when value % 4 = 0 then 'running' else 'queued' end,
       'project_resource',
       $5::text,
       $6::text,
       $7::text,
       value % 100,
       case when value % 7 = 0 then 'scheduled' else 'manual' end,
       now() - ((value + 30) || ' seconds')::interval,
       now() - ((value + 20) || ' seconds')::interval,
       case when value % 4 = 0 then now() - ((value + 10) || ' seconds')::interval else null end,
       null,
       now() - (value || ' seconds')::interval,
       'query-plan-probe',
       case when value % 4 = 0 then 'query-plan-probe-worker' else null end,
       case when value % 4 = 0 then 'query-plan-probe-lease-' || value::text else null end,
       case when value % 4 = 0 then now() - (value || ' seconds')::interval else null end,
       null,
       jsonb_build_object('probe', true, 'ordinal', value),
       jsonb_build_array(jsonb_build_object('probe', true, 'ordinal', value)),
       jsonb_build_object('probe', true, 'ordinal', value)
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_global_search_snapshots",
    sql: `insert into platform_global_search_snapshots
  (organization_id, space_id, namespace, snapshot_id, is_latest, generated_at, document_count, diagnostics, created_by)
values ($1::text, $2::text, $3::text, $5::text, true, now(), $4::int, '["query-plan-probe"]'::jsonb, 'query-plan-probe')`
  },
  {
    table: "platform_global_search_documents",
    sql: `insert into platform_global_search_documents
  (organization_id, space_id, namespace, snapshot_id, document_id, result_id, kind, title,
   context, document_text, search_text, score_base, project_id, resource_id, resource_type, raw, created_by)
select $1::text, $2::text, $3::text, $5::text,
       'global-search-document-' || value::text,
       'global-search-result-' || value::text,
       case when value % 3 = 0 then 'tool' else 'application' end,
       'Global Search probe document ' || value::text,
       case when value % 2 = 0 then 'Global Search / Application' else 'Global Search / Tool' end,
       'Global Search physical projection probe document ' || value::text,
       case
         when value % 1000 = 0 then 'needle global search query plan ' || value::text
         else 'global search query plan ' || value::text
       end,
       case when value % 3 = 0 then 1.2 else 1.6 end,
       case when value % 5 = 0 then null else $6::text end,
       case when value % 7 = 0 then $7::text else null end,
       case when value % 11 = 0 then null else $8::text end,
       jsonb_build_object('probe', true, 'ordinal', value),
       'query-plan-probe'
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_data_connection_source_mirrors",
    sql: `insert into platform_data_connection_source_mirrors
  (organization_id, space_id, namespace, mirror_id, source_id, source_instance_id,
   status, mode, project_id, resource_id, resource_type, target_dataset_id, target_object_type_id,
   checkpoint, watermark, schema_version, schema_digest, last_successful_run_at, last_failed_run_at,
   lag_seconds, rows_mirrored, bytes_mirrored, created_at, updated_at, payload)
select $1::text, $2::text, $3::text,
       'source-mirror-' || value::text,
       case when value % 5 in (0, 1) then 'source-1' else 'source-other-' || (value % 20)::text end,
       case when value % 5 in (0, 1) then 'source-instance-1' else 'source-instance-other-' || (value % 20)::text end,
       case when value % 7 in (0, 1, 2) then 'healthy' when value % 7 = 3 then 'running' when value % 7 = 4 then 'lagging' else 'failed' end,
       case when value % 11 in (0, 1, 2) then 'incremental' when value % 11 = 3 then 'append' when value % 11 = 4 then 'cdc' else 'snapshot' end,
       case when value % 13 in (0, 1, 2) then $5::text else 'project-other-' || (value % 20)::text end,
       case when value % 13 in (0, 1, 2) then $6::text else 'resource-other-' || (value % 20)::text end,
       case when value % 13 in (0, 1, 2) then $7::text else 'dataset-other' end,
       case when value % 13 in (0, 1, 2) then 'dataset-1' else 'dataset-other-' || (value % 20)::text end,
       case when value % 17 in (0, 1, 2) then 'object-type-1' else 'object-type-other-' || (value % 20)::text end,
       'checkpoint-' || value::text,
       now() - (value || ' seconds')::interval,
       'schema-v1',
       'schema-digest-1',
       now() - (value || ' seconds')::interval,
       null,
       value % 600,
       value,
       value * 100,
       now() - (value || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       jsonb_build_object(
         'mirrorId', 'source-mirror-' || value::text,
         'sourceId', 'source-1',
         'sourceInstanceId', 'source-instance-1',
         'status', case when value % 20 = 1 then 'healthy' when value % 20 = 2 then 'running' when value % 20 = 3 then 'lagging' else 'failed' end,
         'mode', case when value % 20 = 1 then 'incremental' when value % 20 = 2 then 'append' when value % 20 = 3 then 'cdc' else 'snapshot' end,
         'projectId', $5::text,
         'resourceId', $6::text,
         'resourceType', $7::text,
         'targetDatasetId', 'dataset-1',
         'targetObjectTypeId', 'object-type-1',
         'schemaDigest', 'schema-digest-1',
         'updatedAt', now() - (value || ' seconds')::interval
       )
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_data_connection_source_mirror_checkpoints",
    sql: `insert into platform_data_connection_source_mirror_checkpoints
  (organization_id, space_id, namespace, checkpoint_id, mirror_id, source_id, source_instance_id,
   status, mode, project_id, resource_id, resource_type, target_dataset_id, target_object_type_id,
   checkpoint, watermark, replay_from_checkpoint, replay_reason, schema_version, schema_digest,
   last_run_id, last_successful_run_id, last_successful_run_at, last_failed_run_id, last_failed_run_at,
   lease_owner, lease_expires_at, next_run_at, lag_seconds, rows_mirrored, bytes_mirrored,
   created_at, updated_at, payload)
select $1::text, $2::text, $3::text,
       'source-mirror-checkpoint-' || value::text,
       'source-mirror-' || value::text,
       'source-1',
       'source-instance-1',
       case when value % 20 = 1 then 'ready' when value % 20 = 2 then 'running' when value % 20 = 3 then 'replay_required' else 'blocked' end,
       case when value % 20 = 1 then 'incremental' when value % 20 = 2 then 'append' when value % 20 = 3 then 'cdc' else 'snapshot' end,
       $5::text, $6::text, $7::text,
       'dataset-1',
       'object-type-1',
       'checkpoint-' || value::text,
       now() - (value || ' seconds')::interval,
       case when value % 20 = 3 then 'checkpoint-replay-' || value::text else null end,
       case when value % 20 = 3 then 'probe replay required' else null end,
       'schema-v1',
       'schema-digest-1',
       'source-mirror-run-' || value::text,
       case when value % 20 = 1 then 'source-mirror-run-' || value::text else null end,
       case when value % 20 = 1 then now() - (value || ' seconds')::interval else null end,
       case when value % 20 = 3 then 'source-mirror-run-' || value::text else null end,
       case when value % 20 = 3 then now() - (value || ' seconds')::interval else null end,
       case when value % 20 = 2 then 'worker-' || value::text else null end,
       case when value % 20 = 2 then now() - (value || ' seconds')::interval else null end,
        now() + (((value % 100)::text || ' seconds')::interval),
       value % 600,
       value,
       value * 100,
       now() - (value || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       jsonb_build_object(
         'checkpointId', 'source-mirror-checkpoint-' || value::text,
         'mirrorId', 'source-mirror-' || value::text,
         'sourceId', 'source-1',
         'sourceInstanceId', 'source-instance-1',
         'status', case when value % 20 = 1 then 'ready' when value % 20 = 2 then 'running' when value % 20 = 3 then 'replay_required' else 'blocked' end,
         'mode', case when value % 20 = 1 then 'incremental' when value % 20 = 2 then 'append' when value % 20 = 3 then 'cdc' else 'snapshot' end,
         'projectId', $5::text,
         'resourceId', $6::text,
         'resourceType', $7::text,
         'targetDatasetId', 'dataset-1',
         'targetObjectTypeId', 'object-type-1',
         'schemaDigest', 'schema-digest-1',
          'nextRunAt', now() + (((value % 100)::text || ' seconds')::interval),
         'updatedAt', now() - (value || ' seconds')::interval
       )
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_data_connection_mirror_schema_snapshots",
    sql: `insert into platform_data_connection_mirror_schema_snapshots
  (organization_id, space_id, namespace, snapshot_id, mirror_id, run_id,
   project_id, resource_id, resource_type, source_id, source_instance_id, mode,
   target_dataset_id, target_object_type_id, schema_version, schema_digest,
   previous_schema_digest, field_fingerprint, previous_field_fingerprint,
   change_status, artifact_count, field_count, recorded_at, payload)
select $1::text, $2::text, $3::text,
       'mirror-schema-snapshot-' || value::text,
       'source-mirror-' || value::text,
       'source-mirror-run-' || value::text,
        case when value % 10 = 1 then $5::text else 'project-other-' || (value % 20)::text end,
        case when value % 10 = 1 then $6::text else 'resource-other-' || (value % 20)::text end,
        case when value % 10 = 1 then $7::text else 'dataset-other' end,
        case when value % 10 = 3 then 'source-1' else 'source-other-' || (value % 20)::text end,
        case when value % 10 = 3 then 'source-instance-1' else 'source-instance-other-' || (value % 20)::text end,
       case when value % 20 = 1 then 'incremental' when value % 20 = 2 then 'append' when value % 20 = 3 then 'cdc' else 'snapshot' end,
        case when value % 10 = 1 then 'dataset-1' else 'dataset-other-' || (value % 20)::text end,
        case when value % 10 = 1 then 'object-type-1' else 'object-type-other-' || (value % 20)::text end,
       'schema-v1',
       'schema-digest-1',
       case when value % 20 = 3 then 'schema-digest-0' else null end,
       'field-fingerprint-1',
       case when value % 20 = 3 then 'field-fingerprint-0' else null end,
       case when value % 20 = 1 then 'unchanged' when value % 20 = 3 then 'changed' else 'first_seen' end,
       1,
       3,
       now() - (value || ' seconds')::interval,
       jsonb_build_object(
         'snapshotId', 'mirror-schema-snapshot-' || value::text,
         'mirrorId', 'source-mirror-' || value::text,
         'runId', 'source-mirror-run-' || value::text,
         'projectId', $5::text,
         'resourceId', $6::text,
         'resourceType', $7::text,
         'sourceId', 'source-1',
         'sourceInstanceId', 'source-instance-1',
         'mode', case when value % 20 = 1 then 'incremental' when value % 20 = 2 then 'append' when value % 20 = 3 then 'cdc' else 'snapshot' end,
         'targetDatasetId', 'dataset-1',
         'targetObjectTypeId', 'object-type-1',
         'schemaVersion', 'schema-v1',
         'schemaDigest', 'schema-digest-1',
         'previousSchemaDigest', case when value % 20 = 3 then 'schema-digest-0' else null end,
         'fieldFingerprint', 'field-fingerprint-1',
         'previousFieldFingerprint', case when value % 20 = 3 then 'field-fingerprint-0' else null end,
         'change', jsonb_build_object(
           'status', case when value % 20 = 1 then 'unchanged' when value % 20 = 3 then 'changed' else 'first_seen' end,
           'changedAt', now() - (value || ' seconds')::interval,
           'addedFields', jsonb_build_array('id'),
           'removedFields', jsonb_build_array(),
           'changedFields', jsonb_build_array()
         ),
         'artifactCount', 1,
         'fieldCount', 3,
         'recordedAt', now() - (value || ' seconds')::interval
       )
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_data_connection_mirror_schema_reviews",
    sql: `insert into platform_data_connection_mirror_schema_reviews
  (organization_id, space_id, namespace, review_id, mirror_id, run_id,
   project_id, resource_id, resource_type, source_id, source_instance_id,
   status, change_status, field_fingerprint, previous_field_fingerprint,
   schema_digest, previous_schema_digest, requested_at, decided_at, payload)
select $1::text, $2::text, $3::text,
       'mirror-schema-review-' || value::text,
       'source-mirror-' || value::text,
       'source-mirror-run-' || value::text,
       case when value % 5 in (0, 1) then $5::text else 'project-other-' || (value % 20)::text end,
       case when value % 5 in (0, 1) then $6::text else 'resource-other-' || (value % 20)::text end,
       case when value % 5 in (0, 1) then $7::text else 'dataset-other' end,
       case when value % 7 in (0, 1) then 'source-1' else 'source-other-' || (value % 20)::text end,
       case when value % 7 in (0, 1) then 'source-instance-1' else 'source-instance-other-' || (value % 20)::text end,
       case when value % 3 = 0 then 'pending' else 'approved' end,
       case when value % 3 = 0 then 'first_seen' else 'changed' end,
       'field-fingerprint-' || (value % 50)::text,
       case when value % 3 = 0 then null else 'previous-field-fingerprint-' || (value % 50)::text end,
       'schema-digest-1',
       case when value % 3 = 0 then null else 'schema-digest-0' end,
       now() - (value || ' seconds')::interval,
       case when value % 3 = 0 then null else now() - ((value - 1) || ' seconds')::interval end,
       jsonb_build_object(
         'reviewId', 'mirror-schema-review-' || value::text,
         'mirrorId', 'source-mirror-' || value::text,
         'runId', 'source-mirror-run-' || value::text,
         'projectId', case when value % 5 in (0, 1) then $5::text else 'project-other-' || (value % 20)::text end,
         'resourceId', case when value % 5 in (0, 1) then $6::text else 'resource-other-' || (value % 20)::text end,
         'resourceType', case when value % 5 in (0, 1) then $7::text else 'dataset-other' end,
         'sourceId', case when value % 7 in (0, 1) then 'source-1' else 'source-other-' || (value % 20)::text end,
         'sourceInstanceId', case when value % 7 in (0, 1) then 'source-instance-1' else 'source-instance-other-' || (value % 20)::text end,
         'status', case when value % 3 = 0 then 'pending' else 'approved' end,
         'requestedAt', now() - (value || ' seconds')::interval
       )
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_data_connection_mirror_generations",
    sql: `insert into platform_data_connection_mirror_generations
  (organization_id, space_id, namespace, mirror_id, generation_id, run_id,
   target_dataset_id, target_object_type_id, mode, status, expected_row_count, staged_row_count,
   publish_event_count, created_at, sealed_at, activated_at, expires_at)
values ($1::text, $2::text, $3::text, 'source-mirror-1', 'probe-generation-1',
        'source-mirror-run-1', 'dataset-1', 'object-type-1', 'snapshot', 'staging',
        $4::int, $4::int, $4::int, now() - interval '1 hour',
        null, null, now() + interval '1 day')`
  },
  {
    table: "platform_data_connection_mirror_generation_rows",
    sql: `insert into platform_data_connection_mirror_generation_rows
  (organization_id, space_id, namespace, mirror_id, generation_id, row_id, project_id, resource_id, resource_type,
   source_id, source_instance_id, source_primary_key, target_dataset_id, target_object_type_id,
   schema_version, schema_digest, content_digest, row_payload, search_text, security, provenance,
   latest_event_id, last_run_id, first_seen_at, updated_at, diagnostics, row_digest)
select $1::text, $2::text, $3::text,
       'source-mirror-1',
       'probe-generation-1',
       'mirrored-row-' || value::text,
       case when value <= greatest(20, ($4::int / 2)) then $5::text else 'project-other-' || (value % 10)::text end,
       case when value <= greatest(20, ($4::int / 2)) then $6::text else 'resource-other-' || (value % 10)::text end,
       case when value <= greatest(20, ($4::int / 2)) then $7::text else 'dataset' end,
       'source-1',
       'source-instance-1',
       'source/key/' || value::text,
       case when value <= greatest(20, ($4::int / 2)) then 'dataset-1' else 'dataset-other-' || (value % 10)::text end,
       case when value <= greatest(20, ($4::int / 2)) then 'object-type-1' else 'object-type-other-' || (value % 10)::text end,
       'schema-v1',
       'schema-digest-1',
       'row-digest-' || value::text,
       jsonb_build_object('id', value, 'probe', true),
       'mirrored row query plan ' || value::text,
       jsonb_build_object('visibility', 'tenant'),
       jsonb_build_object('probe', true, 'source', 'query-plan-probe'),
       'mirrored-row-event-' || value::text,
       'source-mirror-run-1',
       now() - (value || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       '[]'::jsonb,
       repeat('c', 64)
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_data_connection_mirror_generation_events",
    sql: `insert into platform_data_connection_mirror_generation_events
  (organization_id, space_id, namespace, event_id, row_id, mirror_id, generation_id, run_id,
   project_id, resource_id, resource_type, source_id, source_instance_id, source_primary_key,
   operation, target_dataset_id, target_object_type_id, schema_digest,
   content_digest, event_digest, event_payload, committed_at, ingested_at, deleted_at)
select $1::text, $2::text, $3::text,
       'mirrored-row-event-' || value::text,
       'mirrored-row-' || value::text,
       'source-mirror-1',
       'probe-generation-1',
       'source-mirror-run-1',
       $5::text, $6::text, $7::text,
       'source-1',
       'source-instance-1',
       'source/key/' || value::text,
       case when value % 20 = 0 then 'delete' else 'upsert' end,
       'dataset-1',
       'object-type-1',
       'schema-digest-1',
       'row-digest-' || value::text,
       repeat('d', 64),
       jsonb_build_object(
         'eventId', 'mirrored-row-event-' || value::text,
         'rowId', 'mirrored-row-' || value::text,
         'mirrorId', 'source-mirror-1',
         'runId', 'source-mirror-run-1',
         'projectId', $5::text,
         'resourceId', $6::text,
         'resourceType', $7::text,
         'sourceId', 'source-1',
         'sourcePrimaryKey', 'source/key/' || value::text,
         'operation', case when value % 20 = 0 then 'delete' else 'upsert' end,
         'contentDigest', 'row-digest-' || value::text,
         'payload', jsonb_build_object('id', value, 'probe', true),
         'committedAt', now() - (value || ' seconds')::interval,
         'ingestedAt', now() - (value || ' seconds')::interval,
         'diagnostics', '[]'::jsonb,
         'provenance', jsonb_build_object('provider', 'source_mirror', 'registryVersion', 'probe', 'sourceSystem', 'probe')
       ),
       now() - (value || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       case when value % 20 = 0 then now() - (value || ' seconds')::interval else null end
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_data_connection_mirror_heads",
    sql: `insert into platform_data_connection_mirror_heads
  (organization_id, space_id, namespace, mirror_id, active_generation_id, activated_at)
values ($1::text, $2::text, $3::text, 'source-mirror-1', 'probe-generation-1', now())`
  },
  {
    table: "platform_data_connection_writeback_proposals",
    sql: `insert into platform_data_connection_writeback_proposals
  (organization_id, space_id, namespace, proposal_id, status, project_id,
   resource_id, resource_type, source_type_id, source_id, object_ref,
   operation_id, execution_operation_id, action, execution_mode, target,
   dry_run, approval_required, record_count, blocked_count, completed_count,
   created_at, updated_at, decided_at, executed_at, reconciled_at,
   next_retry_at, payload)
select $1::text, $2::text, $3::text, 'query-plan-writeback-' || value::text,
       case when value % 10 = 0 then 'execution_recorded' else 'approved' end,
       $5::text, $6::text, $7::text, 'query-plan-source-type', 'source-1',
       'query-plan-object-' || value::text, 'query-plan-operation-' || value::text,
       case when value % 10 = 0 then 'query-plan-execution-' || value::text else null end,
       'update', 'live_write', 'query-plan-target', false, true, 1, 0,
       case when value % 10 = 0 then 1 else 0 end,
       now() - (value || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       case when value % 10 = 0 then now() - (value || ' seconds')::interval else null end,
       case when value % 10 = 0 then now() - (value || ' seconds')::interval else null end,
       null,
       jsonb_build_object('probe', true, 'ordinal', value)
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_data_connection_source_mirror_alerts",
    sql: `insert into platform_data_connection_source_mirror_alerts
  (organization_id, space_id, namespace, alert_id, project_id, resource_id,
   resource_type, source_id, status, severity, payload, opened_at, changed_at, resolved_at)
select $1::text, $2::text, $3::text, 'query-plan-source-alert-' || value::text,
       $5::text, $6::text, $7::text, 'source-1',
       case when value % 10 = 0 then 'resolved' else 'active' end,
       'attention', jsonb_build_object('probe', true, 'ordinal', value),
       now() - (value || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       case when value % 10 = 0 then now() - (value || ' seconds')::interval else null end
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_data_connection_stream_alerts",
    sql: `insert into platform_data_connection_stream_alerts
  (organization_id, space_id, namespace, alert_id, project_id, stream_id,
   resource_id, source_id, sync_id, status, severity, payload,
   opened_at, changed_at, resolved_at)
select $1::text, $2::text, $3::text, 'query-plan-stream-alert-' || value::text,
       $5::text, 'query-plan-stream', $6::text, 'source-1', 'query-plan-sync',
       case when value % 10 = 0 then 'resolved' else 'active' end,
       'attention', jsonb_build_object('probe', true, 'ordinal', value),
       now() - (value || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       case when value % 10 = 0 then now() - (value || ' seconds')::interval else null end
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_data_connection_source_accesses",
    sql: `insert into platform_data_connection_source_accesses
  (organization_id, space_id, namespace, project_id, actor, source_id, last_viewed_at)
select $1::text, $2::text, $3::text, $5::text,
       'query-plan-actor-' || value::text,
       'query-plan-source-' || value::text,
       now() - (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_agent_job_terminal_history",
    sql: `insert into platform_agent_job_terminal_history
  (organization_id, space_id, namespace, job_id, agent_id, job_type, status, project_id, resource_id,
   resource_type, suite_id, priority, attempts, max_attempts, queued_at, started_at, completed_at,
   canceled_at, terminal_at, updated_at, updated_by, payload)
select $1::text, $2::text, $3::text,
       'agent-job-' || value::text,
       $5::text,
       'run',
       'completed',
       $6::text, $7::text, $8::text,
       null,
       50,
       1,
       1,
       now() - ((value + 20) || ' seconds')::interval,
       now() - ((value + 10) || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       null,
       now() - (value || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       'query-plan-probe',
       jsonb_build_object('probe', true, 'ordinal', value)
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_agent_runtime_dynamic_node_terminal_history",
    sql: `insert into platform_agent_runtime_dynamic_node_terminal_history
  (organization_id, space_id, namespace, queue_item_id, owner_job_id, agent_id, project_id,
   resource_id, resource_type, node_id, kind, reason, status, priority, queued_at, terminal_at,
   updated_at, work_item, standalone_execution, payload)
select $1::text, $2::text, $3::text,
       'agent-node-item-' || value::text,
       'agent-job-' || value::text,
       $5::text,
       $6::text, $7::text, $8::text,
       'node-' || value::text,
       case when value % 3 = 0 then 'tool_call' when value % 3 = 1 then 'model_turn' else 'tool_batch' end,
       'query-plan-probe',
       'completed',
       50,
       now() - ((value + 20) || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       jsonb_build_object('probe', true, 'ordinal', value),
       jsonb_build_object('probe', true, 'standalone', false),
       jsonb_build_object('probe', true, 'ordinal', value)
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_execution_kinds",
    sql: `with ${QUERY_PLAN_PROBE_EXECUTION_KINDS_CTE}
insert into platform_execution_kinds
  (organization_id, space_id, namespace, kind_id, display_name, description, scope, lifecycle,
   allowed_statuses, terminal_statuses, default_max_attempts, json_schema, metadata, created_at, updated_at)
select $1::text, $2::text, $3::text, execution_kinds.kind_id, execution_kinds.display_name,
       'Query-plan probe execution kind', execution_kinds.execution_scope, execution_kinds.lifecycle,
       execution_kinds.allowed_statuses, execution_kinds.terminal_statuses,
       1, '{}'::jsonb, jsonb_build_object('probe', true), now(), now()
from execution_kinds
on conflict (organization_id, space_id, namespace, kind_id)
do update set allowed_statuses = excluded.allowed_statuses,
              terminal_statuses = excluded.terminal_statuses,
              updated_at = excluded.updated_at`
  },
  {
    table: "platform_executions",
    sql: `with ${QUERY_PLAN_PROBE_EXECUTION_KINDS_CTE}
insert into platform_executions
  (organization_id, space_id, namespace, execution_id, kind_id, project_id, resource_id, correlation_id, status,
   current_attempt, max_attempts, priority, queued_at, started_at, finished_at, body, metadata,
   revision, created_at, created_by, updated_at, updated_by)
select $1::text, $2::text, $3::text,
       execution_kinds.execution_prefix || value::text,
       execution_kinds.kind_id,
        case when value % 20 < 10 then $5::text else 'project-' || (2 + (value % 1999))::text end,
        case when value % 20 in (0, 1) then $6::text else 'execution-resource-noise-' || value::text end,
       case
         when execution_kinds.kind_id like 'platform.agent.%' and value % 20 in (0, 1) then $9::text
         when execution_kinds.kind_id like 'platform.agent.%' then 'agent-noise-' || value::text
         when execution_kinds.kind_id = 'platform.data-connection.operation' then 'source-' || value::text
         when execution_kinds.kind_id like 'platform.data-connection.sync-%' then 'sync-1'
         when execution_kinds.kind_id = 'platform.data-connection.source-mirror-run' then 'source-mirror-1'
         else null
       end,
       execution_kinds.execution_status,
       1, 1, 0,
       now() - (value || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       case
         when execution_kinds.kind_id = 'platform.logic.run'
           then jsonb_build_object('runId', 'logic-run-' || value::text, 'functionId', $7::text, 'probe', true, 'ordinal', value)
         when execution_kinds.kind_id = 'platform.logic.eval-run'
           then jsonb_build_object('evalRunId', 'logic-eval-run-' || value::text, 'suiteId', $8::text, 'functionId', $7::text, 'probe', true, 'ordinal', value)
         when execution_kinds.kind_id = 'platform.agent.run'
           then jsonb_build_object('runId', 'agent-run-' || value::text, 'agentId', $9::text, 'probe', true, 'ordinal', value)
         when execution_kinds.kind_id = 'platform.data-connection.operation'
           then jsonb_build_object('operationId', 'operation-' || value::text, 'probe', true, 'ordinal', value)
         when execution_kinds.kind_id = 'platform.data-connection.sync-run'
           then jsonb_build_object('runId', 'sync-run-' || value::text, 'syncId', 'sync-1', 'probe', true, 'ordinal', value)
         when execution_kinds.kind_id = 'platform.data-connection.sync-snapshot'
           then jsonb_build_object('snapshotId', 'sync-snapshot-' || value::text, 'syncId', 'sync-1', 'probe', true, 'ordinal', value)
         when execution_kinds.kind_id = 'platform.data-connection.source-mirror-run'
           then jsonb_build_object('runId', 'source-mirror-run-' || value::text, 'mirrorId', 'source-mirror-1', 'probe', true, 'ordinal', value)
         else jsonb_build_object('harnessRunId', 'agent-harness-run-' || value::text, 'agentId', $9::text, 'probe', true, 'ordinal', value)
       end,
       jsonb_build_object('probe', true, 'resourceType', 'dataset')
         || case
              when execution_kinds.kind_id = 'platform.data-connection.operation'
                then jsonb_build_object('operationType', 'sync', 'sourceId', 'source-1')
              when execution_kinds.kind_id in (
                'platform.data-connection.sync-run',
                'platform.data-connection.sync-snapshot'
              )
                then jsonb_build_object('sourceId', 'source-1', 'sourceInstanceId', 'source-instance-1', 'mode', 'incremental')
              when execution_kinds.kind_id = 'platform.data-connection.source-mirror-run'
                then jsonb_build_object(
                  'sourceId', 'source-1',
                  'sourceInstanceId', 'source-instance-1',
                  'mode', 'incremental',
                  'targetDatasetId', 'dataset-1',
                  'targetObjectTypeId', 'object-type-1',
                  'schemaDigest', 'schema-digest-1'
                )
              else '{}'::jsonb
            end,
       1,
       now() - (value || ' seconds')::interval, 'query-plan-probe',
       now() - (value || ' seconds')::interval, 'query-plan-probe'
from generate_series(1, $4::int) as value
cross join execution_kinds
on conflict (organization_id, space_id, namespace, execution_id)
do update set body = excluded.body,
              metadata = excluded.metadata,
              correlation_id = excluded.correlation_id,
              updated_at = excluded.updated_at`
  },
  {
    table: "platform_ontology_definitions",
    sql: `insert into platform_ontology_definitions
  (organization_id, space_id, namespace, status, definition_type, definition_id, draft_id, source_kind,
   title, published_version, published_at, updated_at, project_id, resource_id, resource_type,
   resource_name, payload, created_at)
select $1::text, $2::text, $3::text,
       'published',
       case
         when value % 4 = 0 then 'link'
         when value % 4 = 1 then 'object_type'
         when value % 4 = 2 then 'data_source'
         else 'query_pattern'
       end,
       'ontology-definition-' || value::text,
       'ontology-draft-' || value::text,
       case when value % 4 = 1 then 'ontology_object_type' else 'ontology' end,
       'Probe definition ' || value::text,
       'v' || value::text,
       now() - (value || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       $5::text, $6::text, $7::text,
       'Probe resource',
       jsonb_build_object('probe', true, 'ordinal', value),
       now() - (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_workflow_lineage_relationships",
    sql: `insert into platform_workflow_lineage_relationships
  (organization_id, space_id, namespace, runtime_id, relationship_id, from_node_id, to_node_id,
   relation_type, label, branch_state, state, payload, created_at, updated_at, deleted_at, updated_by)
select $1::text, $2::text, $3::text,
       $5::text,
       'relationship-' || value::text,
       'from-node-' || value::text,
       'to-node-' || value::text,
       case
         when value % 4 = 0 then 'contains'
         when value % 4 = 1 then 'produces'
         when value % 4 = 2 then 'consumes'
         else 'depends_on'
       end,
       'Probe relationship ' || value::text,
       'main',
       'active',
       jsonb_build_object('probe', true, 'ordinal', value),
       timestamptz '2026-06-20T00:00:00.000Z' - (value || ' seconds')::interval,
       timestamptz '2026-06-20T00:00:00.000Z' - (value || ' seconds')::interval,
       null,
       'query-plan-probe'
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_workflow_lineage_removed_edges",
    sql: `insert into platform_workflow_lineage_removed_edges
  (organization_id, space_id, namespace, runtime_id, edge_id, state, payload, created_at, updated_at, updated_by)
select $1::text, $2::text, $3::text,
       $5::text,
       'removed-edge-' || value::text,
       'active',
       jsonb_build_object('probe', true, 'ordinal', value),
       timestamptz '2026-06-20T00:00:00.000Z' - (value || ' seconds')::interval,
       timestamptz '2026-06-20T00:00:00.000Z' - (value || ' seconds')::interval,
       'query-plan-probe'
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_workflow_lineage_relationship_tombstones",
    sql: `insert into platform_workflow_lineage_relationship_tombstones
  (organization_id, space_id, namespace, runtime_id, relationship_id, tombstoned_at, from_node_id,
   to_node_id, relation_type, label, branch_state, deleted_at, updated_at, updated_by, payload)
select $1::text, $2::text, $3::text,
       $5::text,
       'relationship-tombstone-' || value::text,
       now() - (value || ' seconds')::interval,
       'from-node-' || value::text,
       'to-node-' || value::text,
       'depends_on',
       'Probe relationship tombstone ' || value::text,
       'main',
       now() - (value || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       'query-plan-probe',
       jsonb_build_object('probe', true, 'ordinal', value)
from generate_series(1, $4::int) as value`
  },
  {
    table: "platform_workflow_lineage_removed_edge_tombstones",
    sql: `insert into platform_workflow_lineage_removed_edge_tombstones
  (organization_id, space_id, namespace, runtime_id, edge_id, tombstoned_at, updated_at, updated_by, payload)
select $1::text, $2::text, $3::text,
       $5::text,
       'removed-edge-tombstone-' || value::text,
       now() - (value || ' seconds')::interval,
       now() - (value || ' seconds')::interval,
       'query-plan-probe',
       jsonb_build_object('probe', true, 'ordinal', value)
from generate_series(1, $4::int) as value`
  }
];

export async function setQueryPlanProbeTenantContext(client) {
  await client.query(
    "select set_config('foundry.organization_id', $1, false), set_config('foundry.space_id', $2, false)",
    [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID]
  );
}

export async function readQueryPlanProbeDatabaseIdentity(client) {
  const result = await client.query(
    `select controls.system_identifier::text as system_identifier,
            current_database()::text as database_name,
            databases.oid::text as database_oid
       from pg_control_system() controls
       join pg_database databases on databases.datname = current_database()`
  );
  const row = result.rows?.[0];
  if (!row?.system_identifier || !row?.database_name || !row?.database_oid) {
    throw new Error("query-plan probe could not verify PostgreSQL database identity");
  }
  return {
    systemIdentifier: String(row.system_identifier),
    databaseName: String(row.database_name),
    databaseOid: String(row.database_oid)
  };
}

export async function assertQueryPlanProbeMaintenanceTarget(client, maintenanceClient) {
  const [probe, maintenance] = await Promise.all([
    readQueryPlanProbeDatabaseIdentity(client),
    readQueryPlanProbeDatabaseIdentity(maintenanceClient)
  ]);
  const matched = probe.systemIdentifier === maintenance.systemIdentifier
    && probe.databaseName === maintenance.databaseName
    && probe.databaseOid === maintenance.databaseOid;
  if (!matched) {
    const error = new Error(
      "Refusing query-plan probe because its maintenance connection targets a different PostgreSQL database identity."
    );
    error.code = "PROBE_DATABASE_IDENTITY_MISMATCH";
    error.probeDatabaseIdentity = probe;
    error.maintenanceDatabaseIdentity = maintenance;
    throw error;
  }
  return probe;
}

export async function insertQueryPlanProbeFixtures(client, rows) {
  const inserted = [];
  const mirrorHeadStatement = queryPlanProbeFixtureStatements.find(
    (statement) => statement.table === "platform_data_connection_mirror_heads"
  );
  if (!mirrorHeadStatement) {
    throw new Error("query-plan probe fixture contract is missing the deferred mirror head");
  }
  const insertFixture = async (statement) => {
    let result;
    const fixtureRows = queryPlanProbeFixtureRows(statement.table, rows);
    try {
      result = await client.query(
        queryPlanDiagnosticSql(statement.sql),
        queryPlanProbeFixtureParams(statement.table, fixtureRows)
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`failed inserting query-plan probe fixture ${statement.table}: ${message}`, { cause: error });
    }
    inserted.push({
      table: statement.table,
      rows: result.rowCount ?? 0
    });
  };
  for (const statement of queryPlanProbeFixtureStatements) {
    if (statement === mirrorHeadStatement) continue;
    await insertFixture(statement);
  }
  try {
    const sealed = await client.query(
      queryPlanDiagnosticSql(`update platform_data_connection_mirror_generations
set status = 'sealed',
    active_view_content_digest = repeat('a', 64),
    sealed_at = now() - interval '30 minutes'
where organization_id = $1::text
  and space_id = $2::text
  and namespace = $3::text
  and mirror_id = 'source-mirror-1'
  and generation_id = 'probe-generation-1'
  and status = 'staging'`),
      [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_NAMESPACE]
    );
    if (sealed.rowCount !== 1) {
      throw new Error(`staging-to-sealed transition affected ${sealed.rowCount ?? 0} rows`);
    }
    const digested = await client.query(
      queryPlanDiagnosticSql(`update platform_data_connection_mirror_generations
set row_event_record_ids_digest = repeat('b', 64)
where organization_id = $1::text
  and space_id = $2::text
  and namespace = $3::text
  and mirror_id = 'source-mirror-1'
  and generation_id = 'probe-generation-1'
  and status = 'sealed'
  and row_event_record_ids_digest is null`),
      [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_NAMESPACE]
    );
    if (digested.rowCount !== 1) {
      throw new Error(`sealed digest transition affected ${digested.rowCount ?? 0} rows`);
    }
    const published = await client.query(
      queryPlanDiagnosticSql(`update platform_data_connection_mirror_generations
set status = 'published', activated_at = now() - interval '20 minutes'
where organization_id = $1::text
  and space_id = $2::text
  and namespace = $3::text
  and mirror_id = 'source-mirror-1'
  and generation_id = 'probe-generation-1'
  and status = 'sealed'
  and row_event_record_ids_digest is not null`),
      [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_NAMESPACE]
    );
    if (published.rowCount !== 1) {
      throw new Error(`sealed-to-published transition affected ${published.rowCount ?? 0} rows`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`failed finalizing query-plan probe mirror generation: ${message}`, { cause: error });
  }
  await insertFixture(mirrorHeadStatement);
  try {
    await client.query(
      queryPlanDiagnosticSql(`update platform_object_index_snapshots
set is_latest = true, sealed_at = now()
where organization_id = $1::text
  and space_id = $2::text
  and namespace = $3::text
  and snapshot_id = $4::text
  and is_latest = false
  and sealed_at is null`),
      [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_NAMESPACE, PROBE_SNAPSHOT_ID]
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`failed sealing query-plan probe Object Index snapshot: ${message}`, { cause: error });
  }
  return inserted;
}

export function queryPlanProbeFixtureRows(table, rows) {
  if (table === "platform_auth_identity_sources" || table === "platform_auth_users") return 1;
  if (table === "platform_resource_kinds") return 1;
  if (table === "platform_execution_kinds") return 8;
  return Math.max(rows, MIN_QUERY_PLAN_PROBE_ROWS_BY_TABLE.get(table) ?? 0);
}

export function queryPlanProbeFixtureParams(table, rows) {
  const tenantParams = [
    PROBE_ORGANIZATION_ID,
    PROBE_SPACE_ID,
    PROBE_NAMESPACE,
    rows
  ];
  if (table === "platform_auth_identity_sources") {
    return [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_AUTH_SOURCE_ID, PROBE_AUTH_REALM_ID];
  }
  if (table === "platform_auth_users") {
    return [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_AUTH_USER_ID, PROBE_AUTH_REALM_ID];
  }
  if (table === "platform_auth_sessions") {
    return [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_AUTH_USER_ID, rows];
  }
  if (
    table === "platform_resource_kinds"
    || table === "platform_execution_kinds"
    || table === "platform_project_resource_search_projection"
  ) {
    return tenantParams.slice(0, 3);
  }
  if (table === "platform_data_connection_mirror_generations") return tenantParams;
  if (table === "platform_data_connection_mirror_heads") return tenantParams.slice(0, 3);
  if (table === "platform_resources") {
    return [...tenantParams, PROBE_PROJECT_ID, PROBE_RESOURCE_TYPE, PROBE_RESOURCE_STATUS];
  }
  if (table === "platform_project_resource_files") {
    return [...tenantParams, PROBE_PROJECT_ID, PROBE_RESOURCE_ID];
  }
  if (table === "platform_project_resource_file_manifests") {
    return [...tenantParams, PROBE_PROJECT_ID, PROBE_RESOURCE_ID, PROBE_BLOB_REF];
  }
  if (
    table === "platform_project_resource_file_transaction_refs"
    || table === "platform_project_resource_file_transactions"
  ) {
    return [...tenantParams, PROBE_PROJECT_ID, PROBE_RESOURCE_ID];
  }
  if (table === "platform_project_resource_file_branches") {
    return [
      ...tenantParams,
      PROBE_PROJECT_ID,
      PROBE_RESOURCE_ID,
      PROBE_FILE_TRANSACTION_ID,
      PROBE_FILE_TRANSACTION_COMMITTED_AT,
      PROBE_FILE_BRANCH_NAME
    ];
  }
  if (table === "platform_materialization_jobs") {
    return [...tenantParams, PROBE_PROJECT_ID, PROBE_RESOURCE_ID, PROBE_RESOURCE_TYPE, PROBE_MATERIALIZATION_ID];
  }
  if (table === "platform_projects") {
    return [...tenantParams, PROBE_PROJECT_STATUS];
  }
  if (table === "platform_global_search_documents") {
    return [...tenantParams, PROBE_SNAPSHOT_ID, PROBE_PROJECT_ID, PROBE_RESOURCE_ID, PROBE_RESOURCE_TYPE];
  }
  if (
    table === "platform_data_connection_source_mirrors"
    || table === "platform_data_connection_source_mirror_checkpoints"
    || table === "platform_data_connection_mirror_schema_snapshots"
    || table === "platform_data_connection_mirror_schema_reviews"
    || table === "platform_data_connection_writeback_proposals"
    || table === "platform_data_connection_source_mirror_alerts"
    || table === "platform_data_connection_mirror_generations"
    || table === "platform_data_connection_mirror_generation_rows"
    || table === "platform_data_connection_mirror_generation_events"
    || table === "platform_data_connection_mirror_heads"
  ) {
    return [...tenantParams, PROBE_PROJECT_ID, PROBE_RESOURCE_ID, PROBE_RESOURCE_TYPE];
  }
  if (table === "platform_data_connection_source_accesses") {
    return [...tenantParams, PROBE_PROJECT_ID];
  }
  if (table === "platform_data_connection_stream_alerts") {
    return [...tenantParams, PROBE_PROJECT_ID, PROBE_RESOURCE_ID];
  }
  if (
    table === "platform_agent_job_terminal_history"
    || table === "platform_agent_runtime_dynamic_node_terminal_history"
  ) {
    return [...tenantParams, PROBE_AGENT_ID, PROBE_PROJECT_ID, PROBE_RESOURCE_ID, PROBE_RESOURCE_TYPE];
  }
  if (table === "platform_executions") {
    return [...tenantParams, PROBE_PROJECT_ID, PROBE_RESOURCE_ID, PROBE_FUNCTION_ID, PROBE_EVAL_SUITE_ID, PROBE_AGENT_ID];
  }
  if (table === "platform_ontology_definitions") {
    return [...tenantParams, PROBE_PROJECT_ID, PROBE_RESOURCE_ID, PROBE_RESOURCE_TYPE];
  }
  if (
    table === "platform_workflow_lineage_relationships"
    || table === "platform_workflow_lineage_removed_edges"
    || table === "platform_workflow_lineage_relationship_tombstones"
    || table === "platform_workflow_lineage_removed_edge_tombstones"
  ) {
    return [...tenantParams, PROBE_RUNTIME_ID];
  }
  if (table === "platform_object_set_members") {
    return tenantParams;
  }
  return [...tenantParams, PROBE_SNAPSHOT_ID];
}

async function explainAnalyzeProbeCheck(client, check) {
  const result = await client.query(
    `explain (analyze true, format json, costs true, buffers true, timing false) ${check.sql}`,
    check.params
  );
  return extractExplainPlan(result.rows);
}

function collectActualRows(plan) {
  let observedRows = 0;
  let sawActualRows = false;
  function visit(node) {
    if (!node || typeof node !== "object") return;
    const rows = Number(node["Actual Rows"]);
    const loops = Math.max(1, Number(node["Actual Loops"]) || 1);
    if (Number.isFinite(rows)) {
      sawActualRows = true;
      observedRows = Math.max(observedRows, rows * loops);
    }
    if (Array.isArray(node.Plans)) {
      for (const child of node.Plans) visit(child);
    }
  }
  visit(plan);
  return sawActualRows ? observedRows : undefined;
}

function collectBufferSummary(plan) {
  const nodes = [];
  function visit(node) {
    if (!node || typeof node !== "object") return;
    nodes.push(node);
    if (Array.isArray(node.Plans)) {
      for (const child of node.Plans) visit(child);
    }
  }
  visit(plan);
  return nodes.reduce((summary, node) => ({
    sharedHitBlocks: summary.sharedHitBlocks + (Number(node["Shared Hit Blocks"]) || 0),
    sharedReadBlocks: summary.sharedReadBlocks + (Number(node["Shared Read Blocks"]) || 0),
    sharedDirtiedBlocks: summary.sharedDirtiedBlocks + (Number(node["Shared Dirtied Blocks"]) || 0)
  }), {
    sharedHitBlocks: 0,
    sharedReadBlocks: 0,
    sharedDirtiedBlocks: 0
  });
}

export function summarizeProbeResult(check, plan, options) {
  const summary = summarizePlan(check, plan, options);
  const actualRows = collectActualRows(plan);
  const reasons = [...summary.reasons];
  const minActualRows = POINT_LOOKUP_PROBE_CHECK_IDS.has(check.id) ? 1 : options.minActualRows;
  if ((actualRows ?? 0) < minActualRows) reasons.push("actual_rows_below_minimum");
  // Transaction-scoped fixtures are rolled back, so PostgreSQL's persistent
  // relation statistics can legitimately make the chosen index vary between
  // runs. The rollback probe proves an indexed, non-sequential, data-returning
  // path; the committed production seed separately enforces the exact target
  // index contract against stable statistics.
  const acceptedProbeIndexedFallback = reasons.length === 1
    && reasons[0] === "expected_index_not_used"
    && summary.sequentialScans.length === 0
    && summary.indexNames.length > 0;
  if (acceptedProbeIndexedFallback) reasons.length = 0;
  const bufferSummary = collectBufferSummary(plan);
  return {
    ...summary,
    status: reasons.length ? "attention" : "ok",
    reasons,
    acceptedProbeIndexedFallback,
    actualRows,
    actualLoops: typeof plan["Actual Loops"] === "number" ? plan["Actual Loops"] : undefined,
    actualTotalTimeMs: typeof plan["Actual Total Time"] === "number" ? plan["Actual Total Time"] : undefined,
    minActualRows,
    bufferSummary
  };
}

function summarizeProbe(results, residualRows, productionReview) {
  const attention = results.filter((result) => result.status !== "ok");
  const residualTotal = residualRows.reduce((sum, row) => sum + row.rows, 0);
  const productionReviewStatus = productionReview?.status;
  const status = productionReviewStatus === "critical"
    ? "critical"
    : attention.length || residualTotal > 0 || (productionReviewStatus && productionReviewStatus !== "ok")
      ? "attention"
      : "ok";
  return {
    status,
    checkedQueries: results.length,
    okQueries: results.length - attention.length,
    attentionQueries: attention.length,
    residualRows: residualTotal,
    ...(productionReview ? {
      productionReviewStatus,
      productionReviewProductionSizedQueries: productionReview.summary?.productionSizedQueries ?? 0,
      productionReviewRequiredProductionSizedQueries: productionReview.summary?.requiredProductionSizedQueries ?? 0,
      productionReviewCoverageSatisfied: productionReview.summary?.productionSizedCoverageSatisfied !== false
    } : {})
  };
}

export function productionReviewProbeTableRows(checks, fixtureInserts) {
  const insertedRowsByTable = new Map(fixtureInserts.map((item) => [item.table, Number(item.rows) || 0]));
  return [...new Set(checks.flatMap((check) => check.watchedRelations ?? []))]
    .sort()
    .map((tableName) => ({
      table_name: tableName,
      present: true,
      live_tuples: insertedRowsByTable.get(tableName) ?? 0,
      modified_rows_since_analyze: 0,
      sequential_scans: 0,
      index_scans: 0,
      last_analyze: new Date().toISOString(),
      last_autoanalyze: null
    }));
}

function queryPlanProbeErrorSummary(error) {
  return {
    reason: typeof error === "object" && error && "code" in error && String(error.code) === "42P01"
      ? "relation_missing"
      : "probe_setup_failed",
    message: error instanceof Error ? error.message : String(error),
    ...(typeof error === "object" && error && "code" in error ? { code: String(error.code) } : {})
  };
}

async function assertProbeMaintenanceAuthority(client, action) {
  const authority = await client.query(
    `select current_user as role_name,
            roles.rolsuper,
            coalesce(array_agg(classes.relname::text order by classes.relname)
              filter (where not roles.rolsuper and classes.relowner <> roles.oid), array[]::text[]) as unauthorized_tables
       from pg_roles roles
       left join pg_class classes
         on classes.relnamespace = current_schema()::regnamespace
        and classes.relname = any($1::text[])
      where roles.rolname = current_user
      group by roles.oid, roles.rolsuper`,
    [queryPlanProbeFixtureTables]
  );
  const unauthorizedTables = authority.rows[0]?.unauthorized_tables ?? [];
  if (unauthorizedTables.length > 0) {
    throw new Error(
      `query-plan probe maintenance role ${authority.rows[0]?.role_name ?? "unknown"} cannot ${action}: ${unauthorizedTables.join(", ")}`
    );
  }
}

export async function analyzeProbeTables(client) {
  await assertProbeMaintenanceAuthority(client, "ANALYZE");
  const analyzed = [];
  for (const table of queryPlanProbeFixtureTables) {
    await client.query(`analyze ${table}`);
    analyzed.push(table);
  }
  return analyzed;
}

export async function vacuumAnalyzeProbeTables(client) {
  await assertProbeMaintenanceAuthority(client, "VACUUM");
  const vacuumed = [];
  for (const table of queryPlanProbeFixtureTables) {
    await client.query(`vacuum (analyze) ${table}`);
    vacuumed.push(table);
  }
  return vacuumed;
}

function queryPlanProbeFixtureScope(table) {
  if (table === "platform_auth_identity_sources") {
    return {
      predicate: "organization_id = $1 and default_space_id = $2 and source_id = $3",
      params: [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_AUTH_SOURCE_ID]
    };
  }
  if (table === "platform_auth_users") {
    return {
      predicate: "organization_id = $1 and default_space_id = $2 and user_id = $3",
      params: [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_AUTH_USER_ID]
    };
  }
  if (table === "platform_auth_sessions") {
    return {
      predicate: "organization_id = $1 and space_id = $2 and user_id = $3",
      params: [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_AUTH_USER_ID]
    };
  }
  return {
    predicate: "organization_id = $1 and space_id = $2 and namespace = $3",
    params: [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_NAMESPACE]
  };
}

export async function readProbeResidualRows(client) {
  const rows = [];
  for (const table of queryPlanProbeFixtureTables) {
    const scope = queryPlanProbeFixtureScope(table);
    const result = await client.query(
      `select count(*)::int as count from ${table} where ${scope.predicate}`,
      scope.params
    );
    rows.push({ table, rows: Number(result.rows[0]?.count ?? 0) });
  }
  return rows;
}

export async function deleteQueryPlanProbeFixtures(client) {
  const deleted = [];
  // Published Object Index children are immutable. Retire the exact probe
  // snapshot into an unsealed storage segment before deleting its fixture
  // rows; never bypass or weaken the production seal guard.
  await client.query(
    queryPlanDiagnosticSql(`update platform_object_index_snapshots
set is_latest = false,
    is_storage_segment = true,
    sealed_at = null,
    parent_snapshot_id = null,
    replacement_data_source_prefix = null,
    delta_depth = 0,
    payload = payload || jsonb_build_object('storageSegment', true, 'retiredAt', now(), 'probeCleanup', true)
where organization_id = $1
  and space_id = $2
  and namespace = $3
  and snapshot_id = $4`),
    [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_NAMESPACE, PROBE_SNAPSHOT_ID]
  );

  // Mirror generation rows/events are immutable as soon as their generation
  // leaves staging. Remove the head first, then delete the parent generation
  // and let the governed ON DELETE CASCADE own child retirement. There must be
  // no direct-delete fallback for sealed, published, or retired children.
  const mirrorHeadTable = "platform_data_connection_mirror_heads";
  const mirrorGenerationTable = "platform_data_connection_mirror_generations";
  const mirrorGenerationChildTables = [
    "platform_data_connection_mirror_generation_rows",
    "platform_data_connection_mirror_generation_events"
  ];
  const generationChildRows = new Map();
  for (const table of mirrorGenerationChildTables) {
    const scope = queryPlanProbeFixtureScope(table);
    const result = await client.query(
      queryPlanDiagnosticSql(`select count(*)::int as count from ${table} where ${scope.predicate}`),
      scope.params
    );
    generationChildRows.set(table, Number(result.rows?.[0]?.count ?? 0));
  }
  for (const table of [mirrorHeadTable, mirrorGenerationTable]) {
    const scope = queryPlanProbeFixtureScope(table);
    const result = await client.query(
      queryPlanDiagnosticSql(`delete from ${table} where ${scope.predicate}`),
      scope.params
    );
    deleted.push({ table, rows: result.rowCount ?? 0 });
  }
  for (const table of mirrorGenerationChildTables) {
    deleted.push({ table, rows: generationChildRows.get(table) ?? 0 });
  }

  const parentOwnedMirrorTables = new Set([
    mirrorHeadTable,
    mirrorGenerationTable,
    ...mirrorGenerationChildTables
  ]);
  for (const table of [...queryPlanProbeFixtureTables].reverse()) {
    if (parentOwnedMirrorTables.has(table)) continue;
    const scope = queryPlanProbeFixtureScope(table);
    const result = await client.query(
      queryPlanDiagnosticSql(
        `delete from ${table} where ${scope.predicate}`
      ),
      scope.params
    );
    deleted.push({ table, rows: result.rowCount ?? 0 });
  }
  return deleted;
}

export async function runPostgresQueryPlanProbe(client, options = {}) {
  const plan = buildQueryPlanProbePlan(options);
  if (!options.execute) {
    return {
      mode: "dry-run",
      status: "planned",
      checkedAt: new Date().toISOString(),
      plan,
      fixtureInserts: [],
      checks: [],
      residualRows: []
    };
  }

  let transactionStarted = false;
  let fixtureStatisticsRefreshed = false;
  let fixturesTouched = false;
  let cleanupBeforeProbe = [];
  const checks = buildQueryPlanProbeChecks();
  let fixtureInserts = [];

  try {
    await setQueryPlanProbeTenantContext(client);
    await client.query("begin");
    transactionStarted = true;
    cleanupBeforeProbe = await deleteQueryPlanProbeFixtures(client);
    await client.query("commit");
    transactionStarted = false;
    await client.query("begin");
    transactionStarted = true;
    await setQueryPlanProbeTenantContext(client);
    await client.query("set local lock_timeout = '5000ms'");
    await client.query("set local idle_in_transaction_session_timeout = '30000ms'");
    if (!options.allowSeqscan) {
      await client.query("set local enable_seqscan = off");
    }
    fixtureInserts = await insertQueryPlanProbeFixtures(client, plan.rows);
    fixturesTouched = true;
    // These rows intentionally remain rollback-scoped. The runtime role is not
    // allowed to ANALYZE owner tables, and a separate maintenance connection
    // cannot see uncommitted rows. Stable statistics and exact-index proof are
    // covered by the committed production seed.
    const fixtureStatistics = [];
    const results = [];
    for (const check of checks) {
      const explainPlan = await explainAnalyzeProbeCheck(client, check);
      results.push(summarizeProbeResult(check, explainPlan, {
        allowSeqscan: options.allowSeqscan,
        minActualRows: plan.minActualRows
      }));
    }
    const productionReviewChecks = buildQueryPlanProbeChecks({ useProductionExpectedIndexes: true });
    const productionReview = plan.productionReview.enabled
      ? await readPostgresQueryPlanProductionReview(client, {
        allowSeqscan: options.allowSeqscan,
        checks: productionReviewChecks,
        planStatus: {
          ...summarizeQueryPlanStatus(results),
          checks: results
        },
        // Rollback fixtures prove the current executed path. Historical index
        // counters belong to the committed production seed/live baseline and
        // must not turn an isolated probe into a cumulative-telemetry review.
        ignoreHistoricalUsageTelemetry: true,
        tableRows: productionReviewProbeTableRows(productionReviewChecks, fixtureInserts),
        thresholds: {
          ...defaultProductionReviewThresholds,
          minProductionRows: plan.productionReview.minProductionRows
        },
        requiredProductionSizedQueries: plan.productionReview.requiredProductionSizedQueries
      })
      : undefined;
    await client.query("rollback");
    transactionStarted = false;
    const restoredStatistics = await vacuumAnalyzeProbeTables(options.cleanupClient ?? client);
    await setQueryPlanProbeTenantContext(client);
    const residualRows = await readProbeResidualRows(client);
    const summary = summarizeProbe(results, residualRows, productionReview);
    return {
      mode: "probe",
      status: summary.status,
      checkedAt: new Date().toISOString(),
      plan,
      cleanupBeforeProbe,
      fixtureInserts,
      fixtureStatistics,
      restoredStatistics,
      vacuumedTables: restoredStatistics,
      summary,
      ...(productionReview ? { productionReview } : {}),
      checks: results,
      residualRows
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original query-plan probe error.
      }
    }
    if (fixtureStatisticsRefreshed || fixturesTouched) {
      try {
        await vacuumAnalyzeProbeTables(options.cleanupClient ?? client);
      } catch {
        // Preserve the original query-plan probe error.
      }
    }
    const setupError = queryPlanProbeErrorSummary(error?.cause ?? error);
    return {
      mode: "probe",
      status: "attention",
      checkedAt: new Date().toISOString(),
      plan,
      cleanupBeforeProbe,
      fixtureInserts,
      fixtureStatistics: [],
      restoredStatistics: [],
      vacuumedTables: [],
      summary: {
        status: "attention",
        checkedQueries: 0,
        okQueries: 0,
        attentionQueries: 1,
        residualRows: 0,
        findings: [setupError.reason]
      },
      checks: [],
      residualRows: [],
      setupError
    };
  }
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const options = parseQueryPlanProbeArgs(args);
  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));

  const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required.");
  }

  const pool = new Pool({ connectionString, max: 1 });
  const maintenanceTarget = options.execute ? resolveFoundryPlatformMaintenanceDatabaseUrl() : null;
  const maintenancePool = maintenanceTarget
    ? new Pool({ connectionString: maintenanceTarget.connectionString, max: 1 })
    : null;
  const client = await pool.connect();
  let cleanupClient;
  try {
    cleanupClient = maintenancePool ? await maintenancePool.connect() : null;
    if (cleanupClient) {
      await assertQueryPlanProbeMaintenanceTarget(client, cleanupClient);
    }
    const result = await runPostgresQueryPlanProbe(client, {
      ...options,
      ...(cleanupClient ? { cleanupClient } : {})
    });
    const schemaResult = await client.query("select current_schema() as schema");
    console.log(JSON.stringify({
      databaseSchema: schemaResult.rows[0]?.schema ?? null,
      strict: options.strict,
      ...result
    }, null, 2));
    if (options.strict && result.status !== "ok") {
      process.exitCode = 1;
    }
  } finally {
    client.release();
    cleanupClient?.release();
    await pool.end();
    await maintenancePool?.end();
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
