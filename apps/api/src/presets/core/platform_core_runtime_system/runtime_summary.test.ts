import assert from "node:assert/strict";
import test from "node:test";
import { createCoreRuntimeSystemForTest } from "./test_support.js";
import {
  platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot
} from "#shared/platform-dataset-kernel";
import {
  appendPlatformDatasetKernelProjectionTestEntry
} from "../../../core/persistence/platform_dataset_kernel_projection_test_support.js";
import { createMemoryPlatformPersistence } from "../../../core/persistence/platform_persistence_memory.test_support.js";
import {
  PLATFORM_STORAGE_KERNEL,
  PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION,
  type PlatformStorageKernelDatabase
} from "#shared/platform-storage-kernel";

type PlatformStorageKernelDatabaseWithIndexes = PlatformStorageKernelDatabase & {
  constraintIntegrity: { status: string; issueCount: number };
  indexCount: number;
  indexCatalog: Record<string, unknown>;
  relationEdgeCount: number;
  relationGraphBaseline: { relationEdgeCount: number; relationGraphDigest: string };
  relationEdgeIndex: Record<string, unknown>;
  incomingRelationEdgeIndex: Partial<Record<string, string[]>>;
  tableDependencyOrder: string[];
  tableDependencyIndex: Record<string, number>;
  tableDependencyCycleCount: number;
  tableDependencyCycleTableIds: string[];
  upstreamTableDependencyIndex: Partial<Record<string, string[]>>;
  downstreamTableDependencyIndex: Partial<Record<string, string[]>>;
  schemaCount: number;
  schemaCatalog: Record<string, unknown>;
};

test("system summary reads DatasetKernel primitive active views from persistence", async () => {
  const persistence = createMemoryPlatformPersistence();
  const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
    snapshotId: "global-search-summary-snapshot",
    generatedAt: "2026-06-22T05:00:00.000Z",
    documentCount: 1
  }, [{
    documentId: "doc-summary",
    id: "doc-summary",
    kind: "resource",
    title: "Summary document",
    context: "Runtime",
    text: "Summary document Runtime"
  }], {
    generatedAt: "2026-06-22T05:00:01.000Z"
  });
  await appendPlatformDatasetKernelProjectionTestEntry(persistence, writeProjection, {
    namespace: "foundry-platform",
    organizationId: "org-summary",
    spaceId: "space-summary",
    actor: "summary-test",
    createdAt: "2026-06-22T05:00:02.000Z"
  });
  const system = createCoreRuntimeSystemForTest(persistence, undefined, {
    organizationId: "org-summary",
    defaultSpaceId: "space-summary"
  });

  const summary = await system.summary();
  const datasetKernelPrimitives = summary.datasetKernelPrimitives as {
    status: string;
    namespace: string;
    tenant: { organizationId: string; spaceId: string };
    primitiveCounts: Record<string, number>;
    activeViewCount: number;
    activeViews: Array<{
      datasetId: string;
      viewId: string;
      transactionId?: string;
      rowCount?: number;
    }>;
    publishInventory: {
      status: string;
      itemCount: number;
      readyCount: number;
      attentionCount: number;
      blockedCount: number;
      missingActiveViewCount: number;
      providerCounts: Record<string, number>;
      items: Array<{
        provider: string;
        health: string;
        governedStatus?: string;
        attentionReasons: string[];
        dataset: { datasetId: string };
        transactionId: string;
        ledgerTransactionId: string;
        rowEventCount: number;
        projectionStatus: string;
        activeView?: { transactionId?: string };
      }>;
    };
  };

  assert.equal(datasetKernelPrimitives.status, "ready");
  assert.equal(datasetKernelPrimitives.namespace, "foundry-platform");
  assert.deepEqual(datasetKernelPrimitives.tenant, { organizationId: "org-summary", spaceId: "space-summary" });
  assert.equal(datasetKernelPrimitives.primitiveCounts.dataset_transaction, 1);
  assert.equal(datasetKernelPrimitives.primitiveCounts.row_event, 1);
  assert.equal(datasetKernelPrimitives.primitiveCounts.active_view, 1);
  assert.equal(datasetKernelPrimitives.primitiveCounts.lineage_contract, 1);
  assert.equal(datasetKernelPrimitives.activeViewCount, 1);
  assert.deepEqual(datasetKernelPrimitives.activeViews.map((view) => ({
    datasetId: view.datasetId,
    viewId: view.viewId,
    transactionId: view.transactionId,
    rowCount: view.rowCount
  })), [{
    datasetId: "global-search",
    viewId: "global-search:active-view",
    transactionId: "global-search-summary-snapshot",
    rowCount: 1
  }]);
  assert.equal(datasetKernelPrimitives.publishInventory.status, "ready");
  assert.equal(datasetKernelPrimitives.publishInventory.itemCount, 1);
  assert.equal(datasetKernelPrimitives.publishInventory.readyCount, 1);
  assert.equal(datasetKernelPrimitives.publishInventory.attentionCount, 0);
  assert.equal(datasetKernelPrimitives.publishInventory.blockedCount, 0);
  assert.equal(datasetKernelPrimitives.publishInventory.missingActiveViewCount, 0);
  assert.deepEqual(datasetKernelPrimitives.publishInventory.providerCounts, {
    global_search: 1
  });
  assert.deepEqual(datasetKernelPrimitives.publishInventory.items.map((item) => ({
    provider: item.provider,
    health: item.health,
    governedStatus: item.governedStatus,
    attentionReasons: item.attentionReasons,
    datasetId: item.dataset.datasetId,
    transactionId: item.transactionId,
    ledgerTransactionId: item.ledgerTransactionId,
    rowEventCount: item.rowEventCount,
    projectionStatus: item.projectionStatus,
    activeViewTransactionId: item.activeView?.transactionId
  })), [{
    provider: "global_search",
    health: "ready",
    governedStatus: "ready",
    attentionReasons: [],
    datasetId: "global-search",
    transactionId: "global-search-summary-snapshot",
    ledgerTransactionId: "dataset-kernel:global_search:global-search-summary-snapshot",
    rowEventCount: 1,
    projectionStatus: "ready",
    activeViewTransactionId: "global-search-summary-snapshot"
  }]);
});

