import assert from "node:assert/strict";
import test from "node:test";

import { summarizeDbMaintenanceRun } from "./run_foundry_platform_db_maintenance_summary.mjs";

test("summarizeDbMaintenanceRun reports ok when maintenance has no attention findings", () => {
  const summary = summarizeDbMaintenanceRun({
    execute: true,
    storage: { status: "ok" },
    retention: {
      mode: "apply",
      status: "noop",
      plan: {
        eligibleFamilies: [],
        estimatedTargetRows: 0,
        estimatedSkippedRows: 0
      },
      deletedRows: 0
    },
    partitions: {
      maintenance: {
        status: "ready",
        parentRebuildFamilies: 0,
        childPartitionCount: 2,
        statementCount: 10
      }
    },
    partitionExecutedStatements: 10
  });

  assert.equal(summary.status, "ok");
  assert.equal(summary.storageStatus, "ok");
  assert.equal(summary.capacityStatus, "skipped");
  assert.equal(summary.materializationQueueStatus, "skipped");
  assert.equal(summary.projectionHealthStatus, "skipped");
  assert.equal(summary.lockStatus, "skipped");
  assert.equal(summary.queryPlanStatus, "skipped");
  assert.equal(summary.retentionMode, "apply");
  assert.equal(summary.partitionExecutedStatements, 10);
  assert.deepEqual(summary.findings, []);
});
test("summarizeDbMaintenanceRun surfaces dry-run retention work as attention", () => {
  const summary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "ok" },
    retention: {
      mode: "dry-run",
      status: "planned",
      plan: {
        eligibleFamilies: [{ id: "agent-terminal-jobs" }],
        estimatedTargetRows: 20,
        estimatedSkippedRows: 30
      }
    },
    partitions: {
      maintenance: {
        status: "ready",
        parentRebuildFamilies: 0,
        childPartitionCount: 0,
        statementCount: 0
      }
    }
  });

  assert.equal(summary.status, "attention");
  assert.equal(summary.retentionEligibleFamilies, 1);
  assert.equal(summary.retentionEstimatedTargetRows, 20);
  assert.equal(summary.retentionEstimatedSkippedRows, 30);
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "retention_apply_available",
    "retention_skipped_rows"
  ]);
});

test("summarizeDbMaintenanceRun surfaces archived project-resource purge dry-run work", () => {
  const summary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "ok" },
    archivedProjectResourcePurge: {
      status: "ready",
      mode: "dry-run",
      eligibleRows: 3,
      candidates: [
        { projectId: "project-a", resourceId: "resource-a" },
        { projectId: "project-a", resourceId: "resource-b" }
      ],
      purgedResources: 0,
      deletedRows: 0
    }
  });

  assert.equal(summary.status, "attention");
  assert.equal(summary.archivedProjectResourcePurgeStatus, "ready");
  assert.equal(summary.archivedProjectResourcePurgeMode, "dry-run");
  assert.equal(summary.archivedProjectResourcePurgeEligibleRows, 3);
  assert.equal(summary.archivedProjectResourcePurgeCandidates, 2);
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "archived_project_resource_purge_available"
  ]);
});

test("summarizeDbMaintenanceRun surfaces missing child partition ranges", () => {
  const dryRunSummary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "ok" },
    partitions: {
      maintenance: {
        status: "needs_child_partitions",
        parentRebuildFamilies: 0,
        childPartitionCount: 2,
        statementCount: 10
      }
    },
    partitionExecutedStatements: 0
  });

  assert.equal(dryRunSummary.status, "attention");
  assert.equal(dryRunSummary.partitionChildPartitions, 2);
  assert.equal(dryRunSummary.partitionStatements, 10);
  assert.deepEqual(dryRunSummary.findings.map((finding) => finding.code), [
    "partition_child_partitions_apply_available"
  ]);

  const incompleteApplySummary = summarizeDbMaintenanceRun({
    execute: true,
    storage: { status: "ok" },
    partitions: {
      maintenance: {
        status: "needs_child_partitions",
        parentRebuildFamilies: 0,
        childPartitionCount: 2,
        statementCount: 10
      }
    },
    partitionExecutedStatements: 5
  });

  assert.equal(incompleteApplySummary.status, "critical");
  assert.deepEqual(incompleteApplySummary.findings.map((finding) => finding.code), [
    "partition_child_partition_apply_incomplete"
  ]);
});

