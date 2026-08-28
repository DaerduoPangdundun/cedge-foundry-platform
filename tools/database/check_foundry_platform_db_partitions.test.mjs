import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPartitionReviewPlan,
  defaultPartitionPlanOptions,
  normalizePartitionStatusRow,
  partitionChildCreateSql,
  partitionChildMaintenanceSql,
  partitionChildStorageOptions,
  partitionChildTableName,
  partitionChildTenantPolicyName,
  partitionMonthRanges,
  quotePartitionIdentifier
} from "./check_foundry_platform_db_partitions.mjs";
import { normalizeRetentionFamilyRow, retentionWatchFamilies } from "./check_foundry_platform_db_retention.mjs";

const NOW = new Date("2026-06-19T00:00:00.000Z");

function definition(id) {
  const family = retentionWatchFamilies.find((item) => item.id === id);
  assert.ok(family, `missing retention family ${id}`);
  return family;
}

function retentionFamily(id, rowEstimate, partitionRecommended = false) {
  const family = definition(id);
  const normalized = normalizeRetentionFamilyRow(
    family,
    { table_name: family.table, present: true, row_estimate: rowEstimate },
    { stale_exists: false },
    { now: NOW }
  );
  return {
    ...normalized,
    partitionRecommended
  };
}

test("partitionMonthRanges creates stable UTC month windows", () => {
  assert.deepEqual(partitionMonthRanges(NOW, { monthsBack: 1, monthsAhead: 2 }).map((range) => ({
    from: range.from.toISOString(),
    to: range.to.toISOString()
  })), [
    { from: "2026-05-01T00:00:00.000Z", to: "2026-06-01T00:00:00.000Z" },
    { from: "2026-06-01T00:00:00.000Z", to: "2026-07-01T00:00:00.000Z" },
    { from: "2026-07-01T00:00:00.000Z", to: "2026-08-01T00:00:00.000Z" },
    { from: "2026-08-01T00:00:00.000Z", to: "2026-09-01T00:00:00.000Z" }
  ]);
  assert.equal(defaultPartitionPlanOptions.monthsAhead, 6);
});

test("partition child names and DDL are deterministic", () => {
  const family = definition("events-ledger");
  const range = partitionMonthRanges(NOW, { monthsBack: 0, monthsAhead: 0 })[0];
  assert.ok(range);

  assert.equal(partitionChildTableName(family.table, range.from), "platform_events_p_202606");
  assert.equal(
    partitionChildCreateSql(family, range),
    "create table if not exists \"platform_events_p_202606\" partition of \"platform_events\" for values from ('2026-06-01T00:00:00Z') to ('2026-07-01T00:00:00Z');"
  );
});

test("partition child DDL honors family-specific child prefixes", () => {
  const projectFileFamily = definition("project-file-manifests");
  const executionFamily = definition("execution-attempts");
  const range = partitionMonthRanges(NOW, { monthsBack: 0, monthsAhead: 0 })[0];
  assert.ok(range);

  assert.equal(
    partitionChildCreateSql(projectFileFamily, range),
    "create table if not exists \"platform_prf_manifest_p_202606\" partition of \"platform_project_resource_file_manifests\" for values from ('2026-06-01T00:00:00Z') to ('2026-07-01T00:00:00Z');"
  );
  assert.equal(
    partitionChildCreateSql(executionFamily, range),
    "create table if not exists \"platform_execution_attempts_p_202606\" partition of \"platform_execution_attempts\" for values from ('2026-06-01T00:00:00Z') to ('2026-07-01T00:00:00Z');"
  );
  assert.equal(
    partitionChildCreateSql(definition("agent-terminal-jobs"), range),
    "create table if not exists \"platform_agent_job_term_p_202606\" partition of \"platform_agent_job_terminal_history\" for values from ('2026-06-01T00:00:00Z') to ('2026-07-01T00:00:00Z');"
  );
  assert.equal(
    partitionChildCreateSql(definition("agent-terminal-dynamic-nodes"), range),
    "create table if not exists \"platform_agent_node_term_p_202606\" partition of \"platform_agent_runtime_dynamic_node_terminal_history\" for values from ('2026-06-01T00:00:00Z') to ('2026-07-01T00:00:00Z');"
  );
  assert.equal(
    partitionChildCreateSql(definition("execution-attempts"), range),
    "create table if not exists \"platform_execution_attempts_p_202606\" partition of \"platform_execution_attempts\" for values from ('2026-06-01T00:00:00Z') to ('2026-07-01T00:00:00Z');"
  );
});

test("quotePartitionIdentifier rejects unsafe names", () => {
  assert.equal(quotePartitionIdentifier("platform_events"), "\"platform_events\"");
  assert.throws(() => quotePartitionIdentifier("platform_events; drop table platform_events"), /Unsafe SQL identifier/);
});