test("system summary keeps DatasetKernel primitive inventory isolated by tenant", async () => {
  const persistence = createMemoryPlatformPersistence();
  const tenantA = { organizationId: "org-summary-a", spaceId: "space-summary-a" };
  const tenantB = { organizationId: "org-summary-b", spaceId: "space-summary-b" };
  const baseDocument = {
    documentId: "doc-summary",
    id: "doc-summary",
    kind: "resource",
    title: "Summary document",
    context: "Runtime",
    text: "Summary document Runtime"
  };
  const writeProjectionA = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
    snapshotId: "global-search-summary-shared",
    generatedAt: "2026-06-22T05:00:00.000Z",
    documentCount: 1
  }, [baseDocument], {
    generatedAt: "2026-06-22T05:00:01.000Z"
  });
  const writeProjectionB = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
    snapshotId: "global-search-summary-shared",
    generatedAt: "2026-06-22T05:00:00.000Z",
    documentCount: 2
  }, [baseDocument, {
    ...baseDocument,
    documentId: "doc-summary-extra",
    id: "doc-summary-extra",
    title: "Summary document extra",
    text: "Summary document extra Runtime"
  }], {
    generatedAt: "2026-06-22T05:00:01.000Z"
  });
  await appendPlatformDatasetKernelProjectionTestEntry(persistence, writeProjectionA, {
    namespace: "foundry-platform",
    ...tenantA,
    actor: "summary-test",
    createdAt: "2026-06-22T05:00:02.000Z"
  });
  await appendPlatformDatasetKernelProjectionTestEntry(persistence, writeProjectionB, {
    namespace: "foundry-platform",
    ...tenantB,
    actor: "summary-test",
    createdAt: "2026-06-22T05:00:03.000Z"
  });
  const systemA = createCoreRuntimeSystemForTest(persistence, undefined, {
    organizationId: tenantA.organizationId,
    defaultSpaceId: tenantA.spaceId
  });
  const systemB = createCoreRuntimeSystemForTest(persistence, undefined, {
    organizationId: tenantB.organizationId,
    defaultSpaceId: tenantB.spaceId
  });

  const summaryA = await systemA.summary();
  const summaryB = await systemB.summary();
  const primitivesA = summaryA.datasetKernelPrimitives as {
    tenant: { organizationId: string; spaceId: string };
    primitiveCounts: Record<string, number>;
    activeViews: Array<{ rowCount?: number; transactionId?: string }>;
    publishInventory: {
      itemCount: number;
      items: Array<{ rowEventCount: number; activeView?: { transactionId?: string } }>;
    };
  };
  const primitivesB = summaryB.datasetKernelPrimitives as typeof primitivesA;

  assert.deepEqual(primitivesA.tenant, tenantA);
  assert.deepEqual(primitivesB.tenant, tenantB);
  assert.equal(primitivesA.primitiveCounts.dataset_transaction, 1);
  assert.equal(primitivesB.primitiveCounts.dataset_transaction, 1);
  assert.equal(primitivesA.primitiveCounts.row_event, 1);
  // Global Search emits one document-kind summary row event for both resource documents.
  assert.equal(primitivesB.primitiveCounts.row_event, 1);
  assert.deepEqual(primitivesA.activeViews.map((view) => ({
    transactionId: view.transactionId,
    rowCount: view.rowCount
  })), [{
    transactionId: "global-search-summary-shared",
    rowCount: 1
  }]);
  assert.deepEqual(primitivesB.activeViews.map((view) => ({
    transactionId: view.transactionId,
    rowCount: view.rowCount
  })), [{
    transactionId: "global-search-summary-shared",
    rowCount: 2
  }]);
  assert.equal(primitivesA.publishInventory.itemCount, 1);
  assert.equal(primitivesB.publishInventory.itemCount, 1);
  assert.deepEqual(primitivesA.publishInventory.items.map((item) => ({
    rowEventCount: item.rowEventCount,
    activeViewTransactionId: item.activeView?.transactionId
  })), [{
    rowEventCount: 1,
    activeViewTransactionId: "global-search-summary-shared"
  }]);
  assert.deepEqual(primitivesB.publishInventory.items.map((item) => ({
    rowEventCount: item.rowEventCount,
    activeViewTransactionId: item.activeView?.transactionId
  })), [{
    rowEventCount: 1,
    activeViewTransactionId: "global-search-summary-shared"
  }]);
});