test("summarizeDbMaintenanceRun surfaces project-resource compaction queue work", () => {
  const disabledSummary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "attention" },
    projectResourceFileCompactions: {
      enabled: false,
      mode: "disabled",
      status: "planned",
      candidateCount: 1,
      plannedJobs: 1,
      queuedJobs: 0,
      skippedJobs: 0
    }
  });
  assert.equal(disabledSummary.status, "attention");
  assert.equal(disabledSummary.projectResourceCompactionStatus, "planned");
  assert.equal(disabledSummary.projectResourceCompactionPlannedJobs, 1);
  assert.deepEqual(disabledSummary.findings.map((finding) => finding.code), [
    "storage_status",
    "project_resource_compaction_enqueue_available"
  ]);

  const dryRunSummary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "attention" },
    projectResourceFileCompactions: {
      enabled: true,
      mode: "dry-run",
      status: "planned",
      candidateCount: 1,
      plannedJobs: 1,
      queuedJobs: 0,
      skippedJobs: 0
    }
  });
  assert.deepEqual(dryRunSummary.findings.map((finding) => finding.code), [
    "storage_status",
    "project_resource_compaction_enqueue_dry_run"
  ]);
});

test("summarizeDbMaintenanceRun surfaces project-resource blob cleanup queue work", () => {
  const disabledSummary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "attention" },
    projectResourceFileBlobCleanups: {
      enabled: false,
      mode: "disabled",
      status: "planned",
      candidateCount: 1,
      plannedJobs: 1,
      queuedJobs: 0,
      skippedJobs: 0
    }
  });
  assert.equal(disabledSummary.status, "attention");
  assert.equal(disabledSummary.projectResourceBlobCleanupStatus, "planned");
  assert.equal(disabledSummary.projectResourceBlobCleanupPlannedJobs, 1);
  assert.deepEqual(disabledSummary.findings.map((finding) => finding.code), [
    "storage_status",
    "project_resource_blob_cleanup_enqueue_available"
  ]);

  const dryRunSummary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "attention" },
    projectResourceFileBlobCleanups: {
      enabled: true,
      mode: "dry-run",
      status: "planned",
      candidateCount: 1,
      plannedJobs: 1,
      queuedJobs: 0,
      skippedJobs: 0
    }
  });
  assert.deepEqual(dryRunSummary.findings.map((finding) => finding.code), [
    "storage_status",
    "project_resource_blob_cleanup_enqueue_dry_run"
  ]);
});

test("summarizeDbMaintenanceRun surfaces projection compaction queue work", () => {
  const disabledSummary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "attention" },
    projectionCompactions: {
      enabled: false,
      mode: "disabled",
      status: "planned",
      candidateCount: 2,
      plannedJobs: 2,
      queuedJobs: 0,
      skippedJobs: 0
    }
  });
  assert.equal(disabledSummary.status, "attention");
  assert.equal(disabledSummary.projectionCompactionStatus, "planned");
  assert.equal(disabledSummary.projectionCompactionCandidates, 2);
  assert.equal(disabledSummary.projectionCompactionPlannedJobs, 2);
  assert.deepEqual(disabledSummary.findings.map((finding) => finding.code), [
    "storage_status",
    "projection_compaction_enqueue_available"
  ]);

  const dryRunSummary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "attention" },
    projectionCompactions: {
      enabled: true,
      mode: "dry-run",
      status: "planned",
      candidateCount: 2,
      plannedJobs: 2,
      queuedJobs: 0,
      skippedJobs: 0
    }
  });
  assert.deepEqual(dryRunSummary.findings.map((finding) => finding.code), [
    "storage_status",
    "projection_compaction_enqueue_dry_run"
  ]);
});

