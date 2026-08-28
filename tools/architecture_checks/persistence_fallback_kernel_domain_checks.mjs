const sqlOffsetPaginationPattern = /\boffset\s+(?:\$\d+|\d+|all\b|\$\{)/i;

export function checkPersistenceKernelDomainBoundary(file, source, errors) {
  if (file === "packages/shared/src/platform_dataset_kernel_fixed_digest.ts") {
    for (const token of [
      "DIGEST_TEXT_CHUNK_CODE_UNITS",
      "DIGEST_TEXT_BUFFER_BYTES",
      "activeObjects = new WeakSet<object>()",
      "contains a cyclic reference"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared Dataset Kernel digests must stay fixed-size, chunked, depth-bounded, and cycle-safe (${token})`);
      }
    }
    if (/JSON\.stringify\(/.test(source)) {
      errors.push(`${file}: shared Dataset Kernel digests must not serialize the whole input value`);
    }
  }
  if (file === "packages/shared/src/platform_dataset_kernel_core.ts") {
    for (const token of [
      "platformDatasetKernelFixedValueDigest",
      "platformDatasetKernelPrimitiveRecords",
      "platformDatasetKernelPrimitiveRecordReady"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Kernel primitive envelopes must use bounded identities and reuse normalized record arrays (${token})`);
      }
    }
    if (/JSON\.stringify\(/.test(source) || /new TextEncoder\(\)\.encode\(stringRecordKey/.test(source)) {
      errors.push(`${file}: Dataset Kernel primitive identities must not build or encode whole serialized values`);
    }
    if (/rowEvents:\s*value\.rowEvents\.map\(/.test(source)) {
      errors.push(`${file}: Dataset Kernel read models must not shallow-copy every normalized Row Event`);
    }
  }
  if (file === "packages/shared/src/platform_dataset_kernel_runtime.ts") {
    for (const token of [
      "platformDatasetKernelFixedCollectionDigest",
      "platformDatasetKernelRowEventLineageEvidence",
      "platformDatasetKernelRowEventSources",
      "platformDatasetKernelRowEventDatasets"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Kernel read-model lineage aggregation must stream row metadata into bounded summaries (${token})`);
      }
    }
    if (/rowEvents\.(?:map|flatMap)\(/.test(source)) {
      errors.push(`${file}: Dataset Kernel read-model lineage aggregation must not copy whole row-event arrays`);
    }
  }
  if (file === "packages/shared/src/platform_dataset_kernel_transaction_plan.ts") {
    for (const token of [
      "rowEventRecordIdsDigest",
      "platformDatasetKernelRowEventRecordIds",
      "platformDatasetKernelFixedCollectionDigest"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Kernel commit contracts must summarize row-event identities without duplicating every row (${token})`);
      }
    }
    if (/requiredPrimitives[\s\S]{0,1000}\.\.\.input\.rowEvents\.map\(/.test(source)) {
      errors.push(`${file}: Dataset Kernel commit contracts must not duplicate every row event in requiredPrimitives`);
    }
  }
  if (file === "packages/shared/src/platform_dataset_kernel_metadata.ts") {
    for (const token of [
      "objectIndexTypeSummaryRowEvents",
      "Object.entries(snapshot.objectTypes)",
      "object-index-object-type-row"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object Index Dataset Kernel projection must summarize dedicated snapshots by object type (${token})`);
      }
    }
    if (/const\s+rowEvents\s*=\s*records\.map\(/.test(source)) {
      errors.push(`${file}: Object Index Dataset Kernel projection must not duplicate every indexed object as a generic Row Event`);
    }
    for (const token of [
      "globalSearchDocumentKindSummaryRowEvents",
      "global-search-document-kind-row"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Global Search Dataset Kernel projection must summarize dedicated snapshots by document kind (${token})`);
      }
    }
    if (/const\s+rowEvents\s*=\s*documents\.map\(/.test(source)) {
      errors.push(`${file}: Global Search Dataset Kernel projection must not duplicate every search document as a generic Row Event`);
    }
  }
  if (file === "packages/shared/src/platform_dataset_kernel_asset_graph.ts") {
    for (const token of [
      "assetGraphKindSummaryRowEvents",
      "asset-graph-kind-row",
      "graph.nodes.length + graph.edges.length"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Asset Graph Dataset Kernel projection must summarize dedicated graph rows by kind (${token})`);
      }
    }
    if (/graph\.nodes\.map\([^\n]+assetGraphNodeRowEvent/.test(source) || /graph\.edges\.map\([^\n]+assetGraphEdgeRowEvent/.test(source)) {
      errors.push(`${file}: Asset Graph Dataset Kernel projection must not duplicate every dedicated node or edge as a generic Row Event`);
    }
  }
  if (file === "apps/api/src/core/persistence/platform_dataset_kernel_read_planner.ts") {
    if (/activeView\.rowCount\s*!==\s*head\.rowEventCount/.test(source)) {
      errors.push(`${file}: projection-head proof must not equate emitted event count with materialized active-view row count`);
    }
  }
  if (file === "apps/api/src/platform/objects/platform_object_index.ts") {
    if (/activeView\.rowCount\s*===\s*projectionHead\.rowEventCount/.test(source)) {
      errors.push(`${file}: Object Index projection-head proof must not equate object count with summarized event count`);
    }
  }
  if (file === "packages/shared/src/platform_dataset_kernel_transaction_relations.ts") {
    if (!source.includes("rowEvents: validRowEvents ?? rowEvents")) {
      errors.push(`${file}: valid Dataset Kernel Row Event collections must reuse the caller array instead of duplicating every reference`);
    }
    if (/rowEvents\.filter\(platformDatasetKernelRowEventRelationEntryReady\)/.test(source)) {
      errors.push(`${file}: Dataset Kernel Row Event relation validation must not copy the full valid collection`);
    }
  }
  if (file === "packages/shared/src/platform_dataset_kernel_transaction_schema_governance.ts") {
    if (/const\s+(?:referenced|embedded)RowEvents\s*=\s*input\.rowEvents\.filter/.test(source)) {
      errors.push(`${file}: schema-governance validation must not duplicate the complete Row Event reference array`);
    }
  }
  if ([
    "packages/shared/src/platform_dataset_kernel_project_resources.ts",
    "packages/shared/src/platform_dataset_kernel_execution_history.ts",
    "packages/shared/src/platform_dataset_kernel_governed_actions.ts"
  ].includes(file)) {
    if (!source.includes("platformDatasetKernelFixedCollectionDigest")) {
      errors.push(`${file}: Dataset Kernel collection metadata must use the shared fixed-size digest`);
    }
    if (/evidence:\s*[^\n]*\.flatMap\(/.test(source)
      || /upstream:\s*[^\n]*\.map\(/.test(source)
      || /\.sort\(\)\.join\(["']\|["']\)/.test(source)) {
      errors.push(`${file}: Dataset Kernel top-level lineage and digests must not expand with every source row`);
    }
  }
  if (file === "apps/api/src/workflow_lineage/relationships/relationships.ts") {
    if (!source.includes("platformDatasetKernelWriteProjectionFromWorkflowLineageMutation({")) {
      errors.push(`${file}: Workflow Lineage mutations must publish delta Dataset Kernel row events`);
    }
    if ((source.match(/platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild\(\{/g)?.length ?? 0) !== 1) {
      errors.push(`${file}: full Workflow Lineage Dataset Kernel projections must remain exclusive to explicit rebuilds`);
    }
  }
  if (file === "apps/api/src/core/persistence/platform_dataset_kernel_projection_transaction.ts") {
    for (const token of [
      "platformDatasetKernelLedgerTransactionProof(transaction)",
      "platformDatasetKernelLedgerActiveViewProof(writeProjection.activeView)",
      "platformDatasetKernelLedgerLineageReference(writeProjection.lineage)",
      "commitContract: writeProjection.projectionPlan.commitContract"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Kernel ledger v2 must store only narrow transaction, active-view, lineage, and commit proofs (${token})`);
      }
    }
    if (/payload\s*:\s*\{[\s\S]{0,2000}?\bwriteProjection\s*:/.test(source)
      || /JSON\.stringify\(writeProjection\)/.test(source)) {
      errors.push(`${file}: Dataset Kernel ledger v2 must not embed or serialize the full write projection`);
    }
    if (/JSON\.stringify\(projectionWithoutRows\)/.test(source)) {
      errors.push(`${file}: Dataset Kernel ledger must not stringify a shallow whole-projection copy before removing nested row-scale structures`);
    }
  }
  // Workflow Lineage's memory implementation lives in the domain-specific
  // Logic extension. The top-level memory factory only composes extensions;
  // checking that factory for pagination tokens made the guard drift from the
  // code it was intended to protect.
  if (file === "apps/api/src/core/persistence/platform_persistence_memory_logic.test_support.ts") {
    for (const token of [
      "listRelationshipStatesPage",
      "listRemovedEdgeStatesPage",
      "Math.min(Math.floor(options.limit ?? 1000), 1000)",
      "nextCursor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: memory Workflow Lineage paged reads must mirror the 1000-row production keyset page contract (${token})`);
      }
    }
    if (/Math\.min\s*\(\s*Math\.floor\(options\.limit\s*\?\?\s*1000\)\s*,\s*5000\s*\)/.test(source)) {
      errors.push(`${file}: memory Workflow Lineage paged reads must not allow 5000-row test-only pages`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_secrets.ts") {
    for (const token of [
      "upsertPostgresPlatformSecret",
      "upsertPostgresPlatformSecrets",
      "PostgresPlatformSecretPersistence",
      "platform_secrets",
      "jsonb_to_recordset",
      "serializedPostgresJsonbBatches",
      "secretOperationTenantGroups",
      "batch.json",
      "owner_user_id",
      "owner_username"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Secret PostgreSQL reads and writes must stay in the dedicated helper while preserving bulk upsert paths (${token})`);
      }
    }
    if (/chunks\(operations\.map/.test(source) || /JSON\.stringify\(batch\)/.test(source)) {
      errors.push(`${file}: Secret bulk writes must not materialize whole transformed arrays or use row-only batches`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_model_resources.ts") {
    for (const token of [
      "upsertPostgresModelResourceRegistry",
      "PostgresPlatformModelResourceRegistryPersistence",
      "MODEL_RESOURCE_REGISTRY_RESOURCE_KIND",
      "registerPostgresPlatformResourceKind",
      "upsertPostgresPlatformResource",
      "PostgresPlatformResourceKernelPersistence",
      "assets.length",
      "endpoints.length",
      "bindings.length",
      "vectorIndexes.length"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Model Resource registry PostgreSQL reads and writes must stay in the dedicated helper (${token})`);
      }
    }
    if (source.includes("platform_model_resource_registries")) {
      errors.push(`${file}: Model Resource registry must use the governed resource kernel instead of the legacy singleton table`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_objects.ts") {
    for (const token of [
      "replacePostgresObjectIndex",
      "platformObjectIndexSearchText",
      "platformObjectIndexPropertyText",
      "serializedPostgresJsonbBatches",
      "batch.json",
      "serializedPostgresJsonbBatches(lastByConflictKey(operation.objects",
      "maxRows: maxItems",
      "maxBytes: maxEncodedBytes",
      "platform_object_index_snapshots",
      "is_latest = true",
      "replacePostgresActiveProjectObjectIndex",
      "assertPostgresProjectObjectLinksInScope",
      "replacement_scope = $4",
      "parent_snapshot_id, replacement_data_source_prefix, delta_depth",
      "pg_advisory_xact_lock",
      "snapshot_id",
      "is_latest = false",
      "is_latest, indexed_at"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object Index bulk writes must stay in the dedicated PostgreSQL objects helper (${token})`);
      }
    }
    if (sqlOffsetPaginationPattern.test(source)) {
      errors.push(`${file}: Object Index replacement writes must not use offset pagination; use bounded keyset or retention-window cleanup`);
    }
    if (/chunks\(operations\.map\(/.test(source)
      || /jsonbChunks\(lastByConflictKey\(operation\.(?:providers|objects|links)[\s\S]{0,500}\.map\(/.test(source)
      || /JSON\.stringify\(refs\.map\(/.test(source)
      || /new Set\(operation\.objects\.map\(/.test(source)) {
      errors.push(`${file}: Object Index historical replay writes must not materialize whole transformed datasets`);
    }
    if (source.includes("pruneObjectIndexSnapshots") || /delete from platform_object_index_snapshots/.test(source)) {
      errors.push(`${file}: Object Index publication must queue bounded compaction instead of deleting retained snapshots inline`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_sets.ts") {
    for (const token of [
      "upsertPostgresObjectSet",
      "upsertPostgresObjectSets",
      "upsertPostgresSavedObjectSet",
      "upsertPostgresSavedObjectSets",
      "replaceObjectSetMembersForCollections",
      "replacePostgresObjectSetMembersFromQuery",
      "upsertPostgresObjectSetPolicies",
      "serializedPostgresJsonbBatches",
      "objectOperationTenantGroups",
      "batch.json",
      "serializedPostgresJsonbBatches(collectionMemberRows(collections)",
      "row_number() over",
      "with batch as",
      "objectSetMemberMaterializationBatchSize",
      "PLATFORM_OBJECT_SET_MEMBER_MATERIALIZATION_BATCH_SIZE",
      "latestObjectIndexSnapshotIdForMaterialization",
      "addObjectSetMemberProjectScopeFilter"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ObjectSet bulk writes must stay in the dedicated PostgreSQL ObjectSet helper (${token})`);
      }
    }
    if (sqlOffsetPaginationPattern.test(source)) {
      errors.push(`${file}: ObjectSet bulk writes must not use offset pagination; use bounded keyset materialization`);
    }
    if (/collections\.flatMap\(/.test(source)
      || /replaceObjectSetMembersForCollections\(\s*client,\s*group\.map\(/s.test(source)) {
      errors.push(`${file}: ObjectSet membership writes must not materialize whole transformed datasets`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_copy.ts") {
    for (const token of [
      "boundedPostgresCopyTextBatches",
      "truncate platform_object_index_object_stage",
      "ordinal bigint not null",
      "select distinct on (object_key)",
      "order by object_key, ordinal desc"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object Index COPY deduplication must stay in the PostgreSQL stage (${token})`);
      }
    }
    if (/new Set</.test(source) || /new Set\(/.test(source)) {
      errors.push(`${file}: Object Index COPY must stream rows without retaining every object key in V8`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_dataset_kernel_copy.ts") {
    for (const token of [
      "boundedPostgresCopyTextBatches",
      "truncate platform_dataset_kernel_primitive_stage",
      "onRows"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Kernel COPY must keep staging and returned result processing bounded (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_compaction.ts") {
    for (const token of [
      "platform_object_index_snapshot_object_refs",
      "platform_object_index_snapshot_provider_refs",
      "platform_object_index_snapshot_link_refs",
      "from platform_active_object_providers",
      "from platform_active_object_links",
      "from platform_active_indexed_objects",
      "refs.physical_snapshot_id = scanned.snapshot_id",
      "active.object_key = scanned.object_key",
      "scanned as materialized",
      "storageGcObjectKeyCursor",
      "protected_snapshots as",
      "from protected_snapshots protected",
      "for update of snapshots skip locked",
      "for (const staleSnapshotId of retirementCandidates.staleSnapshotIds)",
      "objectIndexDeltaSquashWithinMutationBudget",
      "objectIndexSnapshotRetirementWithinMutationBudget",
      "withObjectIndexCompactionTransaction",
      "objectReferenceCompacted",
      "referenceCompacted",
      "locked_events as materialized",
      "limit $5",
      "deferredPrimitiveTransactionIds",
      "deltaSquashDeferred",
      "deferredSnapshotIds",
      "is_storage_segment = true"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object Index compaction must preserve narrow references and bounded dependency-safe retirement (${token})`);
      }
    }
    if (/insert into platform_indexed_objects[\s\S]{0,1200}from platform_active_indexed_objects_view/i.test(source)) {
      errors.push(`${file}: Object Index compaction must not copy the full active object payload plane into the logical snapshot`);
    }
    if (/insert into platform_object_(?:providers|links)[\s\S]{0,1200}from platform_active_object_(?:providers|links)_view/i.test(source)) {
      errors.push(`${file}: Object Index compaction must reference immutable provider/link rows instead of copying them into the sealed logical snapshot`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_compaction_support.ts") {
    for (const token of [
      "PLATFORM_OBJECT_INDEX_STORAGE_SEGMENT_GC_SCAN_SIZE",
      "PLATFORM_OBJECT_INDEX_COMPACTION_MUTATION_ROW_LIMIT",
      "withObjectIndexCompactionTransaction",
      "pg_advisory_xact_lock",
      "PLATFORM_OBJECT_INDEX_COMPACTION_STATEMENT_TIMEOUT_MS",
      'boundedEnvInteger(value, "PLATFORM_OBJECT_INDEX_PRUNE_BATCH_SIZE", 1, 1, 1)',
      "writeBatchTransactionGuardStatements"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object Index compaction support must preserve bounded short-transaction guards (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_global_search.ts") {
    for (const token of [
      "insertGlobalSearchDocuments",
      "serializedPostgresJsonbBatches(snapshot.documents",
      "maxRows: options.batchSize",
      "batch.json",
      "platform_global_search_documents"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Global Search document writes must use row-and-byte bounded JSONB batches (${token})`);
      }
    }
    if (/snapshot\.documents\.slice\(/.test(source)
      || /const rows = batch\.map\(/.test(source)
      || /JSON\.stringify\(rows\)/.test(source)) {
      errors.push(`${file}: Global Search document writes must not use row-only chunks or whole transformed batches`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index.ts") {
    if (/count\(\*\)\s+over/i.test(source)) {
      errors.push(`${file}: object index hot read paths must not use count(*) over(); use limit-plus-one keyset pagination and lower-bound totals`);
    }
    if (sqlOffsetPaginationPattern.test(source)) {
      errors.push(`${file}: object index hot read paths must not use offset pagination; use cursor-only keyset pagination`);
    }
    for (const token of [
      "limit + 1",
      "totalMode: \"lower_bound\"",
      "hasMore",
      "indexedObjectPageTotal",
      "nextObjectIdCursor(result.rows, limit)",
      "decodePlatformObjectIndexCursor",
      "with matched_object_keys as materialized",
      "select 1 from matched_object_keys search_candidates",
      "candidateSetSql",
      "platform_active_indexed_objects_view",
      "exists (",
      "usesSearch",
      "platform_effective_indexed_objects_by_keys",
      "queryObjectSetMembers",
      "decodePlatformObjectSetMemberCursor",
      "nextObjectSetMemberCursor",
      "ordinal >"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: object index hot read paths must preserve keyset pagination and lower-bound total semantics (${token})`);
      }
    }
    if (source.includes("postgresObjectSearchPredicate")) {
      errors.push(`${file}: low-privilege Object Index reads must use tenant-safe candidate functions instead of direct non-leakproof text predicates behind RLS`);
    }
    if (/platform_active_indexed_objects_view[\s\S]{0,500}search_text\s*(?:like|~)/i.test(source)) {
      errors.push(`${file}: Object Index text search must use tenant-safe physical candidates instead of filtering the security-barrier active view`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_query.ts") {
    for (const token of [
      "postgresObjectSearchCandidateSet",
      "latestIndexedObjectSnapshotId",
      "platform_object_index_snapshots",
      "is_latest = true"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object Index query planning must resolve text-search candidates against the latest indexed snapshot (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_history.ts"
    && !source.includes("platform_effective_indexed_objects_by_keys($1, $2, $3, $4, $5::text[])")) {
    errors.push(`${file}: Object Index historical frame reads must prune effective resolution by requested object keys`);
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_pipeline_version_control.ts") {
    for (const token of [
      "serializedPostgresJsonbBatches",
      "batch.json",
      "batch.rowCount",
      "assertPipelineRevisionBatch",
      "pipelineFallbackRows"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline Version Control replacement writes must use bounded JSONB batches (${token})`);
      }
    }
    if (/JSON\.stringify\(projection\.(?:workspaces|revisions|branches|proposals)\.map\(/.test(source)
      || /fallbackBranches\.flatMap\(/.test(source)) {
      errors.push(`${file}: Pipeline Version Control replacement writes must not materialize whole transformed state arrays`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_agents_writes.ts") {
    for (const token of [
      "serializedPostgresJsonbBatches",
      "postgresAgentRuntimeDynamicNodePersistenceRows",
      "batch.json",
      "batch.rows.map",
      "mappedPostgresValues(operations, agentRunExecutionInput)",
      "mappedPostgresValues(operations, agentHarnessRunExecutionInput)",
      "rowLabel: (row) => row.queue_item_id"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent terminal history and dynamic-node projection writes must use bounded JSONB batches (${token})`);
      }
    }
    if (/batch\.flatMap\([\s\S]{0,500}postgresAgentRuntimeDynamicNodeRows/.test(source)
      || /JSON\.stringify\((?:activeRows|terminalRows|owners|batch)\)/.test(source)
      || /chunks\(operations\.map\(/.test(source)
      || /operations\.map\((?:agentRunExecutionInput|agentHarnessRunExecutionInput)\)/.test(source)) {
      errors.push(`${file}: Agent bulk and dynamic-node writes must not materialize whole transformed arrays or unmeasured JSONB batches`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_execution_kernel.ts") {
    for (const token of [
      "serializedPostgresJsonbBatches(group, platformExecutionBulkRow",
      "batch.json",
      "batch.rowCount",
      "inputs: Iterable<PlatformExecutionUpsert<T>>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Execution Kernel bulk upserts must use bounded JSONB batches (${token})`);
      }
    }
    if (/chunks\(group\.map\(platformExecutionBulkRow\)/.test(source) || /JSON\.stringify\(batch\)/.test(source)) {
      errors.push(`${file}: Execution Kernel bulk upserts must not materialize whole transformed tenant groups`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_resource_kernel.ts") {
    for (const token of [
      "serializedPostgresJsonbBatches",
      "batch.json",
      "batch.rowCount",
      "platformResourceTenantGroups",
      "platformResourceRelationTenantGroups"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed Resource Kernel bulk writes must use tenant-grouped bounded JSONB batches (${token})`);
      }
    }
    if (/chunks\(group\.map\(/.test(source) || /JSON\.stringify\(batch\)/.test(source)) {
      errors.push(`${file}: governed Resource Kernel bulk writes must not materialize whole transformed tenant groups or use row-only batches`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_materializations.ts") {
    for (const token of [
      "serializedPostgresJsonbBatches",
      "batch.json",
      "materializationOperationTenantGroups",
      "materializationJobRow"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Materialization job bulk writes must use tenant-grouped bounded JSONB batches (${token})`);
      }
    }
    if (/chunks\(operations\.map\(/.test(source) || /JSON\.stringify\(batch\)/.test(source)) {
      errors.push(`${file}: Materialization job bulk writes must not materialize whole transformed arrays or use row-only batches`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_marketplace_catalog.ts") {
    for (const token of [
      "serializedPostgresJsonbBatches",
      "maxRows: 1000",
      "batch.json",
      "marketplaceCatalogProjectionEntriesFromRecords",
      "writeMarketplaceCatalogProjectionEntries"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace catalog projection writes must use bounded JSONB batches (${token})`);
      }
    }
    if (/JSON\.stringify\([^)]*(?:entries|batch)[^)]*\.map\(/.test(source)
      || /\.slice\(index,\s*index\s*\+\s*1000\)/.test(source)
      || /options\.records\.flatMap\(/.test(source)) {
      errors.push(`${file}: Marketplace catalog projection writes must not use row-only chunks or whole-projection JSONB parameters`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_link_aggregation.ts") {
    for (const token of [
      "PLATFORM_OBJECT_LINK_AGGREGATION_MAX_OBJECT_IDS",
      "values.length > PLATFORM_OBJECT_LINK_AGGREGATION_MAX_OBJECT_IDS",
      "const seen = new Set<string>()"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object link aggregation SQL parameters must enforce the shared object-id budget (${token})`);
      }
    }
    if (/values\.map\(/.test(source)) {
      errors.push(`${file}: Object link aggregation must not materialize a second normalized object-id array`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_asset_graph.ts") {
    for (const token of [
      "serializedPostgresJsonbBatches",
      "batch.json",
      "const { nodes: _nodes, edges: _edges, ...graphMetadata } = graph",
      "from platform_asset_nodes",
      "from platform_asset_edges"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Asset Graph snapshots must store normalized metadata and use bounded node and edge batches (${token})`);
      }
    }
    if (/JSON\.stringify\(graph\)/.test(source)
      || /chunks\(graph\.(?:nodes|edges)\.map\(/.test(source)) {
      errors.push(`${file}: Asset Graph persistence must not duplicate or materialize the whole graph in one JSONB parameter`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_ontology.ts") {
    for (const token of [
      "serializedPostgresJsonbBatches",
      "batch.json",
      "stagePostgresOntologyHealthActiveIssueIds",
      "pg_temp.platform_ontology_health_active_issue_ids"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Ontology definition and health replacement writes must use bounded JSONB batches and staged active issue ids (${token})`);
      }
    }
    if (/chunks\([^)]*\.map\(/.test(source)
      || /JSON\.stringify\((?:operation\.)?(?:definitions|observations)\.map\(/.test(source)
      || /observations\.map\(\(observation\)\s*=>\s*observation\.issueId\)/.test(source)) {
      errors.push(`${file}: Ontology replacement writes must not materialize whole transformed arrays or one unbounded active-issue parameter`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_pipeline_event_replay.ts") {
    for (const token of [
      "serializedPostgresJsonbBatches",
      "batch.json",
      "beginSweep",
      "loadStatuses(records",
      "stageResourceSweep",
      "completeSweep",
      "abortSweep"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline event replay persistence must use bounded key reads and incremental sweep staging (${token})`);
      }
    }
    if (/JSON\.stringify\(record\.(?:alerts|statuses)\.map\(/.test(source)
      || /chunks\(record\.(?:alerts|statuses)\.map\(/.test(source)) {
      errors.push(`${file}: Pipeline event replay evidence must not materialize whole transformed arrays or use row-only chunks`);
    }
    if (/async\s+loadStatuses\(\s*\)/.test(source)
      || /delete from platform_pipeline_replay_statuses\s+where organization_id = \$1 and space_id = \$2\s*[`'"]/s.test(source)) {
      errors.push(`${file}: Pipeline event replay must not load or replace the whole tenant status snapshot`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_pipeline_event_replay_sweep.ts") {
    for (const token of [
      "platform_pipeline_replay_sweep_resources",
      "platform_pipeline_replay_sweep_statuses",
      "platform_pipeline_replay_sweep_alerts",
      "status is distinct from excluded.status",
      "scan_status = 'completed'",
      "serializedPostgresJsonbBatches",
      "limit $4",
      "writeBatchTransactionGuardStatements"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline event replay sweep finalization must be staged, differential, byte bounded, and transaction guarded (${token})`);
      }
    }
    if (/\boffset\s+\$/i.test(source)) {
      errors.push(`${file}: Pipeline event replay evidence retention must not use offset deletion`);
    }
    if (/JSON\.stringify\(record\.(?:alerts|statuses)\.map\(/.test(source)
      || /chunks\(record\.(?:alerts|statuses)\.map\(/.test(source)) {
      errors.push(`${file}: Pipeline event replay sweep writes must not materialize whole transformed arrays or use row-only chunks`);
    }
  }
  if (file === "apps/api/src/pipeline/scheduling/event_replay_governance_scheduler.ts") {
    for (const token of [
      "async function* iteratePipelineResources",
      "for await (const resource",
      "beginSweep(runId",
      "loadStatuses(statuses)",
      "stageResourceSweep",
      "completeSweep(run)",
      "abortSweep(runId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline event replay scheduling must stream resources and incrementally stage each resource (${token})`);
      }
    }
    if (/statusMap\(await options\.evidence\.loadStatuses\(\)\)/.test(source)
      || /const resources = await listPipelineResources/.test(source)) {
      errors.push(`${file}: Pipeline event replay scheduling must not materialize all resources or tenant statuses`);
    }
  }
  if (file === "apps/api/src/pipeline/versioning/version_control_persistence.ts") {
    for (const token of [
      "state.fallbackBranches.length > PIPELINE_VERSION_CONTROL_MAX_BRANCHES",
      "PIPELINE_VERSION_CONTROL_MAX_BRANCHES - 1",
      "fallbackRuleBranches",
      "fallbackNames",
      "references unknown branch"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline Version Control fallback rules must remain bounded, unique, and branch-scoped (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_object_search_sql.ts") {
    for (const token of [
      "postgresObjectSearchCandidateSet",
      "platform_search_indexed_object_keys_all",
      "platform_search_indexed_object_keys_like",
      "platform_search_indexed_object_keys_regex",
      "platform_search_indexed_object_keys_fuzzy",
      "intersect",
      "union",
      "except"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object Search SQL compilation must preserve fixed tenant-safe candidate set functions and boolean set algebra (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/objects/route_model.ts") {
    for (const token of [
      "assertNoObjectIdsOffset",
      "savedObjectSetReadRouteOptions",
      "objectIdsOffset is no longer supported; use objectIdsCursor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ObjectSet routes must reject offset pagination and require cursor continuation (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/objects/platform_object_index.ts") {
    const requiredMemberReadTokens = [
      "savedObjectSetRecordPreviewLimit",
      "objectIdsCursor",
      "PlatformSavedObjectSetPage",
      "savedObjectSetRecordForPage"
    ];
    for (const token of requiredMemberReadTokens) {
      if (!source.includes(token)) {
        errors.push(`${file}: saved ObjectSet detail reads must preserve member-table cursor pagination for large sets (${token})`);
      }
    }
    if (!source.includes("queryObjectSetMembers")
      && !(source.includes("queryObjectIds(") && source.includes("memberPage.nextCursor"))) {
      errors.push(`${file}: saved ObjectSet detail reads must preserve member-table cursor pagination for large sets (queryObjectSetMembers)`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_sql_studio.ts") {
    for (const token of [
      "upsertPostgresSqlStudioWorkspaceState",
      "upsertPostgresSqlStudioWorkspaceStates",
      "PostgresPlatformSqlStudioPersistence",
      "SQL_STUDIO_WORKSPACE_RESOURCE_KIND",
      "upsertPostgresPlatformResources",
      "sqlStudioWorkspaceOperationGroups",
      "worksheetCount",
      "appendPostgresSqlStudioHistory",
      "platform_sql_studio_history",
      "listHistory(",
      "order by started_at desc, history_id desc",
      "hasResultTable"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio workspace PostgreSQL reads and writes must stay in the dedicated helper while preserving bulk upsert paths (${token})`);
      }
    }
    if (source.includes("platform_sql_studio_workspace_state")) {
      errors.push(`${file}: SQL Studio workspace state must use the resource kernel instead of restoring its legacy table`);
    }
  }
}
