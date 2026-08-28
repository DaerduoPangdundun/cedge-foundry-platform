import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  platformDatasetKernelActiveView,
  platformDatasetKernelLineageFromDataset,
  platformDatasetKernelRowEventFromDataConnectionMirror,
  platformDatasetKernelSchemaGovernanceFromDataConnectionMirror,
  platformDatasetKernelTransactionFromProvider
} from "../platform_dataset_kernel.js";
import {
  platformMirrorKernelGovernanceFromDataConnection
} from "../platform_mirror_kernel.js";
import {
  PLATFORM_STORAGE_KERNEL_CONTRACT,
  PLATFORM_STORAGE_KERNEL_MEMBERS,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_TABLE_ID_PREFIX,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
  platformStorageKernelCatalog,
  platformStorageKernelPrimitiveProjectionAudit,
  platformStorageKernelPrimitiveProjectionRecord
} from "../platform_storage_kernel.js";
import {
  platformStorageKernelDatabaseRecord,
  platformStorageKernelDatabaseTableRecordIndex,
  platformStorageKernelDatabaseTableRecords
} from "../platform_storage_kernel_database_access.js";
import {
  mirroredRowEvent,
  sourceMirrorGovernance
} from "./fixtures.js";

import {
  storageKernelDatabaseColumnIndex,
  storageKernelDatabaseConstraintIndex,
  storageKernelDatabaseIndexCatalog,
  storageKernelDatabaseTableSchemaEntry
} from "./database_expectations.js";

