import assert from "node:assert/strict";
import test from "node:test";

import {
  normalizeRetentionFamilyRow,
  retentionFamilyProbeSql,
  retentionWatchFamilies,
  summarizeRetentionFamilies
} from "./check_foundry_platform_db_retention.mjs";

const NOW = new Date("2026-06-19T00:00:00.000Z");

test("retentionWatchFamilies covers high-growth history and projection families", () => {
  const ids = new Set(retentionWatchFamilies.map((family) => family.id));
  for (const id of [
    "tool-results",
    "events-ledger",
    "transaction-ledger",
    "auth-sessions",
    "auth-events",
    "support-admin-contact-requests",
    "project-file-transactions",
    "project-file-manifests",
    "data-connection-mirror-incomplete-generations",
    "data-connection-mirror-retired-generations",
    "data-connection-dataset-kernel-superseded-primitives",
    "data-connection-writeback-terminal-proposals",
    "data-connection-source-mirror-resolved-alerts",
    "data-connection-stream-resolved-alerts",
    "data-connection-stale-source-accesses",
    "agent-terminal-jobs",
    "agent-terminal-dynamic-nodes",
    "execution-attempts",
    "marketplace-installations",
    "resource-kernel-terminal-versions",
    "workflow-lineage-relationships",
    "workflow-lineage-removed-edges"
  ]) {
    assert.ok(ids.has(id), `expected retention family ${id}`);
  }
});

test("Tool Result retention archives raw payloads on the compact event horizon", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "tool-results");
  assert.ok(family);
  assert.equal(family.table, "platform_tool_results");
  assert.equal(family.timeColumn, "created_at");
  assert.equal(family.retentionDays, 90);
  assert.match(family.recommendedAction, /archive exact raw result rows/);
  assert.match(family.recommendedAction, /tool_result\.created/);

  const probe = retentionFamilyProbeSql(family, true);
  assert.match(probe, /from "platform_tool_results" target/);
  assert.match(probe, /target\."created_at" < \$1::timestamptz/);
});

test("Marketplace installation retention keeps active transitions and limits cleanup to terminal history", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "marketplace-installations");
  assert.ok(family);
  assert.equal(family.table, "platform_marketplace_installations");
  assert.equal(family.timeColumn, "installed_at");
  assert.equal(family.retentionDays, 730);
  assert.match(family.predicate, /status in \('failed', 'uninstalled', 'superseded'\)/);
  assert.match(family.predicate, /active_installation\.status in \('installing', 'installed', 'uninstalling'\)/);
  assert.match(family.predicate, /sourceInstallationId/);
  assert.match(family.predicate, /supersededByInstallationId/);

  const probe = retentionFamilyProbeSql(family, true);
  assert.match(probe, /active_installation\.payload #>> '\{transition,sourceInstallationId\}' = target\.installation_id/);
  assert.match(probe, /target\."installed_at" < \$1::timestamptz/);
});

test("Resource Kernel retention keeps the current head and only ages terminal project-resource history", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "resource-kernel-terminal-versions");
  assert.ok(family);
  assert.equal(family.table, "platform_resource_versions");
  assert.equal(family.timeColumn, "changed_at");
  assert.equal(family.retentionDays, 730);
  assert.match(family.predicate, /kind_id = 'platform\.project-resource'/);
  assert.match(family.predicate, /current_resource\.status in \('archived', 'deleted'\)/);
  assert.match(family.predicate, /current_resource\.revision > \{target\}\.revision/);

  const probe = retentionFamilyProbeSql(family, true);
  assert.match(probe, /current_resource\.resource_id = target\.resource_id/);
  assert.match(probe, /current_resource\.revision > target\.revision/);
  assert.match(probe, /target\."changed_at" < \$1::timestamptz/);
});