test("summarizeDbMaintenanceRun surfaces materialization queue pressure", () => {
  const attentionSummary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "ok" },
    materializations: {
      status: "attention",
      summary: {
        jobs: 12,
        queuedJobs: 8,
        runningJobs: 3,
        expiredRunningJobs: 1,
        failedJobs: 1,
        oldestQueuedAgeMs: 1200000
      }
    }
  });

  assert.equal(attentionSummary.status, "attention");
  assert.equal(attentionSummary.materializationQueueStatus, "attention");
  assert.equal(attentionSummary.materializationQueueJobs, 12);
  assert.equal(attentionSummary.materializationQueueQueuedJobs, 8);
  assert.equal(attentionSummary.materializationQueueExpiredRunningJobs, 1);
  assert.deepEqual(attentionSummary.findings.map((finding) => finding.code), [
    "materialization_queue_status"
  ]);

  const criticalSummary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "ok" },
    materializations: {
      status: "critical",
      summary: {
        jobs: 600,
        queuedJobs: 500,
        runningJobs: 20,
        expiredRunningJobs: 10,
        failedJobs: 25,
        oldestQueuedAgeMs: 7200000
      }
    }
  });

  assert.equal(criticalSummary.status, "critical");
  assert.equal(criticalSummary.materializationQueueStatus, "critical");
  assert.equal(criticalSummary.materializationQueueFailedJobs, 25);
  assert.deepEqual(criticalSummary.findings.map((finding) => finding.code), [
    "materialization_queue_status"
  ]);
});

test("summarizeDbMaintenanceRun surfaces capacity pressure", () => {
  const attentionSummary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "ok" },
    capacity: {
      status: "attention",
      summary: {
        tableStatus: "ok",
        indexStatus: "attention",
        slowQueryStatus: "unavailable",
        slowQueryEffectiveStatus: "ok",
        watchedTables: 38,
        attentionTables: 0,
        criticalTables: 0,
        attentionIndexes: 1,
        criticalIndexes: 0,
        unusedLargeIndexes: 1,
        pgStatStatementsAvailable: false
      }
    }
  });

  assert.equal(attentionSummary.status, "attention");
  assert.equal(attentionSummary.capacityStatus, "attention");
  assert.equal(attentionSummary.capacityIndexStatus, "attention");
  assert.equal(attentionSummary.capacityUnusedLargeIndexes, 1);
  assert.deepEqual(attentionSummary.findings.map((finding) => finding.code), ["capacity_status"]);

  const criticalSummary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "ok" },
    capacity: {
      status: "critical",
      summary: {
        tableStatus: "critical",
        indexStatus: "ok",
        slowQueryStatus: "ok",
        slowQueryEffectiveStatus: "ok",
        watchedTables: 38,
        attentionTables: 0,
        criticalTables: 2,
        attentionIndexes: 0,
        criticalIndexes: 0,
        unusedLargeIndexes: 0,
        pgStatStatementsAvailable: true
      }
    }
  });

  assert.equal(criticalSummary.status, "critical");
  assert.equal(criticalSummary.capacityStatus, "critical");
  assert.equal(criticalSummary.capacityCriticalTables, 2);
  assert.deepEqual(criticalSummary.findings.map((finding) => finding.code), ["capacity_status"]);
});

test("summarizeDbMaintenanceRun surfaces projection health pressure", () => {
  const attentionSummary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "ok" },
    projections: {
      status: "attention",
      summary: {
        projections: 4,
        lagging: 1,
        staleLeases: 0,
        activeLeases: 1,
        pendingTransactions: 8,
        maxPendingTransactions: 8
      }
    }
  });

  assert.equal(attentionSummary.status, "attention");
  assert.equal(attentionSummary.projectionHealthStatus, "attention");
  assert.equal(attentionSummary.projectionHealthProjections, 4);
  assert.equal(attentionSummary.projectionHealthLagging, 1);
  assert.equal(attentionSummary.projectionHealthPendingTransactions, 8);
  assert.deepEqual(attentionSummary.findings.map((finding) => finding.code), [
    "projection_health_status"
  ]);

  const criticalSummary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "ok" },
    projections: {
      status: "critical",
      summary: {
        projections: 3,
        lagging: 1,
        staleLeases: 2,
        activeLeases: 0,
        pendingTransactions: 12000,
        maxPendingTransactions: 12000
      }
    }
  });

  assert.equal(criticalSummary.status, "critical");
  assert.equal(criticalSummary.projectionHealthStatus, "critical");
  assert.equal(criticalSummary.projectionHealthStaleLeases, 2);
  assert.equal(criticalSummary.projectionHealthMaxPendingTransactions, 12000);
  assert.deepEqual(criticalSummary.findings.map((finding) => finding.code), [
    "projection_health_status"
  ]);
});

