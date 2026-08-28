import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPartitionMaintenancePlan,
  defaultPartitionMaintenanceOptions
} from "./maintain_foundry_platform_db_partitions.mjs";

function reviewPlan(candidates) {
  return {
    generatedAt: "2026-06-19T00:00:00.000Z",
    range: {
      monthsBack: 0,
      monthsAhead: 0,
      partitions: [
        { from: "2026-06-01T00:00:00Z", to: "2026-07-01T00:00:00Z" }
      ]
    },
    candidates
  };
}

test("default partition maintenance window looks forward from the current month", () => {
  assert.equal(defaultPartitionMaintenanceOptions.monthsBack, 0);
  assert.equal(defaultPartitionMaintenanceOptions.monthsAhead, 6);
});

test("buildPartitionMaintenancePlan emits executable child-partition maintenance statements", () => {
  const plan = buildPartitionMaintenancePlan(reviewPlan([
    {
      id: "agent-terminal-dynamic-nodes",
      table: "platform_agent_runtime_dynamic_node_terminal_history",
      status: "needs_child_partitions",
      missingChildPartitions: [
        {
          childTable: "platform_agent_node_term_p_202606",
          from: "2026-06-01T00:00:00Z",
          to: "2026-07-01T00:00:00Z"
        }
      ]
    }
  ]));

  assert.equal(plan.status, "ready");
  assert.equal(plan.dryRun, true);
  assert.equal(plan.parentRebuildFamilies, 0);
  assert.equal(plan.childPartitionCount, 1);
  assert.equal(plan.statementCount, 5);
  assert.equal(plan.childPartitions[0]?.childTable, "platform_agent_node_term_p_202606");
  assert.match(plan.childPartitions[0]?.statements[0] ?? "", /partition of "platform_agent_runtime_dynamic_node_terminal_history"/);
  assert.match(plan.childPartitions[0]?.statements[1] ?? "", /fillfactor = 90/);
  assert.match(plan.childPartitions[0]?.statements[2] ?? "", /enable row level security/);
  assert.match(plan.childPartitions[0]?.statements[3] ?? "", /force row level security/);
  assert.match(plan.childPartitions[0]?.statements[4] ?? "", /pg_policies/);
  assert.match(plan.childPartitions[0]?.statements[4] ?? "", /platform_agent_node_term_p_202606_tenant_isolation/);
});

test("buildPartitionMaintenancePlan reports parent rebuild families without generating unsafe SQL", () => {
  const plan = buildPartitionMaintenancePlan(reviewPlan([
    {
      id: "events-ledger",
      table: "platform_events",
      status: "needs_child_partitions",
      missingChildPartitions: [
        {
          childTable: "platform_events_p_202606",
          from: "2026-06-01T00:00:00Z",
          to: "2026-07-01T00:00:00Z"
        }
      ]
    },
    {
      id: "agent-terminal-jobs",
      table: "platform_agent_job_terminal_history",
      status: "requires_parent_rebuild",
      partitionRecommended: true,
      rowEstimate: 1_000_000,
      partitionRowEstimate: 1_000_000,
      reviewSteps: ["rebuild_parent_as_range_partitioned_table"]
    }
  ]), { dryRun: false });

  assert.equal(plan.status, "needs_parent_rebuild");
  assert.equal(plan.dryRun, false);
  assert.equal(plan.parentRebuildFamilies, 1);
  assert.equal(plan.deferredParentRebuildFamilies, 0);
  assert.equal(plan.parentRebuilds[0]?.id, "agent-terminal-jobs");
  assert.equal(plan.childPartitionCount, 1);
  assert.equal(plan.statementCount, 5);
  assert.equal(plan.childPartitions[0]?.childTable, "platform_events_p_202606");
  assert.match(plan.childPartitions[0]?.statements[1] ?? "", /fillfactor = 100/);
});

test("buildPartitionMaintenancePlan defers parent rebuilds below their row threshold", () => {
  const plan = buildPartitionMaintenancePlan(reviewPlan([
    {
      id: "auth-sessions",
      table: "platform_auth_sessions",
      status: "requires_parent_rebuild",
      partitionRecommended: false,
      rowEstimate: 1_077,
      partitionRowEstimate: 1_000_000,
      reviewSteps: ["rebuild_parent_as_range_partitioned_table"]
    }
  ]));

  assert.equal(plan.status, "noop");
  assert.equal(plan.parentRebuildFamilies, 0);
  assert.equal(plan.deferredParentRebuildFamilies, 1);
  assert.equal(plan.deferredParentRebuilds[0]?.id, "auth-sessions");
  assert.equal(plan.deferredParentRebuilds[0]?.reason, "below_partition_threshold");
});

test("buildPartitionMaintenancePlan skips already covered child partition ranges", () => {
  const plan = buildPartitionMaintenancePlan(reviewPlan([
    {
      id: "events-ledger",
      table: "platform_events",
      status: "ready",
      missingChildPartitions: []
    }
  ]));

  assert.equal(plan.status, "noop");
  assert.equal(plan.parentRebuildFamilies, 0);
  assert.equal(plan.childPartitionCount, 0);
  assert.equal(plan.statementCount, 0);
  assert.deepEqual(plan.childPartitions, []);
});