test("Data Connection Dataset Kernel retention fails closed around the active-view transaction", () => {
  const family = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-dataset-kernel-superseded-primitives"
  );
  assert.ok(family);
  assert.equal(family.table, "platform_dataset_kernel_primitives");
  assert.equal(family.timeColumn, "created_at");
  assert.equal(family.retentionDays, 30);
  assert.match(family.predicate, /payload_source_provider = 'data_connection_mirror'/);
  assert.match(family.predicate, /primitive\.active_view/);
  assert.match(family.predicate, /exists \(/);
  assert.match(family.predicate, /not exists \(/);
  assert.match(family.predicate, /active_view\.payload_transaction_id = \{target\}\.payload_transaction_id/);

  const probe = retentionFamilyProbeSql(family, true);
  assert.match(probe, /active_view\.payload_dataset_id = target\.payload_dataset_id/);
  assert.match(probe, /active_view\.payload_transaction_id = target\.payload_transaction_id/);
});

test("Marketplace Dataset Kernel retention keeps the current proof chain and shortens operational history", () => {
  const primitives = retentionWatchFamilies.find((item) =>
    item.id === "marketplace-dataset-kernel-superseded-primitives"
  );
  const lineage = retentionWatchFamilies.find((item) =>
    item.id === "marketplace-dataset-kernel-superseded-lineage"
  );
  assert.ok(primitives);
  assert.ok(lineage);
  assert.equal(primitives.retentionDays, 1);
  assert.equal(lineage.retentionDays, 1);
  assert.match(primitives.predicate, /payload_source_provider = 'marketplace_installation'/);
  assert.match(primitives.predicate, /active_view\.payload_transaction_id = \{target\}\.payload_transaction_id/);
  assert.match(lineage.predicate, /jsonb_array_elements\(\{target\}\.payload -> 'upstream'\)/);
  assert.match(lineage.predicate, /upstream ->> 'runId' = active_view\.payload_transaction_id/);

  const primitiveProbe = retentionFamilyProbeSql(primitives, true);
  const lineageProbe = retentionFamilyProbeSql(lineage, true);
  assert.match(primitiveProbe, /active_view\.payload_transaction_id = target\.payload_transaction_id/);
  assert.match(lineageProbe, /jsonb_array_elements\(target\.payload -> 'upstream'\)/);
});

test("retired Data Connection physical families cannot return to retention policy", () => {
  assert.equal(retentionWatchFamilies.some((item) => item.area === "data-connection-legacy"), false);
  assert.equal(retentionWatchFamilies.some((item) => item.table.includes("mirrored_dataset_row")), false);
});

test("Data Connection immutable generation retention separates abandoned staging from retired history", () => {
  const incomplete = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-mirror-incomplete-generations"
  );
  const retired = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-mirror-retired-generations"
  );
  assert.ok(incomplete);
  assert.ok(retired);
  assert.equal(incomplete.table, "platform_data_connection_mirror_generations");
  assert.equal(incomplete.timeColumn, "expires_at");
  assert.equal(incomplete.retentionDays, 0);
  assert.match(incomplete.predicate, /status in \('staging', 'sealed', 'aborted'\)/);
  assert.match(incomplete.recommendedAction, /foreign-key cascade/);
  assert.equal(retired.table, "platform_data_connection_mirror_generations");
  assert.equal(retired.timeColumn, "retired_at");
  assert.equal(retired.retentionDays, 30);
  assert.match(retired.predicate, /status = 'retired'/);
  assert.match(retired.predicate, /not exists/);
  assert.match(retired.predicate, /platform_data_connection_mirror_heads/);

  assert.match(retentionFamilyProbeSql(incomplete, true), /target\."expires_at" < \$1::timestamptz/);
  assert.match(retentionFamilyProbeSql(retired, true), /not exists/);
});

test("Data Connection current-state retention excludes active and retryable work", () => {
  const proposals = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-writeback-terminal-proposals"
  );
  const sourceAlerts = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-source-mirror-resolved-alerts"
  );
  const streamAlerts = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-stream-resolved-alerts"
  );
  const sourceAccesses = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-stale-source-accesses"
  );

  assert.ok(proposals);
  assert.equal(proposals.table, "platform_data_connection_writeback_proposals");
  assert.equal(proposals.timeColumn, "updated_at");
  assert.equal(proposals.retentionDays, 2_555);
  assert.equal(proposals.predicate, "status in ('rejected', 'blocked', 'execution_recorded')");
  assert.doesNotMatch(proposals.predicate, /dry_run_ready|approved|execution_failed/);

  for (const family of [sourceAlerts, streamAlerts]) {
    assert.ok(family);
    assert.equal(family.timeColumn, "resolved_at");
    assert.equal(family.retentionDays, 365);
    assert.equal(family.predicate, "status = 'resolved' and resolved_at is not null");
  }

  assert.ok(sourceAccesses);
  assert.equal(sourceAccesses.table, "platform_data_connection_source_accesses");
  assert.equal(sourceAccesses.timeColumn, "last_viewed_at");
  assert.equal(sourceAccesses.retentionDays, 365);

  assert.match(retentionFamilyProbeSql(proposals, true), /status in \('rejected', 'blocked', 'execution_recorded'\)/);
  assert.match(retentionFamilyProbeSql(sourceAlerts, true), /target\."resolved_at" < \$1::timestamptz/);
  assert.match(retentionFamilyProbeSql(sourceAccesses, true), /target\."last_viewed_at" < \$1::timestamptz/);
});