test("system summary exposes the platform storage kernel catalogs", async () => {
  const system = createCoreRuntimeSystemForTest();
  const providerPrimitiveRelationCount = PLATFORM_STORAGE_KERNEL.providerPrimitiveRelations.length;

  const summary = await system.summary();

  assert.equal(summary.kernelCatalog?.id, "platform_storage_kernel_catalog");
  assert.equal(summary.kernelCatalog?.kind, "platform_storage_kernel_catalog");
  assert.equal(summary.kernelCatalog?.version, "2026-06-22");
  assert.equal(summary.kernelCatalog?.status, "ready");
  assert.equal(summary.kernelCatalog?.catalogCount, 2);
  assert.equal(summary.kernelCatalog?.partialCatalogCount, 0);
  assert.equal(summary.kernelCatalog?.gapCount, 0);
  assert.deepEqual(summary.kernelCatalog?.relationIntegrity, {
    status: "ready",
    relationRowCount: providerPrimitiveRelationCount,
    relationIndexCount: providerPrimitiveRelationCount,
    relationIssueCount: 0,
    duplicateIdCount: 0,
    idMismatchCount: 0,
    missingIndexedIdCount: 0,
    orphanReferenceCount: 0
  });
  assert.equal(summary.kernelCatalog?.systemTableCount, 6);
  assert.deepEqual(summary.kernelCatalog?.systemTables.map((table) => ({
    id: table.id,
    kind: table.kind,
    source: table.source,
    primaryKey: table.primaryKey,
    columnCount: table.columnCount,
    columns: table.columns.map((column) => column.id),
    rowCount: table.rowCount,
    status: table.status
  })), [{
    id: "platform_storage_kernel.provider_primitive_relations",
    kind: "platform_storage_kernel_system_table",
    source: "provider_primitive_relations",
    primaryKey: "id",
    columnCount: 4,
    columns: ["id", "member", "provider", "primitive"],
    rowCount: providerPrimitiveRelationCount,
    status: "ready"
  }, {
    id: "platform_storage_kernel.provider_primitive_relation_index",
    kind: "platform_storage_kernel_system_table",
    source: "provider_primitive_relation_index",
    primaryKey: "relationId",
    columnCount: 4,
    columns: ["relationId", "member", "provider", "primitive"],
    rowCount: providerPrimitiveRelationCount,
    status: "ready"
  }, {
    id: "platform_storage_kernel.provider_primitive_relation_integrity",
    kind: "platform_storage_kernel_system_table",
    source: "provider_primitive_relation_integrity",
    primaryKey: "issueId",
    columnCount: 5,
    columns: ["issueId", "issueType", "relationId", "referenceType", "reference"],
    rowCount: 0,
    status: "ready"
  }, {
    id: "platform_storage_kernel.primitive_projection_integrity",
    kind: "platform_storage_kernel_system_table",
    source: "primitive_projection_integrity",
    primaryKey: "issueId",
    columnCount: 6,
    columns: ["issueId", "primitive", "tableId", "actualTableId", "recordId", "issueType"],
    rowCount: 0,
    status: "ready"
  }, {
    id: "platform_storage_kernel.primitive_projection_integrity_index",
    kind: "platform_storage_kernel_system_table",
    source: "primitive_projection_integrity_index",
    primaryKey: "issueId",
    columnCount: 6,
    columns: ["issueId", "primitive", "tableId", "actualTableId", "recordId", "issueType"],
    rowCount: 0,
    status: "ready"
  }, {
    id: "platform_storage_kernel.primitive_projection_record_index",
    kind: "platform_storage_kernel_system_table",
    source: "primitive_projection_record_index",
    primaryKey: "recordId",
    columnCount: 5,
    columns: ["recordId", "primitive", "tableId", "member", "provider"],
    rowCount: 0,
    status: "ready"
  }]);
  assert.equal(summary.kernelCatalog?.primitiveTableCount, 8);
  const kernelDatabase = summary.kernelCatalog?.database as PlatformStorageKernelDatabaseWithIndexes | undefined;
  const storageMemberDomains = [...PLATFORM_STORAGE_KERNEL.members];
  const storageProviderDomains = [...PLATFORM_STORAGE_KERNEL.contract.providers];
  const storagePrimitiveDomains = [...PLATFORM_STORAGE_KERNEL.contract.owns];
  const providerRelationColumnDigest = `id:string:required:any,member:enum:required:${storageMemberDomains.join(",")},provider:enum:required:${storageProviderDomains.join(",")},primitive:enum:required:${storagePrimitiveDomains.join(",")}`;
  const schemaGovernanceProviderDomains = PLATFORM_STORAGE_KERNEL.primitiveIndex.schema_governance.providers;
  const schemaGovernanceProviderMembers = Object.fromEntries(
    schemaGovernanceProviderDomains.map((provider) => [
      provider,
      PLATFORM_STORAGE_KERNEL.providerIndex[provider].member
    ])
  );
  const schemaGovernanceColumnDigest = `recordId:string:required:any,member:enum:required:${storageMemberDomains.join(",")},provider:enum:required:${schemaGovernanceProviderDomains.join(",")},payload:json:required:any`;
  const providerRelationSchemaDigest = `platform_storage_kernel.provider_primitive_relations|system|id|${providerRelationColumnDigest}|platform_storage_kernel.provider_primitive_relations.primary_key|platform_storage_kernel.provider_primitive_relations.index.primary_key`;
  const schemaGovernanceSchemaDigest = `platform_storage_kernel.primitive.schema_governance|primitive|recordId|${schemaGovernanceColumnDigest}|platform_storage_kernel.primitive.schema_governance.primary_key|platform_storage_kernel.primitive.schema_governance.index.primary_key`;
  assert.deepEqual({
    id: kernelDatabase?.id,
    kind: kernelDatabase?.kind,
    version: kernelDatabase?.version,
    status: kernelDatabase?.status,
    tableCount: kernelDatabase?.tableCount,
    systemTableCount: kernelDatabase?.systemTableCount,
    primitiveTableCount: kernelDatabase?.primitiveTableCount,
    tableIdCount: kernelDatabase?.tableIds.length,
    systemTableIds: kernelDatabase?.systemTableIds,
    primitiveTableIdCount: kernelDatabase?.primitiveTableIds.length,
    constraintIntegrity: kernelDatabase?.constraintIntegrity,
    indexCount: kernelDatabase?.indexCount,
    providerRelationPrimaryIndex: kernelDatabase?.indexCatalog["platform_storage_kernel.provider_primitive_relations.index.primary_key"],
    relationEdgeCount: kernelDatabase?.relationEdgeCount,
    relationGraphBaseline: {
      relationEdgeCount: kernelDatabase?.relationGraphBaseline.relationEdgeCount,
      relationGraphDigestPrefix: kernelDatabase?.relationGraphBaseline.relationGraphDigest.slice(0, 78),
      relationGraphDigestIncludesLineage:
        kernelDatabase?.relationGraphBaseline.relationGraphDigest.includes(
          "platform_storage_kernel.provider_primitive_relations:platform_storage_kernel.provider_primitive_relation_index"
        )
    },
    providerRelationIncomingRelationEdgeIds: kernelDatabase?.incomingRelationEdgeIndex["platform_storage_kernel.provider_primitive_relations"],
    providerRelationIndexRelationEdge: kernelDatabase?.relationEdgeIndex["platform_storage_kernel.provider_primitive_relation_index.foreign_key.relationId.edge"],
    providerRelationDependencyOrder: [
      kernelDatabase?.tableDependencyIndex["platform_storage_kernel.provider_primitive_relations"],
      kernelDatabase?.tableDependencyIndex["platform_storage_kernel.provider_primitive_relation_index"]
    ],
    tableDependencyOrderCount: kernelDatabase?.tableDependencyOrder.length,
    tableDependencyCycleCount: kernelDatabase?.tableDependencyCycleCount,
    tableDependencyCycleTableIds: kernelDatabase?.tableDependencyCycleTableIds,
    providerRelationIndexUpstreamDependencyTableIds:
      kernelDatabase?.upstreamTableDependencyIndex["platform_storage_kernel.provider_primitive_relation_index"],
    providerRelationDownstreamDependencyTableIds:
      kernelDatabase?.downstreamTableDependencyIndex["platform_storage_kernel.provider_primitive_relations"],
    schemaCount: kernelDatabase?.schemaCount,
    providerRelationSchema: kernelDatabase?.schemaCatalog["platform_storage_kernel.provider_primitive_relations.schema"],
    providerRelationPrimaryKey: kernelDatabase?.primaryKeyIndex["platform_storage_kernel.provider_primitive_relations"],
    schemaGovernancePrimaryKey: kernelDatabase?.primaryKeyIndex["platform_storage_kernel.primitive.schema_governance"],
    providerRelationReferencedByConstraintIds: kernelDatabase?.referencedByConstraintIndex["platform_storage_kernel.provider_primitive_relations"],
    providerRelationTable: kernelDatabase?.tableIndex["platform_storage_kernel.provider_primitive_relations"],
    schemaGovernanceTable: kernelDatabase?.tables.find((table) =>
      table.id === "platform_storage_kernel.primitive.schema_governance"
    )
  }, {
    id: "platform_storage_kernel.database",
    kind: "platform_storage_kernel_database",
    version: "2026-06-22",
    status: "ready",
    tableCount: 14,
    systemTableCount: 6,
    primitiveTableCount: 8,
    tableIdCount: 14,
    systemTableIds: [
      "platform_storage_kernel.provider_primitive_relations",
      "platform_storage_kernel.provider_primitive_relation_index",
      "platform_storage_kernel.provider_primitive_relation_integrity",
      "platform_storage_kernel.primitive_projection_integrity",
      "platform_storage_kernel.primitive_projection_integrity_index",
      "platform_storage_kernel.primitive_projection_record_index"
    ],
    primitiveTableIdCount: 8,
    constraintIntegrity: {
      status: "ready",
      constraintCount: 16,
      issueCount: 0,
      missingTableCount: 0,
      missingColumnCount: 0,
      missingReferencedTableCount: 0,
      missingReferencedColumnCount: 0,
      issues: []
    },
    indexCount: 16,
    providerRelationPrimaryIndex: {
      id: "platform_storage_kernel.provider_primitive_relations.index.primary_key",
      tableId: "platform_storage_kernel.provider_primitive_relations",
      kind: "primary_key",
      columnIds: ["id"],
      unique: true,
      constraintId: "platform_storage_kernel.provider_primitive_relations.primary_key",
      status: "ready"
    },
    relationEdgeCount: 2,
    relationGraphBaseline: {
      relationEdgeCount: 2,
      relationGraphDigestPrefix:
        "platform_storage_kernel.provider_primitive_relation_index.foreign_key.relation",
      relationGraphDigestIncludesLineage: true
    },
    providerRelationIncomingRelationEdgeIds: [
      "platform_storage_kernel.provider_primitive_relation_index.foreign_key.relationId.edge"
    ],
    providerRelationIndexRelationEdge: {
      id: "platform_storage_kernel.provider_primitive_relation_index.foreign_key.relationId.edge",
      constraintId: "platform_storage_kernel.provider_primitive_relation_index.foreign_key.relationId",
      sourceTableId: "platform_storage_kernel.provider_primitive_relation_index",
      sourceColumnIds: ["relationId"],
      targetTableId: "platform_storage_kernel.provider_primitive_relations",
      targetColumnIds: ["id"],
      status: "ready"
    },
    providerRelationDependencyOrder: [0, 12],
    tableDependencyOrderCount: 14,
    tableDependencyCycleCount: 0,
    tableDependencyCycleTableIds: [],
    providerRelationIndexUpstreamDependencyTableIds: [
      "platform_storage_kernel.provider_primitive_relations"
    ],
    providerRelationDownstreamDependencyTableIds: [
      "platform_storage_kernel.provider_primitive_relation_index"
    ],
    schemaCount: 14,
    providerRelationSchema: {
      id: "platform_storage_kernel.provider_primitive_relations.schema",
      tableId: "platform_storage_kernel.provider_primitive_relations",
      tableKind: "system",
      primaryKey: "id",
      columnIds: ["id", "member", "provider", "primitive"],
      constraintIds: ["platform_storage_kernel.provider_primitive_relations.primary_key"],
      indexIds: ["platform_storage_kernel.provider_primitive_relations.index.primary_key"],
      schemaDigest: providerRelationSchemaDigest,
      status: "ready"
    },
    providerRelationPrimaryKey: "id",
    schemaGovernancePrimaryKey: "recordId",
    providerRelationReferencedByConstraintIds: [
      "platform_storage_kernel.provider_primitive_relation_index.foreign_key.relationId"
    ],
    providerRelationTable: {
      id: "platform_storage_kernel.provider_primitive_relations",
      kind: "platform_storage_kernel_database_table",
      tableKind: "system",
      source: "provider_primitive_relations",
      primaryKey: "id",
      columnCount: 4,
      columnIds: ["id", "member", "provider", "primitive"],
      columnIndex: {
        id: {
          tableId: "platform_storage_kernel.provider_primitive_relations",
          id: "id",
          type: "string",
          required: true,
          ordinal: 0
        },
        member: {
          tableId: "platform_storage_kernel.provider_primitive_relations",
          id: "member",
          type: "enum",
          required: true,
          ordinal: 1,
          allowedValues: storageMemberDomains
        },
        provider: {
          tableId: "platform_storage_kernel.provider_primitive_relations",
          id: "provider",
          type: "enum",
          required: true,
          ordinal: 2,
          allowedValues: storageProviderDomains
        },
        primitive: {
          tableId: "platform_storage_kernel.provider_primitive_relations",
          id: "primitive",
          type: "enum",
          required: true,
          ordinal: 3,
          allowedValues: storagePrimitiveDomains
        }
      },
      constraintCount: 1,
      constraintIds: ["platform_storage_kernel.provider_primitive_relations.primary_key"],
      constraintIndex: {
        "platform_storage_kernel.provider_primitive_relations.primary_key": {
          id: "platform_storage_kernel.provider_primitive_relations.primary_key",
          tableId: "platform_storage_kernel.provider_primitive_relations",
          kind: "primary_key",
          columnIds: ["id"],
          status: "ready"
        }
      },
      referencedByConstraintIds: [
        "platform_storage_kernel.provider_primitive_relation_index.foreign_key.relationId"
      ],
      outgoingRelationEdgeIds: [],
      incomingRelationEdgeIds: [
        "platform_storage_kernel.provider_primitive_relation_index.foreign_key.relationId.edge"
      ],
      indexCount: 1,
      indexIds: ["platform_storage_kernel.provider_primitive_relations.index.primary_key"],
      indexCatalog: {
        "platform_storage_kernel.provider_primitive_relations.index.primary_key": {
          id: "platform_storage_kernel.provider_primitive_relations.index.primary_key",
          tableId: "platform_storage_kernel.provider_primitive_relations",
          kind: "primary_key",
          columnIds: ["id"],
          unique: true,
          constraintId: "platform_storage_kernel.provider_primitive_relations.primary_key",
          status: "ready"
        }
      },
      schemaId: "platform_storage_kernel.provider_primitive_relations.schema",
      schemaDigest: providerRelationSchemaDigest,
      schema: {
        id: "platform_storage_kernel.provider_primitive_relations.schema",
        tableId: "platform_storage_kernel.provider_primitive_relations",
        tableKind: "system",
        primaryKey: "id",
        columnIds: ["id", "member", "provider", "primitive"],
        constraintIds: ["platform_storage_kernel.provider_primitive_relations.primary_key"],
        indexIds: ["platform_storage_kernel.provider_primitive_relations.index.primary_key"],
        schemaDigest: providerRelationSchemaDigest,
        status: "ready"
      },
      rowCount: providerPrimitiveRelationCount,
      status: "ready"
    },
    schemaGovernanceTable: {
      id: "platform_storage_kernel.primitive.schema_governance",
      kind: "platform_storage_kernel_database_table",
      tableKind: "primitive",
      primitive: "schema_governance",
      primaryKey: "recordId",
      columnCount: 4,
      columnIds: ["recordId", "member", "provider", "payload"],
      columnIndex: {
        recordId: {
          tableId: "platform_storage_kernel.primitive.schema_governance",
          id: "recordId",
          type: "string",
          required: true,
          ordinal: 0
        },
        member: {
          tableId: "platform_storage_kernel.primitive.schema_governance",
          id: "member",
          type: "enum",
          required: true,
          ordinal: 1,
          allowedValues: storageMemberDomains
        },
        provider: {
          tableId: "platform_storage_kernel.primitive.schema_governance",
          id: "provider",
          type: "enum",
          required: true,
          ordinal: 2,
          allowedValues: schemaGovernanceProviderDomains
        },
        payload: {
          tableId: "platform_storage_kernel.primitive.schema_governance",
          id: "payload",
          type: "json",
          required: true,
          ordinal: 3
        }
      },
      constraintCount: 1,
      constraintIds: ["platform_storage_kernel.primitive.schema_governance.primary_key"],
      constraintIndex: {
        "platform_storage_kernel.primitive.schema_governance.primary_key": {
          id: "platform_storage_kernel.primitive.schema_governance.primary_key",
          tableId: "platform_storage_kernel.primitive.schema_governance",
          kind: "primary_key",
          columnIds: ["recordId"],
          status: "ready"
        }
      },
      referencedByConstraintIds: [],
      outgoingRelationEdgeIds: [],
      incomingRelationEdgeIds: [],
      indexCount: 1,
      indexIds: ["platform_storage_kernel.primitive.schema_governance.index.primary_key"],
      indexCatalog: {
        "platform_storage_kernel.primitive.schema_governance.index.primary_key": {
          id: "platform_storage_kernel.primitive.schema_governance.index.primary_key",
          tableId: "platform_storage_kernel.primitive.schema_governance",
          kind: "primary_key",
          columnIds: ["recordId"],
          unique: true,
          constraintId: "platform_storage_kernel.primitive.schema_governance.primary_key",
          status: "ready"
        }
      },
      schemaId: "platform_storage_kernel.primitive.schema_governance.schema",
      schemaDigest: schemaGovernanceSchemaDigest,
      schema: {
        id: "platform_storage_kernel.primitive.schema_governance.schema",
        tableId: "platform_storage_kernel.primitive.schema_governance",
        tableKind: "primitive",
        primaryKey: "recordId",
        columnIds: ["recordId", "member", "provider", "payload"],
        constraintIds: ["platform_storage_kernel.primitive.schema_governance.primary_key"],
        indexIds: ["platform_storage_kernel.primitive.schema_governance.index.primary_key"],
        schemaDigest: schemaGovernanceSchemaDigest,
        status: "ready"
      },
      rowCount: 0,
      status: "ready"
    }
  });
  assert.deepEqual(summary.kernelCatalog?.primitiveTables.find((table) =>
    table.primitive === "schema_governance"
  ), {
    id: "platform_storage_kernel.primitive.schema_governance",
    kind: "platform_storage_kernel_primitive_table",
    primitive: "schema_governance",
    primaryKey: "recordId",
    columnCount: 4,
    columns: [{
      id: "recordId",
      type: "string",
      required: true
    }, {
      id: "member",
      type: "enum",
      required: true,
      allowedValues: storageMemberDomains
    }, {
      id: "provider",
      type: "enum",
      required: true,
      allowedValues: schemaGovernanceProviderDomains
    }, {
      id: "payload",
      type: "json",
      required: true
    }],
    materialization: {
      mode: "read_model_projection",
      recordPath: "schemaGovernance",
      memberRecordPaths: {
        dataset: "schemaGovernance",
        mirror: "schemaGovernance"
      }
    },
    memberCount: 2,
    members: ["dataset", "mirror"],
    providerCount: schemaGovernanceProviderDomains.length,
    providers: schemaGovernanceProviderDomains,
    missingProviders: [],
    providerMemberCount: schemaGovernanceProviderDomains.length,
    providerMembers: schemaGovernanceProviderMembers,
    status: "ready"
  });
  assert.equal(summary.kernelCatalog?.readyCapabilityCount, 11);
  assert.equal(summary.kernelCatalog?.partialCapabilityCount, 0);
  assert.equal(summary.kernelCatalog?.projectionIntegrity.status, "ready");
  assert.equal(summary.kernelCatalog?.projectionIntegrity.tableCount, 8);
  assert.equal(summary.kernelCatalog?.projectionIntegrity.recordCount, 0);
  assert.equal(summary.kernelCatalog?.projectionIntegrity.recordIndexCount, 0);
  assert.equal(summary.kernelCatalog?.projectionIntegrity.issueCount, 0);
  assert.equal(summary.kernelCatalog?.projectionIntegrity.missingMemberCount, 0);
  assert.equal(summary.kernelCatalog?.projectionIntegrity.missingProviderCount, 0);
  assert.equal(summary.kernelCatalog?.projectionIntegrity.missingPayloadCount, 0);
  assert.equal(summary.kernelCatalog?.projectionIntegrity.invalidMemberCount, 0);
  assert.equal(summary.kernelCatalog?.projectionIntegrity.invalidProviderCount, 0);
  assert.equal(summary.kernelCatalog?.projectionIntegrity.invalidProviderMemberCount, 0);
  assert.deepEqual(summary.kernelCatalog?.projectionIntegrity.issues, []);
  assert.equal(summary.kernelCatalog?.projectionIntegrity.issueIndexCount, 0);
  assert.deepEqual(summary.kernelCatalog?.projectionIntegrity.issueIndex, {});
  assert.deepEqual(summary.kernelProjectionAudit, summary.kernelCatalog?.projectionIntegrity);
  assert.deepEqual(summary.kernelReadSurface, {
    kind: "platform_storage_kernel_read_surface_runtime_summary",
    status: "ready",
    contractVersion: PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION,
    contractKind: "platform_storage_kernel_read_surface",
    publicImport: "#shared/platform-storage-kernel",
    productSurfacePolicy: "read_surface_only",
    proofChainInternalsExposed: false,
    requiredInputFields: ["proofGate", "proofView", "surfaceId", "readerId", "generatedAt"],
    trustedOutputFields: [
      "headProofReceiptId",
      "proofReceiptIds",
      "acceptedProofReceiptIds",
      "blockedProofReceiptIds",
      "surfaceDigest",
      "contractDigest"
    ],
    refOutputFields: ["readSurfaceRefId", "readSurfaceRefDigest"],
    blockerTypes: ["proof_gate_blocked", "proof_view_not_ready", "proof_gate_view_mismatch"],
    acceptedDecision: "accept",
    blockedDecision: "block",
    summaryDigest: [
      "ready",
      PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION,
      "platform_storage_kernel_read_surface",
      "#shared/platform-storage-kernel",
      "read_surface_only",
      "hidden",
      "proofGate|proofView|surfaceId|readerId|generatedAt",
      "headProofReceiptId|proofReceiptIds|acceptedProofReceiptIds|blockedProofReceiptIds|surfaceDigest|contractDigest",
      "readSurfaceRefId|readSurfaceRefDigest",
      "proof_gate_blocked|proof_view_not_ready|proof_gate_view_mismatch",
      "accept",
      "block"
    ].join("||")
  });
  const schemaBaselineSummary = (summary.kernelCatalog as { schemaBaseline?: {
    id?: unknown;
    schemaCount?: unknown;
    schemaIds?: unknown[];
  } } | undefined)?.schemaBaseline;
  assert.deepEqual({
    id: schemaBaselineSummary?.id,
    schemaCount: schemaBaselineSummary?.schemaCount,
    schemaIds: schemaBaselineSummary?.schemaIds
  }, {
    id: "platform_storage_kernel.database.schema_baseline",
    schemaCount: 14,
    schemaIds: summary.kernelCatalog?.database.schemaIds
  });
  assert.deepEqual((summary.kernelCatalog as { schemaDrift?: unknown } | undefined)?.schemaDrift, {
    status: "ready",
    expectedSchemaCount: 14,
    actualSchemaCount: 14,
    issueCount: 0,
    missingSchemaCount: 0,
    unexpectedSchemaCount: 0,
    changedSchemaCount: 0,
    issues: []
  });
  assert.equal(summary.kernelCatalog?.contract.kind, "platform_storage_kernel_contract");
  assert.equal(summary.kernelCatalog?.contract.version, "2026-06-22");
  assert.equal(summary.kernelCatalog?.contract.memberCount, 2);
  assert.equal(summary.kernelCatalog?.contract.primitiveCount, 8);
  assert.equal(summary.kernelCatalog?.contract.providerCount, PLATFORM_STORAGE_KERNEL.contract.providers.length);
  assert.deepEqual(summary.kernelCatalog?.contract.primitiveOwnership.find((primitive) =>
    primitive.primitive === "schema_governance"
  ), {
    primitive: "schema_governance",
    memberCount: 2,
    members: ["dataset", "mirror"]
  });
  assert.deepEqual(summary.kernelCatalog?.contract.providerOwnership.find((provider) =>
    provider.provider === "project_resource_files"
  ), {
    provider: "project_resource_files",
    member: "dataset",
    primitiveCount: 3,
    primitives: ["dataset_transaction", "active_view", "lineage_contract"]
  });
  assert.deepEqual(summary.kernelCatalog?.contract.providerOwnership.find((provider) =>
    provider.provider === "data_connection_source_mirror"
  ), {
    provider: "data_connection_source_mirror",
    member: "mirror",
    primitiveCount: 4,
    primitives: ["source_mirror", "checkpoint", "schema_governance", "governance_snapshot"]
  });
  assert.deepEqual(summary.kernelCatalog?.contract.members.map((member) => ({
    member: member.member,
    kind: member.kind,
    primitiveCount: member.primitiveCount,
    providerCount: member.providerCount,
    providers: member.providers
  })), [{
    member: "dataset",
    kind: "platform_dataset_kernel_contract",
    primitiveCount: PLATFORM_STORAGE_KERNEL.memberIndex.dataset.primitiveCount,
    providerCount: PLATFORM_STORAGE_KERNEL.memberIndex.dataset.providerCount,
    providers: PLATFORM_STORAGE_KERNEL.memberIndex.dataset.providers
  }, {
    member: "mirror",
    kind: "platform_mirror_kernel_contract",
    primitiveCount: PLATFORM_STORAGE_KERNEL.memberIndex.mirror.primitiveCount,
    providerCount: PLATFORM_STORAGE_KERNEL.memberIndex.mirror.providerCount,
    providers: PLATFORM_STORAGE_KERNEL.memberIndex.mirror.providers
  }]);
  assert.equal(Object.hasOwn(summary.kernelCatalog ?? {}, "kernel"), false);
  assert.equal(Object.hasOwn(summary.kernelCatalog ?? {}, "dataset"), false);
  assert.equal(Object.hasOwn(summary.kernelCatalog ?? {}, "mirror"), false);
  assert.equal(
    summary.kernelCatalog?.providerCount,
    summary.kernelCatalog?.catalogs.reduce((total, catalog) => total + catalog.providerCount, 0)
  );
  assert.equal(summary.kernelCatalog?.providerCount, summary.kernelCatalog?.contract.providerCount);
  assert.equal(
    summary.kernelCatalog?.capabilityCount,
    summary.kernelCatalog?.catalogs.reduce((total, catalog) => total + catalog.capabilityCount, 0)
  );
  assert.equal(summary.kernelCatalog?.capabilityCount, summary.kernelCatalog?.capabilities.length);
  assert.equal(summary.kernelCatalog?.coverage.status, "ready");
  assert.deepEqual(summary.kernelCatalog?.coverage.gaps, []);
  assert.deepEqual(summary.kernelCatalog?.catalogs.map((catalog) => ({
    id: catalog.id,
    catalog: catalog.catalog,
    kind: catalog.kind,
    version: catalog.version,
    status: catalog.status
  })), [{
    id: "platform_storage_kernel_catalog.dataset",
    catalog: "dataset",
    kind: "platform_dataset_kernel_catalog",
    version: "2026-06-22",
    status: "ready"
  }, {
    id: "platform_storage_kernel_catalog.mirror",
    catalog: "mirror",
    kind: "platform_mirror_kernel_catalog",
    version: "2026-06-22",
    status: "ready"
  }]);
  assert.deepEqual(summary.kernelCatalog?.capabilities.map((capability) => ({
    id: capability.id,
    scope: capability.scope,
    catalog: capability.catalog,
    capability: capability.capability,
    status: capability.status,
    providers: capability.providers
  })), [{
    id: "platform_storage_kernel_catalog",
    scope: "platform",
    catalog: undefined,
    capability: undefined,
    status: "ready",
    providers: undefined
  }, {
    id: "platform_storage_kernel_catalog.dataset",
    scope: "catalog",
    catalog: "dataset",
    capability: undefined,
    status: "ready",
    providers: undefined
  }, {
    id: "platform_storage_kernel_catalog.mirror",
    scope: "catalog",
    catalog: "mirror",
    capability: undefined,
    status: "ready",
    providers: undefined
  }, ...PLATFORM_STORAGE_KERNEL.contract.owns.map((capability) => ({
    id: `platform_storage_kernel_catalog.primitive.${capability}`,
    scope: "primitive",
    catalog: undefined,
    capability,
    status: "ready",
    providers: PLATFORM_STORAGE_KERNEL.capabilityIndex[capability]
  }))]);
  assert.deepEqual(summary.kernelCatalog?.capabilities.find((capability) =>
    capability.id === "platform_storage_kernel_catalog.primitive.schema_governance"
  ), {
    id: "platform_storage_kernel_catalog.primitive.schema_governance",
    scope: "primitive",
    capability: "schema_governance",
    memberCount: 2,
    members: ["dataset", "mirror"],
    status: "ready",
    providerCount: schemaGovernanceProviderDomains.length,
    capabilityCount: 1,
    providers: schemaGovernanceProviderDomains,
    missingProviders: []
  });
});