describe("platform storage kernel projection catalog", () => {
  it("audits primitive table projections against read-model record identities", () => {
    const transaction = platformDatasetKernelTransactionFromProvider("project_resource_files", {
      transactionId: "tx-projection",
      dataset: {
        datasetId: "project-resource:demo:parts",
        projectId: "demo",
        resourceId: "parts"
      },
      operation: "snapshot",
      status: "committed",
      committedAt: "2026-06-22T01:00:00.000Z",
      source: {
        sourceId: "project-resource:demo:parts",
        runId: "tx-projection"
      }
    });
    const rowEvent = platformDatasetKernelRowEventFromDataConnectionMirror(mirroredRowEvent());
    const activeView = platformDatasetKernelActiveView({
      dataset: {
        datasetId: "project-resource:demo:parts",
        projectId: "demo",
        resourceId: "parts"
      },
      viewId: "project-resource-files:active-view:project-resource:demo:parts",
      transactionId: transaction.transactionId,
      rowCount: 1,
      generatedAt: "2026-06-22T01:10:00.000Z"
    });
    const schemaGovernance = platformDatasetKernelSchemaGovernanceFromDataConnectionMirror(
      mirroredRowEvent().provenance.schemaGovernance!,
      "v2"
    );
    const lineage = platformDatasetKernelLineageFromDataset({
      dataset: {
        datasetId: "project-resource:demo:parts",
        objectTypeId: "Part"
      },
      upstream: [{
        provider: "project_resource_files",
        sourceId: "project-resource:demo:parts",
        runId: transaction.transactionId
      }],
      evidence: ["project-resource-file-transaction:tx-projection"]
    });
    const mirror = platformMirrorKernelGovernanceFromDataConnection(sourceMirrorGovernance());
    assert.deepEqual(platformStorageKernelPrimitiveProjectionRecord({
      member: "dataset",
      provider: "project_resource_files",
      payload: transaction
    }), {
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      recordId: "platform_storage_kernel.primitive.dataset_transaction:tx-projection",
      member: "dataset",
      provider: "project_resource_files",
      payload: transaction
    });
    const audit = platformStorageKernelPrimitiveProjectionAudit({
      records: {
        dataset_transaction: [platformStorageKernelPrimitiveProjectionRecord({
          member: "dataset",
          provider: "project_resource_files",
          payload: transaction
        })],
        row_event: [platformStorageKernelPrimitiveProjectionRecord({
          member: "dataset",
          provider: "data_connection_mirror",
          payload: rowEvent
        })],
        active_view: [platformStorageKernelPrimitiveProjectionRecord({
          member: "dataset",
          provider: "project_resource_files",
          payload: activeView
        })],
        schema_governance: [
          platformStorageKernelPrimitiveProjectionRecord({
            member: "dataset",
            provider: "data_connection_mirror",
            payload: schemaGovernance
          }),
          platformStorageKernelPrimitiveProjectionRecord({
            member: "mirror",
            provider: "data_connection_source_mirror",
            payload: mirror.schemaGovernance
          })
        ],
        lineage_contract: [platformStorageKernelPrimitiveProjectionRecord({
          member: "dataset",
          provider: "project_resource_files",
          payload: lineage
        })],
        source_mirror: [platformStorageKernelPrimitiveProjectionRecord({
          member: "mirror",
          provider: "data_connection_source_mirror",
          payload: mirror.mirrors
        })],
        checkpoint: [platformStorageKernelPrimitiveProjectionRecord({
          member: "mirror",
          provider: "data_connection_source_mirror",
          payload: mirror.checkpoints
        })],
        governance_snapshot: [platformStorageKernelPrimitiveProjectionRecord({
          member: "mirror",
          provider: "data_connection_source_mirror",
          payload: mirror
        })]
      }
    });

    assert.equal(audit.status, "ready");
    assert.equal(audit.tableCount, PLATFORM_STORAGE_KERNEL_CONTRACT.owns.length);
    assert.equal(audit.recordCount, 9);
    assert.equal(audit.recordIndexCount, 9);
    assert.equal(audit.issueCount, 0);
    assert.deepEqual(audit.tables.map((table) => ({
      primitive: table.primitive,
      tableId: table.tableId,
      status: table.status,
      recordCount: table.recordCount,
      recordIndexCount: table.recordIndexCount,
      issueCount: table.issueCount
    })), PLATFORM_STORAGE_KERNEL_CONTRACT.owns.map((primitive) => ({
      primitive,
      tableId: `${PLATFORM_STORAGE_KERNEL_PRIMITIVE_TABLE_ID_PREFIX}.${primitive}`,
      status: "ready",
      recordCount: primitive === "schema_governance" ? 2 : 1,
      recordIndexCount: primitive === "schema_governance" ? 2 : 1,
      issueCount: 0
    })));
    assert.deepEqual(
      audit.tables.find((table) => table.primitive === "dataset_transaction")?.recordIndex[
        "platform_storage_kernel.primitive.dataset_transaction:tx-projection"
      ],
      platformStorageKernelPrimitiveProjectionRecord({
        member: "dataset",
        provider: "project_resource_files",
        payload: transaction
      })
    );

    const invalidProjectionRecords = {
      dataset_transaction: [{
        tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
        recordId: "duplicate",
        member: "dataset" as const,
        provider: "project_resource_files" as const,
        payload: { transactionId: "duplicate-a" }
      }, {
        tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
        recordId: "duplicate",
        member: "dataset" as const,
        provider: "project_resource_files" as const,
        payload: { transactionId: "duplicate-b" }
      }, {
        tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event,
        recordId: "wrong-table",
        member: "dataset" as const,
        provider: "project_resource_files" as const,
        payload: { transactionId: "wrong-table" }
      }, {
        recordId: "missing-table",
        member: "dataset" as const,
        provider: "project_resource_files" as const,
        payload: { transactionId: "missing-table" }
      }, {
        tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
        member: "dataset" as const,
        provider: "project_resource_files" as const,
        payload: { transactionId: "missing-record" }
      }, {
        tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
        recordId: "missing-required-columns"
      }, {
        tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
        recordId: "wrong-member",
        member: "mirror" as const,
        provider: "project_resource_files" as const,
        payload: { transactionId: "wrong-member" }
      }, {
        tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
        recordId: "wrong-provider",
        member: "dataset" as const,
        provider: "data_connection_mirror" as const,
        payload: { transactionId: "wrong-provider" }
      }]
    };
    const invalidAudit = platformStorageKernelPrimitiveProjectionAudit({
      records: invalidProjectionRecords
    });
    const invalidDatasetTransaction = invalidAudit.tables.find((table) =>
      table.primitive === "dataset_transaction"
    );
    const invalidCatalog = platformStorageKernelCatalog({
      projectionRecords: invalidProjectionRecords
    });

    assert.equal(invalidAudit.status, "partial");
    assert.equal(invalidAudit.recordIndexCount, 5);
    assert.equal(invalidAudit.issueCount, 10);
    assert.equal(invalidDatasetTransaction?.status, "partial");
    assert.equal(invalidDatasetTransaction?.recordCount, 8);
    assert.equal(invalidDatasetTransaction?.recordIndexCount, 5);
    assert.deepEqual(Object.keys(invalidDatasetTransaction?.recordIndex ?? {}), [
      "wrong-table",
      "missing-table",
      "missing-required-columns",
      "wrong-member",
      "wrong-provider"
    ]);
    assert.equal(invalidDatasetTransaction?.recordIndex.duplicate, undefined);
    assert.equal(invalidDatasetTransaction?.missingTableIdCount, 1);
    assert.equal(invalidDatasetTransaction?.mismatchedTableIdCount, 1);
    assert.equal(invalidDatasetTransaction?.missingRecordIdCount, 1);
    assert.equal(invalidDatasetTransaction?.missingMemberCount, 1);
    assert.equal(invalidDatasetTransaction?.missingProviderCount, 1);
    assert.equal(invalidDatasetTransaction?.missingPayloadCount, 1);
    assert.equal(invalidDatasetTransaction?.invalidMemberCount, 1);
    assert.equal(invalidDatasetTransaction?.invalidProviderCount, 1);
    assert.equal(invalidDatasetTransaction?.invalidProviderMemberCount, 1);
    assert.equal(invalidDatasetTransaction?.duplicateRecordIdCount, 1);
    assert.deepEqual(invalidDatasetTransaction?.duplicateRecordIds, ["duplicate"]);
    assert.deepEqual(invalidDatasetTransaction?.issues, [{
      issueId: "platform_storage_kernel.primitive.dataset_transaction:mismatched_table_id:record:3",
      primitive: "dataset_transaction",
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      issueType: "mismatched_table_id",
      recordId: "wrong-table",
      actualTableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event,
      member: "dataset",
      provider: "project_resource_files"
    }, {
      issueId: "platform_storage_kernel.primitive.dataset_transaction:missing_table_id:record:4",
      primitive: "dataset_transaction",
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      issueType: "missing_table_id",
      recordId: "missing-table",
      member: "dataset",
      provider: "project_resource_files"
    }, {
      issueId: "platform_storage_kernel.primitive.dataset_transaction:missing_record_id:record:5",
      primitive: "dataset_transaction",
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      issueType: "missing_record_id",
      member: "dataset",
      provider: "project_resource_files"
    }, {
      issueId: "platform_storage_kernel.primitive.dataset_transaction:missing_member:record:6",
      primitive: "dataset_transaction",
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      issueType: "missing_member",
      recordId: "missing-required-columns"
    }, {
      issueId: "platform_storage_kernel.primitive.dataset_transaction:missing_provider:record:6",
      primitive: "dataset_transaction",
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      issueType: "missing_provider",
      recordId: "missing-required-columns"
    }, {
      issueId: "platform_storage_kernel.primitive.dataset_transaction:missing_payload:record:6",
      primitive: "dataset_transaction",
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      issueType: "missing_payload",
      recordId: "missing-required-columns"
    }, {
      issueId: "platform_storage_kernel.primitive.dataset_transaction:invalid_member:record:7",
      primitive: "dataset_transaction",
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      issueType: "invalid_member",
      recordId: "wrong-member",
      member: "mirror",
      provider: "project_resource_files"
    }, {
      issueId: "platform_storage_kernel.primitive.dataset_transaction:invalid_provider_member:record:7",
      primitive: "dataset_transaction",
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      issueType: "invalid_provider_member",
      recordId: "wrong-member",
      member: "mirror",
      provider: "project_resource_files"
    }, {
      issueId: "platform_storage_kernel.primitive.dataset_transaction:invalid_provider:record:8",
      primitive: "dataset_transaction",
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      issueType: "invalid_provider",
      recordId: "wrong-provider",
      member: "dataset",
      provider: "data_connection_mirror"
    }, {
      issueId: "platform_storage_kernel.primitive.dataset_transaction:duplicate_record_id:duplicate",
      primitive: "dataset_transaction",
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      issueType: "duplicate_record_id",
      recordId: "duplicate"
    }]);
    assert.equal(invalidCatalog.status, "partial");
    assert.equal(invalidCatalog.projectionIntegrity.issueCount, 10);
    assert.deepEqual(invalidCatalog.projectionIntegrity.issues, invalidDatasetTransaction?.issues);
    assert.equal(invalidCatalog.projectionIntegrity.issueIndexCount, 10);
    assert.deepEqual(
      invalidCatalog.projectionIntegrity.issueIndex[
        "platform_storage_kernel.primitive.dataset_transaction:mismatched_table_id:record:3"
      ],
      invalidDatasetTransaction?.issues[0]
    );
    assert.deepEqual(Object.keys(invalidCatalog.projectionIntegrity.issueIndex), [
      "platform_storage_kernel.primitive.dataset_transaction:mismatched_table_id:record:3",
      "platform_storage_kernel.primitive.dataset_transaction:missing_table_id:record:4",
      "platform_storage_kernel.primitive.dataset_transaction:missing_record_id:record:5",
      "platform_storage_kernel.primitive.dataset_transaction:missing_member:record:6",
      "platform_storage_kernel.primitive.dataset_transaction:missing_provider:record:6",
      "platform_storage_kernel.primitive.dataset_transaction:missing_payload:record:6",
      "platform_storage_kernel.primitive.dataset_transaction:invalid_member:record:7",
      "platform_storage_kernel.primitive.dataset_transaction:invalid_provider_member:record:7",
      "platform_storage_kernel.primitive.dataset_transaction:invalid_provider:record:8",
      "platform_storage_kernel.primitive.dataset_transaction:duplicate_record_id:duplicate"
    ]);
    assert.deepEqual(
      invalidCatalog.systemTableRecords[PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID],
      invalidCatalog.projectionIntegrity.issues
    );
    assert.deepEqual(
      invalidCatalog.systemTableRecords[PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID],
      Object.values(invalidCatalog.projectionIntegrity.issueIndex)
    );
    assert.deepEqual(
      invalidCatalog.systemTableRecords[PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID]?.map((record) => ({
        primitive: (record as { primitive?: string }).primitive,
        tableId: (record as { tableId?: string }).tableId,
        recordId: (record as { recordId?: string }).recordId,
        member: (record as { member?: string }).member,
        provider: (record as { provider?: string }).provider
      })),
      Object.values(invalidDatasetTransaction?.recordIndex ?? {}).map((record) => ({
        primitive: "dataset_transaction",
        tableId: record.tableId,
        recordId: record.recordId,
        member: record.member,
        provider: record.provider
      }))
    );
    assert.deepEqual(invalidCatalog.systemTables.find((table) =>
      table.id === PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID
    ), {
      id: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
      kind: "platform_storage_kernel_system_table",
      source: "primitive_projection_integrity",
      primaryKey: "issueId",
      columnCount: 6,
      columns: [{
        id: "issueId",
        type: "string",
        required: true
      }, {
        id: "primitive",
        type: "enum",
        required: true,
        allowedValues: [...PLATFORM_STORAGE_KERNEL_CONTRACT.owns]
      }, {
        id: "tableId",
        type: "string",
        required: true
      }, {
        id: "actualTableId",
        type: "string",
        required: false
      }, {
        id: "recordId",
        type: "string",
        required: false
      }, {
        id: "issueType",
        type: "enum",
        required: true,
        allowedValues: [
          "missing_table_id",
          "mismatched_table_id",
          "missing_record_id",
          "missing_member",
          "missing_provider",
          "missing_payload",
          "invalid_member",
          "invalid_provider",
          "invalid_provider_member",
          "duplicate_record_id"
        ]
      }],
      rowCount: 10,
      status: "partial"
    });
    assert.deepEqual(invalidCatalog.systemTables.find((table) =>
      table.id === PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID
    ), {
      id: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID,
      kind: "platform_storage_kernel_system_table",
      source: "primitive_projection_integrity_index",
      primaryKey: "issueId",
      columnCount: 6,
      columns: invalidCatalog.systemTables.find((table) =>
        table.id === PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID
      )?.columns,
      rowCount: 10,
      status: "partial"
    });
    assert.deepEqual(invalidCatalog.systemTables.find((table) =>
      table.id === PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID
    ), {
      id: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID,
      kind: "platform_storage_kernel_system_table",
      source: "primitive_projection_record_index",
      primaryKey: "recordId",
      columnCount: 5,
      columns: [{
        id: "recordId",
        type: "string",
        required: true
      }, {
        id: "primitive",
        type: "enum",
        required: true,
        allowedValues: [...PLATFORM_STORAGE_KERNEL_CONTRACT.owns]
      }, {
        id: "tableId",
        type: "string",
        required: true
      }, {
        id: "member",
        type: "enum",
        required: true,
        allowedValues: [...PLATFORM_STORAGE_KERNEL_MEMBERS]
      }, {
        id: "provider",
        type: "enum",
        required: true,
        allowedValues: [...PLATFORM_STORAGE_KERNEL_CONTRACT.providers]
      }],
      rowCount: 5,
      status: "partial"
    });
    assert.deepEqual(invalidCatalog.database.tables.find((table) =>
      table.id === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction
    ), {
      id: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      kind: "platform_storage_kernel_database_table",
      tableKind: "primitive",
      primitive: "dataset_transaction",
      primaryKey: "recordId",
      columnCount: 4,
      columnIds: invalidCatalog.primitiveTables.find((table) =>
        table.id === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction
      )?.columns.map((column) => column.id) ?? [],
      columnIndex: storageKernelDatabaseColumnIndex(
        PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
        invalidCatalog.primitiveTables.find((table) =>
          table.id === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction
        )?.columns ?? []
      ),
      constraintCount: 1,
      constraintIds: [`${PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction}.primary_key`],
      constraintIndex: storageKernelDatabaseConstraintIndex(
        PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
        "recordId",
        invalidCatalog.primitiveTables.find((table) =>
          table.id === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction
        )?.columns ?? []
      ),
      referencedByConstraintIds: [],
      outgoingRelationEdgeIds: [],
      incomingRelationEdgeIds: [],
      indexCount: 1,
      indexIds: [`${PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction}.index.primary_key`],
      indexCatalog: storageKernelDatabaseIndexCatalog(
        PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
        "recordId",
        invalidCatalog.primitiveTables.find((table) =>
          table.id === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction
        )?.columns ?? []
      ),
      schemaId: `${PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction}.schema`,
      schemaDigest: storageKernelDatabaseTableSchemaEntry(
        PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
        "primitive",
        "recordId",
        invalidCatalog.primitiveTables.find((table) =>
          table.id === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction
        )?.columns ?? [],
        "ready"
      ).schemaDigest,
      schema: storageKernelDatabaseTableSchemaEntry(
        PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
        "primitive",
        "recordId",
        invalidCatalog.primitiveTables.find((table) =>
          table.id === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction
        )?.columns ?? [],
        "ready"
      ),
      rowCount: 5,
      status: "ready"
    });
    assert.equal(invalidCatalog.database.status, "partial");
    assert.equal(
      invalidCatalog.database.primaryKeyIndex[PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction],
      "recordId"
    );
    assert.deepEqual(
      Object.keys(platformStorageKernelDatabaseTableRecordIndex({
        catalog: invalidCatalog,
        tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction
      })),
      ["wrong-table", "missing-table", "missing-required-columns", "wrong-member", "wrong-provider"]
    );
    assert.deepEqual(platformStorageKernelDatabaseTableRecords({
      catalog: invalidCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction
    }).map((record) => (record as { recordId?: string }).recordId), [
      "wrong-table",
      "missing-table",
      "missing-required-columns",
      "wrong-member",
      "wrong-provider"
    ]);
    assert.deepEqual(platformStorageKernelDatabaseRecord({
      catalog: invalidCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      recordId: "wrong-provider"
    }), {
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      recordId: "wrong-provider",
      member: "dataset",
      provider: "data_connection_mirror",
      payload: { transactionId: "wrong-provider" }
    });
    assert.equal(platformStorageKernelDatabaseRecord({
      catalog: invalidCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      recordId: "duplicate"
    }), undefined);
    assert.equal(
      Object.keys(platformStorageKernelDatabaseTableRecordIndex({
        catalog: invalidCatalog,
        tableId: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID
      })).length,
      10
    );
    assert.deepEqual(platformStorageKernelDatabaseRecord({
      catalog: invalidCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
      recordId: "platform_storage_kernel.primitive.dataset_transaction:invalid_provider:record:8"
    }), {
      issueId: "platform_storage_kernel.primitive.dataset_transaction:invalid_provider:record:8",
      primitive: "dataset_transaction",
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      issueType: "invalid_provider",
      recordId: "wrong-provider",
      member: "dataset",
      provider: "data_connection_mirror"
    });
    assert.deepEqual(
      platformStorageKernelDatabaseTableRecordIndex({
        catalog: invalidCatalog,
        tableId: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID
      }),
      invalidCatalog.projectionIntegrity.issueIndex
    );
    assert.deepEqual(platformStorageKernelDatabaseRecord({
      catalog: invalidCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID,
      recordId: "wrong-provider"
    }), {
      primitive: "dataset_transaction",
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      recordId: "wrong-provider",
      member: "dataset",
      provider: "data_connection_mirror",
      payload: { transactionId: "wrong-provider" }
    });
    assert.deepEqual(platformStorageKernelDatabaseTableRecordIndex({
      catalog: invalidCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
    }), Object.fromEntries((invalidCatalog.systemTableRecords[
      PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
    ] ?? []).map((record) => [(record as { id: string }).id, record])));
  });
});