test("support contact retention expires unpurged PII at its explicit expiry timestamp", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "support-admin-contact-requests");
  assert.ok(family);
  assert.equal(family.table, "platform_admin_contact_requests");
  assert.equal(family.timeColumn, "expires_at");
  assert.equal(family.retentionDays, 0);
  assert.equal(family.predicate, "purged_at is null");
});

test("Auth retention watches historical sessions and audit events only", () => {
  const sessionFamily = retentionWatchFamilies.find((item) => item.id === "auth-sessions");
  const eventFamily = retentionWatchFamilies.find((item) => item.id === "auth-events");
  const retainedTables = new Set(retentionWatchFamilies.map((item) => item.table));
  assert.ok(sessionFamily);
  assert.ok(eventFamily);

  assert.equal(sessionFamily.table, "platform_auth_sessions");
  assert.equal(sessionFamily.timeColumn, "expires_at");
  assert.equal(sessionFamily.retentionDays, 90);
  assert.equal(sessionFamily.partitionChildPrefix, "platform_auth_sessions");
  assert.equal(eventFamily.table, "platform_auth_events");
  assert.equal(eventFamily.timeColumn, "created_at");
  assert.equal(eventFamily.retentionDays, 365);
  assert.equal(eventFamily.partitionChildPrefix, "platform_auth_events");
  assert.equal(retainedTables.has("platform_auth_users"), false);
  assert.equal(retainedTables.has("platform_auth_groups"), false);
  assert.equal(retainedTables.has("platform_auth_api_keys"), false);
});

test("retentionFamilyProbeSql uses bounded stale probes and optional exact counts", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "agent-terminal-jobs");
  assert.ok(family);

  const bounded = retentionFamilyProbeSql(family);
  assert.match(bounded, /null::timestamptz as oldest_at/);
  assert.match(bounded, /exists \(/);
  assert.match(bounded, /limit 1/);
  assert.match(bounded, /null::bigint as stale_rows/);
  assert.doesNotMatch(bounded, /min\(target\."terminal_at"\)/);
  assert.doesNotMatch(bounded, /max\(target\."terminal_at"\)/);
  assert.doesNotMatch(bounded, /count\(\*\) filter/);

  const exact = retentionFamilyProbeSql(family, true);
  assert.match(exact, /min\(target\."terminal_at"\)/);
  assert.match(exact, /count\(\*\) filter \(where true and target\."terminal_at" < \$1::timestamptz\)::bigint/);
});

test("Agent retention watches terminal history instead of hot queue tables", () => {
  const jobFamily = retentionWatchFamilies.find((item) => item.id === "agent-terminal-jobs");
  const nodeFamily = retentionWatchFamilies.find((item) => item.id === "agent-terminal-dynamic-nodes");
  assert.ok(jobFamily);
  assert.ok(nodeFamily);

  assert.equal(jobFamily.table, "platform_agent_job_terminal_history");
  assert.equal(jobFamily.timeColumn, "terminal_at");
  assert.equal(jobFamily.partitionChildPrefix, "platform_agent_job_term");
  assert.equal(nodeFamily.table, "platform_agent_runtime_dynamic_node_terminal_history");
  assert.equal(nodeFamily.timeColumn, "terminal_at");
  assert.equal(nodeFamily.partitionChildPrefix, "platform_agent_node_term");
});

test("Workflow Lineage retention watches tombstone history instead of current projections", () => {
  const relationshipFamily = retentionWatchFamilies.find((item) => item.id === "workflow-lineage-relationships");
  const removedEdgeFamily = retentionWatchFamilies.find((item) => item.id === "workflow-lineage-removed-edges");
  assert.ok(relationshipFamily);
  assert.ok(removedEdgeFamily);

  assert.equal(relationshipFamily.table, "platform_workflow_lineage_relationship_tombstones");
  assert.equal(relationshipFamily.timeColumn, "tombstoned_at");
  assert.equal(relationshipFamily.partitionChildPrefix, "platform_wlr_tombstones");
  assert.equal(removedEdgeFamily.table, "platform_workflow_lineage_removed_edge_tombstones");
  assert.equal(removedEdgeFamily.timeColumn, "tombstoned_at");
  assert.equal(removedEdgeFamily.partitionChildPrefix, "platform_wlre_tombstones");
});

