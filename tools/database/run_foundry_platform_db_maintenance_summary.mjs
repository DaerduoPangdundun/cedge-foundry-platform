function addFinding(findings, severity, code, message) {
  findings.push({ severity, code, message });
}

export function summarizeDbMaintenanceRun(run) {
  const findings = [];
  const storageStatus = run.storage?.status;
  const capacity = run.capacity;
  const retention = run.retention;
  const executionPayloadBlobGc = run.executionPayloadBlobGc;
  const partitionMaintenance = run.partitions?.maintenance;
  const materializations = run.materializations;
  const projections = run.projections;
  const locks = run.locks;
  const queryPlans = run.queryPlans;
  const projectResourceFileCompactions = run.projectResourceFileCompactions;
  const projectResourceFileBlobCleanups = run.projectResourceFileBlobCleanups;
  const archivedProjectResourcePurge = run.archivedProjectResourcePurge;
  const projectionCompactions = run.projectionCompactions;
  const physicalStorage = run.physicalStorage;
  const retentionEligibleFamilies = retention?.plan?.eligibleFamilies?.length ?? 0;
  const retentionSkippedRows = retention?.plan?.estimatedSkippedRows ?? 0;
  const partitionParentRebuildFamilies = partitionMaintenance?.parentRebuildFamilies ?? 0;
  const partitionDeferredParentRebuildFamilies = partitionMaintenance?.deferredParentRebuildFamilies ?? 0;
  const partitionChildPartitions = partitionMaintenance?.childPartitionCount ?? 0;
  const partitionStatements = partitionMaintenance?.statementCount ?? 0;
  const partitionExecutedStatements = run.partitionExecutedStatements ?? 0;
  const projectResourceCompactionCandidates = projectResourceFileCompactions?.candidateCount ?? 0;
  const projectResourceCompactionPlannedJobs = projectResourceFileCompactions?.plannedJobs ?? 0;
  const projectResourceCompactionQueuedJobs = projectResourceFileCompactions?.queuedJobs ?? 0;
  const projectResourceCompactionSkippedJobs = projectResourceFileCompactions?.skippedJobs ?? 0;
  const projectResourceBlobCleanupCandidates = projectResourceFileBlobCleanups?.candidateCount ?? 0;
  const projectResourceBlobCleanupPlannedJobs = projectResourceFileBlobCleanups?.plannedJobs ?? 0;
  const projectResourceBlobCleanupQueuedJobs = projectResourceFileBlobCleanups?.queuedJobs ?? 0;
  const projectResourceBlobCleanupSkippedJobs = projectResourceFileBlobCleanups?.skippedJobs ?? 0;
  const archivedProjectResourcePurgeEligibleRows = archivedProjectResourcePurge?.eligibleRows ?? 0;
  const archivedProjectResourcePurgeCandidates = archivedProjectResourcePurge?.candidates?.length ?? 0;
  const projectionCompactionCandidates = projectionCompactions?.candidateCount ?? 0;
  const projectionCompactionPlannedJobs = projectionCompactions?.plannedJobs ?? 0;
  const projectionCompactionQueuedJobs = projectionCompactions?.queuedJobs ?? 0;
  const projectionCompactionSkippedJobs = projectionCompactions?.skippedJobs ?? 0;

  if (storageStatus && storageStatus !== "ok") {
    addFinding(findings, storageStatus === "critical" ? "critical" : "attention", "storage_status", `storage status is ${storageStatus}`);
  }
  if (physicalStorage?.summary?.status === "attention") {
    addFinding(
      findings,
      "attention",
      "physical_storage_maintenance",
      physicalStorage.summary.failedChildren > 0
        ? "one or more physical storage maintenance stages failed"
        : "physical storage diagnostics found reclaim candidates; pass --maintain-physical-storage with --yes to apply bounded maintenance"
    );
  }
  if (capacity?.status && capacity.status !== "ok") {
    addFinding(
      findings,
      capacity.status === "critical" ? "critical" : "attention",
      "capacity_status",
      `capacity status is ${capacity.status}`
    );
  }
  if (materializations?.status && materializations.status !== "ok") {
    addFinding(
      findings,
      materializations.status === "critical" ? "critical" : "attention",
      "materialization_queue_status",
      `materialization queue status is ${materializations.status}`
    );
  }
  if (projections?.status && projections.status !== "ok") {
    addFinding(
      findings,
      projections.status === "critical" ? "critical" : "attention",
      "projection_health_status",
      `projection health status is ${projections.status}`
    );
  }
  if (locks?.status && locks.status !== "ok") {
    addFinding(
      findings,
      locks.status === "critical" ? "critical" : "attention",
      "lock_status",
      `lock status is ${locks.status}`
    );
  }
  if (queryPlans?.status && queryPlans.status !== "ok") {
    addFinding(findings, "attention", "query_plan_status", `query-plan status is ${queryPlans.status}`);
  }
  if (projectResourceCompactionPlannedJobs > 0 && !projectResourceFileCompactions?.enabled) {
    addFinding(
      findings,
      "attention",
      "project_resource_compaction_enqueue_available",
      "storage diagnostics found project-resource file compaction candidates; pass --enqueue-project-resource-compactions with --yes to queue background jobs"
    );
  } else if (projectResourceCompactionPlannedJobs > 0 && projectResourceFileCompactions?.mode === "dry-run") {
    addFinding(
      findings,
      "attention",
      "project_resource_compaction_enqueue_dry_run",
      "dry-run found project-resource file compaction candidates that would be queued with --yes"
    );
  }
  if (projectResourceBlobCleanupPlannedJobs > 0 && !projectResourceFileBlobCleanups?.enabled) {
    addFinding(
      findings,
      "attention",
      "project_resource_blob_cleanup_enqueue_available",
      "storage diagnostics found project-resource blob cleanup candidates; pass --enqueue-project-resource-blob-cleanups with --yes to queue background jobs"
    );
  } else if (projectResourceBlobCleanupPlannedJobs > 0 && projectResourceFileBlobCleanups?.mode === "dry-run") {
    addFinding(
      findings,
      "attention",
      "project_resource_blob_cleanup_enqueue_dry_run",
      "dry-run found project-resource blob cleanup candidates that would be queued with --yes"
    );
  }
  if (!run.execute && archivedProjectResourcePurgeCandidates > 0) {
    addFinding(
      findings,
      "attention",
      "archived_project_resource_purge_available",
      "dry-run found archived project resources older than the purge retention window"
    );
  }
  if (projectionCompactionPlannedJobs > 0 && !projectionCompactions?.enabled) {
    addFinding(
      findings,
      "attention",
      "projection_compaction_enqueue_available",
      "storage diagnostics found projection compaction candidates; pass --enqueue-projection-compactions with --yes to queue background jobs"
    );
  } else if (projectionCompactionPlannedJobs > 0 && projectionCompactions?.mode === "dry-run") {
    addFinding(
      findings,
      "attention",
      "projection_compaction_enqueue_dry_run",
      "dry-run found projection compaction candidates that would be queued with --yes"
    );
  }
  if (retention?.status === "partial") {
    addFinding(findings, "critical", "retention_partial", "retention enforcement stopped before all eligible stale rows were deleted");
  }
  if (executionPayloadBlobGc?.status === "partial") {
    addFinding(findings, "critical", "execution_payload_blob_gc_partial", "execution payload blob GC exhausted its bounded batches before draining eligible orphans");
  }
  if (executionPayloadBlobGc?.status === "busy") {
    addFinding(findings, "attention", "execution_payload_blob_gc_busy", "another execution payload blob GC run holds the advisory lock");
  }
  if (!run.execute && (executionPayloadBlobGc?.candidateRows ?? 0) > 0) {
    addFinding(findings, "attention", "execution_payload_blob_gc_apply_available", "dry-run found execution payload blobs that are unreferenced beyond the safety grace window");
  }
  if (!run.execute && retentionEligibleFamilies > 0) {
    addFinding(findings, "attention", "retention_apply_available", "dry-run found stale rows eligible for bounded retention enforcement");
  }
  if (retentionSkippedRows > 0) {
    addFinding(findings, "attention", "retention_skipped_rows", "dry-run found stale rows skipped by family filters or core-ledger guardrails");
  }
  if (partitionParentRebuildFamilies > 0) {
    addFinding(findings, "critical", "partition_parent_rebuild", "one or more partition families still require parent-table rebuild review");
  }
  if (!run.execute && partitionChildPartitions > 0) {
    addFinding(findings, "attention", "partition_child_partitions_apply_available", "dry-run found missing child partition ranges eligible for safe maintenance");
  }
  if (run.execute && partitionStatements > 0 && partitionExecutedStatements !== partitionStatements) {
    addFinding(findings, "critical", "partition_child_partition_apply_incomplete", "partition child maintenance did not execute every planned statement");
  }

  const status = findings.some((finding) => finding.severity === "critical")
    ? "critical"
    : findings.length
      ? "attention"
      : "ok";

  return {
    status,
    execute: Boolean(run.execute),
    storageStatus: storageStatus ?? "skipped",
    physicalStorageStatus: physicalStorage?.summary?.status ?? "skipped",
    physicalStorageMode: physicalStorage?.summary?.mode ?? "skipped",
    physicalStorageCandidates: physicalStorage?.summary?.candidates ?? 0,
    physicalStorageFailedChildren: physicalStorage?.summary?.failedChildren ?? 0,
    physicalStorageReclaimedBytes: physicalStorage?.summary?.reclaimedBytes ?? 0,
    capacityStatus: capacity?.status ?? "skipped",
    capacityTableStatus: capacity?.summary?.tableStatus ?? "skipped",
    capacityIndexStatus: capacity?.summary?.indexStatus ?? "skipped",
    capacitySlowQueryStatus: capacity?.summary?.slowQueryStatus ?? "skipped",
    capacitySlowQueryEffectiveStatus: capacity?.summary?.slowQueryEffectiveStatus ?? "skipped",
    capacityWatchedTables: capacity?.summary?.watchedTables ?? 0,
    capacityAttentionTables: capacity?.summary?.attentionTables ?? 0,
    capacityCriticalTables: capacity?.summary?.criticalTables ?? 0,
    capacityAttentionIndexes: capacity?.summary?.attentionIndexes ?? 0,
    capacityCriticalIndexes: capacity?.summary?.criticalIndexes ?? 0,
    capacityUnusedLargeIndexes: capacity?.summary?.unusedLargeIndexes ?? 0,
    capacityPgStatStatementsAvailable: capacity?.summary?.pgStatStatementsAvailable ?? false,
    retentionStatus: retention?.status ?? "skipped",
    retentionMode: retention?.mode ?? "skipped",
    retentionEligibleFamilies,
    retentionEstimatedTargetRows: retention?.plan?.estimatedTargetRows ?? 0,
    retentionEstimatedSkippedRows: retentionSkippedRows,
    retentionDeletedRows: retention?.deletedRows ?? 0,
    executionPayloadBlobGcStatus: executionPayloadBlobGc?.status ?? "skipped",
    executionPayloadBlobGcMode: executionPayloadBlobGc?.mode ?? "skipped",
    executionPayloadBlobGcCandidateRows: executionPayloadBlobGc?.candidateRows ?? 0,
    executionPayloadBlobGcCandidateLogicalBytes: executionPayloadBlobGc?.candidateLogicalBytes ?? 0,
    executionPayloadBlobGcDeletedRows: executionPayloadBlobGc?.deletedRows ?? 0,
    executionPayloadBlobGcDeletedLogicalBytes: executionPayloadBlobGc?.deletedLogicalBytes ?? 0,
    executionPayloadBlobGcTruncated: executionPayloadBlobGc?.truncated ?? false,
    partitionStatus: partitionMaintenance?.status ?? "skipped",
    partitionParentRebuildFamilies,
    partitionDeferredParentRebuildFamilies,
    partitionChildPartitions,
    partitionStatements,
    partitionExecutedStatements,
    materializationQueueStatus: materializations?.status ?? "skipped",
    materializationQueueJobs: materializations?.summary?.jobs ?? 0,
    materializationQueueQueuedJobs: materializations?.summary?.queuedJobs ?? 0,
    materializationQueueRunningJobs: materializations?.summary?.runningJobs ?? 0,
    materializationQueueExpiredRunningJobs: materializations?.summary?.expiredRunningJobs ?? 0,
    materializationQueueFailedJobs: materializations?.summary?.failedJobs ?? 0,
    materializationQueueOldestQueuedAgeMs: materializations?.summary?.oldestQueuedAgeMs,
    projectionHealthStatus: projections?.status ?? "skipped",
    projectionHealthProjections: projections?.summary?.projections ?? 0,
    projectionHealthLagging: projections?.summary?.lagging ?? 0,
    projectionHealthStaleLeases: projections?.summary?.staleLeases ?? 0,
    projectionHealthActiveLeases: projections?.summary?.activeLeases ?? 0,
    projectionHealthPendingTransactions: projections?.summary?.pendingTransactions ?? 0,
    projectionHealthMaxPendingTransactions: projections?.summary?.maxPendingTransactions ?? 0,
    lockStatus: locks?.status ?? "skipped",
    lockWaitingLocks: locks?.summary?.waitingLocks ?? 0,
    lockWaitingRelationLocks: locks?.summary?.waitingRelationLocks ?? 0,
    lockWaitingAdvisoryLocks: locks?.summary?.waitingAdvisoryLocks ?? 0,
    lockActiveTransactions: locks?.summary?.activeTransactions ?? 0,
    lockLongTransactions: locks?.summary?.longTransactions ?? 0,
    lockCriticalLongTransactions: locks?.summary?.criticalLongTransactions ?? 0,
    lockIdleInTransaction: locks?.summary?.idleInTransaction ?? 0,
    lockCriticalIdleInTransaction: locks?.summary?.criticalIdleInTransaction ?? 0,
    queryPlanStatus: queryPlans?.status ?? "skipped",
    queryPlanCheckedQueries: queryPlans?.summary?.checkedQueries ?? 0,
    queryPlanOkQueries: queryPlans?.summary?.okQueries ?? 0,
    queryPlanAttentionQueries: queryPlans?.summary?.attentionQueries ?? 0,
    projectResourceCompactionStatus: projectResourceFileCompactions?.status ?? "skipped",
    projectResourceCompactionMode: projectResourceFileCompactions?.mode ?? "skipped",
    projectResourceCompactionCandidates,
    projectResourceCompactionPlannedJobs,
    projectResourceCompactionQueuedJobs,
    projectResourceCompactionSkippedJobs,
    projectResourceBlobCleanupStatus: projectResourceFileBlobCleanups?.status ?? "skipped",
    projectResourceBlobCleanupMode: projectResourceFileBlobCleanups?.mode ?? "skipped",
    projectResourceBlobCleanupCandidates,
    projectResourceBlobCleanupPlannedJobs,
    projectResourceBlobCleanupQueuedJobs,
    projectResourceBlobCleanupSkippedJobs,
    archivedProjectResourcePurgeStatus: archivedProjectResourcePurge?.status ?? "skipped",
    archivedProjectResourcePurgeMode: archivedProjectResourcePurge?.mode ?? "skipped",
    archivedProjectResourcePurgeEligibleRows,
    archivedProjectResourcePurgeCandidates,
    archivedProjectResourcePurgePurgedResources: archivedProjectResourcePurge?.purgedResources ?? 0,
    archivedProjectResourcePurgeDeletedRows: archivedProjectResourcePurge?.deletedRows ?? 0,
    projectionCompactionStatus: projectionCompactions?.status ?? "skipped",
    projectionCompactionMode: projectionCompactions?.mode ?? "skipped",
    projectionCompactionCandidates,
    projectionCompactionPlannedJobs,
    projectionCompactionQueuedJobs,
    projectionCompactionSkippedJobs,
    findings
  };
}
