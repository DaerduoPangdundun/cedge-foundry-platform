import {
  atomicPersistenceWriteFiles,
  genericPersistenceAllowedPrefixes,
  strictPersistenceFallbackFiles
} from './persistence_checks_shared.mjs';

export function checkPersistenceProjectionFallbackBoundary(file, source, errors) {
  if (file === "apps/api/src/platform/objects/platform_object_index_materialization.ts") {
    for (const token of [
      "atomicOperations: [{",
      "automaticObjectIndexCompactionJob(job, result.snapshotId",
      "kind: \"object_index_compaction\"",
      "materializationId: \"object-index:retention\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: every Object Index rebuild must atomically queue bounded retention compaction (${token})`);
      }
    }
    if (source.includes("...(!job.target.projectId ?")) {
      errors.push(`${file}: project Object Index rebuilds must not skip tenant snapshot compaction scheduling`);
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/useSourceLivePageController.ts") {
    for (const token of [
      "fallbackSyncIdsForConnectorObjectRefs",
      "connectorSyncProfiles",
      "connectorObjectRefPatternMatches",
      "connectors/windchill/manifest",
      "connectors/codebeamer/manifest",
      "sourceDetail.syncs[0]"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: connector object sync ownership must come from the discovery contract, not frontend profile inference (${token})`);
      }
    }
    for (const token of ["uniqueSyncIds(syncPaneResources)", "resource.syncId"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: selected connector sync execution must consume authoritative discovery sync ids (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_writes.ts") {
    for (const token of [
      "update platform_data_connection_mirror_schema_reviews",
      "status = 'superseded'",
      "status = 'pending'",
      "run_id <> $11",
      "Superseded by a newer successful mirror checkpoint generation."
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ready mirror checkpoints must supersede stale pending schema reviews atomically (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_write_batch.ts") {
    for (const token of [
      "contiguousOperations",
      "sameTenant",
      "contiguousEventAppends",
      "contiguousTransactionAppends",
      "contiguousObjectSetUpserts",
      "contiguousSavedObjectSetUpserts",
      "contiguousWorkflowLineageRelationshipUpserts",
      "contiguousWorkflowLineageRemovedEdgeUpserts"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL writeBatch segmentation must stay in the dedicated helper module (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/platform_projection_runner.ts") {
    for (const token of [
      "runPlatformProjectionBatch",
      "claimProjectionBatch",
      "completeProjectionBatch",
      "releaseProjectionLease",
      "status: \"empty\"",
      "status: completed ? \"completed\" : \"lost_lease\"",
      "snapshotTransactionId: lastTransaction.transactionId",
      "checkpointSeq: lastTransaction.transactionSeq"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: projection runner must preserve token-guarded claim/process/complete semantics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/platform_dataset_kernel_read_plan_row_events.ts") {
    for (const token of [
      "PLATFORM_DATASET_KERNEL_ROW_EVENT_PAGE_MAX = 500",
      "governedRowEventPageLimit(requestedLimit)",
      "listPlatformDatasetKernelPrimitiveRecordPages",
      '"row_event"',
      "{ pageSize: limit, maxRecords: limit + 1 }",
      "const hasMore = records.length > limit",
      "records.slice(0, limit)",
      "encodePersistenceRecordCursor(visibleRecords[visibleRecords.length - 1])",
      "...(cursor ? { cursor } : {})",
      "nextCursor?: string"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed Dataset Kernel row-event reads must expose a hard-bounded cursor page (${token})`);
      }
    }
    if (source.includes("listPlatformDatasetKernelPrimitiveRecordPages") && !source.includes("maxRecords: limit + 1")) {
      errors.push(`${file}: governed Dataset Kernel row-event reads must not accumulate an unbounded transaction result`);
    }
  }
  if (file === "apps/api/src/core/persistence/platform_dataset_kernel_primitive_reader.ts" && source.includes("listPlatformDatasetKernelPrimitiveRecordPages")) {
    for (const token of [
      "maxRecords: number",
      "encodePersistenceRecordCursor(page[page.length - 1])",
      "...(cursor ? { cursor } : {})",
      "page.length < Math.min(pageSize, remaining)",
      "seenCursors",
      "nextCursor === cursor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared Dataset Kernel primitive pagination must preserve cursor progress and bounded pages (${token})`);
      }
    }
    if (/function boundedPrimitiveMaxRecords\(value:\s*number\s*\|\s*undefined\)/.test(source)) {
      errors.push(`${file}: shared Dataset Kernel primitive pagination must not restore an unbounded maxRecords default`);
    }
  }
  if (file === "apps/api/src/platform/projects/platform_projects.ts" && source.includes("listResourceReleaseExecutions")) {
    for (const token of [
      "subjectId: releaseId",
      "afterSeq",
      "page.length < 1000",
      "seenSequences"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project resource release execution history must use subject-scoped transaction keyset pages (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/platform_dataset_kernel_repair_inventory.ts") {
    for (const token of [
      "listAllPersistenceRecords<PlatformDatasetKernelRepairDispatchReceipt>",
      "listAllPersistenceRecords<PlatformDatasetKernelRepairReviewLifecycleRecord>",
      "listAllPersistenceRecords<PlatformDatasetKernelRepairReviewExternalReferenceRecord>",
      "boundedRepairInventoryReceiptLimit",
      "receipts: receipts.slice(0, receiptLimit)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Kernel repair inventory must scan all repair records for state while only limiting returned receipt samples (${token})`);
      }
    }
    if (/persistence\.listRecords<PlatformDatasetKernelRepair(?:DispatchReceipt|ReviewLifecycleRecord|ReviewExternalReferenceRecord)>[\s\S]{0,350}limit:\s*query\.limit\s*\?\?\s*20/.test(source)) {
      errors.push(`${file}: Dataset Kernel repair inventory must not compute repair state from the caller display limit`);
    }
  }
  if (file === "apps/api/src/core/persistence/platform_dataset_kernel_projection_ledger_reader.ts") {
    for (const token of [
      "listAllPlatformDatasetKernelProjectionLedgerEntries",
      "boundedProjectionLedgerPageLimit",
      "page[page.length - 1]?.transactionSeq",
      "seenAfterSeq"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Kernel projection ledger inventory reads must drain transaction pages by transactionSeq (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/platform_dataset_kernel_projection_ledger_scan.ts") {
    for (const token of [
      "visitAllPlatformDatasetKernelProjectionLedgerPages",
      "seenAfterSeq",
      "page[page.length - 1]?.transactionSeq",
      "await visit(page)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Kernel projection ledger streaming must visit every cursor page without global materialization (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/platform_dataset_kernel_publish_inventory_projection.ts") {
    for (const token of [
      "createPlatformDatasetKernelPublishInventoryAccumulator",
      "for (const item of items) accumulator.add(item)",
      "return accumulator.result()"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Kernel publish inventory projection must use the bounded streaming accumulator (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/platform_dataset_kernel_publish_inventory_accumulator.ts") {
    for (const token of [
      "itemCount += 1",
      "items.length < boundedItemLimit",
      "repairIntentCount: repairIntents.length",
      "attentionCount = itemCount - readyCount"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Kernel publish inventory accumulator must preserve exact state while bounding returned samples (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/platform_dataset_kernel_governed_inventory_reader.ts") {
    for (const token of [
      "persistence.datasetKernelProjectionHeads",
      "visitAllPlatformDatasetKernelProjectionHeadPages",
      "visitAllPlatformDatasetKernelProjectionLedgerPages",
      "createPlatformDatasetKernelPublishInventoryAccumulator",
      "for (const entry of page)",
      "const result = accumulator.result()",
      'query.publishProofMode === "projection-head"',
      'proofMode: "governed-active-view"',
      'proofMode: "projection-head"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed Dataset Kernel publish inventory must stream all ledger pages and only retain bounded samples (${token})`);
      }
    }
    if (source.includes("listAllPlatformDatasetKernelProjectionLedgerEntries") || source.includes("Promise.all(entries.map")) {
      errors.push(`${file}: governed Dataset Kernel publish inventory must not materialize or concurrently validate the complete ledger`);
    }
  }
  if (file === "apps/api/src/core/persistence/platform_dataset_kernel_read_planner.ts") {
    for (const token of [
      'export type PlatformDatasetKernelReadPlanProofMode = "full" | "projection_head"',
      'plan.proofMode === "projection_head"',
      "persistence.datasetKernelProjectionHeads?.getLatest",
      'head.projectionStatus !== "ready"',
      "activeView.transactionId !== head.datasetTransactionId",
      "projectionHeadRead ?? await readPlatformDatasetKernelGovernedActiveViewPlan"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Kernel metadata proof must use a bounded projection head and fall back to the full proof chain on disagreement (${token})`);
      }
    }
  }
  if (new Set([
    "apps/api/src/asset_graph/platform_asset_graph.ts",
    "apps/api/src/workflow_lineage/workflow_lineage_service.ts",
    "apps/api/src/data_connection/storage/mirror_dataset_store.ts",
    "apps/api/src/marketplace/core/marketplace.ts",
    "apps/api/src/core/persistence/platform_dataset_kernel_commit_gateway.ts",
    "apps/api/src/core/persistence/platform_materialization_worker.ts",
    "apps/api/src/platform/projects/platform_projects_helpers.ts",
    "apps/api/src/platform/logic/platform_logic_runs.ts",
    "apps/api/src/routes/ontology/ontology_route_kernel.ts"
  ]).has(file) && source.includes("planPlatformDatasetKernelGovernedActiveViewRead(") && !source.includes('{ proofMode: "projection_head" }')) {
    errors.push(`${file}: Dataset Kernel metadata-only reads must not load the complete row-event proof on the hot path`);
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_dataset_kernel.ts") {
    for (const token of [
      "from platform_dataset_kernel_projection_heads",
      "and dataset_id = $4",
      "and dataset_id > $4",
      "order by dataset_id asc",
      "queryPostgresTenant"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Dataset Kernel operational inventory must use tenant-scoped latest lightweight projection heads (${token})`);
      }
    }
    if (/\bfrom\s+platform_transactions\b/i.test(source)) {
      errors.push(`${file}: PostgreSQL Dataset Kernel projection head reads must not search immutable transaction JSON under RLS`);
    }
    if (/select\s+payload(?:\s|,)/i.test(source)) {
      errors.push(`${file}: PostgreSQL Dataset Kernel projection head reads must not return full historical projection payloads`);
    }
    if (/,\s*from\s+platform_transactions/i.test(source)) {
      errors.push(`${file}: PostgreSQL Dataset Kernel projection head SQL must not keep a trailing select-list comma`);
    }
  }
  if (file === "apps/api/schema/baseline/72_execution_kernel_logic_convergence.sql") {
    for (const token of [
      "platform_dataset_kernel_active_view_proof_idx",
      "platform_dataset_kernel_transaction_proof_idx",
      "platform_dataset_kernel_row_event_proof_idx",
      "payload #>> '{dataset,datasetId}'",
      "payload ->> 'transactionId'",
      "payload #>> '{source,provider}'"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Kernel governed proof reads must keep tenant-scoped expression indexes (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/platform_dataset_kernel_publish_inventory_reader.ts") {
    for (const token of [
      "visitAllPlatformDatasetKernelProjectionLedgerPages",
      "createPlatformDatasetKernelPublishInventoryAccumulator",
      "for (const entry of page)",
      "return accumulator.result()"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Kernel publish inventory must stream all ledger pages and only retain bounded samples (${token})`);
      }
    }
    if (source.includes("listAllPlatformDatasetKernelProjectionLedgerEntries")) {
      errors.push(`${file}: Dataset Kernel publish inventory must not materialize the complete ledger`);
    }
  }
  if (file === "apps/api/src/marketplace/installation/marketplace_installation_materialization.ts") {
    if (!source.includes('from "../core/marketplace_installation_repository.js"')) {
      errors.push(`${file}: Marketplace installation materialization must delegate current-state persistence to the dedicated repository module`);
    }
  }
  if (file === "apps/api/src/marketplace/core/marketplace_installation_repository.ts") {
    for (const token of [
      "requireMarketplaceExperiencePersistence",
      "listMarketplaceInstallationsPage",
      "MarketplaceInstallationCursor",
      "seenCursors.has(cursorKey)",
      "cursor = nextCursor",
      "marketplaceInstallationViewLockKey",
      "writeMarketplaceResourceInstallationTransaction"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace installation current-state reads must use dedicated persistence and paged cursors (${token})`);
      }
    }
    if (source.includes("listPlatformDatasetKernelGovernedRowEventsViaPlan")) {
      errors.push(`${file}: Marketplace installation current state must not be rebuilt from Dataset Kernel row events`);
    }
    if (/marketplaceInstallationsFromRowEvents|marketplaceInstallationFromRowEvent/.test(source)) {
      errors.push(`${file}: Marketplace installation current state must not keep row-event reconstruction helpers`);
    }
    if (/\.listMarketplaceInstallations\(/.test(source)) {
      errors.push(`${file}: Marketplace installation current-state reads must not stop at fixed-size installation lists`);
    }
    if (/listMarketplaceInstallationProjectionView|marketplaceInstallationActiveViewWith/.test(source)) {
      errors.push(`${file}: Marketplace installation writes must not rebuild active views from whole-project arrays`);
    }
  }
  if (file === "apps/api/src/marketplace/installation/marketplace_resource_installation_transaction.ts") {
    for (const token of [
      "kind: \"marketplace-installation.upsert\"",
      "summarizeMarketplaceInstallationView",
      "commitPlatformDatasetKernelProjectionWriteBatch",
      "writeBatch",
      "alreadyPublishedActiveView"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace resource transactions must atomically persist resources and recover lost commit acknowledgements (${token})`);
      }
    }
  }
  if (file === "apps/api/src/marketplace/core/marketplace_installation_reconciliation_scheduler.ts") {
    for (const token of [
      "reconcileInstallationIfChanged",
      "if (!result)",
      "this.state.pendingInstallations += 1"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace reconciliation polling must skip unchanged Dataset Kernel writes (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/platform_projection_workers.ts") {
    for (const token of [
      "PlatformProjectionWorkerService",
      "createPlatformProjectionWorkerService",
      "requirePlatformProjectionWorkerPersistence",
      "claimProjectionBatch",
      "completeProjectionBatch",
      "releaseProjectionLease",
      "listWorkers",
      "runWorker",
      "drain",
      "maxBatchesPerWorker",
      "status: \"error\"",
      "duplicate platform projection worker id"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: projection worker service must preserve registry, drain, and capability-guard semantics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/sync/source_mirror_worker.ts") {
    for (const token of [
      "listDueSourceMirrorCheckpoints",
      "sourceMirrorStore.listCheckpointsPage",
      "sourceMirrorStore.getCheckpoint(checkpoint.checkpointId",
      "runnableDueAtOrBefore: now",
      "limit: Math.min(500, Math.max(1, limit - checkpoints.length))",
      "seenCursors.has(cursorKey)",
      "cursor = nextCursor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source mirror checkpoint drains must request due runnable checkpoint pages from persistence (${token})`);
      }
    }
    if (/sourceMirrorStore\.listCheckpoints\s*\(/.test(source)) {
      errors.push(`${file}: Data Connection source mirror workers must not use fixed-window checkpoint lists for drains or exact reads`);
    }
  }
  if (file === "apps/api/src/data_connection/storage/source_mirror_store.ts") {
    for (const token of [
      "listStoredDataConnectionSourceMirrorsPage",
      "getCheckpoint(",
      "getStoredDataConnectionSourceMirrorCheckpoint",
      "audit.getSourceMirrorCheckpoint(namespace, checkpointId, filters)",
      "resolveStoredDataConnectionSourceMirrorCheckpointCursor",
      "audit.resolveSourceMirrorCheckpointCursor(namespace, options)",
      "requiredSourceMirrorCheckpointAuditPersistence",
      "listStoredDataConnectionSourceMirrorCheckpointsPage",
      "listStoredDataConnectionMirrorSchemaSnapshotsPage",
      "listSchemaSnapshotsPage"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source mirror record reads must retain page and exact persistence contracts (${token})`);
      }
    }
    for (const token of [
      "audit.summarizeSourceMirrorHealth(namespace, filters)",
      "audit.summarizeSourceMirrorGovernance(namespace, normalizedFilters)",
      "source mirror health aggregate is unavailable",
      "source mirror governance aggregate is unavailable"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source mirror summaries must use fail-closed persistence aggregates (${token})`);
      }
    }
    for (const forbidden of [
      "listAllDataConnectionSourceMirrors",
      "listAllDataConnectionSourceMirrorCheckpoints",
      "listAllDataConnectionMirrorSchemaReviews",
      "listAllDataConnectionMirrorSchemaSnapshots"
    ]) {
      if (source.includes(forbidden)) {
        errors.push(`${file}: Data Connection source mirror summaries must not retain full-history materialization (${forbidden})`);
      }
    }
    if (/listStoredDataConnectionSourceMirrors\(storage,\s*persistence,\s*500/.test(source)
      || /listStoredDataConnectionSourceMirrorCheckpoints\(storage,\s*persistence,\s*500/.test(source)
      || /listMirrorSchemaReviews\(namespace,\s*500/.test(source)
      || /listStoredDataConnectionMirrorSchemaSnapshots\(storage,\s*persistence,\s*500/.test(source)) {
      errors.push(`${file}: Data Connection source mirror aggregate summaries must not reconstruct summaries from fixed record windows`);
    }
    if (/\.listSourceMirrorCheckpoints\(namespace,\s*limit,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection source mirror checkpoint list wrappers must use page persistence`);
    }
    if (/\blistCheckpoints\s*\(limit\?:/.test(source) || source.includes("listStoredDataConnectionSourceMirrorCheckpoints(")) {
      errors.push(`${file}: Data Connection source mirror checkpoint storage must not retain the fixed-window list compatibility path`);
    }
    if (source.includes("return { checkpoints: [] }")) {
      errors.push(`${file}: Data Connection source mirror checkpoint reads must not silently replace missing persistence with an empty page`);
    }
    if (/\.listSourceMirrors\(namespace,\s*limit,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection source mirror list wrappers must use page persistence`);
    }
    if (/\.listMirrorSchemaSnapshots\(namespace,\s*limit,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection mirror schema snapshot list wrappers must use page persistence`);
    }
    for (const token of [
      "listRunsPage(options?: DataConnectionSourceMirrorRunPageOptions)",
      "summarizeRuns(filters?: DataConnectionSourceMirrorRunFilters)",
      "listStoredDataConnectionSourceMirrorRunsPage",
      "audit.listSourceMirrorRunsPage(namespace",
      "audit.summarizeSourceMirrorRuns(namespace, filters)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source mirror run storage must expose page and aggregate-summary contracts (${token})`);
      }
    }
    if (source.includes("listAllRuns") || source.includes("listAllStoredDataConnectionSourceMirrorRuns")) {
      errors.push(`${file}: Data Connection source mirror run storage must not rebuild summaries by loading full history`);
    }
    if (/\blistRuns\s*\(limit\?:/.test(source) || source.includes("listStoredDataConnectionSourceMirrorRuns(")) {
      errors.push(`${file}: Data Connection source mirror run storage must not retain the fixed-window list compatibility path`);
    }
  }
  if (file === "apps/api/src/data_connection/storage/mirror_schema_review_store.ts") {
    for (const token of [
      "listReviewsPage(options?: DataConnectionMirrorSchemaReviewPageOptions)",
      "summarizeReviews(filters?: DataConnectionMirrorSchemaReviewFilters)",
      "listStoredDataConnectionMirrorSchemaReviewsPage",
      "dataConnectionAudit.listMirrorSchemaReviewsPage(",
      "dataConnectionAudit.summarizeMirrorSchemaReviews("
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection mirror schema review storage must expose page and aggregate-summary contracts (${token})`);
      }
    }
    if (source.includes("listAllReviews") || source.includes("listAllStoredDataConnectionMirrorSchemaReviews")) {
      errors.push(`${file}: Data Connection mirror schema review storage must not rebuild summaries by loading full history`);
    }
    if (/\blistReviews\s*\(limit\?:/.test(source) || source.includes("listStoredDataConnectionMirrorSchemaReviews(")) {
      errors.push(`${file}: Data Connection mirror schema review storage must not retain the fixed-window list compatibility path`);
    }
    if (source.includes("listDataConnectionAuditRecords")) {
      errors.push(`${file}: Data Connection mirror schema review pages must use dedicated persistence without generic audit fallback reads`);
    }
  }
  if (file === "apps/api/src/data_connection/storage/sync_run_store.ts") {
    for (const token of [
      "listRunsPage(options?: DataConnectionSyncRunPageOptions)",
      "listStoredDataConnectionSyncRunsPage",
      "return audit.listSyncRunsPage(namespace, options)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync run storage must expose only the cursor-paged read contract (${token})`);
      }
    }
    if (/\blistRuns\s*\(/.test(source) || source.includes("listStoredDataConnectionSyncRuns(")) {
      errors.push(`${file}: Data Connection sync run storage must not retain the fixed-window listRuns compatibility path`);
    }
    if (source.includes("const { cursor: _cursor") || source.includes("return { runs }")) {
      errors.push(`${file}: Data Connection sync run storage must not silently discard a requested cursor in a fallback path`);
    }
    for (const token of [
      "listSnapshotsPage(options?: DataConnectionSyncSnapshotPageOptions)",
      "listStoredDataConnectionSyncSnapshotsPage",
      "return audit.listSyncSnapshotsPage(namespace, options)",
      "requiredSyncSnapshotAuditPersistence"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync snapshot storage must use one persisted cursor-paged source (${token})`);
      }
    }
    if (/\blistSnapshots\s*\(/.test(source) || source.includes("listPersistedDataConnectionAuditRecords") || source.includes("seenRunCursors")) {
      errors.push(`${file}: Data Connection sync snapshot storage must not retain run-materialization or fixed-window compatibility reads`);
    }
    if (source.includes("listAllSnapshots")) {
      errors.push(`${file}: Data Connection sync snapshot storage must not deserialize the full snapshot inventory to compute totals`);
    }
    for (const token of [
      "dataConnectionSyncRunAuditRecord(run)",
      "const { artifacts: _artifacts, ...auditRecord } = run",
      "run: persistedRun"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync run history must persist a status/provenance summary instead of duplicating durable snapshot artifacts (${token})`);
      }
    }
    for (const token of [
      "prepareWrite(",
      "scope?: DataConnectionProjectScope",
      "prepareDataConnectionRunWrite(registry, run, scope, storage)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: sync audit writes must expose operations for the owning mirror transaction (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/storage/operation_store.ts") {
    for (const token of [
      "listPage(options?: DataConnectionOperationPageOptions)",
      "listStoredDataConnectionOperationsPage",
      "return audit.listOperationsPage(namespace, options)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection operation storage must expose only the cursor-paged read contract (${token})`);
      }
    }
    if (/\blist\s*\(limit\?:/.test(source) || source.includes("listStoredDataConnectionOperations(")) {
      errors.push(`${file}: Data Connection operation storage must not retain the fixed-window list compatibility path`);
    }
  }
  if (file === "apps/api/src/data_connection/operations/operations.ts") {
    for (const token of [
      "store.listPage({",
      "...(cursor ? { cursor } : {})",
      "page.nextCursor",
      "right.finishedAt.localeCompare(left.finishedAt)",
      "right.operationId.localeCompare(left.operationId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection operation service must preserve stable cursor paging (${token})`);
      }
    }
    if (/store\.list\s*\(/.test(source) || source.includes("operationLimit * 2")) {
      errors.push(`${file}: Data Connection operation service must not rebuild pages from an oversized fixed window`);
    }
  }
  if (file === "apps/api/src/data_connection/storage/sync_schedule_store.ts") {
    for (const token of [
      "listPage(options?: DataConnectionSyncSchedulePageOptions)",
      "summarize?(options: DataConnectionSyncScheduleSummaryOptions)",
      "summarizeHealth?(options: DataConnectionSyncScheduleHealthSummaryOptions)",
      "listStoredDataConnectionSyncSchedulesPage",
      "summarizeStoredDataConnectionSyncSchedules",
      "summarizeStoredDataConnectionSyncScheduleHealth",
      "return audit.listSyncSchedulesPage(namespace, options)",
      "return audit.summarizeSyncSchedules(namespace, options)",
      "return audit.summarizeSyncScheduleHealth(namespace, options)",
      "requiredSyncScheduleAuditPersistence",
      "return (await audit.getSyncSchedule(namespace, scheduleId, filters)) ?? undefined"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync schedule storage must use page, aggregate-summary, health-summary, and exact-read contracts (${token})`);
      }
    }
    if (/\blist\s*\(limit\?:/.test(source) || source.includes("listStoredDataConnectionSyncSchedules(")) {
      errors.push(`${file}: Data Connection sync schedule storage must not retain the fixed-window list compatibility path`);
    }
    if (source.includes("return listStoredDataConnectionSyncSchedules(storage, persistence, 500") || source.includes(".find((schedule) => schedule.scheduleId === scheduleId)")) {
      errors.push(`${file}: Data Connection sync schedule storage must not fall back to fixed-window inventory scans`);
    }
  }
  if (file === "apps/api/src/data_connection/sync/runs.ts") {
    for (const token of [
      "store.listRunsPage({",
      "...(cursor ? { cursor } : {})",
      "page.nextCursor",
      "right.runId.localeCompare(left.runId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync run service must preserve stable cursor paging (${token})`);
      }
    }
    if (/store\.listRuns\s*\(/.test(source) || source.includes("boundedLimit * 2")) {
      errors.push(`${file}: Data Connection sync run service must not rebuild pages from an oversized fixed window`);
    }
    for (const token of [
      "store.listSnapshotsPage({",
      "total: page.total",
      "page.nextCursor",
      "right.snapshotId.localeCompare(left.snapshotId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync snapshot service must preserve product paging and full-inventory totals (${token})`);
      }
    }
    if (source.includes("store.listAllSnapshots") || source.includes("limitedSnapshots")) {
      errors.push(`${file}: Data Connection sync snapshot service must not deserialize a whole inventory to derive a page or total`);
    }
  }
  if (file === "apps/api/src/data_connection/storage/data_connection_audit_persistence.ts") {
    if (!source.includes("listSyncRunsPage(")) {
      errors.push(`${file}: Data Connection audit persistence must publish sync run cursor paging`);
    }
    if (/\blistSyncRuns\s*\(/.test(source)) {
      errors.push(`${file}: Data Connection audit persistence must not publish a fixed-window sync run list contract`);
    }
    if (!source.includes("listSyncSchedulesPage(")) {
      errors.push(`${file}: Data Connection audit persistence must publish sync schedule cursor paging`);
    }
    for (const token of [
      "summarizeSyncSchedules(",
      "summarizeSyncScheduleHealth(",
      "summarizeSourceMirrorRuns(",
      "summarizeMirrorSchemaReviews(",
      "summarizeSourceMirrorHealth(",
      "summarizeSourceMirrorGovernance(",
      "resolveSourceMirrorCheckpointCursor(",
      "summarizeWriteBackProposals(",
      "listWriteBackProposalCandidates("
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection audit persistence must publish database aggregate summaries (${token})`);
      }
    }
    if (/summarizeSourceMirror(?:Health|Governance)\?\s*\(/.test(source)) {
      errors.push(`${file}: Data Connection source mirror health and governance aggregates must be required persistence contracts`);
    }
    if (/\blistSyncSchedules\s*\(/.test(source)) {
      errors.push(`${file}: Data Connection audit persistence must not publish a fixed-window sync schedule list contract`);
    }
    if (!source.includes("listOperationsPage(")) {
      errors.push(`${file}: Data Connection audit persistence must publish operation cursor paging`);
    }
    if (/\blistOperations\s*\(/.test(source)) {
      errors.push(`${file}: Data Connection audit persistence must not publish a fixed-window operation list contract`);
    }
    if (!source.includes("listSyncSnapshotsPage(")) {
      errors.push(`${file}: Data Connection audit persistence must publish sync snapshot cursor paging`);
    }
    if (!source.includes("interface DataConnectionSyncSnapshotPage") || !source.includes("totalMode: \"exact\" | \"lower_bound\";")) {
      errors.push(`${file}: Data Connection sync snapshot pages must make exact versus lower-bound totals explicit`);
    }
    if (/\blistSyncSnapshots\s*\(/.test(source)) {
      errors.push(`${file}: Data Connection audit persistence must not publish a fixed-window sync snapshot list contract`);
    }
    if (!source.includes("listSourceMirrorRunsPage(")) {
      errors.push(`${file}: Data Connection audit persistence must publish source mirror run cursor paging`);
    }
    if (/\blistSourceMirrorRuns\s*\(/.test(source)) {
      errors.push(`${file}: Data Connection audit persistence must not publish a fixed-window source mirror run list contract`);
    }
    if (!source.includes("listSourceMirrorCheckpointsPage(") || !source.includes("getSourceMirrorCheckpoint(")) {
      errors.push(`${file}: Data Connection audit persistence must publish page and exact source mirror checkpoint reads`);
    }
    if (/\blistSourceMirrorCheckpoints\s*\(/.test(source)) {
      errors.push(`${file}: Data Connection audit persistence must not publish a fixed-window source mirror checkpoint list contract`);
    }
    if (!source.includes("listMirrorSchemaReviewsPage(") || !source.includes("getMirrorSchemaReview(")) {
      errors.push(`${file}: Data Connection audit persistence must publish page and exact mirror schema review reads`);
    }
    if (/\blistMirrorSchemaReviews\s*\(/.test(source)) {
      errors.push(`${file}: Data Connection audit persistence must not publish a fixed-window mirror schema review list contract`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_audit.ts") {
    for (const token of [
      "async summarizeSyncSchedules(",
      "async summarizeSyncScheduleHealth(",
      "async summarizeSourceMirrorRuns(",
      "async summarizeMirrorSchemaReviews(",
      "async summarizeSourceMirrorHealth(",
      "async summarizeSourceMirrorGovernance(",
      "async resolveSourceMirrorCheckpointCursor(",
      "async summarizeWriteBackProposals(",
      "async listWriteBackProposalCandidates(",
      "payload ->> 'replayFromCheckpoint'",
      "group by 1",
      "limit 2",
      "count(*)::bigint as total",
      "appendDataConnectionSecurityAccessFilter(",
      "postgresSummaryInteger("
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Data Connection summaries must stay aggregate, access-filtered, and safe-integer checked (${token})`);
      }
    }
    for (const token of [
      "async listOperationsPage(",
      "DATA_CONNECTION_OPERATION_EXECUTION_KIND",
      "dataConnectionOperationExecutionId(options.cursor.operationId)",
      "finished_at < $${finishedAtParam}::timestamptz",
      "execution_id < $${executionIdParam}",
      "from platform_execution_records",
      "order by finished_at desc, execution_id desc",
      "params.push(limit + 1)",
      "nextCursor: { finishedAt: iso(last.finished_at), operationId: lastRecord.operationId }"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Data Connection operation paging must keep stable keyset SQL (${token})`);
      }
    }
    if (/async listOperations\s*\(/.test(source)) {
      errors.push(`${file}: PostgreSQL Data Connection audit must not retain the fixed-window operation list method`);
    }
    if (/async listSyncSnapshots\s*\(/.test(source)) {
      errors.push(`${file}: PostgreSQL Data Connection audit must not retain the fixed-window sync snapshot list method`);
    }
    for (const token of [
      "params.push(limit + 1)",
      "const pageRows = result.rows",
      "const hasMore = pageRows.length > limit",
      "total: pageRows.length",
      "totalMode: options.cursor || hasMore ? \"lower_bound\" : \"exact\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Data Connection sync snapshot hot pages must preserve limit-plus-one keyset pagination and explicit lower-bound totals (${token})`);
      }
    }
    if (/with scoped_total as|count\(\*\)/i.test(source.slice(source.indexOf("async listSyncSnapshotsPage("), source.indexOf("async listSyncSchedulesPage(")))) {
      errors.push(`${file}: PostgreSQL Data Connection sync snapshot hot pages must not run exact total scans`);
    }
    for (const token of [
      "async listSourceMirrorRunsPage(",
      "DATA_CONNECTION_SOURCE_MIRROR_RUN_EXECUTION_KIND",
      "dataConnectionSourceMirrorRunExecutionId(options.cursor.runId)",
      "started_at < $${startedAtParam}::timestamptz",
      "execution_id < $${executionIdParam}",
      "from platform_execution_records",
      "order by started_at desc, execution_id desc",
      "nextCursor: { startedAt: iso(last.started_at), runId: lastRecord.runId }"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Data Connection source mirror run paging must keep stable keyset SQL (${token})`);
      }
    }
    if (/async listSourceMirrorRuns\s*\(/.test(source)) {
      errors.push(`${file}: PostgreSQL Data Connection audit must not retain the fixed-window source mirror run list method`);
    }
    for (const token of [
      "async listSourceMirrorCheckpointsPage(",
      "async getSourceMirrorCheckpoint(",
      "nextCursor: { dueAt: iso(last.due_at), checkpointId: String(last.checkpoint_id) }"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Data Connection source mirror checkpoint reads must keep page and exact SQL contracts (${token})`);
      }
    }
    if (/async listSourceMirrorCheckpoints\s*\(/.test(source)) {
      errors.push(`${file}: PostgreSQL Data Connection audit must not retain the fixed-window source mirror checkpoint list method`);
    }
    for (const token of [
      "async listMirrorSchemaReviewsPage(",
      "async getMirrorSchemaReview(",
      "requested_at < $${requestedAtParam}::timestamptz",
      "review_id < $${reviewIdParam}",
      "nextCursor: { requestedAt: iso(last.requested_at), reviewId: String(last.review_id) }"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Data Connection mirror schema review reads must keep page and exact SQL contracts (${token})`);
      }
    }
    if (/async listMirrorSchemaReviews\s*\(/.test(source)) {
      errors.push(`${file}: PostgreSQL Data Connection audit must not retain the fixed-window mirror schema review list method`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_mirror_dataset.ts") {
    for (const token of [
      "async listRowsPage(",
      "params.push(limit + 1)",
      "order by updated_at desc, row_id asc",
      "const hasMore = pageRows.length > limit",
      "total: pageRows.length",
      "totalMode: options.cursor || hasMore ? \"lower_bound\" : \"exact\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Data Connection mirrored-row hot pages must preserve limit-plus-one keyset pagination and lower-bound totals (${token})`);
      }
    }
    if (/with scoped_total as|count\(\*\)/i.test(source)) {
      errors.push(`${file}: PostgreSQL Data Connection mirrored-row hot pages must not run exact total scans`);
    }
    if (source.includes("summaryResult = await queryPostgresTenant")) {
      errors.push(`${file}: PostgreSQL Data Connection mirrored-row page summary and rows must not use separate database snapshots`);
    }
  }
  if (file === "apps/api/src/platform/sql-studio/platform_sql_studio_mirror_tables.ts") {
    for (const token of ["audit.listSourceMirrorCheckpointsPage(namespace", "checkpoints.push(checkpoint)", "page.nextCursor", "return checkpoints"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio mirrored table discovery must consume every source mirror checkpoint page (${token})`);
      }
    }
    if (/audit\.listSourceMirrorCheckpoints\s*\(/.test(source)) {
      errors.push(`${file}: SQL Studio must not call the fixed-window source mirror checkpoint persistence method`);
    }
  }
  if (file === "apps/api/src/routes/data_connection_sync_routes.ts"
    || (file === "apps/api/src/routes/data_connection.ts" && (
      source.includes("dataConnectionSyncRunCursorFromUrl(")
      || source.includes("dataConnectionSyncScheduleCursorFromUrl(")
      || source.includes("dataConnectionOperationCursorFromUrl(")
      || source.includes("dataConnectionSyncSnapshotCursorFromUrl(")
      || source.includes("controller.runs(")
      || source.includes("controller.syncSchedules(")
      || source.includes("controller.operations(")
      || source.includes("controller.snapshots(")
    ))) {
    for (const token of [
      "dataConnectionSyncRunCursorFromUrl(url)",
      'optionalQueryString(url, "cursorStartedAt")',
      'optionalQueryString(url, "cursorRunId")',
      "cursorStartedAt and cursorRunId must be provided together"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync run routes must parse the complete shared cursor (${token})`);
      }
    }
    for (const token of [
      "dataConnectionSyncScheduleCursorFromUrl(url)",
      'optionalQueryString(url, "cursorNextRunAt")',
      'optionalQueryString(url, "cursorScheduleId")',
      "cursorNextRunAt and cursorScheduleId must be provided together"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync schedule routes must parse the complete shared cursor (${token})`);
      }
    }
    for (const token of [
      "dataConnectionOperationCursorFromUrl(url)",
      'optionalQueryString(url, "cursorFinishedAt")',
      'optionalQueryString(url, "cursorOperationId")',
      "cursorFinishedAt and cursorOperationId must be provided together"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection operation routes must parse the complete shared cursor (${token})`);
      }
    }
    for (const token of [
      "dataConnectionSyncSnapshotCursorFromUrl(url)",
      'optionalQueryString(url, "cursorSnapshotFinishedAt")',
      'optionalQueryString(url, "cursorSnapshotId")',
      "cursorSnapshotFinishedAt and cursorSnapshotId must be provided together"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync snapshot routes must parse the complete shared cursor (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/data_connection_source_mirror_routes.ts"
    && (source.includes("dataConnectionSourceMirrorRunScopeFromUrl(")
      || source.includes("dataConnectionMirrorSchemaReviewScopeFromUrl(")
      || (source.includes("dataConnectionSourceMirrorFiltersFromUrl(")
        && !source.includes("dataConnectionSourceMirrorHealthScopeFromUrl(")))) {
    for (const token of [
      "dataConnectionSourceMirrorRunCursorFromUrl(url)",
      'optionalQueryString(url, "cursorMirrorRunStartedAt")',
      'optionalQueryString(url, "cursorMirrorRunId")',
      "cursorMirrorRunStartedAt and cursorMirrorRunId must be provided together"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source mirror run routes must parse the complete shared cursor (${token})`);
      }
    }
    for (const token of [
      "dataConnectionMirrorSchemaReviewCursorFromUrl(url)",
      'optionalQueryString(url, "cursorReviewRequestedAt")',
      'optionalQueryString(url, "cursorReviewId")',
      "cursorReviewRequestedAt and cursorReviewId must be provided together"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection mirror schema review routes must parse the complete shared cursor (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/data_connection_responses.ts") {
    for (const token of [
      "export interface DataConnectionSyncRunCursor",
      "extends PageEnvelope<DataConnectionSyncRunRecord, DataConnectionSyncRunCursor>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync run responses must publish the required shared page contract (${token})`);
      }
    }
    for (const token of [
      "export interface DataConnectionOperationCursor",
      "extends PageEnvelope<DataConnectionOperationRecord, DataConnectionOperationCursor>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection operation responses must publish the required shared page contract (${token})`);
      }
    }
    for (const token of [
      "export interface DataConnectionSyncSnapshotCursor",
      "extends PageEnvelope<DataConnectionSyncSnapshot, DataConnectionSyncSnapshotCursor>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync snapshot responses must publish the required shared page contract (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/data_connection_operations.ts") {
    for (const token of [
      "export interface DataConnectionSyncScheduleCursor",
      "extends PageEnvelope<DataConnectionSyncScheduleRecord, DataConnectionSyncScheduleCursor>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync schedule responses must publish the required shared page contract (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/data_connection_mirror.ts") {
    for (const token of [
      "export interface DataConnectionSourceMirrorRunCursor",
      "extends PageEnvelope<DataConnectionSourceMirrorRunRecord, DataConnectionSourceMirrorRunCursor>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source mirror run responses must publish the required shared page contract (${token})`);
      }
    }
    for (const token of [
      "export interface DataConnectionMirrorSchemaReviewCursor",
      "extends PageEnvelope<DataConnectionMirrorSchemaReviewRecord, DataConnectionMirrorSchemaReviewCursor>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection mirror schema review responses must publish the required shared page contract (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/service.ts") {
    for (const token of [
      "sourceMirrorStore.listMirrorsPage({",
      "sourceMirrorStore.listCheckpointsPage({",
      "sourceMirrorStore.listSchemaSnapshotsPage({",
      "dataConnectionSourceMirrorsResponse(page.mirrors",
      "dataConnectionSourceMirrorCheckpointsResponse(page.checkpoints",
      "dataConnectionMirrorSchemaSnapshotsResponse(page.snapshots",
      "filters.cursor ? { cursor: filters.cursor } : {}",
      "page.nextCursor",
      "syncPreviewFromSnapshotPages({",
      "seenSnapshotCursors.has(cursorKey)",
      "...(cursor ? { cursor } : {})"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source mirror services must expose cursor-paged mirror, checkpoint, and schema snapshot lists (${token})`);
      }
    }
    for (const token of [
      "sourceMirrorStore.listRunsPage({",
      "sourceMirrorStore.summarizeRuns(scope)",
      "dataConnectionSourceMirrorRunsResponse(page.runs",
      "page.nextCursor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source mirror run service must pair product pages with aggregate summaries (${token})`);
      }
    }
    if (source.includes("sourceMirrorStore.listAllRuns(")) {
      errors.push(`${file}: Data Connection source mirror run service must not load full run history for summaries`);
    }
    if (/sourceMirrorStore\.listRuns\s*\(/.test(source)) {
      errors.push(`${file}: Data Connection source mirror run service must not call the fixed-window run list`);
    }
    for (const token of [
      "mirrorSchemaReviewStore.listReviewsPage({",
      "mirrorSchemaReviewStore.summarizeReviews(scope)",
      "dataConnectionMirrorSchemaReviewsResponse(page.reviews",
      "page.nextCursor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection mirror schema review service must pair product pages with aggregate summaries (${token})`);
      }
    }
    if (source.includes("mirrorSchemaReviewStore.listAllReviews(")) {
      errors.push(`${file}: Data Connection mirror schema review service must not load full review history for summaries`);
    }
    if (/mirrorSchemaReviewStore\.listReviews\s*\(/.test(source)) {
      errors.push(`${file}: Data Connection mirror schema review service must not call the fixed-window review list`);
    }
    for (const token of [
      "writeBackProposalStore.list(bounded, filters)",
      "writeBackProposalStore.summarize(now, filters)",
      "writeBackProposalStore.listCandidates(\"runnable\"",
      "writeBackProposalStore.listCandidates(\"non_runnable\"",
      "writeBackProposalDrainLockKey(filters)",
      "boundedWriteBackProposalDrainLimit"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection writeback proposal lists and drains must use database aggregates, direct bounded candidate queries, and a scoped drain lock (${token})`);
      }
    }
    if (/writeBackProposalStore\.scan\s*\(/.test(source) || source.includes("createWriteBackProposalSummaryAccumulator")) {
      errors.push(`${file}: Data Connection writeback proposal service must not scan proposal history to summarize or drain the queue`);
    }
    if (/writeBackProposalStore\.listAll\(/.test(source)) {
      errors.push(`${file}: Data Connection writeback proposal service must not restore whole-history arrays`);
    }
    if (/sourceMirrorStore\.listMirrors\(limit,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection source mirror service must not call the bounded mirror list wrapper`);
    }
    if (/sourceMirrorStore\.listCheckpoints\(limit,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection source mirror checkpoint service must not call the bounded checkpoint list wrapper`);
    }
    if (/sourceMirrorStore\.listSchemaSnapshots\(limit,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection mirror schema snapshot service must not call the bounded snapshot list wrapper`);
    }
    if (/syncRunStore\.listSnapshots\(scopedRegistry,\s*50,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection sync artifact fallbacks must push sourceId or syncId into persistence instead of scanning a fixed global snapshot window`);
    }
    if (/syncRunStore\.listSnapshotsPage\(\{[\s\S]{0,300}syncId[\s\S]{0,150}limit:\s*50[\s\S]{0,300}\}\)\)\.snapshots/.test(source)) {
      errors.push(`${file}: Data Connection sync preview must consume cursor pages until a matching governed snapshot is found`);
    }
    if (/syncRunStore\.listSnapshotsPage\(\{\s*\.\.\.filters,\s*sourceId:/.test(source)) {
      errors.push(`${file}: current source schema and preview must not substitute persisted sync artifacts; historical artifacts belong to syncPreview`);
    }
    if (/writeBackProposalStore\.list\(limit\s*\*\s*2,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection writeback proposal drain must not select runnable proposals from a fixed display window`);
    }
    if (/listWriteBackProposals[\s\S]{0,700}summary:\s*summarizeWriteBackProposals\(proposals\)/.test(source)) {
      errors.push(`${file}: Data Connection writeback proposal list summary must not be computed from returned proposal samples`);
    }
  }
  if (file === "apps/api/src/routes/data_connection_source_mirror_routes.ts"
    && (source.includes("dataConnectionSourceMirrorScopeFromUrl(")
      || source.includes("dataConnectionSourceMirrorCheckpointScopeFromUrl(")
      || source.includes("dataConnectionMirrorSchemaSnapshotScopeFromUrl("))) {
    for (const token of [
      "dataConnectionSourceMirrorCheckpointCursorFromUrl",
      "dataConnectionSourceMirrorCursorFromUrl",
      "cursorUpdatedAt",
      "cursorMirrorId",
      "cursorDueAt",
      "cursorCheckpointId",
      "dataConnectionMirrorSchemaSnapshotCursorFromUrl",
      "cursorRecordedAt",
      "cursorSnapshotId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source mirror routes must parse cursor pairs for checkpoint and schema snapshot lists (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/data_connection_mirror.ts") {
    for (const token of [
      "interface DataConnectionSourceMirrorCursor",
      "interface DataConnectionSourceMirrorCheckpointCursor",
      "interface DataConnectionMirrorSchemaSnapshotCursor",
      "DataConnectionSourceMirrorsResponse extends PageEnvelope<DataConnectionSourceMirrorRecord, DataConnectionSourceMirrorCursor>",
      "DataConnectionSourceMirrorCheckpointsResponse extends PageEnvelope<DataConnectionSourceMirrorCheckpointRecord, DataConnectionSourceMirrorCheckpointCursor>",
      "DataConnectionMirrorSchemaSnapshotsResponse extends PageEnvelope<DataConnectionMirrorSchemaSnapshotRecord, DataConnectionMirrorSchemaSnapshotCursor>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source mirror, checkpoint, and schema snapshot responses must publish shared page cursors (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/writeback/writeback_proposal_store.ts") {
    for (const token of [
      "audit.listWriteBackProposalsPage(namespace",
      "audit.summarizeWriteBackProposals(namespace",
      "audit.listWriteBackProposalCandidates(namespace"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection writeback store must delegate bounded pages, summaries, and candidate selection to persistence (${token})`);
      }
    }
    if (source.includes("scanProposals") || /\bscan\s*:\s*\(/.test(source)) {
      errors.push(`${file}: Data Connection writeback store must not expose a full-history proposal scan`);
    }
    for (const token of [
      "listAllWriteBackProposalScope",
      "writeBackProposalActiveViewProposals",
      "activeViewProposals",
      "platformDatasetKernelWriteProjectionFromDataConnectionWriteBackProposals"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection writeback lifecycle writes must not rebuild whole-scope DatasetKernel active views (${token})`);
      }
    }
    for (const token of [
      "writeProposalLifecycleBatch",
      "await persistence.writeBatch(operations)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection writeback lifecycle must commit its dedicated proposal and audit event directly (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_writeback_reads.ts") {
    for (const token of [
      "count(*) filter",
      "jsonb_path_query_array",
      "status = 'approved'",
      "next_retry_at is null or next_retry_at <= $4::timestamptz",
      "limit $${params.length}"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL writeback reads must aggregate queue state and select due candidates in bounded SQL (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/objects/platform_object_index.ts") {
    for (const token of [
      "listAllSavedObjectSetRecords",
      "listSavedObjectSetsPage",
      "listAllObjectSetPolicyRecords",
      "listObjectSetPoliciesPage",
      "seenCursors.has(cursorKey)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ObjectSet policy registry must drain cursor-paged saved ObjectSets and custom policies (${token})`);
      }
    }
    if (/listSavedObjectSets\(objectPersistenceNamespace\(this\.storage\),\s*500/.test(source)) {
      errors.push(`${file}: ObjectSet policy registry must not stop at a fixed 500 saved-ObjectSet page`);
    }
    if (/listObjectSetPolicies\(objectPersistenceNamespace\(this\.storage\),\s*500/.test(source)) {
      errors.push(`${file}: ObjectSet policy registry must not stop at a fixed 500 custom-policy page`);
    }
  }
  if (file === "apps/api/src/platform/foundry-config/foundry_config_overlay_approvals.ts") {
    for (const token of [
      "findLatestMatchingFoundryConfigOntologyOverlayApproval",
      "listOverlayApprovalsPage",
      "seenCursors.has(cursorKey)",
      "cursor = nextCursor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Config overlay approval resolution must drain cursor-paged approval history (${token})`);
      }
    }
    if (/listFoundryConfigOntologyOverlayApprovals\(appRoot,\s*\{\s*limit:\s*100/.test(source)) {
      errors.push(`${file}: Foundry Config overlay approval resolution must not stop at a fixed 100-approval page`);
    }
  }
  if (file === "apps/api/src/platform/applications/platform_application_workbench.ts") {
    for (const token of [
      "listWorkbenchAppsPage",
      "workbenchCursorKey",
      "seenCursors.has(cursorKey)",
      "cursor = nextCursor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Application Workbench record listings must drain cursor-paged workbench apps before filtering global published records (${token})`);
      }
    }
    if (/listWorkbenchApps\(\s*workbenchNamespace\(storage\),\s*500/.test(source)) {
      errors.push(`${file}: Application Workbench record listings must not stop at a fixed 500-app page`);
    }
  }
  if (file === "apps/api/src/platform/secrets/platform_secret_store.ts") {
    for (const token of [
      "listSecretsPage",
      "platformSecretCursorKey",
      "seenCursors.has(cursorKey)",
      "cursor = nextCursor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Platform Secret metadata listings must drain cursor-paged secret persistence before hiding root-key records (${token})`);
      }
    }
    if (/listSecrets\(\s*platformSecretNamespace\(storage\),\s*500/.test(source)) {
      errors.push(`${file}: Platform Secret metadata listings must not stop at a fixed 500-secret page`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_asset_graph.ts") {
    for (const token of [
      "jsonb_to_recordset",
      "serializedPostgresJsonbBatches(graph.nodes",
      "serializedPostgresJsonbBatches(graph.edges",
      "batch.json",
      "platform_asset_nodes",
      "platform_asset_edges",
      "platform_asset_graph_summary",
      "snapshots = platform_asset_graph_summary.snapshots + 1"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: asset graph snapshots must bulk insert nodes and edges for large graph persistence (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index.ts") {
    for (const token of [
      "decodePlatformObjectIndexCursor",
      "decodePlatformObjectSetMemberCursor",
      "updated_at <",
      "object_id <",
      "nextObjectIdCursor",
      "nextObjectSetMemberCursor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: indexed ObjectSet id pagination must keep keyset cursor support for large object sets (${token})`);
      }
    }
    for (const token of [
      "select 1 from matched_object_keys search_candidates",
      "where search_candidates.object_key = objects.object_key"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object Index text-search must apply scoped filters in the active-view candidate semi-join (${token})`);
      }
    }
    for (const token of [
      "canUseProjectObjectTypeCountFunction(options)",
      "platform_count_indexed_object_types_by_source_prefix($1, $2, $3, $4)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project-scoped Object Index type counts must use the fixed tenant aggregate function instead of scanning wide rows under RLS (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_query.ts") {
    for (const token of [
      "encodePlatformObjectIndexCursor",
      "encodePlatformObjectSetMemberCursor",
      "addProjectScopeFilter([where]",
      "postgresObjectPropertyFilterPredicates("
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object Index query helpers must preserve scoped filters and keyset cursor encoding (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_resources.ts") {
    for (const token of [
      "PROJECT_RESOURCE_BATCHED_SEARCH_LIMIT_MAX = 50000",
      "PROJECT_RESOURCE_SEARCH_LIMIT_MAX = 500",
      "limitPerProject ? PROJECT_RESOURCE_BATCHED_SEARCH_LIMIT_MAX : PROJECT_RESOURCE_SEARCH_LIMIT_MAX",
      "decodeProjectResourceCursor(filters.cursor)",
      "(updated_at, resource_id) <"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project-resource projection search must keep bounded single-page limits (${token})`);
      }
    }
    if (/250000/.test(source)) {
      errors.push(`${file}: project-resource projection search must not expose 250000-row pages`);
    }
  }
  if (file === "apps/api/src/platform/projects/platform_projects_helpers.ts") {
    for (const token of ["limit = 500", "decodeProjectResourceCursor(cursor)"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project resource list reads must pass caller-bounded cursor page limits into persistence (${token})`);
      }
    }
    if (!source.includes("const filters: PlatformProjectResourceListFilters = cursor ? { status, limit, cursor } : { status, limit }")
      && !(source.includes("const filters: PlatformProjectResourceListFilters = {")
        && source.includes("limit,")
        && source.includes("...(cursor ? { cursor } : {})"))) {
      errors.push(`${file}: project resource list reads must pass caller-bounded cursor page limits into persistence (cursor-aware filters)`);
    }
    if (/listPersistedResourceRecords[\s\S]{0,700}\{\s*status,\s*limit:\s*500\s*\}/.test(source)) {
      errors.push(`${file}: project resource list reads must not replace caller-bounded page limits with fixed 500-row reads`);
    }
    if (/searchPersistedResourceRecords[\s\S]{0,1300}projectPersistence\.listResources/.test(source)) {
      errors.push(`${file}: project resource projection search must not fall back to fixed-width listResources scans`);
    }
    for (const token of [
      "cleanupProjectResourceFileOrphanBlobs",
      "listAllResourceFileRecords",
      "const seenCursors = new Set<string>()",
      "seenCursors.has(nextCursor)",
      "seenCursors.add(nextCursor)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project resource file full-page scans must guard repeated cursors (${token})`);
      }
    }
    if (/listAllResourceFileRecords[\s\S]{0,700}cursor\s*=\s*page\.nextCursor/.test(source)) {
      errors.push(`${file}: listAllResourceFileRecords must not trust repeated nextCursor values indefinitely`);
    }
    if (/cleanupProjectResourceFileOrphanBlobs[\s\S]{0,1300}cursor\s*=\s*page\.nextCursor/.test(source)) {
      errors.push(`${file}: project resource blob cleanup must not trust repeated nextCursor values indefinitely`);
    }
  }
  if (file === "apps/api/src/platform/projects/platform_projects.ts") {
    for (const token of [
      "decodeProjectCursor(cursorText)",
      "encodeProjectCursor(page[page.length - 1])",
      "const seenCursors = new Set<string>()",
      "projectListResponse(pageProjects",
      "readProjectRecord(appRoot, requestedProjectId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project list reads must use cursor-paged persistence and exact requested-project visibility checks (${token})`);
      }
    }
    for (const token of [
      "listPersistedBuiltInResourceTombstones",
      "projectPersistence.getResource(namespace, resource.projectId, resource.resourceId, tenant)",
      "const deletedTombstones = await listPersistedBuiltInResourceTombstones(persistenceService, builtInResources, storage, tenant)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: built-in project resource tombstones must use exact resource reads instead of fixed deleted-resource pages (${token})`);
      }
    }
    if (/listProjects[\s\S]{0,900}projectPersistence\.listProjects\(projectNamespace\(storage\),\s*\{\s*status,\s*limit:\s*500\s*\}/.test(source)) {
      errors.push(`${file}: project list reads must not stop at a fixed 500-row persistence page`);
    }
    if (/listPersistedResourceRecords\(persistenceService,\s*[^,\n]+,\s*"deleted",\s*storage,\s*tenant,\s*500\)/.test(source)) {
      errors.push(`${file}: built-in project resource tombstones must not scan a fixed 500 deleted-resource page`);
    }
    if (/projectPersistence\.listProjects[\s\S]{0,1200}Resolve visible project resource search scope/.test(source)) {
      errors.push(`${file}: requested project resource searches must not rebuild visibility by scanning the account project list`);
    }
  }
  if (file === "apps/api/src/routes/projects.ts") {
    for (const token of [
      "resourceType",
      "context.projects.searchResources",
      "project resource projection search is required for resourceType filters"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project resource resourceType route filters must require projection search instead of listResources fallback (${token})`);
      }
    }
    if (/resourceType\s*&&\s*context\.projects\.searchResources[\s\S]{0,1200}:\s*await context\.projects\.listResources/.test(source)) {
      errors.push(`${file}: project resource resourceType route filters must not fall back to listResources when projection search is unavailable`);
    }
    if (/context\.projects\.searchResources\s*\(\s*\{[\s\S]{0,500}\bresourceType\s*(?:,|\})[\s\S]{0,500}\}\s*\)/.test(source) && !/context\.projects\.searchResources\s*\(\s*\{[\s\S]{0,500}\.\.\.\(cursor\s*\?\s*\{\s*cursor\s*\}\s*:\s*\{\}\)/.test(source)) {
      errors.push(`${file}: project resource resourceType route filters must preserve cursor paging through projection search`);
    }
  }
  if (file === "apps/api/src/routes/project_logic_routes.ts"
    || (file === "apps/api/src/routes/projects.ts" && source.includes("PROJECT_LOGIC_RESOURCE_TYPE"))) {
    for (const token of [
      "PROJECT_LOGIC_RESOURCE_TYPE",
      "project logic resource projection search is required",
      "context.projects.searchResources({",
      "resourceType: PROJECT_LOGIC_RESOURCE_TYPE"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project Logic list routes must use runtime-logic projection search instead of listResources (${token})`);
      }
    }
    if (/projectLogicRoute[\s\S]{0,2500}context\.projects\.listResources/.test(source)) {
      errors.push(`${file}: project Logic list routes must not scan project resource lists`);
    }
  }
  if (file === "apps/api/src/platform/governed-tasks/governed_external_task_service.ts") {
    for (const token of [
      "GOVERNED_EXTERNAL_TASK_APPROVAL_CONSUMER",
      "governedExternalTaskRequestDigest(request)",
      "approval.payload?.kind !== \"governed_external_task_request\"",
      "approval.payload.requestDigest !== requestDigest",
      "approval.consumption?.consumer !== GOVERNED_EXTERNAL_TASK_APPROVAL_CONSUMER",
      "assertRegisteredTaskIds(supportedTaskIds, registeredTaskIds)",
      "assertClaimEnabledTaskIds(supportedTaskIds, claimEnabledTaskIds)",
      "PLATFORM_GOVERNED_EXTERNAL_TASK_MAX_CLAIM_TASKS",
      "normalizeSupportedTaskIds(request.supportedTaskIds)",
      "values.length > PLATFORM_GOVERNED_EXTERNAL_TASK_MAX_CLAIM_TASKS",
      "claim exceeds the worker's registered capabilities",
      "routingBindings: normalizeRoutingBindings(registeredWorker?.payload.routingBindings ?? [])",
      "completionValidators.get(record.payload.taskId)?.(record.payload, request)",
      "requestDigest,"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed tasks must bind consumed approval, immutable request digest, and server-owned task registration (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_governed_external_tasks.ts") {
    for (const token of [
      "jsonb_array_elements($7::jsonb) binding",
      "jsonb_array_elements($10::jsonb) binding",
      "binding ->> 'projectId' = runs.payload #>> '{routing,projectId}'",
      "binding ->> 'resourceId' = runs.payload #>> '{routing,resourceId}'"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed task PostgreSQL claims must atomically enforce administrator-owned project and resource routing (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_fleet_capacity_provider.ts") {
    for (const token of [
      "validateSimulationWorkerFleetCapacityCompletion",
      "result.requestDigest !== intent.requestDigest",
      "result.observedAfter.observedSlots !== intent.desiredSlots",
      "result.observedBefore.observedSlots !== intent.currentSlots",
      "capacity task reconciled success requires CAS pre-state and provider operation evidence"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: capacity provider completion must require immutable digest, CAS pre-state, and observed desired state (${token})`);
      }
    }
  }
  if (file === "config/governed-external-tasks.json"
    && source.includes("platform.simulation-worker-fleet-capacity-change/v1")
    && !source.includes('"claimEnabled": false')) {
    errors.push(`${file}: capacity provider task must remain unclaimable until an isolated provider worker identity is deployed`);
  }
  if (file === "apps/api/src/routes/governed_tasks.ts") {
    for (const token of [
      "context.controlPanel.consumeApproval",
      "context.tasks.prepareEnqueue(body)",
      "expectedUpdatedAt: approval.updatedAt",
      "actor: actorId",
      "approval: consumed.approval"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed task enqueue must atomically reserve the approval for one immutable request before queueing (${token})`);
      }
    }
  }
  if (file === "tools/maintenance/run_governed_external_task_worker.mjs") {
    for (const token of [
      "platform.governed-external-task-input/v1",
      "FOUNDRY_GOVERNED_TASK_INPUT_FILE",
      "mode: 0o600",
      "requestDigest: run.requestDigest",
      "parameters: run.parameters ?? {}",
      "64 * 1024"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed task commands must receive a bounded read-only-compatible immutable request file (${token})`);
      }
    }
    if (source.includes("leaseToken: run.leaseToken")) {
      errors.push(`${file}: governed task immutable command input must not expose the platform lease fencing token`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_code.ts") {
    if (!source.includes("CODE_FILE_METADATA_PAGE_LIMIT = 5000")) {
      errors.push(`${file}: Code file metadata persistence reads must keep a bounded page cap`);
    }
    if (/listFileMetadata[\s\S]{0,2500}100000/.test(source)) {
      errors.push(`${file}: Code file metadata persistence reads must not expose 100000-row pages`);
    }
  }
  if (file === "apps/api/src/platform/resource-management/resource_management_summary.ts") {
    for (const token of [
      "resourceManagementSummaryForAccess",
      "summaryProjectVisibleToAccess",
      "projectsById",
      "summarizeInventory(projects, rows)",
      "summarizeResourceTypes(rows)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Resource Management summary snapshots must support access-filtered reuse without rescanning project resources (${token})`);
      }
    }
    for (const token of [
      "listResourceManagementProjects",
      "RESOURCE_MANAGEMENT_SUMMARY_PROJECT_PAGE_LIMIT = 500",
      "seenCursors.has(nextCursor)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Resource Management summary rebuilds must page project inventory through project cursors (${token})`);
      }
    }
    for (const token of [
      "listResourceRowsFromSearchProjection",
      "projects.searchResources",
      "project resource projection search is required for Resource Management summary",
      "RESOURCE_MANAGEMENT_SUMMARY_MAX_RESOURCE_ROWS = 50000",
      "RESOURCE_MANAGEMENT_SUMMARY_RESOURCE_LIMIT_PER_PROJECT = 500",
      "limitPerProject: RESOURCE_MANAGEMENT_SUMMARY_RESOURCE_LIMIT_PER_PROJECT",
      "projectIds"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Resource Management summary rebuilds must use batched project-resource projection search as the authoritative source (${token})`);
      }
    }
    if (/projects\.searchResources[\s\S]{0,2500}catch\s*(?:\([^)]*\))?\s*(?:=>\s*null|\{[\s\S]{0,2000}projects\.listResources)/.test(source)) {
      errors.push(`${file}: Resource Management projection search errors must not fall back to per-project listResources fanout`);
    }
    if (/projects\.listResources\s*\(\s*project\.projectId/.test(source)) {
      errors.push(`${file}: Resource Management summary rebuilds must not fan out through per-project listResources`);
    }
    if (/const\s+projectResult\s*=\s*await\s+options\.projects\.listProjects/.test(source)) {
      errors.push(`${file}: Resource Management summary rebuilds must page project inventory through project cursors`);
    }
    if (/Math\.min\s*\(\s*250000\s*,\s*projectIds\.length\s*\*\s*500\s*\)/.test(source)) {
      errors.push(`${file}: Resource Management summary rebuilds must not request 250000-row project-resource pages`);
    }
  }
  if (file === "apps/api/src/platform/resource-management/platform_resource_management.ts") {
    for (const token of [
      "memoryTenantValues(memoryUsage, query)",
      "memoryTenantValues(memoryUsageCost, query)",
      "memoryTenantValues(memoryBudgets, query)",
      "memoryTenantValues(memoryAnomalyDetectors, query)",
      "memoryTenantValues(memoryQueues, query)",
      "memoryTenantPrefix(platformTenantScope(tenantScope))"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Resource Management in-memory reads must stay tenant-scoped (${token})`);
      }
    }
    if (/Array\.from\(memory(?:Usage|UsageCost|Budgets|AnomalyDetectors|Queues)\.values\(\)\)/.test(source)) {
      errors.push(`${file}: Resource Management in-memory reads must not aggregate records across tenant maps`);
    }
  }
  if (file === "apps/api/src/platform/objects/platform_object_service.ts") {
    if (/indexed\.total\s*>\s*0/.test(source)) {
      errors.push(`${file}: Object Index empty results are authoritative and must not trigger source-record fallback scans`);
    }
  }
  if (file === "apps/api/src/routes/resource_management.ts") {
    for (const token of [
      "latestSummarySnapshot",
      "resourceManagementSummaryForAccess(snapshot.summary, projectAccess)",
      "buildResourceManagementSummary"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Resource Management summary route must prefer access-filtered snapshots before rebuilding from project/resource storage (${token})`);
      }
    }
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_system.ts") {
    for (const token of [
      "persistedSearchResults",
      "visibleProjectIdsForProjection",
      "projectIds",
      "persistence.globalSearch.queryLatestDocuments",
      "global search projection"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: scoped and restricted account search must reuse the latest Global Search projection with visible-project filters (${token})`);
      }
    }
    for (const token of [
      "projectResourceCandidates",
      "projects.searchResources",
      "project resource projection search is required for system search fallback",
      "limitPerProject: 200",
      "projectIds.length * 200",
      "projectResourceProjectionCandidates",
      "listAllProjectResourceProjectionRecords",
      "projectResources: \"projection\"",
      "const candidates: SearchCandidate[] = []",
      "seenCursors.has(nextCursor)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: system search fallback and Global Search rebuild candidates must prefer batched project-resource projection search before per-project listResources fallback (${token})`);
      }
    }
    if (/projects\.searchResources[\s\S]{0,2500}catch\s*(?:\([^)]*\))?\s*\{[\s\S]{0,2000}projects\.listResources/.test(source)) {
      errors.push(`${file}: project-resource projection search errors must not fall back to per-project listResources fanout`);
    }
    if (/projects\.listResources\s*\(\s*project\.projectId/.test(source)) {
      errors.push(`${file}: system search fallback must not fan out through per-project listResources`);
    }
    if (/const\s+response\s*=\s*await\s+projects\.listProjects\s*\(\s*\{\s*limit:\s*50\b/.test(source)) {
      errors.push(`${file}: system search fallback must page account project inventory through project cursors`);
    }
    if (/Math\.min\s*\(\s*250000\s*,\s*projectIds\.length\s*\*\s*200\s*\)/.test(source)) {
      errors.push(`${file}: system search fallback must not keep wide legacy project-resource projection limits`);
    }
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_project_resource_tools.ts") {
    for (const token of [
      "projects.searchResources",
      "projectIds: projectRecords.map((project) => project.projectId)",
      "Project resource projection search unavailable"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: account-scoped project resource tools must prefer batched project-resource projection search before per-project listResources fallback (${token})`);
      }
    }
    if (/projects\.searchResources[\s\S]{0,2500}catch\s*(?:\([^)]*\))?\s*\{[\s\S]{0,2500}projects\.listResources/.test(source)) {
      errors.push(`${file}: project-resource projection search errors must not fall back to per-project listResources fanout`);
    }
    if (/else\s*\{(?:(?!\n\s*\})[\s\S]){0,1500}projects\.listResources/.test(source)) {
      errors.push(`${file}: account-scoped project resource tools must not fan out through per-project listResources when project-resource projection search is unavailable`);
    }
    for (const token of [
      "RESOURCE_FILE_RESOLUTION_RESOURCE_PAGE_LIMIT = 100",
      "RESOURCE_FILE_RESOLUTION_FILE_PAGE_LIMIT = 50",
      "resolveFileFromResource",
      "response.page.nextCursor",
      "...(resourceCursor ? { cursor: resourceCursor } : {})",
      "...(fileCursor ? { cursor: fileCursor } : {})"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: file-only project resource reads must resolve files across resource and file cursor pages (${token})`);
      }
    }
    if (/resolveProjectResourceFileByFileId[\s\S]{0,1800}limit:\s*100[\s\S]{0,600}resources\s*=\s*response\.resources[\s\S]{0,800}for\s*\(\s*const\s+resource\s+of\s+resources\s*\)/.test(source)) {
      errors.push(`${file}: file-only project resource reads must not resolve against only the first resource page`);
    }
    if (/listResourceFiles[\s\S]{0,300}limit:\s*50[\s\S]{0,600}response\.files\.find/.test(source) && !source.includes("fileCursor")) {
      errors.push(`${file}: file-only project resource reads must not resolve against only the first file page`);
    }
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_catalog_tools.ts") {
    for (const token of [
      "visiblePipelineResources",
      "projects.searchResources",
      "resourceType: \"data-pipeline\"",
      "projectIds,"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline discovery must prefer batched data-pipeline project-resource projection search before per-project listResources fallback (${token})`);
      }
    }
    if (/projects\.searchResources[\s\S]{0,2500}catch\s*(?:\([^)]*\))?\s*\{[\s\S]{0,2500}projects\.listResources/.test(source)) {
      errors.push(`${file}: Pipeline projection search errors must not fall back to per-project listResources fanout`);
    }
    if (/else\s*\{(?:(?!\n\s*\})[\s\S]){0,1500}projects\.listResources/.test(source)) {
      errors.push(`${file}: Pipeline discovery must not fan out through per-project listResources when project-resource projection search is unavailable`);
    }
  }
  if (file === "apps/api/src/platform/agents/platform_agent_awareness_provider.ts") {
    for (const token of [
      "options.projects.searchResources",
      "projectIds: projectIdsToLoad",
      "Project resource projection search unavailable"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent awareness account context must prefer batched project-resource projection search before per-project listResources fallback (${token})`);
      }
    }
    if (/options\.projects\.searchResources[\s\S]{0,2500}catch\s*(?:\([^)]*\))?\s*\{[^}]*options\.projects\?\.listResources/.test(source)) {
      errors.push(`${file}: Agent awareness projection search errors must not fall back to per-project listResources fanout`);
    }
    if (/else\s+if\s*\(\s*projectIdsToLoad\.length\s*\)[\s\S]{0,1500}options\.projects\?\.listResources/.test(source)) {
      errors.push(`${file}: Agent awareness must not fan out through per-project listResources when project-resource projection search is unavailable`);
    }
  }
  if (file === "apps/api/src/code/providers/postgres_code.ts") {
    for (const token of [
      "CODE_REPOSITORY_LIST_PAGE_SIZE = 500",
      "listAllRepositoryRecords",
      "page.length < CODE_REPOSITORY_LIST_PAGE_SIZE",
      "cursor = { name: last.name, repoId: last.repoId }"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code repository provider must page repository lists with a name/repoId cursor instead of fixed-width catalog reads (${token})`);
      }
    }
    if (/listRepositories\s*\(\s*this\.namespace\s*,\s*5000/.test(source)) {
      errors.push(`${file}: Code repository provider must not use fixed 5000 repository list reads`);
    }
    for (const token of [
      "CODE_TREE_FILE_METADATA_LIMIT",
      "CODE_TREE_FILE_METADATA_LIMIT + 1",
      "metadataPage.length > CODE_TREE_FILE_METADATA_LIMIT",
      "metadataPage.slice(0, CODE_TREE_FILE_METADATA_LIMIT)",
      "truncated ? { truncated: true }"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code repository tree reads must stay bounded with limit+1 metadata pagination and a truncation marker (${token})`);
      }
    }
    if (/limit:\s*100000/.test(source)) {
      errors.push(`${file}: Code repository tree reads must not request 100000 file metadata rows`);
    }
    for (const token of [
      "this.projects.getResource(projectId, resourceId, access)",
      "this.projects.searchResources",
      "resourceType: CODE_RESOURCE_TYPE",
      "isProjectResourceNotFound(error)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code repository project-resource sync must use exact/projection resource lookups instead of scanning project resource lists (${token})`);
      }
    }
    if (/\.listResources\s*\(/.test(source)) {
      errors.push(`${file}: Code repository project-resource sync must not scan project resource lists`);
    }
    for (const token of [
      "getResourceCreateOperations",
      "getResourceUpdateOperations",
      "...projectResourceSync.operations",
      "atomic project resource creation is unavailable",
      "atomic project resource update is unavailable"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code repository and project-resource lifecycles must be prepared and committed in one persistence batch (${token})`);
      }
    }
    for (const token of [
      "this.projects.createResource(",
      "this.projects.updateResource(",
      "commitWithProjectResourceCompensation",
      "compensateProjectResourceSync",
      "codeRepositoryCommitState"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code repository project-resource lifecycles must not use separate commits or compensation (${token})`);
      }
    }
  }
  if (file === "apps/api/src/code/core/foundry_code.ts") {
    for (const token of [
      "analyzeFoundryCodeRepository",
      "listFoundryCodeAnalysisFiles",
      "listFoundryCodeFileMetadata"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Code checks/build/changes must use bounded metadata-first repository reads (${token})`);
      }
    }
    if (/listFoundryCodeFiles\s*\(/.test(source)) {
      errors.push(`${file}: Foundry Code checks/build/changes must not enumerate full repository file payloads`);
    }
  }
  if (file === "apps/api/src/code/core/foundry_code_storage.ts") {
    for (const token of [
      "metadata.code!.listBuilds(codePersistenceNamespace(storage), options.limit ?? 20",
      "...(options.repoId ? { repoId: options.repoId } : {})"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Code build history must push repoId filters into persistence before applying the page limit (${token})`);
      }
    }
    if (/listBuilds\(codePersistenceNamespace\(storage\),\s*500/.test(source) || /\.filter\(\(build\)\s*=>\s*!options\.repoId\s*\|\|\s*build\.repoId\s*===\s*options\.repoId\)/.test(source)) {
      errors.push(`${file}: Foundry Code build history must not fetch a fixed global build page before filtering by repoId`);
    }
  }
  if (file === "apps/api/src/memory/memory_skills.ts") {
    for (const token of [
      "memory.listSkillsPage(memoryPersistenceNamespace(storage)",
      "seenCursors.has(nextCursor.name)",
      "cursor = nextCursor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Memory skill listing must page through dedicated persistence instead of stopping at a fixed skill page (${token})`);
      }
    }
    if (/\.listSkills\(memoryPersistenceNamespace\(storage\),\s*500/.test(source)) {
      errors.push(`${file}: Memory skill listing must not stop at a fixed 500-skill persistence page`);
    }
  }
  if (file === "apps/api/src/memory/memory_proposals.ts") {
    for (const token of [
      "memory.listProposalsPage(memoryPersistenceNamespace(storage)",
      "memoryProposalCursorKey",
      "seenCursors.has(cursorKey)",
      "cursor = nextCursor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Memory proposal listing must page through dedicated persistence instead of stopping at a fixed proposal page (${token})`);
      }
    }
    if (/\.listProposals\(memoryPersistenceNamespace\(storage\),\s*Math\.max\(1,\s*Math\.min\(500,\s*limit\)\)/.test(source)) {
      errors.push(`${file}: Memory proposal listing must not stop at a fixed 500-proposal persistence page`);
    }
  }
  if (file === "apps/api/src/memory/memory.ts") {
    if (!/listAllMemoryProposalRecords\(appRoot,\s*storage,\s*persistence(?:,\s*tenant)?\)/.test(source)) {
      errors.push(`${file}: Memory snapshots must count proposals by draining all proposal pages`);
    }
    if (/listMemoryProposals\(appRoot,\s*500,\s*storage,\s*persistence\)/.test(source)) {
      errors.push(`${file}: Memory snapshots must not count proposals from a fixed 500-proposal page`);
    }
    if (/listMemoryProposals\(appRoot,\s*200,\s*storage,\s*persistence\)/.test(source)) {
      errors.push(`${file}: Memory search must not score proposals from a fixed 200-proposal page`);
    }
  }
  if (file === "apps/api/src/memory/memory_core.ts") {
    for (const token of [
      "listLongTurnIngestJobsPage<LongTurnMemoryIngestJobState>",
      "listLongTurnIngestJobQueuePointersPage<LongTurnMemoryIngestJobQueuePointer>",
      "longTurnIngestJobCursorKey(nextCursor)",
      "seenCursors.has(cursorKey)",
      "listAllLongTurnIngestJobs",
      "listAllLongTurnIngestJobQueuePointers"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Long-turn memory ingest job inventory must drain cursor pages instead of fixed job windows (${token})`);
      }
    }
    if (/listLongTurnIngestJobs<LongTurnMemoryIngestJobState>[\s\S]{0,160}\b100\b/.test(source)) {
      errors.push(`${file}: Long-turn memory idempotency lookup must not stop at a fixed 100-job page`);
    }
  }
  if (file === "apps/api/src/memory/memory_long_turn.ts") {
    for (const token of [
      "listAllLongTurnIngestJobs(storage, persistenceService, accessScope)",
      "listAllLongTurnIngestJobs(storage, persistence, accessScope)",
      "listAllLongTurnIngestJobQueuePointers(storage, persistence)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Long-turn memory ingest list, metrics, recovery, and drain paths must read across all cursor pages (${token})`);
      }
    }
    for (const token of [
      "boundedLimit * 2",
      "limit * 4",
      "limit * 8",
      "listLongTurnIngestJobs<LongTurnMemoryIngestJobState>",
      "listLongTurnIngestJobQueuePointers<LongTurnMemoryIngestJobQueuePointer>"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Long-turn memory ingest state must not be selected from fixed-width job or queue windows (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/platform_simulation.ts") {
    for (const token of [
      "store.listScenarios(scope, effectiveLimit)",
      "store.listRuns(scenarioId, scope, effectiveLimit)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation scenario/run lists must push route limits into the SimulationStore boundary (${token})`);
      }
    }
    for (const token of [
      "store.listScenarios(scope))",
      "store.listRuns(scenarioId, scope))"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Simulation scenario/run lists must not fetch all records from the store before slicing (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/memory_simulation_store.ts") {
    for (const token of [
      "simulationRecordKey(scenario, scenario.scenarioId)",
      "simulationRecordKey(run, run.runId)",
      'uniqueScopedRecord(runs, "runId", runId, scope)',
      "ledgerForRun(storedRun)",
      "record.organizationId",
      "record.spaceId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation memory state must key scenarios, runs, and ledgers by tenant (${token})`);
      }
    }
    if (/new Map<(?:SimulationScenarioId|SimulationRunId),/.test(source)) {
      errors.push(`${file}: Simulation memory maps must not use globally colliding scenario or run ids`);
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_store.ts") {
    for (const token of [
      "scope?: SimulationProjectScope",
      "createJob(job: SimulationWorkerJobRecord, scope?: SimulationProjectScope)",
      "registrations: SimulationWorkerRegistrationStore",
      "telemetry: SimulationWorkerTelemetryStore",
      "releaseJobLease(",
      "getResult(resultId: string, scope?: SimulationProjectScope)",
      "listPendingCommit(limit: number, scope?: SimulationProjectScope)",
      "markResultCommitted(resultId: string, now: string, scope?: SimulationProjectScope)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation Worker store operations must accept tenant scope (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/memory_simulation_worker_store.ts") {
    for (const token of [
      "scopedKey(saved.jobId, defaultScope, scope)",
      "tenantValues(jobs, defaultScope, scope)",
      "scopedKey(result.resultId, defaultScope, scope)",
      "tenantValues(results, defaultScope, scope)",
      "platformTenantScope({ ...defaultScope, ...scope })"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation Worker memory stores must key and list state by tenant (${token})`);
      }
    }
    if (/jobs\.set\(saved\.jobId|results\.set\(saved\.resultId/.test(source)) {
      errors.push(`${file}: Simulation Worker memory stores must not key state by globally colliding ids`);
    }
    for (const token of ["registrationScopedKey(", "registrationValues(", "registration changed concurrently"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation Worker registrations must be project scoped and CAS protected (${token})`);
      }
    }
    for (const token of [
      "telemetryProjectKey(defaultScope, scope)",
      "retention.maxObservationsPerProject",
      "retention.maxAlertEventsPerProject",
      "telemetryCursorBefore("
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: in-memory Simulation Worker telemetry must be project scoped, retained, capped, and keyset paged (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/postgres_simulation_worker_registration_store.ts") {
    for (const token of [
      "queryPostgresTenant<PayloadRow>",
      "project_id = $3",
      "updated_at=$14::timestamptz",
      "limit $",
      "lease_expires_at <= $4::timestamptz",
      "simulation worker registration changed concurrently"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Simulation Worker inventory must be tenant/project scoped, keyset paged, health summarized, and CAS protected (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/postgres_simulation_worker_operations_store.ts") {
    for (const token of [
      "queryPostgresTenant<SummaryRow>",
      "payload->>'projectId' = $3",
      "lease_expires_at > $4::timestamptz",
      "orphaned_active_leases",
      "count(distinct (r.pool_owner_principal_id, r.pool_id))",
      "input.limit + 1"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Simulation fleet operations must be project scoped, bounded, and exact (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/postgres_simulation_worker_telemetry_store.ts") {
    for (const token of [
      "simulation-worker-telemetry|${tenant.organizationId}|${tenant.spaceId}|${project}",
      "organization_id = $1 and space_id = $2 and project_id = $3",
      "query.limit + 1",
      "retention.maxObservationsPerProject",
      "retention.maxAlertEventsPerProject",
      "offset $4",
      "platform_simulation_worker_fleet_alert_states",
      "for update"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Simulation Worker telemetry must serialize reconciliation, scope reads, cap retention, and keyset page history (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_telemetry_service.ts") {
    for (const token of [
      "observationRetentionDays: 7",
      "alertEventRetentionDays: 30",
      "maxObservationsPerProject: 10_080",
      "maxAlertEventsPerProject: 10_000",
      "async record(input)",
      "async observationHistory(input)",
      "async alertTransitionHistory(input)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation Worker telemetry must keep explicit sampling separate from bounded retained history (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/postgres_simulation_worker_fleet_sampler_coordinator.ts") {
    for (const token of [
      "platform_simulation_scheduler_state.payload || excluded.payload",
      "payload ->> 'nextEligibleAt'",
      "payload ->> 'leaseExpiresAt'",
      "payload ->> 'leaseToken' = $4",
      "completedState(current, input)",
      "failedState(current, input)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Fleet sampler election must persist distributed lease fencing and retry backoff (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_fleet_metrics_sink.ts") {
    for (const token of [
      "SIMULATION_WORKER_OPENMETRICS_CONTENT_TYPE",
      "allowedOrigins",
      'redirect: "error"',
      "AbortSignal.timeout(timeoutMs)",
      "endpoint.username || endpoint.password",
      "simulationWorkerFleetOpenMetrics"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Fleet metrics egress must use bounded OpenMetrics and a governed fail-closed endpoint (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_fleet_sampler_runtime.ts") {
    for (const token of [
      "maxBackoffMs",
      "cyclesDeferred",
      "consecutiveFailures",
      "nextEligibleAt",
      "await current"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Fleet sampler supervisor must expose bounded backoff and drain in-flight work (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_fleet_sampler_process.ts") {
    for (const token of [
      "PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY",
      "PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY_FILE",
      "loadSimulationServiceApiKey(config.apiKeySource)",
      "PLATFORM_SIMULATION_FLEET_SAMPLER_PROJECTS",
      "PLATFORM_SIMULATION_FLEET_SAMPLER_COORDINATION_PROJECT",
      "createHttpSimulationWorkerFleetSamplerCoordinator",
      'authorization: `Bearer ${apiKey}`',
      'redirect: "error"',
      'url.pathname === "/healthz" || url.pathname === "/readyz"',
      'url.pathname === "/metrics"',
      "simulationWorkerFleetSamplerRuntimeOpenMetrics",
      "await runtime.stop()",
      "await close(managementServer)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: standalone Fleet sampler must use least-privilege auth, supervised health, metrics, and graceful drain (${token})`);
      }
    }
    if (/PLATFORM_AUTH_(?:ADMIN|DEV_ADMIN)_(?:USERNAME|PASSWORD)/u.test(source)) {
      errors.push(`${file}: standalone Fleet sampler must not depend on administrator login credentials`);
    }
    if (/PostgresPlatformPersistenceService|createPostgresSimulationWorkerFleetSamplerCoordinator|platformDatabaseUrl/u.test(source)) {
      errors.push(`${file}: standalone Fleet sampler must not depend on Foundry database internals`);
    }
  }
  if (file === "apps/api/src/platform/simulation/http_simulation_worker_process_client.ts") {
    for (const token of [
      'authorization: `Bearer ${input.apiKey}`',
      'request("/api/auth/session")',
      'principal.source !== "api_key"',
      "verifySimulationWorkerMachineIdentity(session)",
      "permissions must be exactly",
      "simulationWorkerProcessHttpFailure(response.status, body)",
      'new SimulationWorkerProcessClientError(message, "identity_conflict", status)',
      'redirect: "error"',
      "AbortSignal.timeout(requestTimeoutMs)",
      "SIMULATION_WORKER_REGISTRATIONS_ROUTE",
      "SIMULATION_WORKER_CLAIM_ROUTE",
      "SIMULATION_WORKER_TOKEN_HEADER"
    ]) {
      if (!source.includes(token)) errors.push(`${file}: standalone Simulation Worker must use the governed API and preflight an API-key machine identity (${token})`);
    }
    if (/PLATFORM_AUTH_(?:ADMIN|DEV_ADMIN)_(?:USERNAME|PASSWORD)|PostgresPlatformPersistenceService|platformDatabaseUrl/u.test(source)) {
      errors.push(`${file}: standalone Simulation Worker must not depend on administrator credentials or Foundry database internals`);
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_process_runtime.ts") {
    for (const token of [
      'state = "draining"',
      'await heartbeat("draining")',
      "await current",
      "heartbeatCurrent",
      "maintainHeartbeat(",
      "registrationLeaseId: registration!.lease.leaseId",
      "matchedCapabilityKey",
      "failedEnvelope(",
      "input.client.callback(",
      'state = "blocked"',
      'error.failureKind !== "retryable"',
      "maxBackoffMs",
      "Math.random"
    ]) {
      if (!source.includes(token)) errors.push(`${file}: Simulation Worker supervisor must preserve registration fencing, failure callbacks, bounded backoff, and graceful drain (${token})`);
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_process.ts") {
    for (const token of [
      "PLATFORM_SIMULATION_WORKER_API_KEY",
      "PLATFORM_SIMULATION_WORKER_API_KEY_FILE",
      "loadSimulationServiceApiKey(config.apiKeySource)",
      "PLATFORM_SIMULATION_WORKER_PROJECT_ID",
      'url.pathname === "/healthz" || url.pathname === "/readyz"',
      'url.pathname === "/metrics"',
      "await runtime.stop()",
      "await close(managementServer)"
    ]) {
      if (!source.includes(token)) errors.push(`${file}: standalone Simulation Worker process must expose supervised health and graceful drain (${token})`);
    }
    if (/PLATFORM_AUTH_(?:ADMIN|DEV_ADMIN)_(?:USERNAME|PASSWORD)|FOUNDRY_DATABASE_URL|DATABASE_URL/u.test(source)) {
      errors.push(`${file}: standalone Simulation Worker process must not receive administrator or database credentials`);
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_service_api_key.ts") {
    for (const token of [
      "are mutually exclusive",
      "await stat(source.path)",
      "metadata.isFile()",
      "metadata.size > 4_096",
      'await readFile(source.path, "utf8")',
      "/\\s/u.test(token)"
    ]) {
      if (!source.includes(token)) errors.push(`${file}: Simulation service credentials must use one bounded environment or regular-file source (${token})`);
    }
  }
  if (file === "apps/api/src/routes/simulation_worker_observability_routes.ts") {
    for (const token of [
      "SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_ROUTE",
      "PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE",
      "PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE",
      "requireRoutePermission(",
      "SIMULATION_WORKER_TELEMETRY_OBSERVATIONS_ROUTE",
      "SIMULATION_WORKER_TELEMETRY_ALERT_EVENTS_ROUTE",
      'request.method === "POST" ? "write" : "read"',
      'requiredHeaderText(request, "idempotency-key"',
      "workerTelemetry.observationHistory({",
      "workerTelemetry.alertTransitionHistory({",
      "simulationWorkerFleetOpenMetrics(metrics)",
      'format !== "openmetrics"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation Worker telemetry routes must separate explicit idempotent writes from read-only bounded histories (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_fleet_sampler_coordination_service.ts") {
    for (const token of [
      "SimulationWorkerFleetSamplerPublicState",
      "...(result.state ? { state: result.state } : {})",
      "mutationResponse(\"complete\", state)",
      "mutationResponse(\"fail\", state)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Fleet sampler coordination must expose fencing tokens only to a successful lease winner (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/postgres_simulation_worker_store.ts") {
    for (const token of [
      "this.tenantScope(scope)",
      "queryPostgresTenant<T>(this.pool, this.tenantScope(scope)",
      "withPostgresTenantClient(this.pool, this.tenantScope(scope)",
      "createJob: (job, scope)",
      "getResult: (resultId, scope)",
      "markResultCommitted: (resultId, now, scope)",
      "payload->>'projectId' = $4",
      "job.projectId !== scope.projectId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Simulation Worker stores must use per-operation tenant scope (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_claim_runtime_handler.ts") {
    if (!source.includes("}, input.scope)")) {
      errors.push(`${file}: Simulation Worker claims must propagate authenticated tenant scope to the job store`);
    }
    for (const token of [
      "await options.workerStores.jobs.releaseJobLease(job.jobId",
      "requireClaimRegistration({",
      "capabilityKeys: registration.capabilityKeys",
      "registration.maxConcurrency",
      "leaseToken,",
      "throw error;"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: undelivered Simulation Worker claims must release the exact lease before failing (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_claim_contract.ts") {
    for (const token of [
      "registrationLeaseId: string",
      "simulation worker claim registrationLeaseId is required"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation Worker claims must require a registered machine lease (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_registration_service.ts") {
    for (const token of [
      "requireExecutionPrincipal(input:",
      "assertRegistrationOwner(current, requiredText(input.actor",
      "simulation worker registration lease has expired",
      'current.status !== "ready" && current.status !== "draining"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation Worker execution must remain bound to a live principal-owned registration (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_callback_runtime_handler.ts") {
    for (const token of [
      "createSimulationWorkerRegistrationService({",
      "await registrations.requireExecutionPrincipal({",
      "const workerId = input.callback.leaseOwner?.trim()",
      "workerId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation Worker callbacks must bind fencing tokens to the registered service principal (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_callback_service.ts") {
    for (const token of [
      "const scope = input.scope ?? input.run",
      "requireCallbackJob(input.stores.jobs, input.callback, scope)",
      "input.decisionAt,",
      "scope"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation Worker callbacks must propagate run tenant scope through job and result writes (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/memory_simulation_worker_output_replay_source.ts") {
    for (const token of [
      "replayKey(query.resultId, defaultScope, scope)",
      "replayKey(input.resultId, defaultScope, scope)",
      "platformTenantScope({ ...defaultScope, ...scope })"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation Worker output replay memory state must be tenant keyed (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_state.ts") {
    for (const token of [
      "scope?: SimulationProjectScope",
      "retryStateKey(state.resultId, defaultScope)",
      "retryStateKey(stored.resultId, defaultScope, scope)",
      "tenantRetryStates(states, defaultScope, scope)",
      "platformTenantScope({ ...defaultScope, ...scope })"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation pending recovery retry state must be tenant scoped (${token})`);
      }
    }
    if (/states\.set\(stored\.resultId/.test(source)) {
      errors.push(`${file}: Simulation pending recovery retry state must not use globally colliding result ids`);
    }
  }
  if (file === "apps/api/src/platform/simulation/postgres_simulation_retry_state_provider.ts") {
    for (const token of [
      "const tenantScope = this.tenantScope(scope)",
      "queryPostgresTenant<PayloadRow<SimulationWorkerPendingRecoveryRetryState>>(",
      "tenantScope,",
      "return { ...this.scope, ...scope }"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Simulation retry state must use per-operation tenant scope (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle.ts") {
    for (const token of [
      "listDueRetryStates(input.now, input.dueLimit, input.scope)",
      "...(input.scope ? { scope: input.scope } : {})"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation pending recovery cycle must propagate tenant scope (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/simulation/simulation_worker_pending_commit_reload.ts") {
    for (const token of [
      "getResult(input.retryState.resultId, input.scope)",
      "getRun(result.runId, input.scope)",
      "getCommittedTick(result.runId, result.tickIndex, scope)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation pending recovery reload must propagate tenant scope (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_scheduler_lifecycle.ts") {
    for (const token of [
      "runtime.services.simulationPendingRecoveryScheduler?.status()",
      "enabled: status?.enabled === true",
      "scheduler.start()",
      "runtime.services.simulationPendingRecoveryScheduler?.stop()"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: canonical runtime lifecycle must use the composed Simulation recovery service as its single enablement and shutdown authority (${token})`);
      }
    }
    if (source.includes("DEFAULT_SIMULATION_PENDING_RECOVERY_CONFIG")) {
      errors.push(`${file}: canonical runtime lifecycle must not shadow the Simulation recovery service environment gate with a second default-disabled config`);
    }
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_services.ts") {
    for (const token of [
      'let simulationPendingRecoveryScheduler: PlatformRuntimeServices["simulationPendingRecoveryScheduler"]',
      "simulationPendingRecovery: simulationPendingRecoveryScheduler.status()",
      "get simulationPendingRecoveryScheduler()",
      "set simulationPendingRecoveryScheduler(service)",
      "Object.assign(services, {"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Simulation recovery runtime composition and system status must remain bound to the active memory or PostgreSQL scheduler (${token})`);
      }
    }
    if (/return\s*\{\s*\.\.\.services,/u.test(source)) {
      errors.push(`${file}: platform core composition must preserve one service registry identity for runtime closures and later PostgreSQL attachment`);
    }
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_simulation.ts") {
    for (const token of [
      "attachPostgresPlatformCoreSimulationRuntime(",
      "services.simulationPendingRecoveryScheduler = createPlatformCoreSimulationPendingRecoveryScheduler(",
      "attachSimulationWorkerRuntime(services,"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Simulation subcomposition must replace the memory worker runtime and recovery scheduler (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_dependency_health.ts") {
    for (const token of [
      '"simulation-pending-recovery-scheduler"',
      "services.simulationPendingRecoveryScheduler?.status().enabled === true",
      "simulationPendingRecoverySchedulerStatus(this.services.simulationPendingRecoveryScheduler?.status())"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime dependency health must project the configured Simulation pending recovery scheduler (${token})`);
      }
    }
  }
  if (file === "apps/api/src/actions/proposals/write_proposal_service.ts"
    && !source.includes("./write_proposal_repository.js")) {
    for (const token of [
      "actionWriteCacheKey(proposal.proposalId, proposal)",
      "actionWriteCacheKey(proposalId, tenantFilters)",
      "actionWriteCacheKey(outbox.outboxId, outbox)",
      "actionWriteCacheKey(outboxId, tenantFilters)",
      "const tenantFilters = requiredActionWriteTenantScope(filters)",
      "const tenant = requiredActionWriteTenantScope(scope)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed write proposal and outbox memory caches must be tenant keyed (${token})`);
      }
    }
    if (source.includes("platformTenantScope(scope ?? {})")) {
      errors.push(`${file}: governed write cache tenant scope must fail closed instead of inheriting the platform default tenant`);
    }
    if (
      /records\.get\(proposalId\)|outboxRecords\.get\(outboxId\)|withCachedRecordRollback\(records,\s*(?:proposal\.proposalId|outbox\.outboxId)/.test(source)
    ) {
      errors.push(`${file}: governed write memory caches must not use globally colliding proposal or outbox ids`);
    }
    for (const token of [
      "claimOutboxForDrain(outboxRecords, options, limit, now, request.force === true, tenantFilters)",
      "getVisibleOutbox(outboxRecords, options, outboxId, filters)",
      "getPersistedOutbox(options, outboxId, tenantFilters)",
      "listPersistedOutboxForDrain(options, bounded,",
      "options.persistence.claimWriteExecutionOutbox",
      "options.persistence.getWriteExecutionOutbox",
      "options.persistence.listWriteExecutionOutboxForDrain"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed write outbox retry/drain must use exact and eligible persistence reads instead of fixed visible-list windows (${token})`);
      }
    }
    if (source.includes("listVisibleOutbox(outboxRecords, options, 200, filters)")) {
      errors.push(`${file}: governed write outbox retry must not scan a fixed 200-record visible window`);
    }
    if (source.includes("listVisibleOutbox(outboxRecords, options, Math.max(limit, 50), filters)")) {
      errors.push(`${file}: governed write outbox drain must not select eligible work from a fixed latest-record window`);
    }
  }
  if (file === "apps/api/src/actions/proposals/write_proposal_repository.ts") {
    for (const token of [
      "actionWriteCacheKey(proposalId, tenantFilters)",
      "actionWriteCacheKey(outboxId, tenantFilters)",
      "actionWriteCacheKey(proposal.proposalId, proposal)",
      "actionWriteCacheKey(outbox.outboxId, outbox)",
      "const tenantFilters = requiredActionWriteTenantScope(filters)",
      "export async function claimOutboxForDrain",
      "getPersistedOutbox(options, outboxId, tenantFilters)",
      "listPersistedOutboxForDrain(options, bounded,",
      "options.persistence.claimWriteExecutionOutbox",
      "options.persistence.getWriteExecutionOutbox",
      "options.persistence.listWriteExecutionOutboxForDrain"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed write repository must keep tenant-keyed cache and exact outbox persistence reads (${token})`);
      }
    }
    if (source.includes("platformTenantScope(scope ?? {})")) {
      errors.push(`${file}: governed write cache tenant scope must fail closed instead of inheriting the platform default tenant`);
    }
    if (/records\.get\(proposalId\)|outboxRecords\.get\(outboxId\)|withCachedRecordRollback\(records,\s*(?:proposal\.proposalId|outbox\.outboxId)/.test(source)) {
      errors.push(`${file}: governed write memory caches must not use globally colliding proposal or outbox ids`);
    }
  }
  if (file === "apps/api/src/actions/proposals/write_proposal_execution.ts") {
    for (const token of [
      "const tenantFilters = requiredActionWriteTenantScope(filters)",
      "claimOutboxForDrain(outboxRecords, options, limit, now, request.force === true, tenantFilters)",
      "getVisibleOutbox(outboxRecords, options, outboxId, filters)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed write execution must drain and retry only the exact scoped outbox (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/storage/audit_store.ts") {
    for (const token of [
      "dataConnectionAudit.listOperationsPage(namespace",
      "dataConnectionAudit.listSyncRunsPage(namespace",
      "dataConnectionAudit.listSyncSnapshotsPage(namespace",
      "dataConnectionAudit.listSyncSchedulesPage(namespace",
      "dataConnectionAudit.listSourceMirrorsPage(namespace",
      "dataConnectionAudit.listSourceMirrorRunsPage(namespace",
      "dataConnectionAudit.listSourceMirrorCheckpointsPage(namespace",
      "dataConnectionAudit.listMirrorSchemaSnapshotsPage(namespace",
      "dataConnectionAudit.listMirrorSchemaReviewsPage(namespace",
      "nextDataConnectionAuditPaginationCursor",
      "seenCursors.has(cursorKey)",
      "pagination cursor did not advance",
      "nextCursor.startedAt",
      "nextCursor.runId",
      "nextCursor.finishedAt",
      "nextCursor.operationId",
      "nextCursor.finishedAt",
      "nextCursor.updatedAt",
      "nextCursor.mirrorId",
      "nextCursor.dueAt",
      "nextCursor.checkpointId",
      "nextCursor.recordedAt",
      "nextCursor.snapshotId",
      "nextCursor.requestedAt",
      "nextCursor.reviewId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection audit listings with page APIs must page through dedicated persistence instead of stopping at fixed bounded pages (${token})`);
      }
    }
    if (/\.listSyncRuns\(namespace,\s*bounded,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection sync run audit listing must not stop at a fixed bounded run page`);
    }
    if (/\.listOperations\(namespace,\s*bounded,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection operation audit listing must not stop at a fixed bounded operation page`);
    }
    if (/\.listSyncSnapshots\(namespace,\s*bounded,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection sync snapshot audit listing must not stop at a fixed bounded snapshot page`);
    }
    if (/\.listSyncSchedules\(namespace,\s*bounded,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection sync schedule audit listing must not stop at a fixed bounded schedule page`);
    }
    if (/\.listSourceMirrors\(namespace,\s*bounded,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection source mirror listing must not stop at a fixed bounded mirror page`);
    }
    if (/\.listSourceMirrorRuns\(namespace,\s*bounded,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection source mirror run listing must not stop at a fixed bounded run page`);
    }
    if (/\.listSourceMirrorCheckpoints\(namespace,\s*bounded,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection source mirror checkpoint listing must not stop at a fixed bounded checkpoint page`);
    }
    if (/\.listMirrorSchemaSnapshots\(namespace,\s*bounded,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection mirror schema snapshot listing must not stop at a fixed bounded snapshot page`);
    }
    if (/\.listMirrorSchemaReviews\(namespace,\s*bounded,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection mirror schema review listing must not stop at a fixed bounded review page`);
    }
  }
  if (file === "apps/api/src/data_connection/storage/connector_agent_registry_store.ts") {
    for (const token of [
      "connectorAgents.listConnectorAgentsPage(namespace",
      "connectorAgents.findDispatchableConnectorAgent(",
      "connectorAgents.getConnectorAgent(namespace"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection connector agent registry must use bounded pages, exact reads, and direct dispatch selection (${token})`);
      }
    }
    if (source.includes("listAllConnectorAgents") || /\.listConnectorAgents\(namespace/.test(source)) {
      errors.push(`${file}: Data Connection connector agent registry must not rebuild or read the full registry`);
    }
  }
  if (file === "apps/api/src/data_connection/sync/mirror_projection.ts") {
    for (const token of [
      "artifactStore.readRows(",
      "generations.stageRows(",
      "generations.stageDeletes(",
      "generations.seal(",
      "DATA_CONNECTION_MIRROR_GENERATION_STAGE_MAX_BYTES"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection mirror projection must stream immutable generations through bounded staging (${token})`);
      }
    }
    if (/listCurrentMirroredDatasetRowsForProjection|projectedDataConnectionMirroredDatasetRowsAfterWrite/.test(source)) {
      errors.push(`${file}: Data Connection mirror projection must not restore whole-active-view reconstruction`);
    }
    if (!source.includes("audit.listMirrorSchemaReviewsPage(namespace") || !source.includes("limit: 1")) {
      errors.push(`${file}: Data Connection generation governance must query one approved schema review through dedicated page persistence`);
    }
    if (/audit\.listMirrorSchemaReviews\s*\(/.test(source)) {
      errors.push(`${file}: Data Connection generation governance must not use the fixed-window schema review list`);
    }
    if (source.includes("commitPlatformDatasetKernelProjectionWriteBatch")) {
      errors.push(`${file}: Data Connection mirror projection must not commit DatasetKernel state outside the sync run transaction`);
    }
  }
  if (file === "apps/api/src/data_connection/storage/mirror_dataset_store.ts") {
    if (/writeRows\s*\(|writeDataConnectionMirroredDatasetRows|projectedDataConnectionMirroredDatasetRowsAfterWrite/.test(source)) {
      errors.push(`${file}: Data Connection mirror dataset store must remain a generation-backed read-only surface`);
    }
  }
  if (file === "apps/api/src/data_connection/connectors/service.ts") {
    for (const token of [
      "mirrorDatasetStore.listRowsPage({",
      "dataConnectionMirroredDatasetRowsResponse(page",
      "filters.cursor ? { cursor: filters.cursor } : {}"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection mirrored dataset row service must expose cursor-paged row lists (${token})`);
      }
    }
    if (/mirrorDatasetStore\.listRows\(limit,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection mirrored dataset row service must not call the bounded row list wrapper`);
    }
  }
  if (file === "apps/api/src/routes/data_connection_mirror_writeback_routes.ts"
    || (file === "apps/api/src/routes/data_connection.ts"
      && (
        source.includes("dataConnectionMirroredDatasetRowCursorFromUrl(")
        || source.includes("dataConnectionMirroredDatasetRowScopeFromUrl(")
      ))) {
    for (const token of [
      "dataConnectionMirroredDatasetRowCursorFromUrl(url)",
      "cursorUpdatedAt",
      "cursorRowId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection mirrored dataset row routes must parse cursor pairs for row lists (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/data_connection_mirror.ts") {
    for (const token of [
      "DataConnectionMirroredDatasetRowsResponse",
      "extends PageEnvelope<DataConnectionMirroredDatasetRowRecord, DataConnectionMirroredDatasetRowCursor>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection mirrored dataset row responses must publish shared page cursors (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/models/platform_model_studio_store.ts") {
    for (const token of [
      "listAllModelStudioModels",
      "persistence.listModelsPage(namespace",
      "listAllModelStudioTrainingJobs",
      "persistence.listTrainingJobsPage(namespace",
      "nextModelStudioPaginationCursor",
      "seenCursors.has(cursorKey)",
      "pagination cursor did not advance"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Model Studio persistent store must page through all model and training-job records before building workspaces (${token})`);
      }
    }
    if (/persistence\.listModels\(namespace,\s*500/.test(source)) {
      errors.push(`${file}: Model Studio persistent store must not list models from a fixed 500-record window`);
    }
    if (/persistence\.listTrainingJobs\(namespace,\s*500/.test(source)) {
      errors.push(`${file}: Model Studio persistent store must not list training jobs from a fixed 500-record window`);
    }
  }
  if (file === "apps/api/src/ontology/storage/platform_ontology_overlays.ts") {
    for (const token of [
      "persistence.ontologyDefinitions?.listPublished",
      "listPublishedFoundryConfigOntologyDrafts"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Ontology overlay loading must use ontology projections or Foundry Config published-draft persistence instead of generic records (${token})`);
      }
    }
    if (source.includes("listAllPersistenceRecords")) {
      errors.push(`${file}: Ontology overlay loading must not scan generic persistence records`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_resource_management.ts") {
    for (const token of [
      "platform_resource_management_aip_usage",
      "platform_resource_management_usage_records",
      "platform_resource_management_budgets",
      "platform_resource_management_anomaly_detectors",
      "platform_resource_management_resource_queues"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Resource Management PostgreSQL persistence must use dedicated Resource Management tables instead of generic records (${token})`);
      }
    }
    if (source.includes("createPlatformResourceManagementRecordPersistence") || source.includes("platform_records") || source.includes("listAllPersistenceRecords")) {
      errors.push(`${file}: Resource Management PostgreSQL persistence must not route records through generic platform_records`);
    }
  }
  if (file === "apps/api/src/data_connection/connectors/registry_materialization_service.ts") {
    if (!source.includes("projectResources.searchResources(") && !source.includes("projectResources.searchResources!(")) {
      errors.push(`${file}: Data Connection scoped registry materialization must use project-resource projection search instead of scanning project resource lists (projectResources.searchResources())`);
    }
    for (const token of [
      "projectId: filters.projectId",
      "resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE",
      "const fetchLimit = pageSize + 1",
      "encodeProjectResourceCursor(lastResource)",
      "...(cursor ? { cursor } : {})",
      "scopedRegistryResourceLimit",
      "maxResources - resources.length",
      "registryControlPlaneLimitError(\"project resources\"",
      "scopedRegistryStreamDefinitionLimit",
      "limit: maxDefinitions + 1",
      "definitions.length > maxDefinitions"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection scoped registry materialization must use project-resource projection search instead of scanning project resource lists (${token})`);
      }
    }
    if (/\.listResources\s*\(/.test(source)) {
      errors.push(`${file}: Data Connection scoped registry materialization must not scan project resource lists`);
    }
    if (/const\s+searchResources\s*=\s*[^;\n]*projectResources\??\.searchResources/.test(source)) {
      errors.push(`${file}: Data Connection scoped registry materialization must preserve project-resource persistence method context`);
    }
    if (/projectResources\.searchResources[\s\S]{0,900}limit:\s*500[\s\S]{0,300}\)/.test(source)) {
      errors.push(`${file}: Data Connection scoped registry materialization must not stop at a fixed single project-resource projection page`);
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic.ts") {
    // The service is a composition root. Project-resource validation lives in
    // platform_logic_project_resources.ts so the runtime cannot quietly grow a
    // second resource-list implementation when the service is split further.
    if (!source.includes("logicProjectResourceWriteOperations")) {
      for (const token of [
        "projects.getResource",
        "readLogicProjectResourceById",
        "logic project resource lookup is unavailable"
      ]) {
        if (!source.includes(token)) {
          errors.push(`${file}: Logic project resource binding must use exact project resource lookup instead of scanning project resource lists (${token})`);
        }
      }
    }
    if (!source.includes("listAllPersistedLogicDrafts(options.appRoot, storage, options.persistence")) {
      errors.push(`${file}: Logic published draft runtime cache must use the all-pages Logic draft helper`);
    }
    if (/listPersistedLogicDrafts\(options\.appRoot,\s*500\b/.test(source)) {
      errors.push(`${file}: Logic published draft runtime cache must page through all persisted drafts instead of stopping at a fixed 500-draft page`);
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_project_resources.ts") {
    for (const token of [
      "projects.getResource",
      "readLogicProjectResourceById",
      "logic project resource lookup is unavailable",
      "project resource must have resourceType runtime-logic"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic project resource binding must use exact project resource lookup instead of scanning project resource lists (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_runs.ts") {
    for (const token of [
      "logicRuns.summarizeRunHistory",
      "logicRunHistorySummaryWithCurrentRun",
      "{ run }"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic run active-view summaries must use persistence-native full-history summaries (${token})`);
      }
    }
    if (/logicHistoryActiveViewSummaryAfterRunUpsert[\s\S]{0,900}listRuns\(namespace,\s*500/.test(source)) {
      errors.push(`${file}: Logic run active-view summaries must not stop at a fixed 500-row run page`);
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_eval_runs.ts") {
    for (const token of [
      "logicEvalRuns.summarizeRunHistory",
      "logicRunHistorySummaryWithCurrentEvalRun",
      "{ evalRun }"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic eval-run active-view summaries must use persistence-native full-history summaries (${token})`);
      }
    }
    if (/logicHistoryActiveViewSummaryAfterEvalRunUpsert[\s\S]{0,900}listRuns\(namespace,\s*500/.test(source)) {
      errors.push(`${file}: Logic eval-run active-view summaries must not stop at a fixed 500-row run page`);
    }
  }
  if (file === "apps/api/src/routes/project_logic_routes.ts") {
    for (const token of [
      "projects.authorizeResource(",
      '"update"',
      "project logic resource update authorization is unavailable",
      "routeErrorStatus(error) === 404"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Project Logic resource mutations must use exact update authorization instead of a read lookup or resource list scan (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/projects.ts" && source.includes("getProjectLogicResource")) {
    for (const token of [
      "projects.getResource(projectId, resourceId, accessOptions)",
      "project resource lookup service is unavailable",
      "routeErrorStatus(error) === 404"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Project Logic resource binding routes must use exact project resource lookup instead of scanning project resource lists (${token})`);
      }
    }
  }
  const exactProjectResourceLookupContracts = new Map([
    ["apps/api/src/platform/agents/platform_agent_service_scope.ts", [
      "readAgentProjectResourceById",
      "projects.getResource",
      "agent project resource lookup is unavailable"
    ]],
    ["apps/api/src/workshop/workshop.ts", [
      "projects.getResource(projectId, resourceId",
      "workshop project resource lookup is unavailable",
      "serviceErrorStatus(error) === 404"
    ]],
    ["apps/api/src/pipeline/core/workspace.ts", [
      "readPipelineResourceById",
      "pipeline resource lookup service is unavailable",
      "projects.getResource"
    ]],
    ["apps/api/src/routes/route_project_access.ts", [
      "readRouteProjectResourceById",
      "project resource lookup service is unavailable",
      "projects.getResource"
    ]],
    ["apps/api/src/routes/data_connection_source_routes.ts", [
      "readDataConnectionProjectResourceById",
      "data connection project resource lookup service is unavailable",
      "projects.getResource"
    ]]
  ]);
  const exactProjectResourceLookupTokens = exactProjectResourceLookupContracts.get(file);
  if (exactProjectResourceLookupTokens) {
    for (const token of exactProjectResourceLookupTokens) {
      if (!source.includes(token)) {
        errors.push(`${file}: project-resource id validation must use exact project resource lookup instead of scanning project resource lists (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/project_logic_routes.ts"
    || (file === "apps/api/src/routes/projects.ts" && (
      source.includes("projectLogicDraftIdFromResource")
      || source.includes("getProjectLogicDraftId")
      || /logic\.listDrafts\(500,/.test(source)
    ))) {
    for (const token of [
      "projectLogicDraftIdFromResource",
      "resource.metadata?.draftId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Project Logic draft reuse must read draft ids from exact project resource metadata instead of scanning Logic drafts (${token})`);
      }
    }
    if (/logic\.listDrafts\(500,\s*\{[\s\S]{0,240}resourceId/.test(source)) {
      errors.push(`${file}: Project Logic draft reuse must not scan a fixed Logic draft page by resource id`);
    }
  }
  if (strictPersistenceFallbackFiles.has(file) && !source.includes("rethrowConfiguredPersistenceError")) {
    errors.push(`${file}: configured PostgreSQL persistence failures must not silently fall back to filesystem storage`);
  }
  if (
    atomicPersistenceWriteFiles.has(file) &&
    !source.includes("writeBatch") &&
    !source.includes("commitPlatformDatasetKernelProjectionWriteBatch")
  ) {
    errors.push(`${file}: record/value plus event persistence must use PlatformPersistenceService.writeBatch for transactional control-plane writes`);
  }
  checkGenericPersistenceBusinessBoundary(file, source, errors);
}

function checkGenericPersistenceBusinessBoundary(file, source, errors) {
  if (!file.startsWith("apps/api/src/") || file.endsWith(".test.ts")) return;
  if (genericPersistenceAllowedPrefixes.some((prefix) => file.startsWith(prefix))) return;
  const forbidden = [
    /\.getRecord(?:<[^>]+>)?\s*\(/,
    /\.listRecords(?:<[^>]+>)?\s*\(/,
    /\.upsertRecord(?:<[^>]+>)?\s*\(/,
    /\.deleteRecord(?:<[^>]+>)?\s*\(/,
    /\.getValue(?:<[^>]+>)?\s*\(/,
    /\.setValue(?:<[^>]+>)?\s*\(/,
    /\.deleteValue(?:<[^>]+>)?\s*\(/,
    /\bkind\s*:\s*["']record\.upsert["']/,
    /\bkind\s*:\s*["']value\.set["']/
  ];
  for (const pattern of forbidden) {
    if (pattern.test(source)) {
      errors.push(`${file}: production services must use dedicated persistence extensions instead of generic record/value storage`);
      return;
    }
  }
}