test("partition child maintenance SQL includes storage settings and RLS policy", () => {
  const eventFamily = definition("events-ledger");
  const agentFamily = definition("agent-terminal-dynamic-nodes");
  const range = partitionMonthRanges(NOW, { monthsBack: 0, monthsAhead: 0 })[0];
  assert.ok(range);

  assert.deepEqual(partitionChildStorageOptions(eventFamily), {
    fillfactor: 100,
    autovacuumVacuumScaleFactor: "0.05",
    autovacuumAnalyzeScaleFactor: "0.01"
  });
  assert.deepEqual(partitionChildStorageOptions(agentFamily), {
    fillfactor: 90,
    autovacuumVacuumScaleFactor: "0.02",
    autovacuumAnalyzeScaleFactor: "0.01"
  });
  assert.equal(
    partitionChildTenantPolicyName(agentFamily, range),
    "platform_agent_node_term_p_202606_tenant_isolation"
  );

  const statements = partitionChildMaintenanceSql(agentFamily, range);
  assert.equal(statements.length, 5);
  assert.equal(
    statements[0],
    "create table if not exists \"platform_agent_node_term_p_202606\" partition of \"platform_agent_runtime_dynamic_node_terminal_history\" for values from ('2026-06-01T00:00:00Z') to ('2026-07-01T00:00:00Z');"
  );
  assert.match(statements[1], /fillfactor = 90/);
  assert.match(statements[1], /autovacuum_vacuum_scale_factor = 0\.02/);
  assert.equal(statements[2], "alter table \"platform_agent_node_term_p_202606\" enable row level security;");
  assert.equal(statements[3], "alter table \"platform_agent_node_term_p_202606\" force row level security;");
  assert.match(statements[4], /from pg_policies/);
  assert.match(statements[4], /platform_agent_node_term_p_202606_tenant_isolation/);
  assert.match(statements[4], /organization_id = platform_current_organization_id\(\)/);
});

test("Execution attempt partition metadata follows started_at reads", () => {
  const family = definition("execution-attempts");
  assert.equal(family.timeColumn, "started_at");
  assert.equal(family.partitionStrategy, "range partition by started_at for all registered execution kinds");
  assert.equal(partitionChildTableName(family.partitionChildPrefix, NOW), "platform_execution_attempts_p_202606");
});

test("Agent terminal history partition metadata follows terminal_at reads", () => {
  const jobFamily = definition("agent-terminal-jobs");
  const nodeFamily = definition("agent-terminal-dynamic-nodes");
  assert.equal(jobFamily.table, "platform_agent_job_terminal_history");
  assert.equal(nodeFamily.table, "platform_agent_runtime_dynamic_node_terminal_history");
  assert.equal(jobFamily.timeColumn, "terminal_at");
  assert.equal(nodeFamily.timeColumn, "terminal_at");
  assert.equal(partitionChildTableName(jobFamily.partitionChildPrefix, NOW), "platform_agent_job_term_p_202606");
  assert.equal(partitionChildTableName(nodeFamily.partitionChildPrefix, NOW), "platform_agent_node_term_p_202606");
});

test("Execution attempt partition metadata follows started_at reads", () => {
  const family = definition("execution-attempts");
  assert.equal(family.timeColumn, "started_at");
  assert.equal(family.partitionStrategy, "range partition by started_at for all registered execution kinds");
  assert.equal(partitionChildTableName(family.partitionChildPrefix, NOW), "platform_execution_attempts_p_202606");
});

test("Workflow Lineage tombstone partition metadata follows tombstoned_at reads", () => {
  const relationshipFamily = definition("workflow-lineage-relationships");
  const removedEdgeFamily = definition("workflow-lineage-removed-edges");
  assert.equal(relationshipFamily.table, "platform_workflow_lineage_relationship_tombstones");
  assert.equal(relationshipFamily.timeColumn, "tombstoned_at");
  assert.equal(removedEdgeFamily.table, "platform_workflow_lineage_removed_edge_tombstones");
  assert.equal(removedEdgeFamily.timeColumn, "tombstoned_at");
  assert.equal(partitionChildTableName(relationshipFamily.partitionChildPrefix, NOW), "platform_wlr_tombstones_p_202606");
  assert.equal(partitionChildTableName(removedEdgeFamily.partitionChildPrefix, NOW), "platform_wlre_tombstones_p_202606");
});

test("normalizePartitionStatusRow preserves partition metadata", () => {
  const family = definition("execution-attempts");
  assert.deepEqual(normalizePartitionStatusRow({
    present: true,
    partitioned: true,
    partition_key: "RANGE (started_at)",
    partition_count: "3",
    row_estimate: "42"
  }, family), {
    id: "execution-attempts",
    table: "platform_execution_attempts",
    area: "execution-kernel",
    timeColumn: "started_at",
    present: true,
    partitioned: true,
    partitionKey: "RANGE (started_at)",
    partitionCount: 3,
    existingChildPartitionTables: [],
    rowEstimate: 42,
    partitionRowEstimate: 1000000,
    partitionStrategy: "range partition by started_at for all registered execution kinds"
  });
});