test("summarizeDbMaintenanceRun surfaces lock pressure", () => {
  const attentionSummary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "ok" },
    locks: {
      status: "attention",
      summary: {
        waitingLocks: 1,
        waitingRelationLocks: 1,
        waitingAdvisoryLocks: 0,
        activeTransactions: 3,
        longTransactions: 1,
        criticalLongTransactions: 0,
        idleInTransaction: 0,
        criticalIdleInTransaction: 0
      }
    }
  });

  assert.equal(attentionSummary.status, "attention");
  assert.equal(attentionSummary.lockStatus, "attention");
  assert.equal(attentionSummary.lockWaitingLocks, 1);
  assert.equal(attentionSummary.lockLongTransactions, 1);
  assert.deepEqual(attentionSummary.findings.map((finding) => finding.code), [
    "lock_status"
  ]);

  const criticalSummary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "ok" },
    locks: {
      status: "critical",
      summary: {
        waitingLocks: 7,
        waitingRelationLocks: 5,
        waitingAdvisoryLocks: 2,
        activeTransactions: 8,
        longTransactions: 4,
        criticalLongTransactions: 2,
        idleInTransaction: 3,
        criticalIdleInTransaction: 1
      }
    }
  });

  assert.equal(criticalSummary.status, "critical");
  assert.equal(criticalSummary.lockStatus, "critical");
  assert.equal(criticalSummary.lockWaitingRelationLocks, 5);
  assert.equal(criticalSummary.lockCriticalLongTransactions, 2);
  assert.equal(criticalSummary.lockCriticalIdleInTransaction, 1);
  assert.deepEqual(criticalSummary.findings.map((finding) => finding.code), [
    "lock_status"
  ]);
});

test("summarizeDbMaintenanceRun surfaces query-plan pressure", () => {
  const summary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "ok" },
    queryPlans: {
      status: "attention",
      summary: {
        checkedQueries: 29,
        okQueries: 27,
        attentionQueries: 2
      }
    }
  });

  assert.equal(summary.status, "attention");
  assert.equal(summary.queryPlanStatus, "attention");
  assert.equal(summary.queryPlanCheckedQueries, 29);
  assert.equal(summary.queryPlanOkQueries, 27);
  assert.equal(summary.queryPlanAttentionQueries, 2);
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "query_plan_status"
  ]);
});

test("summarizeDbMaintenanceRun treats partition rebuilds and partial retention as critical", () => {
  const summary = summarizeDbMaintenanceRun({
    execute: true,
    storage: { status: "attention" },
    retention: {
      mode: "apply",
      status: "partial",
      plan: {
        eligibleFamilies: [{ id: "execution-attempts" }],
        estimatedTargetRows: 10,
        estimatedSkippedRows: 0
      },
      deletedRows: 5
    },
    partitions: {
      maintenance: {
        status: "needs_parent_rebuild",
        parentRebuildFamilies: 1,
        childPartitionCount: 0,
        statementCount: 0
      }
    }
  });

  assert.equal(summary.status, "critical");
  assert.equal(summary.storageStatus, "attention");
  assert.equal(summary.partitionParentRebuildFamilies, 1);
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "storage_status",
    "retention_partial",
    "partition_parent_rebuild"
  ]);
});

test("summarizeDbMaintenanceRun reports deferred below-threshold parent rebuilds without failing maintenance", () => {
  const summary = summarizeDbMaintenanceRun({
    execute: false,
    storage: { status: "ok" },
    partitions: {
      maintenance: {
        status: "noop",
        parentRebuildFamilies: 0,
        deferredParentRebuildFamilies: 2,
        childPartitionCount: 0,
        statementCount: 0
      }
    }
  });

  assert.equal(summary.status, "ok");
  assert.equal(summary.partitionParentRebuildFamilies, 0);
  assert.equal(summary.partitionDeferredParentRebuildFamilies, 2);
  assert.deepEqual(summary.findings, []);
});