test("normalizeRetentionFamilyRow flags missing tables", () => {
  const family = retentionWatchFamilies[0];
  const normalized = normalizeRetentionFamilyRow(
    family,
    { table_name: family.table, present: false },
    {},
    { now: NOW }
  );

  assert.equal(normalized.status, "critical");
  assert.deepEqual(normalized.reasons, ["missing_table"]);
  assert.equal(normalized.present, false);
});

test("normalizeRetentionFamilyRow flags stale rows without exact counting", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "execution-attempts");
  assert.ok(family);
  assert.equal(family.predicate, "{target}.finished_at is not null and {target}.body is not null");
  const normalized = normalizeRetentionFamilyRow(
    family,
    { table_name: family.table, present: true, row_estimate: 42 },
    {
      stale_exists: true,
      oldest_at: "2025-01-01T00:00:00.000Z",
      newest_at: "2026-06-18T00:00:00.000Z"
    },
    { now: NOW }
  );

  assert.equal(normalized.status, "attention");
  assert.deepEqual(normalized.reasons, ["retention_window_exceeded"]);
  assert.equal(normalized.staleExists, true);
  assert.equal("staleRows" in normalized, false);
  assert.equal(normalized.cutoffAt, "2025-12-21T00:00:00.000Z");
});

test("normalizeRetentionFamilyRow reports bounded probe timeouts as attention", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "data-connection-dataset-kernel-superseded-primitives");
  assert.ok(family);
  const normalized = normalizeRetentionFamilyRow(
    family,
    { table_name: family.table, present: true, row_estimate: 449_563 },
    { probe_timed_out: true },
    { now: NOW }
  );

  assert.equal(normalized.status, "attention");
  assert.equal(normalized.probeStatus, "timed_out");
  assert.equal(normalized.staleExists, false);
  assert.deepEqual(normalized.reasons, ["retention_probe_timed_out"]);
});

test("normalizeRetentionFamilyRow reports exact stale rows when requested", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "transaction-ledger");
  assert.ok(family);
  const normalized = normalizeRetentionFamilyRow(
    family,
    { table_name: family.table, present: true, row_estimate: 100 },
    { stale_exists: true, stale_rows: "12" },
    { now: NOW, exact: true }
  );

  assert.equal(normalized.status, "attention");
  assert.equal(normalized.staleRows, 12);
  assert.deepEqual(normalized.reasons, ["retention_window_exceeded"]);
});

test("normalizeRetentionFamilyRow flags row pressure and partition recommendations", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "events-ledger");
  assert.ok(family);
  const normalized = normalizeRetentionFamilyRow(
    family,
    { table_name: family.table, present: true, row_estimate: family.criticalRowEstimate + 1 },
    { stale_exists: false },
    { now: NOW }
  );

  assert.equal(normalized.status, "critical");
  assert.equal(normalized.partitionRecommended, true);
  assert.deepEqual(normalized.reasons, ["critical_row_estimate", "partition_recommended"]);
});

test("summarizeRetentionFamilies aggregates attention, critical, stale, and partition counts", () => {
  const ok = normalizeRetentionFamilyRow(
    retentionWatchFamilies[0],
    { table_name: retentionWatchFamilies[0].table, present: true, row_estimate: 10 },
    { stale_exists: false },
    { now: NOW }
  );
  const stale = normalizeRetentionFamilyRow(
    retentionWatchFamilies[1],
    { table_name: retentionWatchFamilies[1].table, present: true, row_estimate: 20 },
    { stale_exists: true, stale_rows: "7" },
    { now: NOW, exact: true }
  );
  const critical = normalizeRetentionFamilyRow(
    retentionWatchFamilies[2],
    { table_name: retentionWatchFamilies[2].table, present: true, row_estimate: retentionWatchFamilies[2].criticalRowEstimate + 5 },
    { stale_exists: false, stale_rows: "0" },
    { now: NOW, exact: true }
  );

  assert.deepEqual(summarizeRetentionFamilies([ok, stale, critical]), {
    status: "critical",
    watchedFamilies: 3,
    presentFamilies: 3,
    missingFamilies: 0,
    attentionFamilies: 1,
    criticalFamilies: 1,
    staleFamilies: 1,
    timedOutFamilies: 0,
    partitionRecommendedFamilies: 1,
    rowEstimate: 10 + 20 + retentionWatchFamilies[2].criticalRowEstimate + 5,
    staleRows: 7
  });
});