test("buildPartitionReviewPlan emits child DDL for partitioned parents", () => {
  const family = definition("events-ledger");
  const retention = {
    families: [retentionFamily("events-ledger", family.partitionRowEstimate + 1, true)]
  };
  const partitions = [
    normalizePartitionStatusRow({
      present: true,
      partitioned: true,
      partition_key: "RANGE (created_at)",
      partition_count: "1",
      row_estimate: String(family.partitionRowEstimate + 1)
    }, family)
  ];

  const plan = buildPartitionReviewPlan(retention, partitions, {
    now: NOW,
    monthsBack: 0,
    monthsAhead: 1
  });

  assert.equal(plan.status, "needs_child_partitions");
  assert.equal(plan.parentRebuildFamilies, 0);
  assert.equal(plan.missingChildPartitionFamilies, 1);
  assert.equal(plan.missingChildPartitions, 2);
  assert.equal(plan.childPartitionStatements, 2);
  assert.equal(plan.candidates[0]?.status, "needs_child_partitions");
  assert.equal(plan.candidates[0]?.expectedChildPartitions.length, 2);
  assert.deepEqual(plan.candidates[0]?.missingChildPartitions.map((partition) => partition.childTable), [
    "platform_events_p_202606",
    "platform_events_p_202607"
  ]);
  assert.deepEqual(plan.candidates[0]?.reviewSteps, [
    "review_child_partition_ranges",
    "create_missing_child_partitions",
    "verify_local_indexes"
  ]);
  assert.match(plan.childPartitionDdl[0] ?? "", /partition of "platform_events"/);
});

test("buildPartitionReviewPlan reports ready only when expected child ranges exist", () => {
  const family = definition("events-ledger");
  const retention = {
    families: [retentionFamily("events-ledger", family.partitionRowEstimate + 1, true)]
  };
  const partitions = [
    normalizePartitionStatusRow({
      present: true,
      partitioned: true,
      partition_key: "RANGE (created_at)",
      partition_count: "2",
      child_tables: ["platform_events_p_202607", "platform_events_p_202606"],
      row_estimate: String(family.partitionRowEstimate + 1)
    }, family)
  ];

  const plan = buildPartitionReviewPlan(retention, partitions, {
    now: NOW,
    monthsBack: 0,
    monthsAhead: 1
  });

  assert.equal(plan.status, "ready");
  assert.equal(plan.parentRebuildFamilies, 0);
  assert.equal(plan.missingChildPartitionFamilies, 0);
  assert.equal(plan.missingChildPartitions, 0);
  assert.equal(plan.childPartitionStatements, 0);
  assert.equal(plan.candidates[0]?.status, "ready");
  assert.deepEqual(plan.candidates[0]?.existingChildPartitionTables, [
    "platform_events_p_202606",
    "platform_events_p_202607"
  ]);
  assert.deepEqual(plan.candidates[0]?.missingChildPartitions, []);
  assert.deepEqual(plan.candidates[0]?.reviewSteps, [
    "verify_child_partition_ranges",
    "verify_local_indexes"
  ]);
});

test("buildPartitionReviewPlan marks unpartitioned candidates for parent rebuild", () => {
  const family = definition("agent-terminal-jobs");
  const retention = {
    families: [retentionFamily("agent-terminal-jobs", family.partitionRowEstimate + 1, true)]
  };
  const partitions = [
    normalizePartitionStatusRow({
      present: true,
      partitioned: false,
      partition_count: "0",
      row_estimate: String(family.partitionRowEstimate + 1)
    }, family)
  ];

  const plan = buildPartitionReviewPlan(retention, partitions, { now: NOW });

  assert.equal(plan.status, "needs_parent_rebuild");
  assert.equal(plan.parentRebuildFamilies, 1);
  assert.equal(plan.missingChildPartitionFamilies, 0);
  assert.equal(plan.missingChildPartitions, 0);
  assert.equal(plan.childPartitionStatements, 0);
  assert.equal(plan.candidates[0]?.status, "requires_parent_rebuild");
  assert.ok(plan.candidates[0]?.notes.some((note) => note.includes("partitioned by range")));
  assert.ok(plan.candidates[0]?.notes.some((note) => note.includes("partition key")));
});

test("buildPartitionReviewPlan filters below-threshold families unless --all is used", () => {
  const family = definition("execution-attempts");
  const retention = {
    families: [retentionFamily("execution-attempts", 10)]
  };
  const partitions = [
    normalizePartitionStatusRow({
      present: true,
      partitioned: false,
      partition_count: "0",
      row_estimate: "10"
    }, family)
  ];

  const skipped = buildPartitionReviewPlan(retention, partitions, { now: NOW });
  assert.equal(skipped.status, "noop");
  assert.deepEqual(skipped.skippedFamilies[0], {
    id: "execution-attempts",
    table: "platform_execution_attempts",
    reason: "below_partition_threshold",
    rowEstimate: 10,
    partitionRowEstimate: 1000000
  });

  const included = buildPartitionReviewPlan(retention, partitions, { now: NOW, includeAll: true });
  assert.equal(included.status, "needs_parent_rebuild");
  assert.equal(included.candidateFamilies, 1);
});
